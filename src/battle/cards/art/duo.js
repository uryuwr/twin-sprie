/* cards 模块 · 双人卡效果底图（程序生成，卡面不放人物；移植自 doc/twin-spire/ui/双人卡拼接_v1/duo.js 的 BASE / baseHTML / strands，类名改成 ts-card-x*）。
 * 中性部分淡金白；左股 / 右股按"左 = 出牌人、右 = 搭档"的识别色（--cl / --cr，卡根元素的 data-l 决定）。底图分中性 / 左股 / 右股三层，悬停时两股往中线收紧一次（cards.css）。
 * 卡表没有 duoArt 字段时按类型选：攻击 / 能力 = 星丝绞缠，技能 = 两光相撞，伏星 = 伏星阵叠刻印。 */
const f1 = (v) => Math.round(v * 10) / 10;
export const DUO_ART_BY_TYPE = Object.freeze({ attack: 'braid', power: 'braid', skill: 'clash', trap: 'array' });
const P = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + f1(p[0]) + ',' + f1(p[1])).join('');
const S4 = (cx, cy, s) => { const k = s * 0.26; return `M${f1(cx)},${f1(cy - s)}L${f1(cx + k)},${f1(cy - k)}L${f1(cx + s)},${f1(cy)}L${f1(cx + k)},${f1(cy + k)}L${f1(cx)},${f1(cy + s)}L${f1(cx - k)},${f1(cy + k)}L${f1(cx - s)},${f1(cy)}L${f1(cx - k)},${f1(cy - k)}Z`; };
const mx = (pts) => pts.map((p) => [144 - p[0], p[1]]);
function dialTicks(cx, cy, r, n, cls) {
  let d = '';
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, L = i % 4 === 0 ? 3.4 : 1.8; d += `M${f1(cx + (r - L) * Math.cos(a))},${f1(cy + (r - L) * Math.sin(a))}L${f1(cx + r * Math.cos(a))},${f1(cy + r * Math.sin(a))}`; }
  return `<path class="${cls}" d="${d}"/>`;
}
const arc = (cx, cy, r, a0, a1) => { const p = (a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)]; const s = p(a0), e = p(a1); return `M${f1(s[0])},${f1(s[1])}A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f1(e[0])},${f1(e[1])}`; };
const bgCommon = () => `<circle class="ts-card-xring" cx="72" cy="52" r="24"/><circle class="ts-card-xring" cx="72" cy="52" r="44"/>${dialTicks(72, 52, 44, 48, 'ts-card-xtick')}` +
  '<circle class="ts-card-xdot" cx="14" cy="16" r=".9"/><circle class="ts-card-xdot" cx="130" cy="22" r="1.1"/><circle class="ts-card-xdot" cx="118" cy="90" r=".8"/><circle class="ts-card-xdot" cx="24" cy="86" r="1"/><circle class="ts-card-xdot" cx="104" cy="8" r=".8"/><circle class="ts-card-xdot" cx="40" cy="8" r=".7"/>';

