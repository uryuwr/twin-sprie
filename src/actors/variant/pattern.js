/* 敌人变体 · 花纹图集（技术美术 · 敌人变体 v1，2026-11-21）。
 * 一张 256² 可平铺的 RGBA 图，启动时烘焙一次（纯 CPU，约 10 ms），全部演员共用；着色器按花纹种类取不同通道：
 *   R = Worley F1（到最近特征点的距离，0 = 点中心）→ 斑点
 *   G = Worley F2 − F1（0 = 两块的分界）→ 裂纹 / 鳞块缝
 *   B = 符文格：4 × 4 格，每格一个程序生成的"织星几何符文"（直线 + 弧 + 点；不用星形、不用字母形，美术坑 #25 / PA5）
 *   A = 两层值噪声（平铺）→ 条纹扭曲、荧光纹（脊线噪声）
 * 纯函数，node 可测；同一个 seed 逐字节相同。输出 { width, height, data: Uint8Array(RGBA, alpha 255), repeat: true }（mesh_rig.texture 的原始像素口径）。
 */

const TAU = Math.PI * 2;

export function mulberry32(a) {
  let s = a >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 符文笔画：在单位格（0..1）里给几段线 / 弧 / 点（格心对称地摆，避开"横弧 + 两点"的笑脸）。 */
function runeStrokes(rng) {
  const out = [];
  const n = 2 + Math.floor(rng() * 3);
  const cx = 0.5, cy = 0.5;
  // 主笔：竖线或一段大弧（定字形的骨）
  if (rng() < 0.5) out.push({ k: 'line', x0: cx, y0: 0.18 + rng() * 0.06, x1: cx, y1: 0.82 - rng() * 0.06 });
  else { const a0 = rng() * TAU; out.push({ k: 'arc', x: cx, y: cy, r: 0.26 + rng() * 0.08, a0, a1: a0 + Math.PI * (0.9 + rng() * 0.7) }); }
  for (let i = 1; i < n; i++) {
    const t = rng();
    if (t < 0.4) {   // 斜线 / 横线（不过格心，避免十字星形）
      const y = 0.25 + rng() * 0.5, d = (rng() < 0.5 ? -1 : 1) * (0.08 + rng() * 0.12);
      out.push({ k: 'line', x0: 0.22, y0: y - d, x1: 0.78, y1: y + d });
    } else if (t < 0.75) {
      const a0 = rng() * TAU;
      out.push({ k: 'arc', x: cx + (rng() - 0.5) * 0.2, y: cy + (rng() - 0.5) * 0.2, r: 0.12 + rng() * 0.12, a0, a1: a0 + Math.PI * (0.6 + rng() * 0.8) });
    } else out.push({ k: 'dot', x: 0.25 + rng() * 0.5, y: 0.22 + rng() * 0.56, r: 0.05 });
  }
  return out;
}
function segDist(px, py, x0, y0, x1, y1) {
  const vx = x1 - x0, vy = y1 - y0, wx = px - x0, wy = py - y0;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(wx - t * vx, wy - t * vy);
}
function arcDist(px, py, s) {
  const dx = px - s.x, dy = py - s.y, a = Math.atan2(dy, dx);
  let u = a - s.a0; u -= Math.floor(u / TAU) * TAU;
  const span = s.a1 - s.a0;
  if (u <= span) return Math.abs(Math.hypot(dx, dy) - s.r);
  const e0x = s.x + Math.cos(s.a0) * s.r, e0y = s.y + Math.sin(s.a0) * s.r, e1x = s.x + Math.cos(s.a1) * s.r, e1y = s.y + Math.sin(s.a1) * s.r;
  return Math.min(Math.hypot(px - e0x, py - e0y), Math.hypot(px - e1x, py - e1y));
}

/** 平铺值噪声（格数 g，按 hash 取格点，三次平滑插值）。 */
function valueNoise(size, g, rng) {
  const grid = new Float32Array(g * g);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * g, fy = (y / size) * g, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = grid[(iy % g) * g + (ix % g)], b = grid[(iy % g) * g + ((ix + 1) % g)];
    const c = grid[((iy + 1) % g) * g + (ix % g)], d = grid[((iy + 1) % g) * g + ((ix + 1) % g)];
    out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }
  return out;
}

/** 烘焙花纹图集（同步一次烘完；node 单测 / 小样用）。size 缺省 256；cells = Worley 每边特征点格数（缺省 8，平铺）。 */
export function bakePatternTex(size = 256, seed = 0x5a17, cells = 8) {
  const k = patternBaker(size, seed, cells);
  k.rows(0, size);
  return k.tex;
}

