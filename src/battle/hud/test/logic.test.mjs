// hud 纯逻辑单测（node 直接跑：node src/battle/hud/test/logic.test.mjs）。不开浏览器。
import assert from 'node:assert/strict';
import {
  other, frac, previewSeg, pageInfo, endTurnView, readyView, pipAngles, star4, stripStep, placeTip, bannerOf, pileBumps,
  denyAnchor, resultView, encName, statusSig, statusValue, refName, findEnemy, soulDesc, phaseLabel, fallbackPile, reviveText, ENC_GROUPS, incomingLeft, trapNote,
} from '../logic.js';
import fs from 'node:fs';
import { ICON_KEYS, ICON_PATHS, ICON_OL } from '../icons.js';
import { ICON_COL } from '../../world_view.js';
import { hitsAny } from '../../../ui/avoid.js';
import { powerIcon, powerChips, powerTip, powerSig, POWER_MAX } from '../powers.js';
import { ENEMIES } from '../../../core/data/enemies.js';
import { HUD, W, H } from '../../layout.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('PASS', name); };

t('other', () => { assert.equal(other('p1'), 'p2'); assert.equal(other('p2'), 'p1'); });

t('frac 夹在 0..1，max 非正不出 NaN', () => {
  assert.equal(frac(30, 60), 0.5);
  assert.equal(frac(-5, 60), 0);
  assert.equal(frac(90, 60), 1);
  assert.equal(frac(10, 0), 0);
  assert.equal(frac(NaN, 10), 0);
  assert.equal(frac(5, NaN), 0);
});

t('previewSeg：扣血段与致死截断，复用输出对象', () => {
  const o = { x: 9, w: 9 };
  const r = previewSeg(36, 36, 6, o);
  assert.equal(r, o);
  assert.ok(Math.abs(o.x - 30 / 36) < 1e-9 && Math.abs(o.w - 6 / 36) < 1e-9);
  previewSeg(4, 36, 10, o);               // 伤害超过剩余血量：只画剩下的
  assert.equal(o.x, 0); assert.ok(Math.abs(o.w - 4 / 36) < 1e-9);
  previewSeg(36, 36, 0, o); assert.equal(o.w, 0);
  previewSeg(0, 36, 5, o); assert.equal(o.w, 0);
  previewSeg(10, 0, 5, o); assert.equal(o.w, 0);
});

t('pageInfo：空集 1 页、越界夹紧、末页不满', () => {
  assert.deepEqual(pageInfo(0, 12, 0), { pages: 1, page: 0, start: 0, end: 0 });
  assert.deepEqual(pageInfo(30, 12, 2), { pages: 3, page: 2, start: 24, end: 30 });
  assert.equal(pageInfo(30, 12, 9).page, 2);
  assert.equal(pageInfo(30, 12, -3).page, 0);
  assert.deepEqual(pageInfo(12, 12, 1), { pages: 1, page: 0, start: 0, end: 12 });
  // 契约：牌堆查看 6×2
  assert.equal(HUD.pileView.cols * HUD.pileView.rows, 12);
});

t('endTurnView 三态 + 结束', () => {
  const s = (phase, ready) => ({ phase, players: { p1: { ready }, p2: { ready: false } } });
  assert.equal(endTurnView(s('player', false), 'p1').mode, 'end');
  assert.equal(endTurnView(s('player', true), 'p1').mode, 'cancel');
  assert.equal(endTurnView(s('enemy', true), 'p1').mode, 'enemy');
  assert.equal(endTurnView(s('enemy', true), 'p1').enabled, false);
  assert.equal(endTurnView(s('won', false), 'p1').mode, 'over');
  assert.equal(endTurnView(s('lost', false), 'p1').enabled, false);
  assert.equal(endTurnView(null, 'p1').enabled, false);
});

t('readyView', () => {
  assert.equal(readyView({ ready: true }).kind, 'ready');
  assert.equal(readyView({ ready: false, down: true }).kind, 'soul');
  assert.equal(readyView({ ready: true, down: true }).kind, 'ready');   // 星魂也要准备：准备了就显示已准备
  assert.equal(readyView({ ready: false }).kind, 'wait');
});

