/* 二维码（QR Code Model 2）纯程序生成：建房页"扫码直达"用，不引外部依赖（联机岗 2026-11-21）。
 * 只做字节模式（UTF-8）、版本 1–40、纠错 L / M / Q / H；按 ISO/IEC 18004 的流程：
 *   数据位流（模式 0100 + 字符数 + 字节 + 终止符 + 补齐）→ 按块做 Reed-Solomon 纠错（GF(256)，本原多项式 0x11D）→ 交织 →
 *   画功能图形（定位、分隔、时序、校正、格式、版本）→ 之字形填数据 → 8 种掩码按罚分选最低 → 写格式信息。
 * 表与算法口径对照 Project Nayuki 的参考实现（https://www.nayuki.io/page/qr-code-generator-library，MIT），本文件为独立重写。
 * 纯函数、确定性：同一段文字 + 纠错级别 → 同一张图；只在建房页渲染时算一次（约 1 ms），不常驻。 */

const ECL = { L: 0, M: 1, Q: 2, H: 3 };
const ECL_FORMAT = [1, 0, 3, 2];   // 格式信息里的纠错位（L=01 M=00 Q=11 H=10）
// 每块纠错码字数 / 块数（下标 = 版本，0 号占位）
const ECC_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NUM_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

/** 这个版本里放数据 + 纠错的模块总数（去掉功能图形）。 */
function rawModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
  return r;
}
const dataCodewords = (ver, e) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[e][ver] * NUM_BLOCKS[e][ver];

/* ---------- GF(256) 与 Reed-Solomon ---------- */
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < div.length; i++) r[i] ^= gfMul(div[i], f);
  }
  return r;
}

/* ---------- 编码 ---------- */
function utf8(text) {
  if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(text));
  return Array.from(unescape(encodeURIComponent(text)), (ch) => ch.charCodeAt(0));
}
function pickVersion(n, e, minVer, maxVer) {
  for (let v = minVer; v <= maxVer; v++) {
    const ccBits = v <= 9 ? 8 : 16;
    if (n < (1 << ccBits) && 4 + ccBits + n * 8 <= dataCodewords(v, e) * 8) return v;
  }
  return 0;
}

function addEcc(data, ver, e) {
  const nb = NUM_BLOCKS[e][ver], eccLen = ECC_PER_BLOCK[e][ver], raw = Math.floor(rawModules(ver) / 8);
  const nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
  const div = rsDivisor(eccLen), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) {
    for (let j = 0; j < blocks.length; j++) if (i !== shortLen - eccLen || j >= nShort) out.push(blocks[j][i]);
  }
  return out;
}

function alignPos(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2, size = ver * 4 + 17;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let pos = size - 7; r.length < n; pos -= step) r.splice(1, 0, pos);
  return r;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** 罚分（规范 8.8.2 的四条）：同色连成 ≥ 5、2×2 同色块、类定位图形 1:1:3:1:1、深浅比例偏离 50%。 */
function penalty(m, size) {
  let p = 0;
  const at = (x, y) => m[y * size + x];
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < size; a++) {
      let run = 0, prev = -1;
      const line = [];
      for (let b = 0; b < size; b++) {
        const c = pass ? at(a, b) : at(b, a);
        line.push(c);
        if (c === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { prev = c; run = 1; }
      }
      // 类定位图形：深浅深深深浅深，前或后带 4 个浅色（越界当浅色）
      for (let b = 0; b + 7 <= size; b++) {
        if (line[b] && !line[b + 1] && line[b + 2] && line[b + 3] && line[b + 4] && !line[b + 5] && line[b + 6]) {
          const light = (from, to) => { for (let t = from; t < to; t++) if (t >= 0 && t < size && line[t]) return false; return true; };
          if (light(b - 4, b) || light(b + 7, b + 11)) p += 40;
        }
      }
    }
  }
  for (let y = 0; y + 1 < size; y++) for (let x = 0; x + 1 < size; x++) {
    const c = at(x, y);
    if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) p += 3;
  }
  let dark = 0;
  for (let i = 0; i < m.length; i++) dark += m[i];
  const total = size * size;
  p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return p;
}

