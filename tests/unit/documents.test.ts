import assert from "node:assert/strict";
import { test } from "node:test";

import { getDocumentExtractor } from "@/modules/documents/application/extractor-provider";
import { dailyLimit, DEFAULT_DAILY_LIMIT } from "@/modules/documents/application/extraction-log";
import { ExtractionError } from "@/modules/documents/domain/extractor";
import { redactIdentifiers, remainingIdentifiers } from "@/modules/documents/domain/redaction";
import { GeminiExtractor, DEFAULT_GEMINI_MODEL } from "@/modules/documents/infrastructure/ai/gemini";
import { layoutLines, readPdfText } from "@/modules/documents/infrastructure/pdf-text";
import { redactPayslipText } from "@/modules/income/domain/payslip-document";

import { buildTextPdf, syntheticPayslipPdf } from "../support/pdf";

// Spec 101: a infraestrutura genérica de leitura de documentos, sem chamar a rede.

const REQUEST = { instructions: "Transcreva.", text: "TOTAIS 1,00", schema: { type: "object" } };

type Call = { url: string; headers: Record<string, string>; body: { generationConfig: Record<string, unknown>; systemInstruction: unknown; contents: unknown } };

function fakeFetch(responses: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    const next = responses.shift();
    if (!next) throw new Error("sem resposta combinada");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const answer = (text: string) => json({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] });
const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof ExtractionError, "erro do tipo ExtractionError");
    return error.code;
  }
  assert.fail("a chamada devia falhar");
};

test("Gemini: a chave vai no header e a resposta em JSON com o schema, com temperatura zero", async () => {
  const { fetchImpl, calls } = fakeFetch([answer('{"ok":true}')]);
  const extractor = new GeminiExtractor({ apiKey: "chave-secreta", fetchImpl });
  const result = await extractor.extract(REQUEST);

  const preferred = DEFAULT_GEMINI_MODEL.split(",")[0];
  assert.deepEqual(result, { data: { ok: true }, provider: "gemini", model: preferred });
  assert.equal(extractor.model, preferred);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, new RegExp(`/v1beta/models/${preferred}:generateContent$`));
  assert.equal(calls[0].url.includes("chave-secreta"), false, "a chave nunca vai na URL");
  assert.equal(calls[0].headers["x-goog-api-key"], "chave-secreta");
  assert.deepEqual(calls[0].body.generationConfig, { temperature: 0, responseMimeType: "application/json", responseJsonSchema: { type: "object" } });
  assert.deepEqual(calls[0].body.systemInstruction, { parts: [{ text: "Transcreva." }] });
  assert.deepEqual(calls[0].body.contents, [{ role: "user", parts: [{ text: "TOTAIS 1,00" }] }]);
});

test("Gemini: aceita JSON dentro de cerca de código e junta as partes da resposta", async () => {
  const fenced = fakeFetch([answer('```json\n{"a":1}\n```')]);
  assert.deepEqual((await new GeminiExtractor({ apiKey: "k", fetchImpl: fenced.fetchImpl }).extract(REQUEST)).data, { a: 1 });

  const parts = fakeFetch([json({ candidates: [{ content: { parts: [{ text: '{"a":' }, { text: "2}" }] } }] })]);
  assert.deepEqual((await new GeminiExtractor({ apiKey: "k", fetchImpl: parts.fetchImpl }).extract(REQUEST)).data, { a: 2 });
});

test("Gemini: se o servidor recusa o schema, tenta de novo sem ele", async () => {
  const { fetchImpl, calls } = fakeFetch([json({ error: { message: "Invalid JSON payload: responseJsonSchema" } }, 400), answer('{"ok":1}')]);
  const result = await new GeminiExtractor({ apiKey: "k", fetchImpl }).extract(REQUEST);

  assert.deepEqual(result.data, { ok: 1 });
  assert.equal("responseJsonSchema" in calls[0].body.generationConfig, true);
  assert.equal("responseJsonSchema" in calls[1].body.generationConfig, false);
  assert.equal(calls[1].body.generationConfig.responseMimeType, "application/json");
});

