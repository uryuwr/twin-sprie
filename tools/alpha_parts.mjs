// 用法: node tools/alpha_parts.mjs <png...>：alpha>40 的 8 连通分量，列出主体以外的小块（离散斑点 / 飘出的碎片），以及半透明像素占比与分布
import { readPng } from "./png.mjs";
for (const f of process.argv.slice(2)) {
  const im = readPng(f), { w, h, data } = im, lab = new Int32Array(w * h).fill(-1), comps = [];
  for (let s = 0; s < w * h; s++) {
    if (lab[s] >= 0 || data[s * 4 + 3] <= 40) continue;
    const id = comps.length, st = [s]; lab[s] = id; let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (st.length) { const p = st.pop(), x = p % w, y = (p / w) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (lab[q] < 0 && data[q * 4 + 3] > 40) { lab[q] = id; st.push(q); } } }
    comps.push({ n, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] });
  }
  comps.sort((a, b) => b.n - a.n);
  const main = comps[0], rest = comps.slice(1);
  // 半透明：16<a<200 的像素数，以及它们在 64px 网格里最集中的块
  let semi = 0, opaque = 0; const grid = new Map();
  for (let i = 0; i < w * h; i++) { const a = data[i * 4 + 3]; if (a > 200) opaque++; else if (a > 16) { semi++; const k = `${((i % w) >> 6) << 6},${(((i / w) | 0) >> 6) << 6}`; grid.set(k, (grid.get(k) || 0) + 1); } }
  const hot = [...grid].filter(([, v]) => v > 64 * 64 * 0.5).map(([k]) => k);
  console.log(f.split(/[\/]/).pop(), `main=${main.n}px box=${main.box}  others=${rest.length} (sum ${rest.reduce((a, c) => a + c.n, 0)}px)`);
  console.log("  biggest others:", rest.slice(0, 12).map((c) => `${c.n}@${c.box.slice(0, 2)}`).join("  "));
  console.log(`  semi(16<a<=200)=${semi} = ${(100 * semi / (semi + opaque)).toFixed(1)}% of figure; 64px cells >50% semi: ${hot.length} ${hot.slice(0, 20).join(" ")}`);
}