t('pipAngles：3 颗 = −150/−90/−30，左右对称', () => {
  assert.deepEqual(pipAngles(3), [-150, -90, -30]);
  assert.deepEqual(pipAngles(1), [-90]);
  assert.deepEqual(pipAngles(0), []);
  for (const k of [2, 4, 5, 8]) {
    const a = pipAngles(k);
    assert.equal(a.length, k);
    assert.ok(Math.abs(a[0] + a[k - 1] + 180) < 1e-9, '对称于 −90');
    assert.ok(a[k - 1] - a[0] <= 200 + 1e-9);
  }
});

t('star4 路径闭合、无 NaN', () => {
  const d = star4(0, 0, 7, 1.7);
  assert.ok(d.startsWith('M0 -7') && d.endsWith('Z'));
  assert.ok(!/NaN|undefined/.test(d));
});

t('stripStep：10 张也放得进亮牌条', () => {
  const MC = HUD.miniCard, avail = HUD.revealL.w - 20;
  assert.equal(stripStep(5, avail, MC.w, MC.step), MC.step);
  const s10 = stripStep(10, avail, MC.w, MC.step);
  assert.ok(9 * s10 + MC.w <= avail + 1e-9);
  assert.equal(stripStep(1, avail, MC.w, MC.step), MC.step);
});

t('placeTip：先右、再左、再下、再上，且不出屏', () => {
  const w = 300, hh = 120, g = HUD.tip.gap;
  let p = placeTip({ x: 100, y: 100, w: 20, h: 20 }, w, hh, g, W, H);
  assert.equal(p.side, 'right'); assert.equal(p.x, 130);
  p = placeTip({ x: 1400, y: 100, w: 20, h: 20 }, w, hh, g, W, H);
  assert.equal(p.side, 'left'); assert.equal(p.x, 1400 - g - w);
  p = placeTip({ x: 0, y: 850, w: 1600, h: 20 }, w, hh, g, W, H);
  assert.equal(p.side, 'above');
  p = placeTip({ x: 0, y: 100, w: 1600, h: 20 }, w, hh, g, W, H);
  assert.equal(p.side, 'below');
  for (const r of [{ x: 1590, y: 890, w: 10, h: 10 }, { x: 0, y: 0, w: 5, h: 5 }, { x: 800, y: 450, w: 1, h: 1 }]) {
    const q = placeTip(r, w, hh, g, W, H);
    assert.ok(q.x >= 0 && q.x + w <= W && q.y >= 0 && q.y + hh <= H, JSON.stringify(q));
  }
});

t('placeTip + 保护区（合体技引导 v2 · Q3）：浮窗不进保护区；四面都碰就贴保护区外侧；没有保护区 = 老规则', () => {
  const w = 300, hh = 260, g = HUD.tip.gap;
  const zone = [{ x: 1028, y: 72, w: 416, h: 530 }];
  const panel = { x: 1296, y: 58, w: 280, h: 30 };   // 星位盘面板标题（旧位置）：右边放不下、左边 / 下面都压盘
  const p = placeTip(panel, w, hh, g, W, H, undefined, zone);
  assert.ok(!hitsAny(p.x, p.y, w, hh, zone), JSON.stringify(p));
  assert.equal(p.x, 1028 - g - w);
  const intent = { x: 1150, y: 80, w: 160, h: 40 };   // 首领意图牌（在保护区里）
  const q = placeTip(intent, w, 120, g, W, H, undefined, zone);
  assert.ok(!hitsAny(q.x, q.y, w, 120, zone), JSON.stringify(q));
  const free = { x: 100, y: 100, w: 20, h: 20 };
  assert.deepEqual(placeTip(free, w, 120, g, W, H, undefined, zone), placeTip(free, w, 120, g, W, H));
  assert.deepEqual(placeTip(panel, w, hh, g, W, H, undefined, null), placeTip(panel, w, hh, g, W, H));
});

