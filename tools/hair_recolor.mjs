// 头发程序染色（技术美术 2026-11-21）：露缇亚浅金发 → 银白。制作人 2026-11-21 定 **B 暖银白（珍珠 / 淡紫）** 落地。纯 Node、单线程，不开浏览器。
// 思路沿用 tools/cards_flame.mjs（纯像素遮罩 + 连通块筛选 + 羽化）。浅金发和皮肤色相几乎重合（Lab hab 78° vs 47–57°，阴影处交叠）、
// 和金饰也接近（金饰 C 22–32、L 44–77），只靠颜色选不干净，所以：
//   ① 颜色隶属度（Lab）：头发 = hab 58–104°、C 3–30、L ≥ 40；发丝阴影（偏橙、C ≥ 20）只能被"补洞 / 贴边"收，不能当通路；
//      皮肤（hab 25–60、C 5–22、L > 66，hab > 54 且 C ≥ 15 的算发丝阴影）全局降权；脸区（eye / chin 自动推出的椭圆 + 可选手标多边形）里只收明确的头发色；
//      金属 = C ≥ 22、hab 50–82、L < 62（金饰固有色段）→ 不可通行。
//   ② 连通块：所有可通行像素做 8 邻接连通块；"自动种子" = 面积 ≥ 最大块 × autoFrac、平均色像头发的块（头发总是画面里最大的那片浅黄）；
//      可再手标 seeds。③ 跨描线桥接：离已选头发 ≤ bridgePx 的块整块并入（辫子被描线切成小格），但边界一圈多是金属的块不并（描金高光）。
//   ④ 补洞：被头发整圈包住的小洞填回；洞里银灰（星形发饰）/ 金属 / 皮肤占比高的不填。
//   ⑤ 排除：exclude（硬排除、羽化，如金肩甲、大招图横穿头发的淡金刀光）、protect / 自动星框（框内只保护银灰 / 金属 / 非发色像素，不羽化）。⑥ 贴边外扩收半透明发梢 / 描线 / AA 边，盒式模糊羽化。
// 染色 = 渐变映射：保留原图 L*（明暗与发丝细节，中间调略提亮），a*b* 按 L* 查色板（暗部淡紫 / 冷蓝、中间调浅银灰、高光近白），按遮罩权重在 Lab 里混合；α 不动。
//
// 用法（在 twin-spire 下）：
//   node tools/hair_recolor.mjs apply [组…] [--debug]   组：card / story / select / ub / actor（缺省全部）。产物：
//        卡图 / 表情 / 立绘 / 大招图 → 源图同目录 <原名>_silver.png（源图不动；cards_bake 自动读 _silver，select / story / cutin 的源路径已指向 _silver）；
//        Q 版骨骼部件 → 读 doc/twin-spire/art/锚点_v1/lutia_actor_gold/（原版备份）→ 写 assets/actors/lutia/（逐像素对齐，α 不变）。
//        同时写 work/hair_silver/report.json（自动检查）+ work/hair_silver/dbg/<键>.png（遮罩叠图，--debug 时出全尺寸）。
//   node tools/hair_recolor.mjs check                    只读已生成的 _silver 重算检查（不改文件）
//   node tools/hair_recolor.mjs page                     重建对比页 doc/twin-spire/art/染色试验_v1/index.html（原图 | 遮罩 | 银白）
//   node tools/hair_recolor.mjs trial <键…>              试验：A / B 两版都出，写 work/hair_silver/full_<A|B>/
// 回退：删掉 *_silver.png（卡图），select_bake / story_bake / portraits.js 的源路径改回原图，assets/actors/lutia 用 lutia_actor_gold 覆盖回去，再重烘。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ———————————————————————— 色彩 ————————————————————————
const lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const fL = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function toLab(r, g, b) {
  const R = lin[r], G = lin[g], B = lin[b];
  const x = fL((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), y = fL(R * 0.2126 + G * 0.7152 + B * 0.0722), z = fL((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const fi = (t) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);
const gam = (c) => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(c * 255))); };
export function fromLab(L, a, b) {
  const y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200;
  const X = fi(x) * 0.95047, Y = fi(y), Z = fi(z) * 1.08883;
  return [gam(X * 3.2406 - Y * 1.5372 - Z * 0.4986), gam(-X * 0.9689 + Y * 1.8758 + Z * 0.0415), gam(X * 0.0557 - Y * 0.204 + Z * 1.057)];
}
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const band = (x, lo, hi, soft) => ss(lo - soft, lo, x) * (1 - ss(hi, hi + soft, x));
const hueOf = (a, b) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

// ———————————————————————— 色板（渐变映射）————————————————————————
// stops：[t, hab°, C]，t = (L_out − L0) / (L1 − L0)，在 a*b* 上线性插值（不在色相上插，避免绕圈）。
// lift：L_out = L + lift·(100 − L)·(L/100)·4（中间调提亮、两端不动，保发丝对比）。cK：整体色度倍率（卡图要过 vivid 提饱和，先收一点）。
export const SCHEMES = Object.freeze({
  A: { name: "冷银白（偏蓝）", L0: 30, L1: 98, lift: 0.10, cK: 1, stops: [[0, 262, 16], [0.45, 245, 9], [0.75, 232, 4.5], [0.92, 225, 1.8], [1, 220, 0.6]] },
  B: { name: "暖银白（珍珠 / 淡紫）", L0: 30, L1: 98, lift: 0.10, cK: 1, stops: [[0, 298, 18], [0.45, 308, 9.5], [0.75, 330, 4.6], [0.92, 15, 2.0], [1, 40, 0.8]] },
});
/** 卡图用：B 的色度 × 0.7（cards_bake 之后还有 vivid：低饱和像素约被放大 1.4–1.5 倍，过完回到 B 的目标）。 */
export const SCHEME_CARD = Object.freeze({ ...SCHEMES.B, name: "B（卡图，预留 vivid）", cK: 0.7 });
function paletteLUT(S) {
  const lut = new Float32Array(101 * 2), k = S.cK ?? 1;
  const ab = S.stops.map(([t, h, c]) => [t, k * c * Math.cos((h * Math.PI) / 180), k * c * Math.sin((h * Math.PI) / 180)]);
  for (let L = 0; L <= 100; L++) {
    const t = Math.max(0, Math.min(1, (L - S.L0) / (S.L1 - S.L0)));
    let q = 0; while (q < ab.length - 2 && t > ab[q + 1][0]) q++;
    const [t0, a0, b0] = ab[q], [t1, a1, b1] = ab[q + 1], u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0 || 1)));
    lut[L * 2] = a0 + (a1 - a0) * u; lut[L * 2 + 1] = b0 + (b1 - b0) * u;
  }
  return lut;
}

// ———————————————————————— 几何 ————————————————————————
const xfp = (poly, xf) => (xf ? poly.map(([x, y]) => [(x - xf.ox) * xf.s, (y - xf.oy) * xf.s]) : poly);
export function polyMask(w, h, polys, xf, m = new Uint8Array(w * h)) {
  for (let poly of polys || []) {
    poly = xfp(poly, xf);
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w - 1, Math.ceil(x1)); y1 = Math.min(h - 1, Math.ceil(y1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if (yi > y + 0.5 !== yj > y + 0.5 && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) c = !c;
      }
      if (c) m[y * w + x] = 1;
    }
  }
  return m;
}
/** 脸区椭圆：两眼中点 eye、下巴 chin（F = 眼—下巴）→ 中心 (eye.x + dx·F, eye.y + 0.25F)，半轴 rx·F × 0.8F（覆盖眉到下巴、两耳）。 */
function faceEllipse(w, h, eye, chin, rx = 1.0, dx = 0, m) {
  const F = chin - eye[1], cx = eye[0] + dx * F, cy = eye[1] + 0.25 * F, ax = rx * F, ay = 0.8 * F;
  for (let y = Math.max(0, Math.floor(cy - ay)); y <= Math.min(h - 1, Math.ceil(cy + ay)); y++)
    for (let x = Math.max(0, Math.floor(cx - ax)); x <= Math.min(w - 1, Math.ceil(cx + ax)); x++)
      if (((x - cx) / ax) ** 2 + ((y - cy) / ay) ** 2 <= 1) m[y * w + x] = 1;
  return m;
}
function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), d = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / d; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / d; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
function dilate(m, w, h, r) {   // 二值膨胀（方核，可分离两遍）
  const a = new Uint8Array(w * h), b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; a[y * w + x] = x - last <= r ? 1 : 0; } last = 1e9; for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= r) a[y * w + x] = 1; } }
  for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { if (a[y * w + x]) last = y; b[y * w + x] = y - last <= r ? 1 : 0; } last = 1e9; for (let y = h - 1; y >= 0; y--) { if (a[y * w + x]) last = y; if (last - y <= r) b[y * w + x] = 1; } }
  return b;
}

