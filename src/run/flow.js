/* 局内流程（多幕）：开局、进节点、步骤队列、战斗结果、幕间（虫洞 → 下一幕着陆）、结算、存档。
 * 幕的规则数据在 acts.js（run.act 决定遭遇池、地图参数、星匣品级、着陆物资）；跨幕带走牌组 / 遗物 / 金币 / 生命（虫洞回血规则见 crossWormhole）。
 * 一个节点 = 若干"步骤"顺序走完再回地图（主流程 §2：精英 = 战斗 → 星匣 → 选卡；首领 = 战斗 → 稀有卡 → 首领遗物 → 碎片 → 虫洞 → 结算）。
 * 状态 run 是纯 JSON（步骤里不放函数：选牌器的"选完做什么"写成描述 {k: 'upgrade' | 'remove' | 'give' …}），每一步都自动存档（防 SL v1，见文件下方"存档"一节）。
 * 界面效果（提示条、获得提示）经 fx 回调发出，本文件不碰 DOM。 */
import { rngOf, seedStreams } from './rng.js';
import { gunnerRin, rinCampEvent, RIN_EVENTS } from './rin_events.js';
import { genMap, colOf } from './map.js';
import { SUPPLIES, LEGACY_SUPPLIES, ENC_POOLS, ECON } from './data/run_data.js';
import { startConfig, cardDef, relicDef, encName, isCurse, charName, coreRelicId } from './core_adapter.js';
import * as core from '../core/index.js';
import { rollCards, rollRelics, rollBossRelics, ownedRelicIds, poolOf } from './rules_local.js';
import { genShop, removePrice } from './shop.js';
import { pickEvent, ambushOf, upgradeRandom } from './events.js';
import { actOf, MAX_ACT, mapOpts, ACT_SUPPLIES, BOSS_HINTS, FIRST_RUN_BOSS } from './acts.js';
import { seeCards, seeEnemies, seeItems, seeRelics } from './codex.js';
import { migrateMeta, runUnlocks, pointsOf, applyRun, META_SUPPLIES, LANDING_BASE, LANDING_WITH_COMPANION } from './meta.js';   // 归途星图（局外成长）
import { SKIN_KINDS, skinPrefs } from './skins.js';   // 星绘卡面（局外收藏，2026-11-22）
import { setSkinPrefs } from '../battle/cards/art/skins.js';
import { ascMods, ascMapOpts, ascEasyCount, MAX_ASC } from './ascension.js';   // 进阶
import { placeAnomaly, anomalyPool } from './anomaly.js';
import { pickGuard, guardStep, echoBefore, guardDone, finalDone, isFinalAct } from './finale.js';   // 终幕：守关首领、回响事件、最终首领后直接通关（终幕关卡岗 2026-11-21；其余幕不走这些分支）   // 异变遭遇「星蚀之夜」（亚种分布岗 2026-11-21）
import { initDial, zoneOf } from './dial.js';

export const other = (p) => (p === 'p1' ? 'p2' : 'p1');
export const PIDS = ['p1', 'p2'];
export const nameOf = (run, p) => (run && run.P && run.P[p] ? charName(run.P[p].ch) || (p === 'p1' ? '1P' : '2P') : p === 'p1' ? '1P' : '2P');

const SAVE_KEY = 'ts_run_save_v1';
const META_KEY = 'ts_run_meta_v1';

/* ---------- 开局 ---------- */
function newPlayer(run, pid, ch) {
  const cfg = startConfig(ch);
  const P = {
    pid, ch, hp: cfg.maxHp, maxHp: cfg.maxHp, gold: cfg.gold,
    deck: cfg.deck.map((id) => ({ u: run.uid++, id, up: false })),
    relics: cfg.relics.map((id) => Object.assign({}, relicDef(id), { start: true })),
    removes: 0, pity: 0, hpLog: [cfg.maxHp], seenKw: [],
    items: new Array(core.ITEM_SLOTS).fill(null),   // v1.8 星露瓶位（空位 null）
  };
  return P;
}

/** 局内存档版本：3 = 每一步都存（步骤 / 队列 / 战斗指令日志都在档里，防 SL v1）；2 = 多幕；1 = 只有第一幕。 */
export const RUN_V = 3;

/** 开局。opts.asc = 进阶级（0 = 普通；界面只给已开放的级，这里只夹在 0–MAX_ASC）；opts.unl = 指定开放内容（测试 / 局域网），缺省读本机局外进度。
 *  opts.keep = {evRecent, bossRecent, firstRun, unl}：「重打本局」用原局开局时记下的这几项，不读本机局外进度（局域网两端同序、和原局逐位一致）。 */
export function newRun(seed, chars, mode, opts) {
  const run = {
    v: RUN_V, act: 1, actStart: { fights: 0, elites: 0 }, acts: [], seed, mode: mode || 'single', chars: { p1: chars.p1, p2: chars.p2 }, P: null, map: null,
    pos: 'S', path: ['S'], floor: 0, fightsDone: 0, battlesDone: 0, elitesDone: 0, elitePool: null, lastEnc: null, lastQFight: false,
    evUsed: [], evRecent: [], flags: {}, vb: { p1: 0, p2: 0 }, frags: 0, prio: 'p1', op: 'p1', battleSeq: 0,
    st: { gifts: { p1: 0, p2: 0 }, giftTaken: { p1: 0, p2: 0 }, buyFor: { p1: 0, p2: 0 }, coBuy: 0, watch: 0, cotrain: 0, downs: { p1: 0, p2: 0 }, elites: 0, nodes: 0 },
    uid: 1, rs: seedStreams(seed), steps: [], step: null, result: null,
  };
  const K = opts && opts.keep;
  if (gunnerRin(chars)) {
    const meta = K ? null : loadMeta();
    run.rinStart = K ? { ...K.rinStart } : {
      truth: !!meta.bond?.['gunner+rin']?.truth,
      mended: !!(meta.ach?.bingShi && opts?.rinMended),
    };
    run.flags.rinBond = run.rinStart.mended ? 'mended' : 'rift';
  }
  if (K) { const cp = (x) => (x == null ? x : JSON.parse(JSON.stringify(x))); run.evRecent = cp(K.evRecent) || []; run.bossRecent = cp(K.bossRecent) || []; run.firstRun = !!K.firstRun; run.asc = Math.max(0, Math.min(MAX_ASC, (opts.asc) | 0)); run.unl = K.unl === undefined ? null : cp(K.unl); }   // 重打本局：不读局外进度
  else { const meta = loadMeta(); run.evRecent = (meta.recentEv || []).slice(-6); run.bossRecent = (meta.recentBoss || []).slice(-4); run.firstRun = !(meta.runs > 0);
    run.asc = Math.max(0, Math.min(MAX_ASC, (opts && opts.asc) | 0)); run.unl = (opts && opts.unl) || runUnlocks(meta); }   // 局外进度只在开局读一次，存进 run（局域网两端同序）；进阶与「这一局开放什么」也在这里定
  const R = rngOf(run);
  run.P = { p1: newPlayer(run, 'p1', chars.p1), p2: newPlayer(run, 'p2', chars.p2) };
  const AM = ascMods(run.asc);
  run.map = genMap(R, ascMapOpts(mapOpts(1), run.asc));
  run.dial = initDial(run.act);
  run.lastZone = 'neutral';
  placeAnomaly(run);   // 星蚀之夜节点（独立随机流 xeno；本幕没有 anomaly 键时什么都不做）
  run.bossId = pickActBoss(run, R);
  run.prio = R.rnd('misc') < 0.5 ? 'p1' : 'p2';
  // 坠毁的星舟：局外解锁的物资追加进池（星舟货舱档）；结识过牧风人同伴 → 多翻出一件（4 → 5）。都没有时逐位不变
  const sup = SUPPLIES.concat(META_SUPPLIES.filter((s) => run.unl && (run.unl.supplies || []).includes(s.key)));
  const nIt = landingCount(run, 1);
  // 首局第 0 层（局内流程 §1.7，审查 #33）：每人从自己面前的 2 件里挑 1 件，不会撞车，优先星、共鸣物资这时都不出现。
  // 随机消耗与旧口径相同（同一次洗牌，只是跳过共鸣件取前 4 件）；step.mine = 每人能挑的下标（交错 0/2 · 1/3，旧的"1P 拿第 1 件、2P 拿第 2 件"照样成立）
  const first = !!run.firstRun && nIt === LANDING_BASE && sup.filter((s) => !s.res).length >= 4;   // 结识了同伴（5 件）的局不算"新手首局"：照旧共享桌面
  const deal = R.shuffle('relic', sup), picked = first ? deal.filter((s) => !s.res).slice(0, 4) : deal.slice(0, nIt);
  const items = picked.map((s) => ({ supply: s.key }));
  run.steps = [first
    ? { t: 'box', title: '第 0 层 · 坠毁的星舟', sub: '星舟残骸里抢修出 4 件东西：每人从自己面前的 2 件里挑 1 件（剩下的带不走）', items, own: { p1: null, p2: null }, bonus: null, supply: true, mine: { p1: [0, 2], p2: [1, 3] } }
    : { t: 'box', title: '第 0 层 · 坠毁的星舟', sub: nIt > LANDING_BASE ? `星舟残骸里抢修出 ${nIt} 件东西（牧风人同伴帮你们多翻出一件），两人各拿 1 件` : '星舟残骸里抢修出 4 件东西，两人各拿 1 件（剩下的带不走）', items, own: { p1: null, p2: null }, bonus: null, supply: true }];
  if (run.rinStart?.mended) run.steps.unshift(mkEvent(RIN_EVENTS.token));
  nextStep(run);
  return run;
}

