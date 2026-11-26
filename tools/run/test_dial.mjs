// 星环拨转 v2 纯 Node 单测（零浏览器、零 DOM 依赖）：node tools/run/test_dial.mjs
import * as flow from '../../src/run/flow.js';
import * as dial from '../../src/run/dial.js';
import * as core from '../../src/core/index.js';
import { applyRunCmd, cmdOwner, RUN_REV } from '../../src/run/commands.js';
import { colOf, laneOf, routeTo, darkView } from '../../src/run/map.js';
import { actOf } from '../../src/run/acts.js';
import { removePrice, refreshPrice, genShop } from '../../src/run/shop.js';
import { rngOf } from '../../src/run/rng.js';
import { battleConfig } from '../../src/run/core_adapter.js';
import { runSum, cloneRun } from '../../src/net/protocol.js';
import * as PL from '../../src/run/plan.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; if (fails < 60) console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
const fx = { toast() {}, gain() {} };
const J = (x) => JSON.stringify(x);

// ============ 1. initDial & 纯数学工具 ============
check('RUN_REV === 12', RUN_REV === 12, RUN_REV);
check('initDial(1..3) 返回 3 充能', [1, 2, 3].every((a) => {
  const d = dial.initDial(a);
  return d && d.charges === 3 && d.maxCharges === dial.DIAL_MAX_CHARGES && J(d.rot) === '{}' && d.sonar === false;
}));
check('initDial(4) 返回 null', dial.initDial(4) === null);
check('mod 正负取模正确', dial.mod(-1, 6) === 5 && dial.mod(7, 6) === 1 && dial.mod(-6, 6) === 0);
check('netStepDiff 最短净格数', dial.netStepDiff(0, 1) === 1 && dial.netStepDiff(0, 5) === 1 && dial.netStepDiff(0, 4) === 2 && dial.netStepDiff(0, 3) === 3 && dial.netStepDiff(2, 2) === 0);
check('dialCost 累计多环净格数', dial.dialCost(dial.initDial(1), { 1: 1, 2: -1, 3: 4 }) === 4);

// ============ 2. physOf / zoneOf 与 UI 角度 100% 严格对齐 ============
{
  const run = flow.newRun(101, { p1: 'lutia', p2: 'gunner' }, 'single');
  check('newRun 初始化 dial（不耗随机数）', run.dial && run.dial.charges === 3 && run.lastZone === 'neutral');
  check('S / B 的 physOf 为 0、zoneOf 为 neutral', dial.physOf(run.map, run.dial, 'S') === 0 && dial.physOf(run.map, run.dial, 'B') === 0 && dial.zoneOf(run.map, run.dial, 'S') === 'neutral' && dial.zoneOf(run.map, run.dial, 'B') === 'neutral');
  let aligned = true;
  for (let c = 1; c <= run.map.cols; c++) {
    for (let l = 0; l < 6; l++) {
      const k = `${c},${l}`;
      for (let rot = 0; rot < 6; rot++) {
        const d = { charges: 3, maxCharges: 3, rot: { [c]: rot }, sonar: false };
        const z = dial.zoneOf(run.map, d, k);
        const deg = dial.angleOfNode(run.map, d, k);
        const zDeg = dial.zoneByDeg(deg);
        if (z !== zDeg) { aligned = false; break; }
      }
    }
  }
  check('奇偶层 zoneOf 与天球角度 zoneByDeg 在全列全槽全旋转下 100% 对齐', aligned);
  check('无 dial 或单线图 zoneOf 返回 neutral', dial.zoneOf(run.map, null, '1,0') === 'neutral' && dial.zoneOf({ cols: 4, line: true }, dial.initDial(1), '1,2') === 'neutral');
}

