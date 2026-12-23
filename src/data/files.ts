import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { ME, myName } from '../profiles';

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const CHUNK = 3 * 256 * 1024; // a multiple of 3 so the base64 pieces join cleanly

async function writeNative(path: string, blob: Blob, directory: Directory): Promise<string> {
  let uri = '';
  for (let i = 0; i === 0 || i < blob.size; i += CHUNK) {
    const data = toBase64(new Uint8Array(await blob.slice(i, i + CHUNK).arrayBuffer()));
    if (i === 0) uri = (await Filesystem.writeFile({ path, data, directory, recursive: true })).uri;
    else await Filesystem.appendFile({ path, data, directory });
  }
  return uri;
}

/** Hand a file to the person: the share sheet on iOS, a download elsewhere. */
export async function shareFile(name: string, blob: Blob) {
  if (Capacitor.isNativePlatform()) {
    const uri = await writeNative(name, blob, Directory.Cache);
    try { await Share.share({ files: [uri], dialogTitle: name }); } catch (e) { if (!/cancel/i.test((e as Error).message)) throw e; }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const fileStamp = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
/** Keep a copy of each ride where the Files app can see it. Everyone but the first profile gets a folder of their own. */
export async function keepCopy(start: number, bytes: Uint8Array) {
  if (Capacitor.isNativePlatform()) await writeNative(`Rides/${ME ? `${myName().replace(/[^\p{L}\p{N} _-]/gu, '').trim() || ME}/` : ''}${fileStamp(start)}.fit`, new Blob([bytes as BlobPart]), Directory.Documents);
}