// ———————————————————————— 遮罩 ————————————————————————
export const MASK = Object.freeze({
  hLo: 58, hHi: 104, hSoft: 8,       // 头发黄色相（Lab hab°）
  cMax: 30, cSoft: 6, cMin: [2, 5],  // 头发色度（cMin：纱后面透出的头发色度很低）
  lMin: 40, lSoft: 8,                // 头发明度下限（更暗的是描线，只靠补洞 / 贴边收）
  shadowH: [34, 60], shadowC: 20, shadowW: 0.3,   // 发丝阴影：偏橙、色度高；权重 < τ，只能被补洞 / 贴边收（皮肤阴影同色，不能当通路）
  neutralC: 7, neutralL: 84,         // 近白高光：C < 7 且 L > 84（只在贴着头发时收）
  skinH: [25, 60], skinC: [5, 22], skinL: 66, skinK: 0.85,   // 皮肤色：全局降权 skinK；脸区内判 0
  metalC: 22, metalH: [50, 82], metalL: 62,                  // 金属固有色段：不可通行
  metalBorder: 0.25,                 // 桥接 / 自动种子：块边界一圈里金属像素占比 > 此值的不要（描金高光块）
  silverHole: 0.2,                   // 补洞：洞里银灰（C < 8、35 < L < 85）占比 > 此值的不填（星形发饰）
  darkIn: 0.75,                      // ⑤e 大块暗部并入：边界里头发占比
  lineEnv: 0.12, lineIn: 0.6,        // ⑤b 被头发包着的描线
  glowL: 92,                         // glow 带（刀光弧）里 L ≥ glowL 的算光，保留
  starClose: 0.05,                   // 星框内银灰闭运算半径（× F）
  starGray: 0.2,                     // 星块里银灰（非近白）像素占比下限：发丝高光几乎全是近白，靠这个排除
  starArea: 0.012,                   // 自动星形发饰：银灰连通块面积下限（× F²）
  lockArea: 0.006, lockOpen: 0.3, lockNear: 0.8,    // 独立发束（见 ②b）
  shadowSkin: 0.3, shadowNear: 0.6,    // 发丝阴影块并入条件（见 ③b）
  bridgeNear: 0.5,                   // 桥接：块的边界（非透明的邻居）里至少这么多落在已选头发的 bridgePx 范围内（辫格四周都是头发；肩甲、领扣只有一侧挨头发）
  tau: 0.35,                         // 可通行阈值
  autoFrac: 0.2, autoC: [7, 30], autoH: [62, 102],   // 自动种子：面积 ≥ 最大块 × autoFrac、平均色度 / 色相像头发
  bridgePx: 4, bridgeIter: 10,       // 跨描线桥接距离（按 Q 版原图尺度，随 scale 缩放）/ 轮数
  holeFrac: 0.004,                   // 补洞：面积 < 总像素 × holeFrac 的封闭洞
  edgePx: 3, blurPx: 1,              // 贴边外扩 / 羽化（同上，随 scale 缩放）
  faceRx: 0.75,                      // 脸区椭圆横半轴（× 眼—下巴）
});
const Q_F = 100;   // Q 版原图 lutia_sd_01 的眼—下巴约 100 px：所有像素类参数按它定，换图按 F / Q_F 缩放