/* ---------- 步骤队列 ---------- */
export function nextStep(run) {
  const s = run.steps.shift() || null;
  run.step = s;
  if (!s) toMap(run);
  return s;
}
/** 插入步骤（插在当前队列最前面）。 */
export function pushFront(run, list) { run.steps = list.concat(run.steps); }

export function toMap(run) {
  run.step = null;
  saveRun(run);
}

/* ---------- 牌 / 遗物 ---------- */
export function addCard(run, p, id, up) { const it = { u: run.uid++, id, up: !!up }; run.P[p].deck.push(it); seeCards([id]); return it; }   // 星录：入组即录入
export function addRelic(run, p, r, fx) {
  const o = Object.assign({}, r, { by: p });
  // v1.7 一次性补给（卡牌与数值岗 2026-11-22）：core 遗物带 once = 拿到时立刻结算（回血 / 最大生命 / 随机升级 / 金币），然后碎裂——
  //   遗物栏里只留一条 once 记录（同「备用护甲」物资），不进战斗。共鸣的一次性两人各结算一次。
  const cid = coreRelicId(r), once = cid ? core.RELICS[cid].once : null;
  if (cid) seeRelics([cid]);   // 星录遗物获得记录（只写本机局外进度，不碰 run、不耗随机数）
  if (once) {
    const who = r.res || core.RELICS[cid].shared ? ['p1', 'p2'] : [p];
    const got = [];
    for (const q of who) {
      const P = run.P[q];
      if (once.maxHp) { P.maxHp += once.maxHp; P.hp += once.maxHp; }
      if (once.heal) P.hp = Math.min(P.maxHp, P.hp + once.heal);
      if (once.gold) P.gold += once.gold;
      if (once.upRand) { const n = upgradeRandom(run, rngOf(run), q, once.upRand); if (n.length) got.push(`${nameOf(run, q)}的「${n.join('」「')}」升级了`); }
    }
    run.P[p].relics.push(Object.assign({}, o, { once: true, res: false }));
    if (fx) fx.gain(p, '一次性补给', r.name, got.length ? got.join('；') : r.text, !!r.res, r);
    return;
  }
  if (r.res) { run.P.p1.relics.push(Object.assign({}, o)); run.P.p2.relics.push(Object.assign({}, o)); } else run.P[p].relics.push(o);
  if (fx) fx.gain(p, r.res ? '共鸣遗物' : '遗物', r.name, r.text, r.res, r);
}
export const relicItem = (id) => { const r = relicDef(id); return r ? Object.assign({}, r) : null; };
export const supplyDef = (key) => SUPPLIES.find((s) => s.key === key) || ACT_SUPPLIES.find((s) => s.key === key) || META_SUPPLIES.find((s) => s.key === key) || LEGACY_SUPPLIES.find((s) => s.key === key) || null;
/** 着陆（第一幕 = 坠毁的星舟）翻出几件物资：结识了这颗星球的同伴（run.unl.comp 有这一幕）→ 5，否则 4。 */
export const landingCount = (run, act) => (run && run.unl && (run.unl.comp || []).includes(act) ? LANDING_WITH_COMPANION : LANDING_BASE);
export function applySupply(run, p, s, fx) {
  const P = run.P[p];
  if (s.kind === 'relic') addRelic(run, p, { key: s.key, name: s.name, text: s.text, res: !!s.res, rarity: s.rarity, supply: true }, fx);
  else if (s.kind === 'gold') { P.gold += s.n; fx && fx.gain(p, '金币', '+' + s.n, s.text, false, s); }
  else if (s.kind === 'maxhp') {
    // 「备用护甲」这类加最大生命的物资：效果当场生效（上限 +n、生命 +n），同时作为一件遗物留在遗物栏里（物资桌上画的就是遗物牌，拿走后不能"消失"）。
    // 只是记录：core 没有这个 key，不进战斗（战斗里的上限由 core_adapter.battleConfig 按 P.maxHp 交给 core）；once = 效果已经结算过、不会再生效。
    P.maxHp += s.n; P.hp += s.n;
    P.relics.push({ key: s.key, name: s.name, text: s.text, rarity: s.rarity || 'common', res: false, supply: true, once: true, by: p });
    fx && fx.gain(p, '物资', s.name, s.text, false, s);
  }
  else if (s.kind === 'strike') {
    const i = P.deck.findIndex((c) => c.id === 'strike');
    if (i >= 0) P.deck.splice(i, 1);
    fx && fx.gain(p, '物资', s.name, '已删除 1 张打击', false, s);
  } else if (s.kind === 'upRand') {
    const names = upgradeRandom(run, rngOf(run), p, s.n);
    fx && fx.gain(p, '物资', s.name, names.length ? `升级了「${names.join('」「')}」` : '没有能升级的牌', false, s);
  }
}
export const healOf = (P, pct) => Math.min(Math.floor(P.maxHp * pct), P.maxHp - P.hp);
/** 营地休憩 / 共修回复比例（进阶 3：30% → 22%、10% → 7%；规则与界面文案都读这里）。 */
export const restPctOf = (run) => (run && run.asc ? ascMods(run.asc).restPct : ECON.restPct);
export const cotrainPctOf = (run) => (run && run.asc ? ascMods(run.asc).cotrainPct : ECON.cotrainPct);
/** 战后复活回多少最大生命（进阶 8 改 ASC_VAL.reviveHpPct）；结算 battleWon 与战斗胜利面板同一个数。 */
export const revivePctOf = (run) => (run && run.asc ? ascMods(run.asc).reviveHpPct : ECON.reviveHpPct);

