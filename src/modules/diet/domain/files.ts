// Arquivos da Dieta (spec 137): fotos de evolução e o PDF de cada dieta. O tipo vem dos primeiros bytes, nunca
// do nome nem do que o navegador declarou, e o nome escolhido pelo usuário nunca vira caminho no armazenamento.

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export type PhotoType = "image/jpeg" | "image/png" | "image/webp" | "image/heic";

export type DetectedImage = { contentType: PhotoType; width: number | null; height: number | null };

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));

export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-";
}

/** JPEG: percorre os segmentos até um SOF, que traz altura e largura. */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;

  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }

    const marker = bytes[offset + 1];
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];

    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      return width > 0 && height > 0 ? { width, height } : null;
    }

    if (length < 2) {
      return null;
    }

    offset += 2 + length;
  }

  return null;
}

/** O tipo da imagem pelos primeiros bytes, com as dimensões quando o formato as traz no começo. */
export function detectImage(bytes: Uint8Array): DetectedImage | null {
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const size = jpegSize(bytes);
    return { contentType: "image/jpeg", width: size?.width ?? null, height: size?.height ?? null };
  }

  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { contentType: "image/png", width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { contentType: "image/webp", width: null, height: null };
  }

  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp" && ["heic", "heix", "mif1", "msf1", "hevc"].includes(ascii(bytes, 8, 4))) {
    return { contentType: "image/heic", width: null, height: null };
  }

  return null;
}

/** Chaves do armazenamento: só ids gerados pelo app, sob a pasta do usuário. */
export function photoKey(userId: string, photoId: string, contentType: PhotoType): string {
  const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" }[contentType];
  return `users/${userId}/dieta/fotos/${photoId}.${extension}`;
}

export function planFileKey(userId: string, planId: string): string {
  return `users/${userId}/dieta/planos/${planId}.pdf`;
}

/** Outro caminho para o mesmo registro: quem troca grava ao lado, e só depois apaga o anterior. */
export function versionedKey(key: string, version: string): string {
  return key.replace(/(\.[a-z]+)$/, `-${version}$1`);
}

/** Nome mostrado ao baixar: sem caminho nem caracteres de controle, até 120 caracteres. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim().slice(0, 120);
  return clean === "" ? "dieta.pdf" : clean;
}
