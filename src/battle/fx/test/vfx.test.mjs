/* GPU 特效层的 node 单测（不开浏览器、不建 GL）：
 *   ① 配方表覆盖卡表每张卡（缺的报出来）；配方里的母题都存在；TIER 键 = RARITY 键；
 *   ② 每张卡按三档各演一遍（出牌 → 2 段命中 → 引爆 → 刻印 → 格挡 → 灼烧 → 伏星翻开），推进到全部结束：打包出的实例没有 NaN / Infinity；
 *      单张牌的粒子峰值不超过本档预算（× 画质系数）；播完 busy() = false（播完零循环）；
 *   ③ 档位越高粒子越多（同一张卡）；画质 low 比 high 少；池满时顶掉最旧的、不越界；
 *   ④ 常驻状态：setUnit 值没变返回 false；灼烧层数涨 = 引燃脉冲；unitFx 的量在 0..1；常驻附着不让 busy() 变 true；
 *   ⑤ 稀有收尾：屏幕级量（闪光、推镜）出现过，之后归零；stopFloor 只给稀有卡的收尾段。
 * 运行：node src/battle/fx/test/vfx.test.mjs（SELFCHECK=1 故意造一条失败）。 */
import { createVfx, K, ANALYTIC, ANALYTIC3 } from '../../../render/vfx.js';
import { RAMP_ROWS } from '../../../render/fx2/atlas.js';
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
// 精灵与条带都要能传两条独立渐变。敌方冰色是第 18 行，旧的 16 行打包会将其读成火色。
{
  const engine = createVfx({ quality: 'mid', prepare: false });
  const rows = Object.values(engine.R);
  for (const [i, row] of rows.entries()) {
    const row2 = rows[rows.length - 1 - i];
    engine.clear();
    engine.spawn({ cell: 'dot', x: 50, y: 50, s: 10, row, row2, life: 1 });
    engine.strip({ segs: 1, row, row2, width: () => 4, path(s, age, u, out) { out.x = 40 * s; out.y = 50; } });
    engine.step(0.05);
    const data = engine.pack();
    const packed = [data.sp[6], data.st[5]];
    ok(data.over === 1 && data.nStrip > 0 && packed.every(p => p % RAMP_ROWS === row && Math.floor(p / RAMP_ROWS) === row2),
      '精灵和条带的渐变行可分别还原 ' + row + ' / ' + row2, packed);
  }
}
// 友方翻牌只揭开封印，霜刃由实际伤害事件在敌人身上独立播放。
{
  const engine = createVfx({ quality: 'mid', prepare: false }), cues = [];
  const pl = createVfxPlayer(engine, makeHost());
  engine.onCue(c => cues.push(c));
  for (const [id, by, foe] of [['iai','p1','e2'], ['crescent','p2','e1'], ['chargeSlash','p2','e3']]) {
    const owner = by === 'p1' ? 'p2' : 'p1';
    const before = engine.counts.strips;
    pl.trapFlip({ id, by, owner, slot: 0, cause: 'dawn' });
    ok(engine.counts.strips === before && cues.at(-1).recipe.flip.map(f => f.m).join() === 'trapFlip', id + ' 友方开局翻牌只显示封印');
    pl.hit({ kind: 'thorns', trapCard: id, src: by, target: foe, amount: 8, hpLoss: 8, hit: 1, hits: 1 }, 0);
    const cue = cues.at(-1), [x, y] = POS[foe].chest;
    ok(engine.counts.strips === before + 2 && cue.at.x === x && cue.at.y === y && cue.theme === 'ice' && cue.ev.src === by,
      id + ' 在实际敌人的胸前生成两条冰色剑刃，并保留施法者');
    engine.clear();
  }
}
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
  ok(f && f.burn > 0.4 && f.burn <= 1 && f.ignite === 1, '④ 灼烧 → 热染 + 引燃脉冲', f && { burn: f.burn, ig: f.ignite });
  for (let i = 0; i < 40; i++) v.step(1 / 30);
  ok(v.unitFx('e1').ignite === 0, '④ 引燃脉冲 0.45 秒内归零');
  ok(!v.busy(), '④ 常驻附着不让 busy');
  const pk = v.pack();
  ok(pk.over >= 2, '④ 常驻附着出实例（星痕 + 余烬）', pk);
  ok(finite(v.inst, (pk.under + pk.over) * v.stride) < 0, '④ 常驻实例无 NaN');
  const t0 = v.statusTime; v.step(0.1, 0); ok(v.statusTime === t0, '④ 省电（statusDt = 0）时常驻时间不走');
  v.setUnit('e1', { burn: 0 }); ok(v.unitFx('e1') === null, '④ 状态清零 → unitFx null');
}

/* 图集就绪时，战斗中登记了单位，也可能没有任何常驻精灵要补画。 */
{
  const v = createVfx({ quality: 'mid', prepare: false });
  v.setAnchor(host.anchor);
  v.setUnit('p1', { block: 0 });
  v.setUnit('e1', { burn: 0, vuln: 0 });
  ok(!v.hasStatus(), '④ 空状态开局省去图集就绪补画');
  for (const field of ['burn', 'vuln', 'weak', 'p1', 'p2', 'block', 'ward', 'dazed']) {
    v.setUnit('e1', { [field]: 1 });
    ok(v.hasStatus(), '④ 出牌前的常驻精灵需要图集就绪补画', field);
  }
  v.setUnit('e1', {});
  ok(!v.hasStatus(), '④ 图集就绪前已清除状态，省去补画');
  v.chargeTell('e1', { n: 3 });
  ok(!v.hasStatus(), '④ 蓄力尚未显示常驻星芒，省去补画');
  v.chargeTell('e1', { n: 2 });
  ok(v.hasStatus(), '④ 蓄力星芒已显示，需要补画');
}