/* ---------- 进节点 ---------- */
/** 本幕已打的普通战 / 精英数（遭遇池按幕的进度抽）。 */
const actFights = (run) => run.fightsDone - ((run.actStart && run.actStart.fights) || 0);
const actElites = (run) => run.elitesDone - ((run.actStart && run.actStart.elites) || 0);
function nextFightEnc(run, R, pool) {
  const A = actOf(run.act), i = actFights(run);
  // 本幕不重复（acts.js noRepeat，亚种分布岗 2026-11-21）：候选去掉本幕打过的，去光了才回到"只避开上一场"；只换候选，R.pick 次数不变
  const fresh = (c) => { if (!A.noRepeat) return c; const f = c.filter((x) => !(run.actEnc || []).includes(x)); return f.length ? f : c; };
  let e;
  if (pool && pool.startsWith('anomaly')) e = R.pick('enc', anomalyPool(pool, run.act));   // 蚀光裂隙（events.js）
  else if (pool === 'hard') e = R.pick('enc', fresh(A.pools.hard.filter((x) => x !== run.lastEnc)));
  else if (i === 0 && A.firstEnc) e = A.firstEnc;
  else e = R.pick('enc', fresh((i < ascEasyCount(A.easyCount, run.asc, run.act) ? A.pools.easy : A.pools.hard).filter((x) => x !== run.lastEnc)));   // 进阶 6：简单池少 1 场
  run.lastEnc = e;
  if (A.noRepeat) (run.actEnc || (run.actEnc = [])).push(e);
  return e;
}
/** 普通战换哪几只亚种（core.rollSubs：第一幕编排表 + 进阶 subMore / subStrong）。在建战斗步骤时定、存进步骤（core_adapter.battleConfig 读 step.subs），
 *  并记进本局见过的亚种（run.subSeen：同族两个亚种时没见过的优先）。哈希只由 run 现算（局种子、幕、本幕第几场），不耗任何随机流；联机两端同序得同一结果。
 *  没有编排表的幕返回 undefined（battleConfig 回落旧口径：按战斗种子掷，第二、三幕逐位不变）。 */
function stepSubs(run, enc) {
  const E = core.ENCOUNTERS[enc];
  if (!E || !core.SUB_PLAN[E.act || 1] || (E.act || 1) !== (run.act || 1)) return undefined;
  const no = actFights(run) + 1, m = ascMods(run.asc || 0);
  const h = (Math.imul((run.seed | 0) ^ 0x6a09e667, 0x9e3779b1) ^ Math.imul(run.act || 1, 0x85ebca6b) ^ Math.imul(no, 0xc2b2ae35) ^ (run.battlesDone | 0)) >>> 0;
  const subs = core.rollSubs(E, h, { battleNo: no, EN: core.ENEMIES, more: !!m.subMore, strong: m.subStrong || 0, seen: run.subSeen || [] });
  if (subs) (run.subSeen || (run.subSeen = [])).push(...Object.values(subs));
  return subs || null;
}
const fightStep = (run, enc, tag, bonus) => Object.assign(battleStep('fight', enc, tag, bonus), { subs: stepSubs(run, enc) });
function nextElite(run, R) {
  const A = actOf(run.act);
  if (!run.elitePool || !run.elitePool.length) run.elitePool = A.pools.elite.slice();
  let pool = run.elitePool;
  if (actElites(run) === 0 && pool.length > 1) pool = pool.filter((n) => n !== A.firstEliteBan);
  const n = R.pick('enc', pool);
  run.elitePool = run.elitePool.filter((x) => x !== n);
  return n;
}
const battleStep = (kind, enc, tag, bonus) => ({ t: 'battle', kind, enc, tag: tag || '', bonus: bonus || 0 });
/** 事件里打的一场普通战（伏击 / 回声菌窟）：遭遇按普通战的进度抽；bonus = 胜利后两人各多得的金币。 */
export function mkFightStep(run, R, tag, bonus, pool) {
  if (pool && pool.startsWith('anomaly')) return Object.assign(battleStep('anomaly', nextFightEnc(run, R, pool), '', bonus), { rw: 'lite', subs: null });   // 蚀光裂隙：一只星蚀强化掠食者
  return fightStep(run, nextFightEnc(run, R, pool), tag || '伏击', bonus);
}
/** 选牌步骤（升级 / 删卡 / 信物交换）。与 ui/screens/steps.js 的 mkPick 同形；规则层（事件）用这个，免得依赖界面模块。 */
export function mkPickStep(o) { return Object.assign({ t: 'pick', page: 0, sel: null, optional: true, linked: false }, o); }

export function mkSplit() { return { t: 'split', shopPid: null, shop: null, done: { p1: false, p2: false }, camp: null, rm: false, note: '' }; }
export function mkShop(run, R, discount) {
  const s = genShop(run, R, discount);
  const st = Object.assign({ t: 'shop', rm: { p1: false, p2: false }, gave: { p1: 0, p2: 0 }, left: { p1: false, p2: false } }, s);
  if (discount && discount < 1) st.discount = discount;
  return st;
}
export function mkCamp(fire) { return { t: 'camp', fire: !!fire, ch: { p1: null, p2: null }, two: { p1: [], p2: [] }, talked: !fire }; }
export function mkEvent(ev) { return { t: 'event', ev: ev.id, phase: 'choose', res: [], each: { p1: null, p2: null }, offer: null, after: null }; }

export function enterNode(run, k, fx) {
  const R = rngOf(run);
  const zone = zoneOf(run.map, run.dial, k);
  run.lastZone = zone;
  run.pos = k; run.path.push(k); run.floor = colOf(run.map, k); run.st.nodes++;
  const t = run.map.type[k];
  let steps;
  if (t === 'F') steps = [fightStep(run, nextFightEnc(run, R))];
  else if (t === 'V') steps = [Object.assign(battleStep('anomaly', R.pick('enc', anomalyPool('anomaly', run.act)), ''), { rw: 'node', subs: null })];   // 信息条只写"异变战"（遭遇名"星蚀之夜·兽群"在战斗顶栏已有，长标签会压住它）   // 异变节点：三只星蚀强化亚种（src/run/anomaly.js）
  else if (t === 'E') steps = [battleStep('elite', nextElite(run, R))];
  else if (t === 'Q') {
    const amb = !run.lastQFight && R.rnd('q') < 0.2;
    run.lastQFight = amb;
    const ev = amb ? ambushOf(run.act) : pickEvent(run, R, colOf(run.map, k));
    if (amb) fx && fx.toast('？：伏击！');
    if (ev) { if (!ev.ambush) run.evUsed.push(ev.id); steps = [mkEvent(ev)]; }
    else steps = [fightStep(run, nextFightEnc(run, R), '？')];
  } else if (t === 'D') steps = [mkSplit()];
  else if (t === 'S') steps = [mkShop(run, R, zone === 'radiant' ? 0.85 : 1)];
  else if (t === 'C') steps = [mkCamp(colOf(run.map, k) === run.map.cols)];
  else if (t === 'T') steps = [{ t: 'chest', locks: { p1: false, p2: false }, gold: 0, ...(zone !== 'neutral' ? { zone } : {}) }];
  else if (t === 'B') steps = [battleStep('boss', run.bossId || pickActBoss(run, R))];
  else if (t === 'G') steps = [guardStep(run)];   // 终幕第 3 层：守关首领（开幕抽好的 run.guardId）
  else steps = [];
  if (Object.values(run.chars).includes('rin')) {
    const fire = run.floor === run.map.cols;
    if (t === 'C') {
      const event = rinCampEvent(run, fire);
      if (event) steps.push(mkEvent(event));
      if (run.act === 4 && fire && run.flags.rinRings === 3) {
        if (run.flags.rinBond === 'mended') run.flags.rinBacklashPerRing = 0;
        else if (run.flags.rinPartners) run.flags.rinBacklashPerRing = 1;
      }
    }
    if (gunnerRin(run.chars)) {
      const clue = t === 'T' && run.act === 1 ? 1 : t === 'C' && fire && run.act === 2 ? 2 : t === 'T' && run.act === 3 ? 4 : 0;
      if (clue) {
        run.flags.rinClues = (run.flags.rinClues || 0) | clue;
        if (clue === 4) run.flags.rinTruth = true;
        rememberRin(run);
      }
    }
  }
  run.steps = echoBefore(run, R, colOf(run.map, k), steps);   // 终幕：进营地 / 商店前的回响事件（没有 ACTS[n].echo 的幕原样返回、不耗随机数）
  return nextStep(run);
}

