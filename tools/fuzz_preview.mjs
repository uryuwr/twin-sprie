// 预览分解模糊测试（v1.4.1 卡牌与数值岗）：随机局面 × 全部卡牌 × 每个合法目标，断言
//   ① 预览值 = 实际结算值（对每个受影响的单位：伤害、被格挡、扣血、获得格挡、引爆层数逐项相等）；
//   ② 分解恒等式：Σ parts = 伤害；伤害 − 被格挡 − 溢出 = 扣血；Σ blockParts = 获得格挡；算式末尾的"= N"等于伤害。
// 随机局面覆盖：遭遇（普通 / 精英 / 首领）、两人遗物（个人 + 共鸣随机组合）、两色星痕 0–6、力量、虚弱、易伤、灼烧、敌我格挡、转轮、
//   "下一次引爆 +N"、搭档给的"下一张攻击 +N"、连携（搭档本回合已出过攻击）、搭档盖在你身前的伏星、能量、升级版。
// 运行（在 D:\workspace\html\twin-spire 下，纯 Node、单进程、约 10–20 秒）：node tools/fuzz_preview.mjs [例数=20000] [种子=1]
// 另两段（规则核心修 bug 岗 2026-11-21）：
//   ③ 群攻牌（cardTargets.kind = allEnemies）：界面逐个敌人的预估标签（cards/targeting.js aoeTags）= 实际结算里每个受伤敌人的扣血，一个不漏；
//   ④ 伏星格挡预估（selectors.trapGuard，HUD"将受 N"用）：随机局面 + 随机伏星（被攻击时 / 援护）+ 冻结时刻，真跑一个敌方回合，
//      伏星触发给的格挡 ∈ [必定, 必定 + 可能]（意图全部按原样出手、没人中途倒下的局面才比）。
import * as core from '../src/core/index.js';
import { rngNext, touch as simTouch } from '../src/core/simapi.js';
import { aoeTags } from '../src/battle/cards/targeting.js';

const N = Number(process.argv[2] || 20000), SEED = Number(process.argv[3] || 1);
const rr = { s: SEED * 7919 + 13 };
const R = () => rngNext(rr), I = (n) => Math.floor(R() * n), pick = (a) => a[I(a.length)];
const ENCS = ['E1', 'E2', 'E3', 'H1', 'H2', 'H3', 'H4', 'L1', 'L2', 'L3', 'B1'];
const CARD_IDS = Object.keys(core.CARDS).filter((id) => { const c = core.CARDS[id]; return !c.token && !c.unplayable; });
const PERSONAL = Object.keys(core.RELICS).filter((id) => !core.RELICS[id].shared && core.RELICS[id].source !== 'shop' || id === 'starAtlas');
const SHARED = Object.keys(core.RELICS).filter((id) => core.RELICS[id].shared);
const sub = (a, k) => { const out = []; for (let i = 0; i < k; i++) { const x = pick(a); if (!out.includes(x)) out.push(x); } return out; };

let cases = 0, fails = 0, aoeCases = 0;
const failLog = [];
const cover = { det: 0, str: 0, weak: 0, vuln: 0, relic: 0, shell: 0, blocked: 0, overkill: 0, block: 0, burn: 0, atkPlus: 0, link: 0, trapBonus: 0, detAoe: 0 };
const byCard = {};
const fail = (msg) => { fails++; if (failLog.length < 15) failLog.push(msg); };