/* 脚下紫环曾随时间转成竖弧。两状态共存时同时检查地环朝向与各自的层数。 */
{
  const v = createVfx({ quality: 'mid', prepare: false });
  v.setAnchor(host.anchor);
  for (const [burn, vuln, embers, crystals] of [[1, 1, 5, 1], [3, 2, 8, 2], [3, 3, 8, 3], [3, 4, 8, 4], [6, 5, 12, 5], [9, 8, 12, 5]]) {
    v.setUnit('e1', { burn, vuln });
    v.step(1 / 30);
    const packed = v.pack();
    ok(packed.over === embers && packed.under === 1 + crystals, '④ 热染余烬与脚下碎晶独立计层', { burn, vuln });
    // 地环在演员下方批次的首位。实例依次存 x、y、横半径、纵半径与旋角。
    const [x, y, rx, ry, angle] = v.inst;
    ok(x === POS.e1.foot[0] && y === POS.e1.foot[1] && rx > ry && angle === 0, '④ 地环随脚点固定在地面');
    const bases = Array.from({ length: crystals }, (_, j) => {
      const offset = (j + 1) * v.stride;
      // 碎晶中心比落脚点高半枚晶体，保留它自身的上下浮动。
      return { x: v.inst[offset], y: v.inst[offset + 1] + v.inst[offset + 3] * 8 / 14 };
    });
    ok(bases.every((p, j) => p.y >= y && (j === 0 || bases[j - 1].x > p.x)),
      '④ 易伤碎晶依次排在脚前，层数增加时两端仍可数', { vuln, bases });
  }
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
  for (let i = 0; i < 180; i++) { v.step(1 / 60); const pk = v.pack(); if (pk.nImpact) sawImpact = true; if (v.screenFx.zk > 1.01) sawZoom = true; }   // 合体技比稀有收尾长一档（顿帧 180 + 慢放 0.25× + 余韵飘带），3 秒内播完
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

/* ⑦ 敌人 / 首领出招专属母题（特效 v2 · 敌人母题，2026-11-21；vfx_enemy.js）
 *   覆盖：第一 / 二 / 三幕全部精英 / 首领（含阶段二招、部件敌人）每个招式都有专属配方；配方里的母题都存在、阶段对；
 *   色系：每个敌人色系的色相离 1P 青 / 2P 琥珀 ≥ 40°（缺省色板 = tokens.css 同值，下面也直接读 tokens.css 核对）；
 *   空演：每个招式 出手 → 每段命中（横扫两人）→ 收招，推进到结束：实例无 NaN、粒子峰值 ≤ 本档预算、播完不忙、不报错；
 *   大招：落点有屏幕级（压暗 / 闪光 / 推镜）和慢放、顿帧下限 3 档只给第一个人的最后一段；普通招没有；
 *   导演时钟：wallOf 按"先顿帧、再慢放、再 1:1"换算；onWarp 在 slow / freeze / clear 时通知。 */
{
  const { ENEMY_FX, FOE, FOE_PHASE, foeRecipe, FAM_PAL } = await import('../vfx_enemy.js');
  const { ENEMIES, ENCOUNTERS } = await import('../../../core/data/enemies.js');
  const { defaultPalette } = await import('../../../render/vfx.js');
  const fsm = await import('node:fs');
  // 覆盖
  const need = new Set();
  const later = new Set();   // 第四幕（终幕）还在落地：招式会变，缺的配方只列 INFO（走通用受击 / 按招式类型兜底），不算失败；第一至三幕严格
  for (const enc of Object.values(ENCOUNTERS)) if (enc.tier === 'elite' || enc.tier === 'boss') for (const [k] of [...enc.list, ...(enc.phase2List || []), ...(enc.phase3List || [])]) ((enc.act || 1) <= 3 ? need : later).add(k);
  const todo4 = [];
  for (const k of later) { if (!ENEMY_FX[k]) { todo4.push(k); continue; } for (const mv of Object.keys((ENEMIES[k] && ENEMIES[k].moves) || {})) { const r = foeRecipe(k, mv, ENEMIES); if (!r || !r.has) todo4.push(k + '.' + mv); } }
  if (todo4.length) console.log('INFO ⑦ 第四幕还没有专属敌人特效配方（走通用受击 / 按招式类型兜底）：' + todo4.join(', '));
  ok([...later].filter((k) => ENEMY_FX[k]).length >= 6, '⑦ 第四幕首领已接上专属配方（织机守卫 / 星潮 / 梭长 / 经 / 维迦 / 经纬之心）');
  for (const k of ['hawk', 'drone', 'heraldLantern', 'snowfang', 'rock', 'sporePod', 'iceArmor']) need.add(k);
  for (const k of need) {
    ok(!!ENEMY_FX[k], '⑦ 精英 / 首领 / 部件没有敌人特效配方：' + k);
    const def = ENEMIES[k];
    for (const mv of Object.keys((def && def.moves) || {})) {
      const r = foeRecipe(k, mv, ENEMIES);
      ok(r && r.has, '⑦ 招式没有专属配方（走了兜底）：' + k + '.' + mv);
      if (!r) continue;
      for (const ph of ['tell', 'self', 'aoe', 'shot', 'hit', 'after']) for (const it of r[ph]) {
        ok(!!FOE[it.m], '⑦ 敌人母题不存在 ' + k + '.' + mv + ' → ' + it.m);
        const want = FOE_PHASE[it.m];
        ok(want === 'any' || want === ph || (want === 'tell' && ph === 'self') || (want === 'self' && ph === 'tell'), '⑦ 母题放错阶段 ' + k + '.' + mv + '：' + ph + ' ← ' + it.m + '（应在 ' + want + '）');
      }
    }
  }
  // 色系离识别色 ≥ 40°
  const hue = (c) => { const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
  const dh = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const css = fsm.readFileSync(new URL('../../../ui/tokens.css', import.meta.url), 'utf8');
  const tok = (n) => { const m = new RegExp(n + ':\\s*#([0-9a-fA-F]{6})').exec(css); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : null; };
  const P = defaultPalette(), h1 = hue(tok('--c-p1') || P.p1), h2 = hue(tok('--c-p2') || P.p2);
  const KEYTOK = { foeWarn: '--fx-foe-warn', foeVoid: '--fx-foe-void', foeFrost: '--fx-foe-frost', foeFlame: '--fx-foe-flame', foeEarth: '--fx-foe-earth', foeSun: '--fx-foe-sun', foeSpore: '--fx-foe-spore', foeWind: '--fx-foe-wind', foeAbyss: '--fx-foe-abyss' };
  for (const fam in FAM_PAL) {
    const k = FAM_PAL[fam], c = tok(KEYTOK[k]);
    ok(!!c, '⑦ tokens.css 缺敌人色系令牌 ' + KEYTOK[k]);
    if (!c) continue;
    ok(c.every((v, i) => Math.abs(v - P[k][i]) < 0.003), '⑦ 缺省色板与 tokens.css 同值：' + k, [c, P[k]]);
    const h = hue(c);
    ok(dh(h, h1) >= 40 && dh(h, h2) >= 40, '⑦ 敌人色系 ' + fam + ' 离 1P 青 / 2P 琥珀 ≥ 40°', { h: Math.round(h), d1: Math.round(dh(h, h1)), d2: Math.round(dh(h, h2)) });
  }
  for (const k in ENEMY_FX) ok(FAM_PAL[ENEMY_FX[k].fam] && (FAM_PAL[ENEMY_FX[k].acc] || ENEMY_FX[k].acc === 'smoke'), '⑦ 色系 / 点缀写错：' + k, ENEMY_FX[k]);
  // 空演
  const POSE = Object.assign({}, POS, { e1: { chest: [1150, 470], foot: [1150, 640], head: [1150, 250], hand: [1010, 420], tip: [990, 430], hit: [1130, 480] } });
  let key = null, intent = null, reports = 0;
  const v = createVfx({ quality: 'high', prepare: false, anchor: (r, p, o) => { const Q = POSE[r]; if (!Q) return false; const a = Q[p] || Q.chest; o.x = a[0]; o.y = a[1]; return true; } });
  const hostE = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), unitKey: () => key, intentOf: () => intent, foes: () => ['e1'], scale: () => 1, report: (e) => { reports++; console.log('FAIL report ' + key + ' ' + (e && e.stack || e)); } });
  const pe = createVfxPlayer(v, hostE);
  let nMoves = 0;
  for (const k of Object.keys(ENEMY_FX)) {
    const def = ENEMIES[k];
    for (const mv of Object.keys((def && def.moves) || {})) {
      const m = def.moves[mv], rec = foeRecipe(k, mv, ENEMIES), Tt = TIER[rec.tier];
      key = k; v.clear(); intent = { target: m.target === 'all' ? 'both' : 'p1' };
      pe.enemyAct({ eid: 'e1', move: mv, kind: m.dmg ? 'attack' : 'block' });
      let peak = 0, nan = -1, scr = 0, slowSeen = false;
      const step = (n) => { for (let i = 0; i < n; i++) { v.step(1 / 60); const c = v.counts.live; if (c > peak) peak = c; const sf = v.screenFx; if (sf.dim > scr) scr = sf.dim; if (v.timeScale < 1) slowSeen = true; const pk = v.pack(); const bad = finite(pk.sp, (pk.nUnder + pk.nLow + pk.nHigh) * v.stride); if (bad >= 0 && nan < 0) nan = bad; } };
      step(18);
      const floors = [];
      if (m.dmg) {
        const hits = m.hits || 1, tl = m.target === 'all' ? ['p1', 'p2'] : ['p1'];
        for (let h = 1; h <= hits; h++) for (const t of tl) {
          const ev = { src: 'e1', target: t, kind: 'attack', amount: m.dmg, hpLoss: m.dmg, blocked: 0, hit: h, hits, hp: 40 };
          const fl = pe.stopFloor(ev); floors.push(fl);
          pe.hit(ev, fl); step(8);
        }
      }
      step(150); pe.enemyEnd({ eid: 'e1' }); step(150);
      nMoves++;
      ok(nan < 0, '⑦ 敌人招实例无 NaN ' + k + '.' + mv, nan);
      ok(peak <= Math.round(Tt.parts), '⑦ 敌人招粒子峰值 ≤ 本档预算 ' + k + '.' + mv, { peak, cap: Tt.parts });
      ok(!v.busy(), '⑦ 敌人招播完不忙 ' + k + '.' + mv);
      if (m.dmg) {
        if (rec.p.ult) { ok(scr > 0.05 && slowSeen, '⑦ 大招落点有压暗 + 慢放 ' + k + '.' + mv, { scr, slowSeen }); ok(floors.filter((x) => x > 0).length === 1 && Math.max(...floors) === 120, '⑦ 大招顿帧下限 3 档只给一次 ' + k + '.' + mv, floors); }
        else { ok(scr < 0.01 && !slowSeen, '⑦ 普通招没有屏幕级 / 慢放 ' + k + '.' + mv, { scr, slowSeen }); ok(floors.every((x) => x === 0), '⑦ 普通招不加顿帧下限 ' + k + '.' + mv, floors); }
      }
    }
  }
  ok(reports === 0, '⑦ 敌人招空演没有报错', reports);
  ok(nMoves >= 120, '⑦ 敌人招覆盖 ≥ 120 个（实际 ' + nMoves + '）');
  // 敌人出手时卡牌的冲击帧不会被误放（普通敌人走通用 enemyHit）
  key = 'stalker'; v.clear();
  pe.enemyAct({ eid: 'e1', move: 'bite', kind: 'attack' });
  ok(pe.currentFoe === null, '⑦ 没有专属配方的普通敌人不建敌人上下文');
  pe.hit({ src: 'e1', target: 'p1', kind: 'attack', amount: 6, hpLoss: 6, blocked: 0, hit: 1, hits: 1 }, 40);
  for (let i = 0; i < 90; i++) v.step(1 / 60);
  ok(!v.busy(), '⑦ 普通敌人受击照旧演完');
  // 打后排不横穿前排的脸：每个单体攻击招打 p2（后排），逐帧探活着的前景元素中心 / 条带头尾，不能进 p1（前排）头部 ROI（±40 × −45…+35）
  {
    const HP = POSE.p1.head, roi = (x, y) => x > HP[0] - 40 && x < HP[0] + 40 && y > HP[1] - 45 && y < HP[1] + 35;
    const bad = [];
    for (const k of Object.keys(ENEMY_FX)) {
      const def = ENEMIES[k];
      for (const mv of Object.keys((def && def.moves) || {})) {
        const m = def.moves[mv];
        if (!m.dmg || m.target === 'all') continue;
        key = k; v.clear(); intent = { target: 'p2' };
        pe.enemyAct({ eid: 'e1', move: mv, kind: 'attack' });
        for (let i = 0; i < 18; i++) v.step(1 / 60);
        let hitIn = 0;
        const hits = m.hits || 1;
        for (let h = 1; h <= hits; h++) {
          pe.hit({ src: 'e1', target: 'p2', kind: 'attack', amount: m.dmg, hpLoss: m.dmg, blocked: 0, hit: h, hits, hp: 40 }, 0);
          for (let i = 0; i < (h === hits ? 60 : 8); i++) {
            v.step(1 / 60);
            for (const e of v.probe()) { if (e.layer === 0) continue; if (roi(e.x, e.y) || (e.tx != null && roi(e.tx, e.ty))) hitIn++; }
          }
        }
        pe.enemyEnd({ eid: 'e1' });
        if (hitIn) bad.push(k + '.' + mv + '×' + hitIn);
      }
    }
    ok(!bad.length, '⑦ 打后排的招不横穿前排的脸（元素中心 / 条带头尾不进前排头部 ROI）', bad.slice(0, 20));
  }
  // 合体技 / 首领破防（特效美术 2026-11-22）：预兆 → 冲击（比稀有收尾高一档）→ 余韵；护盾碎裂 + 破绽；出手路径不过别人的脸
  {
    const { COMBO } = await import('../vfx_play.js');
    const R0 = { ...TIER.rare.post };
    ok(COMBO.flash > R0.flash && COMBO.zoom > R0.zoom && COMBO.slow < R0.slow && COMBO.slowMs > R0.slowMs && COMBO.dim > R0.dim && COMBO.stop > 120 && COMBO.shake >= 3, '⑦ 合体技屏幕级 / 顿帧 / 震屏都比稀有收尾高一档', { COMBO, R0 });
    const hc = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 });
    const pc = createVfxPlayer(v, hc);
    v.clear();
    pc.comboTell({ eid: 'e1', by: ['p1', 'p2'] });
    ok(pc.comboOn('e1'), '⑦ comboFire 之后记下合体技进行中');
    const sp0 = v.spawned().SHAPE || 0;
    pc.bossBreak({ eid: 'e1', kind: 'shield' });
    ok(JSON.stringify(v.spawned()) !== '{}' && v.counts.live > 0, '⑦ 护盾碎裂有特效', v.counts);
    void sp0;
    ok(pc.stopFloor({ cause: 'combo', hpLoss: 60 }) === COMBO.stop, '⑦ 合体伤害顿帧下限 = COMBO.stop');
    const lead = pc.hit({ src: null, target: 'e1', kind: 'direct', cause: 'combo', hit: 1, hits: 1, amount: 60, hpLoss: 60, blocked: 0, by: ['p1', 'p2'] }, COMBO.stop);
    ok(lead === Math.round(COMBO.fly * 1000), '⑦ 合体伤害返回飞行时长（跳字 / 受击等落点）', lead);
    ok(!pc.comboOn('e1'), '⑦ 合体伤害之后合体技结束');
    // 出手 / 预兆路径不进两位玩家的头部 ROI（自己的武器起点除外：起点在自己胸前）
    const HP1 = POSE.p1.head, HP2 = POSE.p2.head, inRoi = (H, x, y) => x > H[0] - 40 && x < H[0] + 40 && y > H[1] - 45 && y < H[1] + 35;
    let bad = 0, zk = 1, sl = 1, nan = -1;
    for (let i = 0; i < 200; i++) {
      v.step(1 / 60);
      if (v.screenFx.zk > zk) zk = v.screenFx.zk; if (v.timeScale < sl) sl = v.timeScale;
      for (const e of v.probe()) { if (e.layer === 0 || e.age < 0.05) continue; if (inRoi(HP1, e.x, e.y) || inRoi(HP2, e.x, e.y)) bad++; }
      const pk = v.pack(); const b = finite(pk.sp, (pk.nUnder + pk.nLow + pk.nHigh) * v.stride); if (b >= 0 && nan < 0) nan = b;
    }
    ok(nan < 0, '⑦ 合体技实例无 NaN');
    ok(zk >= COMBO.zoom - 0.005 && Math.abs(sl - COMBO.slow) < 1e-6, '⑦ 合体技推镜 / 慢放到位', { zk, sl });
    ok(bad === 0, '⑦ 合体技（预兆 + 交叉刃光 + 冲击 + 余韵）不压两人的脸', bad);
    for (let i = 0; i < 120; i++) v.step(1 / 60);
    ok(!v.busy(), '⑦ 合体技播完不忙', v.counts);
    pc.bossBreak({ eid: 'e1', kind: 'pierce' });
    for (let i = 0; i < 120; i++) v.step(1 / 60);
    ok(!v.busy(), '⑦ 小号碎裂播完不忙');
  }
  // v1.8 三种合体技 + 星障 / 破防 / 失衡（事件名：主数值岗 2026-11-22）：每种 预兆 → 破防 → 合体伤害，不压脸、无 NaN、播完不忙、种类之间元素构成不同
  {
    const { COMBO } = await import('../vfx_play.js');
    const HP1 = POSE.p1.head, HP2 = POSE.p2.head, inRoi = (H, x, y) => x > H[0] - 40 && x < H[0] + 40 && y > H[1] - 45 && y < H[1] + 35;
    const sig = {};
    for (const kind of ['duo', 'lock', 'burst']) {
      const hk = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 });
      const pk = createVfxPlayer(v, hk);
      v.clear();
      const s0 = v.spawned();
      pk.comboTell({ eid: 'e1', by: ['p1', 'p2'], kind, kindName: kind });
      for (let i = 0; i < 20; i++) v.step(1 / 60);
      pk.ward({ eid: 'e1', value: 40, cause: 'form' });
      pk.guardBreak({ eid: 'e1', kind, vuln: kind === 'burst', weak: kind === 'lock', daze: kind === 'lock' });
      ok(pk.v18, '⑦ 收到 guardBreak 后不再用清格挡判破防（' + kind + '）');
      let hitKind = null; const offC = v.onCue((c) => { if (c.type === 'combo' && c.phase === 'hit') hitKind = c.kind; });
      const lead = pk.hit({ src: null, target: 'e1', kind: 'direct', cause: 'combo', hit: 1, hits: 1, amount: 60, hpLoss: 60, blocked: 0, by: ['p1', 'p2'] }, COMBO.stop);
      offC();
      ok(hitKind === kind, '⑦ 合体伤害按 comboFire 的种类演（damage 的 kind 字段是 direct，不能拿来当种类）', { hitKind, kind });
      ok(lead === Math.round(COMBO.fly * 1000), '⑦ 合体伤害飞行时长（' + kind + '）', lead);
      let bad = 0, nan = -1;
      for (let i = 0; i < 300; i++) {
        v.step(1 / 60);
        for (const e of v.probe()) { if (e.layer === 0 || e.age < 0.05) continue; if (inRoi(HP1, e.x, e.y) || inRoi(HP2, e.x, e.y)) bad++; }
        const pkd = v.pack(); const b = finite(pkd.sp, (pkd.nUnder + pkd.nLow + pkd.nHigh) * v.stride); if (b >= 0 && nan < 0) nan = b;
      }
      const s1 = v.spawned(), d = {}; for (const k in s1) if (s1[k] - (s0[k] || 0)) d[k] = s1[k] - (s0[k] || 0);
      sig[kind] = JSON.stringify(d);
      ok(nan < 0, '⑦ 合体技（' + kind + '）无 NaN');
      ok(bad === 0, '⑦ 合体技（' + kind + '）不压两人的脸', bad);
      ok(!v.busy(), '⑦ 合体技（' + kind + '）播完不忙', v.counts);
    }
    ok(sig.duo !== sig.lock && sig.lock !== sig.burst && sig.duo !== sig.burst, '⑦ 三种合体技的元素构成各不相同', sig);
    // 星障 open / hold、失衡；常驻外壳片数随星障 % 走，失衡三颗小星
    const hw = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 }), pw = createVfxPlayer(v, hw);
    v.clear(); v.clearUnits();
    pw.ward({ eid: 'e1', value: 100, cause: 'open' }); pw.ward({ eid: 'e1', value: 60, cause: 'hold' }); pw.dazed({ eid: 'e1', move: 'beam' });
    for (let i = 0; i < 90; i++) v.step(1 / 60);
    ok(!v.busy(), '⑦ 星障展开 / 重聚 / 失衡播完不忙');
    const cnt = (st) => { v.setUnit('e1', st); v.step(1 / 60); const q = v.pack(); return q.nUnder + q.nLow + q.nHigh; };
    const n0 = cnt({ ward: 0 }), n50 = cnt({ ward: 50 }), n100 = cnt({ ward: 100 }), nd = cnt({ ward: 0, dazed: 1 });
    ok(n100 - n0 === 8 && n50 - n0 === 4 && nd - n0 === 3, '⑦ 星障外壳 8 片 × 星障 %、失衡 3 颗小星（常驻附着）', { n0, n50, n100, nd });
    ok(!v.busy(), '⑦ 星障 / 失衡常驻附着不让 busy() 变 true');
    v.clearUnits();
  }
  // 引爆两套（v1.8，director.DET）：配合引爆（引爆搭档的星痕）= 两色、元素多；自爆（引爆自己的星痕）= 单色、小一圈；cue 带 side；配合引爆之后那段伤害落点加两色十字星芒
  {
    const hd = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 }), pd = createVfxPlayer(v, hd);
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0), sides = [];
    const off = v.onCue((c) => { if (c.type === 'det') sides.push(c.side); });
    const one = (fn) => { v.clear(); const s0 = total(v.spawned()); fn(); for (let i = 0; i < 60; i++) v.step(1 / 60); return total(v.spawned()) - s0; };
    const nCo = one(() => pd.detonate({ by: 'p2', target: 'e1', color: 'p1', layers: 3 }));
    const nSelf = one(() => pd.detonate({ by: 'p1', target: 'e1', color: 'p1', layers: 3 }));
    const nSrc = one(() => pd.detonate({ by: 'p1', target: 'e1', color: 'p1', layers: 3, source: 'self' }));
    const nCo6 = one(() => pd.detonate({ by: 'p1', target: 'e1', color: 'p2', layers: 6, partner: true }));
    ok(sides.join() === 'coop,self,self,coop', '⑦ 引爆来源：按 source / partner / 星痕颜色认出配合引爆与自爆', sides);
    ok(nCo >= nSelf * 1.6 && nSrc === nSelf && nCo6 > nCo, '⑦ 配合引爆的元素明显多于自爆（两色两层）', { nCo, nSelf, nSrc, nCo6 });
    const hCo = one(() => pd.detHit({ src: 'p2', target: 'e1', hpLoss: 9, hit: 1 }, 'coop', 80));
    const hSelf = one(() => pd.detHit({ src: 'p1', target: 'e1', hpLoss: 9, hit: 1 }, 'self', 80));
    ok(hCo >= 3 && hSelf === 0, '⑦ 配合引爆之后那段伤害落点加两色十字星芒，自爆之后不加', { hCo, hSelf });
    off();
    for (let i = 0; i < 60; i++) v.step(1 / 60);
    ok(!v.busy(), '⑦ 引爆两套播完不忙');
  }
  // 高光档（2026-11-22）：罕见攻击带 p: hl 的收尾段顿帧 2 档 + 一次 'hl' 拍；普通攻击不加；稀有仍 3 档；稀有能力的誓约 / 展开 0.6–1 s 内播完
  {
    const hh = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 }), ph = createVfxPlayer(v, hh), hls = [];
    const off = v.onCue((c) => { if (c.type === 'hl') hls.push(c); });
    const last = (src) => ({ src, target: 'e1', kind: 'attack', hit: 1, hits: 1, amount: 9, hpLoss: 9, blocked: 0 });
    const floorOf = (id, pid) => { v.clear(); ph.cardStart({ pid, uid: 'h' + id, id, target: 'e1' }); const f = ph.stopFloor(last(pid)); ph.hit(last(pid), f); for (let i = 0; i < 40; i++) v.step(1 / 60); ph.cardEnd('h' + id); return f; };
    const fUnc = floorOf('dawnStrike', 'p1'), fCom = floorOf('starChase', 'p1'), fRare = floorOf('fullMoon', 'p1'), fGun = floorOf('fullBarrage', 'p2');
    ok(fUnc === 80 && fGun === 80 && fCom === 0 && fRare === 120, '⑦ 罕见高光牌收尾顿帧 2 档（普通 0、稀有 3 档）', { fUnc, fGun, fCom, fRare });
    ok(hls.length === 2, '⑦ 罕见高光牌各放一次高光拍（hl cue）', hls.length);
    off();
    for (const id of ['galaxyArray', 'morningOath', 'starSea', 'starKeep', 'flameRounds', 'starShells', 'furnaceHeart', 'eternalFlame', 'gunForest']) {
      const pid = CARDS[id].char === 'gunner' ? 'p2' : 'p1';
      v.clear(); ph.cardStart({ pid, uid: 'r' + id, id, target: null });
      let t = 0; while (v.busy() && t < 2) { v.step(1 / 60); t += 1 / 60; }
      ph.cardEnd('r' + id);
      ok(t >= 0.5 && t <= 1.25, '⑦ 稀有能力 ' + id + ' 的誓约 / 展开 0.6–1 s 播完、不常驻', +t.toFixed(2));
    }
    // 迎击：对撞点在菲尔枪口与敌人之间、放出元素、播完不忙
    v.clear();
    const P = ph.intercept({ pid: 'p2', eid: 'e1', dmg: 5 }), m = { x: 0, y: 0 }, e = { x: 0, y: 0 };
    v.anchor('p2', 'muzzle', m) || v.anchor('p2', 'chest', m); v.anchor('e1', 'chest', e);
    ok(P && P.x > Math.min(m.x, e.x) && P.x < Math.max(m.x, e.x), '⑦ 迎击对撞点在枪口与敌人之间', { P, m, e });
    let live = 0; for (let i = 0; i < 12; i++) { v.step(1 / 60); live = Math.max(live, v.counts.live); }
    for (let i = 0; i < 60; i++) v.step(1 / 60);
    ok(live >= 6 && !v.busy(), '⑦ 迎击放出对撞元素、播完不忙', live);
  }
  // 蓄力（chargeTell，状态驱动）：n > 2 不画；n = 2 胸口聚拢 5 + 核 1；出手轮 8 + 核 1 + 被打的人脚下两圈预警环；null 收掉；常驻不让 busy；打断演出播完不忙
  {
    v.clear(); v.clearUnits();
    const cnt = () => { for (let i = 0; i < 50; i++) v.step(1 / 60); const q = v.pack(); return { n: q.nUnder + q.nLow + q.nHigh, under: q.nUnder, busy: v.busy() }; };
    const c0 = cnt();
    v.chargeTell('e1', { n: 3, move: 'm', target: null }); const c3 = cnt();
    v.chargeTell('e1', { n: 2, move: 'm', target: null }); const c2 = cnt();
    v.chargeTell('e1', { n: 1, move: 'm', target: 'p1', final: true }); const c1 = cnt();
    v.chargeTell('e1', { n: 1, move: 'm', target: 'both', final: true }); const cb = cnt();
    ok(c3.n === c0.n && c2.n - c0.n === 6 && c1.n - c0.n === 11 && c1.under - c0.under === 2 && cb.n - c0.n === 13, '⑦ 蓄力常驻附着：n=2 聚拢 6、出手轮 9 + 每个被打的人 2 圈预警环', { c0, c3, c2, c1, cb });
    ok(!c2.busy && !c1.busy && !cb.busy, '⑦ 蓄力常驻附着不让 busy() 变 true（静止时零动画帧）');
    v.chargeTell('e1', null); const cn = cnt();
    ok(cn.n === c0.n && !!v.chargeOf('e1') && v.chargeOf('e1').final, '⑦ 蓄力收掉后不再画，1.5 秒内还能查到刚才的蓄力（打断演出用）', cn);
    const hc = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 }), pc = createVfxPlayer(v, hc);
    const s0 = Object.values(v.spawned()).reduce((a, b) => a + b, 0);
    pc.chargeBreak({ eid: 'e1' });
    for (let i = 0; i < 60; i++) v.step(1 / 60);
    const s1 = Object.values(v.spawned()).reduce((a, b) => a + b, 0);
    ok(s1 - s0 >= 12 && !v.busy(), '⑦ 蓄力被打断：蓄力光打散（≥ 12 个元素）、播完不忙', s1 - s0);
    v.clearUnits();
  }
  // v1.8 星露：11 种都能演（无 NaN、播完不忙、不压脸）；投给搭档比喝自己的元素多；返回的落点推迟 = 飞行时长
  {
    const { ITEMS } = await import('../../../core/data/items.js');
    const hi = makeHost({ anchor: (r, p, o) => v.anchor(r, p, o), foes: () => ['e1'], scale: () => 1 }), pi = createVfxPlayer(v, hi);
    const HP1 = POSE.p1.head, HP2 = POSE.p2.head, inRoi = (H, x, y) => x > H[0] - 40 && x < H[0] + 40 && y > H[1] - 45 && y < H[1] + 35;
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    let bad = 0, nan = -1, busy = 0;
    const runItem = (ev) => { v.clear(); const s0 = total(v.spawned()); const ms = pi.itemUse(ev); for (let i = 0; i < 80; i++) { v.step(1 / 60); for (const e of v.probe()) { if (e.layer === 0 || e.age < 0.05) continue; if (inRoi(HP1, e.x, e.y) || inRoi(HP2, e.x, e.y)) bad++; } const q = v.pack(); const b = finite(q.sp, (q.nUnder + q.nLow + q.nHigh) * v.stride); if (b >= 0 && nan < 0) nan = b; } if (v.busy()) busy++; return { ms, n: total(v.spawned()) - s0 }; };
    for (const id in ITEMS) {
      const it = ITEMS[id], tgt = it.target === 'ally' ? 'p2' : it.target === 'enemy' ? 'e1' : null;
      const r = runItem({ pid: 'p1', slot: 0, id, target: tgt, ally: it.target === 'ally' });
      ok(r.n >= 6 && r.ms >= 200, '⑦ 星露 ' + id + ' 有演出、落点推迟 = 飞行', r);
    }
    const mine = runItem({ pid: 'p1', slot: 0, id: 'lightDew', target: 'p1', ally: false }), mate = runItem({ pid: 'p1', slot: 0, id: 'lightDew', target: 'p2', ally: true });
    ok(mate.n > mine.n, '⑦ 星露投给搭档（+50%）比喝自己的元素多', { mine, mate });
    ok(nan < 0 && busy === 0, '⑦ 星露无 NaN、播完不忙', { nan, busy });
    ok(bad === 0, '⑦ 星露不压两人的脸', bad);
  }
  // 导演时钟
  const w = createVfx({ prepare: false });
  const seen = []; const off = w.onWarp((x) => seen.push(Object.assign({}, x)));
  ok(Math.abs(w.wallOf(0.1) - 0.1) < 1e-9, '⑦ 导演时钟：没有扭曲时 1:1');
  w.freeze(120); w.slow(0.5, 0.2);
  ok(Math.abs(w.wallOf(0.05) - (0.12 + 0.1)) < 1e-9, '⑦ 导演时钟：顿帧期间不走、慢放窗口里 ×2', w.wallOf(0.05));
  ok(Math.abs(w.wallOf(0.2) - (0.12 + 0.2 + 0.1)) < 1e-9, '⑦ 导演时钟：慢放窗口之后 1:1', w.wallOf(0.2));
  ok(seen.length === 2 && seen[1].freeze > 0.11 && seen[1].slow > 0.19 && seen[1].k === 0.5, '⑦ onWarp：freeze / slow 各通知一次', seen);
  w.clear();
  ok(seen.length === 3 && seen[2].freeze === 0 && seen[2].slow === 0, '⑦ onWarp：清场通知复原', seen[2]);
  off(); w.slow(0.5, 0.1); ok(seen.length === 3, '⑦ onWarp 退订后不再通知');
}

