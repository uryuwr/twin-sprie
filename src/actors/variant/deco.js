/* 敌人变体 · 程序装饰（技术美术 · 敌人变体 v1，2026-11-21）。
 * 装饰 = 演员身上多出来的几个部件：每个装饰一张 Canvas 2D 现画的小纹理（加载时画一次），按挂点（specs.js 的 sock，纹理 UV）摆在身体上；
 * 部件网格用自动权重（和身体同一套线段权重），所以跟着身体一起变形、一起被统一渲染描边 / 打轮廓光 / 环境染色（"吃统一光照"）。
 * 画法统一：左上光、暗部不压黑（原色降亮度并偏冷，≥ 原色约 60%）、一圈深一档的细描边；没有人脸、不画星形（星形留给星痕）。
 * 颜色全部来自色板引用（compile.resolveColor），这里只做明暗变化。
 * 装饰种类：crystal 晶簇 / boneSpike 骨刺 / moss 苔藓草叶 / plate 甲片 / runeRing 发光符文环 / frost 霜壳 / lantern 灯笼 / bell 铃铛 / icicle 冰锥 / flame 小火苗。
 */
import { mulberry32 } from './pattern.js';
import { hashSeed } from './compile.js';

const TAU = Math.PI * 2;
/** 每种装饰的宽高比（宽 / 高）与缺省大小（部件高的比例）。 */
export const DECO_KINDS = Object.freeze({
  crystal:   { name: '晶簇', aspect: 1.0, s: 0.24 },
  boneSpike: { name: '骨刺', aspect: 1.6, s: 0.2 },
  moss:      { name: '苔藓 / 草叶', aspect: 1.7, s: 0.24 },
  plate:     { name: '甲片', aspect: 1.9, s: 0.2 },
  runeRing:  { name: '发光符文环', aspect: 1.7, s: 0.3 },
  frost:     { name: '霜壳', aspect: 1.8, s: 0.22 },
  lantern:   { name: '灯笼', aspect: 0.6, s: 0.22 },
  bell:      { name: '铃铛', aspect: 0.9, s: 0.22 },
  icicle:    { name: '冰锥', aspect: 1.6, s: 0.2 },
  flame:     { name: '小火苗', aspect: 0.7, s: 0.22 },
  halo:      { name: '星蚀环（强化亚种）', aspect: 1.9, s: 0.22 },
});

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = (c, a = 1) => `rgba(${Math.round(clamp01(c[0]) * 255)},${Math.round(clamp01(c[1]) * 255)},${Math.round(clamp01(c[2]) * 255)},${a})`;
const COOL = [0.22, 0.25, 0.42];                 // 暗部偏向的冷色（深空靛一类；只做明暗，不是主色）
const WHITE = [1, 1, 1];
const lite = (c, k = 0.45) => mix(c, WHITE, k);
const dark = (c, k = 0.38) => mix(c, COOL, k);   // 降亮度 + 偏冷，不压黑
const line = (c) => mix(c, COOL, 0.7);
/** 离灰度拉开 k 倍（色板颜色多是低饱和的环境色，装饰要读成"东西"时提一档；同 vfx.js deepen 的思路）。 */
const vivid = (c, k) => { const l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; return [clamp01(l + (c[0] - l) * k), clamp01(l + (c[1] - l) * k), clamp01(l + (c[2] - l) * k)]; };