/* ---------- v1.8 星露（src/core/data/items.js）----------
 * 瓶位 run.P[p].items（ITEM_SLOTS 个，空位 null）；拿到时瓶位满 → 进 run.P[p].itemOffer（待处理），界面弹"替换哪一瓶 / 放弃"，
 * 再发 itemTake {pid, id, replace}（commands.js）。随机只走 rngOf(run) 的 'item' 分流（不影响其他流）。 */
/** 掷一瓶星露（品级权重 ITEM_DROP.rarityW，再在该品级里等概率；按队伍角色过滤专属星露）。 */
export function rollItem(run) {
  const chars = run && run.chars ? [run.chars.p1, run.chars.p2] : [];
  const allowed = core.ITEM_IDS.filter((id) => {
    const it = core.ITEMS[id];
    return it && (!it.char || !chars.length || chars.includes(it.char));
  });
  const pool = allowed.length ? allowed : core.ITEM_IDS;
  const R = rngOf(run), r = R.wpick('item', core.ITEM_DROP.rarityW);
  const ids = pool.filter((id) => core.ITEMS[id].rarity === r);
  return R.pick('item', ids.length ? ids : pool);
}
/** 战斗胜利掉不掉星露：按 run.itemP（缺省 base）掷，big（精英 / 星蚀之夜）掉率再 +elite；没掉 +step、掉了 −step（夹在 0–1）。掉了返回 {p1, p2}。 */
export function rollItemDrop(run, big) {
  const D = core.ITEM_DROP, p0 = run.itemP == null ? D.base : run.itemP;
  const hit = rngOf(run).rnd('item') < Math.min(1, p0 + (big ? D.elite || 0 : 0));
  run.itemP = Math.round(Math.max(0, Math.min(1, p0 + (hit ? -D.step : D.step))) * 100) / 100;
  return hit ? { p1: rollItem(run), p2: rollItem(run) } : null;
}
/** 给 p 一瓶星露：有空瓶位就放进去（返回下标），满了进待处理 itemOffer（返回 -1）。 */
export function gainItem(run, p, id, fx) {
  const P = run.P[p];
  if (!core.ITEMS[id]) return -1;
  if (!Array.isArray(P.items)) P.items = new Array(core.ITEM_SLOTS).fill(null);
  const at = P.items.indexOf(null);
  const name = core.ITEMS[id].name;
  if (at >= 0) { P.items[at] = id; seeItems([id]); fx && fx.toast && fx.toast(`${nameOf(run, p)}拿到星露「${name}」`); return at; }   // seeItems：星录获得记录（只写本机局外进度，不碰 run、不耗随机数）
  (P.itemOffer || (P.itemOffer = [])).push(id);
  fx && fx.toast && fx.toast(`${nameOf(run, p)}的瓶位满了：「${name}」等你决定替换哪一瓶或放弃`);
  return -1;
}

/* ---------- 奖励 ---------- */
export function mkReward(title, kind, gold, per) {
  const idOf = (x) => (x && typeof x === 'object' ? x.id : x);
  if (kind === 'card') seeCards(PIDS.flatMap((p) => (per[p] || []).map(idOf)));   // 星录：奖励里出现过即录入
  const cols = {};
  for (const p of PIDS) {
    const ids = per[p] || [];   // 每项是 id，或 {id, up}（第二幕起已升级的奖励卡）
    cols[p] = { opts: ids.map((x) => ({ id: idOf(x), gave: false, up: !!(x && typeof x === 'object' && x.up) })), recv: null, pick: null, done: !ids.length, none: !ids.length, locked: false, rerolled: false };
  }
  return { t: 'reward', title, kind, gold, cols, withdrawn: { p1: false, p2: false } };
}
export function mkBox(title, sub, ids, bonus) { return { t: 'box', title, sub, items: ids.map((id) => ({ id })), bonus: bonus || null, own: { p1: null, p2: null } }; }
/** 凛 + 菲尔和解信物（事件 513 二选一）：选了一件、另一件还没拿到时 → {另一件: 3}，只用于星匣的附赠位（共鸣遗物位）。
 *  RUN_REV 11（审核 1123）：原来未选的那件在同档里与其他共鸣遗物等权（选 A 后占 1/2、选 B 后占 1/3）。 */
export const BOND_TOKENS = Object.freeze(['sharedEmberFrost', 'rimePromise']);
export function bondTokenBoost(run) {
  if (!gunnerRin(run.chars) || run.flags?.rinBond !== 'mended') return null;
  const own = ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
  const have = BOND_TOKENS.filter((id) => own.includes(id));
  if (have.length !== 1) return null;
  const left = BOND_TOKENS.find((id) => !have.includes(id));
  return { [left]: 3 };
}
export function mkRelicBox(run, R, title, sub, w) {
  const excl = ownedRelicIds(run, 'p1').concat(ownedRelicIds(run, 'p2'));
  const ids = rollRelics(run, R, 3, w, 0, excl);
  const bonus = R.rnd('relic') < 0.15 ? rollRelics(run, R, 1, w, 1, excl.concat(ids), bondTokenBoost(run))[0] : null;
  return mkBox(title, sub, ids, bonus && relicDef(bonus) && relicDef(bonus).res ? bonus : null);
}
export function rollFor(run, p, kind, ownOnly) {
  const ids = rollCards(run, rngOf(run), p, kind, ownOnly);
  // 已升级的奖励卡（第二幕起 10%，第二幕_v1 §5.2）：第一幕概率 0，不耗随机数（结果逐位不变）
  const pu = actOf(run.act).upReward || 0;
  const isFightReward = kind === 'fight' || kind === 'elite' || kind === 'boss' || kind === 'guard';
  if (!pu || !isFightReward) return ids;
  const R = rngOf(run);
  return ids.map((id) => (R.rnd('reward') < pu && cardDef(id) && cardDef(id).up ? { id, up: true } : id));
}
/** 精英 / 首领奖励单张刷新：从同档卡池重抽 1 张（避开 excludeIds，不改稀有软保底）。 */
export function rollOneFor(run, p, kind, excludeIds) {
  const rk = kind || 'elite';
  const ids = rollCards(run, rngOf(run), p, rk, false, null, { n: 1, exclude: excludeIds || [], keepPity: true });
  const id = ids[0] || null;
  if (!id) return null;
  const pu = actOf(run.act).upReward || 0;
  const isFightReward = rk === 'fight' || rk === 'elite' || rk === 'boss' || rk === 'guard';
  const up = !!(pu && isFightReward && rngOf(run).rnd('reward') < pu && cardDef(id) && cardDef(id).up);
  return { id, up };
}
/** 奖励步骤里 p 选中的这张是不是已升级版（送来的卡跟着送礼人那一格走）。 */
export function rewardUp(st, p, id) {
  const c = st.cols[p], o = c.opts.find((x) => x.id === id && !x.gave);
  if (o) return !!o.up;
  if (c.recv && c.recv.id === id) { const g = st.cols[c.recv.from].opts.find((x) => x.id === id); return !!(g && g.up); }
  return false;
}
/** 本幕星匣品级（kind = 'elite' | 'chest'）。 */
export const relicW = (run, kind) => actOf(run.act).relicW[kind].slice();

