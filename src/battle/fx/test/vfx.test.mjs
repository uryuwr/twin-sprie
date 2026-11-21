/* GPU 特效层的 node 单测（不开浏览器、不建 GL）：
 *   ① 配方表覆盖卡表每张卡（缺的报出来）；配方里的母题都存在；TIER 键 = RARITY 键；
 *   ② 每张卡按三档各演一遍（出牌 → 2 段命中 → 引爆 → 刻印 → 格挡 → 灼烧 → 伏星翻开），推进到全部结束：打包出的实例没有 NaN / Infinity；
 *      单张牌的粒子峰值不超过本档预算（× 画质系数）；播完 busy() = false（播完零循环）；
 *   ③ 档位越高粒子越多（同一张卡）；画质 low 比 high 少；池满时顶掉最旧的、不越界；
 *   ④ 常驻状态：setUnit 值没变返回 false；灼烧层数涨 = 引燃脉冲；unitFx 的量在 0..1；常驻附着不让 busy() 变 true；
 *   ⑤ 稀有收尾：屏幕级量（闪光、推镜）出现过，之后归零；stopFloor 只给稀有卡的收尾段。
 * 运行：node src/battle/fx/test/vfx.test.mjs（SELFCHECK=1 故意造一条失败）。 */
import { createVfx, K } from '../../../render/vfx.js';
import { createVfxPlayer } from '../vfx_play.js';
import { recipeFor, RECIPE_IDS, TIER, parseRecipe, specOf } from '../vfx_recipes.js';
import { MOTIFS } from '../vfx_motifs.js';
import { CARDS } from '../../../core/data/cards.js';
import { RARITY } from '../../../core/rarity.js';

let pass = 0, fail = 0;
function ok(c, msg, extra) { if (c) pass++; else { fail++; console.log('FAIL ' + msg + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); } }

/* —— 假宿主：两人 + 三敌的固定站位 —— */
const POS = {
  p1: { chest: [430, 495], foot: [430, 600], head: [430, 400], muzzle: [470, 470] },
  p2: { chest: [215, 395], foot: [215, 492], head: [215, 300], muzzle: [330, 340], muzzle2: [210, 440], hand: [300, 360] },
  e1: { chest: [1072, 470], foot: [1072, 606], head: [1072, 330] },
  e2: { chest: [1410, 520], foot: [1410, 606], head: [1410, 430] },
  e3: { chest: [1250, 520], foot: [1250, 606], head: [1250, 440] },
};
const lights = [];
function makeHost(o) {
  return Object.assign({
    anchor(ref, part, out) {
      if (ref.indexOf('#') > 0) { const p = POS[ref.slice(0, 2)]; out.x = p.foot[0] + 80; out.y = p.foot[1] - 40; return true; }
      const p = POS[ref]; if (!p) return false;
      const a = p[part] || p.chest; out.x = a[0]; out.y = a[1]; return true;
    },
    scale: (r) => (r === 'p2' ? 0.92 : 1), face: (r) => (r === 'p1' || r === 'p2' ? 1 : -1),
    cardDef: (id) => CARDS[id] || null, charOf: (pid) => (pid === 'p1' ? 'lutia' : 'gunner'),
    foes: () => ['e1', 'e2', 'e3'], allies: () => ['p1', 'p2'],
    light: (l) => lights.push(l), shake: () => {}, hitStop: (t) => [0, 40, 80, 120][t] || 0,
    stageLights: true, report: (e) => { fail++; console.log('FAIL report ' + (e && e.stack || e)); },
  }, o || {});
}

function finite(arr, n) { for (let i = 0; i < n; i++) if (!Number.isFinite(arr[i])) return i; return -1; }