// ============ 3. applyDial 校验、扣费、拓扑重连与防死路 ============
{
  let noDeadEnd = true;
  for (let s = 1; s <= 30; s++) {
    const run = flow.newRun(200 + s, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    // 起点拨转 1、2、3 列
    const r1 = dial.applyDial(run, { 1: 1, 2: -1, 3: 1 });
    check(`种子 ${s} 起点拨转成功`, r1.ok && run.dial.charges === 0 && run.dial.rot[1] === 1 && run.dial.rot[2] === 5 && run.dial.rot[3] === 1, r1);
    check(`种子 ${s} 起点可达首领`, !!routeTo(run.map, 'S', 'B'));
    for (const k of run.map.kids.S || []) {
      if (!routeTo(run.map, k, 'B')) { noDeadEnd = false; break; }
    }
    // 再推进到第 4 层后拨转第 5、6 层
    const p4 = routeTo(run.map, 'S', run.map.nodes.find((n) => n.startsWith('4,'))) || [];
    if (p4.length > 1) {
      run.pos = p4[p4.length - 1]; run.floor = 4;
      run.dial.charges = 3;
      const beforePast = J(run.map.kids['1,' + laneOf(p4[1])]);
      const rBad = dial.applyDial(run, { 4: 1 });
      check(`种子 ${s} 不可拨转当前或已走过列`, !rBad.ok);
      const r2 = dial.applyDial(run, { 5: 2, 6: -1 });
      check(`种子 ${s} 中途拨转 5/6 列成功且从 pos 可达首领`, r2.ok && run.dial.charges === 0 && !!routeTo(run.map, run.pos, 'B'));
      check(`种子 ${s} 已走过列边不变`, J(run.map.kids['1,' + laneOf(p4[1])]) === beforePast);
    }
  }
  check('30 张随机星图拨转后均无死路（下游必可达 B）', noDeadEnd);

  // 边界拒绝
  const r0 = flow.newRun(55, { p1: 'lutia', p2: 'gunner' }, 'single');
  r0.steps = []; r0.step = null;
  check('空拨转拒绝', !dial.applyDial(r0, {}).ok);
  check('非整数拒绝', !dial.applyDial(r0, { 1: 1.5 }).ok);
  r0.dial.charges = 1;
  check('充能不足拒绝且状态不变', !dial.applyDial(r0, { 1: 2 }).ok && r0.dial.charges === 1 && J(r0.dial.rot) === '{}');
  // 计划与投票清理
  r0.dial.charges = 3;
  r0.plans = { p1: PL.recommend(r0.map, 'S', 'safe', { p1: r0.P.p1, p2: r0.P.p2 }).path, p2: [] };
  r0.mv = { at: 'S', p1: r0.map.kids.S[0], p2: null, split: false };
  dial.applyDial(r0, { 1: 1 });
  check('拨转后清空 mv 并通过 afterMove 修正 plans', r0.mv === null && (r0.plans.p1.length === 0 || (r0.map.kids.S || []).includes(r0.plans.p1[0])));
  // 第 4 幕不可拨
  const r4 = flow.newRun(56, { p1: 'lutia', p2: 'gunner' }, 'single');
  for (let a = 0; a < 3; a++) { r4.steps = []; r4.step = null; flow.nextAct(r4); }
  r4.steps = []; r4.step = null;
  check('第 4 幕 dial 为 null 且 applyDial 拒绝', r4.act === 4 && r4.dial === null && !dial.applyDial(r4, { 1: 1 }).ok);
}

// ============ 4. 声呐探测（第 3 幕）与 darkView ============
{
  const run = flow.newRun(303, { p1: 'lutia', p2: 'gunner' }, 'single');
  check('第 1 幕不可用声呐', !dial.canSonar(run) && !dial.applySonar(run).ok);
  run.steps = []; run.step = null; flow.nextAct(run);
  run.steps = []; run.step = null; flow.nextAct(run);
  run.steps = []; run.step = null;
  check('第 3 幕初始可用声呐', run.act === 3 && dial.canSonar(run) === true);
  run.P.p1.gold = 4; run.P.p2.gold = 20;
  const rs = dial.applySonar(run);
  check('声呐 10+10 不足由搭档补足（共扣 20 金）', rs.ok && run.P.p1.gold === 0 && run.P.p2.gold === 4 && run.dial.sonar === true, { rs, g1: run.P.p1.gold, g2: run.P.p2.gold });
  check('声呐开启后不可重复探测', !dial.canSonar(run) && !dial.applySonar(run).ok);
  const dv = darkView(run.map, 'S', !run.dial?.sonar ? actOf(3).dark : 0, actOf(3).fixed);
  check('声呐开启后 darkView 直接返回全亮原图', dv === run.map);
  run.P.p1.gold = 5; run.P.p2.gold = 5; run.dial.sonar = false;
  check('总金币 < 20 拒绝声呐', !dial.canSonar(run) && !dial.applySonar(run).ok);
}

// ============ 5. 局内天象扇区结算 & 指令层 & 联机确定性 ============
{
  // 星辉盛区：战斗金币 +30%、保底升级卡；精英战 +1 校准
  const run = flow.newRun(401, { p1: 'lutia', p2: 'gunner' }, 'single');
  run.steps = []; run.step = null;
  // 找一个第 1 层落在星辉盛区的槽位（或拨转过去）
  const k1 = run.map.nodes.find((k) => k.startsWith('1,'));
  const targetRot = dial.mod(0 - laneOf(k1), 6);
  if (targetRot !== 0) dial.applyDial(run, { 1: targetRot });
  check('目标节点旋转后进入星辉盛区', dial.zoneOf(run.map, run.dial, k1) === 'radiant');
  flow.enterNode(run, k1, fx);
  check('enterNode 记录 lastZone = radiant', run.lastZone === 'radiant');
  const gBefore = run.P.p1.gold;
  const cfg = battleConfig(run, run.step.enc, 1);
  flow.battleWon(run, { won: true, hp: cfg.hp, down: { p1: false, p2: false }, passed: cfg.hp }, fx);
  const gGain = run.P.p1.gold - gBefore;
  const cardRw = [run.step].concat(run.steps).find((s) => s && s.t === 'reward' && s.kind === 'card');
  check('星辉战斗金币约 +30%（普通战 14–18 → ≥ 18）', gGain >= 18, { gGain });

  // 精英返还 +1 校准
  run.steps = []; run.step = null;
  run.dial.charges = 1;
  run.step = { t: 'battle', kind: 'elite', enc: 'L1', bonus: 0 };
  run.lastZone = 'neutral';
  const cE = battleConfig(run, 'L1', 1);
  flow.battleWon(run, { won: true, hp: cE.hp, down: { p1: false, p2: false }, passed: cE.hp }, fx);
  check('击败精英返还 +1 校准充能', run.dial.charges === 2, run.dial.charges);

  // 星辉商店 85 折
  const rs = flow.newRun(402, { p1: 'lutia', p2: 'gunner' }, 'single');
  const rs0 = cloneRun(rs);
  rs.lastZone = 'radiant'; rs0.lastZone = 'neutral';
  const sDisc = flow.mkShop(rs, rngOf(rs), 0.85), sBase = flow.mkShop(rs0, rngOf(rs0), 1);
  rs.step = sDisc; rs0.step = sBase;
  check('星辉商店标价 85 折、删卡 85 折、刷新 85 折',
    sDisc.discount === 0.85
    && sDisc.shelf.p1[0].price === Math.max(1, Math.round(sBase.shelf.p1[0].price * 0.85))
    && removePrice(rs, 'p1') === Math.max(1, Math.round(removePrice(rs0, 'p1') * 0.85))
    && refreshPrice(rs, 'p1') === Math.max(1, Math.round(refreshPrice(rs0, 'p1') * 0.85)));

  // 星辉宝箱 +30% 金币
  const rc = flow.newRun(403, { p1: 'lutia', p2: 'gunner' }, 'single');
  const rc0 = cloneRun(rc);
  rc.steps = []; rc.step = { t: 'chest', locks: { p1: false, p2: false }, gold: 0, zone: 'radiant' };
  rc0.steps = []; rc0.step = { t: 'chest', locks: { p1: false, p2: false }, gold: 0 };
  applyRunCmd(rc, { t: 'unlock', pid: 'p1', who: 'both' }, fx);
  applyRunCmd(rc0, { t: 'unlock', pid: 'p1', who: 'both' }, fx);
  check('星辉宝箱金币 +30%', rc.step.gold === rc0.step.gold + Math.round(rc0.step.gold * 0.3), [rc.step.gold, rc0.step.gold]);

  // 第 2 幕夜蚀深阶不返还校准充能；星蚀扇区敌人生命 ×1.6、战后金币 +15%、保底 1 张稀有卡
  const r2 = flow.newRun(404, { p1: 'lutia', p2: 'gunner' }, 'single');
  r2.steps = []; r2.step = null; flow.nextAct(r2);
  r2.steps = []; r2.step = null;
  r2.dial.charges = 1;
  const k2 = r2.map.nodes.find((k) => k.startsWith('1,'));
  const rotEc = dial.mod(3 - laneOf(k2), 6); // odd col phys=3 -> eclipse
  if (rotEc !== 0) { r2.dial.charges = 3; dial.applyDial(r2, { 1: rotEc }); } // max net steps = 3
  r2.dial.charges = 1;
  flow.enterNode(r2, k2, fx);
  check('第 2 幕踏入星蚀暗区不再返还校准充能', r2.lastZone === 'eclipse' && r2.dial.charges === 1, [r2.lastZone, r2.dial.charges]);
  if (r2.step && r2.step.t === 'battle' && (r2.step.kind === 'fight' || r2.step.kind === 'elite')) {
    const cEc = battleConfig(r2, r2.step.enc, 99);
    const stEc = core.createBattle(cEc).state;
    const rNeu = cloneRun(r2); rNeu.lastZone = 'neutral';
    const cNeu = battleConfig(rNeu, r2.step.enc, 99);
    const stNeu = core.createBattle(cNeu).state;
    check('星蚀普通/精英战套用生命 ×1.6（不加攻击）', !!cEc.rules?.eclipseStrong && Math.abs(stEc.enemies[0].maxHp - Math.round(stNeu.enemies[0].maxHp * 1.6)) <= 2);
    const g0 = r2.P.p1.gold;
    flow.battleWon(r2, { won: true, hp: cEc.hp, down: { p1: false, p2: false }, passed: cEc.hp }, fx);
    const gEc = r2.P.p1.gold - g0;
    const rw = [r2.step].concat(r2.steps).find((s) => s && s.t === 'reward' && s.kind === 'card');
    check('星蚀战奖励保底 1 张稀有卡且金币 +15%', gEc >= 16 && rw && rw.cols.p1.opts.some((o) => core.CARDS[o.id].rarity === 'rare'), { gEc, opts: rw && rw.cols.p1.opts });
  }

  // 联机指令重放（dial + dialSonar）两端校验和一致
  const netA = flow.newRun(405, { p1: 'lutia', p2: 'gunner' }, 'net');
  netA.steps = []; netA.step = null;
  const netB = cloneRun(netA);
  check('cmdOwner(dial) === any', cmdOwner(netA, { t: 'dial', pid: 'p2', deltas: { 1: 1 } }) === 'any');
  const d1 = applyRunCmd(netA, { t: 'dial', pid: 'p1', deltas: { 1: 1 } }, fx, { by: 'p1' });
  const d2 = applyRunCmd(netB, { t: 'dial', pid: 'p1', deltas: { 1: 1 } }, fx, { by: 'p1' });
  check('联机两端执行 dial 后 runSum 一致', d1.ok && d2.ok && runSum(netA) === runSum(netB));

  // 存档迁移兼容
  const old = cloneRun(netA); old.mode = 'single'; delete old.dial; delete old.lastZone;
  const mig = flow.migrateRun(old);
  check('migrateRun 为旧档补全 dial 与 lastZone', mig && mig.dial && mig.dial.charges === 3 && mig.lastZone === 'neutral');
}

// ============ 6. 地图 UI HTML 渲染与 data-act 完整性检查 ============
{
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
      const a = Object.assign({}, this.attrs); if (this.className) a.class = this.className;
      const st = Object.entries(this.style).map(([k, v]) => k + ':' + v).join(';'); if (st) a.style = st;
      const at = Object.entries(a).map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join('');
      return `<${this.tag}${at}>${this._html != null ? this._html : this._text != null ? this._text : this.kids.map((k) => k.outerHTML).join('')}</${this.tag}>`;
    }
  }
  globalThis.document = { createElement: (t) => new E(t), getElementById: () => null };
  const { mapScreen } = await import('../../src/run/ui/screens/map.js');
  const GLOBAL_ACTS = new Set(['deck', 'settings', 'toTitle', 'team', 'cst', 'itemSlot', 'codex']);
  for (const act of [1, 2, 3, 4]) {
    const run = flow.newRun(600 + act, { p1: 'lutia', p2: 'gunner' }, 'single');
    for (let i = 1; i < act; i++) { run.steps = []; run.step = null; flow.nextAct(run); }
    run.steps = []; run.step = null;
    const A = { run, mapUi: null, net: null };
    const html = mapScreen.render(A);
    check(`第 ${act} 幕地图 render 无 undefined/NaN`, !/undefined|NaN|\[object Object\]/.test(html.replace(/data-[a-z-]+="[^"]*"/g, '')));
    check(`第 ${act} 幕默认模式 class 正确`, act <= 3 ? html.includes('is-dial') : !html.includes('is-dial'));
    const matches = [...html.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]);
    check(`第 ${act} 幕所有 data-act 均有处理器`, matches.every((a) => mapScreen.act[a] || GLOBAL_ACTS.has(a)), matches.filter((a) => !mapScreen.act[a] && !GLOBAL_ACTS.has(a)));
  }
}

