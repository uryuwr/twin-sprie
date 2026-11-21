/* cards 模块 · 纯 node 单测（不开浏览器）：node src/battle/cards/_test/cards.test.mjs
 * 覆盖：扇形布局（不遮说明文字、放大不高于 y540、悬停牌不横移）、纹章（确定性、无字面色值）、选目标判定、指令格式、
 *       以及用最小 DOM 桩空跑 createCards（mount / update / 点选 / 拖拽 / 伏星二选一 / 预备中 / 伏星悬停 / 详情 / 演出 / 静止零写入）。
 * DOM 桩：setAttribute / style / innerHTML 遇到 NaN、undefined 直接抛错（UI设计/范例.md #14 的做法）。 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FAN, fanLayout, fanMetrics, slotTf, arrowGeom, prepLineD } from '../fan.js';
import { motifOf, emblemSVG, hash32 } from '../emblem.js';
import { buildCard, frameSVG, defsSVG, rarityTier, labelOf, SIZES } from '../card.js';
import {
  refOwner, mapRef, legalRef, defaultTarget, decideClick, decidePick, buildCmd, hintText, previewTag, aoeTags, TEXT,
} from '../targeting.js';
import { createCards } from '../index.js';
import { HUD, H as SH } from '../../layout.js';
import { UI, EV, CMD, REJECT_TEXT } from '../../contracts.js';
import { MO, EASE4 } from '../../shared.js';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.log('FAIL ' + msg + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
}
const BAD = /NaN|undefined/;
if (process.env.SELFCHECK) ok(false, "故意失败（自检）", 1);

/* ======================= 1. 扇形布局 ======================= */
{
  const CW = HUD.card.w, CH = HUD.card.h;
  const base = { ax: HUD.hand.x, aw: HUD.hand.w, cw: CW, ch: CH, bottom: SH - FAN.bottomPad - FAN.arcMax,
    bigScale: HUD.hover.w / CW, bigBottom: HUD.hover.y + HUD.hover.h, hoverIdx: -1, selIdx: -1, selMode: null };
  const out = [];
  for (let n = 1; n <= 10; n++) {
    const m = fanLayout(n, base, out);
    const pad = FAN.textPad * m.s;
    for (let i = 0; i < n; i++) {
      const it = out[i];
      ok(Number.isFinite(it.x) && Number.isFinite(it.by) && Number.isFinite(it.sc), `n=${n} i=${i} 坐标有限`, it);
      ok(it.by <= SH + 0.01, `n=${n} i=${i} 底边不出屏`, it.by);
      const w = CW * it.sc;
      ok(it.x - w / 2 >= base.ax - 0.01 && it.x + w / 2 <= base.ax + base.aw + 0.01, `n=${n} i=${i} 在手牌区内`, it.x);
      ok(!BAD.test(slotTf(it.x, it.by, it.rot, it.sc, CW, CH)), `n=${n} transform 无 NaN`);
    }
    const cover = n > 1 ? CW * m.s - m.step : 0;
    if (n <= 8) ok(cover <= pad + 1e-6, `n=${n} 相邻重叠 ≤ 说明留白`, { cover, pad, s: m.s });
    ok(m.s >= FAN.minScale - 1e-9 && m.s <= 1, `n=${n} 缩放在 [minScale,1]`, m.s);
    // 悬停：不横移；放大后顶边不高于 HUD.hover.y；邻牌只被压住留白
    const ref = out.slice(0, n).map((o) => o.x);
    for (let h = 0; h < n; h++) {
      fanLayout(n, Object.assign({}, base, { hoverIdx: h }), out);
      ok(Math.abs(out[h].x - ref[h]) < 1e-9, `n=${n} 悬停 ${h} 不横移`);
      const top = out[h].by - CH * out[h].sc;
      ok(top >= HUD.hover.y - 0.5, `n=${n} 悬停 ${h} 顶边 ≥ ${HUD.hover.y}`, top);
      ok(Math.abs(CW * out[h].sc - HUD.hover.w) < 0.01, `n=${n} 放大宽 = HUD.hover.w`);
      for (let i = 0; i + 1 < n; i++) {
        const a = out[i], b = out[i + 1];
        if (!a.big && !b.big) continue;
        const ov = (CW * a.sc + CW * b.sc) / 2 - (b.x - a.x);
        ok(ov <= pad + 1e-6, `n=${n} 悬停 ${h} 放大牌只压住邻牌留白`, { i, ov, pad });
      }
    }
    // 选中进入瞄准：缩回原位、抬高 raise
    if (n >= 2) {
      fanLayout(n, Object.assign({}, base, { selIdx: 1, selMode: 'raised' }), out);
      const plain = fanLayout(n, base, []);
      ok(out[1].raised && out[1].rot === 0, `n=${n} 瞄准中的牌 raised`);
    }
  }
  const g = arrowGeom(700, 600, 960, 420, 70);
  ok(!BAD.test(g.d + g.head) && g.d.startsWith('M700 600'), '箭头路径', g);
  ok(!BAD.test(prepLineD(215, 300, 960, 480)), '预备虚线路径');
}

/* ======================= 2. 纹章 ======================= */
{
  ok(motifOf({ type: 'attack', dmg: 6 }).main === 'slash', '打击 → 斩');
  ok(motifOf({ type: 'attack', dmg: 5, mark: 2 }).main === 'constellation' && motifOf({ type: 'attack', dmg: 5, mark: 2 }).n === 2, '星落斩 → 星图 2 星');
  ok(motifOf({ type: 'attack', dmg: 3, det: 3, fx: 'shot' }).main === 'reticle', '定位射击 → 准星');
  ok(motifOf({ type: 'skill', block: 5 }).main === 'shield', '防御 → 盾');
  ok(motifOf({ type: 'trap', trap: { when: 'attacked', block: 8 } }).main === 'seal', '护星 → 星阵');
  ok(motifOf({ type: 'skill', blockAny: 7 }).main === 'twin', '任选一人格挡 → 双盾');
  ok(motifOf({ type: 'power', str: 2, power: true }).main === 'rise', '力量 → 上升');
  ok(motifOf({ type: 'attack', dmg: 5, hits: 2 }).main === 'multi', '多段 → 连斩');
  ok(motifOf({ type: 'attack', dmg: 7, aoe: true }).main === 'sweep', '全体 → 横扫');
  ok(motifOf({ type: 'skill', block: 8, draw: 1 }).sub === 'fan', '抽牌次纹样');
  const defs = [
    { id: 'strike', type: 'attack', dmg: 6 }, { id: 'defend', type: 'skill', block: 5 }, { id: 'starMark', type: 'attack', dmg: 5, mark: 2 },
    { id: 'pinShot', type: 'attack', dmg: 3, det: 3, fx: 'shot' }, { id: 'guardStar', type: 'trap', trap: { when: 'attacked', block: 8, fallback: 3 } },
    { id: 'x1', type: 'power', str: 2 }, { id: 'x2', type: 'attack', dmg: 5, hits: 3 }, { id: 'x3', type: 'attack', dmg: 7, aoe: true, weak: 1 },
    { id: 'x4', type: 'skill', draw: 2 }, { id: 'x5', type: 'skill' }, {},
  ];
  const seen = new Set();
  for (const d of defs) {
    const a = emblemSVG(d), b = emblemSVG(d), c = emblemSVG(d, { bold: true });
    ok(a === b, '纹章确定 ' + d.id);
    ok(!BAD.test(a) && !BAD.test(c), '纹章无 NaN/undefined ' + d.id);
    ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(a + c), '纹章无字面色值 ' + d.id);
    ok(a !== c, '迷你版不同 ' + d.id);
    seen.add(a);
  }
  ok(seen.size === defs.length, '每张卡纹章不同');
  ok(emblemSVG({ type: 'attack', dmg: 6 }, { id: 'noIdA' }) !== emblemSVG({ type: 'attack', dmg: 9 }, { id: 'noIdB' }), '定义里没有 id 时按调用方给的 id 区分缓存');
  ok(hash32('strike') === hash32('strike') && hash32('a') !== hash32('b'), 'hash32');
}

