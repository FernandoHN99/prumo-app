import type { Clock } from "@/core/clock";
import { left, right, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import { competenceDate, competenceOf, type Competence } from "@/lib/competence";
import { centsToDecimal, type Cents } from "@/lib/money";
import { FamilyUniqueConflict, type FamilyRepository, type FamilyUndoStore } from "@/modules/family-expenses/application/ports/family";
import {
  CONTACT_NOT_FOUND,
  contactName,
  ENTRY_NOT_FOUND,
  FamilyEditError,
  UNDO_EXPIRED,
  UNDO_TTL_MS,
} from "@/modules/family-expenses/domain/family-rules";
import type { Direction, EntryStatus, SeriesKind } from "@/modules/family-expenses/domain/ledger";
import { planSeriesEdit, plannedEntries } from "@/modules/family-expenses/domain/series";

// Casos de uso de Gastos familiares (specs 082, 083 e 087; F5 da spec 142). Cada um roda numa transação: um lote ou uma
// série gravam inteiros ou nada. Os ids recebidos só indicam o registro; quem confere o dono é o repositório.

export type ContactRef = { contactId: string } | { newContactName: string };

export type EntryFields = {
  competence: Competence;
  description: string;
  contact: ContactRef;
  direction: Direction;
  amountCents: Cents;
};

export type NewEntryInput = EntryFields & {
  status: EntryStatus;
  /** Gera a série já com todas as competências (spec 083). */
  repeat: { kind: SeriesKind; count: number } | null;
  /** Id escolhido pelo navegador: repetir o mesmo pedido não grava de novo. */
  requestId: string;
};

export type FamilyDependencies = { unitOfWork: UnitOfWork<FamilyRepository>; undo: FamilyUndoStore; userId: string; clock: Clock };

async function expected<T>(operation: () => Promise<T>): Promise<Either<FamilyEditError, T>> {
  try {
    return right(await operation());
  } catch (error) {
    if (error instanceof FamilyEditError) {
      return left(error);
    }
    throw error;
  }
}

/** A pessoa escolhida, conferida no escopo, ou uma nova com o nome digitado (reaproveita a de mesmo nome). */
async function resolveContact(family: FamilyRepository, contact: ContactRef) {
  if ("contactId" in contact) {
    if (!(await family.contactExists(contact.contactId))) {
      throw new FamilyEditError(CONTACT_NOT_FOUND);
    }
    return contact.contactId;
  }

  const { name, normalizedName } = contactName(contact.newContactName);
  return (await family.contactByKey(normalizedName)) ?? family.createContact(name, normalizedName);
}

/**
 * Inclui um lançamento ou uma série. Repetir o pedido (duplo clique, nova tentativa ou envio em paralelo) encontra o id
 * já gravado e não duplica. Outra unicidade é a pessoa nova criada ao mesmo tempo por outro pedido: na nova tentativa
 * ela já existe.
 */
export class CreateEntryUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(input: NewEntryInput): Promise<Either<FamilyEditError, { created: number; repeated: boolean }>> {
    return expected(async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await this.deps.unitOfWork.run((family) => this.insert(family, input));
        } catch (error) {
          if (!(error instanceof FamilyUniqueConflict)) {
            throw error;
          }

          if ((await this.deps.unitOfWork.run((family) => family.requestRecorded(input.requestId))) > 0) {
            return { created: 0, repeated: true };
          }

          if (attempt > 0) {
            throw error;
          }
        }
      }
    });
  }

  private async insert(family: FamilyRepository, input: NewEntryInput) {
    const contactId = await resolveContact(family, input.contact);
    const amount = centsToDecimal(input.amountCents);
    const shared = { contactId, description: input.description, direction: input.direction, amount };

    if (!input.repeat) {
      await family.createEntry(input.requestId, { ...shared, competence: competenceDate(input.competence), status: input.status });
      return { created: 1, repeated: false };
    }

    await family.createSeries({ id: input.requestId, ...shared, kind: input.repeat.kind, firstCompetence: competenceDate(input.competence), count: input.repeat.count });
    const planned = plannedEntries(input.competence, input.repeat.count);
    await family.createSeriesEntries(
      input.requestId,
      shared,
      planned.map((entry) => ({ competence: competenceDate(entry.competence), installment: entry.installment })),
    );
    return { created: planned.length, repeated: false };
  }
}

