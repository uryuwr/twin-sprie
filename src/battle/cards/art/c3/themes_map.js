/* 卡面 C v2 · 主题映射表（逐张覆盖）+ 副记号（技术美术 2026-11-22）。
 * 缺省主题由 compose.js 的 themeOf 按卡种 / 关键词 / 卡名动作字推出；这里逐张改，让同一页的牌都能一眼分清。
 *   key = 主体主题（themes.js 的 EMBLEM / RETICLE 键）；sec = 副记号（下面 SEC）；inner = 伏星框里的主体（EMBLEM 键）。
 * 新角色：照这个表加一段（只写需要改的牌）。 */
import { rgba, star4, circle, line } from './draw.js';
import { MOTIF } from './series.js';

export const THEME_MAP = {
  // —— 露缇亚 · 技能 ——
  haloGuard: { key: 'shieldHalo' }, inspire: { key: 'shieldHeater', sec: 'arrows' }, gatherStar: { key: 'core', sec: 'converge' },
  guardRing: { key: 'shieldHalo', sec: 'converge' }, multiply: { key: 'markOrbit', sec: 'dup' }, chainGuard: { key: 'shieldWall', sec: 'chain' },
  starGrant: { key: 'markOrbit', sec: 'arrows' }, oathCrown: { key: 'shieldHeater', sec: 'crown' }, astroGuard: { key: 'shieldHalo', sec: 'arrows' },
  // —— 露缇亚 · 能力 ——
  echoCall: { key: 'markOrbit', sec: 'echo' }, watchOath: { key: 'shieldHeater', sec: 'crown' }, thornAura: { key: 'shieldThorn', sec: 'thornRing' },
  thornSigil: { key: 'markOrbit', sec: 'thornRing' }, starKeep: { key: 'markOrbit', sec: 'loop' }, starRule: { key: 'markOrbit', sec: 'grid' },
  starBastion: { key: 'shieldWall', sec: 'crown' }, starSea: { key: 'markOrbit', sec: 'waves' }, morningOath: { key: 'cape', sec: 'crown' },
  // —— 菲尔 · 技能 ——
  chamber: { key: 'cylinder', sec: 'stream' }, reloadCover: { key: 'shieldWall', sec: 'stream' }, heatWave: { key: 'flameCrest', sec: 'waves' },
  stoke: { key: 'flameCrest', sec: 'embers' }, wildfire: { key: 'flameCrest', sec: 'flameRing' }, starSpark: { key: 'markOrbit', sec: 'embers' },
  steadyAim: { key: 'scope', sec: 'grid' }, clearChamber: { key: 'cylinder', sec: 'eject' }, quickLoad: { key: 'cylinder', sec: 'stream' }, standGround: { key: 'gunPair' },
  // —— 菲尔 · 能力 ——
  ember: { key: 'core', sec: 'embers' }, ammoBelt: { key: 'cylinder', sec: 'belt' }, coBurn: { key: 'flameCrest', sec: 'twinFlame' },
  flameRounds: { key: 'flameBullet' }, starShells: { key: 'flameBullet', sec: 'converge' }, furnaceHeart: { key: 'core', sec: 'flameRing' },
  eternalFlame: { key: 'flameCrest', sec: 'loop' }, ammoNest: { key: 'cylinder', sec: 'dup' }, fireControl: { key: 'scope', sec: 'grid' },
  // —— 菲尔 · 伏星 ——
  overwatch: { key: 'shot', inner: 'shot' }, flameCurtain: { key: 'shot', inner: 'flameCrest' }, fireLine: { key: 'line', inner: 'shot' }, sideFire: { key: 'lead', inner: 'shot' },
  // —— 露缇亚 · 伏星 ——
  starThorn: { key: 'thorn' }, oathHalo: { key: 'guard', inner: 'shieldHalo' },
  // —— 通用 / 衍生 ——
  emberSpark: { key: 'flameCrest', sec: 'dup' }, chubiAssist: { key: 'transfer', sec: 'converge' }, purify: { key: 'sweep', sec: 'converge' }, coreOverload: { key: 'core', sec: 'flameRing' },
  rewind: { key: 'path', sec: 'loop' }, starWall: { key: 'shieldWall' }, dustOff: { key: 'sweep' }, tideResonance: { key: 'core', sec: 'waves' },
  // —— 双人 ——
  heartShield: { key: 'link', sec: 'crown' }, syncDraw: { key: 'transfer', sec: 'dup' }, twinWings: { key: 'twin', sec: 'echo' }, syncStar: { key: 'twin', sec: 'grid' }, twinCrown: { key: 'twin', sec: 'crown' }, guideHome: { key: 'markOrbit', sec: 'converge' },
  // —— 诺瓦 ——
  stargaze: { key: 'astrolabe', sec: 'converge' }, starGift: { key: 'transfer', sec: 'loop' }, starTide: { key: 'astrolabe', sec: 'waves' },
};

