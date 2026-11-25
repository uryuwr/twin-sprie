/* 卡面 C v3「徽记线描 · 上色版」· 构图生成器（技术美术 2026-11-22；2026-11-24 接入游戏，由 art/bake.js 按需烘成 webp）。
 * 一张卡 = 靛釉底（光从左上）→ 系列大背景母题 → 卡种框架（技能徽章 / 能力星环 / 伏星准星）→ 招式主题主体 → 武器辅助 → 品级装饰 → 高光与星尘。
 *   主体按招式主题挑（themes.js），武器只在攻击牌左下角做辅助；系列母题放大成背景；
 *   上色只用 palette.js 一套色板（角色主色调 + 关键词点缀色），只做线描的填色与辉光；品级仍是 ink.js 的笔（RARITY.order）。
 *   开局牌（starter）多一层精修：更密的刻度、内圈、星尘与高光；三人共有的打击 / 防御按出牌人画两个版本（o.as）。
 * 部件库沿用 v1 的 kits/*.js（同一套部件 + 映射表），v2 只换笔和构图；加新角色仍然是"一个部件库文件 + palette 里一组主色"。 */
import { rgba, star4, circle, line, seedOf, rng } from './draw.js';
import { seriesOf, MOTIF } from './series.js';
import { kitKeyOf } from './kitkey.js';
import { makeInk } from './ink.js';
import { makePalette } from './palette.js';
import { ATTACK, EMBLEM as EMBLEM0, RETICLE as RETICLE0, BACKDROP } from './themes.js';
import { THEME_MAP, SEC, EXTRA, EXTRA_RETICLE } from './themes_map.js';
import { ATTACK3, EMBLEM3, RETICLE3, BACKDROP3 } from './themes3.js';
import { VARIANTS, FLAME_BG } from './variants.js';
import { ATTACK4, EMBLEM4 } from './themes4.js';
const EMBLEM = Object.assign({}, EMBLEM0, EXTRA, EMBLEM3, EMBLEM4), RETICLE = Object.assign({}, RETICLE0, EXTRA_RETICLE, RETICLE3);
const ATK = Object.assign({}, ATTACK, ATTACK3, ATTACK4);
/** 引爆作为修饰：主主题的命中点上再炸一枚碎星痕。 */
const DET_AT = { ring: [88, 60], multi: [124, 34], pillar: [94, 88], pierce: [112, 58], flame: [106, 56], mark: [100, 52], slash: [132, 26], shot: [124, 40], prism: [140, 50], bash: [120, 46] };

const W0 = 168, H0 = 140, TAU = Math.PI * 2;

/** 攻击姿态（卡名动作字）——v2 只用来挑主题。 */
const isDown = (n) => /坠|陨|重斩|劈|落/.test(n);
const isThrust = (n) => /刺|贯|突|点|狙/.test(n);

/** 卡 → 主题键。kk = 部件库键。 */
export function themeOf(c, kk) {
  const kw = c.kw || [], has = (k) => kw.includes(k), n = c.name || '';
  if (c.type === 'status' || c.type === 'curse') return { kind: 'burden', key: 'burden' };
  if (c.type === 'attack') {
    let key;
    const det = has('det') || has('chainDet');
    if (has('block') && kk !== 'gunner') key = 'bash';
    else if (c.target === 'allEnemies') key = 'ring';
    else if ((typeof c.hits === 'number' && c.hits >= 2) || c.hits === 'X') key = 'multi';
    else if (isDown(n)) key = 'pillar';
    else if (isThrust(n) || /射击|定位/.test(n)) key = kk === 'nova' ? 'prism' : 'pierce';
    else if (det) key = 'det';
    else if (has('burn')) key = 'flame';
    else if (has('mark')) key = 'mark';
    else key = kk === 'gunner' ? 'shot' : kk === 'nova' ? 'prism' : 'slash';
    return { kind: 'attack', key, det: det && key !== 'det' };
  }
  if (c.type === 'trap') {
    const key = has('thorns') ? 'thorn' : has('mark') && !has('block') ? 'mark' : has('block') || has('taunt') ? 'guard' : has('load') || has('burn') ? 'shot' : has('transfer') ? 'turn' : 'guard';
    return { kind: 'trap', key };
  }
  // 技能 / 能力：居中徽记的主体
  let key;
  if (has('thorns')) key = 'shieldThorn';
  else if ((has('block') || has('taunt')) && (kk === 'lutia' || kk === 'neutral')) key = /环/.test(n) ? 'shieldHalo' : /壁垒|垒|垣|墙|共守|链|结界/.test(n) ? 'shieldWall' : has('taunt') && !has('block') ? 'cape' : kk === 'neutral' ? 'shieldWall' : 'shieldHeater';
  else if (has('load')) key = 'cylinder';
  else if (has('burn')) key = 'flameCrest';
  else if (has('intercept')) key = 'gunPair';
  else if (has('transfer')) key = 'transfer';
  else if (has('det')) key = 'core';
  else if (has('purge')) key = 'sweep';
  else if (has('vuln')) key = 'scope';
  else if (has('mark')) key = 'markOrbit';
  else if (has('pickDiscard') || has('replay')) key = 'path';
  else if (kk === 'nova') key = 'astrolabe';
  else if (kk === 'duo') key = has('block') ? 'link' : 'twin';
  else if (kk === 'gunner') key = has('block') ? 'gunPair' : 'cylinder';
  else if (kk === 'lutia') key = 'markOrbit';
  else key = 'core';
  if (kk === 'duo' && /^shield/.test(key)) key = 'link';
  return { kind: c.type === 'power' ? 'power' : 'skill', key };
}

