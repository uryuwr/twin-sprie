/* 色板 → 渲染参数（统一渲染 v1）。颜色唯一来源：palette_data.js（由 tools/bg_palette.json 生成）+ 界面令牌（tokens.css，经 cast 读一次传进来）。
 * 纯函数，node 可测；只在换幕 / 初始化时调（不在帧里）。
 */
import { PALETTE } from './palette_data.js';

/** '#rrggbb' / '#rgb' / 'rgb(a)(…)' → [r, g, b]（0..1）；读不懂返回 null。 */
export function parseColor(s) {
  if (Array.isArray(s)) return s.slice(0, 3);
  const t = String(s == null ? '' : s).trim();
  let m = /^#([0-9a-f]{6})$/i.exec(t);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  m = /^#([0-9a-f]{3})$/i.exec(t);
  if (m) return [0, 1, 2].map((i) => parseInt(m[1][i] + m[1][i], 16) / 255);
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
  if (m) return [+m[1] / 255, +m[2] / 255, +m[3] / 255];
  return null;
}
export const hex = (h) => parseColor(h) || [0, 0, 0];
export const lum = (c) => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
export const mixv = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** 只留色相（亮度归一到 1），再按 k 缩色度：乘到颜色上 = 保亮度染色。 */
export function chromaN(c, k) { const l = Math.max(lum(c), 1e-3); return [1 + (c[0] / l - 1) * k, 1 + (c[1] / l - 1) * k, 1 + (c[2] / l - 1) * k]; }

/** 已有的幕（字符串键 '1'..'4'）。不认识的幕回落第一幕。 */
export function actKey(n) { const k = String(n == null ? 1 : n); return PALETTE.acts[k] ? k : '1'; }

/** 界面令牌里统一渲染要读的颜色（cast 在 mount 时 getComputedStyle 一次）。缺了就用色板兜底。 */
export const TOKEN_KEYS = Object.freeze(['--c-p1', '--c-p2', '--fx-hit', '--fx-slash', '--space-1', '--soul']);

/**
 * 某幕的全部颜色参数。tokens = { '--c-p1': '#7fe0f0', … }（可缺）。
 * 返回 { env: {…uniform 名 → [r,g,b]}, fold, runtime, light: {…演员 / 地面 / 后期用}, p: {p1, p2}, hit, slash }。
 */
export function actRig(n, tokens) {
  const k = actKey(n), A = PALETTE.acts[k], G = PALETTE.global, pal = A.pal, tk = tokens || {};
  const T = (name, fb) => parseColor(tk[name]) || hex(fb);
  const skyLow = hex(pal.skyLow), porc = hex(G.porc), plat = hex(pal.plat), sh = hex(pal.shadow);
  const fog = hex(A.fogColor || pal.fog);
  const env = {
    cSkyTop: hex(pal.skyTop), cSkyLow: skyLow, cInner: hex(A.fold.innerTint), cDeep: hex(G.deep), cThread: hex(G.thread),
    cFog: fog, cMain: hex(pal.main), cPlat: plat, cPorc: porc, cEdge: hex(G.edge), cGold: hex(G.gold), cAccent: hex(pal.accent), cShadow: sh,
  };
  const mx = Math.max(sh[0], sh[1], sh[2], 1e-3);
  const light = {
    amb: chromaN(mixv(skyLow, porc, 0.4), 0.5),       // 环境染色（只染色相，亮度不动）
    shadowN: chromaN(sh, 0.8),                           // 暗部偏影色（色相）
    rim: mixv(hex(G.rim), hex(pal.main), 0.5),           // 隙口方向的轮廓光
    fog: mixv(fog, skyLow, 0.35),                        // 后排远近雾
    bounce: mixv(plat, porc, 0.42),                      // 平台反光
    shadowCol: mixv(sh, hex(G.deep), 0.5),               // 接触阴影色
    outCol: T('--space-1', G.deep),                      // 统一描边（深靛）
    vig: [0.55 + 0.45 * sh[0] / mx, 0.55 + 0.45 * sh[1] / mx, 0.55 + 0.45 * sh[2] / mx],
    soul: mixv(T('--soul', '#c8dcff'), hex(G.thread), 0.3),
  };
  return {
    key: k, name: A.name, env, fold: A.fold, runtime: A.runtime, light,
    p: { p1: T('--c-p1', '#7fe0f0'), p2: T('--c-p2', '#f0b45a') },
    hit: T('--fx-hit', G.core), slash: T('--fx-slash', G.gold),
  };
}

/** 一档调色 LUT（N³ RGBA8）：亮度轻 S 曲线 + 暗部偏本幕影色、亮部偏本幕主光 + 饱和轻压（小样 makeLut 原样）。 */
export function makeLut(n, N = 32) {
  const A = PALETTE.acts[actKey(n)];
  const a = new Uint8Array(N * N * N * 4);
  const shN = chromaN(hex(A.pal.shadow), 1), hiN = chromaN(hex(A.pal.main), 1);
  const c = [0, 0, 0];
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    c[0] = r / (N - 1); c[1] = g / (N - 1); c[2] = b / (N - 1);
    const L = lum(c);
    const L2 = L + (L * L * (3 - 2 * L) - L) * 0.22, k = L > 1e-4 ? L2 / L : 1;
    const ws = Math.pow(1 - L2, 2) * 0.22, wh = L2 * L2 * 0.16, o = ((b * N + g) * N + r) * 4;
    for (let i = 0; i < 3; i++) {
      let v = c[i] * k;
      v *= 1 + (shN[i] - 1) * ws; v *= 1 + (hiN[i] - 1) * wh;
      v = L2 + (v - L2) * 0.92;
      a[o + i] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
    a[o + 3] = 255;
  }
  return a;
}

/** 256² 可平铺值噪声（R：低频 4 八度，G：高频 4 八度），开局算一次（约 20–40 ms，在加载期），片元里只采样不算 fbm。 */
export function makeNoise(S = 256) {
  const out = new Uint8Array(S * S * 4);
  let seed = 1234567;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const grid = (f) => { const g = new Float32Array(f * f); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; };
  const vn = (g, f, x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % f) + f) % f, y0 = ((yi % f) + f) % f, x1 = (x0 + 1) % f, y1 = (y0 + 1) % f;
    const a = g[y0 * f + x0], b = g[y0 * f + x1], c = g[y1 * f + x0], d = g[y1 * f + x1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const oR = [4, 8, 16, 32].map((f) => ({ f, g: grid(f) }));
  const oG = [16, 32, 64, 128].map((f) => ({ f, g: grid(f) }));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let r = 0, g2 = 0, amp = 0.5, tot = 0;
    for (let k = 0; k < 4; k++) {
      r += vn(oR[k].g, oR[k].f, (x / S) * oR[k].f, (y / S) * oR[k].f) * amp;
      g2 += vn(oG[k].g, oG[k].f, (x / S) * oG[k].f, (y / S) * oG[k].f) * amp;
      tot += amp; amp *= 0.5;
    }
    const o = (y * S + x) * 4;
    out[o] = Math.round((r / tot) * 255); out[o + 1] = Math.round((g2 / tot) * 255); out[o + 2] = 0; out[o + 3] = 255;
  }
  for (let ch = 0; ch < 2; ch++) {           // 拉开对比（值噪声集中在中间值）
    let lo = 255, hi = 0;
    for (let i = ch; i < out.length; i += 4) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
    for (let i = ch; i < out.length; i += 4) out[i] = Math.round(((out[i] - lo) / Math.max(1, hi - lo)) * 255);
  }
  return out;
}
