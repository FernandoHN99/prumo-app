import { z } from "zod";

import {
  negotiateProtocolVersion,
  parseMessage,
  RPC_ERRORS,
  rpcError,
  rpcResult,
  type JsonRpcResponse,
} from "@/modules/mcp/domain/jsonrpc";
import { createConfirmationCode, readConfirmationCode } from "@/modules/mcp/domain/confirmation";
import { QueryError } from "@/modules/mcp/domain/query";
import { READ_SCOPE, scopeAllows, WRITE_SCOPE } from "@/modules/mcp/domain/tokens";
import { attachmentFormat } from "@/modules/mcp/application/file-kit";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { TOOLS } from "@/modules/mcp/application/registry";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { createToolContext } from "@/modules/mcp/application/tools";

// Servidor MCP "Streamable HTTP" sem estado (spec 109): cada POST traz uma mensagem
// (ou um lote) JSON-RPC e recebe JSON de volta. Nada é lembrado entre chamadas; o
// usuário vem do token.

export const SERVER_INFO = { name: "prumo", title: "Prumo", version: "1.0.0" } as const;

const READ_ONLY_INTRO =
  "Dados financeiros pessoais do usuário, do aplicativo Prumo, SOMENTE LEITURA. Cada chamada enxerga apenas a conta que autorizou a conexão.";

const WRITE_INTRO =
  "Dados financeiros pessoais do usuário, do aplicativo Prumo, com LEITURA E ESCRITA: esta conexão pode lançar e alterar dados. Cada chamada enxerga e altera apenas a conta que autorizou a conexão.";

/** Regras das ferramentas que gravam (spec 111); só vão para conexões com o escopo `escrita`. */
const WRITE_RULES = [
  "ESCRITA: as ferramentas de escrita aplicam as mesmas regras e validações das telas do app (competência fechada não edita, rateio soma 100%, etc.); a mensagem de erro explica o que corrigir.",
  "Antes de gravar, leia o estado atual com consultar_tabela e use os ids reais (competência, posição, conta, ativo). Pergunte ao usuário o que ele não disse (valores, datas, conta): nunca invente.",
  "Gravações que apagam (posições, movimentações, lançamentos e pessoas de Gastos familiares, meses de Renda e de horas extras, PDFs de holerite, doses e remédios, registros da Dieta), liquidam ou fecham competência funcionam em DUAS ETAPAS: a primeira chamada NÃO grava; devolve um resumo e um codigo_de_confirmacao. Mostre o resumo ao usuário e só repita a chamada, com os mesmos argumentos e confirmacao=<código>, depois do 'sim' dele. O código vale 10 minutos e só para aqueles argumentos. Importar a folha de horas também tem duas etapas: na segunda, envie o mesmo arquivo de novo (15 minutos).",
  "Gastos familiares (exige a concessão da área): a competência é o mês 'AAAA-MM'; o valor é sempre positivo e o tipo diz quem deve (RECEIVABLE: a pessoa deve ao usuário; PAYABLE: o usuário deve à pessoa). Ao criar um lançamento gere um UUID novo em requestId para cada pedido do usuário; se a conexão falhar, reenvie o MESMO requestId e nada duplica.",
  "Renda e horas extras (exigem a concessão da área): o mês de Renda é único por competência 'AAAA-MM'; para corrigir um mês já lançado use o id dele e reenvie a lista inteira de holerites e de entradas (o que não vier é removido). As horas pagas só entram de meses de trabalho já declarados em salvar_hora_extra. Ao lançar mês ou declarar horas gere um UUID novo em requestId para cada pedido do usuário; se a conexão falhar, reenvie o MESMO requestId. O holerite linha a linha fica em income_statements e income_statement_lines: se o usuário mandar o PDF na conversa, transcreva-o com salvar_holerite_detalhado (num mês já lançado), sem nome, CPF ou conta. O PDF em si se guarda com enviar_pdf_holerite e sai com apagar_pdf_holerite. A folha de horas .xlsx entra com importar_folha_horas (resumo primeiro; grava só depois do sim do usuário), e o tipo de um dia dela se troca com corrigir_dias_folha.",
  "Saúde (exige a área ligada): registrar_doses grava até 200 doses por chamada, cada uma com um requestId novo (reenvie o mesmo se a conexão falhar); takenAt em hora de São Paulo ('AAAA-MM-DDTHH:mm') ou com fuso; sem amount vale a dose padrão do remédio. Nunca invente datas, horas ou motivos: pergunte ao usuário.",
  "Dieta (exige a área ligada): para criar, gere um UUID novo em requestId (reenvie o mesmo se a conexão falhar); para alterar, envie o id e só os campos que mudam. Ao receber o PDF de uma dieta, cadastre com salvar_dieta e já preencha as calorias e os macros de cada alimento, com a fonte (a ordem das fontes está na descrição da ferramenta). Se o usuário mandar as fotos do check-in, guarde-as com enviar_foto_dieta (uma por chamada, depois de salvar_checkin), e o arquivo PDF da dieta com enviar_pdf_dieta. As duas aceitam o anexo da conversa ou, sem ele, devolvem como enviar e o link da tela.",
  "Cada gravação devolve 'mudancas' com o antes e o depois. Não existe desfazer pelo MCP: para reverter, aplique a operação inversa (por exemplo, apagar o aporte lançado por engano). Se uma chamada de escrita falhar por conexão, confira com consultar_tabela se ela já foi feita antes de repetir.",
];

