/** A small XML reader. Web workers have no DOMParser, and exports can be large. */
export interface XmlHandler {
  open(name: string, attrs: Record<string, string>): void;
  close(name: string, text: string): void;
}
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});

/** Names are passed without their namespace prefix. */
export function readXml(src: string, h: XmlHandler) {
  let i = 0;
  let text = '';
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) text += src.slice(i, lt);
    if (src.startsWith('<!--', lt)) { i = src.indexOf('-->', lt); if (i < 0) break; i += 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt);
      if (e < 0) break;
      text += src.slice(lt + 9, e).replace(/&/g, '&amp;'); i = e + 3; continue;
    }
    // Find the end of the tag, allowing ">" inside quoted attributes.
    let j = lt + 1;
    let q = '';
    for (; j < src.length; j++) {
      const c = src[j];
      if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') break;
    }
    if (j >= src.length) break;
    const tag = src.slice(lt + 1, j);
    i = j + 1;
    if (tag[0] === '?' || tag[0] === '!') continue;
    if (tag[0] === '/') { h.close(local(tag.slice(1).trim()), decode(text).trim()); text = ''; continue; }
    const self = tag.endsWith('/');
    const body = self ? tag.slice(0, -1) : tag;
    const m = /^\s*([^\s]+)/.exec(body);
    if (!m) continue;
    const attrs: Record<string, string> = {};
    for (const a of body.slice(m[0].length).matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[local(a[1])] = decode(a[3] ?? a[4] ?? '');
    text = '';
    h.open(local(m[1]), attrs);
    if (self) h.close(local(m[1]), '');
  }
}
const local = (n: string) => n.slice(n.indexOf(':') + 1);
