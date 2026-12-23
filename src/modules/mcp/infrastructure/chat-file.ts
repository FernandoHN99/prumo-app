import { ToolInputError } from "@/modules/mcp/application/tool-kit";

// Baixa o arquivo que o usuário anexou no chat (spec 146). O ChatGPT troca o anexo por um endereço temporário dele. O
// endereço vem num argumento, então é tratado como não confiável: só https, só os hosts de arquivos da OpenAI, sem
// redirecionamento, com tempo e tamanho máximos contados enquanto baixa. Assim a ferramenta não vira um meio de fazer o
// servidor abrir endereços internos ou de terceiros.

const OPENAI_HOST = /^(?:[a-z0-9-]+\.)*oaiusercontent\.com$/;

// O ChatGPT também entrega o anexo direto do armazenamento da OpenAI no Azure (visto na produção em 2026-12-23). Qualquer
// pessoa pode registrar uma conta do Azure com esse começo de nome, então a lista é fechada: as regiões que a OpenAI também
// publica no domínio dela, em `sdmntpr<região>.oaiusercontent.com` (DNS conferido em 2026-12-23). Uma região nova é
// recusada e o host aparece no log.
const AZURE_HOST = /^oaisdmntpr([a-z0-9]+)\.blob\.core\.windows\.net$/;
const AZURE_REGIONS: ReadonlySet<string> = new Set([
  "australiaeast",
  "brazilsouth",
  "centralindia",
  "centralus",
  "denmarkeast",
  "eastus",
  "eastus2",
  "italynorth",
  "japaneast",
  "koreacentral",
  "northcentralus",
  "northeurope",
  "nznorth",
  "polandcentral",
  "southcentralus",
  "southeastus3",
  "ukwest",
  "westcentralus",
  "westus",
  "westus2",
  "westus3",
  "westus3x01",
]);

const isOpenAiHost = (host: string) => OPENAI_HOST.test(host) || AZURE_REGIONS.has(AZURE_HOST.exec(host)?.[1] ?? "");

const TIMEOUT_MS = 25_000;

export function isChatFileUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }

  const url = new URL(value);
  return url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && isOpenAiHost(url.hostname);
}

export async function downloadChatFile(address: string, maxBytes: number): Promise<Uint8Array> {
  if (!isChatFileUrl(address)) {
    // O host ajuda a corrigir a lista se a OpenAI mudar de domínio; o endereço inteiro é um segredo temporário.
    console.warn("MCP: host de anexo recusado.", URL.canParse(address) ? new URL(address).hostname : "endereço inválido");
    throw new ToolInputError("O endereço do anexo não é dos arquivos do ChatGPT. Chame de novo sem 'arquivo' para receber outra forma de envio.");
  }

  const failed = () => new ToolInputError("Não consegui baixar o anexo da conversa. Tente de novo ou chame sem 'arquivo' para receber outra forma de envio.");
  const tooBig = () => new ToolInputError(`O arquivo passa de ${Math.floor(maxBytes / 1024 / 1024)} MB.`);

  try {
    const response = await fetch(address, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });

    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw failed();
    }

    return await readLimited(response.body, maxBytes, tooBig);
  } catch (error) {
    throw error instanceof ToolInputError ? error : failed();
  }
}

/** Lê um corpo até o limite, contando os bytes de verdade: o tamanho declarado pode mentir ou faltar. */
export async function readLimited(body: ReadableStream<Uint8Array>, maxBytes: number, tooBig: () => Error): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    total += value.length;

    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooBig();
    }

    chunks.push(value);
  }

  return new Uint8Array(Buffer.concat(chunks));
}