/** Edita um lançamento só, mesmo dentro de uma série. */
export class UpdateEntryUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(id: string, fields: EntryFields & { status: EntryStatus }) {
    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        const contactId = await resolveContact(family, fields.contact);
        const found = await family.updateEntry(id, {
          contactId,
          competence: competenceDate(fields.competence),
          description: fields.description,
          direction: fields.direction,
          amount: centsToDecimal(fields.amountCents),
          status: fields.status,
        });

        if (found !== 1) {
          throw new FamilyEditError(ENTRY_NOT_FOUND);
        }
      }),
    );
  }
}

/**
 * Edita a série toda (spec 083): os pendentes recebem os dados novos e a competência pela posição na série; os
 * acertados ficam como estão; a quantidade nova cria ou tira pendentes no fim.
 */
export class UpdateSeriesUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(seriesId: string, request: EntryFields & { kind: SeriesKind; count: number }) {
    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        // Trava a série do usuário: duas edições ao mesmo tempo não se misturam.
        const series = (await family.lockSeries(seriesId)) ? await family.series(seriesId) : null;

        if (!series) {
          throw new FamilyEditError("Série não encontrada. Atualize a página e tente de novo.");
        }

        const members = await family.seriesMembers(seriesId);
        const plan = planSeriesEdit(
          members.map((member) => ({ id: member.id, installment: member.installment ?? 0, status: member.status })),
          { firstCompetence: competenceOf(series.firstCompetence), count: series.count },
          { firstCompetence: request.competence, count: request.count },
        );

        if (!plan.ok) {
          throw new FamilyEditError(plan.message);
        }

        const contactId = await resolveContact(family, request.contact);
        const shared = { contactId, description: request.description, direction: request.direction, amount: centsToDecimal(request.amountCents) };

        await family.updateSeries(seriesId, { ...shared, kind: request.kind, firstCompetence: competenceDate(request.competence), count: request.count });

        if (plan.remove.length > 0) {
          await family.deletePendingMembers(seriesId, plan.remove);
        }

        for (const entry of plan.update) {
          await family.updatePendingMember(seriesId, entry.id, { ...shared, competence: competenceDate(entry.competence) });
        }

        if (plan.create.length > 0) {
          await family.createSeriesEntries(
            seriesId,
            shared,
            plan.create.map((entry) => ({ competence: competenceDate(entry.competence), installment: entry.installment })),
          );
        }

        return { updated: plan.update.length, created: plan.create.length, removed: plan.remove.length };
      }),
    );
  }
}

/**
 * Exclui lançamentos. Com a série, os pendentes dela; os acertados ficam. Uma série sem lançamentos sai junto. Devolve
 * o token do desfazer.
 */
export class DeleteEntriesUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(input: { ids: string[] } | { seriesId: string }) {
    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        const rows = await family.entriesToDelete(input);

        if (rows.length === 0 || ("ids" in input && rows.length !== new Set(input.ids).size)) {
          throw new FamilyEditError(ENTRY_NOT_FOUND);
        }

        await family.deleteEntries(rows.map((row) => row.id));
        const touched = [...new Set(rows.map((row) => row.seriesId).filter((id): id is string => id !== null))];
        const emptied = touched.length > 0 ? await family.emptiedSeries(touched) : [];

        if (emptied.length > 0) {
          await family.deleteSeries(emptied.map((series) => series.id));
        }

        const undoToken = this.deps.undo.save({ kind: "delete", userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, entries: rows, series: emptied });
        return { removed: rows.length, undoToken };
      }),
    );
  }
}