// ============ 7. 去连线纯角度跃迁 & 火堆 / 精英单幕上限（≤ 3） ============
{
  const run = flow.newRun(777, { p1: 'lutia', p2: 'gunner' }, 'single');
  run.steps = []; run.step = null;
  const f0 = dial.dialFacingNodes(run.map, run.dial, 'S');
  check('起点正南 180° 前方仅囊括 ±65° 邻近星位（无需连线）', f0.length >= 2 && f0.every((k) => {
    const d = dial.angleOfNode(run.map, run.dial, k);
    return Math.min(dial.mod(d - 180, 360), dial.mod(180 - d, 360)) <= dial.DIAL_HOP_DEG + 30;
  }), f0);

  // 把 1 层原本在正北（0..60°）的节点拨转 3 格旋到正南（180°），验证立即可跃迁
  const c1 = run.map.nodes.filter((k) => k.startsWith('1,'));
  const far = c1.find((k) => !f0.includes(k));
  if (far) {
    const dRot = dial.mod(Math.round((180 - dial.angleOfSlot(1, laneOf(far))) / 60), 6);
    const rRot = dial.applyDial(run, { 1: dRot || 1 });
    check('拨转外环把远端星位旋入跃迁弧后立即可达', rRot.ok && dial.dialFacingNodes(run.map, run.dial, 'S').includes(far), { far, f: dial.dialFacingNodes(run.map, run.dial, 'S') });
  }

  // 精英 3/3 上限 + 空间补给站 3/3（含第 10 层门前必经 1 次，自由层最多 2 次）
  const rCap = flow.newRun(778, { p1: 'lutia', p2: 'gunner' }, 'single');
  const elites = rCap.map.nodes.filter((k) => rCap.map.type[k] === 'E').slice(0, 3);
  const camps = rCap.map.nodes.filter((k) => rCap.map.type[k] === 'C' && colOf(rCap.map, k) < rCap.map.cols).slice(0, 2);
  const finalCamp = rCap.map.nodes.find((k) => rCap.map.type[k] === 'C' && colOf(rCap.map, k) === rCap.map.cols);
  if (elites.length === 3) {
    rCap.path = ['S', ...elites];
    const extraE = rCap.map.nodes.find((k) => rCap.map.type[k] === 'E' && !elites.includes(k));
    if (extraE) check('单幕精英满 3 次后禁用其余精英', /3\/3/.test(dial.dialCapReason(rCap, extraE)), dial.dialCapReason(rCap, extraE));
  }
  if (camps.length === 2 && finalCamp) {
    rCap.path = ['S', ...camps];
    const extraFreeC = rCap.map.nodes.find((k) => rCap.map.type[k] === 'C' && colOf(rCap.map, k) < rCap.map.cols && !camps.includes(k));
    if (extraFreeC) check('单幕自由空间补给站满 2 次（含门前共 3 次）后禁用其余补给站', /补给/.test(dial.dialCapReason(rCap, extraFreeC)));
    check('门前第 10 层必经补给站不受自由上限锁死', dial.dialCapReason(rCap, finalCamp) === '');
  }
}

