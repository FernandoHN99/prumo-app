import { AwsClient } from "aws4fetch";

import { assertStorageKey, StorageError, type FileStorage } from "@/modules/documents/domain/storage";

// Cloudflare R2 pela API S3 (spec 103), com `aws4fetch` (assinatura leve, sem o SDK
// da AWS). O bucket é privado, sem domínio público: o app lê e grava com a chave
// do token, e o navegador nunca recebe um endereço do R2.

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Outro endereço da API S3, só para testar contra um servidor falso (https, ou http em localhost). */
  endpoint?: string;
};

/** Tempo máximo de uma chamada ao R2: evita a função da Vercel pendurada se o armazenamento não responder. */
const R2_TIMEOUT_MS = 30_000;

export class R2Storage implements FileStorage {
  readonly kind = "r2" as const;
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(config: R2Config) {
    const endpoint = config.endpoint?.trim().replace(/\/+$/, "") || `https://${config.accountId}.r2.cloudflarestorage.com`;

    // http só na máquina: localhost, 127.0.0.1 ou um nome sem ponto, como os serviços do compose.yaml (`storage`).
    if (!/^https:\/\/|^http:\/\/(127\.0\.0\.1|[a-z0-9-]+)(:\d+)?(\/|$)/.test(endpoint)) {
      throw new StorageError("R2_ENDPOINT precisa ser https, ou http em localhost ou num serviço do Docker.");
    }

    if (!/^[a-z0-9][a-z0-9.\-]{2,62}$/.test(config.bucket)) {
      throw new StorageError("O nome do bucket (R2_BUCKET) não é válido.");
    }

    this.client = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: "s3", region: "auto" });
    this.base = `${endpoint}/${config.bucket}`;
  }

  private urlOf(key: string) {
    assertStorageKey(key);
    return `${this.base}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }

  private send(key: string, bytes: Uint8Array, headers: Record<string, string>) {
    return this.client.fetch(this.urlOf(key), { method: "PUT", body: bytes as BodyInit, headers: { ...headers, "content-length": String(bytes.length) }, signal: AbortSignal.timeout(R2_TIMEOUT_MS) });
  }

  async create(key: string, bytes: Uint8Array, contentType: string) {
    // Gravação condicional da API S3: 412 se já existe um objeto no caminho.
    const response = await this.send(key, bytes, { "content-type": contentType, "if-none-match": "*" });

    if (response.status === 412) return false;

    if (!response.ok) {
      throw new StorageError(`O armazenamento recusou o arquivo (${response.status}).`);
    }

    return true;
  }

  async put(key: string, bytes: Uint8Array, contentType: string) {
    const response = await this.send(key, bytes, { "content-type": contentType });

    if (!response.ok) {
      throw new StorageError(`O armazenamento recusou o arquivo (${response.status}).`);
    }
  }

  async get(key: string) {
    const response = await this.client.fetch(this.urlOf(key), { method: "GET", signal: AbortSignal.timeout(R2_TIMEOUT_MS) });

    if (response.status === 404) return null;

    if (!response.ok) {
      throw new StorageError(`Não consegui ler o arquivo do armazenamento (${response.status}).`);
    }

    return new Uint8Array(await response.arrayBuffer());
  }

  async size(key: string) {
    const response = await this.client.fetch(this.urlOf(key), { method: "HEAD", signal: AbortSignal.timeout(R2_TIMEOUT_MS) });

    if (response.status === 404) return null;

    if (!response.ok) {
      throw new StorageError(`Não consegui conferir o arquivo no armazenamento (${response.status}).`);
    }

    return Number(response.headers.get("content-length") ?? 0);
  }

  async delete(key: string) {
    const response = await this.client.fetch(this.urlOf(key), { method: "DELETE", signal: AbortSignal.timeout(R2_TIMEOUT_MS) });

    if (!response.ok && response.status !== 404) {
      throw new StorageError(`Não consegui apagar o arquivo do armazenamento (${response.status}).`);
    }
  }
}