test("Gemini: o 400 sem citar o schema (como o do Google) também tenta de novo sem ele; 400 dos dois lados é erro", async () => {
  const generic = fakeFetch([json({ error: { code: 400, message: "Request contains an invalid argument.", status: "INVALID_ARGUMENT" } }, 400), answer('{"ok":2}')]);
  const result = await new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: generic.fetchImpl }).extract(REQUEST);
  assert.deepEqual(result.data, { ok: 2 });
  assert.deepEqual(generic.calls.map((call) => "responseJsonSchema" in call.body.generationConfig), [true, false]);

  const refused = fakeFetch([json({}, 400), json({}, 400)]);
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a, gemini-b", fetchImpl: refused.fetchImpl }).extract(REQUEST)), "PROVIDER_ERROR");
  assert.equal(refused.calls.length, 2, "400 sem schema não troca de modelo");
});

test("Gemini: servidor sem capacidade, cota ou tempo esgotado passam ao modelo seguinte; chave recusada e resposta ruim, não", async () => {
  const request = (responses: (Response | Error)[], model = "gemini-a, gemini-b, gemini-c") => {
    const fake = fakeFetch(responses);
    return { fake, extractor: new GeminiExtractor({ apiKey: "k", model, fetchImpl: fake.fetchImpl, retryDelayMs: 1 }) };
  };
  const modelOf = (url: string) => /models\/([^:]+):/.exec(url)![1];

  // Alta demanda ("503") nos dois envios do primeiro modelo: o segundo responde.
  const busy = request([json({}, 503), json({}, 503), answer('{"b":1}')]);
  assert.deepEqual(await busy.extractor.extract(REQUEST), { data: { b: 1 }, provider: "gemini", model: "gemini-b" });
  assert.deepEqual(busy.fake.calls.map((call) => modelOf(call.url)), ["gemini-a", "gemini-a", "gemini-b"]);

  // Cota esgotada num modelo (429): o seguinte tenta, e rede fora também.
  const quota = request([json({}, 429), new TypeError("fetch failed"), answer('{"c":1}')]);
  assert.equal((await quota.extractor.extract(REQUEST)).model, "gemini-c");

  const timeout = new Error("tempo");
  timeout.name = "TimeoutError";
  assert.equal((await request([timeout, answer('{"b":2}')]).extractor.extract(REQUEST)).model, "gemini-b");

  // Todos sem resposta: o erro é o do último.
  assert.equal(await failure(request([json({}, 429), json({}, 429), json({}, 429)]).extractor.extract(REQUEST)), "RATE_LIMITED");

  // Chave recusada, 400 sem schema e resposta que não é JSON param no primeiro modelo.
  for (const responses of [[json({}, 401)], [json({}, 403)], [answer("não é json")], [json({ candidates: [] })]]) {
    const stopped = request(responses);
    await failure(stopped.extractor.extract(REQUEST));
    assert.equal(stopped.fake.calls.length, 1);
  }
});

test("Gemini: erro de servidor repete uma vez; cota, chave e resposta ruim viram códigos próprios", async () => {
  const retry = fakeFetch([json({}, 503), answer('{"ok":1}')]);
  assert.deepEqual((await new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: retry.fetchImpl, retryDelayMs: 1 }).extract(REQUEST)).data, { ok: 1 });
  assert.equal(retry.calls.length, 2);

  const twice = fakeFetch([json({}, 503), json({}, 500)]);
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: twice.fetchImpl, retryDelayMs: 1 }).extract(REQUEST)), "PROVIDER_ERROR");

  const limited = fakeFetch([json({}, 429)]);
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: limited.fetchImpl }).extract(REQUEST)), "RATE_LIMITED");
  assert.equal(limited.calls.length, 1, "cota esgotada não repete");

  for (const status of [401, 403]) {
    assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: fakeFetch([json({}, status)]).fetchImpl }).extract(REQUEST)), "PROVIDER_ERROR");
  }

  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", fetchImpl: fakeFetch([answer("isto não é json")]).fetchImpl }).extract(REQUEST)), "BAD_RESPONSE");
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", fetchImpl: fakeFetch([json({ candidates: [] })]).fetchImpl }).extract(REQUEST)), "BAD_RESPONSE");
  assert.equal(
    await failure(new GeminiExtractor({ apiKey: "k", fetchImpl: fakeFetch([json({ promptFeedback: { blockReason: "SAFETY" }, candidates: [{}] })]).fetchImpl }).extract(REQUEST)),
    "BAD_RESPONSE",
  );
});