t('能力小标（Q4）：图标按 vals 主键、1 层不写数字、多于 5 枚折成 +N、浮签合计', () => {
  assert.equal(powerIcon({ onBigDet: { str: 2 } }), 'str');
  assert.equal(powerIcon({ turnLoad: 1 }), 'load');
  assert.equal(powerIcon({ turnThorns: 2, tauntDouble: true }), 'thorns');
  assert.equal(powerIcon({}), 'buff');
  const P = (id, n, up) => ({ id, name: id, n, up: up || 0, vals: {}, text: 'x' });
  const two = powerChips([P('a', 2, 1), P('b', 1)]);
  assert.deepEqual(two.map((c) => [c.key, c.value]), [['pw:a', 2], ['pw:b', null]]);
  const many = powerChips([1, 2, 3, 4, 5, 6].map((i) => P('k' + i, 1)));
  assert.equal(many.length, POWER_MAX); assert.equal(many[POWER_MAX - 1].more, '+2');
  const tp = powerTip([P('a', 2, 1)], 'pw:a');
  assert.equal(tp.title, 'a ×2 · 能力'); assert.ok(/其中 1 张已升级/.test(tp.lines[1].text));
  assert.equal(powerTip([1, 2, 3, 4, 5, 6].map((i) => P('k' + i, 1)), 'pw+').lines.length, 6);
  assert.equal(powerSig([]), ''); assert.notEqual(powerSig([P('a', 1)]), powerSig([P('a', 2)]));
});

t('bannerOf：回合开始 / 敌方阶段出横幅，其余不出', () => {
  assert.equal(bannerOf({ type: 'turnStart', turn: 3 }).text, '第 3 回合');
  assert.equal(bannerOf({ type: 'phase', phase: 'enemy' }).kind, 'enemy');
  assert.equal(bannerOf({ type: 'phase', phase: 'player' }), null);
  assert.equal(bannerOf({ type: 'victory', turn: 3 }), null);
  assert.equal(bannerOf(null), null);
});

t('pileBumps：只跳本机、常量数组', () => {
  assert.deepEqual(pileBumps({ type: 'draw', pid: 'p1' }, 'p1'), ['draw']);
  assert.deepEqual(pileBumps({ type: 'draw', pid: 'p2' }, 'p1'), []);
  assert.deepEqual(pileBumps({ type: 'shuffle', pid: 'p1' }, 'p1'), ['draw', 'discard']);
  assert.deepEqual(pileBumps({ type: 'cardMove', pid: 'p1', to: 'exhaust' }, 'p1'), ['exhaust']);
  assert.deepEqual(pileBumps({ type: 'cardMove', pid: 'p1', to: 'trap' }, 'p1'), []);
  assert.equal(pileBumps({ type: 'draw', pid: 'p1' }, 'p1'), pileBumps({ type: 'draw', pid: 'p1' }, 'p1'));
  assert.ok(Object.isFrozen(pileBumps({ type: 'discardHand', pid: 'p1' }, 'p1')));
});

t('denyAnchor', () => {
  assert.equal(denyAnchor({ type: 'endTurn' }), 'endTurn');
  assert.equal(denyAnchor({ type: 'unready' }), 'endTurn');
  assert.equal(denyAnchor({ type: 'revealHand' }), 'reveal');
  assert.equal(denyAnchor({ type: 'revive' }), 'revive');
  assert.equal(denyAnchor({ type: 'soulAid', kind: 'mark' }), 'soul:mark');
  assert.equal(denyAnchor({ type: 'playCard' }), null);
  assert.equal(denyAnchor(null), null);
});

t('resultView', () => {
  assert.equal(resultView({ phase: 'won', turn: 4 }).outcome, 'won');
  assert.equal(resultView({ phase: 'lost', turn: 4 }).title, '失败');
  assert.equal(resultView({ phase: 'player' }), null);
});