/* ---------- 战斗结果 ---------- */
/**
 * 战斗胜利。res = { hp: {p1, p2}（战斗结束时的生命）, down: {p1, p2}（结束时是星魂）, passed: {p1, p2}（开战时交给 core 的生命） }。
 * 掉血按"交给 core 的生命 − 结束生命"折回局内生命（CORE_REV 13 起 core 用每人的局内最大生命，交给 core 的就是局内生命）；倒下的回 20% 最大生命。
 */
export function battleWon(run, res, fx) {
  const R = rngOf(run), st = run.step, k = st.kind;
  for (const p of PIDS) {
    const P = run.P[p];
    if (res.down[p] || res.hp[p] <= 0) {
      const rp = revivePctOf(run);   // 进阶 8：ASC_VAL.reviveHpPct
      P.hp = Math.max(1, Math.round(P.maxHp * rp)); run.st.downs[p]++;
      fx && fx.toast(`${nameOf(run, p)}倒下过：战斗胜利后以 ${Math.round(rp * 100)}% 最大生命复活（${P.hp}）`);
    } else {
      const loss = Math.max(0, res.passed[p] - res.hp[p]);
      P.hp = Math.max(1, Math.min(P.maxHp, P.hp - loss));
    }
    P.hpLog.push(P.hp);
  }
  if (res.items) for (const p of PIDS) if (Array.isArray(res.items[p])) run.P[p].items = res.items[p].map((x) => (x && core.ITEMS[x] ? x : null));   // v1.8 星露：战斗里用掉的写回（同生命回写）
  for (const p of PIDS) { const P = run.P[p]; if (P.temp && P.temp.length) P.temp = P.temp.map((t) => Object.assign({}, t, { n: t.n - 1 })).filter((t) => t.n > 0); }
  // 本局临时牌（第二幕事件「灯烬雨」）：每打完一场 −1，到 0 离开牌组
  for (const p of PIDS) { const P = run.P[p]; if (P.deck.some((c) => c.temp)) { P.deck.forEach((c) => { if (c.temp) c.temp--; }); P.deck = P.deck.filter((c) => c.temp == null || c.temp > 0); } }
  run.battlesDone++;
  { const E = core.ENCOUNTERS[st.enc]; if (E) seeEnemies(E.list.map(([key], i) => (st.subs && st.subs[i]) || key)); }   // 星录敌人记录（本机局外存档；不进 run）
  seeRelics(PIDS.flatMap((p) => core.cstBonusOf(run.P[p].deck, run.P[p].ch)));   // 星录：本场生效的星座加护（cstBonusOf 纯读牌组；只写本机局外进度）
  if (k === 'fight' || k === 'anomaly') run.fightsDone++;   // 异变战也算本幕的一场普通战（遭遇进度 / 亚种编排按它数）
  if (k === 'anomaly') run.st.anom = (run.st.anom || 0) + 1;
  if (k === 'elite') { run.elitesDone++; run.st.elites++; }
  if (SKIN_KINDS.includes(k) && !(k === 'boss' && isFinalAct(run))) run.skinDrop = { k, n: run.battlesDone };   // 星绘卡面：只记"第几场胜利、什么战"，掷骰在本机领取时做（skins.js，不动局内随机流）
  if (k === 'boss') { bossDone(run, R); return; }
  if (k === 'guard') { guardDone(run, R); return; }   // 终幕守关首领：星匣 + 卡牌（不给首领遗物）
  // 异变战（亚种分布岗 2026-11-21）：星蚀之夜（rw 'node'）= 精英金币 + 星匣（精英品级）+ 稀有卡三选一；蚀光裂隙（rw 'lite'）= 普通金币 + 稀有卡三选一
  const big = k === 'elite' || (k === 'anomaly' && st.rw === 'node');
  const g = ECON.gold[big ? 'elite' : 'fight'];
  let gold = R.ri('misc', g[0], g[1]) + (st.bonus || 0);
  if (run.lastZone === 'radiant') gold += Math.round(gold * 0.3);
  else if (run.lastZone === 'eclipse') gold += Math.round(gold * 0.15);
  if (k === 'elite' && run.dial) {
    const before = run.dial.charges;
    run.dial.charges = Math.min(run.dial.maxCharges, run.dial.charges + 1);
    if (run.dial.charges > before && fx && fx.toast) fx.toast('精英战胜利：星盘校准充能 +1');
  }
  PIDS.forEach((p) => { run.P[p].gold += gold; });
  const rk = k === 'anomaly' ? 'rare' : k;   // 异变战 = 事件口径的稀有卡三选一（本角色 + 通用 + 双人，不受奖励分层限制："超前拿一张"，同事件「天眼的低语」）
  const title = k === 'anomaly' ? `${st.rw === 'node' ? '星蚀之夜' : '蚀光裂隙'}胜利 · 稀有卡三选一` : `${k === 'elite' ? '精英' : '战斗'}胜利 · ${encName(st.enc)}`;
  const list = [mkReward(title, 'card', gold, { p1: rollFor(run, 'p1', rk), p2: rollFor(run, 'p2', rk) })];
  if (big) list.unshift(mkRelicBox(run, R, k === 'anomaly' ? '星匣 · 星蚀之夜' : '星匣 · 精英掉落', '战斗刚结束、两人都在：先分遗物，再各自选卡', relicW(run, 'elite')));
  const dew = rollItemDrop(run, big);   // v1.8 星露：普通战 25% 起（保底 ±10%），精英 / 星蚀之夜 +30%；两人各一瓶
  if (dew) list.push(mkReward('星露 · 战利品', 'item', 0, { p1: [dew.p1], p2: [dew.p2] }));
  if (ECON.skipUp && ECON.skipUp[k]) for (const x of list) if (x.kind === 'card') { x.skipUp = true; x.reroll = true; x.rollKind = rk; }   // v1.9 / 11.27：精英选牌支持跳过锻星或刷新单张（互斥）
  run.steps = list.concat(run.steps);
  nextStep(run);
}
function bossDone(run, R) {
  if (run.flags.rinBond === 'mended' && !run.flags.rinBossWin) {
    run.flags.rinBossWin = true;
    rememberRin(run);
  }
  if (isFinalAct(run)) { finalDone(run); return; }   // 终幕最终首领：不发奖励，碎片 → 虫洞（结局投票）→ 通关
  const g = ECON.gold.boss, gold = R.ri('misc', g[0], g[1]);
  PIDS.forEach((p) => { run.P[p].gold += gold; });
  const bossRw = mkReward('首领胜利 · 稀有卡三选一', 'card', gold, { p1: rollFor(run, 'p1', 'boss'), p2: rollFor(run, 'p2', 'boss') });
  if (ECON.skipUp && ECON.skipUp.boss) bossRw.skipUp = true;
  bossRw.reroll = true;
  bossRw.rollKind = 'boss';
  run.steps = [
    bossRw,
    Object.assign(mkBox('首领遗物 · 4 件摆在两人中间，各取 1 件', '同名遗物两人不能各拿一件（首领遗物不赠予）', rollBossRelics(run, R)), { boss: true }),
    ...(Object.values(run.chars).includes('rin') ? [mkEvent(RIN_EVENTS.ring)] : []),
    { t: 'frag' }, { t: 'worm' },
  ];
  nextStep(run);
}

/** 战败（res 同 battleWon）：生命按同一口径折回（倒下 = 0），倒下次数 +1，生命曲线记最后一点。不复活、不发奖励。 */
function battleLost(run, res) {
  for (const p of PIDS) {
    const P = run.P[p], down = !!(res.down && res.down[p]) || res.hp[p] <= 0;
    P.hp = down ? 0 : Math.max(0, Math.min(P.maxHp, P.hp - Math.max(0, (res.passed[p] | 0) - (res.hp[p] | 0))));
    if (down) run.st.downs[p]++;
    P.hpLog.push(P.hp);
  }
}