const TAU = Math.PI * 2, pol = (cx, cy, r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
/** 副记号：画在主体四周（cx, cy, r = 主体半径）。 */
export const SEC = {
  crown(P, g, cx, cy, r) { P.push(cx, cy - r * 1.08, 0, r * 0.3); MOTIF.oath(P); P.pop(); },
  chain(P, g, cx, cy, r) { const { x } = g; for (let i = 0; i < 5; i++) { const a = Math.PI * 0.2 + i * Math.PI * 0.15, [px, py] = pol(cx, cy, r * 1.12, a); x.beginPath(); x.ellipse(px, py, 3.6, 2, a + (i % 2 ? Math.PI / 2 : 0), 0, TAU); P.main(0.55); } },
  echo(P, g, cx, cy, r) { for (const k of [1.05, 1.25, 1.45]) P.arcStroke(cx, cy, r * k, r * k, 0, -0.55, 0.55, 0.9 - (k - 1)); },
  waves(P, g, cx, cy, r) { P.push(cx, cy + r * 1.02, 0, r * 0.95); MOTIF.tide(P); P.pop(); },
  converge(P, g, cx, cy, r) { for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.3, [ox, oy] = pol(cx, cy, r * 1.42, a), [ix, iy] = pol(cx, cy, r * 1.08, a); P.taper([[ox, oy], [ix, iy]], 0.5, 0.4, 0.05, g.tone.light, 0.8); P.spark(ox, oy, 2.2); } },
  dup(P, g, cx, cy, r) { const { x } = g; for (const [dx, dy, s] of [[r * 1.05, -r * 0.6, 0.32], [-r * 1.05, r * 0.55, 0.26]]) { star4(x, cx + dx, cy + dy, r * s, 0.26); P.fillBox([cx + dx - 6, cy + dy - 6, cx + dx + 6, cy + dy + 6], 0.6, g.tone.light, g.acc); P.main(0.6); } },
  arrows(P, g, cx, cy, r) { const { x } = g; for (let i = 0; i < 3; i++) { const px = cx + r * (1.02 + i * 0.16); x.beginPath(); x.moveTo(px - 2.6, cy - 5); x.lineTo(px + 1.4, cy); x.lineTo(px - 2.6, cy + 5); P.main(0.6 - i * 0.12); } },
  loop(P, g, cx, cy, r) { const { x } = g; x.beginPath(); for (let i = 0; i <= 48; i++) { const t = i / 48 * TAU, d = 1 + Math.sin(t) ** 2; x.lineTo(cx + r * 1.15 * Math.cos(t) / d, cy + r * 1.08 + r * 0.5 * Math.sin(t) * Math.cos(t) / d); } P.main(0.6); },
  grid(P, g, cx, cy, r) { const { x } = g; x.save(); x.setLineDash([1.2, 2]); for (const k of [-1, 1]) { line(x, cx + k * r * 0.62, cy - r * 1.3, cx + k * r * 0.62, cy + r * 1.3); P.sub(0.6); line(x, cx - r * 1.3, cy + k * r * 0.62, cx + r * 1.3, cy + k * r * 0.62); P.sub(0.6); } x.restore(); },
  thornRing(P, g, cx, cy, r) { const { x } = g; for (let i = 0; i < 10; i++) { const a = i * TAU / 10, [bx, by] = pol(cx, cy, r * 1.12, a), [tx, ty] = pol(cx, cy, r * 1.36, a + 0.12); x.beginPath(); x.moveTo(...pol(bx, by, 2, a + Math.PI / 2)); x.lineTo(tx, ty); x.lineTo(...pol(bx, by, 2, a - Math.PI / 2)); x.closePath(); P.fillBox([tx - 4, ty - 4, tx + 4, ty + 4], 0.6, g.pal.acc.thorns.c); P.main(0.4); } },
  embers(P, g, cx, cy, r) { const { x, R } = g; for (let i = 0; i < 12; i++) { const px = cx - r * 1.2 + R() * r * 2.4, py = cy - r * 1.4 + R() * r * 0.9; x.beginPath(); x.arc(px, py, 0.6 + R() * 0.9, 0, TAU); x.fillStyle = rgba(g.pal.acc.burn.c, 0.6 + R() * 0.4); x.fill(); } P.spark(cx + r * 0.9, cy - r * 1.1, 2.4); },
  flameRing(P, g, cx, cy, r) { for (let i = 0; i < 8; i++) { const a = i * TAU / 8, [px, py] = pol(cx, cy, r * 1.22, a); P.push(px, py, a + Math.PI / 2, r * 0.2); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(0.55, g.pal.acc.burn.c, g.tone.glow) })); P.pop(); } },
  twinFlame(P, g, cx, cy, r) { P.push(cx + r * 0.95, cy + r * 0.2, 0.35, r * 0.42); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(0.55, g.pal.acc.burn.c, g.tone.glow) })); P.pop(); },
  stream(P, g, cx, cy, r) { for (let i = 0; i < 3; i++) { const y = cy - r * 0.5 + i * r * 0.5, x0 = cx - r * 1.6, x1 = cx - r * 1.08; P.taper([[x0, y], [x1, y]], 0.05, 0.6, 0.3, g.tone.light, 0.7); g.part('shell', x1 + 2, y, Math.PI / 2, 3.2); } },
  eject(P, g, cx, cy, r) { for (let i = 0; i < 3; i++) { const a = -0.9 + i * 0.35, [px, py] = pol(cx, cy, r * (1.15 + i * 0.12), a); P.taper([pol(cx, cy, r * 0.9, a), [px, py]], 0.05, 0.5, 0.2, g.tone.light, 0.6); g.part('shell', px, py, a + Math.PI / 2 + i * 0.6, 3); } },
  belt(P, g, cx, cy, r) { for (let i = 0; i < 7; i++) { const a = Math.PI * 0.15 + i * Math.PI * 0.12, [px, py] = pol(cx, cy, r * 1.18, a); g.part('shell', px, py, a, 2.8); } },
};