/** 头发遮罩（Float32Array 0..1，长度 w·h；附带 .cls = 像素分类）。cfg：seeds / face / exclude / protect / limit / whole / xform / eye / chin / faceDx / autoSeed。 */
export function hairMask(img, cfg = {}, P = MASK) {
  const { w, h, data } = img, n = w * h;
  if (cfg.whole) { const m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = data[i * 4 + 3] > 0 ? 1 : 0; m.cls = new Uint8Array(n).fill(1); return m; }
  const xf = cfg.xform;
  const scale = xf ? xf.s : cfg.eye ? (cfg.chin - cfg.eye[1]) / Q_F : Math.max(w, h) / 1536;
  const face = polyMask(w, h, cfg.face, xf), excl = polyMask(w, h, cfg.exclude, xf), prot = polyMask(w, h, cfg.protect, xf), glow = polyMask(w, h, cfg.glow, xf), keep = new Uint8Array(n);
  // keep = 饰物像素（protect 框 / 自动星框里的银灰、金属、非发色）：不通行、最终硬置 0，但不羽化——羽化会把紧挨着的发丝一起留成金色
  if (cfg.eye) faceEllipse(w, h, cfg.eye, cfg.chin, cfg.faceRx ?? P.faceRx, cfg.faceDx || 0, face);
  const limit = cfg.limit ? polyMask(w, h, cfg.limit, xf) : null;
  // ① 分类 + 隶属度。cls：1 头发色、2 近白、3 暗线、4 皮肤、5 金属、6 半透明、7 其他暖色、8 银灰
  const wc = new Float32Array(n), cls = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3]; if (a < 8) continue;
    const [L, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const C = Math.hypot(A, B), H = hueOf(A, B);
    let v = band(H, P.hLo, P.hHi, P.hSoft) * (1 - ss(P.cMax, P.cMax + P.cSoft, C)) * ss(P.lMin - P.lSoft, P.lMin, L) * ss(P.cMin[0], P.cMin[1], C);
    if (H >= P.shadowH[0] && H <= P.shadowH[1] && C >= P.shadowC && C <= 40 && L > 45 && L < 86 && !face[i]) v = Math.max(v, P.shadowW);
    const skin = H >= P.skinH[0] && H <= P.skinH[1] && C >= P.skinC[0] && C <= P.skinC[1] && L > P.skinL && !(H > 54 && C >= 15) && (L >= 80 || H < 52);   // 亮皮肤 L ≥ 80；hab 52–60 又偏暗的是纱后 / 背光的头发
    const metal = C >= P.metalC && H >= P.metalH[0] && H <= P.metalH[1] && L < P.metalL;
    if (skin) { v *= face[i] ? 0 : 1 - P.skinK; cls[i] = 4; }
    else if (face[i] && H < 62 && C < 20) v = 0;   // 脸区内只收明确的头发色
    if (cls[i] !== 4) {
      if (metal) { cls[i] = 5; v = 0; }
      else if (C < P.neutralC && L > P.neutralL) cls[i] = 2;
      else if (C < 8 && L > 35) cls[i] = 8;
      else if (L < P.lMin) cls[i] = 3;
      else if (v > 0) cls[i] = 1;
      else if (H >= 15 && H <= 110 && C >= 8) cls[i] = 7;
      if (a < 200 && !cls[i]) cls[i] = 6;
    }
    if (glow[i] && L >= P.glowL) { keep[i] = 1; v = 0; }   // 光弧带：只留亮的光（芯 + 晕），带里的头发照染，没有硬边
    if (prot[i] && (cls[i] === 8 || (C >= 8 && (H < P.hLo - 4 || H > P.hHi + 4)))) { keep[i] = 1; v = 0; }
    if (excl[i] || (limit && !limit[i])) v = 0;
    wc[i] = v;
  }
  // ①b 自动找星形发饰：头部范围内（眼两侧 ±2F、眉上 2.2F 到下巴）"银灰"像素（C < 8、35 < L < 85）的连通块，面积 ≥ starArea·F²；
  //     （含近白：星面高光）块的包围盒外扩 15% 当 protect 框：框内只保护银灰（C < 8、35 < L < 85）/ 金属 / 非发色像素（keep，不羽化），近白和头发照染——误把发丝高光当成星也无害。手标 protect 同规则。
  const stars = [];
  if (cfg.eye && cfg.autoStar !== false) {
    const F = cfg.chin - cfg.eye[1], x0 = Math.max(0, Math.round(cfg.eye[0] - 2 * F)), x1 = Math.min(w - 1, Math.round(cfg.eye[0] + 2 * F));
    const y0 = Math.max(0, Math.round(cfg.eye[1] - 2.2 * F)), y1 = Math.min(h - 1, Math.round(cfg.chin));
    const seen = new Uint8Array(n), st = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x; if (seen[i] || (cls[i] !== 8 && cls[i] !== 2)) continue;
      let area = 0, gray = 0, bx0 = x, bx1 = x, by0 = y, by1 = y; st.push(i); seen[i] = 1;
      while (st.length) {
        const j = st.pop(), jx = j % w, jy = (j / w) | 0; area++; if (cls[j] === 8) gray++;
        if (jx < bx0) bx0 = jx; if (jx > bx1) bx1 = jx; if (jy < by0) by0 = jy; if (jy > by1) by1 = jy;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = jx + dx, yy = jy + dy; if (xx < x0 || yy < y0 || xx > x1 || yy > y1) continue;
          const q = yy * w + xx; if (!seen[q] && (cls[q] === 8 || cls[q] === 2)) { seen[q] = 1; st.push(q); }
        }
      }
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      if (process.env.HAIR_DEBUG && area > 0.005 * F * F) console.log("star?", area, (area / F / F).toFixed(3), bx0, by0, bw, bh, (area / (bw * bh)).toFixed(2));
      if (area >= P.starArea * F * F && bw < 1.6 * F && bh < 1.6 * F && area / (bw * bh) > 0.18 && gray >= area * P.starGray) stars.push([bx0 - 0.15 * bw, by0 - 0.15 * bh, bx1 + 0.15 * bw, by1 + 0.15 * bh]);
    }
    // 星面被金色反光切成几块：相互挨着（间隙 < 0.1F）的框并成一个
    for (let merged = true; merged; ) {
      merged = false;
      for (let a = 0; a < stars.length && !merged; a++) for (let b = a + 1; b < stars.length && !merged; b++) {
        const A = stars[a], B = stars[b], g = 0.1 * F;
        if (A[0] - g <= B[2] && B[0] - g <= A[2] && A[1] - g <= B[3] && B[1] - g <= A[3]) { stars[a] = [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[2], B[2]), Math.max(A[3], B[3])]; stars.splice(b, 1); merged = true; }
      }
    }
    // 手标 dropStar（点）：落在这些点上的自动星框作废——发顶高光 / 纱后低色度的头发也会被认成"银灰块"（坑 RC15），框里闭运算把整块头发留成金色
    if (cfg.dropStar) for (let s = stars.length - 1; s >= 0; s--) { const b = stars[s]; if (cfg.dropStar.some(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) stars.splice(s, 1); }
    if (process.env.HAIR_DEBUG) console.log("stars", stars.map((b) => b.map(Math.round)));
    // 星面上有金色反光（发色同色段），只按颜色保护会把星染掉一半：框内对银灰像素做闭运算（半径 starClose·F）连成星形实心块，块内全保留
    const rC = Math.max(2, Math.round(P.starClose * F));
    for (const [ax, ay, bx, by] of stars) {
      const X0 = Math.max(0, Math.floor(ax)), Y0 = Math.max(0, Math.floor(ay)), X1 = Math.min(w - 1, Math.ceil(bx)), Y1 = Math.min(h - 1, Math.ceil(by)), lw = X1 - X0 + 1, lh = Y1 - Y0 + 1;
      const sil = new Uint8Array(lw * lh);
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if (cls[(Y0 + y) * w + X0 + x] === 8) sil[y * lw + x] = 1;
      const dl = dilate(sil, lw, lh, rC), inv = Uint8Array.from(dl, (v) => 1 - v), notClosed = dilate(inv, lw, lh, rC);   // 闭运算 = 腐蚀(膨胀)；腐蚀 = 非(膨胀(非))
      let nG = 0, nW = 0;
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
        if (notClosed[y * lw + x]) continue; const i = (Y0 + y) * w + X0 + x; if (data[i * 4 + 3] < 8) continue;
        if (cls[i] === 8) { nG++; continue; }
        const [, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), C = Math.hypot(A, B), H = hueOf(A, B);
        if (C >= 8 && H >= 35 && H <= 105) nW++;
      }
      if (process.env.HAIR_DEBUG) console.log("starbox", [ax, ay, bx, by].map(Math.round).join(","), "gray", nG, "warm", nW, (nG / (nG + nW || 1)).toFixed(2));
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
        const i = (Y0 + y) * w + X0 + x; if (data[i * 4 + 3] < 8) continue;
        const [, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), C = Math.hypot(A, B), H = hueOf(A, B);
        if (!notClosed[y * lw + x] || cls[i] === 8 || (C >= 8 && (H < P.hLo - 4 || H > P.hHi + 4))) { keep[i] = 1; wc[i] = 0; }
      }
    }
  }
  const pass = (i) => wc[i] >= P.tau;
  // ② 可通行像素的连通块 + 块统计（面积、平均 a*b*、边界金属占比）
  const lab = new Int32Array(n).fill(-1), stack = new Int32Array(n), comps = [];
  for (let i = 0; i < n; i++) {
    if (lab[i] >= 0 || !pass(i)) continue;
    const id = comps.length, px = [], bd = []; let sp = 0, sa = 0, sb = 0, sl = 0, bm = 0, bt = 0, bx = 0, bl = 0;
    stack[sp++] = i; lab[i] = id;
    while (sp) {
      const j = stack[--sp]; px.push(j);
      const [L0, A, B] = toLab(data[j * 4], data[j * 4 + 1], data[j * 4 + 2]); sa += A; sb += B; sl += L0;
      const x = j % w, y = (j / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (pass(q)) { if (lab[q] < 0) { lab[q] = id; stack[sp++] = q; } }
        else if (data[q * 4 + 3] >= 8) { bt++; bd.push(q); if (cls[q] === 5) bm++; else if (cls[q] === 3) bl++; } else bx++;
      }
    }
    const ma = sa / px.length, mb = sb / px.length;
    comps.push({ px, bd, area: px.length, L: sl / px.length, C: Math.hypot(ma, mb), H: hueOf(ma, mb), metal: bt ? bm / bt : 0, open: (bx + bm + bl) / (bx + bt || 1) });   // open：边界里透明 + 描线（暗线 / 金属色段）的占比
  }
  const grown = new Uint8Array(n), take = (c) => { for (const j of c.px) grown[j] = 1; c.px = []; c.taken = true; };
  if (process.env.HAIR_DEBUG) console.log(comps.filter((c) => c.area > 500).sort((a, b) => b.area - a.area).slice(0, 8).map((c) => [c.area, c.C.toFixed(1), c.H.toFixed(0), c.metal.toFixed(2)]));
  if (cfg.autoSeed !== false && comps.length) {
    const big = Math.max(...comps.map((c) => c.area));
    for (const c of comps) if (c.area >= big * P.autoFrac && c.C >= P.autoC[0] && c.C <= P.autoC[1] && c.H >= P.autoH[0] && c.H <= P.autoH[1] && (c.metal <= P.metalBorder || c.area >= big * 0.5)) take(c);   // 最大那片头发的边界本来就挨着发丝暗部（也落在"金属"色段），不看边界
  }
  for (let [sx, sy] of cfg.seeds || []) {
    if (xf) { sx = (sx - xf.ox) * xf.s; sy = (sy - xf.oy) * xf.s; }
    sx = Math.round(sx); sy = Math.round(sy);
    let hit = -1;
    for (let r = 0; r <= 4 && hit < 0; r++) for (let dy = -r; dy <= r && hit < 0; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = sx + dx, y = sy + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (lab[y * w + x] >= 0) { hit = lab[y * w + x]; break; }
    }
    if (hit >= 0 && !comps[hit].taken) take(comps[hit]);
  }
  // ②b 飘在外面的独立发束：面积 ≥ lockArea·F²、平均色和主发块接近（ΔH ≤ 10°、ΔC ≤ 6、L ≥ 主发 − 12）、边界大半是透明（open ≥ lockOpen）
  if (comps.length) {
    const main = comps.filter((c) => c.taken).sort((a, b) => b.area - a.area)[0], F = cfg.eye ? cfg.chin - cfg.eye[1] : Q_F * scale;
    const near = main ? dilate(grown, w, h, Math.round(P.lockNear * F)) : null;   // 发束离主发不远（远处同色的是链条 / 光效）
    if (main) for (const c of comps) if (!c.taken && near[c.px[0]] && c.area >= P.lockArea * F * F && Math.abs(c.H - main.H) <= 14 && Math.abs(c.C - main.C) <= 8 && c.L >= main.L - 18 && c.open >= P.lockOpen && c.metal <= 0.5) take(c);   // 发束外轮廓的棕描线也落在"金属"色段，这里只挡边界全是金属的块
  }
  // ③ 跨描线桥接
  const br = Math.max(1, Math.round(P.bridgePx * scale));
  for (let it = 0; it < P.bridgeIter; it++) {
    const ring = dilate(grown, w, h, br), ringW = dilate(grown, w, h, Math.max(br, Math.round(0.12 * (cfg.eye ? cfg.chin - cfg.eye[1] : Q_F * scale)))), cand = new Set(), add = [];
    for (let i = 0; i < n; i++) if (ringW[i] && !grown[i] && lab[i] >= 0 && !comps[lab[i]].taken) cand.add(lab[i]);
    // 边界多是"金属色"（深棕粗描线）的块：用宽环（0.12F）量，四周 ≥ 85% 都挨着头发（辫子的小格）才并；金饰只有一侧挨头发
    for (const c of cand) { const b = comps[c].bd, mt = comps[c].metal > P.metalBorder, rg = mt ? ringW : ring; let near = 0; for (const q of b) if (rg[q]) near++; if (!b.length || near >= b.length * (mt ? 0.85 : P.bridgeNear)) add.push(c); }
    if (!add.length) break;
    for (const c of add) take(comps[c]);
  }
  // ③b 发丝阴影块（偏橙、权重 shadowW，不能当通路）：块的边界里皮肤 < shadowSkin、且 ≥ shadowNear 挨着已选头发（或透明）→ 整块并入。
  //     皮肤阴影（肩、颈、手臂）边界大片挨着亮皮肤，不会被并。并完再桥接一轮。
  {
    const ring = dilate(grown, w, h, br), seen = new Uint8Array(n); let added = 0;
    for (let i = 0; i < n; i++) {
      if (seen[i] || grown[i] || wc[i] < P.shadowW * 0.99 || wc[i] >= P.tau || face[i]) continue;
      const px = []; let sp = 0, bt = 0, bs = 0, bn = 0; stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const j = stack[--sp]; px.push(j); const x = j % w, y = (j / w) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (!grown[q] && wc[q] >= P.shadowW * 0.99 && wc[q] < P.tau && !face[q]) { if (!seen[q]) { seen[q] = 1; stack[sp++] = q; } continue; }
          bt++; if (cls[q] === 4) bs++; if (grown[q] || ring[q] || data[q * 4 + 3] < 8) bn++;
        }
      }
      if (bt && bs < bt * P.shadowSkin && bn >= bt * P.shadowNear) { for (const j of px) grown[j] = 1; added++; }
    }
    if (added) for (let it = 0; it < P.bridgeIter; it++) {
      const rg = dilate(grown, w, h, br), cand = new Set(), add = [];
      for (let i = 0; i < n; i++) if (rg[i] && !grown[i] && lab[i] >= 0 && !comps[lab[i]].taken && comps[lab[i]].metal <= P.metalBorder) cand.add(lab[i]);
      for (const c of cand) { const b = comps[c].bd; let near = 0; for (const q of b) if (rg[q]) near++; if (!b.length || near >= b.length * P.bridgeNear) add.push(c); }
      if (!add.length) break;
      for (const c of add) take(comps[c]);
    }
  }
  // ④ 补洞：非头发的 4 邻接连通块，不碰图边 / 透明、面积小，且不是饰物 / 金属 / 皮肤为主的洞
  const holeMax = Math.max(12, n * P.holeFrac), hl = new Int32Array(n).fill(-1), m = new Float32Array(n);
  for (let i = 0; i < n; i++) if (grown[i]) m[i] = Math.max(wc[i], 0.85);
  for (let i = 0; i < n; i++) {
    if (grown[i] || hl[i] >= 0) continue;
    let sp = 0, area = 0, edge = false, sil = 0, met = 0, sk = 0; const px = [];
    stack[sp++] = i; hl[i] = 1;
    while (sp) {
      const j = stack[--sp]; area++; if (area <= holeMax) px.push(j);
      const c = cls[j]; if (c === 8) sil++; else if (c === 5) met++; else if (c === 4) sk++;
      const x = j % w, y = (j / w) | 0; if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || data[j * 4 + 3] < 8) edge = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx; if (!grown[q] && hl[q] < 0) { hl[q] = 1; stack[sp++] = q; }
      }
    }
    if (edge || area > holeMax || sil > area * P.silverHole || sk > area * 0.3) continue;   // 金属色的洞照填：被头发包住的多是发丝暗部（金饰另有排除框）
    for (const j of px) if (cls[j] !== 4 && cls[j] !== 5 && !excl[j] && !(face[j] && cls[j] !== 1 && cls[j] !== 2 && cls[j] !== 3)) m[j] = 1;
  }
  // ⑤ 贴边外扩：半透明发梢、近白、暗线、外轮廓的棕橙描线（脸区里只收暗线）
  const r = Math.max(1, Math.round(P.edgePx * scale)), ring = dilate(grown, w, h, r);
  for (let i = 0; i < n; i++) {
    if (m[i] > 0 || !ring[i] || excl[i]) continue;
    const c = cls[i];
    if (c === 4 || c === 5 || c === 8 || c === 0) continue;
    if (face[i] && c !== 3) continue;
    m[i] = c === 1 ? Math.max(wc[i], 0.6) : c === 3 || c === 7 ? 0.9 : 0.7;
  }
  if (process.env.HAIR_PROBE) for (const pt of process.env.HAIR_PROBE.split(";")) { const [x, y] = pt.split(",").map(Number), i = y * w + x, c = lab[i] >= 0 ? comps[lab[i]] : null; console.log("probe", x, y, JSON.stringify({ wc: wc[i].toFixed(2), cls: cls[i], face: face[i], excl: excl[i], grown: grown[i], m: m[i].toFixed(2), comp: c && { open: c.open.toFixed(2), L: c.L.toFixed(0), area: c.area, taken: !!c.taken, metal: c.metal.toFixed(2), C: c.C.toFixed(1), H: c.H.toFixed(0), bd: c.bd.length } })); }
  // ⑤b 被头发包着的描线 / 暗部：周围 ±lineEnv·F 里头发占比 > lineIn 的像素（发丝间的棕描线、外轮廓线内侧，常落在"金属"色段）也染，免得银发上留棕线。
  //     金饰只有一侧挨头发，占比到不了。皮肤、keep、排除区不动。
  {
    const F = cfg.eye ? cfg.chin - cfg.eye[1] : Q_F * scale, rr = Math.max(2, Math.round(P.lineEnv * F));
    const env = boxBlur(Float32Array.from(grown), w, h, rr), opq = boxBlur(Float32Array.from({ length: n }, (_, i) => (data[i * 4 + 3] >= 8 ? 1 : 0)), w, h, rr);   // 只按不透明邻居算（外轮廓线一半挨着透明）
    for (let i = 0; i < n; i++) {
      if (m[i] >= 0.9 || keep[i] || excl[i] || data[i * 4 + 3] < 8 || env[i] <= P.lineIn * opq[i]) continue;
      const c = cls[i]; if (c === 4 || (face[i] && c !== 3 && c !== 5)) continue;
      m[i] = Math.max(m[i], 0.9);
    }
  }
  // ⑤e 大块暗部（发丝阴影 / 背光处，C 20–25、L 45–60，落在"金属"色段，面积大到补洞和 ⑤b 都收不了）：
  //     暗色 / 橙棕 / 描线像素的连通块，边界里非透明邻居 ≥ darkIn 是已选头发 → 整块并入。金饰的边界一大半是布料 / 皮肤，过不了。
  {
    const seen = new Uint8Array(n), st = [];
    const ok = (i) => !grown[i] && m[i] < 0.85 && !keep[i] && !excl[i] && !face[i] && data[i * 4 + 3] >= 8 && (cls[i] === 5 || cls[i] === 7 || cls[i] === 3 || (wc[i] > 0 && wc[i] < P.tau));
    for (let i = 0; i < n; i++) {
      if (seen[i] || !ok(i)) continue;
      const px = []; let g = 0, o = 0; st.push(i); seen[i] = 1;
      while (st.length) {
        const j = st.pop(); px.push(j); const x = j % w, y = (j / w) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx; if (seen[q]) continue;
          if (ok(q)) { seen[q] = 1; st.push(q); continue; }
          if (data[q * 4 + 3] < 8) continue;
          if (grown[q] || m[q] >= 0.85) g++; else o++;
        }
      }
      if (g + o && g >= (g + o) * P.darkIn) for (const j of px) m[j] = Math.max(m[j], 0.9);
    }
  }
  // ⑤c 眉毛（浅金，和发色一起换）：眼线以上 0.12F–0.5F、眼两侧 ±F 的带内，发色段且有色度的非皮肤像素（brow 记下这条带，检查时不算金饰）
  const brow = new Uint8Array(n);
  if (cfg.eye && cfg.brows !== false) {
    const F = cfg.chin - cfg.eye[1], y0 = Math.max(0, Math.round(cfg.eye[1] - 0.5 * F)), y1 = Math.round(cfg.eye[1] - 0.12 * F);
    const xa = Math.max(0, Math.round(cfg.eye[0] - F)), xb = Math.min(w - 1, Math.round(cfg.eye[0] + F));
    for (let y = y0; y <= y1; y++) for (let x = xa; x <= xb; x++) {
      const i = y * w + x; brow[i] = 2; if ( keep[i] || excl[i] || m[i] >= 0.85 || cls[i] === 4 || data[i * 4 + 3] < 8) continue;
      const [, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), C = Math.hypot(A, B), H = hueOf(A, B);
      if (H >= 55 && H <= 95 && C >= 14) m[i] = 0.85;
    }
  }
  // ⑤d 强制染（force 多边形）：纱 / 光膜后面透出来的头发和皮肤同色、又被膜的描线切碎，长不进去——框内凡是发色段（hab 35–105、C ≥ 6、非皮肤色）的像素都染；也用于飘在脸侧、偏橙的细发梢
  if (cfg.force || cfg.forceAll) {
    const fz = polyMask(w, h, cfg.force, xf), fa = polyMask(w, h, cfg.forceAll, xf);
    for (let i = 0; i < n; i++) if (fa[i]) fz[i] = 2;   // forceAll：连皮肤色也染（只框在确认没有皮肤的纱后头发上）
    for (let i = 0; i < n; i++) {
      if (!fz[i] || keep[i] || excl[i] || m[i] >= 0.9 || data[i * 4 + 3] < 8) continue;
      const [, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), C = Math.hypot(A, B), H = hueOf(A, B);
      if (H >= 35 && H <= 105 && C >= 6 && (cls[i] !== 4 || fz[i] === 2)) m[i] = 0.9;   // 框内只要不是皮肤色：橙棕的细发梢也收
    }
  }
  // ⑥ 羽化（排除区同样羽化）
  const bk = Math.max(1, Math.round(P.blurPx * scale));
  const bl = boxBlur(m, w, h, bk), ex = boxBlur(Float32Array.from(excl), w, h, bk);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = keep[i] ? 0 : Math.min(1, m[i] > 0 ? Math.max(bl[i], m[i] * 0.85) : bl[i] * 0.6) * (1 - ex[i]);
  out.cls = cls; out.brow = brow;
  if (cfg.wantComps) out.comps = comps.filter((c) => !c.taken).map((c) => ({ area: c.area, L: c.L, C: c.C, H: c.H, metal: c.metal, open: c.open, px: c.px }));   // 诊断：没被收的可通行块（work/hair_silver/r4/cands.mjs 找漏染发束用）
  return out;
}