/* ---------- 结算 / 局外 ---------- */
export function loadMeta() {
  let m = null;
  try { m = JSON.parse(localStorage.getItem(META_KEY) || 'null'); } catch (e) { m = null; }
  const out = migrateMeta(m);   // v1 → v2 补缺省（meta.js META_DEF）；存储被禁用 / 坏档 → 缺省
  setSkinPrefs(skinPrefs(out));   // 星绘卡面偏好跟着局外进度走（没变不动版本号）
  return out;
}
export function saveMeta(m) { try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) { /* 存储被禁用：忽略 */ } setSkinPrefs(skinPrefs(m)); }
// 单机和联机各端各记本机进度。只合并已取得的线索与成就，局内分支仅使用开局快照。
export function rememberRin(run) {
  if (!gunnerRin(run.chars)) return;
  const m = loadMeta();
  m.bond ??= {};
  const bond = m.bond['gunner+rin'] ??= {};
  bond.clue = (bond.clue || 0) | (run.flags.rinClues || 0);
  if (run.flags.rinTruth || run.flags.rinBossWin) bond.truth = true;
  if (run.flags.rinBossWin) (m.ach ??= {}).bingShi = true;
  saveMeta(m);
}

export function finishRun(run, win, res) {
  if (!win && res && res.hp && res.passed) battleLost(run, res);   // 团灭：把这一场的生命 / 倒下写回（结算页的生命、倒下、生命曲线）
  const m = loadMeta(), act = run.act || 1, floorsHere = Math.max(0, run.path.length - 1);
  const prev = (run.acts || []).reduce((t, a) => t + a.floors, 0), floors = prev + floorsHere;
  const cleared = (run.acts || []).length + (win ? 1 : 0);              // 打倒的首领数（= 点亮的归途星图段数）
  const firstSegs = Math.max(0, cleared - (m.segs || 0));               // 本局首次点亮的段数
  const allClear = win && act >= MAX_ACT, asc = run.asc | 0;
  const P = pointsOf({ floors, elites: run.st.elites, cleared, firstSegs, allClear }, asc);   // 星图点（meta.js PTS：每层 1 · 精英 3 · 首领 10 · 首次点亮 10 · 通关 20，× 进阶加成）
  const pts = P.total;
  run.result = { win, act, floor: run.floor, floors, pts, ptsBase: P.base, ptsAsc: P.bonus, asc, first: firstSegs > 0, cleared, firstSegs, allClear };
  if (gunnerRin(run.chars)) {
    m.bond ??= {};
    const bond = m.bond['gunner+rin'] ??= {};
    bond.talk = (bond.talk || 0) + (run.flags.rinTalks || 0);
    if (run.flags.rinBond === 'mended' && !run.rinStart?.mended) bond.mend = (bond.mend || 0) + 1;
    if (!win && run.step?.kind === 'boss' && run.flags.rinBond === 'mended' && !run.flags.rinBossWin) run.result.rinLoss = true;
  }
  m.recentEv = (m.recentEv || []).concat(run.evUsed || []).slice(-6);   // 最近约两局见过的事件：下一局权重减半
  m.recentBoss = (m.recentBoss || []).concat((run.acts || []).map((a) => a.boss).filter(Boolean), run.bossId ? [run.bossId] : []).slice(-4);   // 上一局见过的首领：下一局 ×0.5（R-B5）
  run.result.meta = applyRun(m, run.result, asc);   // 星图点 / 段 / 进阶记录与开放 → 报告（新解锁、新点亮、新开放的进阶），结算页显示
  saveMeta(m);
  clearSave();
  run.steps = [];
  run.step = { t: 'result' };
}

/* ---------- 存档（防 SL v1：每一步都存，只存单人双控；设计 doc/twin-spire/design/存档与防SL_v1.md） ----------
 * 存整份 run（含当前步骤 step、步骤队列 steps、战斗步骤里的指令日志 step.blog）：刷新 / 关页后"继续旅程"回到同一步——
 * 战斗按"同一配置 + 已执行的指令"重放回刷新前那一刻，奖励 / 商店 / 事件 / 星匣的内容与随机流状态都在档里，已经结算的不回滚。
 * 写入时机：局内界面每次重绘前（app.js persist，内容没变不写）、战斗每执行一条指令、战斗分出胜负那一刻（先结算再弹面板）。 */
/** 存档。last = 上一次写入的文本（相同就不写，返回 last）；返回这次的存档文本（不存返回 ''）。 */
export function saveRun(run, last) {
  if (!run || run.mode !== 'single' || run.result) return '';
  let j = '';
  try { j = JSON.stringify(run); } catch (e) { return ''; }
  if (last && j === last) return last;
  try { localStorage.setItem(SAVE_KEY, j); } catch (e) { /* 存储被禁用：忽略 */ }
  return j;
}
/** 读档后"重新进入这一步"要清掉的渲染期字段：战斗步骤的 started（否则 app.enterBattle 以为战斗已在进行、不开局）。 */
function freshStep(st) { if (st && typeof st === 'object' && st.t === 'battle') delete st.started; }
/** 存档迁移（读档 / 局域网读主机存档共用）：v1（只有第一幕）→ v2（多幕：act / actStart / acts，地图带 act）→ v3（每一步都存）。认不出返回 null。
 *  v1 / v2 的档里没有步骤信息（当时只在回到地图时存）：按旧行为回到地图。 */
export function migrateRun(obj) {
  const s = obj && typeof obj === 'object' ? obj : null;
  if (!s || !s.map || !s.P || !(s.v === 1 || s.v === 2 || s.v === RUN_V)) return null;
  if (s.v === 1) { s.v = 2; s.act = 1; s.actStart = { fights: 0, elites: 0 }; s.acts = []; }
  if (s.v === 2) { s.v = RUN_V; s.step = null; s.steps = []; }   // 旧档：回地图（旧口径）
  if (!s.act) s.act = 1;
  if (!s.actStart) s.actStart = { fights: 0, elites: 0 };
  if (!Array.isArray(s.acts)) s.acts = [];
  if (!s.map.act) s.map.act = s.act;
  if (!s.bossId) s.bossId = actOf(s.act).pools.boss[0];   // 旧档没抽过首领：用本幕第一位
  if (s.asc == null) s.asc = 0;                              // 进阶前的旧档 = 进阶 0
  if (s.unl === undefined) s.unl = null;                     // 局外解锁前的旧档：不锁、不加（= 旧口径）
  if (!Array.isArray(s.steps)) s.steps = [];
  if (s.step === undefined) s.step = null;
  if (s.dial === undefined) s.dial = (s.map && s.map.line) || s.act >= 4 ? null : initDial(s.act);
  if (s.lastZone === undefined) s.lastZone = 'neutral';
  freshStep(s.step);
  if (s.lanes) for (const p of PIDS) (s.lanes[p] || []).forEach(freshStep);
  for (const p of PIDS) if (s.P[p] && !Array.isArray(s.P[p].items)) s.P[p].items = new Array(core.ITEM_SLOTS).fill(null);   // v1.8 星露前的旧档：空瓶位
  return s;
}
export function loadSave() {
  try { return migrateRun(JSON.parse(localStorage.getItem(SAVE_KEY) || 'null')); } catch (e) { return null; }
}
export function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* 忽略 */ } }

/** 这一场战斗的种子：局种子 × 1009 + 第几场 × 7919（第几场 = 已打赢的场数 + 1；输了就结算，所以每场唯一）。
 *  只由 run 的规则字段算，读档重进同一场得到同一个种子（旧口径用渲染时 +1 的 battleSeq，正常流程下两者相等）。 */