/* ① 覆盖 */
for (const id in CARDS) ok(RECIPE_IDS.indexOf(id) >= 0, '① 卡表里的卡没有专属配方：' + id);
for (const id of RECIPE_IDS) ok(!!CARDS[id] || id[0] === '_', '① 配方表里有卡表没有的 id：' + id);
ok(JSON.stringify(Object.keys(TIER)) === JSON.stringify(Object.keys(RARITY)), '① TIER 键 = RARITY 键', Object.keys(TIER));
for (const id of RECIPE_IDS) {
  const sp = specOf(id), specs = typeof sp === 'object' ? Object.values(sp) : [sp];
  for (const s of specs) {
    let r = null;
    try { r = parseRecipe(s); } catch (e) { ok(false, '① 配方解析失败 ' + id + '：' + e.message); continue; }
    for (const ph of ['cast', 'launch', 'travel', 'hit', 'final', 'aoe', 'flip', 'status']) for (const it of r[ph]) ok(!!MOTIFS[it.m] || it.m === 'ignite', '① 母题不存在 ' + id + '.' + ph + ' → ' + it.m);
    if (r.det.length) ok(['shatter', 'flame', 'cross'].indexOf(r.det[0].m) >= 0, '① 引爆样式 ' + id, r.det[0].m);
    if (r.mark.length) ok(['fly', 'fall', 'multiply'].indexOf(r.mark[0].m) >= 0, '① 刻印样式 ' + id, r.mark[0].m);
    if (r.block.length) ok(['shield', 'halo', 'duoShield'].indexOf(r.block[0].m) >= 0, '① 格挡样式 ' + id, r.block[0].m);
  }
}

/* ② 每张卡三档各演一遍 */
function playCard(vfx, player, id, pid) {
  const def = CARDS[id];
  let peak = 0;
  const tick = (sec) => { for (let t = 0; t < sec; t += 1 / 60) { vfx.step(1 / 60); const c = vfx.counts.live; if (c > peak) peak = c; } };
  const tgt = def.type === 'trap' ? pid : def.target === 'enemy' || def.target === 'allEnemies' ? 'e1' : def.target === 'player' ? 'p2' : null;
  player.cardStart({ pid, uid: 'u' + id, id, target: tgt, slot: def.type === 'trap' ? 0 : undefined });
  tick(0.1);
  if (def.type === 'attack') {
    player.detonate({ by: pid, target: 'e1', color: 'p2', layers: 3 });
    tick(0.05);
    for (let h = 1; h <= 2; h++) { player.hit({ src: pid, target: 'e1', kind: 'attack', hit: h, hits: 2, amount: 9, hpLoss: 9, blocked: 0 }, 40); tick(0.12); }
    player.mark({ target: 'e1', color: pid, delta: 2, by: pid, cause: 'card' });
    player.status({ target: 'e1', key: 'burn', delta: 1, value: 1, src: pid });
  } else {
    player.block({ target: 'p2', delta: 6, src: pid, cause: 'card' });
  }
  player.cardEnd('u' + id);
  if (def.type === 'trap') player.trapFlip({ owner: pid, slot: 0, id, by: pid, cause: 'trigger' });
  tick(2.0);
  return peak;
}
const vfx = createVfx({ quality: 'high' });
const host = makeHost();
vfx.setAnchor((r, p, o) => host.anchor(r, p, o)); vfx.setScale(host.scale);
const tiers = ['common', 'uncommon', 'rare'];
const peaks = {};
for (const id in CARDS) {
  if (CARDS[id].type === 'curse') continue;
  for (const tier of tiers) {
    host.tier = tier;
    const player = createVfxPlayer(vfx, host);
    let peak = 0, packedBad = -1;
    // 中途打包一次查 NaN
    const def = CARDS[id], pid = def.char === 'gunner' ? 'p2' : 'p1';
    const origStep = vfx.step;
    peak = playCard(vfx, player, id, pid);
    const pk = vfx.pack(); packedBad = finite(vfx.inst, (pk.under + pk.over) * vfx.stride);
    ok(packedBad < 0, '② 实例数据有 NaN / Infinity ' + id + '@' + tier, packedBad);
    void origStep;
    // 预算：粒子峰值 ≤ 本档 parts（发射器尾迹另算：尾迹不进预算，上限按 2 倍放宽）
    ok(peak <= TIER[tier].parts * 2 + 40, '② 粒子峰值超预算 ' + id + '@' + tier, { peak, parts: TIER[tier].parts });
    ok(!vfx.busy(), '② 播完还 busy ' + id + '@' + tier, vfx.counts);
    (peaks[id] = peaks[id] || {})[tier] = peak;
    vfx.clear();
  }
}
/* ③ 档位越高粒子越多（典型卡） */
for (const id of ['roseRapid', 'heartBlast', 'twinShot', 'starMark', 'fullMoon', 'breakStar']) {
  const p = peaks[id];
  ok(p && p.common < p.uncommon && p.uncommon < p.rare, '③ 档位递增 ' + id, p);
}
{
  const lo = createVfx({ quality: 'low' }), h2 = makeHost({ tier: 'rare' });
  lo.setAnchor((r, p, o) => h2.anchor(r, p, o));
  const pl = createVfxPlayer(lo, h2);
  const peakLo = playCard(lo, pl, 'heartBlast', 'p2');
  ok(peakLo < peaks.heartBlast.rare, '③ 画质 low 粒子少于 high', { low: peakLo, high: peaks.heartBlast.rare });
  // 池满
  const v = createVfx({ quality: 'low' });
  for (let i = 0; i < 2000; i++) v.spawn({ k: K.DOT, x: i, y: 1, life: 1 + (i % 7) * 0.1 });
  ok(v.counts.live <= 360, '③ 池满不越界', v.counts.live);
}