function randomState() {
  const enc = pick(ENCS);
  const relics = { p1: sub(PERSONAL, I(4)), p2: sub(PERSONAL, I(4)), shared: sub(SHARED, I(3)) };
  const deck = () => Array.from({ length: 10 }, () => pick(CARD_IDS));
  const cfg = { seed: I(1e6), enc, decks: { p1: deck(), p2: deck() }, relics };
  const S = core.createBattle(cfg).state;
  for (const e of S.enemies) {
    if (!e.alive) continue;
    e.marks.p1 = I(7); e.marks.p2 = I(7);
    if (R() < 0.3) e.vuln = 1 + I(2);
    if (R() < 0.4) e.burn = I(7);
    e.block = R() < 0.4 ? I(20) : 0;
    if (R() < 0.3) e.hp = 1 + I(12);   // 低血：覆盖溢出 / 中途倒下
  }
  for (const pid of ['p1', 'p2']) {
    const p = S.players[pid];
    p.str = R() < 0.4 ? I(4) : 0;
    p.weak = R() < 0.3 ? 1 : 0;
    p.block = R() < 0.4 ? I(15) : 0;
    p.ammo = I(7);
    p.energy = I(6);
    if (R() < 0.3) p.detBoost = 1 + I(3);
    if (R() < 0.3) p.tc.atkPlus = 2 + I(4);
    if (R() < 0.4) p.attacks = 1 + I(2);   // 连携
  }
  // 搭档盖在你身前的伏星（星守之刃）
  if (R() < 0.3) { const p = S.players.p1; p.traps[0] = { uid: 'c' + S.nextUid++, id: 'guardStar', by: 'p2', age: 0 }; }
  return S;
}

function sumBy(evs, ref) {
  const o = { dmg: 0, blocked: 0, hpLoss: 0, blockGain: 0, det: 0 };
  for (const ev of evs) {
    if (ev.type === 'damage' && ev.target === ref) { o.dmg += ev.amount; o.blocked += ev.blocked; o.hpLoss += ev.hpLoss; }
    else if (ev.type === 'block' && ev.target === ref && ev.delta > 0) o.blockGain += ev.delta;
    else if (ev.type === 'detonate' && ev.target === ref) o.det += ev.layers;
  }
  return o;
}

