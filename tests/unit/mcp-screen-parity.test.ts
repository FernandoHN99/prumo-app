import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { TOOLS } from "@/modules/mcp/application/registry";

// Spec 148: tudo que a tela grava tem uma ferramenta no MCP ou um motivo para ficar só na tela. Uma ação ou rota nova
// quebra este teste até alguém decidir: acrescente a ferramenta equivalente ou o motivo.

type Decision = { tools: string[] } | { screenOnly: string };
const tools = (...names: string[]): Decision => ({ tools: names });
const screenOnly = (reason: string): Decision => ({ screenOnly: reason });

const UNDO = screenOnly("o MCP não tem desfazer (spec 111): aplica-se a operação inversa");
const BACKUP = screenOnly("restaurar substitui uma área inteira (specs 111 e 143)");
const connectionProtocol = screenOnly("é o próprio protocolo da conexão");

const ACTIONS: Record<string, Decision> = {
  setAreaEnabledAction: screenOnly("o assistente não amplia o próprio acesso (specs 111 e 143)"),
  revokeMcpConnectionAction: screenOnly("as conexões são geridas só pelo usuário (spec 111)"),
  loadRunHistoryAction: screenOnly("diagnóstico das cotações, compartilhado entre os usuários"),
  acknowledgeRolloverNoticeAction: screenOnly("é o OK do usuário num aviso da tela"),
  previewUsdEntryAction: screenOnly("prévia do formulário: registrar_movimentacao já completa e devolve o câmbio usado"),
  undoChangeAction: UNDO,
  undoFamilyChangeAction: UNDO,
  undoIncomeChangeAction: UNDO,
  undoOvertimeChangeAction: UNDO,
  // Investimentos
  addPositionAction: tools("incluir_posicao"),
  editPositionAction: tools("editar_posicao"),
  removePositionAction: tools("remover_posicao"),
  saveQuotesAction: tools("salvar_cotacoes_manuais"),
  setMonthOpenAction: tools("definir_mes_aberto"),
  cloneLatestMonthAction: tools("criar_competencia_a_partir_da_anterior"),
  startPortfolioAction: tools("virar_mes"),
  addTransactionAction: tools("registrar_movimentacao"),
  updateTransactionAction: tools("corrigir_movimentacao"),
  removeTransactionAction: tools("apagar_movimentacao"),
  liquidatePositionAction: tools("liquidar_posicao"),
  loadTargetEditorAction: tools("criar_metas_padrao", "alocacao_vs_metas"),
  saveTargetPlanAction: tools("salvar_metas_alocacao"),
  // Gastos familiares
  createFamilyEntryAction: tools("criar_lancamento_familia"),
  updateFamilyEntryAction: tools("editar_lancamento_familia"),
  updateFamilySeriesAction: tools("editar_serie_familia"),
  deleteFamilyEntriesAction: tools("apagar_lancamentos_familia"),
  settleFamilyEntriesAction: tools("quitar_lancamentos_familia"),
  reopenFamilyEntryAction: tools("reabrir_lancamento_familia"),
  createFamilyContactAction: tools("criar_contato_familia"),
  renameFamilyContactAction: tools("renomear_contato_familia"),
  deleteFamilyContactAction: tools("excluir_contato_familia"),
  // Renda e horas extras
  saveIncomeMonthAction: tools("salvar_mes_recebimento", "salvar_holerite_detalhado", "apagar_holerite_detalhado", "apagar_pdf_holerite"),
  deleteIncomeMonthAction: tools("apagar_mes_recebimento"),
  saveOvertimeEntryAction: tools("salvar_hora_extra", "corrigir_dias_folha"),
  deleteOvertimeMonthAction: tools("apagar_horas_extras_mes"),
  saveOvertimeRulesAction: tools("salvar_regras_horas_extras"),
  // Saúde
  createMedicationAction: tools("salvar_remedio"),
  updateMedicationAction: tools("salvar_remedio"),
  archiveMedicationAction: tools("salvar_remedio"),
  deleteMedicationAction: tools("excluir_remedio"),
  registerDoseAction: tools("registrar_doses"),
  updateDoseAction: tools("corrigir_dose"),
  deleteDoseAction: tools("apagar_doses"),
  // Dieta
  savePlanAction: tools("salvar_dieta"),
  saveItemMacrosAction: tools("salvar_macros_dieta"),
  deletePlanAction: tools("apagar_da_dieta"),
  saveCheckInAction: tools("salvar_checkin"),
  deleteCheckInAction: tools("apagar_da_dieta"),
  savePhaseAction: tools("salvar_fase_dieta"),
  deletePhaseAction: tools("apagar_da_dieta"),
  saveEventAction: tools("salvar_evento_dieta"),
  deleteEventAction: tools("apagar_da_dieta"),
  saveAdjustmentAction: tools("salvar_ajuste_dieta"),
  deleteAdjustmentAction: tools("apagar_da_dieta"),
  removePlanFileAction: tools("apagar_da_dieta"),
  deleteFoodAction: tools("apagar_da_dieta"),
  listFoodsAction: tools("consultar_tabela"),
  updatePhotoAction: tools("salvar_foto_dieta"),
  deletePhotoAction: tools("apagar_da_dieta"),
};