/** 一个装饰在部件里的矩形（ref 像素）：中心 = 挂点 + (du, dv)，高 = s × 部件高，宽 = 高 × 宽高比。 */
export function decoRect(d, part, sock, jitK = 1) {
  const kd = DECO_KINDS[d.kind] || DECO_KINDS.crystal;
  const at = (sock && sock[d.at]) || [0.5, 0.5];
  const cx = part.x + (at[0] + (d.du || 0)) * part.w, cy = part.y + (at[1] + (d.dv || 0)) * part.h;
  const h = (d.s || kd.s) * part.h * jitK, w = h * (d.aspect || kd.aspect);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/* ---------------- 画笔 ---------------- */
function poly(ctx, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }

/** 晶簇：n 根六棱柱从底部中心扇形长出，左面亮、右面暗，尖端一笔高光。 */
function crystal(ctx, W, H, o, rng) {
  const n = o.n || 3, c = vivid(o.c, 1.3);
  const lw = Math.max(1, W * 0.018);
  const shards = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5;
    shards.push({ a: t * 1.1 + (rng() - 0.5) * 0.2, len: (0.62 + rng() * 0.32) * (1 - Math.abs(t) * 0.35), w: 0.13 + rng() * 0.06, x: 0.5 + t * 0.34 });
  }
  shards.sort((p, q) => q.len - p.len);   // 长的在后
  for (const s of shards) {
    const bx = s.x * W, by = H * 0.97, L = s.len * H, hw = s.w * W;
    const dx = Math.sin(s.a), dy = -Math.cos(s.a), px = -dy, py = dx;
    const tip = [bx + dx * L, by + dy * L], sh = L * 0.78;
    const l0 = [bx - px * hw, by - py * hw], r0 = [bx + px * hw, by + py * hw];
    const l1 = [l0[0] + dx * sh, l0[1] + dy * sh], r1 = [r0[0] + dx * sh, r0[1] + dy * sh];
    const m0 = [bx, by], m1 = [bx + dx * sh * 1.02, by + dy * sh * 1.02];
    poly(ctx, [l0, m0, m1, tip, l1]); ctx.fillStyle = css(lite(c, 0.42), 0.96); ctx.fill();
    poly(ctx, [m0, r0, r1, tip, m1]); ctx.fillStyle = css(dark(c, 0.22), 0.96); ctx.fill();
    poly(ctx, [l0, r0, r1, tip, l1]); ctx.strokeStyle = css(line(c), 0.85); ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(l1[0] + (m1[0] - l1[0]) * 0.3, l1[1] + (m1[1] - l1[1]) * 0.3); ctx.lineTo(tip[0], tip[1]); ctx.strokeStyle = css(WHITE, 0.7); ctx.lineWidth = lw * 0.9; ctx.stroke();
  }
}
/** 骨刺：n 根向后上弯的锥刺（象牙色），根部压暗。 */
function boneSpike(ctx, W, H, o, rng) {
  const n = o.n || 4, c = o.c, lw = Math.max(1, W * 0.012);
  for (let i = 0; i < n; i++) {
    const x = (0.15 + (0.7 * i) / Math.max(1, n - 1)) * W, len = (0.55 + rng() * 0.4) * H, bw = (0.06 + rng() * 0.03) * W, lean = 0.25 + rng() * 0.2;
    const base = H * 0.98, tipX = x + lean * len, tipY = base - len;
    ctx.beginPath(); ctx.moveTo(x - bw, base); ctx.quadraticCurveTo(x - bw * 0.2, base - len * 0.55, tipX, tipY); ctx.quadraticCurveTo(x + bw * 0.6, base - len * 0.45, x + bw, base); ctx.closePath();
    const g = ctx.createLinearGradient(x, base, tipX, tipY); g.addColorStop(0, css(dark(c, 0.3))); g.addColorStop(0.5, css(c)); g.addColorStop(1, css(lite(c, 0.4)));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c), 0.8); ctx.lineWidth = lw; ctx.stroke();
  }
}
/** 苔藓 + 草叶：一团起伏的苔垫（上沿凹凸、下沿贴身），顶上冒出 n 片弯草叶和几片小圆叶；颜色比色板更鲜一档（苔藓要读成"活的"）。 */
function moss(ctx, W, H, o, rng) {
  const c = vivid(o.c, 1.7), c2 = vivid(o.c2 || o.c, 1.9), n = o.n || 4, lw = Math.max(1, Math.min(W, H) * 0.025);
  const m = 14, top = [];
  for (let i = 0; i <= m; i++) { const t = i / m; top.push([W * (0.05 + 0.9 * t), H * (0.62 - 0.22 * Math.sin(Math.PI * t) + (rng() - 0.5) * 0.1)]); }
  // 草叶（先画，压在苔垫后面）：从上沿长出，渐细、弯向两侧
  for (let i = 0; i < n; i++) {
    const t = 0.15 + 0.7 * (n === 1 ? 0.5 : i / (n - 1)) + (rng() - 0.5) * 0.08, k = Math.round(t * m), [x, y] = top[k];
    const len = H * (0.35 + 0.35 * rng()), bend = (t - 0.5) * W * 0.5 + (rng() - 0.5) * W * 0.1, bw = Math.max(1.5, W * (0.03 + 0.015 * rng()));
    ctx.beginPath(); ctx.moveTo(x - bw, y + H * 0.04); ctx.quadraticCurveTo(x - bw * 0.3 + bend * 0.3, y - len * 0.6, x + bend, y - len); ctx.quadraticCurveTo(x + bw * 0.5 + bend * 0.25, y - len * 0.5, x + bw, y + H * 0.04); ctx.closePath();
    const g = ctx.createLinearGradient(x, y, x + bend, y - len); g.addColorStop(0, css(dark(c2, 0.25))); g.addColorStop(1, css(lite(c2, 0.3)));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c2), 0.75); ctx.lineWidth = lw * 0.6; ctx.stroke();
  }
  // 苔垫
  ctx.beginPath(); ctx.moveTo(W * 0.03, H * 0.97);
  for (const [x, y] of top) ctx.lineTo(x, y);
  ctx.lineTo(W * 0.97, H * 0.97); ctx.quadraticCurveTo(W * 0.5, H * 1.02, W * 0.03, H * 0.97); ctx.closePath();
  const g = ctx.createLinearGradient(0, H * 0.4, 0, H); g.addColorStop(0, css(lite(c, 0.28))); g.addColorStop(0.45, css(c)); g.addColorStop(1, css(dark(c, 0.4)));
  ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c), 0.9); ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
  // 苔面的小团（上沿一排深一点的小弧，读成"一簇簇"）
  for (let i = 1; i < m; i += 2) { const [x, y] = top[i]; ctx.beginPath(); ctx.arc(x, y + H * 0.1, W * 0.045, Math.PI * 1.1, Math.PI * 1.9); ctx.strokeStyle = css(dark(c, 0.3), 0.7); ctx.lineWidth = lw * 0.7; ctx.stroke(); }
  // 小圆叶 + 亮点
  for (let i = 0; i < 3; i++) { const [x, y] = top[2 + Math.floor(rng() * (m - 4))]; ctx.beginPath(); ctx.ellipse(x, y - H * 0.04, W * 0.035, H * 0.06, (rng() - 0.5) * 1.2, 0, TAU); ctx.fillStyle = css(lite(c2, 0.2)); ctx.fill(); ctx.strokeStyle = css(line(c2), 0.6); ctx.lineWidth = lw * 0.5; ctx.stroke(); }
  for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.arc(W * (0.12 + 0.76 * rng()), H * (0.6 + 0.25 * rng()), Math.max(0.7, W * 0.008), 0, TAU); ctx.fillStyle = css(lite(c, 0.6), 0.75); ctx.fill(); }
}
/** 甲片：n 片瓦状背甲沿一道缓拱排开、彼此压一半（后面的先画）：每片宽大于高，上沿是一道外凸的弧、两侧略收，
 *  沿拱的切线方向倾斜；上半亮、下半压暗，沿上沿一道亮边、中间一道浅脊。读成"一排甲片"，不读成"一排墓碑"（宽 > 高是关键）。 */