const t0 = Date.now();
while (cases < N) {
  const S = randomState();
  for (let k = 0; k < 6 && cases < N; k++) {
    const pid = R() < 0.5 ? 'p1' : 'p2';
    const id = pick(CARD_IDS), up = core.CARDS[id].up && R() < 0.3 ? 1 : 0;
    const T = core.clone(S);
    const P = T.players[pid];
    const inst = { uid: 'c' + T.nextUid++, id };
    if (up) inst.up = 1;
    P.hand.push(inst);
    if (!core.selectors.canPlay(T, pid, inst.uid).ok) { P.energy = 5; if (!core.selectors.canPlay(T, pid, inst.uid).ok) continue; }
    const tg = core.selectors.cardTargets(T, pid, inst.uid);
    const cmds = tg.kind === 'trapOwner' ? tg.refs.map((o) => ({ type: 'setTrap', pid, uid: inst.uid, owner: o }))
      : tg.kind === 'enemy' || tg.kind === 'player' ? tg.refs.map((r) => ({ type: 'playCard', pid, uid: inst.uid, target: r }))
      : [{ type: 'playCard', pid, uid: inst.uid, target: null }];
    for (const cmd of cmds) {
      if (cases >= N) break;
      const pv = core.selectors.preview(T, cmd);
      const real = core.clone(T);
      const r = core.apply(real, cmd);
      cases++;
      byCard[id] = (byCard[id] || 0) + 1;
      const tag = `${id}${up ? '+' : ''} ${cmd.type}→${cmd.target || cmd.owner || '-'} @${S.enc}`;
      if (!r.ok) { fail(`${tag}：实际结算被拒 ${r.reason}`); continue; }
      const refs = new Set([...Object.keys(pv), ...r.events.filter((e) => e.target).map((e) => e.target)]);
      // ③ 群攻：每个在实际结算里扣了血 / 被击败的敌人都有一枚标签，大字 = 实际扣血
      if (tg.kind === 'allEnemies') {
        aoeCases++;
        const tags = aoeTags({ pv, state: T });
        for (const e of T.enemies) {
          if (!e.alive) continue;
          const a = sumBy(r.events, e.id), died = r.events.some((x) => x.type === 'death' && x.target === e.id);
          const t = tags.find((x) => x.ref === e.id);
          if ((a.dmg > 0 || died) && !t) fail(`${tag} 群攻 ${e.id}：实际受到 ${a.dmg} 伤害却没有预估标签`);
          else if (t && a.dmg > 0 && t.main !== (a.hpLoss > 0 ? '−' + a.hpLoss : '0')) fail(`${tag} 群攻 ${e.id}：标签 ${t.main} ≠ 实际扣血 ${a.hpLoss}`);
        }
      }
      for (const ref of refs) {
        const a = sumBy(r.events, ref), b = pv[ref] || { dmg: 0, blocked: 0, hpLoss: 0, blockGain: 0, det: 0 };
        for (const f of ['dmg', 'blocked', 'hpLoss', 'blockGain', 'det']) if ((a[f] || 0) !== (b[f] || 0)) fail(`${tag} ${ref}.${f}：预览 ${b[f]} ≠ 实际 ${a[f]}`);
        if (process.env.SELFCHECK && b.parts && b.parts.length) b.parts[0].v++;   // 自检：故意改坏一项，应当报 FAIL
        if (b.dmg) {
          const ps = (b.parts || []).reduce((s, x) => s + x.v, 0);
          if (ps !== b.dmg) fail(`${tag} ${ref}：Σparts ${ps} ≠ 伤害 ${b.dmg}  ${b.calc}`);
          if (b.dmg - b.blocked - (b.overkill || 0) !== b.hpLoss) fail(`${tag} ${ref}：伤害 − 格挡 − 溢出 ≠ 扣血  ${b.calc}`);
          if (b.calc && !b.calc.includes(`= ${b.dmg}`)) fail(`${tag} ${ref}：算式缺"= ${b.dmg}"  ${b.calc}`);
          for (const x of b.parts || []) { if (cover[x.k] !== undefined) cover[x.k]++; if (x.k === 'detBoost') cover.det++; }
          if (b.blocked) cover.blocked++;
          if (b.overkill) cover.overkill++;
        }
        if (b.blockGain) {
          const bs = (b.blockParts || []).reduce((s, x) => s + x.v, 0);
          if (bs !== b.blockGain) fail(`${tag} ${ref}：ΣblockParts ${bs} ≠ 获得格挡 ${b.blockGain}  ${b.blockCalc}`);
          cover.block++;
        }
      }
    }
  }
}
/* ④ 伏星格挡预估：selectors.trapGuard 的 sure ≤ 实际 ≤ sure + maybe */
const GUARD_N = Math.max(200, Math.round(N / 8));
const TRAPS = Object.keys(core.CARDS).filter((id) => { const t = core.CARDS[id].trap; return t && !core.CARDS[id].token && (t.when === 'attacked' || t.when === 'attackedSingle'); });
const ALL_ENC = Object.keys(core.ENCOUNTERS).filter((k) => core.ENCOUNTERS[k].list && core.ENCOUNTERS[k].list.length);
let gCases = 0, gSkip = 0, gSure = 0, gMaybe = 0;
for (let it = 0; gCases < GUARD_N && it < GUARD_N * 20; it++) {
  const enc = pick(ALL_ENC);
  const relics = { p1: R() < 0.25 ? ['frozenMoment'] : [], p2: R() < 0.15 ? ['frozenMoment'] : [], shared: [] };
  let S;
  try { S = core.createBattle({ seed: I(1e6), enc, decks: { p1: core.STARTER_DECK.p1, p2: core.STARTER_DECK.p1 }, relics }).state; } catch (e) { continue; }
  for (const pid of ['p1', 'p2']) {
    const p = S.players[pid];
    p.hp = 999; p.maxHp = 999; p.block = R() < 0.3 ? I(10) : 0;
    for (let i = 0; i < p.traps.length; i++) if (R() < 0.6) {
      const id = pick(TRAPS), by = R() < 0.5 ? 'p1' : 'p2';
      const t = { uid: 'c' + S.nextUid++, id, by, age: I(2) };
      if (core.CARDS[id].up && R() < 0.3) t.up = 1;
      p.traps[i] = t;
    }
    if (R() < 0.15) p.taunt = 1;
  }
  // 意图按新伏星 / 挺身重算（改向预演依赖伏星位）：走一条不改状态的空指令也行，这里直接用引擎的刷新入口
  touchIntents(S);
  const g = { p1: core.selectors.trapGuard(S, 'p1'), p2: core.selectors.trapGuard(S, 'p2') };
  const plan = S.enemies.filter((e) => e.alive && e.intent && e.intent.dmg).map((e) => ({ id: e.id, move: e.intent.move, cover: e.intent.redir === 'cover', tg: e.intent.target === 'both' ? ['p1', 'p2'] : e.intent.target === '?' ? e.intent.cands || [] : [e.intent.target] }));
  const evs = [];
  for (const pid of ['p1', 'p2']) { const r = core.apply(S, { type: 'endTurn', pid }); if (r.events) evs.push(...r.events); }
  const end = evs.findIndex((x) => x.type === 'turnStart' || x.type === 'victory' || x.type === 'defeat');
  const seg = end < 0 ? evs : evs.slice(0, end);
  const acted = seg.filter((x) => x.type === 'enemyAct');
  // 只比意图照原样兑现的局面：每个攻击意图都按原招出手、打到的人在意图写的目标里（猎印改点名、影缚跟着改向变目标这类敌方回合中途才定的不比），没人中途倒下
  const hitBy = (id) => seg.filter((x) => x.type === 'damage' && x.kind === 'attack' && x.src === id).map((x) => x.target);
  const okPlan = plan.every((p) => acted.some((a) => a.eid === p.id && a.move === p.move) && hitBy(p.id).every((t) => p.tg.includes(t)) && (!p.cover || seg.some((x) => x.type === 'trapFlip' && x.src === p.id && core.CARDS[x.id].trap.when === 'attackedSingle'))) && !seg.some((x) => x.type === 'down')
    && seg.filter((x) => x.type === 'trapFlip' && x.cause === 'trigger' && core.CARDS[x.id].trap.when === 'attackedSingle').length === plan.filter((p) => p.cover).length;   // 援护次数也要和意图上显示的一样（影缚跟着日芒改向换目标、再被援护这类不比）
  if (!okPlan) { gSkip++; continue; }
  const got = { p1: 0, p2: 0 };
  let cause = null;
  for (const x of seg) {
    if (x.type === 'trapFlip') cause = x.cause;
    else if (x.type === 'damage' || x.type === 'enemyAct') cause = null;
    else if (x.type === 'block' && x.cause === 'trap' && x.delta > 0 && cause === 'trigger' && got[x.target] != null) got[x.target] += x.delta;
  }
  gCases++;
  for (const pid of ['p1', 'p2']) {
    const G = g[pid];
    if (G.sure) gSure++;
    if (G.maybe) gMaybe++;
    if (got[pid] < G.sure || got[pid] > G.sure + G.maybe) fail(`伏星格挡预估 @${enc} ${pid}：必定 ${G.sure} / 可能 ${G.maybe}，实际 ${got[pid]}  伏星 ${JSON.stringify(S.players[pid].traps)}`);
  }
}
function touchIntents(S) { simTouch(S); }
console.log(`群攻标签：${aoeCases} 例；伏星格挡预估：${gCases} 例（有必定 ${gSure}、有可能 ${gMaybe}；意图没按原样出手 / 有人倒下跳过 ${gSkip}）`);
if (gSure < 10 || gMaybe < 3) fail(`伏星格挡预估覆盖不足：有必定 ${gSure}、有可能 ${gMaybe}`);
if (aoeCases < 20) fail(`群攻标签覆盖不足：${aoeCases} 例`);
const covered = Object.keys(byCard).length;
console.log(`例数 ${cases}（${covered} / ${CARD_IDS.length} 张卡都打过）  种子 ${SEED}  耗时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
console.log('分解项覆盖（出现该来源的例数）：' + Object.entries(cover).map(([k, v]) => `${k} ${v}`).join('  '));
for (const m of failLog) console.log('FAIL ' + m);
console.log(`${fails ? 'FAIL' : 'PASS'} 预览模糊测试：${cases} 例，失败 ${fails}`);
process.exit(fails || covered < CARD_IDS.length ? 1 : 0);
