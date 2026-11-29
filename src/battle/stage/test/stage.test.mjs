/* stage 纯 node 单测：编队、凝视线几何、意图文字、前冲落点，以及 createStage 在 DOM 桩上的 mount / update / play 空跑。
 * 运行（工程根目录）：node --test src/battle/stage/test/
 * 不启动浏览器、不起 Vite。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { scene, PLAN, ECLS } from '../../layout.js';
import { UI, EV } from '../../contracts.js';
import { formation, lookOf } from '../formation.js';
import { gazePlan, intentKey, intentNumber, lungeOffset, bend } from '../geom.js';
import { createStage } from '../index.js';
import { makeDoc, findAll, byAttr, one } from './domstub.mjs';

const SC1 = scene(PLAN, '1P'), SC2 = scene(PLAN, '2P');
const E = (id, key, extra) => Object.assign({ id, key, name: key, hp: 30, maxHp: 30, block: 0, alive: true, marks: { p1: 0, p2: 0 }, intent: null }, extra);

/* ---------------- 编队 ---------------- */
test('编队：第一幕普通遭遇全部进前排 E1 → E3 → E5', () => {
  const f = formation([E('e1', 'jelly'), E('e2', 'jelly')], SC1);
  assert.equal(f.get('e1').slot, 'E1');
  assert.equal(f.get('e2').slot, 'E3');
  const h1 = formation([E('e1', 'crystal'), E('e2', 'spore'), E('e3', 'spore')], SC1);
  assert.deepEqual(['e1', 'e2', 'e3'].map((k) => h1.get(k).slot), ['E1', 'E3', 'E5']);
  assert.equal(h1.get('e1').cls, 'M');
  assert.equal(h1.get('e1').fig.face, -1, '敌人朝左');
  assert.equal(h1.get('e1').fig.x, 960);
});

test('编队：前排满后小型进后排；中型来时把前排小型挪去后排', () => {
  const f = formation([E('e1', 'spore'), E('e2', 'spore'), E('e3', 'spore'), E('e4', 'jelly')], SC1);
  assert.equal(f.get('e4').slot, 'E2');
  assert.equal(f.get('e4').fig.s, 0.9);
  const g = formation([E('e1', 'spore'), E('e2', 'spore'), E('e3', 'spore'), E('e4', 'crystal')], SC1);
  const slots = ['e1', 'e2', 'e3', 'e4'].map((k) => g.get(k).slot);
  assert.equal(g.get('e4').slot, 'E1', '中型拿到前排');
  assert.equal(g.get('e1').slot, 'E2', '被挤的小型去后排');
  assert.equal(new Set(slots).size, 4, '不重叠');
});

test('编队：大型占 lpos 并让出身后的后排；首领进首领槽；没登记的敌人按中型', () => {
  const f = formation([E('e1', 'sentinel'), E('e2', 'drone')], SC1);
  assert.equal(f.get('e1').slot, 'L0');
  assert.equal(f.get('e1').fig.x, 1072);
  assert.equal(f.get('e2').slot, 'E5', 'E1 / E3 被大型占了');
  const b = formation([E('e1', 'ise'), E('e2', 'rock')], SC1);
  assert.equal(b.get('e1').slot, 'BOSS');
  assert.equal(b.get('e2').slot, 'LIMB0');
  const origWarn = console.warn; console.warn = () => {};
  try { assert.equal(lookOf('未知怪').cls, 'M'); } finally { console.warn = origWarn; }
});

