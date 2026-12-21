import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import { DoseAlreadyRecorded, MedicationNameTaken, type HealthRepository } from "@/modules/health/application/ports/health";
import { milliToDecimal, normalizeMedicationName } from "@/modules/health/domain/dose";
import {
  assertMedicationName,
  assertTakenAt,
  HealthEditError,
  MEDICATION_NOT_FOUND,
  NAME_TAKEN,
  type DoseFields,
  type MedicationFields,
  type NewDose,
} from "@/modules/health/domain/health-rules";

// Casos de uso da Saúde (spec 120, F5 da spec 142). Cada um roda numa transação: um lote de doses grava inteiro ou nada.
// Os ids recebidos só indicam o registro; quem confere o dono é o repositório, preso ao usuário.

type Work<T> = (health: HealthRepository) => Promise<T>;

async function guarded<T>(operation: () => Promise<T>): Promise<Either<HealthEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof MedicationNameTaken) {
      return left(new HealthEditError(NAME_TAKEN));
    }
    if (error instanceof HealthEditError) {
      return left(error);
    }
    throw error;
  }
}

const medicationData = (input: MedicationFields, name: string) => ({
  name,
  normalizedName: normalizeMedicationName(name),
  defaultDose: milliToDecimal(input.defaultDose),
  unit: input.unit,
});

/** Cadastra um remédio. O nome é único por usuário, sem diferenciar caixa e acento. */
export class CreateMedicationUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<HealthRepository>) {}

  execute(input: MedicationFields) {
    return guarded(() => {
      const name = assertMedicationName(input.name);
      return this.unitOfWork.run((health) => health.createMedication(medicationData(input, name)));
    });
  }
}

/**
 * Altera nome, dose padrão e unidade. A dose padrão vale só para os próximos registros. A unidade não muda depois da
 * primeira dose, para o histórico não trocar de grandeza.
 */
export class UpdateMedicationUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<HealthRepository>) {}

  execute(id: string, input: MedicationFields) {
    return guarded(() => {
      const name = assertMedicationName(input.name);
      return this.unitOfWork.run(async (health) => {
        const unit = await health.medicationUnit(id);

        if (!unit) {
          throw new HealthEditError(MEDICATION_NOT_FOUND);
        }

        if (unit !== input.unit && (await health.countDosesOf(id)) > 0) {
          throw new HealthEditError("A unidade não muda depois da primeira dose. Cadastre outro remédio, se precisar de outra unidade.");
        }

        await health.updateMedication(id, medicationData(input, name));
      });
    });
  }
}

/** Arquiva (some da lista, o histórico fica) ou reativa um remédio. */
export class SetMedicationArchivedUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<HealthRepository>,
    private readonly clock: Clock,
  ) {}

  execute(id: string, archived: boolean) {
    return guarded(() =>
      this.unitOfWork.run(async (health) => {
        if ((await health.setArchivedAt(id, archived ? this.clock.now() : null)) === 0) {
          throw new HealthEditError(MEDICATION_NOT_FOUND);
        }
      }),
    );
  }
}

/** Exclui um remédio sem doses. Com doses, só arquivar: o histórico não se perde por engano. */
export class DeleteMedicationUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<HealthRepository>) {}

  execute(id: string) {
    return guarded(() =>
      this.unitOfWork.run(async (health) => {
        if (!(await health.medicationExists(id))) {
          throw new HealthEditError(MEDICATION_NOT_FOUND);
        }

        if ((await health.countDosesOf(id)) > 0) {
          throw new HealthEditError("Este remédio tem doses registradas. Arquive-o em vez de excluir.");
        }

        await health.deleteMedication(id);
      }),
    );
  }
}

export type RegisterResult = { created: number; repeated: number };

/**
 * Registra doses (de uma a 200) numa transação. Uma dose cujo id já foi gravado é repetição e não grava de novo, mesmo
 * em paralelo: se outro pedido gravar o mesmo id no meio do caminho, a segunda tentativa a vê como repetição. Não
 * registra em remédio arquivado nem com data no futuro.
 */
export class RegisterDosesUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<HealthRepository>,
    private readonly clock: Clock,
  ) {}

  execute(doses: readonly NewDose[]) {
    const now = this.clock.now();

    return guarded(async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await this.unitOfWork.run(this.insert(doses, now));
        } catch (error) {
          if (!(error instanceof DoseAlreadyRecorded) || attempt > 0) {
            throw error;
          }
        }
      }
    });
  }

  private insert(doses: readonly NewDose[], now: Date): Work<RegisterResult> {
    return async (health) => {
      const medications = await health.medicationsForDoses([...new Set(doses.map((dose) => dose.medicationId))]);
      const byId = new Map(medications.map((medication) => [medication.id, medication]));
      const existing = await health.existingDoseIds(doses.map((dose) => dose.id));
      const fresh = doses.filter((dose) => !existing.has(dose.id));

      for (const dose of fresh) {
        const medication = byId.get(dose.medicationId);

        if (!medication) {
          throw new HealthEditError(MEDICATION_NOT_FOUND);
        }

        if (medication.archivedAt) {
          throw new HealthEditError(`O remédio ${medication.name} está arquivado. Reative-o para registrar doses.`);
        }

        assertTakenAt(dose.takenAt, now);
      }

      if (fresh.length > 0) {
        await health.createDoses(
          fresh.map((dose) => ({
            id: dose.id,
            medicationId: dose.medicationId,
            takenAt: dose.takenAt,
            amount: dose.amount === undefined ? byId.get(dose.medicationId)!.defaultDose : milliToDecimal(dose.amount),
            reason: dose.reason,
          })),
        );
      }

      return { created: fresh.length, repeated: doses.length - fresh.length };
    };
  }
}

/** Corrige a data e hora, a dose e o motivo de uma dose já registrada. */
export class UpdateDoseUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<HealthRepository>,
    private readonly clock: Clock,
  ) {}

  execute(id: string, fields: DoseFields) {
    return guarded(async () => {
      assertTakenAt(fields.takenAt, this.clock.now());
      const found = await this.unitOfWork.run((health) =>
        health.updateDose(id, { takenAt: fields.takenAt, amount: milliToDecimal(fields.amount), reason: fields.reason }),
      );

      if (found === 0) {
        throw new HealthEditError("Dose não encontrada. Atualize a página e tente de novo.");
      }
    });
  }
}

/** Apaga doses, todas ou nenhuma: se alguma não for do usuário ou já não existir, nada é apagado. */
export class DeleteDosesUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<HealthRepository>) {}

  execute(ids: readonly string[]) {
    const unique = [...new Set(ids)];

    return guarded(() =>
      this.unitOfWork.run(async (health) => {
        if ((await health.countDoses(unique)) !== unique.length) {
          throw new HealthEditError("Alguma dose não foi encontrada. Atualize a página e tente de novo.");
        }

        return health.deleteDoses(unique);
      }),
    );
  }
}