/* ======================= 3. 品级 / 卡框 ======================= */
{
  const RA = { common: { label: '普通' }, uncommon: { label: '罕见' }, rare: { label: '稀有' } };
  const RB = { common: '普通', uncommon: '罕见', rare: '稀有' };
  ok(rarityTier(RA, 'rare') === 2 && rarityTier(RB, 'uncommon') === 1 && rarityTier(RB, 'common') === 0, '品级档位（两种写法）');
  ok(rarityTier({ common: { order: 0 }, rare: { order: 5 } }, 'rare') === 5, '品级显式 order');
  ok(labelOf(RA, 'rare') === '稀有' && labelOf(RB, 'common') === '普通' && labelOf(RB, 'nope') === '', '显示名 / 缺词不回退键名');
  for (const k of ['common', 'uncommon', 'rare']) for (let t = 0; t < 3; t++) for (const tr of [false, true]) {
    const s = frameSVG(k, t, tr);
    ok(!BAD.test(s) && !/#[0-9a-f]{3,8}\b|rgba?\(/i.test(s), `卡框无字面色值 ${k}/${t}/${tr}`);
    // 卡面合成 v1.1：渐变经 --rg 引用（layerSVG 在 style 里写 url(#ts-card-rg-<键>)）；结构按档位递进
    ok(t === 0 ? s.includes('ts-card-fr"') && !s.includes('ts-card-frw') : s.includes('ts-card-frw') && s.includes('ts-card-fo1'), `卡框按档位分结构 ${k}/${t}`);
  }
  ok(frameSVG('rare', 2, false).length > frameSVG('rare', 1, false).length && frameSVG('rare', 1, false).length > frameSVG('common', 0, false).length, '三档卡框结构递进');
  const d = defsSVG(RA);
  ok(d.includes('id="ts-card-rg-common"') && d.includes('var(--r-rare-4)') && d.includes('id="ts-card-gem"'), '共享渐变');
  // CSS 里不写字面色值
  const css = readFileSync(join(here, '..', 'cards.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(css), 'cards.css 无字面色值');
  ok(!/infinite/.test(css), 'cards.css 无 infinite 动画');
  ok(!/@keyframes\s+(?!ts-card-)/.test(css), 'keyframes 带前缀');
  for (const f of ['index.js', 'card.js', 'emblem.js', 'fan.js', 'targeting.js', 'art/frame.js', 'art/index.js', 'art/glyphs.js', 'art/duo.js', 'art/keys.js', 'art/fit.js', 'art/figures.js', 'art/bake.js', 'art/illust.js', 'art/illust_kit.js', 'art/illust_lutia.js', 'art/illust_gunner.js', 'art/illust_misc.js', 'art/seed.js', 'art/bake_worker.js']) {
    const src = readFileSync(join(here, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    ok(!/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![-\w])|rgba?\(/i.test(src), f + ' 无字面色值');
    ok(!/Math\.random|requestAnimationFrame|setInterval/.test(src), f + ' 无随机 / 常驻循环');
  }
}

/* ======================= 4. 选目标判定 ======================= */
const ST = () => ({
  phase: 'player', turn: 1,
  players: {
    p1: { id: 'p1', name: '露缇亚', hp: 75, maxHp: 75, energy: 3, maxEnergy: 3, down: false, ready: false, str: 0, weak: 0,
      hand: [{ uid: 'c1', id: 'strike' }, { uid: 'c2', id: 'defend' }, { uid: 'c3', id: 'starMark' }, { uid: 'c4', id: 'pinShot' }, { uid: 'c5', id: 'guardStar' }],
      traps: [null, null] },
    p2: { id: 'p2', name: '诺瓦', hp: 75, maxHp: 75, energy: 3, maxEnergy: 3, down: false, ready: false, str: 0, weak: 0,
      hand: [{ uid: 'c11', id: 'strike' }, { uid: 'c12', id: 'defend' }, { uid: 'c13', id: 'guardStar' }],
      traps: [null, null] },
  },
  enemies: [
    { id: 'e1', key: 'jelly', name: '浮游水母', hp: 0, maxHp: 30, alive: false, marks: { p1: 0, p2: 0 }, intent: null },
    { id: 'e2', key: 'spore', name: '孢子菇', hp: 30, maxHp: 30, alive: true, marks: { p1: 1, p2: 4 }, intent: null },
    { id: 'e3', key: 'crystal', name: '晶背甲兽', hp: 40, maxHp: 40, alive: true, marks: { p1: 5, p2: 0 }, intent: null },
  ],
});
{
  const st = ST();
  ok(refOwner('p1#t0') === 'p1' && refOwner('p2') === 'p2' && refOwner('e1') === null && refOwner('p12') === null && refOwner(null) === null, 'refOwner');
  ok(mapRef('trapOwner', 'p2#t1') === 'p2' && mapRef('player', 'p1#t0') === 'p1' && mapRef('enemy', 'p1#t0') === 'p1#t0', 'mapRef');
  ok(legalRef('trapOwner', 'p2#t1', ['p1', 'p2']) === 'p2' && legalRef('enemy', 'e1', ['e2', 'e3']) === null, 'legalRef');
  ok(defaultTarget(st, 'p1', 'enemy', ['e3', 'e2']) === 'e2', '默认目标 = 生成顺序第一个活着的合法敌人');
  ok(defaultTarget(st, 'p1', 'enemy', []) === undefined, '没有合法敌人 → undefined');
  ok(defaultTarget(st, 'p1', 'trapOwner', ['p2', 'p1']) === 'p1' && defaultTarget(st, 'p1', 'trapOwner', ['p2']) === 'p2', '伏星默认盖给自己，满了给搭档');
  ok(defaultTarget(st, 'p1', 'none', []) === null && defaultTarget(st, 'p1', 'allEnemies', []) === null, '无目标牌 → null');
  const can = { ok: true };
  ok(decideClick({ selected: false, pending: false, can, kind: 'enemy', refs: ['e2'], state: st, pid: 'p1' }).act === 'select', '第一下 = 选中');
  const d2 = decideClick({ selected: true, pending: false, can, kind: 'enemy', refs: ['e2', 'e3'], state: st, pid: 'p1' });
  ok(d2.act === 'play' && d2.target === 'e2', '再点同一张 = 打默认目标', d2);
  ok(decideClick({ selected: false, pending: false, can: { ok: false, reason: 'energy' }, kind: 'enemy', refs: [], state: st, pid: 'p1' }).reason === 'energy', '打不出 → 按 canPlay 原因拒绝、不选中');
  ok(decideClick({ selected: true, pending: true, can, kind: 'enemy', refs: ['e2'], state: st, pid: 'p1' }).act === 'ignore', '等回包的牌不能再点');
  const full = ST(); full.players.p1.traps = [{ uid: 'x', id: 'guardStar', by: 'p1', age: 0 }, { uid: 'y', id: 'guardStar', by: 'p2', age: 0 }];
  full.players.p2.traps = [{ uid: 'z', id: 'guardStar', by: 'p2', age: 0 }, { uid: 'w', id: 'guardStar', by: 'p2', age: 0 }];
  // 拒绝原因由调用方的 deny(target) 给（index.js 里 = selectors.check 拼好的指令的真原因）；这里核对传进去的目标对不对
  const asked = [];
  const deny = (t) => { asked.push(t); return t === 'p2' || t === 'p1' ? 'trapFull' : 'target'; };
  ok(decideClick({ selected: true, pending: false, can, kind: 'trapOwner', refs: [], state: full, pid: 'p1', deny }).reason === 'trapFull' && asked[0] === 'p1', '伏星没有可盖的人 → 问 core"盖给自己"的原因（trapFull）', asked);
  ok(decideClick({ selected: true, pending: false, can, kind: 'enemy', refs: [], state: st, pid: 'p1' }).reason === 'target', '无合法敌人、没给 deny → target');
  ok(decidePick({ kind: 'enemy', refs: ['e2'], ref: 'e2', button: 0, state: st }).target === 'e2', '点合法敌人 = 打出');
  ok(decidePick({ kind: 'enemy', refs: ['e2'], ref: 'p1', button: 0, state: st }).reason === 'target', '点角色 → target');
  asked.length = 0;
  ok(decidePick({ kind: 'trapOwner', refs: ['p1'], ref: 'p2#t0', button: 0, state: full, deny }).reason === 'trapFull' && asked[0] === 'p2', '点满了的伏星位 → 按"盖给它的主人"问 core（trapFull）', asked);
  ok(decidePick({ kind: 'trapOwner', refs: ['p1', 'p2'], ref: 'p2#t0', button: 0, state: st }).target === 'p2', '点伏星位 = 盖给它的主人');
  ok(decidePick({ kind: 'enemy', refs: ['e2'], ref: 'e2', button: 2, state: st }).act === 'cancel', '右键 = 取消');
  ok(decidePick({ kind: 'none', refs: [], ref: 'e3', button: 0, state: st }).act === 'play', '无目标牌点战场 = 打出');
  ok(decidePick({ kind: 'enemy', refs: ['e2'], ref: null, button: 0, state: st }).act === 'ignore', '点空白（有目标牌）= 忽略');
  const c1 = buildCmd('p1', 'c5', 'trapOwner', 'p2');
  ok(c1.type === CMD.SET_TRAP && c1.owner === 'p2' && !('target' in c1) && Object.keys(c1).length === 4, 'setTrap 指令只带 type pid uid owner', c1);
  const c2 = buildCmd('p1', 'c2', 'self', 'p1');
  ok(c2.type === CMD.PLAY_CARD && c2.target === null && Object.keys(c2).length === 4, '无目标牌 target 必须是 null', c2);
  ok(JSON.stringify(buildCmd('p2', 'c11', 'enemy', 'e2')) === '{"type":"playCard","pid":"p2","uid":"c11","target":"e2"}', '指令是纯 JSON、带 pid');
  ok(hintText('enemy', st, 'p1', ['e2', 'e3']).includes('孢子菇'), '提示带默认目标名');
  // 预估只格式化 core 的 preview（det / markGain 由 core 汇总：上限、每回合引爆 4 次、不配合组都已算进去），界面不另算
  const pv = { e2: { dmg: 17, blocked: 0, hpLoss: 17, lethal: false, blockGain: 0, det: 4, markGain: 0 } };
  const t1 = previewTag({ kind: 'enemy', target: 'e2', pv, state: st });
  ok(t1.main === '−17' && t1.sub.includes('引爆 4 层'), '预估：扣血 + 引爆层数（来自 preview.det）', t1);
  const t2 = previewTag({ kind: 'enemy', target: 'e3', pv: { e3: { dmg: 5, blocked: 0, hpLoss: 5, lethal: false, blockGain: 0, det: 0, markGain: 1 } }, state: st });
  ok(t2.main === '−5' && t2.sub === '星痕 +1', '预估：星痕层数来自 preview.markGain', t2);
  const t2b = previewTag({ kind: 'enemy', target: 'e3', pv: { e3: { dmg: 3, blocked: 0, hpLoss: 3, lethal: false, blockGain: 0, det: 0, markGain: 0 } }, state: st });
  ok(!t2b.sub.includes('引爆'), '预估：core 说没引爆（例如本回合已被引爆 4 次）就不写引爆', t2b);
  ok(previewTag({ kind: 'enemy', target: 'e3', pv: null, state: st }).sub === '', '预估：busy 时 preview 为 null → 不显示标签');
  const t3 = previewTag({ kind: 'enemy', target: 'e2', pv: { e2: { dmg: 40, blocked: 2, hpLoss: 30, lethal: true, det: 0, markGain: 0 } }, state: st });
  ok(t3.sub.includes(TEXT.tagLethal) && !t3.sub.includes('星痕') && t3.sub.includes('格挡 2'), '预估：击败时不显示刻印', t3);
  ok(previewTag({ kind: 'player', target: 'p2', pv: { p2: { blockGain: 8 } }, state: st }).main === '+8 格挡', '预估：格挡');
  ok(previewTag({ kind: 'trapOwner', target: 'p2', pv: null, state: st }).sub.includes('诺瓦'), '预估：伏星盖给谁');
}

/* ======================= 5. DOM 桩空跑 createCards ======================= */
function makeDom() {
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] || (this.listeners[t] = [])).push(f); },
    removeEventListener(t, f) { const a = this.listeners[t]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } },
    fire(t, e) { for (const f of (this.listeners[t] || []).slice()) f(e); } };
  const doc = { defaultView: win };
  function chk(k, v) { if (v === undefined || (typeof v === 'number' && Number.isNaN(v)) || BAD.test(String(v))) throw new Error('bad value ' + k + '=' + v); }
  function mkStyle() {
    const o = {};
    return new Proxy(o, { set(t, k, v) { chk(k, v); t[k] = v; return true; },
      get(t, k) { if (k === 'setProperty') return (n, v) => { chk(n, v); t[n] = v; }; return t[k]; } });
  }
  class El {
    constructor(tag, ns) { this.tagName = tag.toUpperCase(); this.ns = ns || null; this.ownerDocument = doc; this.childNodes = []; this.parentNode = null;
      this.attrs = new Map(); this.style = mkStyle(); this._cls = ''; this.listeners = {}; this._text = ''; this._html = ''; this.anims = []; }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v); }
    setAttribute(k, v) { chk(k, v); this.attrs.set(k, String(v)); if (k === 'class') this._cls = String(v); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i < 0) throw new Error('removeChild: not a child'); this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    get firstChild() { return this.childNodes[0] || null; }
    set textContent(v) { chk('text', v); this._text = String(v); this.childNodes = []; }
    get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join(''); }
    set innerHTML(v) { chk('html', v); this._html = String(v); this.childNodes = []; }
    get innerHTML() { return this._html; }
    addEventListener(t, f) { (this.listeners[t] || (this.listeners[t] = [])).push(f); }
    removeEventListener(t, f) { const a = this.listeners[t]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } }
    fire(t, e) { for (const f of (this.listeners[t] || []).slice()) f(e); }
    animate(kf, opt) {
      for (const k of kf) for (const key in k) chk('kf.' + key, k[key]);
      chk('dur', opt.duration);
      const a = { kf, opt, cancelled: false, cancel() { this.cancelled = true; }, finished: Promise.resolve() };
      this.anims.push(a);
      return a;
    }
    all(pred, out) { out = out || []; for (const c of this.childNodes) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
    get isConnectedTo() { let p = this; while (p.parentNode) p = p.parentNode; return p; }
  }
  doc.createElement = (t) => new El(t);
  doc.createElementNS = (ns, t) => new El(t, ns);
  doc.documentElement = new El('html');
  const stage = new El('div'), world = new El('div'), ui = new El('div');
  stage.appendChild(world); stage.appendChild(ui);
  return { win, doc, stage, world, ui, El };
}