test('编队：浮岩巨兽积岩长出的新浮岩接替死掉浮岩的槽，活着的不挪、不溢出（测试岗 2026-11-20）', () => {
  const warns = []; const origWarn = console.warn; console.warn = (...x) => warns.push(x.join(' '));
  try {
    const l0 = [E('e1', 'behemoth'), E('e2', 'rock'), E('e3', 'rock'), E('e4', 'rock')];
    const f0 = formation(l0, SC1);
    assert.equal(f0.get('e1').slot, 'L0');
    const s0 = ['e2', 'e3', 'e4'].map((k) => f0.get(k).slot);
    assert.ok(s0.every((x) => x !== 'X'), '开场 3 块浮岩都有槽 ' + s0);
    // e2、e3 碎了，长出两块新浮岩 e5、e6
    const l1 = [E('e1', 'behemoth'), E('e2', 'rock', { alive: false }), E('e3', 'rock', { alive: false }), E('e4', 'rock'), E('e5', 'rock'), E('e6', 'rock')];
    const f1 = formation(l1, SC1, f0);
    assert.equal(f1.get('e1').slot, 'L0', '巨兽不挪');
    assert.equal(f1.get('e4').slot, f0.get('e4').slot, '活着的浮岩不挪');
    const live = ['e1', 'e4', 'e5', 'e6'].map((k) => f1.get(k).slot);
    assert.ok(live.every((x) => x !== 'X'), '新浮岩不溢出 ' + live);
    assert.equal(new Set(live).size, 4, '活着的不重叠 ' + live);
    assert.deepEqual(new Set([f1.get('e5').slot, f1.get('e6').slot]), new Set([f0.get('e2').slot, f0.get('e3').slot]), '接替死者的槽');
    // 再碎再长：e4 碎了，长出 e7
    const l2 = l1.map((e) => (e.id === 'e4' ? Object.assign({}, e, { alive: false }) : e)).concat([E('e7', 'rock')]);
    const f2 = formation(l2, SC1, f1);
    assert.equal(f2.get('e7').slot, f0.get('e4').slot);
    assert.equal(f2.get('e5').slot, f1.get('e5').slot);
    // 不带 prev（新一场）照旧从头排
    assert.equal(formation(l0, SC1).get('e2').slot, f0.get('e2').slot);
    assert.equal(warns.filter((w) => /放不下/.test(w)).length, 0, warns.join(' | '));
  } finally { console.warn = origWarn; }
});

test('编队：首领战部件死后新部件接替空出的悬浮位', () => {
  const b0 = formation([E('e1', 'ise'), E('e2', 'rock'), E('e3', 'rock')], SC1);
  const b1 = formation([E('e1', 'ise'), E('e2', 'rock', { alive: false }), E('e3', 'rock'), E('e4', 'rock')], SC1, b0);
  assert.equal(b1.get('e1').slot, 'BOSS');
  assert.equal(b1.get('e3').slot, b0.get('e3').slot);
  assert.notEqual(b1.get('e4').slot, 'X');
  assert.notEqual(b1.get('e4').slot, b1.get('e3').slot);
});

/* ---------------- 几何 ---------------- */
test('凝视线：打后排的线抬 96、打前排抬 24；"？"两条分叉；横扫只画存活者', () => {
  const from = { x: 960, y: 374 };
  const all = () => true;
  const back = gazePlan({ target: 'p2' }, from, SC1.players, SC1.P.gazeLift, all);
  assert.equal(back.kind, 'line');
  const c = bend(from, SC1.players.p2.chest, 96);
  assert.ok(back.d.includes('Q' + c.x + ' ' + c.y), back.d);
  const front = gazePlan({ target: 'p1' }, from, SC1.players, SC1.P.gazeLift, all);
  assert.ok(front.d.includes('Q' + bend(from, SC1.players.p1.chest, 24).x), front.d);
  const fork = gazePlan({ target: '?', cands: ['p1', 'p2'] }, from, SC1.players, SC1.P.gazeLift, all);
  assert.equal(fork.kind, 'fork');
  assert.equal(fork.branches.length, 2);
  const rev = gazePlan({ target: 'p1', cands: ['p1', 'p2'] }, from, SC1.players, SC1.P.gazeLift, all);
  assert.equal(rev.revealed, true, '揭晓后画实线');
  const sw = gazePlan({ target: 'both' }, from, SC1.players, SC1.P.gazeLift, (p) => p === 'p1');
  assert.deepEqual(sw.pids, ['p1']);
  assert.equal(gazePlan(null, from, SC1.players, SC1.P.gazeLift, all).kind, 'none');
});