// ① 星丝绞缠：两股从两侧窗外进来，在中间绕成一束舒展的双螺旋向上
const BR = { A: 24, y0: 86, y1: 10, turns: 1.5, n: 72 };
function braidPts(sg) {
  const { A, y0, y1, turns, n } = BR, ex = 72 + sg * A, sx = sg < 0 ? -6 : 150;
  const pts = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; pts.push([u * u * sx + 2 * u * t * ex + t * t * ex, u * u * 54 + 2 * u * t * 100 + t * t * y0]); }
  for (let i = 1; i <= n; i++) { const t = i / n; pts.push([72 + sg * A * (1 - 0.45 * t) * Math.cos(Math.PI * 2 * turns * t), y0 + (y1 - y0) * t]); }
  return pts;
}
function braid() {
  const L = braidPts(-1), R = braidPts(1), o = { n: '', l: '', r: '', rx: '' };
  o.n = bgCommon() + '<ellipse class="ts-card-xcore" cx="72" cy="48" rx="46" ry="46"/>';
  o.l = `<path class="ts-card-xlg" d="${P(L)}"/><path class="ts-card-xl" d="${P(L)}"/>`;
  o.r = `<path class="ts-card-xrg" d="${P(R)}"/><path class="ts-card-xr" d="${P(R)}"/>`;
  // 交叉处一上一下：先描一道靛色"缝"再描上层那股，读成绞缠而不是 X（方法论 §12）；左股在上的进 l 层，右股在上的进 rx 层
  for (let k = 0; ; k++) {
    const t = (k + 0.5) / (2 * BR.turns);
    if (t > 0.97) break;
    const i0 = 24 + Math.round((t - 0.045) * BR.n), i1 = 24 + Math.round((t + 0.045) * BR.n);
    const seg = (k % 2 ? R : L).slice(i0, i1 + 1);
    const cross = `<path class="ts-card-xgap" d="${P(seg)}"/><path class="${k % 2 ? 'ts-card-xr' : 'ts-card-xl'}" d="${P(seg)}"/>`;
    if (k % 2) o.rx += cross; else o.l += cross;
    const y = BR.y0 + (BR.y1 - BR.y0) * t; o.n += `<circle class="ts-card-xnf" cx="72" cy="${f1(y)}" r="${f1(1.6 - k * 0.25)}"/>`;
  }
  o.n += `<path class="ts-card-xnf" d="${S4(72, 9, 7)}"/><path class="ts-card-xn" d="M72,0V-1M62,9H59M82,9H85"/>`;
  return o;
}
// ② 两光相撞：两道锥形光束从两侧刺向中心，撞出中性的星芒与盾环
function clash() {
  const beam = [[-4, 45], [54, 49], [66, 53], [54, 57], [-4, 61]], glow = [[-4, 37], [56, 45], [74, 53], [56, 61], [-4, 69]];
  const fill = (pts) => P(pts) + 'Z';
  const o = { n: bgCommon(), l: '', r: '', rx: '' };
  let hex = ''; for (let k = 0; k < 6; k++) { const a = (-90 + 60 * k) * Math.PI / 180; hex += (k ? 'L' : 'M') + f1(72 + 38 * Math.cos(a)) + ',' + f1(53 + 38 * Math.sin(a)); }
  o.n += `<path class="ts-card-xg" d="${hex}Z"/>`;
  o.l = `<path class="ts-card-xlfg" d="${fill(glow)}"/><path class="ts-card-xlf" d="${fill(beam)}"/><path class="ts-card-xl ts-card-xthin" d="M2,34L40,43M6,74L42,63M16,53H34M64,45L54,26M62,61L51,80"/>`;
  o.r = `<path class="ts-card-xrfg" d="${fill(mx(glow))}"/><path class="ts-card-xrf" d="${fill(mx(beam))}"/><path class="ts-card-xr ts-card-xthin" d="M142,34L104,43M138,74L102,63M128,53H110M80,45L90,26M82,61L93,80"/>`;
  let rays = '';
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, r1 = k % 2 ? 26 : 36; rays += `M${f1(72 + 13 * Math.cos(a))},${f1(53 + 13 * Math.sin(a))}L${f1(72 + r1 * Math.cos(a))},${f1(53 + r1 * Math.sin(a))}`; }
  // 撞击核在两股之上：中性层画两份——底下的光晕在 n，星芒放进 rx 之后的 top 层
  o.n += `<ellipse class="ts-card-xcore" cx="72" cy="53" rx="34" ry="34"/><path class="ts-card-xn" d="${rays}"/>`;
  o.top = `<circle class="ts-card-xn" cx="72" cy="53" r="8"/><path class="ts-card-xnf" d="${S4(72, 53, 15)}"/>`;
  return o;
}
// ③ 伏星阵叠刻印：中性的阵环 + 八芒格铺满卡窗，两色半环分属两人，中心两枚刻印星叠在一起
function array() {
  const o = { n: bgCommon() + '<ellipse class="ts-card-xcore" cx="72" cy="52" rx="40" ry="40"/>', l: '', r: '', rx: '' };
  o.n += `<circle class="ts-card-xg" cx="72" cy="52" r="37"/><circle class="ts-card-xgd" cx="72" cy="52" r="30"/>${dialTicks(72, 52, 37, 32, 'ts-card-xg')}`;
  o.n += '<path class="ts-card-xn" d="M72,22L102,52L72,82L42,52Z" opacity=".55"/><path class="ts-card-xn" d="M50.8,30.8H93.2V73.2H50.8Z" opacity=".55"/>';
  o.l = `<path class="ts-card-xlg" d="${arc(72, 52, 45, 100, 260)}"/><path class="ts-card-xl" d="${arc(72, 52, 45, 100, 260)}"/>`;
  o.r = `<path class="ts-card-xrg" d="${arc(72, 52, 45, -80, 80)}"/><path class="ts-card-xr" d="${arc(72, 52, 45, -80, 80)}"/>`;
  for (const a of [140, 180, 220]) { const r = a * Math.PI / 180; o.l += `<path class="ts-card-xlf" d="${S4(72 + 45 * Math.cos(r), 52 + 45 * Math.sin(r), 3.8)}"/>`; }
  for (const a of [-40, 0, 40]) { const r = a * Math.PI / 180; o.r += `<path class="ts-card-xrf" d="${S4(72 + 45 * Math.cos(r), 52 + 45 * Math.sin(r), 3.8)}"/>`; }
  o.l += `<path class="ts-card-xlfg" d="${S4(64, 52, 17)}"/><path class="ts-card-xl" d="${S4(64, 52, 15)}"/>`;
  o.r += `<path class="ts-card-xrfg" d="${S4(80, 52, 17)}"/><path class="ts-card-xr" d="${S4(80, 52, 15)}"/>`;
  o.top = `<path class="ts-card-xnf" d="${S4(72, 52, 5)}"/>`;
  return o;
}
export const BASE = { braid, clash, array };
// 分层输出：n 静止；l / r(+rx) 各一层，悬停时往中线收紧；每层内有一份 .ts-card-xhi 亮色副本，悬停时亮一下
export function baseHTML(kind, w, h, cls) {
  const o = BASE[kind](), sv = (inner, c) => `<svg class="${c || ''}" viewBox="0 0 144 100" width="${w}" height="${h}" aria-hidden="true">${inner}</svg>`;
  const lyr = (key, inner) => `<div class="ts-card-xlyr ts-card-xlyr-${key}">${sv(inner)}${sv(inner, 'ts-card-xhi')}</div>`;
  return `<div class="${cls}">${sv(o.n)}${lyr('r', o.r)}${lyr('l', o.l)}${o.rx ? lyr('rx', o.rx) : ''}${o.top ? sv(o.top) : ''}</div>`;
}

export function strands(y) {
  let a = '', b = '';
  for (let x = 0; x <= 144; x += 3) { const v = 2.3 * Math.sin(x / 6.5); a += (x ? 'L' : 'M') + x + ',' + f1(y + v); b += (x ? 'L' : 'M') + x + ',' + f1(y - v); }
  return `<svg class="ts-card-xstr" viewBox="0 0 144 100" width="144" height="100" aria-hidden="true"><path class="ts-card-xs1" d="${a}"/><path class="ts-card-xs2" d="${b}"/></svg>`;
}