t('encName：core 表 / 模拟器键名 / 查不到给空串', () => {
  assert.equal(encName({ ENCOUNTERS: { E1: { name: '浮游水母×2' } } }, 'E1'), '浮游水母×2');
  assert.equal(encName({ ENCOUNTERS: { 'H2 维护机+水母×2': {} } }, 'H2'), '维护机+水母×2');
  assert.equal(encName({ ENCOUNTERS: {} }, 'E3'), '');
  assert.equal(encName(null, 'E3'), '');
  assert.deepEqual(ENC_GROUPS.map((g) => g.ids.length), [3, 4]);
});

t('statusSig / statusValue', () => {
  assert.equal(statusSig([]), '');
  assert.equal(statusSig(null), '');
  const a = statusSig([{ key: 'str', value: 2, kind: 'buff' }, { key: 'lock', value: 'p1', kind: 'debuff' }]);
  assert.equal(a, 'str:2:buff|lock:p1:debuff');
  assert.notEqual(a, statusSig([{ key: 'str', value: 3, kind: 'buff' }, { key: 'lock', value: 'p1', kind: 'debuff' }]));
  assert.equal(statusValue({ key: 'vuln', value: 2 }), '2');
  assert.equal(statusValue({ key: 'lock', value: 'p2' }), '');
});

t('refName / findEnemy', () => {
  const s = { players: { p1: { name: '露缇亚' }, p2: { name: '诺瓦' } }, enemies: [{ id: 'e1', name: '浮游水母' }] };
  assert.equal(refName(s, 'p2'), '诺瓦');
  assert.equal(refName(s, 'e1'), '浮游水母');
  assert.equal(refName(s, 'p1#t1'), '露缇亚的伏星位');
  assert.equal(refName(s, 'e9'), '');
  assert.equal(refName(s, null), '');
  assert.equal(findEnemy(s, 'e1').name, '浮游水母');
  assert.equal(findEnemy(s, 'e2'), null);
});

t('soulDesc 用 selectors 给的数', () => {
  assert.equal(soulDesc({ kind: 'guard', amount: 3 }, '诺瓦'), '诺瓦 +3 格挡');
  assert.equal(soulDesc({ kind: 'draw', amount: 1 }, '诺瓦'), '诺瓦 抽 1 张');
  assert.ok(soulDesc({ kind: 'mark', amount: 1 }).includes('1 层'));
  assert.equal(soulDesc({ kind: 'guard', amount: 5 }), '搭档 +5 格挡');
});

t('phaseLabel / reviveText', () => {
  assert.equal(phaseLabel({ phase: 'enemy' }), '敌方行动');
  assert.equal(reviveText({ ok: true, cost: 2 }), '唤醒（2 能量）');
  assert.equal(reviveText({ ok: false, reason: 'energy', cost: 2 }), '唤醒（2 能量）');
  assert.equal(reviveText({ ok: false, reason: 'used', cost: 2 }), '唤醒已用过');
  assert.equal(reviveText(null), '唤醒');
});

t('fallbackPile：抽牌堆按 id 排序，不暴露顺序；其余保持原序，并保留强化', () => {
  const s = { players: { p1: { draw: [{ id: 'strike' }, { id: 'defend' }, { id: 'aim' }], discard: [{ id: 'z', uid: 'c1', up: 1 }, { id: 'a', uid: 'c2' }] } } };
  assert.deepEqual(fallbackPile(s, 'p1', 'draw'), [{ id: 'aim', up: false, uid: '' }, { id: 'defend', up: false, uid: '' }, { id: 'strike', up: false, uid: '' }]);
  assert.deepEqual(fallbackPile(s, 'p1', 'discard'), [{ id: 'z', up: true, uid: 'c1' }, { id: 'a', up: false, uid: 'c2' }]);
  assert.deepEqual(fallbackPile(s, 'p1', 'exhaust'), []);
  assert.deepEqual(fallbackPile(null, 'p1', 'draw'), []);
});