/** 'M x y Q cx cy x y' / 'M x y L x y' → 采样点（与浏览器 getPointAtLength 等价的检查：线上的点不能落进别的意图牌）。 */
function samples(d, n = 40) {
  const v = d.match(/-?[\d.]+/g).map(Number);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    if (/Q/.test(d)) out.push({ x: u * u * v[0] + 2 * u * t * v[2] + t * t * v[4], y: u * u * v[1] + 2 * u * t * v[3] + t * t * v[5] });
    else out.push({ x: v[0] + (v[2] - v[0]) * t, y: v[1] + (v[3] - v[1]) * t });
  }
  return out;
}
const inside = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;

test('H3 后排点名线经过中间敌人的意图牌右上角时仍保持间隔', () => {
  const from = { x: 1410, y: 422 };
  const middleIntent = { x: 1133, y: 332, w: 104, h: 40 };
  const gaze = gazePlan({ target: 'p2' }, from, SC1.players, SC1.P.gazeLift, () => true, [middleIntent]);
  assert.ok(samples(gaze.d, 1000).every(p => !inside(p, middleIntent)));
});

test('凝视线绕开别的敌人的意图牌：点名 / 横扫 / "？"分叉的采样点都不落进障碍矩形（审查 #10）', () => {
  const all = () => true;
  // E1 两只水母（小型）：E3 的意图牌顶边中点出发，E1 的意图牌是障碍（实算原来在 x 960 处 y≈455，正好穿过 422–462）
  const e1 = { x: 908, y: 422, w: 104, h: 40 };
  const from = { x: 1185, y: 422 };
  for (const target of ['p1', 'p2']) {
    const plan = gazePlan({ target }, from, SC1.players, SC1.P.gazeLift, all, [e1]);
    const bad = samples(plan.d).filter((p) => inside(p, e1));
    assert.equal(bad.length, 0, '点名 ' + target + ' 穿过了 E1 的意图牌：' + plan.d);
  }
  const sw = gazePlan({ target: 'both' }, from, SC1.players, SC1.P.gazeLift, all, [e1]);
  for (const l of sw.links) assert.equal(samples(l.d).filter((p) => inside(p, e1)).length, 0, '横扫穿牌：' + l.d);
  const fk = gazePlan({ target: '?', cands: ['p1', 'p2'] }, from, SC1.players, SC1.P.gazeLift, all, [e1]);
  for (const d of [fk.stem, ...fk.branches.map((b) => b.d)]) assert.equal(samples(d).filter((p) => inside(p, e1)).length, 0, '"？"穿牌：' + d);
  // 三只孢子菇：E5 → 前排 / 后排要同时绕开 E1、E3 两张牌
  const obs = [e1, { x: 1133, y: 422, w: 104, h: 40 }];
  const p5 = gazePlan({ target: 'p2' }, { x: 1410, y: 422 }, SC1.players, SC1.P.gazeLift, all, obs);
  for (const r of obs) assert.equal(samples(p5.d).filter((p) => inside(p, r)).length, 0, 'E5 的线穿牌：' + p5.d);
  // 没有障碍时与旧版一致（打后排抬 96）
  const plain = gazePlan({ target: 'p2' }, from, SC1.players, SC1.P.gazeLift, all, []);
  const c = bend(from, SC1.players.p2.chest, 96), f1 = (v) => Math.round(v * 10) / 10;
  assert.ok(plain.d.includes('Q' + f1(c.x) + ' ' + f1(c.y)), plain.d);
});

test('意图数字与前冲落点', () => {
  assert.equal(intentNumber({ dmg: 9, hits: 1 }), '9');
  assert.equal(intentNumber({ dmg: 8, hits: 2 }), '8×2');
  assert.equal(intentNumber({ kind: 'attack', dmg: 0, hits: 2 }), '0×2');
  assert.equal(intentNumber({ kind: 'attack', dmg: 0, hits: 1 }), '0');
  assert.equal(intentNumber({ dmg: 3, hits: 2 }), '3×2');
  const ice = { dmg: 3, hits: 2, target: 'both', iceDamage: [0, 4] };
  assert.equal(intentNumber(ice), '0/4');
  assert.equal(intentNumber({ ...ice, iceDamage: [0, 0] }), '0');
  assert.equal(intentNumber({ ...ice, target: 'p2', iceDamage: [3] }), '3');
  assert.notEqual(intentKey(ice, true), intentKey({ ...ice, iceDamage: [2, 4] }, true));
  assert.notEqual(intentKey({ kind: 'none' }, true), intentKey({ kind: 'none', frozen: true }, true));
  assert.equal(intentNumber({ block: 6 }), '6');
  assert.equal(intentNumber({ kind: 'buff' }), '');
  const ef = formation([E('e1', 'jelly')], SC1).get('e1').fig;
  const o = lungeOffset(SC1.players.p1, ef);
  assert.equal(SC1.players.p1.x + o.dx, ef.box.x - 50, '玩家停在目标框左侧 50px');
  const back = lungeOffset(ef, SC1.players.p1);
  assert.equal(ef.x + back.dx, SC1.players.p1.box.x + SC1.players.p1.box.w + 50, '敌人停在目标框右侧 50px');
});