/** 渐变映射染色，返回新 RGBA（α 不变）。scheme = SCHEMES 的键或色板对象。 */
export function recolorHair(img, mask, scheme = "B") {
  const S = typeof scheme === "string" ? SCHEMES[scheme] : scheme, lut = paletteLUT(S);
  const { w, h, data } = img, out = new Uint8Array(data);
  for (let i = 0; i < w * h; i++) {
    const m = mask[i]; if (m <= 0.004) continue;
    const [L, A, B] = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const Lo = Math.min(100, L + S.lift * (100 - L) * (L / 100) * 4), li = Math.round(Lo);
    const [r, g, b] = fromLab(L + (Lo - L) * m, A + (lut[li * 2] - A) * m, B + (lut[li * 2 + 1] - B) * m);
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
  }
  return { w, h, data: out };
}

/** 自动检查：头发区（遮罩 ≥ 0.6、α ≥ 200）输出的平均 L* / C* / 色相；皮肤（不在头发包围里的皮肤色像素）/ 金饰（见上）被染的比例与平均 ΔE（应 ≈ 0）。 */
export function checkRecolor(img, out, mask, F) {
  const { w, h } = img, cls = mask.cls; let hn = 0, sa = 0, sb = 0, sl = 0, sc = 0;
  // 被头发包着的"皮肤色 / 金属色"像素其实是发丝的亮部 / 暗部：周围 ±r 像素里遮罩均值 > 0.5 的不计入误染
  const env = boxBlur(Float32Array.from(mask, (v) => (v > 0.5 ? 1 : 0)), w, h, Math.max(3, Math.round((F || Math.max(w, h) / 15) * 0.12)));
  const grp = { skin: [0, 0, 0], metal: [0, 0, 0] };   // [总数, 被染数(遮罩 > 0.15), ΔE 和]
  // 金饰：金属色段像素的 8 邻接连通块里，"被头发包着"（env > 0.35）的像素不到一半的块才算金饰（发丝描线 / 暗部也落在金属色段，这样分开）
  const gold = new Uint8Array(w * h), seen = new Uint8Array(w * h), st = [], brow = mask.brow || new Uint8Array(w * h);   // 眉毛是有意染的，不算金饰
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || cls[i] !== 5) continue;
    const px = []; let inHair = 0; st.push(i); seen[i] = 1;
    while (st.length) { const j = st.pop(); px.push(j); if (env[j] > 0.35) inHair++; const x = j % w, y = (j / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (!seen[q] && cls[q] === 5) { seen[q] = 1; st.push(q); } } }
    if (inHair < px.length * 0.5) for (const j of px) gold[j] = 1;
  }
  for (let i = 0; i < w * h; i++) {
    if (img.data[i * 4 + 3] < 200) continue;
    const [L2, A2, B2] = toLab(out.data[i * 4], out.data[i * 4 + 1], out.data[i * 4 + 2]);
    const g = gold[i] && !brow[i] ? grp.metal : cls[i] === 4 && env[i] <= 0.35 ? grp.skin : null;
    if (!g) { if (mask[i] >= 0.6) { hn++; sl += L2; sa += A2; sb += B2; sc += Math.hypot(A2, B2); } continue; }
    g[0]++;
    if (mask[i] > 0.15) { g[1]++; const [L1, A1, B1] = toLab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]); g[2] += Math.hypot(L2 - L1, A2 - A1, B2 - B1); }
  }
  const FF = F || Math.max(w, h) / 15;
  const f = (g) => ({ n: g[0], dyed: g[0] ? +(g[1] / g[0] * 100).toFixed(2) : 0, dyedF2: +(g[1] / (FF * FF) * 100).toFixed(2), dE: g[1] ? +(g[2] / g[1]).toFixed(1) : 0 });   // dyedF2 = 被染像素 / 脸大小²（%）
  const ma = sa / hn, mb = sb / hn;
  const res = { hairPx: hn, hairL: +(sl / hn).toFixed(1), hairC: +(sc / hn).toFixed(1), hairMeanC: +Math.hypot(ma, mb).toFixed(1), hairH: +hueOf(ma, mb).toFixed(0), skin: f(grp.skin), metal: f(grp.metal) };
  Object.defineProperty(res, "maps", { value: { gold, env } });   // 诊断用（不进 report）
  return res;
}
/** 目标色带（B 暖银白）：头发区平均色度 ≤ 9、平均 L* ≥ 70；均值色相落在 淡紫—珍珠粉—暖白（270°–360°–70°）。
 *  皮肤 / 金饰被染：比例 ≤ 1.5%，或被染像素 ≤ 脸大小²（F²）的 2%（金饰总量很小时比例会被几十个贴边像素放大；2% F² ≈ 一根细发丝的量）。 */
