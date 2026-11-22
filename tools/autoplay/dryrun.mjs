/* 自动通关机器人 · 局内决策的纯 Node 空跑（不开浏览器，几秒）：node tools/autoplay/dryrun.mjs [局数=12] [幕数=1]
 * 用 tools/run/test_screens.mjs 同款的极小 DOM 桩渲染真界面 HTML，解析出 data-act / data-arg / data-off 当"可点清单"，
 * 交给 tools/autoplay/brain.mjs 决定点什么，再调界面模块的 act（与浏览器里点击走同一个处理函数）。战斗用假结果（掉一点血）。
 * 查：每局都能从开局物资走到目标幕的首领之后（不原地打转、不等不存在的东西）；打印覆盖到的节点类型 / 事件 / 操作。
 * 浏览器里的真点击、遮挡、排版由 tools/scenarios/autoplay.mjs 负责；这里只抓决策逻辑的死循环。 */
import * as flow from '../../src/run/flow.js';
import { eventById } from '../../src/run/events.js';
import * as B from './brain.mjs';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const escA = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
class E {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.kids = []; this._html = null; this._text = null; this.style = {}; this.className = ''; this.title = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  appendChild(c) { this.kids.push(c); return c; }
  set innerHTML(v) { this._html = String(v); this.kids = []; }
  get innerHTML() { return this._html || ''; }
  set textContent(v) { this._text = String(v); this.kids = []; }
  get outerHTML() {
    const a = Object.assign({}, this.attrs);
    if (this.className) a.class = this.className;
    const at = Object.entries(a).map(([k, v]) => ` ${k}="${escA(v)}"`).join('');
    const inner = this._html != null ? this._html : this._text != null ? this._text : this.kids.map((k) => k.outerHTML).join('');
    return `<${this.tag}${at}>${inner}</${this.tag}>`;
  }
}
globalThis.document = { createElement: (t) => new E(t), getElementById: () => null };
const { SCREENS } = await import('../../src/run/ui/screens/index.js');
const { rngOf } = await import('../../src/run/rng.js');
const { applyRunCmd } = await import('../../src/run/commands.js');
const { renderOverlay, overlayAct } = await import('../../src/run/ui/overlays.js');   // v1.8 星露：满了时的替换浮层