/* ---------------- createStage 空跑 ---------------- */
function mkState() {
  const P = (id) => ({ id, name: id, hp: 75, maxHp: 75, block: 0, energy: 3, maxEnergy: 3, hand: [], draw: [], discard: [], exhaust: [], powers: [],
    traps: [null, null], down: false, ready: false, revealed: false, soulAidUsed: false, str: 0, weak: 0, weakNext: 0, vuln: 0, clog: 0 });
  return {
    v: 1, seed: 1, turn: 1, phase: 'player', acting: null,
    players: { p1: P('p1'), p2: P('p2') },
    enemies: [
      E('e1', 'jelly', { marks: { p1: 2, p2: 0 }, intent: { move: 'zap', label: '放电', kind: 'attack', dmg: 9, hits: 1, target: 'p1' } }),
      E('e2', 'crystal', { intent: { move: 'ram', label: '冲撞', kind: 'attack', dmg: 8, hits: 1, target: '?', cands: ['p1', 'p2'], charged: true } }),
      E('e3', 'spore', { intent: { move: 'spit', label: '孢子喷吐', kind: 'attack', dmg: 3, hits: 1, target: 'both', extra: ['weakNext'] } }),
    ],
  };
}
function mkVm(state, local, extra) {
  return Object.assign({ state, local, partner: local === 'p1' ? 'p2' : 'p1', mode: 'hotseat', scene: local === 'p1' ? SC1 : SC2,
    prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 1, rev: 1 }, extra);
}
function mkCtx(doc) {
  const world = doc.createElement('div');
  const emitted = [];
  const ctx = {
    dom: { stage: doc.createElement('div'), world, ui: doc.createElement('div') },
    dispatch() {}, emit: (t, p) => emitted.push([t, p]), on: () => () => {},
    rules: {}, data: { CARDS: { guard: { id: 'guard', name: '护星', type: 'trap' }, strike: { id: 'strike', name: '打击', type: 'attack' }, shot: { id: 'shot', name: '定位射击', type: 'attack', fx: 'shot' } } },
    services: {}, vm: () => null,
  };
  return { ctx, world, emitted };
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const shown = (el) => !el.hasAttribute('display') && !el.hasAttribute('hidden');
/** 某个 ref 的某类元素（data-ref 由 actor / intent / gaze / marks 共用）。 */
const part = (root, ref, ts) => findAll(root, (e) => e.getAttribute('data-ref') === ref && e.getAttribute('data-ts') === ts)[0];

test('stage：mount 建层、update 画出全部持久元素，并且幂等', () => {
  const doc = makeDoc();
  const { ctx, world } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  assert.deepEqual(world.children.map((c) => c.getAttribute('class')), ['ts-l0', 'ts-l2', 'ts-l3', 'ts-l4', 'ts-l5', 'ts-intent']);
  assert.equal(typeof ctx.services.figOf, 'function');
  const st = mkState();
  stg.update(mkVm(st, 'p1'));
  // 稳定选择器（contracts.js TEST_ATTR）
  assert.equal(byAttr(world, 'data-ts', 'actor').length, 5);
  assert.equal(one(world, 'data-ref', 'p1').getAttribute('data-ts'), 'actor');
  const intents = byAttr(world, 'data-ts', 'intent');
  assert.deepEqual(intents.map((e) => e.getAttribute('data-target')), ['p1', '?', 'both']);
  assert.equal(findAll(intents[0], (e) => e.getAttribute('class') === 'ts-stg-i-num')[0].textContent, '9');
  const gz = byAttr(world, 'data-ts', 'gaze');
  assert.deepEqual(gz.map((e) => e.getAttribute('data-target')), ['p1', '?', 'both']);
  const marks = byAttr(world, 'data-ts', 'marks');
  assert.equal(marks[0].getAttribute('data-p1'), '2');
  assert.equal(marks[0].getAttribute('data-p2'), '0');
  assert.equal(byAttr(world, 'data-ts', 'trap').length, 4);
  // 横扫圈：两人都活着 → 两片
  const sweeps = findAll(world, (e) => e.getAttribute('class') === 'ts-stg-sweep');
  // UI 动效统一 §11（制作人 2026-11-21）：意图连线与横扫地环不常驻，悬停那只横扫怪（e3）时才出现
  assert.deepEqual(sweeps.map(shown), [false, false], '平时不画横扫地环');
  { const vh = mkVm(st, 'p1'); vh.hover = 'e3'; stg.update(vh); }
  assert.deepEqual(sweeps.map(shown), [true, true]);
  stg.update(mkVm(st, 'p1'));
  // "？"分叉画出来、点名线隐藏
  const g2 = gz[1];
  const qc = findAll(g2, (e) => e.getAttribute('class') === 'ts-stg-qc')[0];
  assert.ok(shown(qc));
  // 幂等：同一个 vm 再 update 不写 DOM
  const w0 = stg.stats.writes;
  stg.update(mkVm(st, 'p1'));
  stg.update(mkVm(clone(st), 'p1'));
  assert.equal(stg.stats.writes, w0, '静止时 writes 不增长');
});

test('stage：服务 figOf / anchor / hitTest，与本机切换后的整体重排', () => {
  const doc = makeDoc();
  const { ctx } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  const st = mkState();
  stg.update(mkVm(st, 'p1'));
  const S = ctx.services;
  assert.equal(S.figOf('e1').x, 960);
  assert.equal(S.figOf('p1').slot, 'front');
  const c1 = S.anchor('e1', 'chest');
  assert.equal(S.hitTest(c1.x, c1.y), 'e1');
  const t0 = SC1.players.p1.traps[0];
  assert.equal(S.hitTest(t0.cx, t0.cy), 'p1#t0');
  assert.deepEqual(S.anchor('p1#t0'), { x: t0.cx, y: t0.cy });
  const pc = S.anchor('p1', 'chest');
  assert.equal(S.hitTest(pc.x, pc.y), 'p1');
  assert.equal(S.hitTest(5, 5), null);
  // 切到 2P：2P 站前排，伏星位跟着换位
  const w0 = stg.stats.writes;
  stg.update(mkVm(st, 'p2'));
  assert.ok(stg.stats.writes > w0);
  assert.equal(S.figOf('p2').slot, 'front');
  assert.deepEqual(S.anchor('p2', 'chest'), SC2.players.p2.chest);
  const t2 = SC2.players.p2.traps[0];
  assert.equal(S.hitTest(t2.cx, t2.cy), 'p2#t0');
});

test('stage：瞄准高亮、伏星立牌、敌人死亡、星魂、敌方回合', () => {
  const doc = makeDoc();
  const { ctx, world, emitted } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  const st = mkState();
  // 瞄准 e1：e1 targeted、其余 targetable，聚焦圈本机色
  stg.update(mkVm(st, 'p1', { aim: { pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', legal: ['e1', 'e2', 'e3'], preview: null } }));
  assert.equal(part(world, 'e1', 'actor').getAttribute('data-hl'), 'targeted');
  assert.equal(part(world, 'e2', 'actor').getAttribute('data-hl'), 'targetable');
  const focus = findAll(world, (e) => (e.getAttribute('class') || '').startsWith('ts-stg-focus'))[0];
  assert.equal(focus.getAttribute('class'), 'ts-stg-focus ts-p1');
  assert.ok(shown(focus));
  // 伏星：2P 盖在 1P 身前（明牌：牌名 + 盖牌人色）
  st.players.p1.traps[0] = { uid: 'c19', id: 'guard', by: 'p2', age: 0 };
  // 将占哪一格来自 vm.aim.slots（= selectors.cardTargets 的 slots，stage 不另算"第一个空位"）
  stg.update(mkVm(st, 'p1', { aim: { pid: 'p1', uid: 'c2', id: 'guard', kind: 'trapOwner', slots: { p1: 1, p2: 0 }, target: 'p1', legal: ['p1', 'p2'], preview: null } }));
  const tr0 = one(world, 'data-ref', 'p1#t0'), tr1 = one(world, 'data-ref', 'p1#t1');
  assert.equal(tr0.getAttribute('data-st'), 'down');
  assert.equal(tr0.getAttribute('data-card'), 'guard');
  assert.equal(tr0.getAttribute('data-by'), 'p2');
  assert.equal(tr0.getAttribute('class'), 'ts-stg-trap ts-p2');
  assert.ok(tr0.textContent.includes('护星'));
  assert.equal(tr1.getAttribute('data-aim'), 'target', '将占的第一个空位');
  assert.equal(one(world, 'data-ref', 'p2#t0').getAttribute('data-aim'), 'legal');
  // 敌人死亡：命中区、意图、星痕都撤掉，槽位保留
  st.enemies[0].alive = false; st.enemies[0].hp = 0;
  const c1 = ctx.services.anchor('e1', 'chest');
  stg.update(mkVm(st, 'p1'));
  assert.equal(ctx.services.hitTest(c1.x, c1.y), null);
  assert.equal(ctx.services.figOf('e1').x, 960);
  const a1 = byAttr(world, 'data-ref', 'e1');
  assert.equal(a1.find((e) => e.getAttribute('data-ts') === 'actor').getAttribute('data-pose'), 'dead');
  assert.ok(a1.find((e) => e.getAttribute('data-ts') === 'intent').hasAttribute('hidden'));
  assert.ok(a1.find((e) => e.getAttribute('data-ts') === 'marks').hasAttribute('hidden'));
  // 星魂：2P 倒下 → 上浮、横扫只剩 1P 脚下
  st.players.p2.down = true; st.players.p2.hp = 0;
  st.enemies[1].intent = { move: 'ram', kind: 'attack', dmg: 8, hits: 1, target: 'p1' };
  stg.update(mkVm(st, 'p1'));
  const p2 = byAttr(world, 'data-ref', 'p2').find((e) => e.getAttribute('data-ts') === 'actor');
  assert.ok(p2.hasAttribute('data-down'));
  assert.equal(ctx.services.anchor('p2', 'chest').y, SC1.players.p2.chest.y - 24);
  const sweeps = findAll(world, (e) => e.getAttribute('class') === 'ts-stg-sweep');
  { const vh = mkVm(st, 'p1'); vh.hover = 'e3'; stg.update(vh); }   // 悬停横扫怪才显示（UI 动效统一 §11）
  assert.deepEqual(sweeps.map(shown), [true, false]);
  stg.update(mkVm(st, 'p1'));
  // 敌方回合：凝视线加粗、出手者白框；"？"揭晓后收成实线
  st.phase = 'enemy'; st.acting = 'e2';
  st.enemies[1].intent = { move: 'ram', kind: 'attack', dmg: 8, hits: 1, target: 'p1', cands: ['p1', 'p2'] };
  stg.update(mkVm(st, 'p1'));
  const g2 = byAttr(world, 'data-ref', 'e2').find((e) => e.getAttribute('data-ts') === 'gaze');
  assert.ok(g2.hasAttribute('data-strong') && g2.hasAttribute('data-acting'));
  assert.equal(g2.getAttribute('data-target'), 'p1');
  const main = findAll(g2, (e) => (e.getAttribute('class') || '').startsWith('m '))[0];
  assert.ok(shown(main));
  assert.equal(byAttr(world, 'data-ref', 'e2').find((e) => e.getAttribute('data-ts') === 'actor').getAttribute('data-hl'), 'acting');
  // 指针：委托在层容器上，只认 [data-hit]
  const hit = findAll(world, (e) => e.getAttribute('data-hit') === 'e3')[0];
  const l3 = world.children[2];
  for (const f of l3.listeners.get('click')) f({ target: hit });
  assert.deepEqual(emitted.at(-1), [UI.PICK, { ref: 'e3', button: 0 }]);
  for (const f of l3.listeners.get('pointerover')) f({ target: hit });
  assert.deepEqual(emitted.at(-1), [UI.HOVER, { ref: 'e3' }]);
});

test('stage：play 只放演出；speed 0 直接返回；前冲改锚点、cardMove 回位；连线只在刻印 / 引爆 / 回响时亮', async () => {
  const doc = makeDoc();
  const { ctx } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  const st = mkState();
  const vm = mkVm(st, 'p1', { speed: 50 });
  stg.update(vm);
  const S = ctx.services;
  const n0 = doc.anims.length;
  assert.equal(stg.play({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', cost: 1 }, mkVm(st, 'p1', { speed: 0 })), undefined);
  assert.equal(doc.anims.length, n0, 'speed 0 不放任何演出');
  const w0 = stg.stats.writes;
  const beat = stg.play({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', cost: 1 }, vm);
  assert.ok(beat && typeof beat.then === 'function');
  await beat;
  const pc = S.anchor('p1', 'chest');
  const ef = S.figOf('e1');
  assert.equal(pc.x, ef.box.x - 50, '前冲后胸口锚点跟着走');
  await stg.play({ type: EV.DAMAGE, src: 'p1', target: 'e1', amount: 6, blocked: 0, hpLoss: 6, hp: 24, block: 0, hit: 1, hits: 1, kind: 'attack' }, vm);
  assert.ok(doc.anims.some((a) => a.el.getAttribute('class') === 'ts-stg-a-fl'), '受击闪白');
  await stg.play({ type: EV.CARD_MOVE, pid: 'p1', uid: 'c1', id: 'strike', to: 'discard' }, vm);
  assert.deepEqual(S.anchor('p1', 'chest'), SC1.players.p1.chest, 'cardMove 后回位');
  assert.equal(stg.stats.writes, w0, 'play 不写 DOM 值');
  // 连线：decay / consume 不亮，echo / detonate 亮
  const linkAnims = () => doc.anims.filter((a) => a.el.getAttribute('data-ts') === 'link').length;
  const l0 = linkAnims();
  stg.play({ type: EV.MARK, target: 'e1', color: 'p1', delta: -1, value: 1, by: null, cause: 'decay' }, vm);
  stg.play({ type: EV.MARK, target: 'e1', color: 'p2', delta: -2, value: 0, by: 'p1', cause: 'consume' }, vm);
  assert.equal(linkAnims(), l0);
  stg.play({ type: EV.DETONATE, by: 'p1', target: 'e1', color: 'p2', layers: 2, bonus: 6 }, vm);
  stg.play({ type: EV.MARK, target: 'e1', color: 'p1', delta: 1, value: 3, by: 'p1', cause: 'echo' }, vm);
  assert.equal(linkAnims(), l0 + 2);
  // 敌人出手：点名前冲、出手结束回位；"？"先蓄势、揭晓后再冲
  await stg.play({ type: EV.ENEMY_ACT, eid: 'e1', move: 'zap', label: '放电', kind: 'attack' }, vm);
  assert.notDeepEqual(S.anchor('e1', 'foot'), { x: ef.x, y: ef.y });
  await stg.play({ type: EV.ENEMY_ACT_END, eid: 'e1' }, vm);
  assert.deepEqual(S.anchor('e1', 'foot'), { x: ef.x, y: ef.y });
  const e2f = S.figOf('e2');
  await stg.play({ type: EV.ENEMY_ACT, eid: 'e2', move: 'ram', label: '冲撞', kind: 'attack' }, vm);
  assert.deepEqual(S.anchor('e2', 'foot'), { x: e2f.x, y: e2f.y }, '"？"揭晓前不冲');
  await stg.play({ type: EV.TARGET_REVEAL, eid: 'e2', target: 'p2' }, vm);
  assert.equal(S.anchor('e2', 'foot').x, SC1.players.p2.box.x + SC1.players.p2.box.w + 50);
  // 伏星翻开、倒下、唤醒、死亡：都只放动画，返回节拍
  st.players.p1.traps[0] = { uid: 'c19', id: 'guard', by: 'p2', age: 1 };
  stg.update(vm);
  await stg.play({ type: EV.TRAP_FLIP, owner: 'p1', slot: 0, uid: 'c19', id: 'guard', by: 'p2', cause: 'trigger', src: 'e1' }, vm);
  await stg.play({ type: EV.DOWN, pid: 'p2' }, vm);
  await stg.play({ type: EV.REVIVE, pid: 'p2', by: 'p1', hp: 15, cost: 2 }, vm);
  await stg.play({ type: EV.DEATH, target: 'e3' }, vm);
  // 重开：残留的前冲保持被取消，锚点回到站位
  stg.play({ type: EV.BATTLE_START, snapshot: st }, vm);
  assert.deepEqual(S.anchor('e2', 'foot'), { x: e2f.x, y: e2f.y });
  // 所有动画关键帧里没有 NaN（桩会抛错），时长都是正数
  assert.ok(doc.anims.every((a) => a.o.duration > 0));
  assert.ok(!doc.anims.some((a) => a.o.iterations === Infinity), '没有无限循环动画');
});

test('stage：换遭遇（敌人名单变化）重建编队；destroy 撤掉 DOM 与服务', () => {
  const doc = makeDoc();
  const { ctx, world } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  stg.update(mkVm(mkState(), 'p1'));
  const st2 = mkState();
  st2.enemies = [E('e1', 'stalker', { intent: { kind: 'attack', dmg: 8, hits: 1, target: 'p2' } }), E('e2', 'stalker', { intent: { kind: 'defend', block: 5 } })];
  stg.update(mkVm(st2, 'p1'));
  assert.equal(byAttr(world, 'data-ts', 'actor').length, 4);
  assert.equal(ctx.services.figOf('e2').x, 1185);
  assert.equal(ctx.services.figOf('e3'), null);
  const it2 = byAttr(world, 'data-ts', 'intent')[1];
  assert.equal(it2.getAttribute('data-target'), '');
  assert.equal(findAll(it2, (e) => e.getAttribute('class') === 'ts-stg-i-num')[0].textContent, '5');
  stg.destroy();
  assert.equal(world.children.length, 0);
  assert.equal(ctx.services.figOf, undefined);
  assert.ok(ECLS.M);
});

test('stage：浮岩死亡并积岩重生在同一槽位时，意图牌不会被死掉的部件顶飞', () => {
  const doc = makeDoc();
  const { ctx, world } = mkCtx(doc);
  const stg = createStage();
  stg.mount(ctx);
  const st = mkState();
  const rockIntent = { move: 'throw', label: '投掷', kind: 'attack', dmg: 3, hits: 1, target: 'p1' };
  st.enemies = [
    E('e1', 'behemoth', { intent: { move: 'slam', label: '重砸', kind: 'attack', dmg: 12, hits: 1, target: 'p1' } }),
    E('e2', 'rock', { part: true, intent: rockIntent }),
    E('e3', 'rock', { part: true, intent: rockIntent }),
    E('e4', 'rock', { part: true, intent: rockIntent }),
  ];
  stg.update(mkVm(st, 'p1'));
  const top0 = parseFloat(part(world, 'e2', 'intent').style.top);
  // e2 连续碎掉两次、在原槽位重生两次，新浮岩的意图高度应保持与初始一致，不会被尸体叠高
  st.enemies[1].alive = false; st.enemies[1].hp = 0; st.enemies[1].intent = null;
  st.enemies.push(E('e5', 'rock', { part: true, intent: rockIntent }));
  stg.update(mkVm(st, 'p1'));
  const top1 = parseFloat(part(world, 'e5', 'intent').style.top);
  assert.equal(top1, top0, '第一次重生同槽浮岩意图不偏移');
  st.enemies[4].alive = false; st.enemies[4].hp = 0; st.enemies[4].intent = null;
  st.enemies.push(E('e6', 'rock', { part: true, intent: rockIntent }));
  stg.update(mkVm(st, 'p1'));
  const top2 = parseFloat(part(world, 'e6', 'intent').style.top);
  assert.equal(top2, top0, '第二次重生同槽浮岩意图不偏移');
});