test("Gemini: rede fora e tempo esgotado têm códigos próprios, e o modelo é conferido", async () => {
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: fakeFetch([new TypeError("fetch failed")]).fetchImpl }).extract(REQUEST)), "PROVIDER_ERROR");

  const timeout = new Error("tempo");
  timeout.name = "TimeoutError";
  assert.equal(await failure(new GeminiExtractor({ apiKey: "k", model: "gemini-a", fetchImpl: fakeFetch([timeout]).fetchImpl }).extract(REQUEST)), "TIMEOUT");

  assert.throws(() => new GeminiExtractor({ apiKey: "k", model: "../../outro/caminho" }), (error) => error instanceof ExtractionError && error.code === "NOT_CONFIGURED");
  assert.equal(new GeminiExtractor({ apiKey: "k", model: " gemini-3.5-flash-lite " }).model, "gemini-3.5-flash-lite");
});

test("Gemini: a base da API só pode ser https ou localhost", async () => {
  const { fetchImpl, calls } = fakeFetch([answer("{}")]);
  await new GeminiExtractor({ apiKey: "k", baseUrl: "http://127.0.0.1:4010/v1beta/models/", fetchImpl }).extract(REQUEST);
  assert.match(calls[0].url, /^http:\/\/127\.0\.0\.1:4010\/v1beta\/models\/gemini-/);

  for (const baseUrl of ["http://exemplo.com/v1", "ftp://localhost/v1", "http://localhost.exemplo.com/v1"]) {
    assert.throws(() => new GeminiExtractor({ apiKey: "k", baseUrl }), (error) => error instanceof ExtractionError && error.code === "NOT_CONFIGURED", baseUrl);
  }
  assert.doesNotThrow(() => new GeminiExtractor({ apiKey: "k", baseUrl: "https://exemplo.com/v1beta/models" }));
});

test("provedor: sem chave ou com provedor desconhecido não configura; com chave, o Gemini", () => {
  const code = (env: Record<string, string | undefined>) => {
    try {
      getDocumentExtractor(env);
    } catch (error) {
      return error instanceof ExtractionError ? error.code : "outro";
    }
    return null;
  };

  assert.equal(code({}), "NOT_CONFIGURED");
  assert.equal(code({ GEMINI_API_KEY: "  " }), "NOT_CONFIGURED");
  assert.equal(code({ AI_PROVIDER: "outro", GEMINI_API_KEY: "k" }), "NOT_CONFIGURED");
  assert.equal(code({ GEMINI_API_KEY: "k" }), null);

  const extractor = getDocumentExtractor({ GEMINI_API_KEY: "k", GEMINI_MODEL: "gemini-3.5-flash-lite, gemini-3.5-flash" });
  assert.deepEqual([extractor.provider, extractor.model], ["gemini", "gemini-3.5-flash-lite"]);
});