function plate(ctx, W, H, o) {
  const n = o.n || 3, c = vivid(o.c, 1.35), lw = Math.max(1, Math.min(W, H) * 0.03);
  const pw = (W * 0.92) / (1 + (n - 1) * 0.62), ph = Math.min(H * 0.62, pw * 0.62);
  for (let i = n - 1; i >= 0; i--) {
    const t = n === 1 ? 0.5 : i / (n - 1), cx = W * 0.04 + pw / 2 + i * pw * 0.62, by = H * 0.95 - Math.sin(Math.PI * t) * H * 0.22;
    const ang = (t - 0.5) * 0.55;
    ctx.save(); ctx.translate(cx, by); ctx.rotate(ang);
    const hw = pw / 2, top = -ph;
    ctx.beginPath();
    ctx.moveTo(-hw * 0.92, 0);
    ctx.quadraticCurveTo(-hw * 1.02, top * 0.55, -hw * 0.62, top * 0.92);
    ctx.quadraticCurveTo(0, top * 1.18, hw * 0.62, top * 0.92);
    ctx.quadraticCurveTo(hw * 1.02, top * 0.55, hw * 0.92, 0);
    ctx.quadraticCurveTo(0, -ph * 0.12, -hw * 0.92, 0);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, top, 0, 0); g.addColorStop(0, css(lite(c, 0.42))); g.addColorStop(0.45, css(c)); g.addColorStop(1, css(dark(c, 0.45)));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c), 0.95); ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-hw * 0.55, top * 0.86); ctx.quadraticCurveTo(0, top * 1.06, hw * 0.55, top * 0.86);
    ctx.strokeStyle = css(lite(c, 0.7), 0.9); ctx.lineWidth = lw * 0.9; ctx.stroke();   // 上沿亮边
    ctx.beginPath(); ctx.moveTo(-hw * 0.5, top * 0.45); ctx.quadraticCurveTo(0, top * 0.58, hw * 0.5, top * 0.45);
    ctx.strokeStyle = css(dark(c, 0.3), 0.6); ctx.lineWidth = lw * 0.6; ctx.stroke();   // 一道浅脊
    ctx.restore();
  }
}
/** 发光符文环：一圈压扁的椭圆环——外圈一道深色托底（浅底上也读得出，坑_特效 VX1）、中间本色、里圈亮芯；环上刻度 + 四枚符文点。中间全透明。 */
function runeRing(ctx, W, H, o, rng) {
  const c = vivid(o.c, 1.5), cx = W / 2, cy = H / 2, rx = W * 0.42, ry = H * 0.34, lw = Math.max(1.5, H * 0.075);
  const ring = (w, col) => { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); };
  ring(lw * 1.9, css(dark(c, 0.6), 0.55));
  ring(lw * 1.2, css(c, 0.95));
  ring(lw * 0.45, css(lite(c, 0.7), 1));
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry, k = i % 4 === 0 ? 1.6 : 0.9;
    const nx = Math.cos(a) / rx, ny = Math.sin(a) / ry, nl = Math.hypot(nx, ny), ux = nx / nl, uy = ny / nl;
    ctx.beginPath(); ctx.moveTo(x - ux * lw * k, y - uy * lw * k); ctx.lineTo(x + ux * lw * k, y + uy * lw * k);
    ctx.strokeStyle = css(dark(c, 0.55), 0.9); ctx.lineWidth = Math.max(1, lw * 0.32); ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4 + rng() * 0.3, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
    ctx.beginPath(); ctx.arc(x, y, lw * 1.05, 0, TAU); ctx.fillStyle = css(dark(c, 0.55), 0.9); ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, lw * 0.6, 0, TAU); ctx.fillStyle = css(lite(c, 0.85), 1); ctx.fill();
  }
}
/** 霜壳：贴身的一层圆鼓鼓的冰壳（几个相连的圆包）+ 包上冒出几根小冰晶 + 几粒反光；冷白偏蓝，下沿压暗。 */
function frost(ctx, W, H, o, rng) {
  const c = o.c, lw = Math.max(1, Math.min(W, H) * 0.025);
  const k = 5;
  for (let i = 0; i < 4; i++) {   // 小冰晶（先画，压在壳后面）
    const x = W * (0.2 + 0.6 * rng()), len = H * (0.35 + 0.3 * rng()), hw = W * 0.025, a = (rng() - 0.5) * 0.7, by = H * 0.5;
    const tx = x + Math.sin(a) * len, ty = by - Math.cos(a) * len;
    poly(ctx, [[x - hw, by], [tx, ty], [x + hw, by]]); ctx.fillStyle = css(lite(c, 0.55), 0.95); ctx.fill(); ctx.strokeStyle = css(line(c), 0.55); ctx.lineWidth = lw * 0.6; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(W * 0.02, H * 0.98);
  for (let i = 0; i < k; i++) {
    const x0 = W * (0.02 + (0.96 * i) / k), x1 = W * (0.02 + (0.96 * (i + 1)) / k), top = H * (0.38 + 0.18 * rng());
    ctx.bezierCurveTo(x0, top, x1, top, x1, H * (0.62 + 0.08 * rng()));
  }
  ctx.lineTo(W * 0.98, H * 0.98); ctx.closePath();
  const g = ctx.createLinearGradient(0, H * 0.3, 0, H); g.addColorStop(0, css(lite(c, 0.65), 0.97)); g.addColorStop(0.6, css(lite(c, 0.25), 0.94)); g.addColorStop(1, css(dark(c, 0.25), 0.9));
  ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c), 0.6); ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
  for (let i = 0; i < 7; i++) { const x = W * (0.1 + 0.8 * rng()), y = H * (0.55 + 0.3 * rng()); ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, W * 0.012), 0, TAU); ctx.fillStyle = css(WHITE, 0.9); ctx.fill(); }
}
/** 灯笼：一根细绳从顶部垂下，暖白纸灯（竹骨淡线），底下短穗（第二幕暖白纸灯，不用红橙）。 */
function lantern(ctx, W, H, o) {
  const c = o.c, c2 = o.c2 || dark(c, 0.4), lw = Math.max(1, W * 0.03);
  ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H * 0.2); ctx.strokeStyle = css(line(c2), 0.9); ctx.lineWidth = lw; ctx.stroke();
  ctx.fillStyle = css(c2); ctx.fillRect(W * 0.32, H * 0.18, W * 0.36, H * 0.05);
  const g = ctx.createRadialGradient(W * 0.44, H * 0.48, W * 0.05, W * 0.5, H * 0.52, W * 0.5);
  g.addColorStop(0, css(lite(c, 0.7))); g.addColorStop(0.6, css(c)); g.addColorStop(1, css(dark(c, 0.2)));
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.52, W * 0.42, H * 0.28, 0, 0, TAU); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = css(line(c), 0.7); ctx.lineWidth = lw * 0.8; ctx.stroke();
  for (const k of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.ellipse(W / 2, H * 0.52, Math.abs(k) * W * 0.36 + 0.5, H * 0.28, 0, -Math.PI / 2, Math.PI / 2, k < 0); ctx.strokeStyle = css(dark(c, 0.35), 0.45); ctx.lineWidth = lw * 0.5; ctx.stroke(); }
  ctx.fillStyle = css(c2); ctx.fillRect(W * 0.34, H * 0.79, W * 0.32, H * 0.05);
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(W * (0.42 + i * 0.08), H * 0.84); ctx.lineTo(W * (0.41 + i * 0.09), H * 0.98); ctx.strokeStyle = css(lite(c, 0.3), 0.85); ctx.lineWidth = lw * 0.6; ctx.stroke(); }
}
/** 铃铛：n 只小钟形铃垂在一根横绳上（石白 / 淡金，不用黄铜齿轮）。 */
function bell(ctx, W, H, o) {
  const n = o.n || 1, c = o.c, c2 = o.c2 || c, lw = Math.max(1, W * 0.025);
  ctx.beginPath(); ctx.moveTo(W * 0.1, H * 0.06); ctx.lineTo(W * 0.9, H * 0.06); ctx.strokeStyle = css(line(c2), 0.8); ctx.lineWidth = lw; ctx.stroke();
  for (let i = 0; i < n; i++) {
    const cx = n === 1 ? W / 2 : W * (0.28 + (0.44 * i) / (n - 1)), top = H * (0.18 + 0.1 * (i % 2)), bw = (W / Math.max(1, n)) * 0.36, bh = H * 0.5;
    ctx.beginPath(); ctx.moveTo(cx, H * 0.06); ctx.lineTo(cx, top); ctx.strokeStyle = css(line(c2), 0.8); ctx.lineWidth = lw * 0.7; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - bw * 0.45, top + bh * 0.12); ctx.quadraticCurveTo(cx - bw * 0.55, top + bh * 0.75, cx - bw, top + bh); ctx.lineTo(cx + bw, top + bh); ctx.quadraticCurveTo(cx + bw * 0.55, top + bh * 0.75, cx + bw * 0.45, top + bh * 0.12); ctx.quadraticCurveTo(cx, top - bh * 0.06, cx - bw * 0.45, top + bh * 0.12); ctx.closePath();
    const g = ctx.createLinearGradient(cx - bw, 0, cx + bw, 0); g.addColorStop(0, css(lite(c2, 0.45))); g.addColorStop(0.5, css(c2)); g.addColorStop(1, css(dark(c2, 0.3)));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c2), 0.85); ctx.lineWidth = lw * 0.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, top + bh * 1.05, bw * 0.18, 0, TAU); ctx.fillStyle = css(dark(c2, 0.45)); ctx.fill();
  }
}
/** 冰锥：从顶边垂下的 n 根半透明冰锥（第三幕冷蓝，不用青）。 */
function icicle(ctx, W, H, o, rng) {
  const n = o.n || 5, c = o.c, lw = Math.max(1, W * 0.008);
  ctx.fillStyle = css(lite(c, 0.4), 0.92); ctx.fillRect(0, 0, W, H * 0.12);
  for (let i = 0; i < n; i++) {
    const x = W * (0.08 + (0.84 * i) / Math.max(1, n - 1)) + (rng() - 0.5) * W * 0.04, w = W * (0.05 + rng() * 0.03), len = H * (0.45 + rng() * 0.5);
    poly(ctx, [[x - w, H * 0.08], [x + w, H * 0.08], [x + w * 0.1, len]]);
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, css(lite(c, 0.65), 0.92)); g.addColorStop(1, css(c, 0.8));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = css(line(c), 0.5); ctx.lineWidth = lw; ctx.stroke();
  }
}
/** 小火苗：外焰（c2）+ 内焰（c，偏白）两层水滴形，柔边（第二幕不用红橙：暖白 / 淡金）。 */
function flame(ctx, W, H, o) {
  const c = o.c, c2 = o.c2 || c;
  const drop = (k, col, a) => {
    const cx = W / 2, by = H * 0.95, r = W * 0.36 * k, top = H * (1 - 0.92 * k);
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.bezierCurveTo(cx + r * 0.9, by - (by - top) * 0.5, cx + r * 1.1, by - r * 0.2, cx, by); ctx.bezierCurveTo(cx - r * 1.1, by - r * 0.2, cx - r * 0.9, by - (by - top) * 0.5, cx, top); ctx.closePath();
    const g = ctx.createRadialGradient(cx, by - r * 0.6, r * 0.1, cx, by - r * 0.6, (by - top)); g.addColorStop(0, css(col, a)); g.addColorStop(1, css(col, 0));
    ctx.fillStyle = g; ctx.fill();
  };
  drop(1, c2, 0.85); drop(0.7, mix(c2, c, 0.5), 0.95); drop(0.42, lite(c, 0.5), 1);
}
/** 星蚀环（强化亚种 = 外观强度档 2 的统一识别点，所有档 2 同一个符号）：悬在头顶的一圈"日蚀"——
 *  外圈一层淡日冕晕 + 一圈细日冕丝（长短不一、整圈都有，不是星芒）、中间一道粗的暗色日冕环（深空靛 → 冷紫）、
 *  内侧一道白亮边（日蚀的光边）。中间全透明。颜色：c = 冷紫（环身）、c2 = 深空靛（环暗部），亮边固定偏白。 */