const SHARED_LINES = [
  "Comece por listar_tabelas: ela mostra as áreas, as tabelas, as colunas e o total de linhas.",
  "Investimentos: a carteira é mensal. portfolio_months são as competências (dia 1 do mês; DRAFT = aberto, REVIEWED = fechado); cada linha de positions pertence a uma competência e traz o valor em reais (totalBrl); position_transactions são aportes, retiradas e rendimentos; target_plans e allocation_targets são as metas de alocação.",
  "Para os números exatos das telas (patrimônio, variações, rendimento, alocação contra metas), prefira visao_geral_investimentos e alocacao_vs_metas a recalcular por consulta. Para uma posição (rendimento, preço médio, dólar, histórico), use detalhe_posicao; para escolher um título do Tesouro, listar_titulos_tesouro.",
  "Renda e horas extras (exigem a área ligada): para entradas, saídas, médias e balanço do ano, use resumo_renda; para horas pagas, em aberto e prazos, resumo_horas_extras.",
  "Calculadoras (cada uma exige a própria área): calcular_clt_pj e calcular_dieta só fazem a conta com o que o usuário disser; não leem nem gravam os dados dele.",
  "Projeção (quanto o patrimônio pode valer, ou quando chega a um valor): use projecao_patrimonio em vez de calcular. É uma estimativa.",
  "Previdência (exige a área ligada): para o limite do PGBL, quanto falta aportar e a renda tributável do ano, use resumo_previdencia. A renda conta no ano em que é recebida (o holerite de um mês no mês seguinte; férias no mês do pagamento): somar income_payslips pelo mês trabalhado dá outro número.",
  "Dinheiro vem como texto decimal em reais (ex.: '1234.50'); datas em ISO 8601; competências são o dia 1 do mês. Gastos familiares guardam o valor sempre positivo e o sinal vem do tipo (RECEIVABLE a receber, PAYABLE a pagar).",
  "Em income_months, as colunas net_income e meal_voucher estão sem uso (o líquido é de cada holerite, em income_payslips).",
  "Saúde (exige a área ligada): medications são os remédios (dose padrão e unidade) e medication_doses as doses tomadas; takenAt é UTC e o dia do usuário é o de São Paulo. Para quanto o usuário tomou por dia ou por mês, use resumo_remedios.",
  "Dieta (exige a área ligada): para calorias, macros, peso e como foi cada período, use resumo_dieta (o usuário se refere ao check-in pelo número, como #31); para as refeições de uma dieta, detalhe_dieta. Um check-in abre um período até o próximo, e o relato do seguinte conta como ele foi. Os números de cada alimento ficam gravados no app, com a fonte: não os recalcule.",
  "Treinos (exige a área ligada, só leitura): gasto de calorias e treinos vindos da Garmin; use resumo_treinos para as médias por semana. O gasto total do dia já inclui os treinos, e a caloria da dieta é a planejada, não a ingerida.",
  "Recuperação (exige a área ligada, só leitura): sono, HRV, frequência em repouso, Body Battery ao acordar e estresse vindos da Garmin; use resumo_recuperacao. São números do relógio, não diagnóstico.",
  "Use limite e deslocamento para paginar. Não invente dados: se uma tabela não tiver o que falta, diga.",
];