export const battleSeed = (run) => ((run.seed | 0) * 1009 + ((run.battlesDone | 0) + 1) * 7919) >>> 0;

/** 「重打本局」：同一种子、同一对角色、同一进阶、同一份开局时的局外快照（最近事件 / 首领、是否首局、开放内容）从第一幕开头重来。
 *  返回新的 run（同一张地图、同一批开局物资；不结算星图点、不写局外进度）。剧情 run.story 由调用方按原局有没有重建（commands.js）。 */
export function restartRun(run) {
  return newRun(run.seed, { p1: run.chars.p1, p2: run.chars.p2 }, run.mode, { asc: run.asc | 0, keep: { rinStart: run.rinStart, evRecent: run.evRecent, bossRecent: run.bossRecent, firstRun: run.firstRun, unl: run.unl } });
}

/* ---------- 本幕首领（轮换） ---------- */
/** 开幕时抽本幕首领：池子 = acts 的 pools.boss 里 core 已经有的遭遇；只有一个时不耗随机数（第一幕结果逐位不变）；
 *  多个时用 run.rs.map 按权重抽 1（上一局见过的 ×0.5，run.bossRecent 在开局从局外进度读一次）。 */
export function pickActBoss(run, R) {
  const pool = actOf(run.act).pools.boss.filter((id) => core.ENCOUNTERS[id]);
  const fixed = run.firstRun && FIRST_RUN_BOSS[run.act];   // R-B6：第一局第一幕固定伊瑟（不耗随机数）
  if (fixed && pool.includes(fixed)) return fixed;
  if (pool.length <= 1) return pool[0] || actOf(run.act).pools.boss[0];
  const recent = run.bossRecent || [];
  return R.wpick('map', pool.map((id) => [id, recent.includes(id) ? 0.5 : 1]));
}
/** 本幕首领的显示名（地图终点预告、结算）：抽到的遭遇名；没抽时用幕数据的缺省名。 */
export const bossName = (run) => (run && run.bossId && core.ENCOUNTERS[run.bossId] ? core.ENCOUNTERS[run.bossId].name : actOf(run && run.act).boss);
/** 本幕首领的考点一句话（地图预告；遭遇表的 hint 字段，没有返回 ''）。 */
export const bossHint = (run) => (run && run.bossId && ((core.ENCOUNTERS[run.bossId] && core.ENCOUNTERS[run.bossId].hint) || BOSS_HINTS[run.bossId])) || '';

/* ---------- 幕间：碎片 → 虫洞 → 下一幕着陆 ---------- */
/** 首领战后的归途星图碎片：本幕点亮第 frag 段（顶栏 n / 4）。 */
export function takeFrag(run) { run.frags = Math.max(run.frags || 0, actOf(run.act).frag); return run.frags; }
/** 还有没有下一幕（已落地的最后一幕是 acts.MAX_ACT）。 */
export const hasNextAct = (run) => (run.act || 1) < MAX_ACT;
/**
 * 离开虫洞过场（局域网是"两人都点才走"的屏障，联机岗的 wormGo 指令只调这里）：先按虫洞规则回血，
 * 还有下一幕 → nextAct（新地图 + 着陆事件）；最后一幕 → 通关结算。返回 {healed: {p1, p2}, next: 下一幕序号 | 0}。
 */
export function leaveWorm(run) {
  const healed = crossWormhole(run);
  if (hasNextAct(run)) { nextAct(run); return { healed, next: run.act }; }
  finishRun(run, true);
  return { healed, next: 0 };
}
/**
 * 进入下一幕：记下本幕的履历 → 幕序号 +1 → 重置本幕计数（遭遇进度、精英池、上一个？、地图位置、路线计划；本幕的信任折扣按幕号自然失效）
 * → 按新幕参数生成地图（随机只走 run.rs.map）→ 第 0 层着陆事件（物资两人各拿 1 件）。牌组 / 遗物 / 金币 / 生命 / 软保底 / 临时增益原样带走。
 * 只用 rngOf(run) 的分流随机、不读 localStorage（局域网两端同序执行）。
 */
export function nextAct(run) {
  const R = rngOf(run), from = run.act || 1;
  (run.acts || (run.acts = [])).push({ act: from, boss: run.bossId || null, floors: Math.max(0, run.path.length - 1), path: run.path.slice(), fights: actFights(run), elites: actElites(run), hp: { p1: run.P.p1.hp, p2: run.P.p2.hp } });
  run.act = from + 1;
  run.actStart = { fights: run.fightsDone, elites: run.elitesDone };
  run.elitePool = null; run.lastEnc = null; run.lastQFight = false; run.actEnc = [];
  run.pos = 'S'; run.path = ['S']; run.floor = 0;
  run.plans = { p1: [], p2: [] }; run.plansAt = null;
  run.map = genMap(R, ascMapOpts(mapOpts(run.act), run.asc));
  run.dial = initDial(run.act);
  run.lastZone = 'neutral';
  placeAnomaly(run);   // 本幕有 anomaly 键才放（第二、三幕现在没有 = 逐位不变）
  run.bossId = pickActBoss(run, R);
  { const g = pickGuard(run, R); if (g) run.guardId = g; }   // 终幕守关首领（没有守关池的幕不耗随机数、不写字段）
  if (run.act === 2 && ascMods(run.asc).curse) { const who = R.rnd('misc') < 0.5 ? 'p1' : 'p2'; for (let k = 0; k < ascMods(run.asc).curse; k++) addCard(run, who, 'curse1'); }   // 进阶 13：第二幕着陆时随机一人带上诅咒「星蚀低语」（v1.2：开局两人各一张 / 开局一人一张 都让第一幕最后一级陡到 −10 以上）
  run.steps = landingSteps(run, R);
  nextStep(run);
  return run;
}
/** 着陆事件（第二幕起；第一幕的"坠毁的星舟"在 newRun）：本幕物资池里去掉已经有的遗物，抽 4 件，两人各拿 1 件（星匣规则）。 */
function landingSteps(run, R) {
  const L = actOf(run.act).landing;
  if (!L) return [];
  const owned = new Set(PIDS.flatMap((p) => run.P[p].relics.map((r) => r.key || r.id).filter(Boolean)));
  const pool = L.supplies.filter((k) => { const d = supplyDef(k); return d && !(d.kind === 'relic' && owned.has(k)); });
  const items = R.shuffle('relic', pool).slice(0, landingCount(run, run.act)).map((k) => ({ supply: k }));   // 结识了本星球同伴 → 5 件
  return [{ t: 'box', title: L.title, sub: L.sub, items, own: { p1: null, p2: null }, bonus: null, supply: true, landing: run.act }];
}

/* ---------- 选牌器"选完做什么"（pick 步骤；界面只负责选，结算在这里） ---------- */
/** 选牌结果落地。c = 选中的牌组项（null = 不选）。返回给提示条的一句话（'' = 没做事）；金币不够时返回以"!"开头的警告。
 *  删卡：只有花了钱的删卡（商店、分头行动的商店）才让这副牌组的删卡价 +25；事件里免费的删卡不涨价（st.price = 0）。 */