const DATA = {
  RARITY: { common: { label: '普通' }, uncommon: { label: '罕见' }, rare: { label: '稀有' } },
  CARD_TYPES: { attack: '攻击', skill: '技能', power: '能力', trap: '伏星' },
  CARDS: {
    strike: { id: 'strike', name: '打击', type: 'attack', rarity: 'common', starter: true, cost: 1, target: 'enemy', art: 'strike', dmg: 6, kw: [] },
    defend: { id: 'defend', name: '防御', type: 'skill', rarity: 'common', starter: true, cost: 1, target: 'self', art: 'defend', block: 5, kw: ['block'] },
    starMark: { id: 'starMark', name: '星落斩', type: 'attack', rarity: 'common', starter: true, cost: 1, target: 'enemy', art: 'starMark', dmg: 5, mark: 2, kw: ['mark'] },
    pinShot: { id: 'pinShot', name: '定位射击', type: 'attack', rarity: 'common', starter: true, cost: 0, target: 'enemy', art: 'pinShot', fx: 'shot', dmg: 3, det: 3, kw: ['detonate'] },
    guardStar: { id: 'guardStar', name: '护星', type: 'trap', rarity: 'common', starter: true, cost: 1, target: 'player', art: 'guardStar', trap: { when: 'attacked', block: 8, fallback: 3 }, kw: ['trap', 'block'] },
    oath: { id: 'oath', name: '同心星誓', type: 'power', rarity: 'rare', duo: true, cost: 1, target: 'none', art: 'oath', str: 1, power: true, kw: ['str'] },
  },
};
function findInst(s, pid, key) {
  const P = s.players[pid];
  for (const c of P.hand) if (c.uid === key) return c;
  return null;
}
const RULES = {
  canPlay(s, pid, uid) {
    const P = s.players[pid];
    if (s.phase !== 'player') return { ok: false, reason: 'phase' };
    if (P.down) return { ok: false, reason: 'down' };
    if (P.ready) return { ok: false, reason: 'ready' };
    const c = findInst(s, pid, uid);
    if (!c) return { ok: false, reason: 'notInHand' };
    if (DATA.CARDS[c.id].cost > P.energy) return { ok: false, reason: 'energy' };
    return { ok: true };
  },
  cardTargets(s, pid, uid) {
    const c = findInst(s, pid, uid);
    const d = DATA.CARDS[c ? c.id : uid];
    if (d.type === 'trap') return { kind: 'trapOwner', refs: ['p1', 'p2'].filter((id) => !s.players[id].down && s.players[id].traps.some((t) => !t)) };
    if (d.target === 'enemy') return { kind: 'enemy', refs: s.enemies.filter((e) => e.alive).map((e) => e.id) };
    if (d.target === 'player') return { kind: 'player', refs: ['p1', 'p2'].filter((id) => !s.players[id].down) };
    return { kind: d.target, refs: [] };
  },
  cardView(s, pid, key) {
    const c = findInst(s, pid, key);
    const id = c ? c.id : key;
    const d = DATA.CARDS[id];
    if (!d) throw new Error('no card ' + key);
    const P = s.players[pid];
    const txt = d.dmg ? '造成 <b class="' + (P.str ? 'up' : '') + '">' + (d.dmg + P.str) + '</b> 点伤害' : (d.block ? '获得 <b>' + d.block + '</b> 点格挡' : '效果');
    return { id, name: d.name, type: d.type, rarity: d.rarity, starter: !!d.starter, duo: !!d.duo, cost: d.cost, text: txt, kw: d.kw, art: d.art, fx: d.fx };
  },
  keyword(id) { return { name: '词' + id, text: '说明 ' + id }; },
  /** 桩：只覆盖界面会问的两种拒绝原因（伏星位满 / 目标无效）；真 check 在 core（与 apply 同序）。 */
  check(s, cmd) {
    if (cmd.type === 'setTrap') {
      const P = s.players[cmd.owner];
      if (!P || P.down) return { ok: false, reason: 'target' };
      if (P.traps.every((t) => t)) return { ok: false, reason: 'trapFull' };
      return { ok: true };
    }
    return { ok: false, reason: 'target' };
  },
  trapView(s, ref) { const i = ref.indexOf('#t'); const t = s.players[ref.slice(0, i)].traps[+ref.slice(i + 2)]; return t ? { id: t.id, by: t.by, age: t.age, left: 2 - t.age } : null; },
};