export function createPainter3({ doc, tok, RARITY, KITS }) {
  const pal = makePalette(tok);
  const ind = tok('--indigo') || '#1d2245', ind2 = tok('--indigo-2') || '#2b3163';

  function plan(c, o) {
    o = o || {};
    let kk = kitKeyOf(c, KITS);
    if (o.as && kk === 'neutral' && KITS[o.as]) kk = o.as;                // 三人共有的起始牌：按出牌人画
    const kit = KITS[kk], burden = c.type === 'status' || c.type === 'curse';
    if (kit.cardTheme) return { kk, kit, spec: {}, series: null, theme: kit.cardTheme(c) };
    const series = burden ? null : seriesOf(c.name);
    const th = themeOf(c, kk);
    const m = THEME_MAP[c.id];
    if (m && th.kind !== 'attack' && th.kind !== 'burden') { if (m.key) th.key = m.key; if (m.sec) th.sec = m.sec; if (m.inner) th.inner = m.inner; }
    const V = VARIANTS[c.id];
    if (V) {
      if (th.kind === 'attack' && V.a) { th.key = V.a; th.det = false; }
      if ((th.kind === 'skill' || th.kind === 'power') && V.key) { th.key = V.key; th.sec = V.sec || null; }
      if (th.kind === 'trap' && V.trap) { th.key = V.trap; th.inner = V.inner || null; }
      th.bg = V.bg || null; th.noWeapon = !!V.noWeapon;
    }
    if (o.as && c.char === 'any' && c.type === 'skill' && c.id === 'defend') { th.key = kk === 'gunner' ? 'cylShield' : 'shieldHeater'; th.sec = kk === 'gunner' ? null : 'converge'; }
    if (o.as && c.char === 'any' && c.type === 'attack') th.key = kk === 'gunner' ? 'shot' : 'slash';
    return { kk, kit, spec: kit.map(c), series, theme: th };
  }

  function paint(c, o) {
    o = o || {};
    const W = o.W || 504, H = o.H || 420, cv = doc.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d', { willReadFrequently: true }), rk = RARITY[o.rarity || c.rarity] ? (o.rarity || c.rarity) : 'common', ord = RARITY[rk].order;
    const pl = plan(c, o), R = rng(seedOf((c.id || c.name || 'x') + (o.as || '')));
    const burden = c.type === 'status' || c.type === 'curse';
    const tone = pal.toneOf(pl.kk, c), acc = burden ? tone.glow : pal.accentOf(c, tone);
    const P = makeInk(x, tok, rk, burden ? 0 : ord, !!o.up, tone, acc, W / W0);
    const fine = !!(c.starter || o.fine);
    const hits = typeof c.hits === 'number' ? c.hits : c.hits === 'X' ? 3 : 1;
    const part = (name, tx, ty, ang, s, flip) => {
      let fn = null;
      if (name.includes(':')) { const [k, nm] = name.split(':'); fn = KITS[k] && KITS[k].parts[nm]; } else fn = (pl.kit.parts && pl.kit.parts[name]) || MOTIF[name];
      if (!fn) return false; P.push(tx, ty, ang, s, flip); fn(P); P.pop(); return true;
    };
    const g = { x, R, P, pal, tone, acc, kit: pl.kit, kk: pl.kk, spec: pl.spec, lv: P.lv, hits, part, gun: pl.kk === 'gunner' };
    x.save(); x.scale(W / W0, H / H0); x.lineCap = 'round'; x.lineJoin = 'round';

    /* 底：靛釉 + 左上来光 + 暗角 */
    const bg = x.createLinearGradient(0, 0, 0, H0); bg.addColorStop(0, ind2); bg.addColorStop(1, ind); x.fillStyle = bg; x.fillRect(0, 0, W0, H0);
    const lg = x.createRadialGradient(28, 16, 0, 28, 16, 120); lg.addColorStop(0, rgba(tone.glow, burden ? 0.08 : 0.16)); lg.addColorStop(1, rgba(tone.glow, 0)); x.fillStyle = lg; x.fillRect(0, 0, W0, H0);
    const vg = x.createRadialGradient(86, 58, 50, 86, 62, 104); vg.addColorStop(0, rgba(ind, 0)); vg.addColorStop(1, rgba(ind, 0.55)); x.fillStyle = vg; x.fillRect(0, 0, W0, H0);
    P.dust(R, fine ? 30 : 18, [14, 14, 154, 110]);

    /* 系列背景 */
    const bgKey = pl.theme.bg || (pl.series && pl.series.key === 'flame' && pl.kk === 'gunner' ? FLAME_BG[pl.theme.kind] : null);
    if (pl.theme.backdrop) pl.theme.backdrop(P, g);
    else if (bgKey && BACKDROP3[bgKey]) BACKDROP3[bgKey](P, g);
    else if (pl.series && BACKDROP[pl.series.key]) BACKDROP[pl.series.key](P, g);
    /* 稀有：主体背后一圈细星芒 */
    if (P.lv >= 2 && !burden) { for (let i = 0; i < 24; i++) { const a = i * TAU / 24 + 0.07, r0 = 30, r1 = i % 2 ? 46 : 56; P.taper([[88 + Math.cos(a) * r0, 58 + Math.sin(a) * r0], [88 + Math.cos(a) * r1, 58 + Math.sin(a) * r1]], 0.35, 0.3, 0.02, P.col.hi, 0.28); } }

    const th = pl.theme;
    if (th.kind === 'attack') {
      (th.draw || ATK[th.key])(P, g);
      if (th.det) miniDet(P, g, ...(DET_AT[th.key] || [110, 50]));
      if (th.key !== 'bash' && th.key !== 'prism' && !th.noWeapon) weaponAccent(P, g, pl);
    } else if (th.kind === 'skill') badge(P, g, th, fine);
    else if (th.kind === 'power') ring(P, g, th, pl, R);
    else if (th.kind === 'trap') RETICLE[th.key](P, g, (cx, cy, r) => trapInner(P, g, th, pl, cx, cy, r));
    else burdenCard(P, g, c);

    /* 品级装饰：罕见以上四角细花饰（避开左上费用章），稀有再加角星 */
    if (P.lv >= 1 && !burden) corners(P, g);
    /* 升级：主体上方三颗星芒 + 一道细环 */
    if (o.up) { x.beginPath(); x.ellipse(88, 58, 50, 44, 0, 0, TAU); P.hi(0.35); P.spark(70, 18, 3); P.spark(88, 14, 4.2); P.spark(106, 18, 3); }
    /* 开局牌精修：内外双细环刻度 + 额外高光 */
    if (fine && !burden) { x.save(); x.setLineDash([0.6, 2.2]); x.beginPath(); x.ellipse(86, 60, 66, 46, 0, 0, TAU); P.hi(0.5); x.restore(); P.spark(140, 30, 2.6); P.spark(30, 74, 2.2); }
    x.restore();
    return cv;
  }

  /** 引爆修饰：小号碎星痕（四瓣外移 + 六片碎屑）。 */
  function miniDet(P, g, cx, cy) {
    const { x } = g, acc = pal.acc.det.c;
    P.halo(cx, cy, 16, acc, 0.3);
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.4, r0 = 7, r1 = 14; P.taper([[cx + Math.cos(a) * r0, cy + Math.sin(a) * r0], [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1]], 0.05, 0.55, 0.1, acc, 0.85); }
    for (let q = 0; q < 4; q++) { const a = q * Math.PI / 2 - Math.PI / 2, ox = Math.cos(a) * 1.6, oy = Math.sin(a) * 1.6, b = a + Math.PI / 2; x.beginPath(); x.moveTo(cx + ox + Math.cos(a) * 8, cy + oy + Math.sin(a) * 8); x.lineTo(cx + ox + Math.cos(b) * 2.2, cy + oy + Math.sin(b) * 2.2); x.lineTo(cx + ox, cy + oy); x.lineTo(cx + ox - Math.cos(b) * 2.2, cy + oy - Math.sin(b) * 2.2); x.closePath(); P.fillBox([cx - 8, cy - 8, cx + 8, cy + 8], 0.85, g.tone.light, acc); P.main(0.6); }
    P.spark(cx, cy, 3.2);
  }

  function weaponAccent(P, g, pl) {
    const { x } = g;
    x.save(); x.globalAlpha = 0.92;
    if (pl.kk === 'duo') { g.part('lutia:sword', 36, 100, -0.62, 50); g.part('gunner:gun', 62, 100, Math.PI + 0.55, 36, true); }
    else if (pl.kit.weapon === 'sword') g.part('lutia:sword', 42, 100, -0.72, 56);
    else if (pl.kit.weapon === 'gun') g.part('gunner:gun', 46, 94, -0.5, 44);
    else if (pl.kit.weapon === 'mirror') g.part('nova:mirror', 32, 98, -0.6, 40);
    else g.part('neutral:shard', 34, 100, -0.7, 50);
    x.restore();
  }

  function badge(P, g, th, fine) {
    const { x } = g, cx = 84, cy = 58, r = 31;
    if (P.lv >= 1) for (const s of [-1, 1]) { P.lineStroke(cx + s * (r + 5), cy, cx + s * (r + 26), cy, 0.7); const ex = cx + s * (r + 28); x.beginPath(); x.moveTo(ex - 2.6, cy); x.lineTo(ex, cy - 2.6); x.lineTo(ex + 2.6, cy); x.lineTo(ex, cy + 2.6); x.closePath(); P.fillBox([ex - 3, cy - 3, ex + 3, cy + 3], 0.8, g.acc); P.main(0.5); }
    circle(x, cx, cy, r); const bg = x.createRadialGradient(cx - 8, cy - 10, 2, cx, cy, r); bg.addColorStop(0, rgba(g.tone.main, 0.28)); bg.addColorStop(1, rgba(g.tone.deep, 0.5)); x.fillStyle = bg; x.fill(); P.main(0.75);
    const tk = P.lv >= 1 || fine ? 36 : 12;
    for (let i = 0; i < tk; i++) { const a = i * TAU / tk, l = i % 3 ? 2.6 : 4.4; line(x, cx + Math.cos(a) * (r + 1.6), cy + Math.sin(a) * (r + 1.6), cx + Math.cos(a) * (r + l), cy + Math.sin(a) * (r + l)); P.hi(0.7); }
    if (P.lv >= 2 || fine) { circle(x, cx, cy, r + 7.5); P.sub(0.8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; P.spark(cx + Math.cos(a) * (r + 7.5), cy + Math.sin(a) * (r + 7.5), 2.6); } }
    if (fine) { circle(x, cx, cy, r - 3.5); P.hi(0.45); }
    (th.draw || EMBLEM[th.key])(P, g, cx, cy, r * 0.86);
    if (th.sec && SEC[th.sec]) SEC[th.sec](P, g, cx, cy, r * 0.86);
  }

  function ring(P, g, th, pl, R) {
    const { x } = g, cx = 84, cy = 60, r = 41;
    P.halo(cx, cy, 50, g.tone.glow, 0.14);
    P.arcStroke(cx, cy, r, r, 0, 0, TAU, 0.9);
    if (P.lv >= 2) { x.save(); x.setLineDash([1.6, 2.6]); circle(x, cx, cy, r + 5.5); P.sub(0.9); x.restore(); }
    if (P.lv >= 1) for (let i = 0; i < 24; i++) { const a = i * TAU / 24; line(x, cx + Math.cos(a) * (r - 3.5), cy + Math.sin(a) * (r - 3.5), cx + Math.cos(a) * (r - (i % 2 ? 1.5 : 0.5)), cy + Math.sin(a) * (r - (i % 2 ? 1.5 : 0.5))); P.hi(0.6); }
    const n = 4 + P.lv * 2 + (P.up ? 1 : 0), a0 = R() * TAU, pts = [];
    for (let i = 0; i < n; i++) { const a = a0 + i * TAU / n + (R() - 0.5) * 0.5, rr = r + (R() - 0.5) * 7; pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    for (let i = 0; i < n - 1; i++) { line(x, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); P.sub(0.8); }
    pts.forEach(([px, py], i) => { if (i % 3 === 0) { P.halo(px, py, 6, g.acc, 0.3); P.spark(px, py, 3.4); } else P.spark(px, py, 2); });
    const cnt = pl.spec.count || 1;
    if (cnt > 1) {
      P.halo(cx, cy, 26, g.acc, 0.26);
      for (let i = 0; i < cnt; i++) { const a = -Math.PI / 2 + i * TAU / cnt; if (pl.kit.weapon === 'gun') g.part('gunner:gun', cx + Math.cos(a) * 8, cy + Math.sin(a) * 8, a, 30, Math.cos(a) < -0.01); else g.part('lutia:sword', cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, a, 42); }
      P.spark(cx, cy, 4.4);
    } else (th.draw || EMBLEM[th.key])(P, g, cx, cy, 22);
    if (th.sec && SEC[th.sec]) SEC[th.sec](P, g, cx, cy, 22);
  }

  function trapInner(P, g, th, pl, cx, cy, r) {
    if (th.draw) { th.draw(P, g, cx, cy, r); return; }
    const k = th.inner || th.key, kk = pl.kk;
    if (th.inner && th.inner !== 'shot' && EMBLEM[th.inner]) { EMBLEM[th.inner](P, g, cx, cy, r); return; }
    if (k === 'shot') { P.halo(cx, cy, r, g.acc, 0.28); g.part('shell', cx, cy + 1, 0, r * 0.62); g.part('gunner:gun', cx + r * 0.95, cy + r * 1.15, -0.5, r * 1.2); return; }
    if (k === 'mark') { EMBLEM.markOrbit(P, g, cx, cy, r); return; }
    if (k === 'turn') { EMBLEM.transfer(P, g, cx, cy, r); return; }
    if (kk === 'duo') { EMBLEM.link(P, g, cx, cy, r); return; }
    if (kk === 'neutral') { P.halo(cx, cy, r * 1.3, g.acc, 0.24); g.part('neutral:ward', cx, cy, 0, r * 0.7); g.part('neutral:charm', cx + r * 0.9, cy + r * 0.9, 0, r * 0.28); return; }
    if (kk === 'nova') { EMBLEM.orbit(P, g, cx, cy, r); return; }
    if (kk === 'gunner') { EMBLEM.cylinder(P, g, cx, cy, r); return; }
    EMBLEM.shieldHeater(P, g, cx, cy, r);
  }

  function burdenCard(P, g, c) {
    const { x } = g, cx = 84, cy = 58;
    if (c.type === 'curse') {
      P.halo(cx, cy, 44, g.tone.glow, 0.22);
      for (let i = 0; i < 3; i++) { const px = cx - 14 + i * 14; P.taper([[px, cy + 28], [px, cy + 46 - i * 5]], 0.8, 0.6, 0.05, g.tone.glow, 0.5); }
      g.part(g.spec.main, cx, cy, 0, 26);
    } else {
      P.halo(cx, cy, 40, g.tone.glow, 0.14);
      x.save(); x.setLineDash([3, 3.5]); circle(x, cx, cy, 36); P.sub(0.7); x.restore();
      g.part(g.spec.main, cx, cy, 0, 22);
    }
  }

  function corners(P, g) {
    const { x } = g;
    for (const [px, py, sx, sy] of [[150, 18, -1, 1], [18, 106, 1, -1], [150, 106, -1, -1]]) {
      x.beginPath(); x.moveTo(px, py + sy * 12); x.quadraticCurveTo(px, py, px + sx * 12, py); P.sub(0.8);
      x.beginPath(); x.arc(px + sx * 5, py + sy * 5, 3, 0, TAU); P.hi(0.5);
      if (P.lv >= 2) P.spark(px + sx * 1.5, py + sy * 1.5, 2.2);
    }
  }

  /** 部件小样（说明页）。 */
  function tile(kitKey, name, size, rk) {
    const cv = doc.createElement('canvas'); cv.width = size; cv.height = size;
    const x = cv.getContext('2d', { willReadFrequently: true }), kit = KITS[kitKey], tone = pal.tones[kitKey] || pal.tones.neutral;
    x.fillStyle = ind; x.fillRect(0, 0, size, size);
    const s = size / 56, P = makeInk(x, tok, rk || 'uncommon', RARITY[rk || 'uncommon'].order, false, tone, tone.glow, s);
    x.lineCap = 'round'; x.lineJoin = 'round'; x.save(); x.scale(s, s);
    const long = /^(sword|gun|mirror|shard)$/.test(name);
    P.push(long ? 12 : 28, long ? 40 : 28, long ? -0.6 : 0, long ? (name === 'gun' ? 40 : 44) : 18); kit.parts[name](P); P.pop();
    x.restore(); return cv;
  }
  return { paint, plan, tile, palette: pal };
}
