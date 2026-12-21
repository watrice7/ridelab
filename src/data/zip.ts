import { inflateSync } from 'fflate';

export interface ZipEntry { name: string; size: number; read(): Promise<Uint8Array> }

/** List a zip without loading it. Only the entry being read is held in memory. */
export async function openZip(blob: Blob): Promise<ZipEntry[]> {
  const slice = async (a: number, b: number) => new DataView(await blob.slice(a, b).arrayBuffer());
  const tailAt = Math.max(0, blob.size - 65_557);
  const tail = await slice(tailAt, blob.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This zip is damaged or incomplete');
  let count = tail.getUint16(e + 10, true);
  let size = tail.getUint32(e + 12, true);
  let at = tail.getUint32(e + 16, true);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) { // Zip64
    const loc = await slice(tailAt + e - 20, tailAt + e);
    if (loc.getUint32(0, true) !== 0x07064b50) throw new Error('This zip is damaged or incomplete');
    const z = Number(loc.getBigUint64(8, true));
    const rec = await slice(z, z + 56);
    count = Number(rec.getBigUint64(32, true));
    size = Number(rec.getBigUint64(40, true));
    at = Number(rec.getBigUint64(48, true));
  }
  const dir = await slice(at, at + size);
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  let i = 0;
  for (let k = 0; k < count && i + 46 <= dir.byteLength; k++) {
    if (dir.getUint32(i, true) !== 0x02014b50) throw new Error('This zip is damaged or incomplete');
    const method = dir.getUint16(i + 10, true);
    let csize = dir.getUint32(i + 20, true);
    let usize = dir.getUint32(i + 24, true);
    const nlen = dir.getUint16(i + 28, true);
    const xlen = dir.getUint16(i + 30, true);
    const clen = dir.getUint16(i + 32, true);
    let offset = dir.getUint32(i + 42, true);
    const name = dec.decode(new Uint8Array(dir.buffer, dir.byteOffset + i + 46, nlen));
    for (let x = i + 46 + nlen; x + 4 <= i + 46 + nlen + xlen;) {
      const id = dir.getUint16(x, true);
      const len = dir.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = Number(dir.getBigUint64(q, true)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(dir.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) offset = Number(dir.getBigUint64(q, true));
      }
      x += 4 + len;
    }
    i += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    out.push({
      name, size: usize,
      async read() {
        const head = await slice(offset, offset + 30);
        const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const raw = new Uint8Array(await blob.slice(start, start + csize).arrayBuffer());
        if (method === 0) return raw;
        if (method !== 8) throw new Error('Unsupported zip compression');
        return inflateSync(raw, { out: new Uint8Array(usize) });
      },
    });
  }
  return out;
}