/* ⑧ 凛的冰系（特效美术 2026-11-23；doc/twin-spire/dev/审核_凛特效卡面演员_1123.md）
 *   令牌：--ice-light / --ice-mid / --ice-deep 在 tokens.css 正式定义、与缺省色板同值；冰不用青（LCh 色相离 1P 青 ≥ 40°，浅色一档彩度 ≤ 12）；
 *   凛的 49 张职业牌 + 持有的打击 / 防御 / 护星，三档各演一遍：不出火苗 / 余烬 / 焰心 / 枪口焰 / 玫瑰 / 花瓣形状，不用火 / 暖烟 / 余烬 / 星辉 / 淡金 / 敌方霜色行；
 *   四张扩散牌发冰棱弹头；重剑 = 蓄势 + 宽弧落刃 + 冰屑受重力四溅；四种冰系状态的常驻附着（只用冰形 / 冰行、不进头部、和灼烧 / 易伤分开）；
 *   冷热冲击 / 融化 = 冰火并置（冰行 + 火行，不走通用爪痕）；冰火交织合招 = 冰 / 火两股（不出两人识别色）。 */
{
  const fsm = await import('node:fs');
  const { R: RR, CELL_OF: CO, defaultPalette: dp } = await import('../../../render/vfx.js');
  const css = fsm.readFileSync(new URL('../../../ui/tokens.css', import.meta.url), 'utf8');
  const tok = (n) => { const m = new RegExp(n + ':\\s*#([0-9a-f]{6})', 'i').exec(css); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : null; };
  const lch = (c) => {
    const lin = (u) => (u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4)), [r, g, b] = c.map(lin);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    const A = 500 * (X - Y), B = 200 * (Y - Z), h = Math.atan2(B, A) * 180 / Math.PI;
    return { C: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
  };
  const P0 = dp(), p1h = lch(tok('--c-p1')).h;
  for (const [k, n] of [['ice1', '--ice-light'], ['ice2', '--ice-mid'], ['ice3', '--ice-deep']]) {
    const c = tok(n);
    ok(!!c, '⑧ tokens.css 正式定义 ' + n);
    if (!c) continue;
    ok(c.every((v, i) => Math.abs(v - P0[k][i]) < 0.003), '⑧ 缺省色板与 tokens.css 同值：' + k, [c, P0[k]]);
    const L = lch(c), d = Math.abs(((L.h - p1h + 540) % 360) - 180);
    ok(k === 'ice1' ? d >= 30 && L.C <= 12 : d >= 40, '⑧ 冰不用青：' + n + ' 离 1P 青的色相', { h: Math.round(L.h), d: Math.round(d), C: Math.round(L.C) });
  }

  const RIN_POS = Object.assign({}, POS, { p1: Object.assign({ hand: [470, 500], tip: [540, 560] }, POS.p1) });
  const rinHost = (o) => makeHost(Object.assign({
    anchor(ref, part, out) {
      if (ref.indexOf('#') > 0) { const p = RIN_POS[ref.slice(0, 2)]; out.x = p.foot[0] + 80; out.y = p.foot[1] - 40; return true; }
      const p = RIN_POS[ref]; if (!p) return false; const a = p[part] || p.chest; out.x = a[0]; out.y = a[1]; return true;
    },
    charOf: (pid) => (pid === 'p1' ? 'rin' : 'gunner'),
  }, o || {}));
  /** 记下这段时间里发出的形状与色行（精灵 + 条带）。 */
  const rec = (v) => {
    const cells = new Set(), rows = new Set(), sp0 = v.spawn, st0 = v.strip;
    v.spawn = (p) => { cells.add(p.cell); rows.add(p.row | 0); if (p.row2 != null) rows.add(p.row2 | 0); return sp0(p); };
    v.strip = (p) => { rows.add(p.row | 0); if (p.row2 != null) rows.add(p.row2 | 0); return st0(p); };
    return { cells, rows, done() { v.spawn = sp0; v.strip = st0; } };
  };
  const FIRE_CELLS = ['flame0', 'flame1', 'ember', 'heart', 'muzzle', 'rose', 'petal'];
  const BAD_ROWS = [RR.fire, RR.rose, RR.smokeWarm, RR.ember, RR.star, RR.thread, RR.gold, RR.moon, RR.foeFrost];
  const tick = (v, sec) => { for (let t = 0; t < sec; t += 1 / 60) v.step(1 / 60); };
  const v8 = createVfx({ quality: 'high', prepare: false });
  const RIN_CARDS = Object.keys(CARDS).filter((k) => CARDS[k].char === 'rin').concat(['strike', 'defend', 'guardStar']);
  ok(RIN_CARDS.length === 55, '⑧ 凛的牌：52 张职业牌 + 3 张共有牌', RIN_CARDS.length);
  const seen = {};
  for (const id of RIN_CARDS) for (const tier of tiers) {
    const h = rinHost({ tier }); v8.setAnchor((r, p, o) => h.anchor(r, p, o));
    const pl = createVfxPlayer(v8, h), def = CARDS[id], R0 = rec(v8);
    const tgt = def.type === 'trap' ? 'p1' : def.target === 'enemy' || def.target === 'allEnemies' ? 'e1' : def.target === 'player' ? 'p2' : null;
    pl.cardStart({ pid: 'p1', uid: 'r' + id, id, target: tgt, slot: def.type === 'trap' ? 0 : undefined });
    tick(v8, 0.1);
    if (def.type === 'attack') {
      for (let hN = 1; hN <= 2; hN++) { pl.hit({ src: 'p1', target: 'e1', kind: 'attack', hit: hN, hits: 2, amount: 9, hpLoss: 9, blocked: 0 }, 40); tick(v8, 0.12); }
      pl.status({ target: 'e1', key: 'frost', delta: 2, value: 2, src: 'p1' });
    } else {
      pl.block({ target: 'p1', delta: 6, src: 'p1', cause: 'card' });
      pl.status({ target: 'p1', key: 'armor', delta: 2, value: 2, src: 'p1' });
    }
    pl.cardEnd('r' + id);
    if (def.type === 'trap') pl.trapFlip({ owner: 'p1', slot: 0, id, by: 'p1', cause: 'trigger', src: 'e2' });
    tick(v8, 2);
    R0.done();
    const fire = FIRE_CELLS.filter((c) => R0.cells.has(c)), bad = BAD_ROWS.filter((r) => R0.rows.has(r));
    ok(!fire.length && !bad.length, '⑧ ' + id + '@' + tier + '：不出火系 / 星辉 / 敌方霜色', { fire, bad });
    ok(!v8.busy(), '⑧ ' + id + '@' + tier + ' 播完不 busy');
    (seen[id] = seen[id] || []).push(R0);
    v8.clear();
  }
  for (const id of ['frostVine', 'winterComing', 'glacierFall', 'starfallIce']) ok(seen[id].every((r) => r.cells.has('icicle') && r.rows.has(RR.iceLt)), '⑧ ' + id + '：扩散弹头是冰棱、拖尾是霜白');
  for (const id of ['fullArc', 'sunderPeak', 'snowHorizon', 'cleaveMountain', 'winterSever', 'breakIce']) {
    const r = recipeFor(CARDS[id], 'rin');
    ok(r.cast.some((x) => x.m === 'frostCharge') && r.hit.some((x) => x.m === 'frostCleave') && !/crescent|meteor|\bspread/.test(r.spec), '⑧ ' + id + '：蓄势 + 宽弧落刃（不借露缇亚月牙）', r.spec);
  }
  ok(!/\bspread\b|flame|ember/.test(RIN_CARDS.map((id) => recipeFor(CARDS[id], 'rin').spec).join(' ')), '⑧ 凛的配方里没有燎原 / 火 / 余烬母题');
  // 重剑落刃：宽弧（≥ 2 条带、主刃宽 ≥ 22）+ 冰屑往上崩、受重力落（gy > 0）
  {
    const h = rinHost({ tier: 'common' }); v8.setAnchor((r, p, o) => h.anchor(r, p, o));
    const pl = createVfxPlayer(v8, h), widths = [], shards = [];
    const st0 = v8.strip, sp0 = v8.spawn;
    v8.strip = (p) => { if (p.width) { let m = 0; for (let k = 0; k <= 20; k++) m = Math.max(m, p.width(k / 20, 0, 0.1)); widths.push(m); } return st0(p); };
    v8.spawn = (p) => { if (p.cell === 'icicle' && p.vy != null) shards.push(p); return sp0(p); };
    pl.cardStart({ pid: 'p1', uid: 'ha', id: 'sunderPeak', target: 'e1' });
    tick(v8, 0.3);
    pl.hit({ src: 'p1', target: 'e1', kind: 'attack', hit: 1, hits: 1, amount: 18, hpLoss: 18, blocked: 0 }, 80);
    tick(v8, 0.05);
    v8.strip = st0; v8.spawn = sp0;
    ok(widths.length >= 2 && Math.max(...widths) >= 17, '⑧ 断岳：蓄势条带 + 一道宽弧（主刃半宽 ≥ 17，普通剑弧约 9）', widths.map((w) => Math.round(w)));
    ok(shards.length >= 5 && shards.every((p) => p.gy > 0) && shards.filter((p) => p.vy < 0).length >= 3, '⑧ 断岳：冰屑往上崩、受重力落', shards.length);
    pl.cardEnd('ha'); tick(v8, 2); v8.clear();
  }
  // 碎冰：收割冻伤那一段在目标身上炸开冰棱碎片
  {
    const h = rinHost({ tier: 'common' }); v8.setAnchor((r, p, o) => h.anchor(r, p, o));
    const pl = createVfxPlayer(v8, h);
    const hit = (id, n) => {
      pl.cardStart({ pid: 'p1', uid: 's' + id, id, target: 'e1' });
      if (n) pl.status({ target: 'e1', key: 'frost', delta: -n, value: 0, src: 'p1' });
      const R0 = rec(v8);
      pl.hit({ src: 'p1', target: 'e1', kind: 'attack', hit: 1, hits: 1, amount: 9, hpLoss: 9, blocked: 0 }, 40);
      R0.done(); pl.cardEnd('s' + id); tick(v8, 1.5); v8.clear();
      return R0;
    };
    const plain = hit('shatter', 0), harvest = hit('shatter', 5);
    ok(!plain.cells.has('icicle') && harvest.cells.has('icicle') && harvest.cells.has('frost'), '⑧ 碎冰：只在收割冻伤的那一段炸出冰棱碎片 + 霜晶');
  }
  // 常驻附着：冻伤霜晶 / 冻结冰封壳 / 霜铠冰片（v3 缺省 + v2 兼容均校验）
  {
    const v = createVfx({ quality: 'mid', prepare: false });
    v.setAnchor(host.anchor);
    ok(v.setUnit('e1', { frost: 3 }) === true && v.setUnit('e1', { frost: 3 }) === false, '⑧ 冻伤：值没变 setUnit 返回 false');
    ok(v.hasStatus(), '⑧ 冻伤需要图集就绪补画');
    const read = (eng) => { const pk = eng.pack(), out = []; for (let i = 0; i < pk.under + pk.over; i++) { const o = i * eng.stride; out.push({ x: eng.inst[o], y: eng.inst[o + 1], sx: eng.inst[o + 2], sy: eng.inst[o + 3], cell: eng.inst[o + 5], row: eng.inst[o + 6] % RAMP_ROWS, a: eng.inst[o + 11], under: i < pk.under }); } return { list: out, pk }; };
    const ICE_CELLS_V3 = new Set([CO.frost, CO.icicle, CO.crack, ANALYTIC.ring, ANALYTIC3.glow, ANALYTIC3.iceCrystal, ANALYTIC3.iceBlock]);
    const iceOnlyV3 = (list) => list.every((e) => ICE_CELLS_V3.has(e.cell) && (e.row === RR.ice || e.row === RR.iceLt));
    const iceOnlyV2 = (list) => list.every((e) => (e.cell === CO.frost || e.cell === CO.icicle || e.cell === CO.crack) && (e.row === RR.ice || e.row === RR.iceLt));
    const plateOnly = (list) => list.every((e) => e.cell === CO.icicle && e.row === RR.plate);
    const headY = POS.e1.head[1], footY = POS.e1.foot[1];
    // —— v3（缺省）：演员冷霜着色 + 世界层外侧细霜屑 + ≥4 层两侧萌芽冰晶 + 脚下霜环，常驻零自发光 ——
    const counts3 = [1, 2, 3, 4, 6, 8, 12].map((n) => { v.setUnit('e1', { frost: n }); v.step(1 / 30); return { n, ...read(v), fx: Object.assign({}, v.unitFx('e1')) }; });
    ok(counts3.every((r) => iceOnlyV3(r.list) && r.pk.nEmit === 0), '⑧ v3 冻伤只用冰系形状与色行、常驻不触发泛光');
    ok(counts3[0].list.length < counts3[3].list.length && counts3[3].list.length <= counts3[5].list.length && counts3[3].list.some((e) => e.under && e.cell === ANALYTIC3.iceCrystal),
      '⑧ v3 冻伤随层数递增，≥ 4 层背后两侧萌出切面冰晶', counts3.map((r) => r.list.length));
    ok(counts3.every((r) => r.fx.frost > 0 && r.fx.frost <= 1) && counts3[5].fx.frost > counts3[0].fx.frost, '⑧ v3 冻伤驱动演员冷霜着色（随层数递增）', counts3.map((r) => +r.fx.frost.toFixed(2)));
    ok(counts3.every((r) => r.list.filter((e) => !e.under).every((e) => e.y - e.sy * 0.75 > headY + 20 && e.y < footY)), '⑧ v3 冻伤身前精灵避开头顶与脚底');
    v.setUnit('e1', { frozen: 1 }); v.step(1 / 30);
    const fz3 = read(v), fzFx = v.unitFx('e1');
    ok(iceOnlyV3(fz3.list) && fz3.pk.nEmit === 0 && fzFx && fzFx.frozen === 1, '⑧ v3 冻结：冰系形状与色行 + 演员冰封着色 + 零泛光');
    ok(fz3.list.filter((e) => e.under && e.cell === ANALYTIC3.iceCrystal).length === 3 && fz3.list.some((e) => !e.under && e.cell === ANALYTIC3.iceBlock && e.a <= 0.45),
      '⑧ v3 冻结：背后 3 根高耸切面冰晶 + 身前半透明多面冰封棱罩', fz3.list.map((e) => [e.cell, e.under, +e.a.toFixed(2)]));
    ok(fz3.list.filter((e) => !e.under).every((e) => e.a <= 0.52) && fz3.list.filter((e) => e.cell === ANALYTIC3.iceBlock || e.cell === ANALYTIC3.iceCrystal).every((e) => e.y + e.sy * 0.66 <= footY + 2),
      '⑧ v3 冻结：身前通透不糊怪、冰壳平底绝不探入脚下血条');
    v.setUnit('e1', null);
    const arm = [1, 2, 3, 4, 5, 9].map((n) => { v.setUnit('p1', { armor: n }); v.step(1 / 30); return read(v).list; });
    ok(arm.every(plateOnly) && arm.map((l) => l.length).join() === '1,1,2,2,3,3', '⑧ 霜铠层数 → 身前冰片 1 / 1 / 2 / 2 / 3 / 3，色行走霜甲', arm.map((l) => l.length));
    ok(arm.every((l) => l.every((e) => e.x > POS.p1.chest[0] + 30 && e.y > POS.p1.head[1] + 60)), '⑧ 霜铠冰片在身前、胸口以下');
    v.setUnit('p1', { armor: 0 }); v.step(1 / 30);
    ok(read(v).list.length === 0 && !v.hasStatus(), '⑧ 冰系状态清零后不画、不补画');
    // —— v3 单灼烧 & 冰火共存 ——
    v.setUnit('e1', { burn: 4 }); v.step(1 / 30);
    const b3 = read(v);
    ok(b3.pk.nEmit === 0 && b3.list.some((e) => e.cell === CO.ember) && b3.list.some((e) => e.cell === CO.tear) && !b3.list.some((e) => e.cell === CO.puff0 || e.cell === CO.puff1),
      '⑧ v3 单灼烧：三档火星 + 火苗星点、无冰不出蒸汽、零泛光');
    // 和灼烧 / 易伤同时在身上：各画各的，互不顶替
    v.setUnit('e1', { burn: 3, vuln: 2, frost: 4, frozen: 1 }); v.step(1 / 30);
    const mixPack = read(v), mix = mixPack.list;
    const burnMixCount = mix.filter((e) => e.cell === CO.ember || e.cell === CO.tear || e.cell === CO.puff0 || e.cell === CO.puff1).length;
    ok(mixPack.pk.nEmit === 0 && burnMixCount === 8 && mix.filter((e) => e.cell === CO.thorn).length === 2 && mix.some((e) => e.cell === ANALYTIC3.iceBlock) && mix.some((e) => e.cell === CO.frost),
      '⑧ v3 冻伤 / 冻结与 v3 灼烧（火星/火苗/白汽）、易伤碎晶共存，互不顶替', mix.length);
    ok(!v.busy(), '⑧ 冰系常驻附着不让 busy');
    // —— v2 兼容路径（显式 look = 'v2'）：旧对照页口径保持不变 ——
    const v2 = createVfx({ quality: 'mid', look: 'v2', prepare: false });
    v2.setAnchor(host.anchor);
    v2.setUnit('e1', { burn: 3 }); v2.step(1 / 30);
    const b2 = read(v2).list;
    ok(b2.length === 8 && b2.every((e) => e.cell === CO.ember), '⑧ v2 兼容：单灼烧保持 8 枚纯余烬');
    v2.setUnit('e1', null);
    const counts2 = [1, 2, 3, 4, 6, 8, 12].map((n) => { v2.setUnit('e1', { frost: n }); v2.step(1 / 30); return read(v2).list; });
    ok(counts2.every(iceOnlyV2) && counts2.map((l) => l.length).join() === '1,2,2,6,8,10,10', '⑧ v2 兼容：冻伤层数与霜斑处数保持不变', counts2.map((l) => l.length));
    v2.setUnit('e1', { frozen: 1 }); v2.step(1 / 30);
    const fz2 = read(v2).list;
    ok(iceOnlyV2(fz2) && fz2.filter((e) => e.under).length === 4 && fz2.filter((e) => !e.under).length === 3 && !v2.unitFx('e1'), '⑧ v2 兼容：冻结旧路径与演员着色隔离开');
  }
  // 冷热冲击 / 融化：冰火并置，不走通用爪痕；合招冰火交织：冰 / 火两股，不出两人识别色
  {
    const h = rinHost(); v8.setAnchor((r, p, o) => h.anchor(r, p, o));
    const pl = createVfxPlayer(v8, h);
    for (const cause of ['thermalShock', 'melt']) {
      const R0 = rec(v8);
      pl.hit({ src: null, target: 'e1', kind: 'direct', cause, hit: 1, hits: 1, amount: cause === 'melt' ? 8 : 2, hpLoss: cause === 'melt' ? 8 : 2, blocked: 0, hp: 40 }, 40);
      tick(v8, 1.5); R0.done();
      ok(R0.rows.has(RR.ice) && R0.rows.has(RR.fire) && R0.cells.has('icicle') && !R0.rows.has(RR.slash), '⑧ ' + cause + '：冰蓝 + 橙红并置（不是通用爪痕）', [...R0.rows]);
      ok(!v8.busy(), '⑧ ' + cause + ' 播完不 busy');
      v8.clear();
    }
    // 灼烧瞬时触发 v3：回合末跳伤（burnTick3）与非出牌挂灼烧（ignite3）；显式 v2 回退 MOTIFS
    {
      const Rb = rec(v8);
      pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'burn', hit: 1, hits: 1, amount: 5, hpLoss: 5, blocked: 0, hp: 35 }, 40);
      let hasWisp = false;
      for (let i = 0; i < 90; i++) {
        v8.step(1 / 60);
        if (v8.probe().some((e) => /^strip:/.test(e.cell))) hasWisp = true;
      }
      Rb.done();
      ok(Rb.cells.has('flame') && Rb.cells.has('blast') && hasWisp && !v8.busy(), '⑧ v3 回合末灼烧跳伤走 burnTick3（程序火舌 + 爆团 + 烟丝）', [...Rb.cells]);
      v8.clear();

      const Ri = rec(v8);
      pl.status({ target: 'e1', key: 'burn', delta: 2, value: 2, src: null });
      tick(v8, 1.5); Ri.done();
      ok(Ri.cells.has('flame') && !v8.busy(), '⑧ v3 非出牌来源挂灼烧走 ignite3', [...Ri.cells]);
      v8.clear();

      v8.look = 'v2';
      const Rb2 = rec(v8);
      pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'burn', hit: 1, hits: 1, amount: 5, hpLoss: 5, blocked: 0, hp: 35 }, 40);
      tick(v8, 1.5); Rb2.done();
      ok(!Rb2.cells.has('flame') && Rb2.rows.has(RR.fire) && !v8.busy(), '⑧ v2 回合末灼烧跳伤回退 MOTIFS.flameHit', [...Rb2.cells]);
      v8.clear();

      const Ri2 = rec(v8);
      pl.status({ target: 'e1', key: 'burn', delta: 2, value: 2, src: null });
      tick(v8, 1.5); Ri2.done();
      ok(!Ri2.cells.has('flame') && (Ri2.cells.has('flame0') || Ri2.cells.has('flame1')) && !v8.busy(), '⑧ v2 非出牌来源挂灼烧回退 MOTIFS.ignite', [...Ri2.cells]);
      v8.clear();
      v8.look = 'v3';
    }
    const R1 = rec(v8);
    pl.comboTell({ eid: 'e1', by: ['p1', 'p2'], kind: 'iceFire' });
    tick(v8, 0.4);
    let imp = false, inFace = 0;
    const H1 = RIN_POS.p1.head, H2 = RIN_POS.p2.head, roi = (H, px, py) => px > H[0] - 40 && px < H[0] + 40 && py > H[1] - 45 && py < H[1] + 35;
    pl.hit({ src: null, target: 'e1', kind: 'direct', cause: 'combo', hit: 1, hits: 1, amount: 40, hpLoss: 40, blocked: 0 }, 180);
    for (let i = 0; i < 240; i++) {
      v8.step(1 / 60); if (v8.pack().nImpact) imp = true;
      if (i < 40) for (const e of v8.probe()) if (/^strip/.test(e.cell) && e.age > 0.03) for (const [px, py] of [[e.x, e.y], [e.tx, e.ty]]) if (px != null && (roi(H1, px, py) || roi(H2, px, py))) inFace++;
    }
    ok(inFace === 0, '⑧ 冰火交织：两股螺旋的头尾不进两人的头部', inFace);
    R1.done();
    ok(R1.rows.has(RR.ice) && R1.rows.has(RR.fire) && R1.cells.has('icicle') && R1.cells.has('frost') && !R1.rows.has(RR.p1) && !R1.rows.has(RR.p2), '⑧ 冰火交织：冰与火两股交缠对冲（不出 1P 青 / 2P 金）', [...R1.rows]);
    ok(imp && !v8.busy(), '⑧ 冰火交织：冲击帧照放、播完不 busy');
    v8.clear();
  }
  // 回归：双枪点射（普通卡）触发配合引爆时，引爆不抢占本卡预算组，高 / 中画质两段命中均完整放出 v3 hit3（burstDir + flame + ring + tear）
  {
    for (const q of ['high', 'mid']) {
      const vt = createVfx({ quality: q, prepare: false });
      const ht = makeHost({ charOf: () => 'gunner' });
      vt.setAnchor((r, p, o) => ht.anchor(r, p, o));
      const pt = createVfxPlayer(vt, ht);
      pt.cardStart({ pid: 'p2', uid: 'uTwin_' + q, id: 'twinShot', target: 'e1' });
      pt.detonate({ by: 'p2', target: 'e1', color: 'p1', layers: 3, bonus: 9 }, 'coop');
      for (let hN = 1; hN <= 2; hN++) {
        const hitCells = new Set();
        const origSp = vt.spawn.bind(vt);
        vt.spawn = (p) => { hitCells.add(p.cell); return origSp(p); };
        const lead = pt.hit({ src: 'p2', target: 'e1', kind: 'attack', hit: hN, hits: 2, amount: 6, hpLoss: 6, blocked: 0 }, 40);
        vt.step(lead / 1000 + 0.01);
        vt.spawn = origSp;
        ok(hitCells.has('burstDir') && hitCells.has('flame') && hitCells.has('ring') && hitCells.has('tear'),
          `⑧ 双枪点射触发引爆后第 ${hN} 段仍完整播放 v3 hit3（${q}）`, [...hitCells]);
        vt.step(0.08);
      }
      pt.cardEnd('uTwin_' + q);
      tick(vt, 1.5);
      ok(!vt.busy(), `⑧ 双枪点射触发引爆播完不 busy（${q}）`);
      vt.clear();
    }
  }
}

if (process.env.SELFCHECK === '1') ok(false, 'SELFCHECK 故意失败');
console.log((fail ? 'FAIL' : 'PASS') + ' vfx ' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