test("limite diário: o padrão, e só um inteiro positivo da configuração vale", () => {
  assert.equal(dailyLimit({}), DEFAULT_DAILY_LIMIT);
  assert.equal(dailyLimit({ AI_DAILY_LIMIT: "5" }), 5);
  assert.equal(dailyLimit({ AI_DAILY_LIMIT: "0" }), DEFAULT_DAILY_LIMIT);
  assert.equal(dailyLimit({ AI_DAILY_LIMIT: "-3" }), DEFAULT_DAILY_LIMIT);
  assert.equal(dailyLimit({ AI_DAILY_LIMIT: "muitos" }), DEFAULT_DAILY_LIMIT);
});

test("identificadores comuns: CPF, conta, e-mail e telefone saem; CNPJ e valores ficam", () => {
  const text = "CPF 123.456.789-09 conta 12345678-9 CNPJ 11.222.333/0001-81 a@b.com (11) 91234-5678 total 10.000,00";
  const redacted = redactIdentifiers(text);

  assert.equal(redacted, "CPF [CPF] conta [CONTA] CNPJ 11.222.333/0001-81 [EMAIL] [TELEFONE] total 10.000,00");
  assert.deepEqual(remainingIdentifiers(redacted), []);
  assert.deepEqual(remainingIdentifiers(text), ["CPF", "CONTA", "EMAIL", "TELEFONE"]);
});

test("leiaute do PDF: itens da mesma linha viram colunas, de cima para baixo", () => {
  const item = (text: string, x: number, y: number, width = text.length * 4.5) => ({ text, x, y, width });
  const lines = layoutLines([
    item("0010 Salário", 21, 700),
    item("Base", 91, 700.4),
    item("200", 261, 700),
    item("10.000,00", 341, 700),
    item("5500 IR Retido", 21, 680),
    item("3.782,95", 451, 680),
    item("   ", 5, 650),
    item("CONTA", 100, 720),
  ]);

  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\s+CONTA$/);
  assert.match(lines[1], /^\s*0010 Salário\s+Base\s{2,}200\s{2,}10\.000,00$/);
  assert.match(lines[2], /^\s*5500 IR Retido\s{2,}3\.782,95$/);
  // Valor da coluna de descontos fica mais à direita que o dos vencimentos.
  assert.ok(lines[2].indexOf("3.782,95") > lines[1].indexOf("10.000,00"));
});

test("PDF: recusa arquivo que não é PDF, vazio ou grande demais, antes de abrir", async () => {
  const code = async (bytes: Uint8Array) => failure(readPdfText(bytes));

  assert.equal(await code(new Uint8Array()), "UNREADABLE_DOCUMENT");
  assert.equal(await code(new TextEncoder().encode("não sou um pdf de verdade, só texto")), "UNREADABLE_DOCUMENT");
  assert.equal(await code(new Uint8Array(2 * 1024 * 1024 + 1).fill(37)), "UNREADABLE_DOCUMENT");
  assert.equal(await code(new TextEncoder().encode("%PDF-1.4\nlixo sem estrutura")), "UNREADABLE_DOCUMENT");
});

test("PDF de verdade: o texto sai com as colunas, e a redação tira nome, CPF e conta", async () => {
  const { text, pages } = await readPdfText(syntheticPayslipPdf());

  assert.equal(pages, 1);
  assert.match(text, /0010 Salário Base\s+200\s+10\.000,00/);
  const irLine = text.split("\n").find((line) => line.includes("IR Retido"))!;
  const baseLine = text.split("\n").find((line) => line.includes("Salário Base"))!;
  assert.ok(irLine.indexOf("1.000,00") > baseLine.indexOf("10.000,00"), "descontos à direita dos vencimentos");

  const redacted = redactPayslipText(text);
  assert.equal(/MARIA|SILVA|123\.456|12345678|3412/.test(redacted), false);
  assert.match(redacted, /REFERÊNCIA: 31\/outubro\/2026/);
  assert.match(redacted, /TOTAIS\s+11\.300,00\s+1\.800,00\s+9\.500,00/);

  assert.equal(await failure(readPdfText(buildTextPdf([[{ column: 1, text: "x" }]]))), "UNREADABLE_DOCUMENT", "sem texto suficiente");
});