// ============ 8. 全幕推荐航线 & 拨环次数测算 ============
{
  const TEAM = { p1: { hp: 64, maxHp: 75, gold: 100 }, p2: { hp: 64, maxHp: 75, gold: 100 } };
  let allValid = true;
  for (let s = 1; s <= 15; s++) {
    const run = flow.newRun(800 + s, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    const recs = dial.dialRecommendAll(run, TEAM);
    for (const cat of PL.CATS) {
      const r = recs[cat.k];
      if (!r || !r.path.length || r.path[r.path.length - 1] !== 'B') { allValid = false; break; }
      if ((r.counts.E || 0) > dial.DIAL_ELITE_CAP || (r.counts.C || 0) > dial.DIAL_CAMP_CAP) { allValid = false; break; }
      // 校验按 visDeltas 拨转后，可见前4步可沿 dialFacingNodes 依次抵达
      const clone = cloneRun(run);
      if (r.plan.visCost > 0) {
        clone.dial.charges = Math.max(clone.dial.charges, r.plan.visCost);
        const ar = dial.applyDial(clone, r.plan.visDeltas);
        if (!ar.ok) { allValid = false; break; }
      }
      let cur = clone.pos;
      for (let i = 0; i < Math.min(4, r.path.length - 1); i++) {
        const nextK = r.path[i];
        const f = dial.dialReachSet(clone);
        if (!f.includes(nextK)) { allValid = false; break; }
        clone.pos = nextK; clone.path.push(nextK);
        cur = nextK;
      }
    }
  }
  check('15 张地图 6 类全幕推荐航线均可按统一可达规则 + visDeltas 顺畅拨转并严格遵守精英/补给 ≤3 上限', allValid);

  // 同环最近合法点防卡死兜底（不耗充能）与整环无合法点破限放行
  {
    const rd = flow.newRun(901, { p1: 'lutia', p2: 'gunner' }, 'single');
    rd.steps = []; rd.step = null;
    const c1 = rd.map.nodes.filter((k) => colOf(rd.map, k) === 1);
    const f0 = dial.dialFacingNodes(rd.map, rd.dial, 'S');
    const far = c1.find((k) => !f0.includes(k));
    if (f0.length && far) {
      for (const k of c1) rd.map.type[k] = f0.includes(k) ? 'E' : 'F';
      const elites3 = rd.map.nodes.filter((k) => colOf(rd.map, k) >= 2 && rd.map.type[k] === 'E').slice(0, 3);
      while (elites3.length < 3) {
        const cand = rd.map.nodes.find((k) => colOf(rd.map, k) >= 2 && !elites3.includes(k));
        rd.map.type[cand] = 'E'; elites3.push(cand);
      }
      rd.path = ['S', ...elites3];
      const reachLegal = dial.dialReachSet(rd);
      check('角度内全超限且同环有合法点时：最近合法点进入可走集合', reachLegal.length === 1 && !f0.includes(reachLegal[0]), { f0, reachLegal });
      for (const k of c1) rd.map.type[k] = 'E';
      const reachBreak = dial.dialReachSet(rd);
      check('整环均无合法点时：放行原 facing 允许破限', reachBreak.length === f0.length && f0.every((k) => reachBreak.includes(k)), { f0, reachBreak });
    }
  }
}

console.log(`${fails ? 'FAIL' : 'PASS'} test_dial：${passes} 项通过，${fails} 失败`);
process.exit(fails ? 1 : 0);
