// 人物卡图的色调（制作人 2026-11-21："人物颜色有点暗淡、透明，增加一点饱和度"）。cards_bake.mjs 在烘焙前对每张人物图调用 vivid()。
// 排查结论（旧烘焙链里让人物发灰 / 发透的环节）：
//   1. 环境染色：整张乘"白瓷 × 穹顶低 30%"，白瓷本身不是纯白（#eceef3），人物整体压暗约 12%、偏冷 → 改成"白 × 穹顶低 12%"（AMB_MIX）。
//   2. 深靛影晕 α 0.6 + 描边 α 0.85 垫在人物下面：半透明的纱、发丝透出深靛，读成"灰、透" → 影晕 0.35、描边 0.7（cards_bake.mjs）。
//   3. 人物主体本身 α = 1（源图），边缘渐隐只在图的左 7% / 下 6%；webp 的 α 是无损的；卡面 CSS 对人物层没有 opacity —— 这几项不是原因。
// 调法：vibrance（低饱和处多加、高饱和处少加）+ 中间调略提亮；肤色（色相 8–48°、饱和度 0.12–0.6、明亮）只加三分之一，不发红。
// 用法：node tools/cards_tone.mjs [卡 id…]  → 打印每张人物主体（α ≥ 0.9）的平均饱和度 / 明度（旧链 vs 新链），出 work/shots/tone_cmp_<id>.png（左旧右新，深靛底）。
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TONE = Object.freeze({ vib: 0.55, mid: 0.02, skinK: 0.35, AMB_OLD: 0.3, AMB_MIX: 0.12 });

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx / 255];
}
/** 就地：vibrance + 中间调提亮，肤色保护。 */
export function vivid(data, w, h, P = TONE) {
  for (let i = 0; i < w * h; i++) {
    const o = i * 4; if (data[o + 3] === 0) continue;
    let r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
    const [hh, s, v] = hsv(data[o], data[o + 1], data[o + 2]);
    const skin = hh >= 8 && hh <= 48 && s >= 0.12 && s <= 0.6 && v >= 0.55;
    const k = P.vib * (1 - s) * (skin ? P.skinK : 1);
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    r = L + (r - L) * (1 + k); g = L + (g - L) * (1 + k); b = L + (b - L) * (1 + k);
    const lift = (x) => { x = Math.max(0, Math.min(1, x)); return x + P.mid * 4 * x * (1 - x); };
    data[o] = Math.round(lift(r) * 255); data[o + 1] = Math.round(lift(g) * 255); data[o + 2] = Math.round(lift(b) * 255);
  }
}
/** 环境染色色值：白（新）/ 白瓷（旧）与穹顶低按比例混。 */
export function ambOf(porc, domeLow, oldChain) {
  const hx = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const a = oldChain ? hx(porc) : [255, 255, 255], d = hx(domeLow), k = oldChain ? TONE.AMB_OLD : TONE.AMB_MIX;
  return a.map((v, i) => Math.round(v + (d[i] - v) * k));
}
/** 人物主体（α ≥ 230）的平均饱和度 / 明度（HSV 的 s / v）。 */
export function stats(data, w, h, ref) {
  let n = 0, S = 0, V = 0, nc = 0, SC = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4; if (data[o + 3] < 230) continue;
    const [, s, v] = hsv(data[o], data[o + 1], data[o + 2]); S += s; V += v; n++;
    // 有色区（按源图判定饱和度 ≥ 0.15，排除白裙 / 白发这类近白区：白区的"饱和度"主要来自环境染色的偏色，不代表鲜艳）
    if (ref && hsv(ref[o], ref[o + 1], ref[o + 2])[1] >= 0.15) { SC += s; nc++; }
  }
  return { s: n ? S / n : 0, v: n ? V / n : 0, sc: nc ? SC / nc : 0 };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
  const fs = await import("node:fs");
  const { readPng, writePng, resize } = await imp("tools/png.mjs");
  const { FIGURES, FIG_SRC_DIR } = await imp("src/battle/cards/art/figures.js");
  const { recolorFlame } = await imp("tools/cards_flame.mjs");
  const core = await imp("src/core/index.js");
  const PAL = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "bg_palette.json"), "utf8"));
  const porc = PAL.global["白瓷"], dome = PAL.global["穹顶母版低"];
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FIGURES);
  const mul = (d, amb) => { for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * amb[0] / 255; d[i + 1] = d[i + 1] * amb[1] / 255; d[i + 2] = d[i + 2] * amb[2] / 255; } };
  const P2 = new Set(["T0", "T1a", "T1b", "T2"]);
  console.log("卡".padEnd(14), "饱和度（主体）旧→新", "  有色区饱和度 旧→新", "  明度 旧→新");
  const tot = { s0: 0, s1: 0, v0: 0, v1: 0, n: 0 };
  for (const id of ids) {
    const src = readPng(path.resolve(ROOT, FIG_SRC_DIR, FIGURES[id].file)), c = core.CARDS[id];
    if (c && c.char === "gunner" && (c.starter || P2.has(c.pool))) recolorFlame(src.data, src.w, src.h);
    const a = new Uint8ClampedArray(src.data), b = new Uint8ClampedArray(src.data);
    mul(a, ambOf(porc, dome, true));
    vivid(b, src.w, src.h); mul(b, ambOf(porc, dome, false));
    const sa = stats(a, src.w, src.h, src.data), sb = stats(b, src.w, src.h, src.data);
    tot.s0 += sa.s; tot.s1 += sb.s; tot.v0 += sa.v; tot.v1 += sb.v; tot.c0 = (tot.c0 || 0) + sa.sc; tot.c1 = (tot.c1 || 0) + sb.sc; tot.n++;
    console.log(id.padEnd(14), `${(sa.s * 100).toFixed(1)}% → ${(sb.s * 100).toFixed(1)}%`, `  有色区 ${(sa.sc * 100).toFixed(1)}% → ${(sb.sc * 100).toFixed(1)}%`, `  ${(sa.v * 100).toFixed(1)}% → ${(sb.v * 100).toFixed(1)}%`);
    if (process.argv.slice(2).length) {
      const k = 0.3, w = Math.round(src.w * k), h = Math.round(src.h * k), out = { w: w * 2 + 10, h, data: new Uint8Array((w * 2 + 10) * h * 4) };
      [a, b].forEach((d, n) => {
        const r = resize({ w: src.w, h: src.h, data: d }, w, h);
        for (let j = 0; j < h; j++) for (let x = 0; x < w; x++) {
          const si = (j * w + x) * 4, al = r.data[si + 3] / 255, di = (j * out.w + n * (w + 10) + x) * 4;
          out.data[di] = Math.round(r.data[si] * al + 29 * (1 - al)); out.data[di + 1] = Math.round(r.data[si + 1] * al + 34 * (1 - al)); out.data[di + 2] = Math.round(r.data[si + 2] * al + 69 * (1 - al)); out.data[di + 3] = 255;
        }
      });
      writePng(path.join(ROOT, "work", "shots", "tone_cmp_" + id + ".png"), out);
    }
  }
  if (tot.n > 1) console.log(`平均（${tot.n} 张）`.padEnd(14), `${(tot.s0 / tot.n * 100).toFixed(1)}% → ${(tot.s1 / tot.n * 100).toFixed(1)}%`, `  有色区 ${(tot.c0 / tot.n * 100).toFixed(1)}% → ${(tot.c1 / tot.n * 100).toFixed(1)}%`, `  ${(tot.v0 / tot.n * 100).toFixed(1)}% → ${(tot.v1 / tot.n * 100).toFixed(1)}%`);
}