/** As instruções do `initialize`: as da leitura para todos e, só com o escopo `escrita`, as regras de gravação. */
export function serverInstructions(scope: string): string {
  return scopeAllows(scope, WRITE_SCOPE)
    ? [WRITE_INTRO, ...SHARED_LINES, ...WRITE_RULES].join("\n")
    : [READ_ONLY_INTRO, ...SHARED_LINES].join("\n");
}

const isWriteTool = (tool: ToolDefinition) => tool.access === "write";

/** Ferramentas visíveis para o escopo da conexão: as de escrita só aparecem para quem pode gravar. */
function visibleTools(scope: string) {
  const canWrite = scopeAllows(scope, WRITE_SCOPE);
  return TOOLS.filter((tool) => !isWriteTool(tool) || canWrite);
}

function toolsList(scope: string) {
  return visibleTools(scope).map((tool) => {
    // `io: "input"`: os esquemas de entrada têm `transform` (dinheiro vira centavos), e só o lado de
    // entrada é o que o assistente precisa enviar.
    const inputSchema = z.toJSONSchema(tool.schema, { io: "input" }) as Record<string, unknown>;
    delete inputSchema.$schema;
    const writes = isWriteTool(tool);
    // O que o ChatGPT lê para saber que a ferramenta pede OAuth e qual escopo (spec 134), no campo e no `_meta`.
    // É só descrição: o escopo é conferido em `callTool`.
    const securitySchemes = [{ type: "oauth2", scopes: [writes ? WRITE_SCOPE : READ_SCOPE] }];

    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema,
      annotations: {
        readOnlyHint: !writes,
        destructiveHint: writes && tool.destructive === true,
        idempotentHint: !writes,
        openWorldHint: false,
      },
      securitySchemes,
      _meta: { securitySchemes, ...(tool.fileParams ? { "openai/fileParams": tool.fileParams } : {}) },
    };
  });
}

const READ_ONLY_CONNECTION =
  "Esta conexão só tem permissão de leitura. Para alterar dados, reautorize a conexão marcando 'Permitir que o assistente também altere meus dados' na tela de autorização (no Claude Code: /mcp, escolha o servidor e reconecte; no claude.ai e no ChatGPT: desconecte e conecte de novo).";

/** Esta chamada pede as duas etapas? Só as ferramentas que apagam, liquidam ou fecham. */
function needsConfirmation(tool: ToolDefinition, args: unknown) {
  return tool.requiresConfirmation ? tool.requiresConfirmation(args as never) : tool.destructive === true;
}

const MAX_RESPONSE_CHARS = 200_000;

/** Corta as linhas até a resposta caber, avisando como continuar. */
function fit(payload: unknown): string {
  let text = JSON.stringify(payload);

  if (text.length <= MAX_RESPONSE_CHARS || typeof payload !== "object" || payload === null) {
    return text;
  }

  const record = { ...(payload as Record<string, unknown>) };
  const rows = Array.isArray(record.linhas) ? record.linhas : Array.isArray(record.grupos) ? record.grupos : null;
  const key = Array.isArray(record.linhas) ? "linhas" : "grupos";

  if (!rows) {
    return JSON.stringify({ erro: "A resposta ficou grande demais. Use filtros ou escolha menos colunas." });
  }

  let keep = rows.length;

  while (keep > 1 && text.length > MAX_RESPONSE_CHARS) {
    keep = Math.floor(keep / 2);
    const offset = typeof record.deslocamento === "number" ? record.deslocamento : 0;
    text = JSON.stringify({
      ...record,
      [key]: rows.slice(0, keep),
      quantidade: keep,
      truncado: true,
      aviso: "Resposta cortada pelo tamanho. Peça menos colunas ou continue com 'deslocamento'.",
      ...(key === "linhas" ? { proximo_deslocamento: offset + keep } : {}),
    });
  }

  return text;
}