function halo(ctx, W, H, o, rng) {
  const c = vivid(o.c, 1.4), d = o.c2 || dark(c, 0.6), cx = W / 2, cy = H / 2, rx = W * 0.36, ry = H * 0.3, lw = Math.max(2, H * 0.12);
  const g = ctx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.6, cx, cy, Math.max(rx, ry) * 1.35);   // 日冕晕
  g.addColorStop(0, css(lite(c, 0.3), 0)); g.addColorStop(0.45, css(lite(c, 0.35), 0.28)); g.addColorStop(1, css(c, 0));
  ctx.save(); ctx.translate(cx, cy); ctx.scale(1, ry / rx); ctx.beginPath(); ctx.arc(0, 0, rx * 1.35, 0, TAU); ctx.restore();
  ctx.fillStyle = g; ctx.fill();
  const n = 28;
  for (let i = 0; i < n; i++) {   // 日冕丝
    const a = (i / n) * TAU + (rng() - 0.5) * 0.08, len = 0.12 + rng() * 0.2;
    const x0 = cx + Math.cos(a) * rx * 1.08, y0 = cy + Math.sin(a) * ry * 1.08, x1 = cx + Math.cos(a) * rx * (1.08 + len), y1 = cy + Math.sin(a) * ry * (1.08 + len);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.strokeStyle = css(lite(c, 0.55), 0.55); ctx.lineWidth = Math.max(1, lw * 0.18); ctx.lineCap = 'round'; ctx.stroke();
  }
  const ring = (k, w, col) => { ctx.beginPath(); ctx.ellipse(cx, cy, rx * k, ry * k, 0, 0, TAU); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); };
  ring(1, lw * 1.25, css(d, 0.92));                 // 暗色日冕环（深空靛）
  ring(1.02, lw * 0.7, css(dark(c, 0.15), 0.95));    // 冷紫环身
  ring(0.9, lw * 0.32, css(lite(c, 0.85), 1));       // 内侧白亮边（日蚀光边）
}
const PAINT = { crystal, boneSpike, moss, plate, runeRing, frost, lantern, bell, icicle, flame, halo };

/** 在画布上画一个装饰（画布尺寸已设好）。d = LOOKS 的装饰条目，colors = { c, c2 }（[r, g, b] 0..1）。 */
export function paintDeco(canvas, d, colors, seed) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const f = PAINT[d.kind] || crystal;
  const rng = mulberry32(hashSeed('deco', d.kind, d.at, seed >>> 0));
  ctx.save();
  if (d.rot) { ctx.translate(W / 2, H / 2); ctx.rotate((d.rot * Math.PI) / 180); ctx.scale(0.86, 0.86); ctx.translate(-W / 2, -H / 2); }
  f(ctx, W, H, { c: colors.c, c2: colors.c2 || colors.c, n: d.n }, rng);
  ctx.restore();
  return canvas;
}