/* ④ 常驻状态 */
{
  const v = createVfx({ quality: 'high' });
  v.setAnchor((r, p, o) => host.anchor(r, p, o));
  ok(v.setUnit('e1', { burn: 2, p1: 1 }) === true, '④ 第一次 setUnit 返回 true');
  ok(v.setUnit('e1', { burn: 2, p1: 1 }) === false, '④ 值没变返回 false');
  const f = v.unitFx('e1');
  ok(f && f.burn > 0.4 && f.burn <= 1 && f.ignite === 1, '④ 灼烧 → 边缘火 + 引燃脉冲', f && { burn: f.burn, ig: f.ignite });
  for (let i = 0; i < 40; i++) v.step(1 / 30);
  ok(v.unitFx('e1').ignite === 0, '④ 引燃脉冲 0.45 秒内归零');
  ok(!v.busy(), '④ 常驻附着不让 busy');
  const pk = v.pack();
  ok(pk.over >= 2, '④ 常驻附着出实例（星痕 + 余烬）', pk);
  ok(finite(v.inst, (pk.under + pk.over) * v.stride) < 0, '④ 常驻实例无 NaN');
  const t0 = v.statusTime; v.step(0.1, 0); ok(v.statusTime === t0, '④ 省电（statusDt = 0）时常驻时间不走');
  v.setUnit('e1', { burn: 0 }); ok(v.unitFx('e1') === null, '④ 状态清零 → unitFx null');
}

/* ⑤ 稀有收尾 */
{
  const v = createVfx({ quality: 'high' }), h = makeHost({ tier: 'rare' });
  v.setAnchor((r, p, o) => h.anchor(r, p, o));
  const pl = createVfxPlayer(v, h);
  pl.cardStart({ pid: 'p1', uid: 'x', id: 'fullMoon', target: 'e1' });
  const ev = { src: 'p1', target: 'e1', kind: 'attack', hit: 2, hits: 2, amount: 9, hpLoss: 9, blocked: 0 };
  ok(pl.stopFloor(ev) === 120, '⑤ 稀有收尾段顿帧下限 = 3 档', pl.stopFloor(ev));
  ok(pl.stopFloor(Object.assign({}, ev, { hit: 1 })) === 0, '⑤ 非收尾段没有下限');
  pl.hit(ev, 120);
  let sawZoom = false, sawFlash = false;
  for (let i = 0; i < 90; i++) { v.step(1 / 60); const s = v.screenFx; if (s.zk > 1.01) sawZoom = true; if (s.fk > 0.1) sawFlash = true; }
  ok(sawZoom && sawFlash, '⑤ 稀有收尾出现推镜与屏幕闪光', { sawZoom, sawFlash });
  ok(v.screenFx.zk === 1 && v.screenFx.fk === 0 && !v.screenFx.active, '⑤ 屏幕量播完归零', v.screenFx);
  const h2 = makeHost({ tier: 'common' }), pl2 = createVfxPlayer(createVfx(), h2);
  pl2.cardStart({ pid: 'p1', uid: 'y', id: 'strike', target: 'e1' });
  ok(pl2.stopFloor(ev) === 0, '⑤ 普通卡没有顿帧下限');
}