const ROUTES: Record<string, Decision> = {
  "auth/[...all]": screenOnly("entrar, criar conta e senha são só do usuário"),
  "mcp": connectionProtocol,
  "mcp/arquivos": screenOnly("é por onde o próprio assistente envia arquivos"),
  "oauth/token": connectionProtocol,
  "oauth/revoke": connectionProtocol,
  "oauth/register": connectionProtocol,
  "quotes/open-check": screenOnly("checagem automática da abertura do app; virar_mes e criar_metas_padrao fazem o que ela grava"),
  "quotes/ticker-check": tools("verificar_ticker"),
  "backup/arquivos": BACKUP,
  "backup/restore": BACKUP,
  "gastos-familiares/backup/restore": BACKUP,
  "saude/backup/restore": BACKUP,
  "recebimentos/backup/restore": BACKUP,
  "dieta/backup/restore": BACKUP,
  "treinos/backup/restore": BACKUP,
  "recuperacao/backup/restore": BACKUP,
  "recebimentos/holerite": tools("enviar_pdf_holerite"),
  "recebimentos/horas-extras/importar": tools("importar_folha_horas"),
  "dieta/fotos": tools("enviar_foto_dieta"),
  "dieta/planos/[id]/arquivo": tools("enviar_pdf_dieta", "apagar_da_dieta"),
};

const read = (file: string) => readFileSync(file, "utf8");

function screenActions() {
  const folder = "src/app/actions";
  return readdirSync(folder)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) => [...read(path.join(folder, name)).matchAll(/^export (?:async function|const) (\w+Action)\b/gm)].map((match) => match[1]));
}

function writingRoutes() {
  const folder = "src/app/api";
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => path.basename(name) === "route.ts" && /export (?:async function |const )(?:\{[^}]*)?\b(?:POST|PUT|PATCH|DELETE)\b/.test(read(path.join(folder, name))))
    .map((name) => path.dirname(name).split(path.sep).join("/"));
}

test("toda ação da tela tem ferramenta no MCP ou motivo para ficar de fora", () => {
  assert.deepEqual(screenActions().sort(), Object.keys(ACTIONS).sort());
});

test("toda rota que grava tem ferramenta no MCP ou motivo para ficar de fora", () => {
  assert.deepEqual(writingRoutes().sort(), Object.keys(ROUTES).sort());
});

test("as ferramentas citadas existem", () => {
  const known = new Set(TOOLS.map((tool) => tool.name));
  const cited = [...Object.values(ACTIONS), ...Object.values(ROUTES)].flatMap((decision) => ("tools" in decision ? decision.tools : []));
  assert.deepEqual(cited.filter((name) => !known.has(name)), []);
});