/** 新增主体：焰弹头（灼烧能力）。 */
export const EXTRA = {
  flameBullet(P, g, cx, cy, r) {
    P.halo(cx, cy, r * 1.4, g.pal.acc.burn.c, 0.28);
    P.push(cx - r * 0.1, cy + r * 0.35, Math.PI / 2 + 0.6, r * 0.45); MOTIF.flame(Object.assign(Object.create(P), { fill: () => P.fill(0.55, g.pal.acc.burn.c, g.tone.glow) })); P.pop();
    g.part('shell', cx + r * 0.2, cy - r * 0.15, 0.6, r * 0.55);
    P.spark(cx + r * 0.5, cy - r * 0.6, 3);
  },
};
/** 新增伏星框：火线（横贯的火力线）、预判（偏移的前置准星）。 */
export const EXTRA_RETICLE = {
  line(P, g, inner) { const { x } = g; P.halo(84, 60, 36, g.acc, 0.22); for (const s of [-1, 1]) { x.beginPath(); x.moveTo(46, 60 + s * 30); x.lineTo(46, 60 + s * 38); x.lineTo(122, 60 + s * 38); x.lineTo(122, 60 + s * 30); P.main(0.9); } P.lineStroke(20, 60, 150, 60, 1.6); for (const px of [48, 120]) { circle(x, px, 60, 4); P.main(0.6); } inner(84, 60, 18); },
  lead(P, g, inner) { const { x } = g, cx = 84, cy = 60; P.halo(cx, cy, 36, g.acc, 0.22); circle(x, cx - 8, cy + 4, 28); x.save(); x.setLineDash([2, 2.5]); P.sub(0.8); x.restore(); circle(x, cx + 6, cy - 3, 30); P.main(0.9); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; P.taper([pol(cx + 6, cy - 3, 28, a), pol(cx + 6, cy - 3, 20, a)], 1.4, 1, 0.1, P.col.main, 1); } const pts = P.arcStroke(cx - 8, cy + 4, 34, 34, 0, -2.4, -1.4, 1); P.spark(pts[pts.length - 1][0], pts[pts.length - 1][1], 2.6); inner(cx + 6, cy - 3, 16); },
};