export function passBand(c) {
  const hOk = c.hairMeanC < 1.5 || c.hairH >= 270 || c.hairH <= 70, okG = (g) => g.dyed <= 1.5 || g.dyedF2 <= 2;
  return { ok: c.hairC <= 9 && c.hairL >= 70 && hOk && okG(c.skin) && okG(c.metal), hOk };
}

// ———————————————————————— 目标清单（全部露缇亚素材）————————————————————————
const ARTDIR = "../doc/twin-spire/art/";
// Q 版骨骼部件：坐标复用原图 lutia_sd_01（head.png = 原图 (516,73) 起、×0.34），提示点按原图手标
const SD = {
  eye: [845, 425], chin: 525, faceRx: 1.05,
  seeds: [[760, 150], [540, 330], [420, 650], [985, 420], [960, 300], [1100, 650], [880, 200], [300, 820], [1180, 760]],
  face: [[[612, 372], [690, 318], [905, 318], [975, 380], [965, 520], [890, 560], [800, 585], [690, 570], [640, 520], [590, 500], [585, 420], [612, 400]]],
  protect: [[[960, 180], [1066, 180], [1066, 318], [960, 318]], [[1002, 308], [1056, 308], [1056, 366], [1002, 366]]],
};
const ACT_GOLD = ARTDIR + "锚点_v1/lutia_actor_gold/";
const sdPart = (f) => ({ group: "actor", src: ACT_GOLD + f, out: "assets/actors/lutia/" + f, ...SD, eye: undefined, xform: { ox: 516, oy: 73, s: 0.34 } });
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circ = (cx, cy, r, k = 28) => Array.from({ length: k }, (_, i) => [cx + r * Math.cos((i / k) * Math.PI * 2), cy + r * Math.sin((i / k) * Math.PI * 2)]);
const ell = (cx, cy, rx, ry, rot, k = 48) => { const a = (rot * Math.PI) / 180; return Array.from({ length: k + 1 }, (_, i) => { const t = (i / k) * Math.PI * 2, x = rx * Math.cos(t), y = ry * Math.sin(t); return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]; }); };
/** 折线 → 等宽带状多边形（半宽 r），给细长的刀光弧 / 剑身做排除带。 */
export function strokePoly(pts, r) {
  const L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], k = r / (Math.hypot(dx, dy) || 1);
    L.push([pts[i][0] - dy * k, pts[i][1] + dx * k]); R.push([pts[i][0] + dy * k, pts[i][1] - dx * k]);
  }
  return [...L, ...R.reverse()];
}
// 每张图的手标提示（只在自动结果不干净时加）：exclude 硬排除 / protect 软保护 / seeds 补种子 / faceDx 脸区横移
const HINTS = {
  select_full: { force: [[[822, 250], [965, 250], [975, 425], [830, 425]]], exclude: [strokePoly([[60, 300], [250, 432], [440, 560]], 20), rect(420, 535, 520, 675)], seeds: [[300, 500], [250, 600], [380, 470], [200, 680]] },   // 剑身 + 剑格（金）；剑后面的长发补种子
  face_happy: { seeds: [[1356, 1086]], exclude: [[[340, 985], [420, 1080], [470, 1060], [480, 1190], [330, 1180], [295, 1160], [300, 1060]]] },   // 左肩甲（金，和发色同色同亮，直接贴着发丝）
  ub: { seeds: [[1160, 1000], [1150, 1050], [1000, 780], [985, 900], [1000, 555], [1067, 844], [955, 444], [1040, 700], [1144, 1044], [1170, 960], [1150, 1100], [1090, 1030], [1040, 1020], [1110, 1060]], glow: [strokePoly([[1033, -10], [1150, 67], [1233, 200], [1275, 367], [1285, 550], [1267, 750], [1233, 933], [1183, 1067], [1200, 1300]], 26), strokePoly([[1215, 510], [1150, 700], [1083, 833], [1017, 933], [917, 1033], [800, 1133], [667, 1200], [540, 1240], [420, 1256]], 26)] },   // 横穿头发的淡金刀光弧（两道）：和发色同色，带内只留 L ≥ 92 的光
  face_surprised: { exclude: [[[585, 920], [740, 920], [740, 1010], [700, 1060], [680, 1200], [640, 1200], [620, 1060], [585, 1010]]] },   // 领口金十字饰
  // 卡图：和发色同色、又直接贴着头发的金饰（剑格、金光环、金盾），2026-11-21 逐张看"持剑的手"周围确认
  card_breakStar: { exclude: [rect(350, 630, 545, 845)] },
  card_meteorSlash: { exclude: [rect(740, 245, 870, 355)] },
  // 剑格、刃尖和护手按金属外缘走。矩形上沿曾把剑背弯发从 y=210 处切成银、金两截。
  card_fallingStar: { exclude: [
    [[442,212],[456,222],[471,226],[470,240],[475,249],[489,255],[501,245],[506,253],
      [521,248],[527,240],[531,239],[536,246],[559,238],[559,277],[540,284],[530,286],
      [521,292],[534,306],[523,311],[514,309],[518,324],[526,324],[527,332],[532,349],
      [506,341],[492,347],[492,332],[480,315],[476,321],[473,305],[466,282],[450,275],
      [452,269],[444,266],[440,259],[449,260],[451,263],[442,250],[440,243],[443,237]],
  ] },
  card_starChase: { exclude: [rect(655, 280, 750, 372), [[700, 360], [722, 382], [692, 432], [620, 462], [562, 467], [557, 428], [620, 413], [680, 383]]] },
  card_haloCounter: { exclude: [rect(700, 60, 1130, 600), rect(745, 565, 840, 670)] },
  card_oathCrown: { exclude: [circ(990, 420, 182), circ(340, 660, 128), rect(335, 765, 405, 845)] },
  card_shieldBash: { exclude: [rect(630, 315, 770, 405), rect(585, 410, 625, 465), strokePoly([[630, 220], [680, 320], [730, 470], [810, 620]], 30)] },   // 盾面金星 + 金盾沿 + 肩甲小星
  card_swordMomentum: { exclude: [rect(590, 400, 690, 515), rect(625, 640, 665, 690)] },   // 胸前竖剑的剑格 + 剑首（⑤e 并进来过）
  card_starRing: { exclude: [strokePoly([[706, 60], [796, 56]], 9)] },   // 剑首 + 握柄金箍（贴着头发，被⑤e 并进来）
  card_chainGuard: { force: [ell(925, 462, 165, 205, -8), [[1095, 260], [1160, 240], [1200, 520], [1110, 560]]], seeds: [[950, 330], [1000, 380], [1150, 350], [1210, 450], [1250, 520], [1100, 250], [880, 300], [1180, 600]], exclude: [rect(290, 385, 445, 465), rect(295, 275, 335, 315), circ(950, 490, 75), strokePoly(ell(925, 462, 182, 222, -8), 22), strokePoly(ell(925, 462, 150, 185, -8), 14), strokePoly(ell(925, 462, 115, 142, -8), 14), strokePoly(ell(925, 462, 80, 100, -8), 14), strokePoly([[1090, 380], [1180, 260], [1100, 230], [1030, 240]], 16), strokePoly([[830, 590], [760, 690], [650, 760]], 16)] },   // 剑格 + 剑首 + 金色星链结界（同心环 + 中心星 + 链条）
  face_worried: { exclude: [rect(410, 1040, 600, 1245)] },   // 左肩甲（金）
  face_resolute: { exclude: [[[690, 1090], [800, 1090], [800, 1190], [690, 1190]]] },   // 胸口金星
};
// 第四轮（2026-11-22，制作人反馈星落斩剑柄旁一撮黄毛）：逐张跑 work/hair_silver/r4/cands.mjs 找"没被收的可通行块"、人工判是不是头发后补的种子，
// 以及逐张看躯干放大图查出来的金饰误染。和 HINTS 同名字段是**追加**（不覆盖上面的手标）。漏染多数是两类：
//   ① 被排除框 / 手臂 / 剑切开、离主发远的整片发束（星落斩剑柄左上那一大片、极光穿刺抬臂下那一片、回响头侧被手挡住的一片）；
//   ② 透过半透明披纱看到的头发（色度被纱压低、又被纱的描线切碎，桥接 / 发束规则都不收）——几乎每张卡腋下都有一块。
const HINTS_R4 = {
  card_fallingStar: { seeds: [[312, 246], [513, 193], [1118, 586], [858, 665], [268, 433], [350, 403], [750, 548]] },   // 剑柄左上飘起的大片发丝 + 一缕 / 右侧发梢 / 剑首下方卷起的一缕 / 臂后纱下 / 腋下垂下的一缕
  card_fullMoon: { seeds: [[692, 740], [648, 654], [735, 739], [929, 751]] },        // 腋下纱后发 + 右侧发缕
  card_starMark: { seeds: [[613, 829], [615, 202], [898, 602], [83, 483], [751, 661], [765, 594]] },   // 头顶（剑身横穿切开）+ 纱后 + 卷发梢
  card_breakStar: { seeds: [[464, 921], [602, 777]] },
  card_morningOath: { seeds: [[1059, 569], [1066, 470], [607, 646], [875, 650], [928, 370]] },   // 右侧垂发两束 + 纱后
  card_auroraPierce: { seeds: [[815, 602], [430, 708], [443, 625], [665, 551], [377, 660]], exclude: [rect(925, 380, 1296, 800)], glow: [strokePoly([[740, 790], [800, 745], [870, 694], [935, 647]], 20)] },   // 抬臂下整片垂发（和右边的星光拖尾连成一块：拖尾排除 + 交界处 glow 带）
  card_starDance: { seeds: [[635, 595], [613, 184]] },
  card_echoCall: { seeds: [[816, 238], [322, 423]] },   // 头侧被手挡住的一整片
  card_swordMomentum: { seeds: [[712, 468], [610, 672], [251, 581], [863, 694], [894, 598]] },
  card_dawnStrike: { seeds: [[1051, 496], [722, 607]] },   // 注意：左上那道白弧是刀光，不是发丝（试过种子 [458,316]，整道弧被染）
  card_watchOath: { seeds: [[608, 610], [325, 662], [214, 597], [153, 559], [591, 227], [543, 514]] },
  card_meteorSlash: { seeds: [[521, 523], [931, 330]] },
  card_starRing: { seeds: [[640, 509], [715, 370], [790, 319], [618, 456], [642, 462]] },
  card_boomerang: { seeds: [[592, 531], [813, 420], [593, 385]], exclude: [rect(630, 368, 672, 400)] },   // + 胸前金星（之前被染成银）
  card_riftPierce: { seeds: [[975, 404], [654, 528], [687, 464]] },   // 脸右侧一整片
  card_stepUp: { seeds: [[1002, 384], [737, 392], [931, 395], [1057, 347], [708, 455], [379, 465]] },   // 星图圆盘后面的头发
  card_haloCounter: { seeds: [[680, 474], [687, 142]] },
  card_shieldBash: { seeds: [[605, 571], [214, 669], [611, 215]] },
  card_inspire: { seeds: [[673, 570], [700, 523], [1199, 588]] },
  card_gatherStar: { seeds: [[266, 434], [560, 516], [318, 357]] },
  card_starChase: { seeds: [[333, 630]] },
  card_dustPoke: { seeds: [[535, 224]] },
  card_purgeSlash: { seeds: [[548, 548], [751, 561], [112, 500], [520, 507], [665, 425]] },
  card_chainGuard: { seeds: [[249, 331], [630, 479], [1137, 549]] },
  card_starGrant: { seeds: [[207, 547], [691, 521], [915, 263]], exclude: [strokePoly([[130, 500], [100, 540], [90, 600], [100, 680], [140, 740], [190, 800], [260, 870], [340, 920], [420, 960]], 18)], glow: [strokePoly([[130, 500], [180, 485], [240, 478], [300, 480]], 14)] },   // 左侧发束和光弧连成一块
  card_dawnCombo: { seeds: [[367, 707], [920, 432], [204, 510], [587, 343], [1000, 560], [1015, 640]], glow: [strokePoly([[150, 370], [250, 417], [380, 460], [500, 500], [585, 527]], 18), strokePoly([[955, 700], [1000, 750], [1040, 800]], 18), strokePoly([[90, 270], [180, 280], [283, 300], [380, 345], [460, 400]], 16)], exclude: [strokePoly([[585, 527], [700, 567], [900, 667], [955, 700]], 14), circ(1083, 850, 55), strokePoly([[1130, 890], [1290, 1005]], 14)] },   // 金色斜劈光带 + 左上弯光：之前整道被染成银（第四轮发现）。压在头发上的段用 glow（带内只留亮光），压在身上的中段、星芒、尾端整块排除；光带把右侧垂发切开了，右侧补种子
  card_oathCrown: { seeds: [[596, 586]] },
  card_heavenFall: { seeds: [[541, 619], [803, 680], [205, 452]] },
  card_starSky: { seeds: [[666, 626], [472, 643], [117, 617], [364, 715], [89, 650], [66, 548]] },
  select_full: { seeds: [[626, 621], [381, 747]] },
  face_happy: { seeds: [[589, 1421]], exclude: [circ(1045, 1308, 46)] },   // 腰前金星（之前被染成银）
  face_calm: { seeds: [[592, 1434], [772, 1066], [1155, 544]], exclude: [[[340, 990], [420, 1075], [470, 1060], [480, 1200], [330, 1195], [290, 1165], [295, 1060]], circ(1048, 1317, 40)] },   // 胸前辫梢 + 右侧发缕；左肩甲、腰前金星（之前被染成银）
  face_worried: { seeds: [[775, 1419], [1159, 454], [1348, 552]] },   // 右侧飘出的发缕
  face_surprised: { seeds: [[977, 1461]], exclude: [rect(700, 1200, 805, 1310), rect(420, 1285, 615, 1515)] },   // 胸口金星、V 形金饰（之前被染成银）
  face_hurt: { seeds: [[495, 1457], [336, 976]], exclude: [rect(770, 995, 870, 1115)], force: [strokePoly([[1262, 730], [1300, 768], [1330, 810], [1350, 860], [1362, 905]], 22)] },   // 吊坠金托（之前被染成银）；右侧飘出的一缕（和旁边的菱形闪光连成一块，用 force 带只染发色）
  face_resolute: { exclude: [rect(590, 905, 735, 1068), strokePoly([[735, 912], [760, 940], [785, 968]], 8)] },   // 吊坠金框 + 右侧金链（之前被染成银）
};
// 作废的自动星框（框中心点；work/hair_silver/r4/stars.mjs 逐框看过：框里没有星形发饰、产物里留了一块金 / 奶黄的发顶或纱后头发）
const DROP_STAR_R4 = {
  select_full: [[691, 170]], face_surprised: [[1225, 685]], card_starDance: [[617, 214]], card_dawnStrike: [[631, 276]], card_watchOath: [[591, 229]],
  card_meteorSlash: [[445, 141]], card_starBrand: [[747, 112], [634, 239]], card_boomerang: [[523, 55]], card_riftPierce: [[788, 159]], card_fallingStar: [[819, 319]],
  card_haloCounter: [[643, 245]], card_shieldBash: [[297, 359]], card_inspire: [[721, 205]], card_gatherStar: [[620, 140]], card_starChase: [[317, 211]],
  card_dustPoke: [[522, 382]], card_purgeSlash: [[614, 172]], card_chainGuard: [[738, 79]], card_dawnCombo: [[659, 302]], card_heavenFall: [[481, 245]], card_starSky: [[441, 249]],
};
for (const [k, v] of Object.entries(DROP_STAR_R4)) HINTS_R4[k] = { ...(HINTS_R4[k] || {}), dropStar: v };
export async function targets(ROOT) {
  const T = {};
  T.sd = { group: "trial", src: ARTDIR + "锚点_v1/lutia_sd_01.png", ...SD, label: "Q 版源图" };
  T.actor_hair_back = { group: "actor", src: ACT_GOLD + "hair_back.png", out: "assets/actors/lutia/hair_back.png", whole: true, label: "部件 hair_back（整件）" };
  for (const f of ["head", "head_attack", "head_hurt", "head_blink", "head_blink_half"]) T["actor_" + f] = { ...sdPart(f + ".png"), label: "部件 " + f };
  T.select_full = { group: "select", src: ARTDIR + "锚点_v1/anchor_lutia_01_alpha.png", eye: [701, 313], chin: 387, label: "立绘（选角卡）" };
  const faces = { happy: [[800, 468], 705], resolute: [[693, 518], 721], surprised: [[777, 560], 836], hurt: [[814, 553], 793], calm: [[757, 498], 725], worried: [[727, 510], 726] };
  for (const [k, [eye, chin]] of Object.entries(faces)) T["face_" + k] = { group: "story", src: ARTDIR + `角色_v1/lutia/lutia_face_${k}.png`, eye, chin, label: "表情 " + k };
  T.ub = { group: "ub", src: ARTDIR + "角色_v1/lutia/lutia_ub_01.png", eye: [800, 472], chin: 630, label: "大招图" };
  const { FIGURES } = await import(pathToFileURL(path.join(ROOT, "src/battle/cards/art/figures.js")).href);
  for (const [id, f] of Object.entries(FIGURES)) if (/lutia/.test(f.file)) T["card_" + id] = { group: "card", src: ARTDIR + "卡图_v1/" + f.file, eye: f.eye, chin: f.chin, label: "卡图 " + id, card: true };
  for (const [k, hnt] of Object.entries(HINTS)) if (T[k]) Object.assign(T[k], hnt);
  for (const [k, hnt] of Object.entries(HINTS_R4)) if (T[k]) for (const [f, v] of Object.entries(hnt)) T[k][f] = [...(T[k][f] || []), ...v];
  for (const t of Object.values(T)) if (!t.out && t.group !== "trial") t.out = t.src.replace(/\.png$/i, "_silver.png");
  return T;
}