/** Acerta (NOK → OK) exatamente os lançamentos escolhidos, num lote atômico. */
export class SettleEntriesUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(ids: string[]) {
    const unique = [...new Set(ids)];

    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        const settled = await family.setStatus(unique, "PENDING", "SETTLED");

        if (settled !== unique.length) {
          throw new FamilyEditError("Algum lançamento escolhido já estava acertado ou não existe mais. Nada foi alterado; atualize a página.");
        }

        const undoToken = this.deps.undo.save({ kind: "settle", userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, ids: unique });
        return { settled, undoToken };
      }),
    );
  }
}

/** Volta um acerto, inclusive antigo, a pendente sem reenviar os demais campos. */
export class ReopenEntryUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(id: string) {
    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        if ((await family.setStatus([id], "SETTLED", "PENDING")) !== 1) {
          throw new FamilyEditError("Este lançamento já está pendente ou não existe mais. Atualize a página.");
        }

        return { undoToken: this.deps.undo.save({ kind: "reopen", userId: this.deps.userId, expiresAt: this.deps.clock.now().getTime() + UNDO_TTL_MS, ids: [id] }) };
      }),
    );
  }
}

/** Desfaz uma exclusão, um acerto ou uma reversão recente do mesmo usuário. */
export class UndoFamilyChangeUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(token: string) {
    return expected(async () => {
      const entry = this.deps.undo.read(token);

      if (!entry || entry.expiresAt < this.deps.clock.now().getTime()) {
        this.deps.undo.delete(token);
        throw new FamilyEditError(UNDO_EXPIRED);
      }

      // O retrato só volta para o próprio dono.
      if (entry.userId !== this.deps.userId) {
        throw new FamilyEditError(UNDO_EXPIRED);
      }

      await this.deps.unitOfWork.run(async (family) => {
        if (entry.kind === "settle") {
          await family.setStatus(entry.ids, "SETTLED", "PENDING");
          return;
        }

        if (entry.kind === "reopen") {
          if ((await family.setStatus(entry.ids, "PENDING", "SETTLED")) !== entry.ids.length) {
            throw new FamilyEditError("O lançamento mudou. Não é mais possível desfazer esta reversão.");
          }
          return;
        }

        await family.restore(entry.series, entry.entries);
      });

      this.deps.undo.delete(token);
    });
  }
}

/** Renomeia uma pessoa; o nome continua único entre as pessoas do usuário. */
export class RenameContactUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(id: string, raw: string) {
    const { name, normalizedName } = contactName(raw);

    return expected(async () => {
      try {
        await this.deps.unitOfWork.run(async (family) => {
          if ((await family.renameContact(id, name, normalizedName)) !== 1) {
            throw new FamilyEditError(CONTACT_NOT_FOUND);
          }
        });
      } catch (error) {
        if (error instanceof FamilyUniqueConflict) {
          throw new FamilyEditError(`Já existe uma pessoa chamada ${name}.`);
        }
        throw error;
      }
    });
  }
}

/** Inclui uma pessoa sem lançamentos, como "Outros" (reaproveita a de mesmo nome). */
export class CreateContactUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(name: string) {
    return expected(() => this.deps.unitOfWork.run((family) => resolveContact(family, { newContactName: name })));
  }
}

/** Remove uma pessoa sem lançamentos; com lançamentos, recusa. */
export class DeleteContactUseCase {
  constructor(private readonly deps: FamilyDependencies) {}

  execute(id: string) {
    return expected(() =>
      this.deps.unitOfWork.run(async (family) => {
        if ((await family.contactUsage(id)) > 0) {
          throw new FamilyEditError("Esta pessoa tem lançamentos: exclua ou mude a pessoa deles antes.");
        }

        if ((await family.deleteContact(id)) !== 1) {
          throw new FamilyEditError(CONTACT_NOT_FOUND);
        }
      }),
    );
  }
}