/**
 * 分片烘焙（性能 2026-11-21：整张一次烘约 30–60 ms，会成长任务）：每片在空闲期（requestIdleCallback）或下一个宏任务里烘若干行，
 * 每片 ≤ sliceMs 毫秒；随机数在建 baker 时一次取完，所以和 bakePatternTex 逐字节相同。返回 Promise<纹理>。
 */
export function bakePatternTexSliced(sliceMs = 8, size = 256, seed = 0x5a17, cells = 8) {
  const k = patternBaker(size, seed, cells);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const ric = typeof requestIdleCallback === 'function' ? (fn) => requestIdleCallback(fn, { timeout: 120 }) : (fn) => setTimeout(fn, 0);
  return new Promise((res) => {
    let y = 0;
    const step = (dl) => {
      const t0 = now(), lim = Math.min(sliceMs, dl && typeof dl.timeRemaining === 'function' && !dl.didTimeout ? Math.max(2, dl.timeRemaining() - 1) : sliceMs);
      while (y < size && now() - t0 < lim) { k.rows(y, Math.min(size, y + 4)); y += 4; }
      if (y < size) ric(step); else res(k.tex);
    };
    ric(step);
  });
}

function patternBaker(size, seed, cells) {
  const rng = mulberry32(seed);
  const data = new Uint8Array(size * size * 4);
  // —— Worley（每格一个特征点，平铺）——
  const fpx = new Float32Array(cells * cells), fpy = new Float32Array(cells * cells);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) { fpx[j * cells + i] = (i + 0.15 + 0.7 * rng()) / cells; fpy[j * cells + i] = (j + 0.15 + 0.7 * rng()) / cells; }
  const cw = 1 / cells;
  // —— 符文：4 × 4 格，约 70% 的格有字 ——
  const RG = 4, glyphs = [];
  for (let k = 0; k < RG * RG; k++) glyphs.push(rng() < 0.7 ? runeStrokes(rng) : null);
  // —— 噪声：两层平铺值噪声 ——
  const n1 = valueNoise(size, 8, rng), n2 = valueNoise(size, 16, rng);
  const tex = { width: size, height: size, data, repeat: true, kind: 'variantPattern' };
  return { tex, rows };
  function rows(y0, y1) {
  for (let y = y0; y < y1; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const ci = Math.floor(u * cells), cj = Math.floor(v * cells);
    let f1 = 9, f2 = 9;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = (ci + di + cells) % cells, jj = (cj + dj + cells) % cells;
      // 平铺：邻格越界时把特征点平移一整张图
      const ox = (ci + di) * cw - ii * cw, oy = (cj + dj) * cw - jj * cw;
      const fx = fpx[jj * cells + ii] + ox, fy = fpy[jj * cells + ii] + oy;
      const d = Math.hypot(u - fx, v - fy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    const F1 = Math.min(1, f1 / (cw * 0.75)), E = Math.min(1, (f2 - f1) / (cw * 0.5));
    // 符文
    const gu = u * RG, gv = v * RG, gi = Math.floor(gu), gj = Math.floor(gv), g = glyphs[gj * RG + gi];
    let rune = 0;
    if (g) {
      const lx = gu - gi, ly = gv - gj;
      let dmin = 9;
      for (const s of g) {
        const d = s.k === 'line' ? segDist(lx, ly, s.x0, s.y0, s.x1, s.y1) : s.k === 'arc' ? arcDist(lx, ly, s) : Math.max(0, Math.hypot(lx - s.x, ly - s.y) - s.r);
        if (d < dmin) dmin = d;
      }
      const w = 0.045, aa = 1.2 / (size / RG);
      rune = 1 - Math.min(1, Math.max(0, (dmin - w) / aa + 0.5));
    }
    const nz = 0.65 * n1[y * size + x] + 0.35 * n2[y * size + x];
    const o = (y * size + x) * 4;
    data[o] = Math.round(F1 * 255); data[o + 1] = Math.round(E * 255); data[o + 2] = Math.round(rune * 255); data[o + 3] = Math.round(nz * 255);
  }
  }
}

/** 花纹种类 → 着色器里的编号（uPA.x）。 */
export const PATTERN_KINDS = Object.freeze({ none: 0, spots: 1, stripes: 2, rings: 3, cracks: 4, runes: 5, veins: 6 });
export const PATTERN_NAMES = Object.freeze({ spots: '斑点', stripes: '条纹', rings: '环纹', cracks: '裂纹', runes: '符文', veins: '荧光纹' });
