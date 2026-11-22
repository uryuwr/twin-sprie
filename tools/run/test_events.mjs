// 地图事件 / 商店 / 营地 / 伊瑟之心代价 的纯 Node 单测（不开浏览器，约 2 秒）。
// 运行：node tools/run/test_events.mjs
// 覆盖：事件表完整性、每个事件每个选项（含组合）都能结算且数值对、出现条件与权重、本局不重复、最近两局减半、
//       投票 / 认领裁决、商店（价格、半价、买给搭档上限、标志牌、合购、删卡、刷新、信任折扣）、营地组合与守夜回报、
//       伊瑟之心（营地不能回血、虫洞只回 50%）、临时增益进出战斗、确定性；最后打印第一幕事件出现率与重复率统计。
import * as flow from '../../src/run/flow.js';
import { rngOf } from '../../src/run/rng.js';
import { EVENTS, AMBUSH, EVENT_RELICS, EV_ST, eventById, eventAllowed, pickEvent, resolveEvent, resolveVotes, resolveClaims, talkLines } from '../../src/run/events.js';
import * as SH from '../../src/run/shop.js';
import { ECON } from '../../src/run/data/run_data.js';
import { cardDef, battleConfig, relicDef, transferWhy } from '../../src/run/core_adapter.js';
import * as core from '../../src/core/index.js';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
const fx = { toast() {}, gain() {} };
const PIDS = ['p1', 'p2'];
const nm = (run) => (p) => flow.nameOf(run, p);

