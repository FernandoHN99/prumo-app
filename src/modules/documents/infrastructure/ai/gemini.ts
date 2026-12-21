import {
  ExtractionError,
  type DocumentExtractor,
  type ExtractionRequest,
  type ExtractionResponse,
} from "@/modules/documents/domain/extractor";

// Adaptador do Gemini (spec 101): uma chamada de `generateContent` com a
// resposta em JSON, sem SDK. A chave vai no header, nunca na URL, e só existe
// no servidor. O modelo não tem ferramentas e o texto do documento é dado: o que
// volta é validado por quem chamou antes de virar qualquer coisa.

/**
 * Modelos em ordem de preferência: se um está sem capacidade ("alta demanda", 503), com a
 * cota esgotada ou fora do ar, o próximo tenta. `GEMINI_MODEL` aceita vários, separados por vírgula.
 * Os "lite" vêm primeiro: transcrever um holerite é simples (a conferência no código pega o erro), a cota
 * gratuita deles é bem maior e, nos 22 holerites reais, acertaram o que os "flash" deixaram sem resposta.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.5-flash,gemini-3.6-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 25_000;
const MODEL_ID = /^[a-z0-9][a-z0-9.\-]{1,60}$/;

export type GeminiConfig = {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  /** Outro endereço da API, só para testar contra um servidor falso (https, ou http em localhost). */
  baseUrl?: string;
  /** Espera antes de repetir uma chamada que falhou no servidor. */
  retryDelayMs?: number;
  /** Só os testes trocam. */
  fetchImpl?: typeof fetch;
};

type GeminiPart = { text?: string };
type GeminiResponse = {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
};

/** Falha que outro modelo pode contornar: servidor sem capacidade, tempo esgotado ou cota do modelo. */
class TransientError extends ExtractionError {}

export class GeminiExtractor implements DocumentExtractor {
  readonly provider = "gemini";
  /** O modelo preferido; a resposta diz qual deles respondeu. */
  readonly model: string;
  private readonly models: string[];
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: GeminiConfig) {
    const models = (config.model?.trim() || DEFAULT_GEMINI_MODEL).split(",").map((name) => name.trim()).filter(Boolean);

    if (models.length === 0 || models.some((model) => !MODEL_ID.test(model))) {
      throw new ExtractionError("NOT_CONFIGURED", "O nome do modelo do Gemini (GEMINI_MODEL) não é válido.");
    }

    this.apiKey = config.apiKey;
    this.models = models;
    this.model = models[0];
    this.timeoutMs = config.timeoutMs ?? TIMEOUT_MS;
    this.retryDelayMs = config.retryDelayMs ?? 800;

    const baseUrl = config.baseUrl?.trim().replace(/\/+$/, "");

    if (baseUrl && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|[a-z0-9-]+)(:\d+)?(\/|$)/.test(baseUrl)) {
      throw new ExtractionError("NOT_CONFIGURED", "GEMINI_API_BASE precisa ser https, ou http em localhost ou num serviço do Docker.");
    }

    this.endpoint = baseUrl || ENDPOINT;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async extract(request: ExtractionRequest): Promise<ExtractionResponse> {
    let last: ExtractionError | null = null;

    for (const model of this.models) {
      try {
        return { data: await this.attempt(model, request), provider: this.provider, model };
      } catch (error) {
        // Só o que outro modelo pode contornar passa para o próximo; chave recusada e resposta ruim param aqui.
        if (!(error instanceof TransientError)) throw error;
        last = error;
      }
    }

    throw new ExtractionError(last?.code ?? "PROVIDER_ERROR", last?.message ?? "Não consegui falar com o provedor de IA.");
  }

  /** Uma chamada a um modelo, com a nova tentativa sem schema e a do servidor sem capacidade. */
  private async attempt(model: string, request: ExtractionRequest): Promise<unknown> {
    let response = await this.call(model, request, true);

    // O servidor pode recusar o schema (ele muda entre versões e a mensagem do 400 nem sempre o cita):
    // a validação é toda nossa, então uma segunda tentativa sem ele ainda serve.
    if (response.status === 400) {
      response = await this.call(model, request, false);
    }

    // Falha de servidor: uma nova tentativa curta no mesmo modelo.
    if (response.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      response = await this.call(model, request, true);

      if (response.status === 400) {
        response = await this.call(model, request, false);
      }
    }

    return this.read(response);
  }

  private async call(model: string, request: ExtractionRequest, withSchema: boolean) {
    const body = {
      systemInstruction: { parts: [{ text: request.instructions }] },
      contents: [{ role: "user", parts: [{ text: request.text }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        ...(withSchema ? { responseJsonSchema: request.schema } : {}),
      },
    };

    try {
      return await this.fetchImpl(`${this.endpoint}/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new TransientError("TIMEOUT", "O provedor de IA demorou demais para responder. Tente de novo.");
      }

      throw new TransientError("PROVIDER_ERROR", "Não consegui falar com o provedor de IA.");
    }
  }

  private async read(response: Response): Promise<unknown> {
    if (response.status === 429) {
      throw new TransientError("RATE_LIMITED", "O provedor de IA recusou por excesso de uso ou cota esgotada. Tente mais tarde.");
    }

    if (response.status === 401 || response.status === 403) {
      throw new ExtractionError("PROVIDER_ERROR", "O provedor de IA recusou a chave (GEMINI_API_KEY).");
    }

    if (!response.ok) {
      const message = `O provedor de IA respondeu com erro (${response.status}).`;
      throw response.status >= 500 ? new TransientError("PROVIDER_ERROR", message) : new ExtractionError("PROVIDER_ERROR", message);
    }

    const payload = (await response.json().catch(() => null)) as GeminiResponse | null;
    const candidate = payload?.candidates?.[0];

    if (!payload || payload.promptFeedback?.blockReason || !candidate) {
      throw new ExtractionError("BAD_RESPONSE", "O provedor de IA não devolveu uma resposta.");
    }

    const text = (candidate.content?.parts ?? []).map((part) => part.text ?? "").join("").trim();

    try {
      return JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    } catch {
      throw new ExtractionError("BAD_RESPONSE", "A resposta da IA não veio em JSON.");
    }
  }
}
