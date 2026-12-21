// Leitor e gravador de .zip para o backup com arquivos (spec 138). O backup junta o JSON e as fotos e PDFs, que já são
// comprimidos: gravar sem comprimir dá o mesmo tamanho e mantém cada arquivo como um `Blob`, sem carregar tudo na
// memória. A leitura também aceita o método deflate, de quem descompactou e compactou de novo. Só o que o backup usa:
// sem senha, sem zip64 (até 4 GB e 65 mil arquivos). Sem dependências, serve ao navegador e aos testes.

export class ZipError extends Error {}

export type ZipInput = { name: string; data: Blob | Uint8Array };
export type ZipEntry = { name: string; size: number; read(): Promise<Uint8Array> };

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8_NAMES = 0x0800;
const MAX_SIZE = 0xffffffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Data e hora no formato do MS-DOS, no relógio local, como os programas de zip mostram. */
function dosTime(date: Date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

const bytesOf = async (data: Blob | Uint8Array) => (data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer()));

export async function createZip(entries: readonly ZipInput[], now = new Date()): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  const { time, day } = dosTime(now);
  let offset = 0;
  let directorySize = 0;

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const bytes = await bytesOf(entry.data);
    const common = (view: DataView, start: number) => {
      view.setUint16(start, 20, true); // versão mínima
      view.setUint16(start + 2, UTF8_NAMES, true);
      view.setUint16(start + 4, 0, true); // sem compressão
      view.setUint16(start + 6, time, true);
      view.setUint16(start + 8, day, true);
      view.setUint32(start + 10, crc, true);
      view.setUint32(start + 14, bytes.length, true);
      view.setUint32(start + 18, bytes.length, true);
      view.setUint16(start + 22, name.length, true);
    };
    const crc = crc32(bytes);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    common(local, 4);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, CENTRAL, true);
    central.setUint16(4, 20, true);
    common(central, 6);
    central.setUint32(42, offset, true);

    parts.push(local.buffer, name, entry.data as BlobPart);
    directory.push(central.buffer, name);
    offset += 30 + name.length + bytes.length;
    directorySize += 46 + name.length;

    if (offset > MAX_SIZE) throw new ZipError("O backup passou de 4 GB.");
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
}

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());
const BROKEN = "O arquivo .zip está incompleto ou danificado.";

/** `true` se o arquivo começa como um zip, qualquer que seja o nome dele. */
export async function isZip(blob: Blob): Promise<boolean> {
  return blob.size >= 22 && (await viewOf(blob.slice(0, 4))).getUint32(0, true) === LOCAL;
}

async function inflate(data: Blob): Promise<Uint8Array> {
  const stream = data.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Lista o que há no zip; cada arquivo só é lido, e conferido pelo CRC, quando pedido. */
export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  // O fim do zip fica nos últimos 22 bytes, ou antes de um comentário de até 64 KB.
  const tailStart = Math.max(0, blob.size - 22 - 0xffff);
  const tail = await viewOf(blob.slice(tailStart));
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end -= 1;
  if (end < 0) throw new ZipError(BROKEN);

  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (start + size > tailStart + end) throw new ZipError(BROKEN);

  const directory = await viewOf(blob.slice(start, start + size));
  const entries: ZipEntry[] = [];
  let at = 0;

  for (let index = 0; index < count; index += 1) {
    if (at + 46 > directory.byteLength || directory.getUint32(at, true) !== CENTRAL) throw new ZipError(BROKEN);
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const crc = directory.getUint32(at + 16, true);
    const packed = directory.getUint32(at + 20, true);
    const plain = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const offset = directory.getUint32(at + 42, true);
    if (at + 46 + nameLength > directory.byteLength) throw new ZipError(BROKEN);
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, nameLength));
    at += 46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);

    if (name.endsWith("/")) continue;
    if (flags & 1 || (method !== 0 && method !== 8)) throw new ZipError(`O arquivo ${name} do .zip não pode ser lido (senha ou compressão desconhecida).`);

    entries.push({
      name,
      size: plain,
      async read() {
        const local = await viewOf(blob.slice(offset, offset + 30));
        if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) throw new ZipError(BROKEN);
        const dataStart = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        const data = blob.slice(dataStart, dataStart + packed);
        const bytes = method === 0 ? new Uint8Array(await data.arrayBuffer()) : await inflate(data).catch(() => new Uint8Array());
        if (bytes.length !== plain || crc32(bytes) !== crc) throw new ZipError(`O arquivo ${name} do backup está danificado.`);
        return bytes;
      },
    });
  }

  return entries;
}