// ———————————————————————— 命令行 ————————————————————————
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const { readPng, writePng, resize } = await import("./png.mjs");
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const R = (p) => path.resolve(ROOT, p);
  const [cmd = "apply", ...rest] = process.argv.slice(2);
  const DEBUG = rest.includes("--debug"), sel = rest.filter((a) => !a.startsWith("--"));
  const WORK = R("work/hair_silver"), DBG = path.join(WORK, "dbg");
  fs.mkdirSync(DBG, { recursive: true });
  const T = await targets(ROOT);
  const pick = (all) => Object.entries(T).filter(([k, t]) => (all || t.group !== "trial") && (!sel.length || sel.includes(k) || sel.includes(t.group)));
  const vizMask = (img, mask) => {
    const v = { w: img.w, h: img.h, data: new Uint8Array(img.data) };
    for (let i = 0; i < img.w * img.h; i++) {
      const g = ((img.data[i * 4] + img.data[i * 4 + 1] + img.data[i * 4 + 2]) / 3) * 0.75, mk = mask[i];
      v.data[i * 4] = g * (1 - mk) + 255 * mk; v.data[i * 4 + 1] = g * (1 - mk) + 40 * mk; v.data[i * 4 + 2] = g * (1 - mk) + 220 * mk;
    }
    return v;
  };
  const thumb = (im, H = 900) => (im.h > H ? resize(im, Math.round((im.w * H) / im.h), H) : im);
  const { vivid } = await import("./cards_tone.mjs");
  if (cmd === "apply" || cmd === "check" || cmd === "trial") {
    const repF = path.join(WORK, "report.json"), report = fs.existsSync(repF) ? JSON.parse(fs.readFileSync(repF, "utf8")) : {};
    for (const [k, t] of pick(cmd === "trial")) {
      const t0 = Date.now(), img = readPng(R(t.src)), mask = hairMask(img, t);
      if (cmd === "trial") {
        for (const s of Object.keys(SCHEMES)) { const d = path.join(WORK, "full_" + s); fs.mkdirSync(d, { recursive: true }); writePng(path.join(d, path.basename(t.src)), recolorHair(img, mask, s)); }
        writePng(path.join(DBG, k + ".png"), thumb(vizMask(img, mask))); console.log(k, "trial ok"); continue;
      }
      let out;
      if (cmd === "apply") { out = recolorHair(img, mask, t.card ? SCHEME_CARD : "B"); writePng(R(t.out), out); }
      else { if (!fs.existsSync(R(t.out))) { console.log(k, "没有产物"); continue; } out = readPng(R(t.out)); }
      const c = checkRecolor(img, out, mask, t.eye ? t.chin - t.eye[1] : t.xform ? Q_F * t.xform.s : 0);
      if (t.card) { const vv = { w: out.w, h: out.h, data: new Uint8Array(out.data) }; vivid(vv.data, vv.w, vv.h); const cv = checkRecolor(img, vv, mask, t.chin - t.eye[1]); c.afterVivid = { hairC: cv.hairC, hairMeanC: cv.hairMeanC, hairH: cv.hairH, hairL: cv.hairL }; }
      const pb = passBand(t.card ? { ...c, ...c.afterVivid } : c);
      let alphaSame = true; for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== out.data[i]) { alphaSame = false; break; }
      report[k] = { ...c, alphaSame, pass: pb.ok && alphaSame && out.w === img.w && out.h === img.h, out: t.out };
      writePng(path.join(DBG, k + ".png"), DEBUG ? vizMask(img, mask) : thumb(vizMask(img, mask), 600));
      const v = t.card ? c.afterVivid : c;
      console.log(`${report[k].pass ? "PASS" : "FAIL"} ${k.padEnd(24)} 头发 L ${v.hairL} C ${v.hairC} 均值色相 ${v.hairH}°${t.card ? "（过 vivid 后）" : ""} | 皮肤被染 ${c.skin.dyed}%（${c.skin.dyedF2}%F²）ΔE ${c.skin.dE} | 金饰被染 ${c.metal.dyed}%（${c.metal.dyedF2}%F²）ΔE ${c.metal.dE} | α 一致 ${alphaSame} | ${Date.now() - t0}ms`);
    }
    fs.writeFileSync(repF, JSON.stringify(report, null, 1));
  } else if (cmd === "page") {
    console.log(buildPage(R("../doc/twin-spire/art/染色试验_v1"), T, { readPng, writePng, resize, R, vizMask, thumb }));
  }
}