/** 一局走到地图上（开局物资随便分掉），可选：已打几场、给牌组塞一张可交换的牌。 */
function mkRun(seed, chars, o = {}) {
  const run = flow.newRun(seed, chars || { p1: 'lutia', p2: 'gunner' }, 'single');
  run.steps = []; run.step = null;
  run.battlesDone = o.battles || 0; run.fightsDone = o.battles || 0;
  if (o.trade) for (const p of PIDS) {
    const id = core.cardPool(run.P[p].ch, {}).find((x) => !transferWhy(x, 'trade'));
    flow.addCard(run, p, id);
  }
  if (o.hurt) PIDS.forEach((p) => { run.P[p].hp = run.P[p].maxHp - o.hurt; });
  if (o.gold != null) PIDS.forEach((p) => { run.P[p].gold = o.gold; });
  return run;
}
const clean = (lines) => lines.every((t) => typeof t === 'string' && t && !/undefined|NaN|\[object|\{p1\}|\{p2\}|\{self\}|\{other\}/.test(t));

// ============ 1. 事件表完整性 ============
check('？池事件 12–16 个', EVENTS.length >= 12 && EVENTS.length <= 16, EVENTS.length);
const ids = EVENTS.map((e) => e.id).concat(AMBUSH.id);
check('事件 id 不重复', new Set(ids).size === ids.length, ids);
check('旧编号 4 已退役', !ids.includes(4));
const stCount = {}; EVENTS.forEach((e) => { stCount[e.st] = (stCount[e.st] || 0) + 1; });
check('有 2–3 个默契 / 双人抉择（secret + 看组合的 each）', (stCount.secret || 0) >= 2 && (stCount.secret || 0) + EVENTS.filter((e) => e.st === 'each' && (e.combo || e.id === 7)).length >= 3, stCount);
check('伏击是事件形态（迎战 / 引开）', AMBUSH.ambush && AMBUSH.opts.some((o) => o.fx.some((f) => f.op === 'fight')));
for (const ev of EVENTS.concat([AMBUSH])) {
  check(`#${ev.id} 结构合法`, !!EV_ST[ev.st], ev.st);
  check(`#${ev.id} 文案长度（≤ 70 字）`, ev.text && ev.text.length <= 70, ev.text.length);
  check(`#${ev.id} 露缇亚 / 菲尔都有台词（≤ 22 字）`, ['lutia', 'gunner'].every((c) => ev.talk[c] && ev.talk[c].length <= 22), ev.talk);
  if (!ev.ambush) check(`#${ev.id} 层数窗口在 2–9`, ev.cols[0] >= 2 && ev.cols[1] <= 9 && ev.cols[0] <= ev.cols[1], ev.cols);
  for (const o of ev.opts) check(`#${ev.id}.${o.k} 有效果表`, Array.isArray(o.fx));
  const relicOps = JSON.stringify(ev).match(/"key":"(\w+)"/g) || [];
  for (const r of relicOps) { const k = r.split('"')[3]; check(`#${ev.id} 固定遗物 ${k} 已登记`, !!EVENT_RELICS[k]); }
  if (ev.st === 'secret') check(`#${ev.id} 暗选有默契结果`, ev.secret === 'same' ? !!ev.same : Object.values(ev.combo).some((c) => c.best));
}

// ============ 2. 每个事件、每个选项 / 组合都能结算 ============
function allChoices(ev) {
  if (ev.st === 'joint' || ev.st === 'claim') return ev.opts.flatMap((o) => (o.who ? PIDS.map((p) => ({ k: o.k, who: p })) : [{ k: o.k }]));
  const ks = ev.opts.map((o) => o.k), out = [{ single: true, k: ks[0] }];
  for (const a of ks) for (const b of ks) out.push({ p1: a, p2: b });
  return out;
}
let combos = 0;
for (const chars of [{ p1: 'lutia', p2: 'gunner' }, { p1: 'gunner', p2: 'lutia' }]) {
  for (const ev of EVENTS.concat([AMBUSH])) {
    for (const ch of allChoices(ev)) {
      const run = mkRun(300 + ev.id, chars, { battles: 4, trade: true, hurt: 20, gold: 200 });
      const before = JSON.stringify(run.P);
      let out;
      try { out = resolveEvent(run, rngOf(run), ev, ch, fx); } catch (e) { check(`#${ev.id} ${JSON.stringify(ch)} 结算不抛错`, false, e.message); continue; }
      combos++;
      check(`#${ev.id} 结果行干净`, clean(out.res), out.res);
      check(`#${ev.id} 生命 ≥ 1、金币 ≥ 0`, PIDS.every((p) => run.P[p].hp >= 1 && run.P[p].hp <= run.P[p].maxHp && run.P[p].gold >= 0), PIDS.map((p) => [run.P[p].hp, run.P[p].maxHp, run.P[p].gold]));
      for (const s of out.after) {
        if (s.t === 'reward') check(`#${ev.id} 奖励项都在表里`, PIDS.every((p) => s.cols[p].opts.every((x) => (s.kind === 'card' ? cardDef(x.id) : relicDef(x.id)))), s);
        else if (s.t === 'pick') check(`#${ev.id} 选牌步骤`, ['upgrade', 'remove', 'give'].includes(s.mode) && PIDS.includes(s.pid));
        else if (s.t === 'battle') check(`#${ev.id} 战斗步骤遭遇存在`, !!core.ENCOUNTERS[s.enc], s);
        else check(`#${ev.id} 未知插入步骤 ${s.t}`, false);
      }
      check(`#${ev.id} 存档 JSON 往返`, JSON.stringify(JSON.parse(JSON.stringify(run))) === JSON.stringify(run));
      if (ev.opts.find((o) => o.k === ch.k && /离开|切断|啾比带路/.test(o.label))) check(`#${ev.id} 离开不改状态`, JSON.stringify(run.P) === before);
    }
  }
}
check('结算组合数 > 120', combos > 120, combos);

// ============ 3. 定点数值 ============
{
  const run = mkRun(1); const hp0 = PIDS.map((p) => run.P[p].hp);
  resolveEvent(run, rngOf(run), eventById(1), { k: 'A' }, fx);
  check('#1 一起解救：两人各 −5', PIDS.every((p, i) => run.P[p].hp === hp0[i] - 5));
  check('#1 羽铃是共鸣遗物，两人都有', PIDS.every((p) => run.P[p].relics.some((r) => r.key === 'fawnBell')));
  const cfg = battleConfig(run, 'E1', 1);
  check('#1 羽铃进战斗（core 有 fawnBell）', cfg.relics.shared.includes('fawnBell'), cfg.relics);
}
{
  const run = mkRun(2, null, { hurt: 30 }); const g = run.P.p2.gold, h1 = run.P.p1.hp;
  const out = resolveEvent(run, rngOf(run), eventById(3), { k: 'A', who: 'p1' }, fx);
  check('#3 守桥：p1 −10、p2 +30 金', run.P.p1.hp === h1 - 10 && run.P.p2.gold === g + 30);
  const rw = out.after[0];
  check('#3 搭档得到本角色罕见卡三选一', rw && rw.cols.p2.opts.length === 3 && rw.cols.p1.none && rw.cols.p2.opts.every((x) => cardDef(x.id).rarity === 'uncommon' && cardDef(x.id).char === run.P.p2.ch), rw && rw.cols.p2.opts);
}
{
  const ev = eventById(9);
  const a = mkRun(3); const o1 = resolveEvent(a, rngOf(a), ev, { p1: 'A', p2: 'B' }, fx);
  check('#9 撑筏 + 潜水 = 潮汐月石（两人）', o1.combo === 'A+B' && PIDS.every((p) => a.P[p].relics.some((r) => r.key === 'tideStone')));
  const b = mkRun(3, null, { hurt: 30 }); const hb = b.P.p1.hp; resolveEvent(b, rngOf(b), ev, { p1: 'A', p2: 'A' }, fx);
  check('#9 都撑筏：各回 10', b.P.p1.hp === hb + 10);
  const c = mkRun(3); const gc = c.P.p1.gold, hc = c.P.p1.hp; resolveEvent(c, rngOf(c), ev, { p1: 'B', p2: 'B' }, fx);
  check('#9 都潜水：各 −4 +25', c.P.p1.gold === gc + 25 && c.P.p1.hp === hc - 4);
  const d = mkRun(3); const od = resolveEvent(d, rngOf(d), ev, { single: true, k: 'B' }, fx);
  check('#9 单人双控视为默契', od.combo === 'A+B');
}
{
  const ev = eventById(2);
  const a = mkRun(4, null, { hurt: 30 }); const h = a.P.p1.hp;
  const o = resolveEvent(a, rngOf(a), ev, { p1: '白', p2: '白' }, fx);
  check('#2 摘同一朵：各回 8 + 各一次自选升级', a.P.p1.hp === h + 8 && o.after.filter((s) => s.t === 'pick' && s.mode === 'upgrade').length === 2);
  const b = mkRun(4); const g = b.P.p1.gold;
  const ob = resolveEvent(b, rngOf(b), ev, { p1: '青', p2: '白' }, fx);
  check('#2 没猜中：各拿自己那朵（p1 +30 金、p2 随机升级 1 张）', b.P.p1.gold === g + 30 && b.P.p2.deck.filter((c) => c.up).length === 1 && !ob.after.length);
}
{
  const ev = eventById(8);
  const a = mkRun(5, null, { gold: 200 }); resolveEvent(a, rngOf(a), ev, { p1: 'B', p2: 'B' }, fx);
  check('#8 两人都凑：各付 70、得到共鸣遗物', a.P.p1.gold === 130 && a.P.p2.gold === 130 && a.P.p1.relics.some((r) => r.res && !r.start && !r.supply));
  const b = mkRun(5, null, { gold: 200 }); const ob = resolveEvent(b, rngOf(b), ev, { p1: 'A', p2: 'B' }, fx);
  check('#8 一人买、一人想凑：凑的不扣钱', b.P.p1.gold === 125 && b.P.p2.gold === 200 && ob.res.some((t) => t.includes('不扣钱')), ob.res);
  const c = mkRun(5, null, { gold: 50 }); resolveEvent(c, rngOf(c), ev, { p1: 'A', p2: 'C' }, fx);
  check('#8 钱不够不买', c.P.p1.gold === 50);
  check('#8 两人都 < 70 不出现', !eventAllowed(mkRun(5, null, { gold: 60 }), ev, 5) && eventAllowed(mkRun(5, null, { gold: 80 }), ev, 5));
}
{
  const run = mkRun(6, null, { battles: 3 });
  resolveEvent(run, rngOf(run), eventById(10), { k: 'B' }, fx);
  check('#10 一起找：本幕信任', run.flags.trust === 1 && SH.priceMult(run) === ECON.trustMult);
  const plain = mkRun(6, null, { battles: 3 }), trusted = mkRun(6, null, { battles: 3 }); trusted.flags.trust = 1;
  const s1 = SH.genShop(plain, rngOf(plain)), s2 = SH.genShop(trusted, rngOf(trusted));
  check('#10 信任：同种子商店同货、价格 ×0.8', s1.shelf.p1.every((w, i) => w.id === s2.shelf.p1[i].id && Math.abs(s2.shelf.p1[i].price - w.price * 0.8) <= 1), [s1.shelf.p1.map((w) => w.price), s2.shelf.p1.map((w) => w.price)]);
  check('#10 信任：删卡价 ×0.8', SH.removePrice(trusted, 'p1') === Math.round(70 * 0.8));
  const a = mkRun(6); const h = a.P.p2.hp; resolveEvent(a, rngOf(a), eventById(10), { k: 'A', who: 'p2' }, fx);
  check('#10 我去找：出面者 −8 得信笛（个人）', a.P.p2.hp === h - 8 && a.P.p2.relics.some((r) => r.key === 'windFlute') && !a.P.p1.relics.some((r) => r.key === 'windFlute'));
}
{
  const run = mkRun(7, null, { hurt: 20 });
  resolveEvent(run, rngOf(run), eventById(12), { k: 'D' }, fx);
  const c1 = battleConfig(run, 'E1', 1);
  check('#12 星辉电池：下一场两人带 energyJar', c1.relics.p1.includes('energyJar') && c1.relics.p2.includes('energyJar'), c1.relics);
  run.step = { t: 'battle', kind: 'fight', enc: 'E1', bonus: 0 };
  flow.battleWon(run, { hp: { p1: 50, p2: 50 }, down: { p1: false, p2: false }, passed: c1.hp }, fx);
  run.steps = []; run.step = null;
  check('#12 第 2 场还在', battleConfig(run, 'E1', 1).relics.p1.includes('energyJar'));
  run.step = { t: 'battle', kind: 'fight', enc: 'E1', bonus: 0 };
  flow.battleWon(run, { hp: { p1: 50, p2: 50 }, down: { p1: false, p2: false }, passed: c1.hp }, fx);
  run.steps = []; run.step = null;
  check('#12 第 3 场没了', !battleConfig(run, 'E1', 1).relics.p1.includes('energyJar'));
  const a = mkRun(7, null, { hurt: 40 }); const h = a.P.p1.hp; resolveEvent(a, rngOf(a), eventById(12), { k: 'A' }, fx);
  check('#12 给 p1：回 50%', a.P.p1.hp === Math.min(a.P.p1.maxHp, h + Math.floor(a.P.p1.maxHp * 0.5)));
  check('#12 两人满血不出现', !eventAllowed(mkRun(7), eventById(12), 3));
}
{
  // 回声菌窟：同种子结果确定；输了插一场战斗，胜利多给 20
  let lose = null;
  for (let s = 0; s < 40 && !lose; s++) { const r = mkRun(800 + s); const o = resolveEvent(r, rngOf(r), eventById(13), { k: 'A' }, fx); if (o.after.length) lose = { r, o }; }
  check('#13 深入有概率惊醒（插入战斗）', !!lose);
  if (lose) {
    const st = lose.o.after[0];
    check('#13 战斗步骤 bonus 20', st.t === 'battle' && st.bonus === 20);
    const run = lose.r; run.step = st; const g = run.P.p1.gold;
    flow.battleWon(run, { hp: { p1: 60, p2: 60 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 } }, fx);
    check('#13 胜利金币 = 普通战 + 20', run.P.p1.gold - g >= 14 + 20 && run.P.p1.gold - g <= 18 + 20, run.P.p1.gold - g);
  }
  const x = mkRun(901), y = mkRun(901);
  check('#13 同种子同结果', JSON.stringify(resolveEvent(x, rngOf(x), eventById(13), { k: 'A' }, fx)) === JSON.stringify(resolveEvent(y, rngOf(y), eventById(13), { k: 'A' }, fx)));
}
{
  const run = mkRun(8); const n0 = run.P.p1.deck.length;
  const o = resolveEvent(run, rngOf(run), eventById(14), { p1: 'A', p2: 'C' }, fx);
  const pk = o.after[0];
  check('#14 抹掉：免费删卡步骤', pk && pk.mode === 'remove' && pk.price === 0);
  flow.applyPick(run, pk, run.P.p1.deck[0]);
  check('#14 事件删卡不涨删卡价', run.P.p1.deck.length === n0 - 1 && run.P.p1.removes === 0 && SH.removePrice(run, 'p1') === 70);
}
{
  check('#7 起始牌组时不出现（没有可交换的牌）', !eventAllowed(mkRun(9), eventById(7), 5));
  check('#7 有可交换的牌才出现', eventAllowed(mkRun(9, null, { trade: true }), eventById(7), 5));
}
{
  const r = mkRun(10);
  check('台词按当前这一对取', talkLines(r, eventById(1)).map((t) => t.line).join('|') === [EVENTS[0].talk.lutia, EVENTS[0].talk.gunner].join('|'));
}

// ============ 4. 抽取：层数窗口、本局不重复、最近两局减半、用完回落 ============
{
  const run = mkRun(11, null, { trade: true, hurt: 20, gold: 100 });
  const R = rngOf(run), seen = [];
  for (let i = 0; i < 40; i++) { const e = pickEvent(run, R, 3); if (!e) break; check('第 3 层抽到的事件窗口含 3', e.cols[0] <= 3 && e.cols[1] >= 3 || seen.length >= 6); run.evUsed.push(e.id); seen.push(e.id); }
  check('本局不重复、能抽完全部', new Set(seen).size === seen.length && seen.length === EVENTS.length, seen);
  check('抽完返回 null（flow 改普通战）', pickEvent(run, R, 3) === null);
  // 第 7 层不抽到只在前段的事件（除非放宽）
  const r2 = mkRun(12, null, { trade: true, gold: 100 }), R2 = rngOf(r2), late = [];
  for (let i = 0; i < 300; i++) late.push(pickEvent(r2, R2, 8).id);
  check('第 8 层只出 cols 含 8 的事件', late.every((id) => { const e = eventById(id); return e.cols[0] <= 8 && e.cols[1] >= 8; }), [...new Set(late)]);
  // 最近两局减半
  const base = mkRun(13, null, { trade: true, gold: 100 }), cnt = (rec) => { const r = JSON.parse(JSON.stringify(base)); r.evRecent = rec; const RR = rngOf(r); let n = 0; for (let i = 0; i < 4000; i++) if (pickEvent(r, RR, 3).id === 11) n++; return n / 4000; };
  const f0 = cnt([]), f1 = cnt([11]);
  check('最近见过的权重减半（出现率约 ×0.5–0.6）', f1 / f0 > 0.4 && f1 / f0 < 0.65, [f0, f1]);
}
{
  const run = flow.newRun(14, { p1: 'lutia', p2: 'gunner' });
  flow.finishRun(run, false);
  const meta = JSON.parse(localStorage.getItem('ts_run_meta_v1'));
  check('结算把本局事件记进最近列表', Array.isArray(meta.recentEv));
  const nx = flow.newRun(15, { p1: 'lutia', p2: 'gunner' });
  check('新局读到最近列表', Array.isArray(nx.evRecent));
}

// ============ 5. 投票 / 认领 ============
{
  const run = mkRun(20), R = rngOf(run);
  check('投票一致直接定', resolveVotes(run, { p1: 'A', p2: 'A' }, R).how === 'same');
  const r1 = resolveVotes(run, { p1: 'A', p2: 'B' }, R);
  check('不一致星盘定、赢家选项', r1.how === 'star' && r1.k === (r1.winner === 'p1' ? 'A' : 'B'));
  const loser = r1.winner === 'p1' ? 'p2' : 'p1';
  check('被否决 +15，赢家清零', run.vb[loser] === 15 && run.vb[r1.winner] === 0, run.vb);
  run.vb = { p1: 0, p2: 30 };
  const r2 = resolveVotes(run, { p1: 'A', p2: 'B' }, R);
  check('补偿封顶 80%', r2.w1 === 20, r2);
  let p2w = 0; const rr = mkRun(21); for (let i = 0; i < 2000; i++) { rr.vb = { p1: 0, p2: 30 }; if (resolveVotes(rr, { p1: 'A', p2: 'B' }, rngOf(rr)).winner === 'p2') p2w++; }
  check('补偿后 p2 约 80% 赢', p2w / 2000 > 0.75 && p2w / 2000 < 0.85, p2w / 2000);
  const c = mkRun(22); c.P.p1.hp = 30; c.P.p2.hp = 60;
  check('认领：一人 → 他', resolveClaims(c, { p1: true, p2: false }) === 'p1');
  check('认领：都抢 → 生命比例高的', resolveClaims(c, { p1: true, p2: true }) === 'p2');
  c.P.p1.hp = 60; c.prio = 'p1';
  check('认领：同比例 → 优先星', resolveClaims(c, { p1: true, p2: true }) === 'p1');
  check('认领：都没认 → null', resolveClaims(c, { p1: false, p2: false }) === null);
}

// ============ 6. 商店 ============
{
  const run = mkRun(30, null, { battles: 3, gold: 400 }), R = rngOf(run);
  const st = flow.mkShop(run, R), name = nm(run);
  check('货架各 5 张、1 张半价', PIDS.every((p) => st.shelf[p].length === 5 && st.shelf[p].filter((w) => w.half).length === 1));
  check('货架价格在区间内（±10%，半价减半）', PIDS.every((p) => st.shelf[p].every((w) => { const b = ECON.cardPrice[cardDef(w.id).rarity] * (w.half ? 0.5 : 1); return w.price >= Math.floor(b * 0.9) && w.price <= Math.ceil(b * 1.1); })), st.shelf.p1);
  check('柜台：2 卡（×1.1）、3 遗物（1 件共鸣）', st.cc.length === 2 && st.cr.length === 3 && st.cr.filter((w) => relicDef(w.id).res).length === 1);
  const res = st.cr.findIndex((w) => relicDef(w.id).res), per = st.cr.findIndex((w) => !relicDef(w.id).res);
  check('共鸣遗物不能单买', SH.buyWhy(run, st, 'cr', res, 'p1', 'p1', name) === '共鸣遗物要两人合购');
  const g = run.P.p1.gold, w0 = st.shelf.p1[0];
  check('自己买', SH.buy(run, st, 'shp1', 0, 'p1', 'p1', name).ok && run.P.p1.gold === g - w0.price && w0.sold);
  check('买过的不能再买', SH.buyWhy(run, st, 'shp1', 0, 'p1', 'p1', name) === '已售出');
  check('代付成交、记 1 件', SH.buy(run, st, 'shp2', 1, 'p1', 'p2', name).ok && st.gave.p1 === 1 && run.st.buyFor.p1 === 1);
  check('代付每店每人 1 件', /只能替搭档付/.test(SH.buyWhy(run, st, 'shp2', 2, 'p1', 'p2', name)));
  check('替搭档删卡也算这 1 件', /只能替搭档付/.test(SH.removeWhy(run, st, 'p1', 'p2', name)));
  const sigIdx = st.shelf.p2.findIndex((w) => !w.sold && transferWhy(w.id, 'buy'));
  if (sigIdx >= 0) check('标志牌不能代买', SH.buyWhy(run, st, 'shp2', sigIdx, 'p2', 'p1', name) === transferWhy(st.shelf.p2[sigIdx].id, 'buy'));
  const half = Math.ceil(st.cr[res].price / 2), g1 = run.P.p1.gold, g2 = run.P.p2.gold;
  check('合购：两人各付一半', SH.coBuy(run, st, res, name).ok && run.P.p1.gold === g1 - half && run.P.p2.gold === g2 - half);
  check('合购只限共鸣遗物', SH.coBuyWhy(run, st, per, name) === '只有共鸣遗物能合购');
  const st2 = flow.mkShop(run, R); st2.left.p2 = true;
  const res2 = st2.cr.findIndex((w) => relicDef(w.id).res);
  check('对方离店后不能合购', /已离开商队/.test(SH.coBuyWhy(run, st2, res2, name)));
  // 刷新
  const st3 = flow.mkShop(run, R); SH.buy(run, st3, 'shp1', 0, 'p1', 'p1', name);
  const before = st3.shelf.p1.map((w) => w.id), gr = run.P.p1.gold;
  check('刷新成交、扣 25', SH.refresh(run, R, st3, 'p1', name).ok && run.P.p1.gold === gr - ECON.refreshCost);
  check('刷新保留已售、换掉未售', st3.shelf.p1[0].id === before[0] && st3.shelf.p1[0].sold && st3.shelf.p1.slice(1).some((w, i) => w.id !== before[i + 1]), [before, st3.shelf.p1.map((w) => w.id)]);
  check('刷新后不重复', new Set(st3.shelf.p1.map((w) => w.id)).size === 5);
  check('每店每货架只刷新 1 次', /刷新过/.test(SH.refreshWhy(run, st3, 'p1', name)));
  // 个人折扣（core 遗物 shopDiscount，织星者会员证；core 落地后才测）
  const mcId = Object.keys(core.RELICS).find((id) => core.RELICS[id].shopDiscount);
  if (mcId) {
    const rm = mkRun(33, null, { battles: 3, gold: 400 }), sm = flow.mkShop(rm, rngOf(rm));
    rm.P.p1.relics.push(Object.assign({}, relicDef(mcId)));
    const d = core.RELICS[mcId].shopDiscount, w = sm.shelf.p1[1], g0 = rm.P.p1.gold;
    check('会员证：实付 = 标价 × (1 − 折扣)', SH.payPrice(rm, w, 'p1') === Math.round(w.price * (1 - d)) && SH.payPrice(rm, w, 'p2') === w.price);
    SH.buy(rm, sm, 'shp1', 1, 'p1', 'p1', nm(rm));
    check('会员证：扣的是实付', rm.P.p1.gold === g0 - Math.round(w.price * (1 - d)));
    check('会员证：删卡价也打折', SH.removePrice(rm, 'p1', 'p1') === Math.round(70 * (1 - d)));
  } else console.log('（core 还没有 shopDiscount 遗物，会员证用例跳过）');
  // 删卡价
  const r5 = mkRun(31); r5.P.p1.removes = 2;
  check('删卡价 70 + 25×次数', SH.removePrice(r5, 'p1') === 120);
  // 钱不够
  const poor = mkRun(32, null, { battles: 3, gold: 10 }), sp = flow.mkShop(poor, rngOf(poor));
  check('钱不够说差多少', /还差/.test(SH.buyWhy(poor, sp, 'shp1', 0, 'p1', 'p1', nm(poor))));
}

// ============ 7. 营地与伊瑟之心 ============
{
  const run = mkRun(40, null, { hurt: 40 });
  run.P.p1.relics.push(Object.assign({}, relicDef('iseHeart')));
  check('伊瑟之心：营地不能休憩（有原因）', /伊瑟之心/.test(flow.restWhy(run, 'p1')) && !flow.restWhy(run, 'p2'));
  const camp = flow.mkCamp(false);
  check('伊瑟之心：休憩选项置灰', !!flow.campWhy(run, camp, 'p1', 'rest') && !flow.campWhy(run, camp, 'p1', 'smith'));
  camp.ch = { p1: 'cotrain', p2: 'cotrain' };
  const h1 = run.P.p1.hp, h2 = run.P.p2.hp;
  const o = flow.resolveCamp(run, camp);
  check('共修：持有者不回血、搭档回 10%', run.P.p1.hp === h1 && run.P.p2.hp === h2 + Math.floor(run.P.p2.maxHp * 0.1), [run.P.p1.hp, h1, run.P.p2.hp, h2]);
  check('共修：各替对方升 1 张联动牌', o.picks.length === 2 && o.picks.every((s) => s.linked && s.pid !== s.by));
  const c2 = flow.mkCamp(false); c2.ch = { p1: null, p2: 'watch' }; c2.two = { p1: ['rest', 'smith'], p2: [] };
  const h3 = run.P.p1.hp; const o2 = flow.resolveCamp(run, c2);
  check('被守夜的持有者：休憩被拦下，只锻星', run.P.p1.hp === h3 && o2.picks.length === 1 && o2.lines.some((t) => /伊瑟之心/.test(t)));
  check('守夜者得到"警觉"（下一场 +8 格挡）', run.P.p2.temp.some((t) => t.id === 'shieldCore') && battleConfig(run, 'E1', 1).relics.p2.includes('shieldCore'));
  // 虫洞
  run.P.p1.hp = 30; run.P.p2.hp = 30;
  check('虫洞：持有者回已损失的 50%、搭档回满', flow.wormholeHealOf(run, 'p1') === Math.floor((run.P.p1.maxHp - 30) * 0.5) && flow.wormholeHealOf(run, 'p2') === run.P.p2.maxHp - 30);
  const got = flow.crossWormhole(run);
  check('穿越虫洞写回生命', run.P.p2.hp === run.P.p2.maxHp && run.P.p1.hp === 30 + got.p1 && run.P.p1.hp < run.P.p1.maxHp);
  // 普通营地组合
  const r2 = mkRun(41, null, { hurt: 40 }), c3 = flow.mkCamp(false); c3.ch = { p1: 'rest', p2: 'cotrain' };
  const hh = r2.P.p1.hp; const o3 = flow.resolveCamp(r2, c3);
  check('只有一人共修 → 按锻星', r2.P.p1.hp === hh + Math.floor(r2.P.p1.maxHp * 0.3) && o3.picks.length === 1 && !o3.picks[0].linked);
  check('营地就绪：一方守夜时另一方要选满两件', !flow.campReady({ ch: { p1: 'watch', p2: null }, two: { p1: [], p2: ['rest'] } }) && flow.campReady({ ch: { p1: 'watch', p2: null }, two: { p1: [], p2: ['rest', 'rest'] } }));
}

// ============ 8. 确定性 + 第一幕事件统计（信息） ============
{
  const a = mkRun(50, null, { trade: true, gold: 100 }), b = mkRun(50, null, { trade: true, gold: 100 });
  const ra = [], rb = [];
  for (const [run, out] of [[a, ra], [b, rb]]) { const R = rngOf(run); for (const ev of EVENTS) out.push(resolveEvent(run, R, ev, allChoices(ev)[1], fx).res.join('|')); }
  check('同种子同选择 → 同结果', ra.join('#') === rb.join('#'));
}
{
  // 2000 局：按真地图随机走，统计每局遇到几个事件、各事件出现率、相邻两局重复率（有 / 无最近减半）
  const pass = (recency) => {
    const freq = {}; let evs = 0, amb = 0, rep = 0, prev = [];
    const meta = { recentEv: [] };
    for (let i = 0; i < 2000; i++) {
      const run = flow.newRun(7000 + i, { p1: 'lutia', p2: 'gunner' }); run.steps = []; run.step = null;
      run.evRecent = recency ? meta.recentEv.slice(-6) : [];
      const R = rngOf(run), rr = rngOf({ seed: i, rs: { x: i * 31 + 7 } });
      let k = 'S'; const got = [];
      while (k !== 'B') {
        const kids = run.map.kids[k]; k = rr.pick('x', kids);
        if (k === 'B') break;
        run.battlesDone++;
        const t = run.map.type[k];
        if (t === 'F' || t === 'E') for (const p of PIDS) {   // 粗略模拟战斗：掉血、拿一张本角色牌
          run.P[p].hp = Math.max(25, run.P[p].hp - (t === 'E' ? 14 : 6));
          const pool = core.cardPool(run.P[p].ch, {}); flow.addCard(run, p, pool[Math.floor(rr.rnd('x') * pool.length)]);
          run.P[p].gold += t === 'E' ? 34 : 16;
        }
        if (t === 'C') for (const p of PIDS) run.P[p].hp = Math.min(run.P[p].maxHp, run.P[p].hp + 22);
        if (run.map.type[k] === 'Q') {
          const isAmb = !run.lastQFight && R.rnd('q') < 0.2; run.lastQFight = isAmb;
          if (isAmb) { amb++; continue; }
          const e = pickEvent(run, R, +k.split(',')[0]); if (!e) continue;
          run.evUsed.push(e.id); got.push(e.id); freq[e.id] = (freq[e.id] || 0) + 1; evs++;
        }
      }
      if (got.some((id) => prev.includes(id))) rep++;
      prev = got; meta.recentEv = meta.recentEv.concat(got).slice(-6);
    }
    return { freq, evs, amb, rep };
  };
  const s0 = pass(false), s1 = pass(true);
  const line = EVENTS.map((e) => `${e.name}${((s1.freq[e.id] || 0) / 20).toFixed(1)}%`).join(' · ');
  console.log(`统计（2000 局，随机路线）：每局事件 ${(s1.evs / 2000).toFixed(2)}、伏击 ${(s1.amb / 2000).toFixed(2)}；相邻两局撞同一事件：无减半 ${(s0.rep / 20).toFixed(1)}% → 有减半 ${(s1.rep / 20).toFixed(1)}%`);
  console.log('各事件每局出现率：' + line);
  check('每个事件都会出现（≥ 1% 局）', EVENTS.every((e) => (s1.freq[e.id] || 0) >= 20), s1.freq);
  check('最近减半降低相邻重复', s1.rep < s0.rep, [s0.rep, s1.rep]);
}

// 事件插画（第二幕技术美术 2026-11-21）：插画表里的每个事件 id 都存在、对应的烘焙图都在（tools/events_bake.mjs）
{
  const fs = await import('node:fs');
  const { EVENT_ART_KEY, eventArt } = await import('../../src/run/ui/event_art.js');
  const { EVENTS_2 } = await import('../../src/run/events_act2.js');
  const { EVENTS_3 } = await import('../../src/run/events_act3.js');   // 第三幕（第三幕技术美术接入 2026-11-22）
  const { EVENTS_4 } = await import('../../src/run/events_act4.js');   // 终幕
  const ids = new Set([...EVENTS, ...EVENTS_2, ...EVENTS_3, ...EVENTS_4, AMBUSH].map((e) => e && e.id));
  for (const [id, k] of Object.entries(EVENT_ART_KEY)) {
    check(`插画 ${k} 的事件 ${id} 存在`, ids.has(+id));
    const f = decodeURIComponent(new URL(eventArt(+id)).pathname).replace(/^\/([A-Za-z]:)/, '$1');
    check(`插画 ${k} 已烘焙`, fs.existsSync(f), f);
  }
  for (const id of [201, 203, 204, 206, 207, 210]) check(`第二幕事件 ${id} 有插画`, !!eventArt(id));
  for (const id of [301, 302, 304, 305, 307, 309]) check(`第三幕事件 ${id} 有插画`, !!eventArt(id));
  for (const id of [401, 404, 409, 410]) check(`终幕事件 ${id} 有插画`, !!eventArt(id));
}

// 事件插画全量覆盖（内容 / 美术接入岗 2026-11-22，起因：第二幕「干河床的机关残骸」没有插画，事件页只剩"？"纹章）
// 第一幕到终幕的每个事件、每幕伏击、局外解锁事件都要有图（专属生图 / 程序合成 EVENT_ART_COMPOSED / 借图兜底 EVENT_ART_FALLBACK）；图文件要在；assets/events 下不许有没引用的文件；
// src 里 new URL(...) 不许用字符串拼接（开发服能显示、打包后丢图）。"待生图"清单（不算失败）：先列借图兜底的（必须生图），再列合成图里标了可选的（EVENT_ART_GEN_OPTIONAL）。
{
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { EVENT_ART_KEY, EVENT_ART_COMPOSED, EVENT_ART_FALLBACK, EVENT_ART_GEN_OPTIONAL, EVENT_ART_URLS, eventArt, eventArtKey, eventArtSource } = await import('../../src/run/ui/event_art.js');
  const { ALL_EVENTS, ALL_AMBUSH } = await import('../../src/run/events.js');
  const { EVENTS_META } = await import('../../src/run/events_meta.js');
  const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
  const toFile = (u) => decodeURIComponent(new URL(u).pathname).replace(/^\/([A-Za-z]:)/, '$1');
  const all = [...ALL_EVENTS, ...ALL_AMBUSH, ...EVENTS_META];
  const ids = new Set(all.map((e) => e.id));
  check('事件 id 不重复', ids.size === all.length, all.length - ids.size);
  const noArt = [], pending = [], optional = [], src = { art: 0, composed: 0, fallback: 0 };
  for (const e of all) {
    const u = eventArt(e.id), tag = `第${e.act || 1}幕 ${e.id}「${e.name}」（${e.loc}）`;
    if (!u) { noArt.push(tag); continue; }
    check(`${tag} 插画文件在（键 ${eventArtKey(e.id)}）`, fs.existsSync(toFile(u)), toFile(u));
    src[eventArtSource(e.id)]++;
    if (eventArtSource(e.id) === 'fallback') pending.push(`${tag} ← 兜底 ${eventArtKey(e.id)}（必须生图）`);
    else if (EVENT_ART_GEN_OPTIONAL.includes(e.id)) optional.push(`${tag} ← 合成 ${eventArtKey(e.id)}（可选：生图效果会更好）`);
  }
  check(`每个事件都有插画（专属 / 合成 / 兜底），缺 ${noArt.length} 个`, noArt.length === 0, noArt);
  for (const t of noArt) console.log('  缺图 ' + t);
  for (const [id, k] of Object.entries(EVENT_ART_FALLBACK)) {
    check(`兜底表 ${id} 是存在的事件`, ids.has(+id));
    check(`兜底表 ${id} 的键 ${k} 有 URL`, !!EVENT_ART_URLS[k]);
    check(`事件 ${id} 已有专属图或合成图，兜底那条该删`, !EVENT_ART_KEY[id] && !EVENT_ART_COMPOSED[id]);
  }
  for (const [id, k] of Object.entries(EVENT_ART_COMPOSED)) {
    check(`合成表 ${id} 是存在的事件`, ids.has(+id));
    check(`合成表 ${id} 的键 ${k} 有 URL（cmp_ 前缀）`, !!EVENT_ART_URLS[k] && k.startsWith('cmp_'));
    check(`事件 ${id} 已有专属图，合成那条该删`, !EVENT_ART_KEY[id]);
  }
  for (const id of EVENT_ART_GEN_OPTIONAL) check(`可选生图 ${id} 现在用的是合成图`, eventArtSource(id) === 'composed', eventArtSource(id));
  for (const [id, k] of Object.entries(EVENT_ART_KEY)) check(`专属图表 ${id} 的键 ${k} 有 URL`, !!EVENT_ART_URLS[k]);
  // assets/events 下每个文件都被 URL 表引用（没引用的文件打包时不会进 dist，dist_assets_check 会报）
  const used = new Set(Object.values(EVENT_ART_URLS).map((u) => path.basename(toFile(u))));
  const orphan = fs.readdirSync(path.join(ROOT, 'assets', 'events')).filter((f) => !used.has(f));
  check('assets/events 下没有没引用的文件', orphan.length === 0, orphan);
  // 资源路径规则：new URL 里不许字符串拼接
  const concat = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (/new URL\(\s*(['"])[^'"]*\1\s*\+|new URL\([^)`]*\+\s*['"][^'"]*\.(webp|png|jpe?g|json|mp3|ogg|wav|woff2?)['"]/.test(l)) concat.push(`${path.relative(ROOT, p)}:${i + 1}`); }); } };
  walk(path.join(ROOT, 'src'));
  check('src 里 new URL 没有字符串拼接（要用模板字符串或 import.meta.glob）', concat.length === 0, concat);
  console.log(`事件插画：${all.length} 个事件，专属生图 ${src.art}、程序合成 ${src.composed}、借图兜底 ${src.fallback}、缺图 ${noArt.length}；待生图 ${pending.length} 必须 + ${optional.length} 可选`);
  for (const t of pending.concat(optional)) console.log('  待生图 ' + t);
}

console.log(`${fails ? 'FAIL' : 'PASS'} test_events：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