export function applyPick(run, st, c) {
  if (!c) return '';
  const P = run.P[st.pid];
  if (st.mode === 'upgrade') { c.up = true; return `已升级「${cardDef(c.id) ? cardDef(c.id).name : c.id}」`; }
  if (st.mode === 'remove') {
    const payer = st.payer || st.pid, price = st.price || 0;
    if (run.P[payer].gold < price) return '!金币不够，删卡取消';
    run.P[payer].gold -= price; P.deck = P.deck.filter((x) => x.u !== c.u);
    if (price > 0) P.removes++;
    // 商店删卡：pick 步骤之后紧跟着重新排进队列的商店步骤（局域网快照是 JSON，不能靠对象引用找它，联机岗 2026-11-21）
    const shop = st.shopRef ? (run.steps.find((x) => x.t === 'shop') || (typeof st.shopRef === 'object' ? st.shopRef : null)) : null;
    if (shop) { shop.rm[st.pid] = true; if (payer !== st.pid) { shop.gave[payer]++; run.st.buyFor[payer]++; } }
    return `已删除${nameOf(run, st.pid)}的「${cardDef(c.id) ? cardDef(c.id).name : c.id}${c.up ? '+' : ''}」`;
  }
  if (st.mode === 'swap') {
    // 以物易物（第二幕事件「夜市以物易物」）：交出非起始牌，换一张同品级、已升级的本角色牌（随机走 event 流；池子不含交出的那张）
    const d = cardDef(c.id), pool = poolOf(run, P.ch, { rarity: d.rarity, deck: P.deck, char: P.ch, tiers: (run.act || 1) >= 2 ? core.openTiers(99, true, run.act) : undefined }).filter((id) => id !== c.id);   // 局外未解锁的卡换不到
    if (!pool.length) return '!没有能换的牌';
    const nid = rngOf(run).pick('event', pool);
    P.deck = P.deck.filter((x) => x.u !== c.u);
    addCard(run, st.pid, nid, true);
    return `${nameOf(run, st.pid)}用「${d.name}」换到「${cardDef(nid).name}+」`;
  }
  if (st.mode === 'give') {
    { const f = core.notForWhy(c.id, run.P[other(st.pid)].ch); if (f) return '!' + f + '，交换取消'; }   // 卡的 notFor（援护交不到菲尔手里）
    P.deck = P.deck.filter((x) => x.u !== c.u);
    addCard(run, other(st.pid), c.id, true);
    return `${nameOf(run, st.pid)}把「${cardDef(c.id) ? cardDef(c.id).name : c.id}」交给了${nameOf(run, other(st.pid))}（已升级）`;
  }
  return '';
}

/* ---------- 遗物的局内代价（伊瑟之心：营地不能休憩、穿越虫洞只回 50% 已损失生命；字段在 core.RELICS） ---------- */
/** 某人的遗物里第一个带字段 k 的值（core 遗物；没有返回 null）。 */
export function relicFlag(run, p, k) {
  for (const r of run.P[p].relics) {
    const id = coreRelicId(r), d = id && core.RELICS[id];
    if (d && d[k] != null && d[k] !== false) return d[k];
  }
  return null;
}
/** 能不能在营地回血（休憩、被守夜时的休憩、共修的 10%、分头行动营地的休憩）：返回 '' 或原因。 */
export function restWhy(run, p) {
  return relicFlag(run, p, 'noRest') ? `${nameOf(run, p)}持有「伊瑟之心」：营地不能休憩` : '';
}
/** 穿越虫洞回多少生命：默认回满；伊瑟之心 wormholeHeal = 0.5 → 回已损失生命的 50%（向下取整）。 */
export function wormholeHealOf(run, p) {
  const P = run.P[p], f = relicFlag(run, p, 'wormholeHeal'), a = run.asc ? ascMods(run.asc).wormPct : 1;   // 进阶 5：回已损失的 75%（与伊瑟之心相乘）
  return Math.floor((P.maxHp - P.hp) * (f == null ? 1 : f) * a);
}
/** 穿越虫洞：按上式回血，返回 {p1, p2} 回了多少。 */
export function crossWormhole(run) {
  const out = {};
  for (const p of PIDS) { const h = wormholeHealOf(run, p); run.P[p].hp += h; run.P[p].hpLog.push(run.P[p].hp); out[p] = h; }
  return out;
}

/* ---------- 营地结算（规则在这里；界面 camp 只收集选择） ---------- */
/** 守夜者的小回报（v1.3 玩法系统，暂定）：下一场战斗第 1 回合 +8 格挡（借用 core 的应急护盾核效果，1 场）。 */
export const WATCH_TEMP = Object.freeze({ id: 'shieldCore', n: 1, name: '守夜的警觉' });
/** 两人的营地选择合法吗（结算按钮亮不亮）：一方守夜 → 另一方要选满两件事；否则两人各选一项。 */
export function campReady(st) {
  return PIDS.every((p) => (st.ch[other(p)] === 'watch' ? st.two[p].filter(Boolean).length === 2 : !!st.ch[p]));
}
/** 某个营地选项对 p 能不能选：返回 '' 或原因（界面 data-off 用）。k = rest / smith / watch / cotrain；two = 被守夜时的"两件事"之一。 */
export function campWhy(run, st, p, k) {
  const o = other(p);
  if (k === 'rest') return restWhy(run, p);
  if (k === 'watch' && st.ch[o] === 'watch') return '两人不能同时守夜';
  return '';
}
/**
 * 营地结算。st = camp 步骤（ch / two）。返回 {lines, picks}：回血已直接写进 run；锻星 / 共修的选牌步骤由调用方插进队列。
 * 组合表（坑 #59）：一方守夜 → 守夜者不行动（得到 WATCH_TEMP），另一方做"两件事"；两人都共修 → 各替对方升 1 张联动牌 + 各回 10%；
 * 只有一人共修 → 按锻星结算。伊瑟之心持有者的休憩 / 共修回血不生效（界面已置灰，这里兜底）。
 */
export function resolveCamp(run, st) {
  const acts = {}, lines = [], picks = [];
  for (const p of PIDS) {
    const o = other(p), a = st.ch[p], b = st.ch[o];
    if (a === 'watch') acts[p] = [];
    else if (b === 'watch') acts[p] = st.two[p].slice();
    else if (a === 'cotrain' && b === 'cotrain') acts[p] = ['cosmith', 'heal10'];
    else acts[p] = [a === 'cotrain' ? 'smith' : a];
  }
  if (st.ch.p1 === 'watch' || st.ch.p2 === 'watch') {
    run.st.watch++;
    const w = st.ch.p1 === 'watch' ? 'p1' : 'p2', P = run.P[w];
    (P.temp || (P.temp = [])).push(Object.assign({}, WATCH_TEMP));
    lines.push(`${nameOf(run, w)}守夜：下一场战斗第 1 回合 +8 格挡`);
  }
  if (st.ch.p1 === 'cotrain' && st.ch.p2 === 'cotrain') run.st.cotrain++;
  for (const p of PIDS) for (const a of acts[p]) {
    if (a === 'rest' || a === 'heal10') {
      const why = restWhy(run, p);
      if (why) { lines.push(why); continue; }
      const h = healOf(run.P[p], a === 'rest' ? restPctOf(run) : cotrainPctOf(run)); run.P[p].hp += h;   // 进阶 3：休憩 22% / 共修 7%
      lines.push(`${nameOf(run, p)}${a === 'rest' ? '休憩' : '共修'}：+${h} 生命`);
    } else if (a === 'smith' || a === 'cosmith') {
      const deckOf = a === 'smith' ? p : other(p);
      picks.push(mkPickStep({ mode: 'upgrade', pid: deckOf, by: p, linked: a === 'cosmith', title: a === 'smith' ? `锻星：${nameOf(run, p)}升级自己的 1 张牌` : `共修：${nameOf(run, p)}替${nameOf(run, deckOf)}升级 1 张联动牌`, sub: a === 'cosmith' ? '只列联动牌：刻印、引爆、伏星、给搭档格挡、连携、挺身、呼应、输送、双人卡' : '升级前 / 升级后并排比较' }));
    }
  }
  PIDS.forEach((p) => run.P[p].hpLog.push(run.P[p].hp));
  return { lines, picks };
}

/* ---------- 小工具 ---------- */
export const rmPrice = (run, p) => removePrice(run, p);
export const upgradable = (run, it) => !it.up && !isCurse(it.id) && !!cardDef(it.id);