{
  const dom = makeDom();
  globalThis.window = dom.win;   // 桩里的 setTimeout 用 node 自带的
  const bus = {}, emitted = [], dispatched = [], tipCalls = [], layerCalls = [];
  const st = ST();
  st.enemies[0].alive = true; st.enemies[0].hp = 30;
  const vm = { state: st, local: 'p1', partner: 'p2', mode: 'hotseat', scene: {}, prep: { p1: null, p2: null }, aim: null, hover: null,
    pending: null, busy: false, speed: 0, rev: 1 };
  const FIG = {
    p1: { x: 430, y: 600, head: { x: 430, y: 368 }, chest: { x: 430, y: 482 } },
    p2: { x: 215, y: 492, head: { x: 215, y: 278.6 }, chest: { x: 215, y: 383.4 } },
    e1: { x: 960, y: 606, head: { x: 960, y: 374 }, chest: { x: 960, y: 494 } },
    e2: { x: 1072, y: 500, head: { x: 1072, y: 372 }, chest: { x: 1072, y: 437 } },
    e3: { x: 1185, y: 606, head: { x: 1185, y: 374 }, chest: { x: 1185, y: 494 } },
  };
  const services = {
    figOf: (r) => FIG[r] || null,
    anchor: (r, part) => { const o = r.indexOf('#t'); if (o > 0) { const f = FIG[r.slice(0, o)]; return { x: f.x + 78, y: f.y - 26 }; } const f = FIG[r]; return f ? (part === 'foot' ? { x: f.x, y: f.y } : f[part || 'chest']) : null; },
    hitTest: (x, y) => (Math.abs(x - 960) < 60 && y > 380 && y < 610 ? 'e1' : (Math.abs(x - 508) < 20 && Math.abs(y - 574) < 24 ? 'p1#t0' : null)),
    toDesign: (x, y) => ({ x, y }),
    tip: { show: (r, k) => tipCalls.push(['show', k]), hide: () => tipCalls.push(['hide']) },
    layers: { push: (el, fn) => layerCalls.push(['push', el, fn]), pop: (el) => layerCalls.push(['pop', el]) },
  };
  const cards = createCards();
  // 迷你控制器：SELECT / AIM 写回 vm 并 update（契约 §4 "UI 变化：只改 vm 的 ui 部分，四个模块 update(vm)"）
  function on(t, f) { (bus[t] || (bus[t] = [])).push(f); return () => { const a = bus[t]; a.splice(a.indexOf(f), 1); }; }
  function emit(t, p) {
    emitted.push([t, p]);
    for (const f of (bus[t] || []).slice()) f(p);
    if (t === UI.SELECT) { vm.prep[p.pid] = p.uid ? { uid: p.uid, id: findInst(st, p.pid, p.uid).id, target: null } : null; if (!p.uid) vm.aim = null; vm.rev++; cards.update(vm); }
    if (t === UI.AIM) {
      // 桩的预览按卡定义给 markGain（真预览由 core 的 clone + apply 汇总；cards 只格式化）
      const d = DATA.CARDS[findInst(st, p.pid, p.uid).id];
      vm.aim = { pid: p.pid, uid: p.uid, id: d.id, target: p.target, legal: RULES.cardTargets(st, p.pid, p.uid).refs, preview: p.target ? { [p.target]: { dmg: 6, blocked: 0, hpLoss: 6, lethal: false, blockGain: 0, det: 0, markGain: d.mark || 0 } } : null };
      vm.rev++; cards.update(vm);
    }
  }
  const ctx = { dom: { stage: dom.stage, world: dom.world, ui: dom.ui }, dispatch: (c) => dispatched.push(c), emit, on, rules: RULES, data: DATA, services, vm: () => vm };
  cards.mount(ctx);
  ok(typeof services.renderCard === 'function', 'mount 挂上 renderCard 服务');
  const layer = dom.ui.childNodes.find((c) => c.className === 'ts-cards');
  const dlayer = dom.ui.childNodes.find((c) => c.className === 'ts-detail');
  ok(!!layer && !!dlayer, 'mount 建 ts-cards / ts-detail 层');

  cards.update(vm);
  const hands = layer.all((c) => c.className === 'ts-card-hand');
  const h1 = hands.find((h) => h.getAttribute('data-pid') === 'p1'), h2 = hands.find((h) => h.getAttribute('data-pid') === 'p2');
  ok(h1.childNodes.length === 5 && h2.childNodes.length === 3, '两人各一个手牌容器', [h1.childNodes.length, h2.childNodes.length]);
  ok(h1.style.display === '' && h2.style.display === 'none', '只显示当前角色的手牌');
  ok(h1.childNodes.every((s) => s.getAttribute('data-ts') === 'card' && s.getAttribute('data-pid') === 'p1' && s.getAttribute('data-uid')), '手牌外层 data-ts=card + uid + pid');
  ok(h1.childNodes.every((s) => /^translate\(/.test(s.style.transform || '')), '手牌都有位置');
  const slot = (uid) => h1.childNodes.find((s) => s.getAttribute('data-uid') === uid) || h1.all(() => false)[0];
  const w0 = cards.stats.writes;
  vm.rev++; cards.update(vm); cards.update(vm);
  ok(cards.stats.writes === w0, '静止重复 update 零写入', cards.stats.writes - w0);

  // —— 点选 → 再点 = 打默认目标 ——
  const down = (el, x, y, btn) => el.fire('pointerdown', { button: btn || 0, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} });
  const wmove = (x, y) => dom.win.fire('pointermove', { clientX: x, clientY: y, buttons: 1 });
  const wup = (x, y) => dom.win.fire('pointerup', { clientX: x, clientY: y, buttons: 0 });
  const click = (uid) => { const s = slot(uid); down(s, 600, 800); wup(600, 800); };
  click('c1');
  const sel = emitted.filter((e) => e[0] === UI.SELECT);
  ok(sel.length === 1 && sel[0][1].pid === 'p1' && sel[0][1].uid === 'c1', '第一下点牌 → SELECT', sel);
  ok(emitted.some((e) => e[0] === UI.AIM && e[1].uid === 'c1' && e[1].target === null), '选中同时 AIM(null)，让控制器写合法目标');
  ok(slot('c1').getAttribute('data-sel') === 'big', '选中的牌放大', slot('c1').getAttribute('data-sel'));
  const hint = layer.all((c) => (c.className || '').includes('ts-card-hint'))[0];
  ok(hint.style.display === '' && hint.textContent.includes('浮游水母'), '选中提示带默认目标名', hint.textContent);
  ok(/scale\(1\.29/.test(slot('c1').style.transform), '放大 1.3×', slot('c1').style.transform);
  click('c1');
  ok(dispatched.length === 1 && JSON.stringify(dispatched[0]) === '{"type":"playCard","pid":"p1","uid":"c1","target":"e1"}', '再点同一张 = 打默认目标', dispatched);

  // —— 费用不足：不选中、发 DENY、显示原因 ——
  st.players.p1.energy = 0; vm.prep.p1 = null; vm.aim = null; vm.rev++; cards.update(vm);
  ok(slot('c2').getAttribute('data-off') === 'energy' && slot('c4').getAttribute('data-off') === null, '能量不足的牌 data-off=energy，0 费牌照常');
  emitted.length = 0;
  click('c2');
  const dn = emitted.find((e) => e[0] === UI.DENY);
  ok(dn && dn[1].cmd === null && dn[1].reason === 'energy' && dn[1].uid === 'c2' && !emitted.some((e) => e[0] === UI.SELECT), '打不出 → DENY(energy)，不选中', emitted);
  const deny = layer.all((c) => (c.className || '').includes('ts-card-deny'))[0];
  ok(deny.style.display === '' && deny.textContent === REJECT_TEXT.energy, '牌上方显示拒绝原因');
  ok(slot('c2').childNodes[0].anims.some((a) => a.opt.composite === 'add'), '牌抖一下（composite add）');
  // 控制器转发的拒绝（cmd 非空）也显示
  emit(UI.DENY, { cmd: { type: 'playCard', pid: 'p1', uid: 'c3', target: 'e1' }, pid: 'p1', uid: 'c3', reason: 'target' });
  ok(deny.textContent === REJECT_TEXT.target, '控制器转发的 DENY 显示原因');
  st.players.p1.energy = 3; vm.rev++; cards.update(vm);

  // —— 伏星：二选一 / 点伏星位 / 满位拒绝 ——
  dispatched.length = 0; emitted.length = 0;
  click('c5');
  const chooser = layer.all((c) => (c.className || '').includes('ts-card-chooser'))[0];
  ok(chooser.style.display === '', '伏星牌选中后出现"盖给自己 / 盖给搭档"');
  const btns = chooser.all((c) => c.tagName === 'BUTTON');
  ok(btns.length === 2 && btns[0].textContent === TEXT.trapSelf && btns[1].textContent.includes('诺瓦'), '二选一文案', btns.map((b) => b.textContent));
  btns[1].fire('click', {});
  ok(dispatched.length === 1 && JSON.stringify(dispatched[0]) === '{"type":"setTrap","pid":"p1","uid":"c5","owner":"p2"}', '盖给搭档 → setTrap owner=p2', dispatched);
  emit(UI.PICK, { ref: 'p1#t1', button: 0 });
  ok(dispatched.length === 2 && dispatched[1].owner === 'p1', '点自己的伏星位 → setTrap owner=p1', dispatched[1]);
  st.players.p2.traps = [{ uid: 'q1', id: 'guardStar', by: 'p2', age: 0 }, { uid: 'q2', id: 'guardStar', by: 'p1', age: 0 }];
  vm.rev++; cards.update(vm);
  ok(btns[1].getAttribute('data-off') === 'trapFull', '搭档伏星位满 → 按钮 data-off=trapFull');
  emitted.length = 0;
  emit(UI.PICK, { ref: 'p2#t0', button: 0 });
  ok(emitted.some((e) => e[0] === UI.DENY && e[1].reason === 'trapFull') && dispatched.length === 2, '点满了的伏星位 → DENY trapFull，不出牌');
  // Esc / 右键空白 = 取消选中
  emitted.length = 0;
  emit(UI.HOTKEY, { key: 'cancel' });
  ok(emitted.some((e) => e[0] === UI.SELECT && e[1].uid === null) && chooser.style.display === 'none', 'HOTKEY cancel → SELECT(null)');

  // —— 伏星位悬停：明牌卡面，边框 = 盖牌人 ——
  emit(UI.HOVER, { ref: 'p2#t1' });
  const tf = layer.all((c) => c.className === 'ts-card-trapface')[0];
  const box = tf.childNodes.find((c) => c.className === 'ts-card-trapbox');
  const face = box && box.childNodes[0];
  ok(tf.style.display === '' && face && face.getAttribute('data-id') === 'guardStar' && face.className.includes('ts-p1'), '伏星位悬停显示卡面（盖牌人 p1 色）', face && face.className);
  emit(UI.HOVER, { ref: null });
  ok(tf.style.display === 'none', '移开即收起');

  // —— 无目标牌：再点一次打出，target = null ——
  dispatched.length = 0;
  click('c2'); click('c2');
  ok(dispatched.length === 1 && dispatched[0].target === null && dispatched[0].uid === 'c2', '无目标牌再点一次 = 打出（target null）', dispatched);
  emit(UI.HOTKEY, { key: 'cancel' });

  // —— 点选后指针进战场：牌缩回 + 箭头；指着敌人出预估；点敌人出牌；回到手牌区又放大 ——
  dispatched.length = 0;
  click('c3');
  const ptrMove = (x, y) => dom.win.fire('pointermove', { clientX: x, clientY: y, buttons: 0 });
  ok(slot('c3').getAttribute('data-sel') === 'big', '点选后放大');
  const m3 = /translate\(([\d.]+)px,([\d.]+)px\)/.exec(slot('c3').style.transform);
  const c3x = parseFloat(m3[1]) + 84, c3top = HUD.hover.y;
  ptrMove(c3x, c3top - 20);
  ok(slot('c3').getAttribute('data-sel') === 'big', '指针在放大牌上方提示区：不缩回');
  ptrMove(700, 300);
  ok(slot('c3').getAttribute('data-sel') === 'aim', '指针进战场：牌缩回', slot('c3').getAttribute('data-sel'));
  const arrow2 = layer.all((c) => (c.getAttribute && (c.getAttribute('class') || '').includes('ts-card-arrow ')))[0];
  ok(arrow2.style.display === '' && arrow2.childNodes[1].getAttribute('points').startsWith('700,300 '), '箭头尖跟着指针', arrow2.childNodes[1].getAttribute('points'));
  emit(UI.HOVER, { ref: 'e2' });
  ok(vm.aim && vm.aim.target === 'e2', '指着合法敌人 → AIM e2');
  const tag2 = layer.all((c) => (c.className || '').includes('ts-card-tag'))[0];
  ok(tag2.style.display === '' && tag2.textContent.includes('−6'), '预估贴在目标上', tag2.textContent);
  emit(UI.HOVER, { ref: 'p2' });
  ok(vm.aim && vm.aim.target === null, '指着不合法目标 → AIM null');
  emit(UI.PICK, { ref: 'e2', button: 0 });
  ok(dispatched.length === 1 && dispatched[0].target === 'e2' && dispatched[0].uid === 'c3', '点敌人 = 打出', dispatched);
  emit(UI.HOVER, { ref: null });
  ptrMove(c3x, 820);
  ok(slot('c3').getAttribute('data-sel') === 'big', '指针回到手牌区：放大');
  emit(UI.HOTKEY, { key: 'cancel' });
  ok(!(dom.win.listeners.pointermove || []).length, '取消选中后不再跟踪指针');

  // —— 拖拽：有目标牌拖到敌人上松开 ——
  dispatched.length = 0; emitted.length = 0;
  down(slot('c3'), 900, 800); wmove(905, 760); wmove(940, 600); wmove(960, 450);
  ok(emitted.some((e) => e[0] === UI.SELECT && e[1].uid === 'c3'), '拖动即选中');
  ok(emitted.some((e) => e[0] === UI.AIM && e[1].target === 'e1'), '拖到敌人上 → AIM e1');
  const arrowG = layer.all((c) => (c.getAttribute && (c.getAttribute('class') || '').includes('ts-card-arrow ')))[0];
  ok(arrowG && arrowG.style.display === '', '拖进战场出箭头');
  ok(slot('c3').getAttribute('data-sel') === 'aim', '拖向目标时牌缩回（只留箭头）', slot('c3').getAttribute('data-sel'));
  const tag = layer.all((c) => (c.className || '').includes('ts-card-tag'))[0];
  ok(tag.style.display === '' && tag.textContent.includes('−6') && tag.textContent.includes('星痕 +2'), '目标上显示预估扣血与刻印层数', tag.textContent);
  wup(960, 450);
  ok(dispatched.length === 1 && dispatched[0].target === 'e1' && dispatched[0].uid === 'c3', '松开在敌人上 = 打出', dispatched);
  // 拖到空白松开：不出牌，保持选中
  dispatched.length = 0;
  down(slot('c3'), 900, 800); wmove(900, 700); wmove(700, 300); wup(700, 300);
  ok(dispatched.length === 0 && vm.prep.p1 && vm.prep.p1.uid === 'c3', '有目标牌拖到空白松开 → 不出牌、保持选中');
  emit(UI.HOTKEY, { key: 'cancel' });
  // 无目标牌拖进战场打出；拖回手牌区不出
  dispatched.length = 0;
  down(slot('c2'), 700, 800); wmove(700, 700); wmove(720, 400);
  ok(slot('c2').getAttribute('data-armed') === '', '无目标牌拖进战场：准备打出');
  wup(720, 400);
  ok(dispatched.length === 1 && dispatched[0].target === null, '无目标牌拖进战场松开 = 打出');
  emit(UI.HOTKEY, { key: 'cancel' });
  dispatched.length = 0;
  down(slot('c2'), 700, 800); wmove(700, 760); wmove(760, 700); wup(760, 700);
  ok(dispatched.length === 0, '无目标牌拖回手牌区松开 = 不出');
  emit(UI.HOTKEY, { key: 'cancel' });
  ok(!(dom.win.listeners.pointerup || []).length, '拖拽结束后 window 监听都摘掉');
  // 打不出的牌拖动：不选中，发 DENY
  st.players.p1.ready = true; vm.rev++; cards.update(vm); emitted.length = 0;
  down(slot('c1'), 600, 800); wmove(600, 700); wup(600, 700);
  ok(emitted.some((e) => e[0] === UI.DENY && e[1].reason === 'ready') && !emitted.some((e) => e[0] === UI.SELECT), '已准备时拖牌 → DENY ready');
  st.players.p1.ready = false; vm.rev++; cards.update(vm);

  // —— 等回包的牌压暗、不能再点 ——
  vm.pending = { pid: 'p1', uid: 'c4', cid: 1 }; vm.rev++; cards.update(vm);
  ok(slot('c4').getAttribute('data-pending') === '', 'pending 的牌 data-pending');
  emitted.length = 0; click('c4');
  ok(emitted.length === 0, 'pending 的牌点了没反应');
  vm.pending = null; vm.rev++; cards.update(vm);

  // —— 搭档"预备中"：头顶迷你牌 + 虚线 ——
  vm.prep.p2 = { uid: 'c11', id: 'strike', target: 'e2' }; vm.rev++; cards.update(vm);
  const prep = layer.all((c) => (c.className || '').startsWith('ts-card-prep '))[0] || layer.all((c) => c.className === 'ts-card-prep ts-p2')[0];
  ok(prep && prep.getAttribute('data-ts') === 'prep' && prep.getAttribute('data-pid') === 'p2' && prep.style.display === '', '搭档预备中迷你牌', prep && prep.className);
  const card = prep.childNodes.find((c) => c.getAttribute && c.getAttribute('data-ts') === 'cardView');
  ok(card && card.getAttribute('data-size') === 'prep' && card.style.width === HUD.prepCard.w + 'px', '预备中用 prep 尺寸');
  const pline = layer.all((c) => (c.getAttribute && (c.getAttribute('class') || '').startsWith('ts-card-prepline')))[0];
  ok(pline && pline.style.display === '' && /^M/.test(pline.getAttribute('d')), '有目标时虚线指过去');
  const ty = parseFloat(/translate\([\d.]+px,([\d.]+)px\)/.exec(prep.style.transform)[1]);
  ok(Math.abs(ty - (FIG.p2.head.y - HUD.prepCard.gap - HUD.prepCard.h)) < 0.06, '迷你牌底边 = 头顶锚点 − gap', ty);
  st.players.p2.ready = true; vm.rev++; cards.update(vm);
  ok(prep.style.display === 'none' && prep.getAttribute('data-ts') === null, '搭档已准备 → 不显示（也不留测试选择器）');
  st.players.p2.ready = false; vm.prep.p2 = null; vm.rev++; cards.update(vm);

  // —— 悬停：放大 + 关键词浮窗 ——
  tipCalls.length = 0;
  slot('c2').fire('pointerenter', {});
  ok(slot('c2').getAttribute('data-hover') === '' && /scale\(1\.29/.test(slot('c2').style.transform), '悬停放大 1.3×');
  ok(tipCalls.some((t) => t[0] === 'show' && t[1][0] === 'block'), '悬停出关键词浮窗');
  slot('c2').fire('pointerleave', {});
  ok(slot('c2').getAttribute('data-hover') === null && tipCalls.some((t) => t[0] === 'hide'), '移开收起');

  // —— 右键 = 卡牌详情（弹层栈）——
  let stopped = false;
  slot('c3').fire('contextmenu', { preventDefault() {}, stopPropagation() { stopped = true; } });
  const dt = dlayer.childNodes[0];
  ok(dt && dt.getAttribute('data-ts') === 'cardDetail' && stopped, '右键牌打开详情（并阻止冒泡成"取消"）');
  ok(layerCalls.length === 1 && layerCalls[0][0] === 'push' && layerCalls[0][1] === dt, '详情入弹层栈');
  const kwItems = dt.all((c) => c.className === 'ts-card-dt-k');
  ok(kwItems.length === 1 && kwItems[0].textContent.includes('词mark'), '详情列出关键词说明');
  const big = dt.all((c) => c.getAttribute && c.getAttribute('data-size') === 'detail')[0];
  ok(big && big.style.width === HUD.detail.w + 'px', '详情 1.8× 卡面');
  layerCalls[0][2]();            // 控制器按 Esc 关
  ok(dlayer.childNodes.length === 0, '弹层栈关掉详情');

  // —— 触屏长按 t4 = 卡牌详情（统一查看入口 inspect；零碎交互岗 2026-11-21）——
  {
    const tdown = (el, x, y) => el.fire('pointerdown', { pointerType: 'touch', button: 0, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} });
    const n0 = layerCalls.length, d0 = dispatched.length, e0 = emitted.filter((e) => e[0] === UI.SELECT).length;
    tdown(slot('c4'), 700, 800);
    await new Promise((r) => setTimeout(r, MO.t4 - 120));
    ok(dlayer.childNodes.length === 0, '长按未满 t4 不开详情');
    await new Promise((r) => setTimeout(r, 200));
    const dt2 = dlayer.childNodes[0];
    ok(dt2 && dt2.getAttribute('data-ts') === 'cardDetail' && dt2.getAttribute('data-id') === 'pinShot' && layerCalls.length === n0 + 1, '触屏长按 400ms = 卡牌详情（入弹层栈）', dt2 && dt2.getAttribute('data-id'));
    wup(700, 800);
    ok(dispatched.length === d0 && emitted.filter((e) => e[0] === UI.SELECT).length === e0, '长按看详情后松手不算点牌（不选中、不出牌）');
    layerCalls[layerCalls.length - 1][2]();
    // 长按途中手指移动超过 10px（在拖牌）→ 作废
    tdown(slot('c4'), 700, 800);
    slot('c4').fire('pointermove', { pointerType: 'touch', clientX: 730, clientY: 790 });
    await new Promise((r) => setTimeout(r, MO.t4 + 60));
    ok(dlayer.childNodes.length === 0, '长按途中移动 > 10px（拖牌）不开详情');
    wup(730, 790);
    if (vm.prep.p1) emit(UI.HOTKEY, { key: 'cancel' });
    // 鼠标按下（非触屏）不起长按计时
    down(slot('c4'), 700, 800);
    await new Promise((r) => setTimeout(r, MO.t4 + 60));
    ok(dlayer.childNodes.length === 0, '鼠标按住不触发长按（鼠标用右键）');
    wup(700, 800);
    if (vm.prep.p1) emit(UI.HOTKEY, { key: 'cancel' });
  }

  // —— "取消"屏幕按钮：选中 / 瞄准 / 伏星二选一 / 星魂之助选敌时出现，点了 = Esc ——
  {
    const cb = layer.all((c) => c.getAttribute && c.getAttribute('data-ts') === 'cardCancel')[0];
    ok(!!cb && cb.tagName === 'BUTTON' && cb.style.display === 'none', '没选牌时"取消"按钮藏着');
    ok(cb && cb.style.transform === 'translate(' + HUD.cancel.x + 'px,' + HUD.cancel.y + 'px)' && cb.style.width === HUD.cancel.w + 'px', '"取消"按钮位置 = layout.HUD.cancel');
    const ccss = readFileSync(join(here, '..', 'cards.css'), 'utf8');
    ok(HUD.cancel.w >= 64 && /\.ts-card-cancel::after\s*\{[^}]*height:\s*64px/.test(ccss), '"取消"命中区 ≥ 64（宽 ≥ 64，::after 竖向外扩到 64）', HUD.cancel);
    click('c3');
    ok(cb.style.display === '' && cb.textContent.includes(TEXT.cancel) && cb.textContent.includes('Esc'), '选中牌 → 出现"取消（Esc）"');
    emitted.length = 0;
    cb.fire('click', { stopPropagation() {} });
    ok(emitted.some((e) => e[0] === UI.HOTKEY && e[1].key === 'cancel') && emitted.some((e) => e[0] === UI.SELECT && e[1].uid === null), '点"取消" = 发 HOTKEY cancel → 取消选中', emitted.map((e) => e[0]));
    ok(cb.style.display === 'none', '取消后按钮收起');
    click('c5');
    ok(cb.style.display === '' && chooser.style.display === '', '伏星选给谁（二选一）时也有"取消"');
    emit(UI.HOTKEY, { key: 'cancel' });
    ok(cb.style.display === 'none', 'Esc 取消后按钮收起');
    vm.aim = { pid: 'p1', kind: 'soulMark', uid: null, target: null }; vm.rev++; cards.update(vm);
    ok(cb.style.display === '', '星魂之助选敌（vm.aim.kind = soulMark）时也有"取消"');
    vm.aim = null; vm.rev++; cards.update(vm);
    ok(cb.style.display === 'none', '星魂之助选敌结束 → 收起');
  }

  // —— 悬停放大 / 让位：t2 · enter 一次性过渡（speed > 0；不写 fill、不常驻）——
  {
    vm.speed = 1; vm.rev++; cards.update(vm);
    const s4 = slot('c4');
    const before = h1.childNodes.map((s) => s.anims.length);
    s4.fire('pointerenter', {});
    const fresh = h1.childNodes.map((s, i) => s.anims.slice(before[i]));
    const mine = fresh[h1.childNodes.indexOf(s4)];
    ok(mine.length === 1 && mine[0].opt.duration === MO.t2 && !mine[0].opt.fill && mine[0].kf.length === 2 && mine[0].kf[1].transform === s4.style.transform, '悬停的牌：t2 一次性过渡到放大位（不写 fill）', mine.map((a) => a.opt));
    ok(mine[0].opt.easing === EASE4.enter, '悬停过渡用 enter 缓动', mine[0].opt.easing);
    ok(fresh.filter((a, i) => i !== h1.childNodes.indexOf(s4)).some((a) => a.length === 1), '两侧让位的牌也补一段过渡');
    s4.fire('pointerleave', {});
    ok(s4.anims.length > before[h1.childNodes.indexOf(s4)] + 1, '移开：缩回也补一段过渡');
    vm.speed = 0; vm.rev++; cards.update(vm);
    const b2 = s4.anims.length;
    s4.fire('pointerenter', {}); s4.fire('pointerleave', {});
    ok(s4.anims.length === b2, 'speed 0（测试 / 跳过演出）不放过渡');
  }

  // —— renderCard 服务 ——
  for (const size of ['hand', 'mini', 'prep', 'detail']) {
    const el = services.renderCard('oath', { size, pid: 'p2' });
    ok(el.getAttribute('data-ts') === 'cardView' && el.getAttribute('data-id') === 'oath' && el.style.width === SIZES[size].w + 'px', 'renderCard ' + size);
    ok(el.hasAttribute('data-duo') && el.getAttribute('data-tier') === '2', 'renderCard 双人 / 稀有档位 ' + size);
  }
  ok(services.renderCard('guardStar', {}).hasAttribute('data-trap'), 'renderCard 伏星标记');

  // —— 切换角色：只换显示、整体重排 ——
  vm.local = 'p2'; vm.partner = 'p1'; vm.rev++; cards.update(vm);
  ok(h1.style.display === 'none' && h2.style.display === '' && h2.childNodes.every((s) => /^translate\(/.test(s.style.transform || '')), '切到 2P：显示 2P 手牌并排好');
  vm.local = 'p1'; vm.partner = 'p2'; vm.rev++; cards.update(vm);

  // —— 演出：抽牌飞入、出牌接管飞走、弃整手 ——
  vm.speed = 1;
  const ev1 = { type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e2', cost: 1 };
  const s1 = slot('c1');
  const p1 = cards.play(ev1, vm);
  ok(s1.getAttribute('data-ts') === 'cardFly' && s1.anims.length > 0, 'cardPlay：同步接管手牌元素并飞向目标');
  st.players.p1.hand = st.players.p1.hand.filter((c) => c.uid !== 'c1'); vm.rev++; cards.update(vm);
  ok(s1.parentNode === h1, '飞行中的元素不被 update 摘掉');
  ok(h1.all((c) => c.getAttribute && c.getAttribute('data-ts') === 'card').length === 4, '飞行中不算手牌');
  await p1;
  await Promise.resolve();
  ok(s1.parentNode === null && s1.getAttribute('data-ts') === 'card', '飞完交还（摘下、复原）');
  const ev2 = { type: EV.DRAW, pid: 'p1', cards: [{ uid: 'c1', id: 'strike' }], drawN: 4, discardN: 0 };
  st.players.p1.hand.push({ uid: 'c1', id: 'strike' });
  const p2 = cards.play(ev2, vm);
  vm.rev++; cards.update(vm);
  ok(s1.parentNode === h1 && s1.anims.some((a) => a.opt.fill === 'backwards'), '抽牌：复用同一元素，从抽牌堆飞入');
  await p2;
  const uids = st.players.p1.hand.map((c) => c.uid);
  const ev3 = { type: EV.DISCARD_HAND, pid: 'p1', uids };
  const flying = uids.map((u) => slot(u));
  const p3 = cards.play(ev3, vm);
  st.players.p1.hand = []; vm.rev++; cards.update(vm);
  ok(flying.every((s) => s.getAttribute('data-ts') === 'cardFly'), '弃整手：全部接管飞向弃牌堆');
  await p3; await Promise.resolve();
  ok(h1.childNodes.length === 0, '弃完手牌区为空');
  // speed 0：不放演出
  ok(cards.play({ type: EV.DRAW, pid: 'p1', cards: [{ uid: 'c2', id: 'defend' }] }, Object.assign({}, vm, { speed: 0 })) === undefined, 'speed=0 不放演出');

  // —— 静止：零写入 ——
  vm.speed = 0; vm.rev++; cards.update(vm);
  const w1 = cards.stats.writes;
  for (let i = 0; i < 5; i++) { vm.rev++; cards.update(vm); }
  ok(cards.stats.writes === w1, '静止零写入（演出后）', cards.stats.writes - w1);

  cards.destroy();
  ok(!dom.ui.childNodes.some((c) => c.className === 'ts-cards' || c.className === 'ts-detail') && services.renderCard === null, 'destroy 撤掉层与服务');
  ok(Object.values(bus).every((a) => a.length === 0), 'destroy 取消订阅');
}

/* ======================= 6. 随机操作空跑：不抛错、操作后静止零写入 ======================= */
{
  const dom = makeDom();
  globalThis.window = dom.win;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const st = ST();
  st.enemies[0].alive = true;
  const vm = { state: st, local: 'p1', partner: 'p2', mode: 'hotseat', scene: {}, prep: { p1: null, p2: null }, aim: null, hover: null,
    pending: null, busy: false, speed: 0, rev: 1 };
  const bus = {};
  let nDispatch = 0;
  const DBG = {};
  const FIGS = { p1: [430, 600], p2: [215, 492], e1: [960, 606], e2: [1072, 500], e3: [1185, 606] };
  const fig = (r) => { const f = FIGS[r]; return f ? { x: f[0], y: f[1], head: { x: f[0], y: f[1] - 232 }, chest: { x: f[0], y: f[1] - 118 } } : null; };
  const services = {
    figOf: fig,
    anchor: (r, part) => { const o = r.indexOf('#t'); const f = fig(o > 0 ? r.slice(0, o) : r); if (!f) return null; return o > 0 ? { x: f.x + 78, y: f.y - 26 } : (part === 'foot' ? { x: f.x, y: f.y } : f[part || 'chest']); },
    hitTest: (x, y) => { for (const k in FIGS) if (Math.abs(x - FIGS[k][0]) < 60 && y < FIGS[k][1] && y > FIGS[k][1] - 220) return k; return null; },
    toDesign: (x, y) => ({ x, y }),
  };
  let cards = null;
  const ctl = (t, p) => {
    if (t === UI.SELECT) { const c = p.uid ? findInst(st, p.pid, p.uid) : null; vm.prep[p.pid] = c ? { uid: p.uid, id: c.id, target: null } : null; if (!p.uid) vm.aim = null; }
    if (t === UI.AIM) { const c = p.uid ? findInst(st, p.pid, p.uid) : null; vm.aim = c ? { pid: p.pid, uid: p.uid, id: c.id, target: p.target, legal: [], preview: null } : null; if (c && vm.prep[p.pid]) vm.prep[p.pid].target = p.target; }
    vm.rev++; cards.update(vm);
  };
  const ctx = { dom: { stage: dom.stage, world: dom.world, ui: dom.ui }, rules: RULES, data: DATA, services, vm: () => vm,
    on: (t, f) => { (bus[t] || (bus[t] = [])).push(f); return () => {}; },
    emit: (t, p) => { DBG[t + (p && p.reason ? ':' + p.reason : '')] = (DBG[t + (p && p.reason ? ':' + p.reason : '')] || 0) + 1; for (const f of (bus[t] || []).slice()) f(p); ctl(t, p); },
    dispatch: (cmd) => {
      nDispatch++;
      // 迷你规则：出牌就从手里拿走（不校验，只为让界面走完整个流程）
      const P = st.players[cmd.pid];
      const i = P.hand.findIndex((c) => c.uid === cmd.uid);
      if (i < 0) return;
      const c = P.hand[i];
      const ev = { type: EV.CARD_PLAY, pid: cmd.pid, uid: c.uid, id: c.id, target: cmd.target || cmd.owner || null, cost: 1 };
      if (cmd.type === CMD.SET_TRAP) ev.slot = 0;
      const beat = cards.play(ev, vm);
      P.hand.splice(i, 1);
      if (vm.prep[cmd.pid] && vm.prep[cmd.pid].uid === c.uid) vm.prep[cmd.pid] = null;
      vm.rev++; cards.update(vm);
      return beat;
    },
  };
  cards = createCards();
  cards.mount(ctx);
  cards.update(vm);
  const layer = dom.ui.childNodes.find((c) => c.className === 'ts-cards');
  const visSlots = () => layer.all((c) => c.getAttribute && c.getAttribute('data-ts') === 'card' && c.getAttribute('data-pid') === vm.local);
  let uidN = 100, errors = 0;
  const ids = Object.keys(DATA.CARDS);
  for (let step = 0; step < 600; step++) {
    if (step % 5 === 0) await new Promise((r) => setTimeout(r, 0));   // 让飞完的牌交还（recycle）也跑到
    try {
      const r = rnd();
      const slots = visSlots();
      const s = slots.length ? pick(slots) : null;
      if (r < 0.12 && s) { s.fire('pointerdown', { button: 0, clientX: 600, clientY: 800, preventDefault() {} }); dom.win.fire('pointerup', { clientX: 600, clientY: 800, buttons: 0 }); }
      else if (r < 0.2 && s) { s.fire('pointerdown', { button: 0, clientX: 600, clientY: 800, preventDefault() {} }); dom.win.fire('pointermove', { clientX: 650, clientY: 700, buttons: 1 }); const tx = pick([960, 1072, 430, 700]), ty = pick([450, 300, 560, 800]); dom.win.fire('pointermove', { clientX: tx, clientY: ty, buttons: 1 }); dom.win.fire(rnd() < 0.9 ? 'pointerup' : 'blur', { clientX: tx, clientY: ty, buttons: 0 }); }
      else if (r < 0.28 && s) { s.fire(rnd() < 0.5 ? 'pointerenter' : 'pointerleave', {}); }
      else if (r < 0.36) { dom.win.fire('pointermove', { clientX: 200 + rnd() * 1200, clientY: 250 + rnd() * 640, buttons: 0 }); }
      else if (r < 0.44) ctx.emit(UI.HOVER, { ref: pick([null, 'e1', 'e2', 'e3', 'p1', 'p2', 'p1#t0', 'p2#t1']) });
      else if (r < 0.52) ctx.emit(UI.PICK, { ref: pick([null, 'e1', 'e2', 'p1', 'p2#t0']), button: pick([0, 0, 0, 2]) });
      else if (r < 0.56) ctx.emit(UI.HOTKEY, { key: 'cancel' });
      else if (r < 0.63) { const P = st.players[vm.local]; const cs = []; const k = 1 + Math.floor(rnd() * 5); for (let j = 0; j < k && P.hand.length < 10; j++) { const c = { uid: 'u' + (uidN++), id: pick(ids) }; P.hand.push(c); cs.push(c); } if (cs.length) { cards.play({ type: EV.DRAW, pid: vm.local, cards: cs }, vm); vm.rev++; cards.update(vm); } }
      else if (r < 0.65) { const P = st.players[vm.local]; const uids = P.hand.map((c) => c.uid); cards.play({ type: EV.DISCARD_HAND, pid: vm.local, uids }, vm); P.hand = []; vm.prep[vm.local] = null; vm.rev++; cards.update(vm); }
      else if (r < 0.7) { vm.local = vm.local === 'p1' ? 'p2' : 'p1'; vm.partner = vm.local === 'p1' ? 'p2' : 'p1'; vm.rev++; cards.update(vm); }
      else if (r < 0.74) { vm.speed = pick([0, 1, 2]); }
      else if (r < 0.78) { st.players[vm.local].energy = pick([0, 2, 3, 3, 3]); vm.rev++; cards.update(vm); }
      else if (r < 0.8) { st.players.p2.traps[pick([0, 1])] = rnd() < 0.5 ? null : { uid: 'tq', id: 'guardStar', by: pick(['p1', 'p2']), age: 0 }; vm.rev++; cards.update(vm); }
      else if (r < 0.82) { st.phase = pick(['player', 'player', 'player', 'player', 'enemy']); vm.rev++; cards.update(vm); }
      else if (r < 0.84 && s) { s.fire('contextmenu', { preventDefault() {}, stopPropagation() {} }); const d = dom.ui.childNodes.find((c) => c.className === 'ts-detail').childNodes[0]; if (d) d.fire('pointerdown', { button: 0 }); }
      else { vm.rev++; cards.update(vm); }
    } catch (e) {
      errors++;
      if (errors < 4) console.log('FUZZ step ' + step + ': ' + (e && e.stack || e));
    }
  }
  ok(errors === 0, '随机操作 600 步无异常', errors);
  if (process.env.FUZZDBG) console.log(DBG, 'hand', st.players.p1.hand.length, st.players.p2.hand.length);
  ok(nDispatch >= 5, '随机操作确实打出过牌', nDispatch);
  await new Promise((r) => setTimeout(r, 0));
  st.phase = 'player'; vm.speed = 0; vm.rev++; cards.update(vm);
  const w0 = cards.stats.writes;
  for (let i = 0; i < 4; i++) { vm.rev++; cards.update(vm); }
  ok(cards.stats.writes === w0, '随机操作后静止零写入', cards.stats.writes - w0);
  const bad = layer.all((c) => c.getAttribute && c.getAttribute('data-ts') === 'card' && c.getAttribute('data-pid') === vm.local);
  ok(bad.length === st.players[vm.local].hand.length, '可见手牌数 = 状态里的手牌数', [bad.length, st.players[vm.local].hand.length]);
  cards.destroy();
}

/* ======================= 7. 修 bug 岗 2026-11-21：群攻牌逐个敌人的预估 / 免费伏星用完后卡面费用刷新 ======================= */
{
  // aoeTags：只格式化 preview；活着且真的受影响的敌人各一枚，格式同单体
  const st = ST();
  const pv = { e2: { dmg: 9, blocked: 3, hpLoss: 6, lethal: false, blockGain: 0, det: 2, markGain: 0, calc: '6 + 引爆 = 9' }, e3: { dmg: 40, blocked: 0, hpLoss: 40, lethal: true, blockGain: 0, det: 0, markGain: 0 }, e1: { dmg: 5, hpLoss: 5 } };
  const tags = aoeTags({ pv, state: st });
  ok(tags.length === 2 && tags[0].ref === 'e2' && tags[1].ref === 'e3', '群攻预估：每个活着的敌人一枚（死了的 e1 不出）', tags);
  ok(tags[0].main === '−6' && tags[0].sub.includes('格挡 3') && tags[0].sub.includes('引爆 2 层') && tags[0].calc === '6 + 引爆 = 9', '群攻预估：格式同单体（扣血 / 格挡 / 引爆 / 算式）', tags[0]);
  ok(tags[1].sub.includes(TEXT.tagLethal), '群攻预估：击败', tags[1]);
  ok(aoeTags({ pv: null, state: st }).length === 0, '群攻预估：busy 时 preview 为 null → 没有标签');
}
{
  const dom = makeDom();
  globalThis.window = dom.win;
  const st = ST();
  st.enemies[0].alive = true; st.enemies[0].hp = 30;
  st.players.p1.hand.push({ uid: 'c6', id: 'nova' });
  st.players.p1.bc = { freeTraps: 0 };
  const D2 = Object.assign({}, DATA, { CARDS: Object.assign({}, DATA.CARDS, { nova: { id: 'nova', name: '星爆', type: 'attack', rarity: 'common', cost: 1, target: 'allEnemies', art: 'strike', dmg: 4, kw: [] } }) });
  // 桩的 cardView：伏星在"本场已免费次数 < 2"时 0 费（同 core costOf 的牧风人风铃口径）
  const R2 = Object.assign({}, RULES, {
    cardView(s, pid, key) {
      const v = RULES.cardView.call(this, s, pid, key);
      const P = s.players[pid];
      if (v.type === 'trap') v.cost = (P.bc ? P.bc.freeTraps | 0 : 0) < 2 ? 0 : D2.CARDS[v.id].cost;
      return v;
    },
    cardTargets(s, pid, uid) { const c = findInst(s, pid, uid); return c && c.id === 'nova' ? { kind: 'allEnemies', refs: ['e1', 'e2', 'e3'] } : RULES.cardTargets(s, pid, uid); },
    canPlay(s, pid, uid) { const c = findInst(s, pid, uid); return c && c.id === 'nova' ? { ok: true } : RULES.canPlay(s, pid, uid); },
  });
  const vm = { state: st, local: 'p1', partner: 'p2', mode: 'hotseat', scene: {}, prep: { p1: null, p2: null }, aim: null, hover: null, pending: null, busy: false, speed: 0, rev: 1 };
  const FIG = { p1: [430, 600], p2: [215, 492], e1: [960, 606], e2: [1072, 500], e3: [1185, 606] };
  const fig = (r) => { const f = FIG[r]; return f ? { x: f[0], y: f[1], head: { x: f[0], y: f[1] - 232 }, chest: { x: f[0], y: f[1] - 118 } } : null; };
  const services = { figOf: fig, anchor: (r, part) => { const f = fig(r); return f ? f[part || 'chest'] || { x: f.x, y: f.y } : null; }, hitTest: () => null, toDesign: (x, y) => ({ x, y }) };
  let cards = null;
  const bus = {};
  const AOE_PV = { e2: { dmg: 4, blocked: 0, hpLoss: 4, lethal: false, blockGain: 0, det: 0, markGain: 0 }, e3: { dmg: 6, blocked: 0, hpLoss: 6, lethal: false, blockGain: 0, det: 0, markGain: 0, calc: '4 + 易伤 2 = 6' } };
  const ctx = { dom: { stage: dom.stage, world: dom.world, ui: dom.ui }, rules: R2, data: D2, services, vm: () => vm,
    on: (t, f) => { (bus[t] || (bus[t] = [])).push(f); return () => {}; },
    emit: (t, p) => {
      for (const f of (bus[t] || []).slice()) f(p);
      if (t === UI.SELECT) { vm.prep[p.pid] = p.uid ? { uid: p.uid, id: findInst(st, p.pid, p.uid).id, target: null } : null; if (!p.uid) vm.aim = null; }
      if (t === UI.AIM) { const c = p.uid ? findInst(st, p.pid, p.uid) : null; vm.aim = c ? { pid: p.pid, uid: p.uid, id: c.id, target: p.target, legal: [], preview: c.id === 'nova' ? AOE_PV : null } : null; }
      vm.rev++; cards.update(vm);
    },
    dispatch: () => {} };
  cards = createCards();
  cards.mount(ctx);
  cards.update(vm);
  const layer = dom.ui.childNodes.find((c) => c.className === 'ts-cards');
  const h1 = layer.all((c) => c.className === 'ts-card-hand').find((h) => h.getAttribute('data-pid') === 'p1');
  const slot = (uid) => h1.childNodes.find((s) => s.getAttribute('data-uid') === uid);
  const costTxt = (uid) => { const el = slot(uid).all((c) => (c.className || '') === 'ts-card-cost')[0]; return el ? el.textContent : null; };
  ok(costTxt('c5') === '0', '免费伏星：开场卡面 0 费', costTxt('c5'));
  st.players.p1.bc.freeTraps = 2; vm.rev++; cards.update(vm);
  ok(costTxt('c5') === '1', '免费伏星用完：手里的伏星卡面刷新回 1 费（不等力量 / 虚弱变化）', costTxt('c5'));
  // 群攻牌：选中后每个受影响的敌人胸口一枚预估
  slot('c6').fire('pointerdown', { button: 0, clientX: 600, clientY: 800, preventDefault() {}, stopPropagation() {} });
  dom.win.fire('pointerup', { clientX: 600, clientY: 800, buttons: 0 });
  const vis = () => layer.all((c) => c.hasAttribute && c.hasAttribute('data-aoe') && c.style.display !== 'none');
  const ts = vis();
  ok(ts.length === 2 && ts.map((t) => t.getAttribute('data-ref')).join() === 'e2,e3', '群攻牌选中：e2 / e3 各一枚预估', ts.map((t) => t.getAttribute('data-ref')));
  ok(ts[1] && /−6/.test(ts[1].textContent) && /易伤/.test(ts[1].textContent) && /translate\(1185px,/.test(ts[1].style.transform), '群攻预估：数字 / 算式来自 preview、贴在该敌人胸口', ts[1] && [ts[1].textContent, ts[1].style.transform]);
  ctx.emit(UI.SELECT, { pid: 'p1', uid: null });
  ok(vis().length === 0, '取消选中：群攻预估全部收起');
  cards.destroy();
}

console.log(`cards 单测：${pass} 通过，${fail} 失败`);
if (fail) process.exitCode = 1;