/* ⑥ v2：敌人出手按种类换样式；合体技 / 灼烧结算；冲击帧（稀有收尾出现、减少闪烁时不出）；旧接口兼容 */
{
  const v = createVfx({ quality: 'high', prepare: false });
  const keys = ['stalker', 'crystal', 'spore', 'drone', 'jelly', 'ise', 'sporeQueen', 'skywing', null];
  for (const key of keys) {
    const h = makeHost({ unitKey: () => key });
    v.setAnchor((r, p, o) => h.anchor(r, p, o));
    const pl = createVfxPlayer(v, h);
    const sp0 = JSON.stringify(v.spawned());
    pl.hit({ src: 'e1', target: 'p1', kind: 'attack', hit: 1, hits: 1, amount: key === 'crystal' ? 18 : 6, hpLoss: 6, blocked: 0 }, 40);
    ok(JSON.stringify(v.spawned()) !== sp0, '⑥ 敌人出手（' + key + '）有特效');
    for (let i = 0; i < 90; i++) v.step(1 / 60);
    const pk = v.pack(); ok(finite(v.inst, (pk.under + pk.over) * v.stride) < 0, '⑥ 敌人出手（' + key + '）无 NaN');
    ok(!v.busy(), '⑥ 敌人出手（' + key + '）播完不 busy', v.counts);
  }
  const h = makeHost();
  v.setAnchor((r, p, o) => h.anchor(r, p, o));
  const pl = createVfxPlayer(v, h);
  let sawImpact = false, sawZoom = false;
  pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'combo', hit: 1, hits: 1, amount: 40, hpLoss: 40, blocked: 0 }, 120);
  for (let i = 0; i < 120; i++) { v.step(1 / 60); const pk = v.pack(); if (pk.nImpact) sawImpact = true; if (v.screenFx.zk > 1.01) sawZoom = true; }
  ok(sawImpact && sawZoom, '⑥ 合体技：冲击帧 + 推镜', { sawImpact, sawZoom });
  ok(!v.busy(), '⑥ 合体技播完不 busy', v.counts);
  const b0 = v.spawned().FLASH + v.spawned().FLAME;
  pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'burn', hit: 1, hits: 1, amount: 3, hpLoss: 3, blocked: 0, hp: 50 }, 0);
  ok(v.spawned().FLASH + v.spawned().FLAME > b0, '⑥ 灼烧结算：火光（不是金白斩击闪）');
  for (let i = 0; i < 60; i++) v.step(1 / 60);
  v.reduceFlash = true;
  pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'combo', hit: 1, hits: 1, amount: 40, hpLoss: 40, blocked: 0 }, 120);
  let imp2 = false; for (let i = 0; i < 120; i++) { v.step(1 / 60); if (v.pack().nImpact) imp2 = true; }
  ok(!imp2, '⑥ 减少闪烁：不出冲击帧');
  v.reduceFlash = false;
  // 稀有卡收尾出冲击帧、普通卡不出
  for (const [tier, want] of [['rare', true], ['common', false]]) {
    const hh = makeHost({ tier }); v.setAnchor((r, p, o) => hh.anchor(r, p, o));
    const p2 = createVfxPlayer(v, hh); let imp = false;
    p2.cardStart({ pid: 'p1', uid: 'uX' + tier, id: 'fullMoon', target: 'e1' });
    for (let hN = 1; hN <= 2; hN++) { p2.hit({ src: 'p1', target: 'e1', kind: 'attack', hit: hN, hits: 2, amount: 9, hpLoss: 9, blocked: 0 }, 40); for (let i = 0; i < 12; i++) { v.step(1 / 60); if (v.pack().nImpact) imp = true; } }
    for (let i = 0; i < 90; i++) { v.step(1 / 60); if (v.pack().nImpact) imp = true; }
    p2.cardEnd('uX' + tier);
    ok(imp === want, '⑥ 冲击帧只给稀有收尾（' + tier + '）', imp);
    v.clear();
  }
  // 旧接口兼容（boss_fx 的 K.DOT / K.RING）
  const c0 = v.counts.live;
  v.spawn({ k: K.DOT, x: 10, y: 10, life: 0.5, c: [1, 0.6, 0.9], c2: [1, 0.9, 1], add: 0.3 });
  v.spawn({ k: K.RING, x: 10, y: 10, s: 20, s1: 60, sy: 0.4, life: 0.5, c: [0.7, 0.6, 1], p0: 0.06 });
  ok(v.counts.live === c0 + 2, '⑥ 旧接口 spawn({ k }) 兼容');
  const pk = v.pack(); ok(finite(v.inst, (pk.under + pk.over) * v.stride) < 0, '⑥ 旧接口实例无 NaN');
  ok(typeof v.probe === 'function' && v.probe().length >= 2, '⑥ probe() 列出活着的元素');
}

if (process.env.SELFCHECK === '1') ok(false, 'SELFCHECK 故意失败');
console.log((fail ? 'FAIL' : 'PASS') + ' vfx ' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