t('图标覆盖：意图主类 + 状态键 + 界面用', () => {
  const need = ['attack', 'defend', 'buff', 'debuff', 'special', 'none', 'str', 'weak', 'weakNext', 'vuln', 'clog', 'plating', 'lock',
    'block', 'energy', 'soul', 'reveal', 'hand', 'draw', 'discard', 'exhaust', 'guard', 'mark',
    'burn', 'taunt', 'thorns', 'fixedAim', 'ammo', 'transfer'];   // 闭环 v1.2
  for (const k of need) assert.ok(ICON_KEYS.includes(k), '缺图标 ' + k);
});

t('凛的状态图标：图形两两不同；深色描边三处同表（icons.js ICON_OL / hud.css --hud-ic-ol / world_view ICON_COL）（UI 图标 2026-11-23）', () => {
  const keys = ['frostWound', 'frozen', 'iceCrack', 'armor', 'edge', 'plating'];
  for (const k of keys) assert.ok(ICON_PATHS[k], '缺图标 ' + k);
  assert.equal(new Set(keys.map((k) => JSON.stringify(ICON_PATHS[k]))).size, keys.length, '有两个图标图形完全相同');
  assert.equal(new Set(keys.map((k) => ICON_PATHS[k][0][0])).size, keys.length, '有两个图标的外轮廓（第一条路径）相同：冻结 / 冰裂 / 晶簇曾经都是同一个六棱晶');
  for (const k of ICON_KEYS) if (ICON_PATHS[k].some((p) => p[1] === 2)) assert.ok(ICON_OL[k], k + ' 用了底衬（画法 2）却没登记描边色');
  const css = fs.readFileSync(new URL('../hud.css', import.meta.url), 'utf8');
  for (const [k, tok] of Object.entries(ICON_OL)) {
    assert.ok(ICON_PATHS[k], 'ICON_OL 里有不存在的键 ' + k);
    assert.match(css, new RegExp('\\.ts-hud-ic-' + k + '\\b[^{]*\\{[^}]*--hud-ic-ol:\\s*var\\(' + tok + '\\)'), 'hud.css 没给 ' + k + ' 配同一个描边色');
    assert.equal(ICON_COL[k], '--ice-light', k + '：带冰色描边的图标主体取亮冰色（两种地面都要读得出）');
  }
  assert.equal(ICON_COL.iceCrack, '--buff', '冰裂是敌人的增益，图标不取减益色');
});

t('图标覆盖：全部敌人招式的意图附带（extra）都有图标（玩法系统/坑.md #137）', () => {
  const miss = [];
  for (const [k, e] of Object.entries(ENEMIES)) for (const [mk, m] of Object.entries(e.moves || {})) for (const x of (m.extra || [])) if (!ICON_KEYS.includes(x)) miss.push(k + '.' + mk + ':' + x);
  assert.deepEqual(miss, []);
});

t('将受 N：伏星必定给的格挡算进去，可能给的单独标出（修 bug 岗 2026-11-21）', () => {
  const st = { phase: 'player', players: { p1: { block: 2, down: false }, p2: { block: 0, down: false } } };
  const g = { p1: { sure: 8, maybe: 5 }, p2: { sure: 0, maybe: 0 } };
  const R = { incoming: (s, pid, unk = true) => (pid === 'p1' ? (unk ? 20 : 12) : 6), trapGuard: (s, pid) => g[pid] };
  assert.equal(incomingLeft(R, st, 'p1'), '2–10');            // 12 − 2 − 8 … 20 − 2 − 8
  assert.equal(trapNote(R, st, 'p1'), '伏星 +8 已计 · +5 可能');
  assert.equal(trapNote(R, st, 'p1', true), '+8+5? 伏星');
  assert.equal(incomingLeft(R, st, 'p2'), 6);
  assert.equal(trapNote(R, st, 'p2'), '');
  g.p1 = { sure: 0, maybe: 4 };
  assert.equal(trapNote(R, st, 'p1'), '伏星 +4 可能');
  assert.equal(incomingLeft({ incoming: R.incoming }, st, 'p1'), '10–18');   // 没有 trapGuard（旧桩）= 旧口径
  g.p1 = { sure: 30, maybe: 0 };
  assert.equal(incomingLeft(R, st, 'p1'), 0);
});
console.log(`\nlogic: ${n} 组全部通过`);