// ———————————————————————— 对比页 ————————————————————————
// 每类挑 2–3 张：原图 | 遮罩 | 银白 B（落地版），另附头部 1:1 放大；游戏内实拍放 img/battle_*.png 等（work/shots/hair_silver_*.png 拷来）。
export function pagePick() { return [
  ["星落斩（游戏内名「坠星重斩」）· 剑柄旁的发束", ["card_fallingStar"]],
  ["其他卡图", Object.keys(HINTS_R4).filter(k => k.startsWith("card_") && k !== "card_fallingStar")],
  ["Q 版（战场骨骼小人）", ["sd", "actor_head", "actor_hair_back"]],
  ["立绘（选角卡）", ["select_full"]],
  ["表情图（剧情 / 胸像）", ["face_happy", "face_hurt", "face_worried", "face_resolute", "face_surprised", "face_calm"]],
  ["大招与切入共用立绘", ["ub"]],
]; }
function buildPage(dir, T, U) {
  const IMG = path.join(dir, "img"); fs.mkdirSync(IMG, { recursive: true });
  const countsFile = U.R("work/hair_silver/r4/edge_counts.json");
  const counts = fs.existsSync(countsFile) ? JSON.parse(fs.readFileSync(countsFile, "utf8")) : {};
  let rows = "";
  for (const [title, keys] of pagePick()) {
    rows += `<section class="row"><h2>${title}</h2>`;
    for (const k of keys) {
      const t = T[k]; if (!t) continue;
      const img = U.readPng(U.R(t.src)), mask = hairMask(img, t);
      const out = t.out && fs.existsSync(U.R(t.out)) ? U.readPng(U.R(t.out)) : recolorHair(img, mask, "B");
      const sv = (n, im) => (U.writePng(path.join(IMG, `${k}_${n}.png`), im), `img/${k}_${n}.png`);
      const pc = (im) => (t.whole || img.w < 400 ? (img.w < 400 ? U.resize(im, im.w * 2, im.h * 2) : im) : U.thumb(im, 760));
      const cell = (src, cap) => `<figure><a href="${src}" target="_blank"><img src="${src}" loading="lazy"></a><figcaption>${cap}</figcaption></figure>`;
      const review = HINTS_R4[k], prevFile = U.R(`work/hair_silver/r4/before/${k}.png`);
      const before = review && fs.existsSync(prevFile) ? U.readPng(prevFile) : null;
      const previous = (tag, render) => {
        if (before) return sv(tag, render(before));
        if (review && fs.existsSync(path.join(IMG, k + "_" + tag + ".png"))) return `img/${k}_${tag}.png`;
        return null;
      };
      const prev = previous("before", pc), count = counts[k];
      const points = review ? [...(review.seeds || []), ...(review.dropStar || [])] : [];
      const locations = points.map(p => "(" + p.join(", ") + ")").join("、");
      rows += `<h3>${t.label}　<small>${path.basename(t.src)}</small></h3>`;
      if (k === "card_fallingStar" && fs.existsSync(path.join(IMG, "fallingStar_game_before.webp"))) {
        fs.copyFileSync(U.R("assets/cards/fallingStar.webp"), path.join(IMG, "fallingStar_game_after.webp"));
        rows += `<div class="grid two game">${cell("img/fallingStar_game_before.webp", "游戏卡图局部 · 旧包")}${cell("img/fallingStar_game_after.webp", "游戏卡图局部 · 本轮")}</div>`;
      }
      if (count) rows += `<p>旧发区边缘的浅金候选像素　${count.before} → ${count.after}</p>`;
      if (k === "face_resolute") rows += "<p>本张修正胸前吊坠金框和右侧金链的保护范围。</p>";
      if (locations) rows += `<details><summary>复核位置（原图左上为原点）</summary><p>${locations}</p></details>`;
      rows += `<div class="grid">${cell(prev || sv("orig", pc(img)), prev ? "修前 · 上一版暖银白" : "原始金发")}${cell(sv("B", pc(out)), "本轮暖银白")}${cell(sv("mask", pc(U.vizMask(img, mask))), "品红为染色范围")}</div>`;
      if (k === "card_fallingStar" || (!t.card && t.eye && !t.whole)) {
        const F = t.chin - t.eye[1], focus = k === "card_fallingStar";
        const zx = focus ? 200 : Math.max(0, Math.round(t.eye[0] - 1.9 * F)), zy = focus ? 85 : Math.max(0, Math.round(t.eye[1] - 1.6 * F)), zw = focus ? 690 : Math.min(img.w - zx, Math.round(3.8 * F)), zh = focus ? 435 : Math.min(img.h - zy, Math.round(3.4 * F));
        const crop = (im) => { const c = { w: zw, h: zh, data: new Uint8Array(zw * zh * 4) }; for (let y = 0; y < zh; y++) c.data.set(im.data.subarray(((zy + y) * im.w + zx) * 4, ((zy + y) * im.w + zx + zw) * 4), y * zw * 4); return zw > 520 ? U.resize(c, 520, Math.round((zh * 520) / zw)) : c; };
        const zprev = previous("zoom_before", crop);
        rows += `<div class="grid zoom">${cell(zprev || sv("zo", crop(img)), zprev ? "局部 · 修前" : "局部 · 原图")}${cell(sv("zb", crop(out)), "同一位置 · 本轮")}${cell(sv("zm", crop(U.vizMask(img, mask))), "局部遮罩")}</div>`;
      }
    }
    rows += `</section>`;
  }
  const shots = fs.readdirSync(IMG).filter((f) => /^shot_/.test(f)).sort();
  const shotRow = shots.length ? `<section class="row"><h2>上一轮游戏内实拍（11 月 21 日）</h2><div class="grid two">${shots.map((f) => `<figure><a href="img/${f}" target="_blank"><img src="img/${f}" loading="lazy"></a><figcaption>${f.replace(/^shot_|\.png$/g, "")}</figcaption></figure>`).join("")}</div></section>` : "";
  const rep = (() => { try { return JSON.parse(fs.readFileSync(U.R("work/hair_silver/report.json"), "utf8")); } catch { return {}; } })();
  const nP = Object.values(rep).filter((r) => r.pass).length, nA = Object.keys(rep).length;
  const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>露缇亚 · 银白发（B 暖银白）落地对比</title><style>
html,body{margin:0;background:#1d2230;color:#e6e8ef;font:14px/1.6 "Microsoft YaHei",system-ui,sans-serif}
header{padding:16px 24px;border-bottom:1px solid #fff2}header h1{margin:0 0 4px;font-size:20px}
.bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}button{background:#33405a;color:#fff;border:0;border-radius:6px;padding:4px 12px;cursor:pointer}
.row{padding:12px 24px 20px;border-bottom:1px solid #fff1}.row h2{font-size:17px;margin:6px 0}.row h3{font-size:14px;margin:14px 0 6px;font-weight:600}h3 small{opacity:.6;font-weight:400}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-width:1500px}.grid.two{grid-template-columns:repeat(2,1fr)}.grid.zoom{margin-top:8px;max-width:1100px}
figure{margin:0;background:repeating-conic-gradient(#2a3040 0 25%,#323a4d 0 50%) 0 0/20px 20px;border-radius:6px;overflow:hidden}
body.light figure{background:repeating-conic-gradient(#fff 0 25%,#e4e6ec 0 50%) 0 0/20px 20px}body.navy figure{background:#0e1830}
figure img{display:block;width:100%;height:auto}figcaption{font-size:12px;padding:3px 8px;background:#0006;color:#fff}
.sum{padding:10px 24px;max-width:1200px;opacity:.9}
.game{max-width:1050px}.game a{display:block;aspect-ratio:306/185;overflow:hidden}.game a img{width:192.157%;max-width:none;transform:translate(-14.626%,-7.273%)}
</style></head><body><header><h1>露缇亚 · 暖银白发第四轮复核</h1><p>2026-11-22 第四轮（制作人反馈星落斩 = 坠星重斩 fallingStar 剑柄旁一撮黄毛）：Claude 逐张查 37 张卡图 / 表情 / 立绘并补遮罩，GPT 在 503 中断期间接手过一段（星落斩剑格轮廓），Claude 复核合并后重烘。每组左「修前 · 上一版」、中「本轮」。除漏染发丝外，本轮还把之前被误染成银的金饰改回金色：惊讶的胸口金星和 V 形金饰、平静的左肩甲和腰前金星、开心的腰前金星、吃痛和坚定的吊坠金托、回旋星刃（boomerang）的胸前金星、破晓连锋（dawnCombo）的金色斜劈光带。点击图片可查看大图。</p><div class="bar"><span>底色</span><button onclick="document.body.className=''">深灰格</button><button onclick="document.body.className='light'">浅色格</button><button onclick="document.body.className='navy'">深夜蓝</button><span>自动检查 ${nP} / ${nA}。选角立绘的发梢暗线和 Q 版受击头像的脸缘触发颜色阈值。</span></div></header>
<p class="sum">计数固定在上一版遮罩外、距主发半个眼到下巴距离以内，扣除皮肤及手标金饰与刀光区域。浅金候选包含部分环境反光，位置需对照原画判读。选角立绘同时用于星录，开心表情同时用于小头像。</p>
<div class="sum">工具：twin-spire/tools/hair_recolor.mjs（遮罩 = 颜色隶属度 + 连通块自动种子 + 跨描线桥接 + 补洞 + 脸区 + 排除框；染色 = 保留 L* 的渐变映射）。源图不动，产物另存 *_silver.png；骨骼部件原版备份在 art/锚点_v1/lutia_actor_gold/。</div>
${rows}${shotRow}</body></html>`;
  fs.writeFileSync(path.join(dir, "index.html"), html);
  return path.join(dir, "index.html");
}