function textResult(text: string, isError = false) {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

async function callTool(tool: ToolDefinition, rawArguments: unknown, principal: McpPrincipal) {
  const started = Date.now();
  const writes = isWriteTool(tool);
  // Um anexo que chega fora do formato conta como "não veio" (spec 146): sem isto, o log não diz o que o cliente mandou.
  const files = tool.fileParams?.map((name) => attachmentFormat((rawArguments as Record<string, unknown> | null | undefined)?.[name]));
  // Auditoria (spec 111): uma linha por chamada, com a conexão, a ferramenta e o resultado; nunca os valores.
  const log = (extra: Record<string, unknown>) =>
    console.info(
      JSON.stringify({
        evento: "mcp",
        conexao: principal.connectionId,
        ferramenta: tool.name,
        acesso: writes ? "escrita" : "leitura",
        ...(files ? { anexo: files.join(",") } : {}),
        ms: Date.now() - started,
        ...extra,
      }),
    );

  // O escopo é conferido aqui, a cada chamada, e não só escondido na lista de ferramentas.
  if (writes && !scopeAllows(principal.scope, WRITE_SCOPE)) {
    log({ erro: "escopo" });
    return textResult(READ_ONLY_CONNECTION, true);
  }

  try {
    const parsed = tool.schema.safeParse(rawArguments ?? {});

    if (!parsed.success) {
      log({ erro: "argumentos" });
      return textResult(`Argumentos inválidos: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`).join("; ")}`, true);
    }

    const context = await createToolContext({ userId: principal.userId, connectionId: principal.connectionId, origin: principal.origin ?? "" });

    let state: string | null = null;

    if (writes && needsConfirmation(tool, parsed.data)) {
      state = (await tool.confirmationState?.(parsed.data as never, context)) ?? null;
      const confirmation = { userId: principal.userId, tool: tool.name, args: state === null ? parsed.data : { ...(parsed.data as object), __estado: state } };
      const supplied = (parsed.data as { confirmacao?: string }).confirmacao;

      if (!supplied) {
        // Primeira etapa: não grava. Mostra o que seria afetado e entrega o código da segunda.
        if (!tool.preview) {
          throw new Error(`A ferramenta ${tool.name} pede confirmação, mas não descreve o que seria afetado.`);
        }

        const preview = await tool.preview(parsed.data as never, context);
        log({ etapa: "previa" });
        return textResult(
          JSON.stringify({
            confirmacao_necessaria: true,
            nada_foi_alterado: true,
            resumo: preview.resumo,
            codigo_de_confirmacao: createConfirmationCode(confirmation, process.env.BETTER_AUTH_SECRET),
            valido_por_minutos: 10,
            instrucao:
              "Mostre o resumo ao usuário. Só se ele confirmar, chame esta ferramenta de novo com os mesmos argumentos e confirmacao igual ao codigo_de_confirmacao.",
          }),
        );
      }

      if (!readConfirmationCode(supplied, confirmation, process.env.BETTER_AUTH_SECRET)) {
        log({ erro: "confirmacao" });
        return textResult(
          "Código de confirmação inválido, vencido, de outros argumentos ou de algo que mudou desde o resumo. Chame a ferramenta sem 'confirmacao' para receber um resumo e um código novo.",
          true,
        );
      }
    }

    const output = await tool.run(parsed.data as never, context, state);
    log({ tabela: output.table, linhas: output.rows, ...(writes ? { etapa: output.stage ?? "execucao" } : {}) });
    return textResult(fit(output.payload));
  } catch (error) {
    if (error instanceof ToolInputError || error instanceof QueryError) {
      log({ erro: "pedido" });
      return textResult(error.message, true);
    }

    // A área não está ligada na Configuração do usuário (spec 121): não é falha do servidor.
    if (error instanceof ModuleAccessError) {
      log({ erro: "area" });
      return textResult(
        "Esta área não está ligada para este usuário. Ele liga as áreas na Configuração do aplicativo; use listar_tabelas para ver as que estão disponíveis.",
        true,
      );
    }

    // Pedido que o Prisma recusou (tipo errado, `nulo` numa coluna obrigatória): culpa do
    // pedido, não do servidor. A mensagem do Prisma traz a consulta inteira e não sai.
    if (error instanceof Error && error.name === "PrismaClientValidationError") {
      log({ erro: "validacao" });
      return textResult(
        "Consulta recusada: confira os operadores e os tipos dos valores. Colunas obrigatórias não aceitam nulo/nao_nulo (use listar_tabelas).",
        true,
      );
    }

    // Detalhes só no log do servidor: mensagens do Prisma podem trazer nomes e valores.
    // Nas ferramentas sensíveis (Saúde), nem no log: um erro do banco pode trazer a linha que falhou.
    console.error("MCP: falha ao executar a ferramenta.", tool.name, tool.sensitive ? (error instanceof Error ? error.name : "erro") : error);
    log({ erro: "interno" });
    return textResult(
      "Não foi possível executar a consulta. Confira os operadores e os tipos dos valores (use listar_tabelas) e tente de novo.",
      true,
    );
  }
}

async function handleRequest(
  message: { id: string | number; method: string; params?: unknown },
  principal: McpPrincipal,
): Promise<JsonRpcResponse> {
  const params = (typeof message.params === "object" && message.params !== null ? message.params : {}) as Record<string, unknown>;

  switch (message.method) {
    case "initialize":
      return rpcResult(message.id, {
        protocolVersion: negotiateProtocolVersion(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: serverInstructions(principal.scope),
      });
    case "ping":
      return rpcResult(message.id, {});
    case "tools/list":
      return rpcResult(message.id, { tools: toolsList(principal.scope) });
    case "tools/call": {
      const tool = TOOLS.find((entry) => entry.name === params.name);

      if (!tool) {
        return rpcError(message.id, RPC_ERRORS.invalidParams, `Ferramenta desconhecida: ${String(params.name)}.`);
      }

      return rpcResult(message.id, await callTool(tool, params.arguments, principal));
    }
    default:
      return rpcError(message.id, RPC_ERRORS.methodNotFound, `Método não suportado: ${message.method}.`);
  }
}

export type RpcOutcome = { status: 200; body: JsonRpcResponse | JsonRpcResponse[] } | { status: 202 };

/** Processa o corpo de um POST: uma mensagem ou um lote. Notificações e respostas dão 202. */
export async function handleRpcBody(body: unknown, principal: McpPrincipal): Promise<RpcOutcome> {
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return { status: 200, body: rpcError(null, RPC_ERRORS.invalidRequest, "Lote vazio.") };
    }

    // Um item de cada vez, na ordem em que vieram: uma escrita não lê o saldo que outra do mesmo lote ainda
    // está gravando (spec 117).
    const responses: JsonRpcResponse[] = [];

    for (const item of body) {
      const response = await handleOne(item, principal);

      if (response !== null) {
        responses.push(response);
      }
    }

    return responses.length === 0 ? { status: 202 } : { status: 200, body: responses };
  }

  const response = await handleOne(body, principal);
  return response === null ? { status: 202 } : { status: 200, body: response };
}

async function handleOne(item: unknown, principal: McpPrincipal): Promise<JsonRpcResponse | null> {
  const parsed = parseMessage(item);

  switch (parsed.kind) {
    case "request":
      return handleRequest(parsed.message, principal);
    case "invalid":
      return rpcError(parsed.id, RPC_ERRORS.invalidRequest, "Mensagem JSON-RPC inválida.");
    default:
      return null;
  }
}
