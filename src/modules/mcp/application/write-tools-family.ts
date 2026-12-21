import { z } from "zod";

import { centsToDecimal, decimalToCents } from "@/lib/money";
import { getFamilyDb } from "@/modules/family-expenses/application/family-db";
import {
  createContact,
  createEntry,
  deleteContact,
  deleteEntries,
  renameContact,
  reopenEntry,
  settleEntries,
  updateEntry,
  updateSeries,
} from "@/modules/family-expenses/application/family-editing";
import {
  createContactSchema,
  createEntrySchema,
  deleteContactSchema,
  entryIdsSchema,
  familyId,
  renameContactSchema,
  reopenEntrySchema,
  settleEntriesSchema,
  updateEntrySchema,
  updateSeriesSchema,
} from "@/modules/family-expenses/application/family-input";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  MAX_RECEIPT_ROWS,
  resolveFamilySeries,
  snapshotFamilyContacts,
  snapshotFamilyEntries,
  snapshotFamilySeries,
  type Changes,
  type FamilyScope,
} from "@/modules/mcp/application/change-report";
import { confirmationField, ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, FAMILY_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";

// Ferramentas de escrita de Gastos familiares (spec 111, fase 2). Cada uma chama a mesma função de
// `family-editing.ts` que a Server Action da tela chama, com o mesmo esquema de entrada (`family-input.ts`):
// as regras (valor positivo, série, acertados que não mudam, pessoa com lançamentos) são as da tela. A
// concessão `FAMILY_EXPENSES` é conferida por `getFamilyDb` antes de qualquer leitura ou gravação, inclusive
// na primeira etapa das ferramentas que apagam. Nenhuma grava direto no banco. Dinheiro em reais como texto;
// competência 'AAAA-MM'; os ids vêm de consultar_tabela (family_entries, family_series, family_contacts).

type Row = Record<string, unknown>;

/** Os retratos do "antes e depois": o que a operação toca e a lista de pessoas (curta, vai inteira). */
function readers(db: PrismaClient, scope: FamilyScope | null) {
  return {
    ...(scope ? { lancamentos: () => snapshotFamilyEntries(db, scope), series: () => snapshotFamilySeries(db, scope) } : {}),
    pessoas: () => snapshotFamilyContacts(db),
  };
}

type Outcome = { message: string; extra?: Record<string, unknown> };

/** Grava com o "antes e depois" do escopo, atualiza a tela e monta a resposta. */
async function inFamily<T>(
  context: ToolContext,
  scope: FamilyScope | null,
  operation: () => Promise<T>,
  describe: (result: T, changes: Record<string, Changes>) => Outcome,
) {
  const { result, changes } = await asOwner(context, async () => {
    // Confere a concessão da área antes de ler ou gravar: sem ela, o pedido é recusado aqui.
    const db = await getFamilyDb();
    // As séries do escopo são fixadas antes de gravar: o "depois" olha as mesmas, e uma série que continua
    // existindo (apagou-se só uma parcela) não é dada como removida.
    return withChanges(readers(db, scope ? await resolveFamilySeries(db, scope) : null), operation);
  });
  await refreshScreens(FAMILY_SCREENS);
  const { message, extra } = describe(result, changes);
  return writeOutput(message, changes, extra);
}

/** Lê para a primeira etapa (sem gravar), com a concessão da área conferida. */
function readingAs<T>(context: ToolContext, read: (db: PrismaClient) => Promise<T>) {
  return asOwner(context, async () => read(await getFamilyDb()));
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

const PREVIEW_ROWS = 50;

/** O resumo de uma lista de lançamentos para o usuário conferir: quantos, quanto e as primeiras linhas. */
function describeEntries(rows: readonly Row[]) {
  let receivable = 0;
  let payable = 0;

  for (const row of rows) {
    const cents = decimalToCents(String(row.valorBrl));
    if (row.tipo === "RECEIVABLE") receivable += cents;
    else payable += cents;
  }

  return {
    quantidade: rows.length,
    totalQueDevemAoUsuarioBrl: centsToDecimal(receivable),
    totalQueOUsuarioDeveBrl: centsToDecimal(payable),
    lancamentos: rows.slice(0, PREVIEW_ROWS),
    ...(rows.length > PREVIEW_ROWS ? { lancamentosOmitidos: rows.length - PREVIEW_ROWS } : {}),
  };
}

const createEntryTool: ToolDefinition = {
  name: "criar_lancamento_familia",
  title: "Criar lançamento de Gastos familiares",
  access: "write",
  description:
    "Inclui um lançamento (ou uma série) de Gastos familiares, como o botão 'Incluir' da tela. 'competence' é o mês 'AAAA-MM' (não a data da compra). 'direction': RECEIVABLE = a pessoa deve ao usuário (DEVE), PAYABLE = o usuário deve à pessoa (DEVO). 'amount' é sempre positivo, em reais como texto ('825.00' ou '825,00'). 'status': PENDING (NOK) ou SETTLED (OK). Pessoa: contact.contactId (existente, de family_contacts) ou contact.newContactName (reaproveita a pessoa de mesmo nome ou cria). 'repeat': null para um lançamento só; com {kind: 'INSTALLMENTS' | 'MONTHLY', count: 2 a 120} gera a série inteira, uma competência por mês a partir de 'competence', todas PENDING. 'requestId': gere um UUID novo para cada pedido do usuário (por exemplo, crypto.randomUUID()); repetir a chamada com o MESMO requestId não duplica, então reenvie o mesmo requestId se a conexão falhar e use outro só para um lançamento diferente.",
  schema: createEntrySchema,
  async run(args: z.infer<typeof createEntrySchema>, context) {
    const { amount: amountCents, ...rest } = args;
    // O requestId vira o id do lançamento (ou da série): é o que delimita o "antes e depois".
    const scope: FamilyScope = { entryIds: [args.requestId], seriesId: args.requestId };

    return inFamily(
      context,
      scope,
      () => createEntry({ ...rest, amountCents }),
      (result) =>
        result.repeated
          ? { message: "Este lançamento já tinha sido incluído (mesmo requestId): nada foi gravado de novo.", extra: { repetido: true } }
          : { message: result.created === 1 ? "Lançamento incluído." : `${plural(result.created, "lançamento incluído", "lançamentos incluídos")}.`, extra: { repetido: false, criados: result.created } },
    );
  },
};

const updateEntryTool: ToolDefinition = {
  name: "editar_lancamento_familia",
  title: "Editar lançamento de Gastos familiares",
  access: "write",
  description:
    "Edita um lançamento só (mesmo dentro de uma série), como o formulário de edição da tela: envie todos os campos (id, competence, description, contact, direction, amount e status), não só os que mudam. 'id' é family_entries.id. Mesmos formatos de criar_lancamento_familia. Para mudar toda a série use editar_serie_familia; para só acertar ou reabrir, quitar_lancamentos_familia e reabrir_lancamento_familia.",
  schema: updateEntrySchema,
  async run(args: z.infer<typeof updateEntrySchema>, context) {
    const { id, amount: amountCents, ...rest } = args;
    return inFamily(
      context,
      { entryIds: [id] },
      () => updateEntry(id, { ...rest, amountCents }),
      () => ({ message: "Lançamento salvo." }),
    );
  },
};

const updateSeriesTool: ToolDefinition = {
  name: "editar_serie_familia",
  title: "Editar série de Gastos familiares",
  access: "write",
  description:
    "Edita a série inteira (parcelas ou meses gerados juntos): os lançamentos PENDING recebem a descrição, a pessoa, o tipo, o valor e a competência pela posição na série; os SETTLED ficam como estão; uma 'count' maior cria pendentes no fim e uma menor tira pendentes do fim (a série não pode ficar menor que o maior número já acertado, e o mês inicial só muda sem acertados). 'seriesId' é family_series.id (o mesmo de family_entries.seriesId); 'kind' é INSTALLMENTS ou MONTHLY; 'competence' é o mês da primeira parcela; os demais campos como em criar_lancamento_familia.",
  schema: updateSeriesSchema,
  async run(args: z.infer<typeof updateSeriesSchema>, context) {
    const { seriesId, amount: amountCents, ...rest } = args;
    return inFamily(
      context,
      { seriesId },
      () => updateSeries(seriesId, { ...rest, amountCents }),
      (result) => ({
        message: "Série salva.",
        extra: { pendentesAtualizados: result.updated, novos: result.created, excluidos: result.removed },
      }),
    );
  },
};

const deleteEntriesInput = z
  .object({
    ids: entryIdsSchema.optional().describe("Ids (family_entries.id) dos lançamentos a apagar, de 1 a 1000. Use este OU seriesId."),
    seriesId: familyId.optional().describe("Id da série: apaga os lançamentos PENDING dela (os acertados ficam). Use este OU ids."),
    confirmacao: confirmationField,
  })
  .refine((value) => (value.ids === undefined) !== (value.seriesId === undefined), { message: "Informe ids ou seriesId, só um dos dois." });

type DeleteEntriesArgs = z.infer<typeof deleteEntriesInput>;

function deletionScope(args: DeleteEntriesArgs): FamilyScope {
  return args.ids ? { entryIds: args.ids } : { seriesId: args.seriesId };
}

/**
 * Quem apaga dados só pode apagar o que o recibo ("antes") devolve inteiro: não há desfazer pelo MCP, e o antes e depois
 * é o que o Claude tem para refazer. Acima do limite, a exclusão é recusada antes de gravar, para o Claude apagar em lotes.
 */
function assertFitsReceipt(count: number) {
  if (count > MAX_RECEIPT_ROWS) {
    throw new ToolInputError(
      `Esta exclusão atinge ${count} lançamentos; o máximo por chamada é ${MAX_RECEIPT_ROWS}, para o recibo com o antes de cada um vir completo. Apague em lotes de até ${MAX_RECEIPT_ROWS}, por ids (family_entries.id).`,
    );
  }
}

const deleteEntriesTool: ToolDefinition = {
  name: "apagar_lancamentos_familia",
  title: "Apagar lançamentos de Gastos familiares",
  access: "write",
  destructive: true,
  description:
    "Apaga lançamentos de Gastos familiares: os de 'ids' (todos têm de existir) ou os PENDING de uma série ('seriesId'; os acertados ficam). Uma série que fica sem lançamentos some junto. Até 100 lançamentos por chamada (acima disso, apague em lotes por ids). Funciona em duas etapas: a primeira chamada não grava e devolve o resumo (quantos, quanto e quais) e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>. Para reverter, recrie os lançamentos com os valores de 'antes'.",
  schema: deleteEntriesInput,
  async preview(args: DeleteEntriesArgs, context) {
    const rows = await readingAs(context, async (db) => [...(await snapshotFamilyEntries(db, deletionScope(args))).values()]);
    assertFitsReceipt(args.ids ? new Set(args.ids).size : rows.filter((row) => row.situacao === "PENDING").length);

    if (args.ids) {
      if (rows.length !== new Set(args.ids).size) {
        throw new ToolInputError("Algum lançamento não foi encontrado. Confira os ids com consultar_tabela (family_entries).");
      }

      return { resumo: { acao: "Apagar estes lançamentos (uma série que ficar vazia some junto)", ...describeEntries(rows) } };
    }

    const pending = rows.filter((row) => row.situacao === "PENDING");

    if (pending.length === 0) {
      throw new ToolInputError("Esta série não tem lançamentos pendentes para apagar. Confira o id com consultar_tabela (family_series).");
    }

    return {
      resumo: {
        acao: "Apagar os lançamentos PENDING da série (os acertados ficam)",
        ficamNaSerie: rows.length - pending.length,
        ...describeEntries(pending),
      },
    };
  },
  async run(args: DeleteEntriesArgs, context) {
    return inFamily(
      context,
      deletionScope(args),
      async () => {
        // De novo na gravação: o estado pode ter mudado desde a primeira etapa (a série pode ter ganhado pendentes).
        const db = await getFamilyDb();
        assertFitsReceipt(args.ids ? new Set(args.ids).size : await db.familyEntry.count({ where: { seriesId: args.seriesId, status: "PENDING" } }));
        return deleteEntries(args.ids ? { ids: args.ids } : { seriesId: args.seriesId as string });
      },
      (result) => ({ message: result.removed === 1 ? "Lançamento apagado." : `${plural(result.removed, "lançamento apagado", "lançamentos apagados")}.` }),
    );
  },
};

const settleEntriesTool: ToolDefinition = {
  name: "quitar_lancamentos_familia",
  title: "Acertar lançamentos de Gastos familiares",
  access: "write",
  description:
    "Acerta (PENDING → SETTLED, 'OK') exatamente os lançamentos de 'ids', num lote atômico: se algum já estiver acertado, não existir ou for de outra conta, nada muda e a mensagem explica. Para voltar um acerto, reabrir_lancamento_familia (um lançamento por vez).",
  schema: settleEntriesSchema,
  async run(args: z.infer<typeof settleEntriesSchema>, context) {
    return inFamily(
      context,
      { entryIds: args.ids },
      () => settleEntries(args.ids),
      (result) => ({ message: result.settled === 1 ? "Lançamento acertado." : `${plural(result.settled, "lançamento acertado", "lançamentos acertados")}.` }),
    );
  },
};

const reopenEntryTool: ToolDefinition = {
  name: "reabrir_lancamento_familia",
  title: "Reabrir lançamento de Gastos familiares",
  access: "write",
  description: "Volta um lançamento acertado (SETTLED) a pendente (PENDING), como a reversão de acerto da tela. 'id' é family_entries.id; já pendente ou inexistente é recusado.",
  schema: reopenEntrySchema,
  async run(args: z.infer<typeof reopenEntrySchema>, context) {
    return inFamily(
      context,
      { entryIds: [args.id] },
      () => reopenEntry(args.id),
      () => ({ message: "Lançamento voltou a pendente." }),
    );
  },
};

const createContactTool: ToolDefinition = {
  name: "criar_contato_familia",
  title: "Criar pessoa de Gastos familiares",
  access: "write",
  description:
    "Inclui uma pessoa (contato do dono, não uma conta de login) sem lançamentos. Se já existe uma pessoa com o mesmo nome (sem diferenciar maiúsculas, acentos e espaços repetidos), nada é criado e a resposta avisa. Em criar_lancamento_familia a pessoa nova também pode ser criada na hora, por contact.newContactName.",
  schema: createContactSchema,
  async run(args: z.infer<typeof createContactSchema>, context) {
    return inFamily(
      context,
      null,
      () => createContact(args.name),
      (contactId, changes) => ({
        message: changes.pessoas ? "Pessoa incluída." : "Esta pessoa já existia: nada foi criado.",
        extra: { pessoaId: contactId },
      }),
    );
  },
};

const renameContactTool: ToolDefinition = {
  name: "renomear_contato_familia",
  title: "Renomear pessoa de Gastos familiares",
  access: "write",
  description: "Renomeia uma pessoa ('id' é family_contacts.id). O nome continua único entre as pessoas do dono: um nome que já existe é recusado.",
  schema: renameContactSchema,
  async run(args: z.infer<typeof renameContactSchema>, context) {
    return inFamily(
      context,
      null,
      () => renameContact(args.id, args.name),
      () => ({ message: "Pessoa renomeada." }),
    );
  },
};

const deleteContactInput = deleteContactSchema.extend({ confirmacao: confirmationField });
const deleteContactTool: ToolDefinition = {
  name: "excluir_contato_familia",
  title: "Excluir pessoa de Gastos familiares",
  access: "write",
  destructive: true,
  description:
    "Exclui uma pessoa ('id' é family_contacts.id) que não tem lançamentos nem séries; com lançamentos, é recusada (apague ou mude a pessoa deles antes). Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>.",
  schema: deleteContactInput,
  async preview(args: z.infer<typeof deleteContactInput>, context) {
    const found = await readingAs(context, async (db) => {
      const contact = (await snapshotFamilyContacts(db)).get(args.id);
      const [entries, series] = await Promise.all([
        db.familyEntry.count({ where: { contactId: args.id } }),
        db.familySeries.count({ where: { contactId: args.id } }),
      ]);
      return { contact, entries, series };
    });

    if (!found.contact) {
      throw new ToolInputError("Pessoa não encontrada. Confira o id com consultar_tabela (family_contacts).");
    }

    if (found.entries + found.series > 0) {
      throw new ToolInputError(
        `Esta pessoa tem ${plural(found.entries, "lançamento", "lançamentos")} e ${plural(found.series, "série", "séries")}: apague ou mude a pessoa deles antes de excluí-la.`,
      );
    }

    return { resumo: { acao: "Excluir a pessoa (sem lançamentos)", pessoa: found.contact } };
  },
  async run(args: z.infer<typeof deleteContactInput>, context) {
    return inFamily(
      context,
      null,
      () => deleteContact(args.id),
      () => ({ message: "Pessoa excluída." }),
    );
  },
};

export const FAMILY_WRITE_TOOLS: readonly ToolDefinition[] = [
  createEntryTool,
  updateEntryTool,
  updateSeriesTool,
  deleteEntriesTool,
  settleEntriesTool,
  reopenEntryTool,
  createContactTool,
  renameContactTool,
  deleteContactTool,
];
