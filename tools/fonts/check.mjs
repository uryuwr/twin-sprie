// 随包字体缺字检查（UI 视觉系统 v2）：现有文案字表 ⊆ 子集 cmap？纯 Node（zlib 自带 brotli 解 woff2），不开浏览器、不依赖 Python。
// 用法：node tools/fonts/check.mjs        —— 缺字时列出并退出码 1（npm run build 的 prebuild 会先跑它）
// 补字：node tools/fonts/charset.mjs --write && python -P tools/fonts/build.py
// 坑：子集化的字体缺字会悄悄回退成系统字体（UI设计/坑.md #31），草图里看不出来，所以放在构建前检查。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { collect, ROOT } from './charset.mjs';

const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/** 读 woff2 的 cmap，返回码位集合。 */
export function woff2Cmap(buf) {
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error('不是 woff2');
  const numTables = buf.readUInt16BE(12), compLen = buf.readUInt32BE(20);
  let o = 48;
  const u128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const b = buf[o++]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return v; } throw new Error('UIntBase128'); };
  const tabs = [];
  for (let i = 0; i < numTables; i++) {
    const fl = buf[o++]; let tag;
    if ((fl & 0x3f) === 63) { tag = buf.toString('latin1', o, o + 4); o += 4; } else tag = KNOWN[fl & 0x3f];
    const ver = (fl >> 6) & 3, orig = u128();
    const xf = tag === 'glyf' || tag === 'loca' ? ver === 0 : ver !== 0;
    tabs.push({ tag, len: xf ? u128() : orig });
  }
  const data = zlib.brotliDecompressSync(buf.subarray(o, o + compLen));
  let off = 0, cm = null;
  for (const t of tabs) { if (t.tag === 'cmap') cm = data.subarray(off, off + t.len); off += t.len; }
  if (!cm) throw new Error('没有 cmap');
  const set = new Set(), n = cm.readUInt16BE(2);
  let best = null;
  for (let i = 0; i < n; i++) {
    const pid = cm.readUInt16BE(4 + i * 8), eid = cm.readUInt16BE(6 + i * 8), so = cm.readUInt32BE(8 + i * 8), fmt = cm.readUInt16BE(so);
    if (fmt === 12 && pid === 3 && eid === 10) { best = [12, so]; break; }
    if (fmt === 4 && pid === 3 && eid === 1 && !best) best = [4, so];
  }
  if (!best) throw new Error('没有 Unicode cmap 子表');
  const [fmt, so] = best;
  if (fmt === 12) {
    const groups = cm.readUInt32BE(so + 12);
    for (let g = 0; g < groups; g++) { const s = cm.readUInt32BE(so + 16 + g * 12), e = cm.readUInt32BE(so + 20 + g * 12); for (let c = s; c <= e; c++) set.add(c); }
  } else {
    const segX2 = cm.readUInt16BE(so + 6), ends = so + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const e = cm.readUInt16BE(ends + s * 2), st = cm.readUInt16BE(starts + s * 2), d = cm.readInt16BE(deltas + s * 2), ro = cm.readUInt16BE(ranges + s * 2);
      for (let c = st; c <= e && c !== 0xffff; c++) {
        const gid = ro ? cm.readUInt16BE(ranges + s * 2 + ro + (c - st) * 2) : (c + d) & 0xffff;
        if (gid) set.add(c);
      }
    }
  }
  return set;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chars } = collect();
  const dir = path.join(ROOT, 'src', 'ui', 'fonts');
  const need = [...chars].filter((c) => c.codePointAt(0) > 0x7e);
  const ascii = [...chars].filter((c) => c.codePointAt(0) <= 0x7e);
  let bad = 0, total = 0;
  for (const [f, list] of [['TSSans-400.woff2', need], ['TSSans-500.woff2', need], ['TSSerif-600.woff2', need], ['TSNum-500.woff2', ascii], ['TSNum-600.woff2', ascii]]) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) { console.log(`FAIL ${f} 不存在`); bad++; continue; }
    const buf = fs.readFileSync(p); total += buf.length;
    const cmap = woff2Cmap(buf);
    // 符号区（U+2000–2BFF，如 ✕ ✓ ∥）原字体本来就可能没有，缺了只提示（回退系统字体）；汉字、全角标点、ASCII 缺了才算失败
    const sym = (c) => { const u = c.codePointAt(0); return u >= 0x2000 && u <= 0x2bff; };
    const miss = list.filter((c) => !cmap.has(c.codePointAt(0)));
    const hard = miss.filter((c) => !sym(c)), soft = miss.filter(sym);
    if (hard.length) bad++;
    console.log(`${hard.length ? 'FAIL' : 'PASS'} ${f} ${(buf.length / 1024).toFixed(1)} KB · 覆盖 ${list.length - miss.length}/${list.length}${hard.length ? ' · 缺：' + hard.join('').slice(0, 80) : ''}${soft.length ? ' · 原字体无（回退系统字）：' + soft.join('') : ''}`);
  }
  console.log(`字体合计 ${(total / 1024).toFixed(1)} KB${bad ? '\n补字：node tools/fonts/charset.mjs --write && python -P tools/fonts/build.py' : ''}`);
  process.exit(bad ? 1 : 0);
}