const N = Number(process.argv[2] || 12), ACTS = Number(process.argv[3] || 1);
const IDX0 = Math.max(0, Number(process.env.IDX0 || 0) | 0), FIRST = process.env.FIRST !== '0';   // 与浏览器场景同义：IDX0 = 第一个种子按第几个跑；FIRST=0 第一个种子也不是真实首局
const SEEDS = process.env.SEED ? process.env.SEED.split(',').map(Number) : null;   // SEED=1,2,3：按浏览器同一组局种子空跑（路线 / 事件与真跑同源，战斗是假结果）
const unq = (s) => (s == null ? null : s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
function inventory(html) {
  const inv = [], re = /<[^>]*?data-act="([^"]+)"[^>]*>/g;
  let m;
  while ((m = re.exec(html))) { const tag = m[0]; inv.push({ act: m[1], arg: unq((/data-arg="([^"]*)"/.exec(tag) || [])[1]), off: /data-off="/.test(tag), vis: true }); }
  return inv;
}
const COV = { types: new Set(), events: new Set(), evSt: new Set(), tags: new Set(), campN: 0 };
let fails = 0;
for (let g0 = 0; g0 < (SEEDS ? SEEDS.length : N); g0++) {
  const g = g0 + IDX0;
  const A = { run: null, menu: { screen: null }, ov: null, gen: 0, fit: { k: 1 }, render() {}, renderOv() {}, toast() {}, gain() {} };
  A.R = () => rngOf(A.run);
  A.cmd = (c) => applyRunCmd(A.run, c, A);
  A.next = () => flow.nextStep(A.run);
  A.screenName = () => (A.run ? (A.run.step ? A.run.step.t : 'map') : 'title');
  A.step = () => A.run.step;
  const chars = g % 2 ? { p1: 'gunner', p2: 'lutia' } : { p1: 'lutia', p2: 'gunner' };
  // 与浏览器场景同口径（autoplay.mjs prepPage）：SEED= 模式下第 1 个种子是真实首局（局外存档清空 → 第一幕固定伊瑟），其余"玩过 1 局"
  if (SEEDS && (g > 0 || !FIRST)) localStorage.setItem('ts_run_meta_v1', JSON.stringify({ pts: 0, segs: 0, runs: 1, best: 0, recentEv: [], recentBoss: [], tut: { v: 1, seen: {}, mode: 'off' } }));
  else localStorage.removeItem('ts_run_meta_v1');
  A.run = flow.newRun(SEEDS ? SEEDS[g0] : 1000 + g, chars, 'single');
  const evs = [];
  const mem = {};
  let steps = 0, waits = 0, last = '', battles = 0, out = '';
  const nodes = [];
  while (steps++ < 4000) {
    const run = A.run, name = A.screenName();
    if ((run.act || 1) > ACTS) { out = 'clear'; break; }
    if (name === 'result') { out = run.result && run.result.win ? 'clear' : 'defeat'; break; }
    if (name === 'battle') {
      battles++;
      const hp = {}, down = {};
      for (const p of flow.PIDS) { const P = run.P[p]; const h = Math.min(P.hp, 75); hp[p] = Math.max(1, h - 4 - (battles * 7 + g) % 13); down[p] = false; }
      flow.battleWon(run, { won: true, hp, down, passed: { p1: Math.min(run.P.p1.hp, 75), p2: Math.min(run.P.p2.hp, 75) } }, A);
      continue;
    }
    const S = SCREENS[name];
    let html = '';
    try { html = S.render(A); if (A.ov && A.ov.t === 'itemTake') html += renderOverlay(A); } catch (e) { console.log('FAIL render', name, e.message); fails++; break; }
    const a = B.runDecide({ screen: name, run: JSON.parse(JSON.stringify(run)), view: JSON.parse(JSON.stringify(run.step)), inv: inventory(html),
      dom: { planMode: false, mapBusy: false, pins: 0, chipOn: false, teamOpen: false, ov: null, op: run.op || 'p1', by: {}, menu: null }, seats: ['p1', 'p2'], lan: false, me: null, role: null, seedIdx: g, chars, cov: COV, mem: Object.assign(mem, { mapN: 0, plan: { 1: 1, 2: 1, 3: 1 } }) });
    const sig = name + JSON.stringify(run.step) + run.pos + run.op;
    if (a.kind === 'wait' || sig === last) { if (++waits > 30) { console.log(`FAIL 第 ${g} 局在 ${name} 原地打转：${a.why}`, JSON.stringify(run.step).slice(0, 300)); fails++; break; } } else waits = 0;
    last = sig;
    if (a.kind === 'wait') continue;
    if (a.kind === 'key') { if (a.key === 'Tab' && S.key) S.key(A, { key: 'Tab', repeat: false, preventDefault() {} }); continue; }
    if (name === 'map') { const k = a.node; COV.types.add(run.map.type[k]); nodes.push(run.map.type[k]); A.cmd({ t: 'vote', pid: 'p1', node: k }); continue; }
    if (name === 'event' && run.step.phase === 'choose') { const ev = eventById(run.step.ev); COV.events.add(ev.id); COV.evSt.add(ev.st); if (evs[evs.length - 1] !== ev.id + ev.st) evs.push(ev.id + ev.st); }
    COV.tags.add(name + '.' + a.act);
    if (A.ov && /^itemTake/.test(a.act)) { try { overlayAct(A, a.act, a.arg); } catch (e) { console.log('FAIL 浮层 act 抛错', a.act, e.message); fails++; break; } continue; }   // v1.8 星露浮层
    const f = S.act && S.act[a.act];
    if (!f) { console.log('FAIL 没有处理函数', name, a.act); fails++; break; }
    try { f(A, a.arg == null ? undefined : a.arg, null, null); } catch (e) { console.log('FAIL act 抛错', name, a.act, a.arg, e.message); fails++; break; }
  }
  if (!out) { console.log(`FAIL 第 ${g} 局没走完（${A.screenName()}，${steps} 步）`); fails++; }
  const bosses = (A.run.acts || []).map((a) => a.boss).concat((A.run.act || 1) <= ACTS ? [A.run.bossId] : []).filter(Boolean);
  console.log(`第 ${g} 局（种子 ${SEEDS ? SEEDS[g0] : 1000 + g}）${out || '未完'} · ${steps} 步 · 战斗 ${battles} · 节点 ${nodes.join('')} · 首领 ${bosses.join(' ')} · 事件 ${evs.join(' ')}`);
}
console.log('节点类型：', [...COV.types].join(' '), '· 事件：', [...COV.events].join(','), '· 结构：', [...COV.evSt].join('/'));
console.log('操作：', [...COV.tags].sort().join(' '));
console.log(`${fails ? 'FAIL' : 'PASS'} autoplay 决策空跑：${SEEDS ? SEEDS.length : N} 局，失败 ${fails}`);
process.exit(fails ? 1 : 0);