/**
 * 生成二维码矩阵。
 * @param {string} text  要编码的文字（按 UTF-8 字节模式）
 * @param {object} [o]   { ecl: 'L'|'M'|'Q'|'H'（缺省 M）, minVersion: 1, maxVersion: 40, mask: 0–7（缺省按罚分自动选） }
 * @returns {{version: number, size: number, ecl: string, mask: number, get(x: number, y: number): boolean, rows(): boolean[][]}}
 *          放不下时抛错。
 */
export function qrMatrix(text, o) {
  o = o || {};
  const eclName = ECL[o.ecl] != null ? o.ecl : 'M';
  let e = ECL[eclName];
  const bytes = utf8(String(text == null ? '' : text));
  const ver = pickVersion(bytes.length, e, o.minVersion || 1, o.maxVersion || 40);
  if (!ver) throw new Error('二维码放不下这么长的文字');
  // 同一版本里放得下更高纠错就用更高的（扫码更稳，图不变大）
  if (o.boost !== false) for (let e2 = e + 1; e2 <= 3; e2++) if (pickVersion(bytes.length, e2, ver, ver) === ver) e = e2;

  // —— 数据位流 ——
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4);
  put(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCodewords(ver, e) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; data.push(v); }
  const cw = addEcc(data, ver, e);

  // —— 功能图形 ——
  const size = ver * 4 + 17;
  const mod = new Uint8Array(size * size), fn = new Uint8Array(size * size);
  const setF = (x, y, dark) => { mod[y * size + x] = dark ? 1 : 0; fn[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) setF(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const ap = alignPos(ver), na = ap.length;
  for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setF(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (mask) => {
    const d = (ECL_FORMAT[e] << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    const bit = (i) => ((b >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setF(8, i, bit(i));
    setF(8, 7, bit(6)); setF(8, 8, bit(7)); setF(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setF(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setF(8, size - 15 + i, bit(i));
    setF(8, size - 8, true);
  };
  drawFormat(0);   // 先占位（让填数据时跳过这些格子）
  if (ver >= 7) {
    let r = ver;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) {
      const bit = ((b >>> i) & 1) !== 0, a = size - 11 + (i % 3), c = Math.floor(i / 3);
      setF(a, c, bit); setF(c, a, bit);
    }
  }

  // —— 之字形填数据 ——
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (!fn[y * size + x] && k < cw.length * 8) { mod[y * size + x] = (cw[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
    }
  }

  // —— 掩码 ——
  const applyMask = (mask) => {
    const f = MASKS[mask];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y * size + x] && f(x, y)) mod[y * size + x] ^= 1;
  };
  let mask = Number.isInteger(o.mask) && o.mask >= 0 && o.mask < 8 ? o.mask : -1;
  if (mask < 0) {
    let best = Infinity;
    for (let i = 0; i < 8; i++) {
      applyMask(i); drawFormat(i);
      const p = penalty(mod, size);
      if (p < best) { best = p; mask = i; }
      applyMask(i);   // 撤回（异或两次）
    }
  }
  applyMask(mask); drawFormat(mask);

  const get = (x, y) => x >= 0 && y >= 0 && x < size && y < size && mod[y * size + x] === 1;
  return {
    version: ver, size, ecl: ['L', 'M', 'Q', 'H'][e], mask, get,
    rows: () => Array.from({ length: size }, (_, y) => Array.from({ length: size }, (__, x) => get(x, y))),
  };
}

/**
 * 二维码 SVG（一条 path，按行合并横向连续的深色模块；四周留 4 格静区）。
 * @param {string} text
 * @param {object} [o] { ecl, px: 显示边长（缺省 = 模块数 × 4）, cls, title, dark: 深色填充（缺省 currentColor）, light: 底色（缺省白） }
 */
export function qrSVG(text, o) {
  o = o || {};
  const q = qrMatrix(text, o), quiet = 4, n = q.size + quiet * 2, px = o.px || n * 4;
  let d = '';
  for (let y = 0; y < q.size; y++) {
    for (let x = 0; x < q.size; x++) {
      if (!q.get(x, y)) continue;
      let w = 1;
      while (q.get(x + w, y)) w++;
      d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
      x += w - 1;
    }
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `<svg class="${esc(o.cls || 'qr')}" width="${px}" height="${px}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${esc(o.title || '二维码')}" data-qr-v="${q.version}">`
    + `<rect width="${n}" height="${n}" fill="${esc(o.light || '#fff')}"/><path d="${d}" fill="${esc(o.dark || 'currentColor')}"/></svg>`;
}
