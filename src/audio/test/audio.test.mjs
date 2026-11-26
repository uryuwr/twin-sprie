// 音频接入 · node 单测（不需要浏览器 / Web Audio）：node src/audio/test/audio.test.mjs
// 覆盖：音色库结构与 A/B 切换口、每个配方在假 AudioContext 上能完整建图（含 9 段环境）、玻璃模态只给晶体物件、
//       卡牌音效配方（由特效配方推出）与关键帧常数没漂移、战斗事件 → 音效路由（含"出牌不响武器声、每段命中一声"的全卡断言）、
//       切入 / 星位盘 / 第二幕 / 第三幕、战斗音频视图、局外按钮分类与场景、设置与 A/B 读写、无 Web Audio 时的空操作。失败时退出码 1。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { THEMES, SOUNDS, PICK, AMBIENCE, buildSound, buildAmbience } from '../sfx_bank.js';
import { createRouter, createAudioView, cutinCues, WEAPON_SFX } from '../battle_view.js';
import { cardSfx, MOTIF, LEAD, DET_GATHER, MARK_LAND, SHIELD_MATE } from '../card_sfx.js';
import { classifyAct, sceneOf, createRunAudio, netToastSfx } from '../run_audio.js';
import * as audio from '../index.js';
import { EV, UI } from '../../battle/contracts.js';
import { CARDS, EV_EXTRA } from '../../core/index.js';
import { recipeFor, RECIPE_IDS, specOf, parseRecipe, PHASES } from '../../battle/fx/vfx_recipes.js';
import { installFakeAudio, fakeContext } from './fake_ac.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let fail = 0, pass = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}：期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}`);
const IDS = new Set(SOUNDS.map((d) => d.id));
const PACKS = new Set(['core', 'atk', 'meta', 'const', 'act1', 'act2', 'act3', 'act4']);

/* —— 音色库 —— */
eq(Object.keys(THEMES), ['arcane'], '游戏只保留 ② 魔导科技');
ok(SOUNDS.length >= 100, '音效 ≥ 100 种（实际 ' + SOUNDS.length + '）');
eq(IDS.size, SOUNDS.length, '音效 id 不重复');
eq(AMBIENCE.map((a) => a.id), ['menu', 'fold', 'map', 'fold2', 'map2', 'fold3', 'map3', 'fold4', 'map4'], '九段环境：主菜单 + 四幕 × 地图 / 战斗');
ok(SOUNDS.every((d) => typeof d.build === 'function' && Number.isFinite(d.loud) && d.dur > 0), '每个音效都有配方、目标响度、时长');
ok(SOUNDS.every((d) => PACKS.has(d.pack || 'core')) && AMBIENCE.every((a) => PACKS.has(a.pack)), '分包名都在已知包里');
ok(AMBIENCE.every((a) => a.pack === 'core' ? a.id === 'menu' : a.pack === 'act' + ((/\d$/.exec(a.id) || ['1'])[0])), '每幕的环境在自己那一幕的包里（主菜单在 core）');
const withB = SOUNDS.filter((d) => (d.variants || 1) > 1).map((d) => d.id);
eq(Object.keys(PICK).sort(), withB.slice().sort(), 'PICK 覆盖全部有 B 版的音效');
eq(withB.length, 16, '16 个关键项有 B 版');
ok(withB.every((id) => (SOUNDS.find((d) => d.id === id).pack || 'core') === 'core'), '16 个关键项都在 core 包（首次点击就能试听）');
ok(Object.values(PICK).every((v) => v === 'a'), '默认全用 A 版（制作人 2026-11-21）');
ok(SOUNDS.filter((d) => (d.loud || 0) > -11).length === 0, '响度层级：没有比引爆（−11）更响的音效');
ok(SOUNDS.filter((d) => d.hit != null).every((d) => d.hit >= 0 && d.hit < d.dur), 'hit 锚点落在缓冲里');
ok(WEAPON_SFX.every((id) => { const d = SOUNDS.find((s) => s.id === id); return d && d.hit === 0; }), '武器声全部"命中帧起音"（hit = 0）');

/* —— 每个配方都能在假 AudioContext 上完整建图（参数非法 / 负时间点 / 指数斜坡到 0 都会抛） —— */
installFakeAudio();
{
  let bad = [], maxN = 0, maxId = '';
  for (const d of SOUNDS) for (const v of (d.variants || 1) > 1 ? ['a', 'b'] : ['a']) {
    try {
      const ctx = fakeContext(48000);
      buildSound({ ctx, gc() {} }, { dry: ctx.createGain(), wet: ctx.createGain() }, d.id, v, 'arcane', 0.003);
      const n = ctx.stats().nodes; if (n > maxN) { maxN = n; maxId = d.id + '#' + v; }
    } catch (e) { bad.push(d.id + '#' + v + '：' + e.message); }
  }
  eq(bad, [], '全部音效配方建图不抛错');
  ok(maxN < 400, `单个音效节点数 < 400（最多 ${maxId} ${maxN}）`);
  bad = [];
  for (const a of AMBIENCE) {
    try { const ctx = fakeContext(32000); const gcs = []; buildAmbience({ ctx, gc: (n, t) => gcs.push(t) }, { dry: ctx.createGain(), wet: ctx.createGain() }, a.id, 'arcane', 1.5 + a.len + a.xf); ok(ctx.stats().nodes < 1500, `环境 ${a.id} 节点数 ${ctx.stats().nodes} < 1500`); }
    catch (e) { bad.push(a.id + '：' + e.message); }
  }
  eq(bad, [], '九段环境建图不抛错');
}

/* —— ② 去玻璃化：玻璃 / 晶体 / 钟模态（T.glass / T.bell）只给晶体、冰、钟这些物件用（制作人 2026-11-21"太多玻璃声"） —— */
{
  const src = fs.readFileSync(path.join(HERE, '../sfx_bank.js'), 'utf8')
    .replace(/\n  return T;\n}/, "\n  for (const __k of ['glass', 'bell']) { const __f = T[__k]; T[__k] = (...a) => { globalThis.__glass = (globalThis.__glass || 0) + 1; return __f(...a); }; }\n  return T;\n}");
  const tmp = path.join(os.tmpdir(), 'ts_bank_glass_' + process.pid + '.mjs');
  fs.writeFileSync(tmp, src);
  const B = await import(pathToFileURL(tmp).href);
  const used = [];
  for (const d of B.SOUNDS) for (const v of (d.variants || 1) > 1 ? ['a', 'b'] : ['a']) {
    globalThis.__glass = 0;
    const ctx = fakeContext(48000);
    B.buildSound({ ctx, gc() {} }, { dry: ctx.createGain(), wet: ctx.createGain() }, d.id, v, 'arcane', 0.003);
    if (globalThis.__glass) used.push(d.id);
  }
  fs.unlinkSync(tmp);
  const ALLOWED = new Set(['a2.bellTick', 'a2.bellToll', 'a3.statusCard', 'a3.iceCrack', 'a3.iceChip', 'a3.frost', 'bt.sheathIn', 'bt.unsheathOut']);
  eq(used.filter((id) => !ALLOWED.has(id)), [], '玻璃 / 晶体 / 钟模态只出现在钟、冰、晶体类音效');
  ok(!used.some((id) => /^ui\.|^card\./.test(id)), '界面 / 卡牌音效没有玻璃模态');
}

/* —— 卡牌音效配方：由特效配方推出，母题表覆盖全部母题；关键帧常数与 vfx_motifs.js 源码一致 —— */
{
  const motifs = new Set();
  for (const id of RECIPE_IDS) { const sp = specOf(id); for (const s of typeof sp === 'object' ? Object.values(sp) : [sp]) { const r = parseRecipe(s); for (const ph of PHASES) for (const it of r[ph]) if (!['det', 'mark', 'block'].includes(ph)) motifs.add(it.m); } }
  eq([...motifs].filter((m) => !(m in MOTIF)).sort(), [], '特效配方里的每个母题都在音效母题表里（新母题要补一行）');
  ok(Object.values(MOTIF).every((m) => m === null || IDS.has(m[0])), '母题表里的音效都在音色库里');
  const mot = fs.readFileSync(path.join(HERE, '../../battle/fx/vfx_motifs.js'), 'utf8');
  ok(/M\.detonate = [\s\S]*?const dl = 0\.12;/.test(mot) && DET_GATHER === 0.12, '引爆收束 0.12 s 与 M.detonate 一致');
  ok(/M\.markFly = [\s\S]*?travel\([^;]*, 0\.16,/.test(mot) && MARK_LAND.fly === 0.16, '刻印飞行 0.16 s 与 M.markFly 一致');
  ok(/M\.shield = [\s\S]*?a\.fromMate \? 0\.18 : 0/.test(mot) && SHIELD_MATE === 0.18, '给搭档加盾 0.18 s 与 M.shield 一致');
  ok(/M\.meteor = [\s\S]*?delay: 0\.14/.test(mot) && MOTIF.meteor[1] === 0.14, '流星落地 0.14 s 与 M.meteor 一致');
  ok(LEAD === 0.06, '弹道 LEAD = fx T.shotLead / 1000');
  eq(cardSfx(CARDS.strike, 'gunner').launch.map((x) => x[0]), ['bt.shot'], '菲尔打击：枪口焰 → 开火');
  eq(cardSfx(CARDS.strike, 'lutia').hit.map((x) => x[0]), ['bt.slashLight'], '露缇亚打击：剑弧 → 挥剑');
  if (CARDS.fullMoon) eq(cardSfx(CARDS.fullMoon, 'lutia').final.map((x) => x[0]), CARDS.fullMoon.rarity === 'rare' ? ['bt.fullMoon'] : [], '满月：稀有档收尾 = 长剑鸣');
  if (CARDS.roseRapid) ok(cardSfx(CARDS.roseRapid, 'gunner').final.some((x) => x[0] === 'bt.rose') === (recipeFor(CARDS.roseRapid, 'gunner').tier.ord >= 1), '玫瑰连射：罕见档起收尾 = 玫瑰火燃响');
}

/* —— 路由（基础） —— */
let t = 0;
const R = createRouter({ cards: CARDS, chars: () => ({ p1: 'lutia', p2: 'gunner' }), enc: () => 'E1', now: () => t });
const S = { phase: 'player', players: { p1: { name: '露缇亚', maxHp: 75, hp: 75 }, p2: { name: '菲尔', maxHp: 75, hp: 75 } }, enemies: [{ id: 'e1', key: 'jelly', maxHp: 40, alive: true }] };
const run = (ev, st = S) => R.event(ev, st);
const names = (ev, st) => run(ev, st).map((x) => x[0]);
eq(names({ type: EV.BATTLE_START }), [], '普通战开局不放首领登场');
const RB = createRouter({ cards: CARDS, enc: () => 'B1', now: () => 0 });
eq(RB.event({ type: EV.BATTLE_START }, S).map((x) => x[0]), ['sh.bossIntro'], '首领战开局（没有切入时）');
RB.cutin({ phase: 'queued', kind: 'boss' });
eq(RB.event({ type: EV.BATTLE_START }, S).map((x) => x[0]), [], '首领切入接管登场声');
eq(names({ type: EV.TURN_START, turn: 1 }), ['card.turnStart'], '回合开始');
const draw = run({ type: EV.DRAW, pid: 'p1', cards: [1, 2, 3, 4, 5].map((i) => ({ uid: 'c' + i, id: 'strike' })) });
eq(draw.map((x) => x[0]), ['card.draw', 'card.draw', 'card.draw', 'card.draw', 'card.draw'], '抽 5 张 = 5 声');
eq(draw.map((x) => +x[1].when.toFixed(2)), [0, 0.07, 0.14, 0.21, 0.28], '抽牌错开 70ms');
eq(names({ type: EV.ENERGY, pid: 'p1', value: 3, max: 3, _prev: 0 }), [], '回合开始回满能量不响');

/* —— 制作人反馈 2026-11-21："出牌先 biu 一下、命中再响一下" → 出牌只离手，武器声在出手帧（damage）每段一次 —— */
eq(names({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1' }), ['card.release'], '露缇亚打击：出牌只响离手');
eq(names({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c1', id: 'strike', target: 'e1', from: 'sheath' }), [], '拔鞘攻击牌：出牌不再重复放 card.release');
eq(names({ type: EV_EXTRA.SHEATH, pid: 'p1', uid: 'c1', id: 'strike', charge: 0 }), ['bt.sheathIn'], '霜剑鞘入鞘：冰剑归鞘音效');
eq(names({ type: EV_EXTRA.UNSHEATH, pid: 'p1', uid: 'c1', id: 'strike', charge: 2, target: 'e1', cost: 0 }), ['bt.unsheathOut'], '霜剑鞘拔鞘：冰剑拔鞘音效');
{
  const out = run({ type: EV.DAMAGE, src: 'p1', target: 'e1', amount: 6, hpLoss: 6, blocked: 0, block: 0, hp: 34, hit: 1, hits: 1, kind: 'attack' });
  eq(out.filter((x) => WEAPON_SFX.includes(x[0])).map((x) => [x[0], x[1].at]), [['bt.slashLight', 0]], '露缇亚打击：命中帧一声挥剑（at 0）');
  ok(out.some((x) => x[0] === 'bt.hitLight' && x[1].at === 0), '近战受击同一刻');
}
eq(names({ type: EV.CARD_MOVE, pid: 'p1', uid: 'c1', id: 'strike', to: 'discard' }), [], '打出后进弃牌堆不响');
eq(names({ type: EV.CARD_PLAY, pid: 'p2', uid: 'c2', id: 'strike', target: 'e1' }), ['card.release'], '菲尔打击：出牌不开火');
{
  const out = run({ type: EV.DAMAGE, src: 'p2', target: 'e1', amount: 6, hpLoss: 6, blocked: 0, block: 0, hp: 28, hit: 1, hits: 1, kind: 'attack' });
  eq(out.filter((x) => WEAPON_SFX.includes(x[0])).map((x) => [x[0], x[1].at]), [['bt.shot', 0]], '菲尔打击：开火在出手帧');
  ok(out.some((x) => x[0] === 'bt.hitLight' && x[1].at === LEAD), '弹道落点 = 出手帧 + LEAD');
  run({ type: EV.CARD_MOVE, pid: 'p2', uid: 'c2', id: 'strike', to: 'discard' });
}
/* 全卡断言：两人所有攻击牌（含多段、连射、引爆），一次出牌内：出牌时 0 声武器；每段 damage 恰好 1 声武器、时刻 ≥ 0（不早于出手帧）；
 * 同一个武器声不会"出牌一次 + 命中一次"；品级加层每张牌至多一次 */
{
  const owners = { lutia: ['p1', 'lutia'], gunner: ['p2', 'gunner'] };
  const bad = [];
  let n = 0;
  for (const c of Object.values(CARDS)) {
    if (c.type !== 'attack' || c.token) continue;
    const who = owners[c.char] ? [owners[c.char]] : [owners.lutia, owners.gunner];
    if (c.char === 'rin' || c.char === 'any') who.push(['p1', 'rin']);
    for (const [pid, ch] of who) {
      const r = createRouter({ cards: CARDS, chars: () => ({ p1: 'lutia', p2: 'gunner', [pid]: ch }), now: () => 1e6 });
      const st = { phase: 'player', players: S.players, enemies: [{ id: 'e1', key: 'jelly', maxHp: 300, alive: true }, { id: 'e2', key: 'jelly', maxHp: 300, alive: true }] };
      const hits = Math.max(1, c.hits | 0), targets = c.aoe ? ['e1', 'e2'] : ['e1'];
      const atPlay = r.event({ type: EV.CARD_PLAY, pid, uid: 'u' + n, id: c.id, target: 'e1' }, st);
      const wPlay = atPlay.filter((x) => WEAPON_SFX.includes(x[0]));
      if (wPlay.length) bad.push(`${c.id}/${ch} 出牌时有武器声 ${wPlay.map((x) => x[0])}`);
      if (atPlay.map((x) => x[0]).join() !== 'card.release') bad.push(`${c.id}/${ch} 出牌应只有离手：${atPlay.map((x) => x[0])}`);
      if (c.det || c.detonate) r.event({ type: EV.DETONATE, by: pid, target: 'e1', color: pid === 'p1' ? 'p2' : 'p1', layers: 2 }, st);
      let tiers = 0;
      for (let h = 1; h <= hits; h++) for (const tg of targets) {
        const out = r.event({ type: EV.DAMAGE, src: pid, target: tg, amount: 5, hpLoss: 5, blocked: 0, block: 0, hp: 200, hit: h, hits, kind: 'attack' }, st);
        const w = out.filter((x) => WEAPON_SFX.includes(x[0]));
        if (w.length !== 1) bad.push(`${c.id}/${ch} 第 ${h} 段（${tg}）武器声 ${w.length} 个：${w.map((x) => x[0])}`);
        if (w.some((x) => !(x[1].at >= 0))) bad.push(`${c.id}/${ch} 武器声早于出手帧`);
        tiers += out.filter((x) => x[0] === 'bt.tierU' || x[0] === 'bt.tierR').length;
      }
      if (tiers > 1) bad.push(`${c.id}/${ch} 品级加层响了 ${tiers} 次`);
      const cs = cardSfx(c, ch);
      if ((cs.ord >= 1) !== (tiers === 1)) bad.push(`${c.id}/${ch} 品级加层：ord ${cs.ord}、响了 ${tiers} 次`);
      n++;
    }
  }
  eq(bad.slice(0, 8), [], `全部攻击牌（${n} 个角色 × 牌组合）：出牌无武器声、每段命中一声武器、品级加层一次`);
}
eq(names({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c4', id: 'defend', target: 'p1' }), ['card.play'], '技能牌 = 打出');
eq(names({ type: EV.CARD_PLAY, pid: 'p1', uid: 'c5', id: 'guardStar', target: 'p1' }), [], '伏星牌打出不响（由 trapSet 出声）');
eq(names({ type: EV.TRAP_SET, by: 'p1', owner: 'p1', slot: 0 }), ['bt.trapSet'], '盖伏星');
eq(names({ type: EV.ENERGY, pid: 'p1', value: 2, max: 3, _prev: 1 }), ['card.energy'], '回合中获得能量');
eq(names({ type: EV.ENERGY, pid: 'p1', value: 1, max: 3, _prev: 2 }), [], '花能量不响');
eq(names({ type: EV.DAMAGE, src: 'e1', target: 'p1', amount: 4, hpLoss: 4, blocked: 0, block: 0, hp: 71, kind: 'attack' }), ['bt.hitHeavy'], '你掉血 = 导演 2 档（中）');
eq(names({ type: EV.DAMAGE, src: 'e1', target: 'p1', amount: 20, hpLoss: 20, blocked: 0, block: 0, hp: 51, kind: 'attack' }), ['bt.hitHeavy'], '你挨重击 = 导演 3 档');
eq(names({ type: EV.DAMAGE, src: 'e1', target: 'p1', amount: 8, hpLoss: 3, blocked: 5, block: 0, hp: 68, kind: 'attack' }), ['bt.blockBreak', 'bt.hitHeavy'], '格挡被打穿 + 受击');
eq(names({ type: EV.DAMAGE, src: 'e1', target: 'p1', amount: 5, hpLoss: 0, blocked: 5, block: 3, hp: 68, kind: 'attack' }), ['bt.hitLight'], '被格挡吃掉 = 轻声');
eq(names({ type: EV.DAMAGE, target: 'e1', hpLoss: 3, blocked: 0, block: 0, kind: 'direct', cause: 'burn' }), ['bt.burn'], '灼烧结算');
{
  run({ type: EV.CARD_PLAY, pid: 'p2', uid: 'm1', id: 'flare', target: 'e1' });
  const m = run({ type: EV.MARK, target: 'e1', color: 'p2', by: 'p2', delta: 1, value: 1, cause: 'card' });
  eq(m.map((x) => [x[0], +x[1].at.toFixed(3)]), [['bt.mark', +(LEAD + MARK_LAND.fly).toFixed(3)]], '刻印：落在弹道 + 星芒飞行之后');
  run({ type: EV.CARD_MOVE, pid: 'p2', uid: 'm1', id: 'flare', to: 'discard' });
}
eq(names({ type: EV.MARK, target: 'e1', color: 'p1', delta: -1, value: 1, cause: 'decay' }), [], '星痕衰减不响');
t = 1000;
eq(run({ type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 2 }).map((x) => [x[0], x[1].at]), [['bt.detonate', DET_GATHER], ['bt.duoBurst', DET_GATHER]], '引爆（配合引爆：引爆搭档的星痕）：冲击对到收束后的炸开 + 两色合鸣层');
t = 1200;
const det = run({ type: EV.DAMAGE, target: 'e1', hpLoss: 20, blocked: 0, block: 0 });
eq(det.map((x) => x[0]), ['bt.hitLight'], '引爆后的伤害只给轻声');
// 引爆两套（v1.8，director.DET）：自爆 = 引爆声压低、无合鸣层、随后受击照常轻声；配合引爆之后玩家出手那段 = 重击声
{ const sd = run({ type: EV.DETONATE, by: 'p1', target: 'e1', color: 'p1', layers: 2 });
  ok(sd.length === 1 && sd[0][0] === 'bt.detonate' && sd[0][1].gain < 1, '自爆：单层引爆声、压低', sd);
  eq(run({ type: EV.DAMAGE, src: 'p1', target: 'e1', hpLoss: 20, blocked: 0, block: 0, kind: 'direct' }).map((x) => x[0]), ['bt.hitLight'], '自爆之后的伤害给轻声');
  run({ type: EV.DETONATE, by: 'p2', target: 'e1', color: 'p1', layers: 2, source: 'partner' });
  eq(run({ type: EV.DAMAGE, src: 'p2', target: 'e1', hpLoss: 20, blocked: 0, block: 0, kind: 'direct' }).map((x) => x[0]), ['bt.hitHeavy'], '配合引爆之后玩家出手那段给重击声'); }
eq(det[0][1].gain, 0.5, '引爆后的轻声减半');
t = 5000;
eq(names({ type: EV.STATUS, target: 'e1', key: 'weak', delta: 1, value: 1 }), ['bt.debuff'], '减益');
eq(names({ type: EV.STATUS, target: 'e1', key: 'str', delta: 2, value: 2 }), ['bt.buff'], '增益');
eq(names({ type: EV.STATUS, target: 'e1', key: 'burn', delta: 3, value: 3 }), ['bt.burn'], '施加灼烧');
eq(names({ type: EV.STATUS, target: 'e1', key: 'weak', delta: -1, value: 0 }), [], '状态减少不响');
eq(run({ type: EV.BLOCK, target: 'p1', delta: 5, value: 5, cause: 'card', src: 'p1' }).map((x) => [x[0], x[1].at]), [['bt.block', 0]], '获得格挡');
eq(run({ type: EV.BLOCK, target: 'p2', delta: 5, value: 5, cause: 'card', src: 'p1' }).map((x) => [x[0], x[1].at]), [['bt.block', SHIELD_MATE]], '给搭档格挡：等星芒飞到');
eq(names({ type: EV.BLOCK, target: 'p1', delta: 8, value: 8, cause: 'trap' }), [], '伏星给的格挡由伏星触发声代替');
eq(names({ type: EV.TRAP_FLIP, owner: 'p1', slot: 0, cause: 'trigger', id: 'guardStar', by: 'p1' }), ['bt.trapTrigger'], '伏星触发');
for (const id of ['iai', 'crescent', 'chargeSlash']) {
  eq(names({ type: EV.TRAP_FLIP, owner: 'p2', slot: 0, cause: 'dawn', id, by: 'p1' }), ['bt.trapTrigger'], id + ' 翻牌本身只有伏星音');
  const hit = names({ type: EV.DAMAGE, trapCard:id, src:'p1', target:'e1', amount:6, hpLoss:6, blocked:0, block:0, hit:1, hits:1, kind:'trap' });
  eq(hit.filter(n => WEAPON_SFX.includes(n)), ['bt.slashHeavy'], id + ' 伤害落点发出一次重剑声');
}
eq(names({ type: EV.INTENT, eid: 'e1', intent: { kind: 'attack', charged: true } }), ['bt.enemyCharge'], '敌人蓄力');
eq(names({ type: EV.INTENT, eid: 'e1', intent: { kind: 'attack', charged: true, dmg: 9 } }), [], '蓄力意图数值变化不重复响');
eq(names({ type: EV.ENEMY_ACT, eid: 'e1', kind: 'attack' }), ['bt.enemyAttack'], '敌人攻击（前摇）');
eq(names({ type: EV.ENEMY_ACT, eid: 'e1', kind: 'buff' }), [], '敌人施放增益由 status 出声');
eq(names({ type: EV.PHASE, phase: 'enemy' }), ['card.turnEnd'], '回合结束');
eq(names({ type: EV.DISCARD_HAND, pid: 'p1', uids: ['c7', 'c8'] }), ['card.discard'], '回合末弃整手一声');
eq(names({ type: EV.DEATH, target: 'e1' }), ['bt.enemyDeath'], '敌人死亡');
eq(names({ type: EV.DOWN, pid: 'p1' }), ['bt.down'], '倒下变星魂');
eq(names({ type: EV.REVIVE, pid: 'p1', by: 'p2', hp: 10 }), ['bt.revive'], '唤醒');
eq(names({ type: EV.REVEAL, pid: 'p1', on: true }), ['card.reveal'], '亮牌');
eq(names({ type: EV.SHUFFLE, pid: 'p1', n: 6 }), ['card.shuffle'], '洗牌');
eq(names({ type: EV_EXTRA.ENEMY_PHASE, eid: 'e1' }), ['sh.bossIntro'], '首领转阶段');
eq(names({ type: EV.VICTORY }), ['sh.victory'], '胜利');
eq(names({ type: EV.DEFEAT }), ['sh.defeat'], '失败');
eq(createRouter({ cards: CARDS, music: () => true }).event({ type: EV.VICTORY }, S).map((x) => x[0]), [], '配乐在放：胜利短乐句交给配乐');

/* —— 特效按距离算的弹道飞行时间（fx 视图发 fx:hit）优先于 LEAD —— */
{
  const r = createRouter({ cards: CARDS, chars: () => ({ p1: 'lutia', p2: 'gunner' }), now: () => 1e6 });
  r.event({ type: EV.CARD_PLAY, pid: 'p2', uid: 'fl1', id: 'strike', target: 'e1' }, S);
  r.fxHit({ lead: 0.11 });
  const out = r.event({ type: EV.DAMAGE, src: 'p2', target: 'e1', amount: 6, hpLoss: 6, blocked: 0, block: 0, hp: 20, hit: 1, hits: 1, kind: 'attack' }, S);
  ok(out.some((x) => x[0] === 'bt.hitLight' && x[1].at === 0.11) && out.some((x) => x[0] === 'bt.shot' && x[1].at === 0), 'fx:hit 报的飞行时间 → 落点对到它，开火仍在出手帧');
  const nx = r.event({ type: EV.DAMAGE, src: 'p2', target: 'e1', amount: 6, hpLoss: 6, blocked: 0, block: 0, hp: 14, hit: 1, hits: 1, kind: 'attack' }, S);
  ok(nx.some((x) => x[0] === 'bt.hitLight' && x[1].at === LEAD), 'fx:hit 只管紧随的那一段，没有消息时回到 LEAD');
}
/* —— 稀有度三档 —— */
{
  const r = createRouter({ cards: CARDS, chars: () => ({ p1: 'lutia', p2: 'gunner' }), now: () => 1e6 });
  const by = (rar) => Object.values(CARDS).find((c) => c.type === 'attack' && c.char === 'lutia' && c.rarity === rar && !(c.hits > 1));
  const got = {};
  for (const rar of ['common', 'uncommon', 'rare']) {
    const c = by(rar); if (!c) continue;
    r.event({ type: EV.CARD_PLAY, pid: 'p1', uid: 'r' + rar, id: c.id, target: 'e1' }, S);
    got[rar] = r.event({ type: EV.DAMAGE, src: 'p1', target: 'e1', amount: 5, hpLoss: 5, blocked: 0, block: 0, hp: 30, hit: 1, hits: 1, kind: 'attack' }, S).map((x) => x[0]).filter((n) => /^bt\.tier/.test(n));
    r.event({ type: EV.CARD_MOVE, pid: 'p1', uid: 'r' + rar, id: c.id, to: 'discard' }, S);
  }
  eq(got, { common: [], uncommon: ['bt.tierU'], rare: ['bt.tierR'] }, '品级三档：普通无加层 / 罕见 tierU / 稀有 tierR');
}

/* —— 切入 / 星位盘 / 第二幕 / 第三幕 —— */
{
  const r = createRouter({ cards: CARDS, now: () => 0 });
  eq(r.event({ type: EV_EXTRA.COMBO_FIRE, eid: 'e1' }, S).map((x) => x[0]), ['cs.comboFire', 'cs.comboTell'], '合体技（没有切入）：发动 + 两人起势');
  eq(r.event({ type: EV.BLOCK_RESET, targets: ['e1'] }, S).map((x) => x[0]), ['cs.shieldBreak', 'cs.expose'], '合体技清格挡 = 护盾碎裂 + 破绽（特效美术 2026-11-22）');
  { const d = r.event({ type: EV.DAMAGE, src: null, target: 'e1', cause: 'combo', kind: 'direct', amount: 60, hpLoss: 60, blocked: 0, block: 0, hp: 100 }, S); ok(d.some((x) => x[0] === 'cs.comboHit' && Math.abs(x[1].at - 0.16) < 1e-9), '合体技落点加层（at = 飞行 0.16 s）', d.map((x) => [x[0], x[1].at])); }
  eq(r.event({ type: EV.BLOCK_RESET, targets: ['e1'] }, S).map((x) => x[0]), [], '合体技之外的清格挡不出碎裂声');
  // v1.8（主数值岗 2026-11-22 定名）
  { const r8 = createRouter({ cards: CARDS, now: () => 1e6 });
    eq(r8.event({ type: 'ward', eid: 'e1', value: 100, cause: 'open' }, S).map((x) => x[0]), ['cs.wardUp'], '星障展开');
    eq(r8.event({ type: 'ward', eid: 'e1', value: 60, cause: 'form' }, S).map((x) => x[0]), ['cs.wardChip'], '星障被连星削弱');
    r8.event({ type: EV_EXTRA.COMBO_FIRE, eid: 'e1', kind: 'lock', kindName: '星锁' }, S);
    eq(r8.event({ type: 'guardBreak', eid: 'e1', kind: 'lock', weak: 1, daze: 1 }, S).map((x) => x[0]), ['cs.shieldBreak', 'cs.daze'], '破防（星锁：打断 + 虚弱）');
    eq(r8.event({ type: EV.BLOCK_RESET, targets: ['e1'] }, S).map((x) => x[0]), [], '有 guardBreak 后清格挡不再另出碎裂声');
    const d8 = r8.event({ type: EV.DAMAGE, src: null, target: 'e1', cause: 'combo', kind: 'direct', amount: 60, hpLoss: 60, blocked: 0, block: 0, hp: 100 }, S).map((x) => x[0]);
    ok(d8.includes('cs.comboHit') && d8.includes('cs.lockBind'), '星锁合体伤害：命中加层 + 星链锁缚', d8);
    eq(r8.event({ type: 'dazed', eid: 'e1', move: 'beam' }, S).map((x) => x[0]), ['cs.daze'], '失衡');
    eq(r8.event({ type: 'comboHold', hold: 1, left: 2, fade: false }, S).map((x) => x[0]), ['cs.charge'], '攒着的合体技计一回合');
    eq(r8.event({ type: 'comboHold', hold: 0, left: 0, fade: true }, S).map((x) => x[0]), ['cs.fade'], '星光散去'); }
  // v1.8 规则顺序：comboFire（带 kind）→ 清格挡 → 合体伤害 → guardBreak；带 kind 的 comboFire 之后清格挡就不出旧碎裂声；迎击 = 开枪 + 对撞
  { const r9 = createRouter({ cards: CARDS, now: () => 1e6 });
    r9.event({ type: EV_EXTRA.COMBO_FIRE, eid: 'e1', kind: 'burst', kindName: '焚星' }, S);
    eq(r9.event({ type: EV.BLOCK_RESET, targets: ['e1'] }, S).map((x) => x[0]), [], 'v1.8 合体技清格挡不出旧碎裂声（等 guardBreak）');
    eq(r9.event({ type: 'intercept', pid: 'p2', eid: 'e1', dmg: 5 }, S).map((x) => x[0]), ['bt.intercept'], '迎击');
    eq(r9.event({ type: EV.INTENT_BROKEN, eid: 'e1', from: 'a', to: 'b' }, S).map((x) => x[0]), ['bt.blockBreak', 'bt.hitHeavy'], '蓄力被打断：碎裂 + 踉跄');
    eq(r9.event({ type: 'itemUse', pid: 'p1', slot: 0, id: 'lightDew', target: 'p2', ally: true }, S).map((x) => x[0]), ['bt.mote', 'bt.purify'], '星露投给搭档：离手 + 亮音');
    eq(r9.event({ type: 'itemUse', pid: 'p1', slot: 1, id: 'burnDew', target: 'e1', ally: false }, S).map((x) => x[0]), ['bt.mote', 'bt.brand'], '星露投敌：离手 + 烙印'); }
  r.cutin({ phase: 'queued', kind: 'combo' });
  eq(r.event({ type: EV_EXTRA.COMBO_FIRE, eid: 'e1' }, S).map((x) => x[0]), [], '合体技切入接管');
  eq(r.event({ type: EV_EXTRA.CONST_OPEN, board: { unlocked: false } }, S).map((x) => x[0]), ['cs.open'], '星位盘展开');
  const l = r.event({ type: EV_EXTRA.CONST_LIGHT, slot: 3, by: 'p2', cause: 'card' }, S);
  eq([l[0][0], +l[0][1].pitch.toFixed(4), l[0][1].pan], ['cs.light', +Math.pow(2, 7 / 12).toFixed(4), 0.25], '点亮：五声音阶按星位升高、按颜色定左右');
  eq(r.event({ type: EV_EXTRA.CONST_FORM, formed: 1, unlocked: false, cleared: [3] }, S).map((x) => x[0]), ['cs.form'], '连星成立');
  eq(r.event({ type: EV_EXTRA.CONST_FORM, formed: 2, unlocked: true, cleared: [] }, S).map((x) => x[0]), ['cs.unlock'], '第 2 个连星：合体技解锁');
  eq(r.event({ type: EV_EXTRA.CONST_FORM, formed: 3, unlocked: true, cleared: [] }, S).map((x) => x[0]), ['cs.form'], '已解锁后的连星不再放解锁声');
  r.event({ type: EV_EXTRA.CONST_LIGHT, slot: 0, by: 'p1', cause: 'card' }, S);
  eq(r.event({ type: EV_EXTRA.CONST_RESET, lit: [null, null], ready: { p1: false, p2: false } }, S).map((x) => x[0]), ['cs.fade'], '亮星熄灭');
  eq(r.event({ type: EV_EXTRA.COMBO_READY, pid: 'p1', on: true, ready: { p1: true, p2: false } }, S).map((x) => x[0]), ['cs.charge'], '合体技蓄力');
  eq(r.event({ type: EV_EXTRA.COMBO_READY, pid: 'p1', on: false, ready: { p1: false, p2: false } }, S).map((x) => x[0]), ['ui.cancel'], '取消蓄力');
  eq(r.event({ type: EV_EXTRA.CONST_BLOCK, blocked: [1], cause: 'spore' }, S).map((x) => x[0]), ['cs.block'], '孢子盖住星位');
  eq(r.event({ type: EV_EXTRA.CONST_SEEN, seen: [1, 2] }, S).map((x) => x[0]), ['cs.reveal'], '暗星盘显形');
  // 第二幕
  const S2 = { phase: 'player', players: S.players, enemies: [{ id: 'e1', key: 'wardenPuppet', alive: true, maxHp: 130 }, { id: 'e2', key: 'stepLizard', alive: true, maxHp: 70 }, { id: 'e3', key: 'bellTower', alive: true, maxHp: 300 }, { id: 'e4', key: 'haulGolem', alive: true, maxHp: 300 }, { id: 'e5', key: 'qiandeng', alive: true, maxHp: 300 }] };
  const r2 = createRouter({ cards: CARDS, chars: () => ({ p1: 'lutia', p2: 'gunner' }), now: () => 1e6 });
  r2.event({ type: EV.TURN_START, turn: 1 }, S2);
  r2.event({ type: EV.CARD_PLAY, pid: 'p1', uid: 'g1', id: 'strike', target: 'e2' }, S2);
  const dmg = (tg) => r2.event({ type: EV.DAMAGE, src: 'p1', target: tg, amount: 3, hpLoss: 3, blocked: 0, block: 0, hp: 60, hit: 1, hits: 1, kind: 'attack' }, S2).map((x) => x[0]);
  ok(dmg('e2').includes('a2.guard'), '护阵：巡卫偶在场，别的敌人第一段攻击被吸掉一半');
  ok(!dmg('e2').includes('a2.guard'), '护阵：同一回合同一敌人只响一次');
  ok(!dmg('e1').includes('a2.guard'), '护阵：巡卫偶自己不受护阵');
  eq(r2.event({ type: EV.STATUS, target: 'e3', key: 'bell', delta: -1, value: 2 }, S2).map((x) => x[0]), ['a2.bellTick'], '钟律：钟数 −1');
  eq(r2.event({ type: EV.ENEMY_ACT, eid: 'e3', move: 'ring', kind: 'attack' }, S2).map((x) => x[0]), ['bt.enemyAttack', 'a2.bellToll'], '✦ 鸣钟');
  eq(r2.event({ type: EV.ENEMY_ACT, eid: 'e4', move: 'tighten', kind: 'block' }, S2).map((x) => x[0]), ['a2.hook'], '钩子：绞盘拉紧');
  eq(r2.event({ type: EV.DAMAGE, src: 'e4', target: 'p2', amount: 5, hpLoss: 5, blocked: 0, block: 0, hp: 60, kind: 'direct', cause: 'cable' }, S2).map((x) => x[0]), ['a2.cable', 'bt.hitLight'], '同缆：搭档一起挨');
  eq(r2.event({ type: EV.STATUS, target: 'e5', key: 'lamps', delta: -1, value: 7 }, S2).map((x) => x[0]), ['a2.lampOut'], '熄灯');
  eq(r2.event({ type: EV.STATUS, target: 'e5', key: 'lamps', delta: 1, value: 8 }, S2).map((x) => x[0]), ['a2.lampOn'], '点灯');
  // 第三幕
  const S3 = { phase: 'player', players: S.players, enemies: [{ id: 'e1', key: 'iceArmor', alive: true, maxHp: 30 }, { id: 'e2', key: 'qianxu', alive: true, maxHp: 270 }] };
  const r3 = createRouter({ cards: CARDS, now: () => 1e6 });
  const sc = r3.event({ type: EV.CARD_MOVE, pid: 'p1', uid: 's9', id: 'dazzle', to: 'discard', from: 'e2', cause: 'status' }, S3);
  eq([sc[0][0], sc[0][1].pitch], ['a3.statusCard', 1.12], '状态牌塞进弃牌堆（炫目变调）');
  eq(r3.event({ type: EV.CARD_MOVE, pid: 'p1', uid: 's9', id: 'dazzle', to: 'exhaust', fromHand: true }, S3).map((x) => x[0]), ['a3.purge'], '拂除 / 状态牌消耗');
  eq(r3.event({ type: EV.DAMAGE, src: 'p1', target: 'e1', amount: 5, hpLoss: 5, blocked: 0, block: 0, hp: 25, kind: 'attack' }, S3).map((x) => x[0]), ['a3.iceChip', 'bt.hitLight'], '冰甲受击');
  eq(r3.event({ type: EV.DEATH, target: 'e1' }, S3).map((x) => x[0]), ['a3.iceCrack'], '冰甲碎 = 冰裂');
  eq(r3.event({ type: EV.STATUS, target: 'p1', key: 'drag', delta: 1, value: 1 }, S3).map((x) => x[0]), ['a3.drag'], '拖拽');
  eq(r3.event({ type: EV.STATUS, target: 'p1', key: 'drag', delta: -1, value: 0 }, S3).map((x) => x[0]), ['a3.pullBack'], '拉回来');
  eq(r3.event({ type: EV.STATUS, target: 'p1', key: 'frost', delta: 1, value: 1 }, S3).map((x) => x[0]), ['a3.frost'], '霜痕');
  // 精英 / 首领出招（特效美术 2026-11-21：由敌人特效配方推出，enemy_sfx.js）
  const r4 = createRouter({ cards: CARDS, now: () => 1e6 });
  const S4 = { phase: 'enemy', players: S.players, enemies: [{ id: 'e1', key: 'ise', alive: true, maxHp: 400 }, { id: 'e2', key: 'skywing', alive: true, maxHp: 400 }] };
  const a4 = r4.event({ type: EV.ENEMY_ACT, eid: 'e1', move: 'beam', kind: 'attack' }, S4).map((x) => x[0]);
  eq(a4, ['bt.enemyAttack', 'en.charge', 'en.sigil'], '伊瑟 · 光束（大招）：前摇 + 蓄力 + 刻环');
  r4.fxHit({ lead: 0.05 });
  const d4 = r4.event({ type: EV.DAMAGE, src: 'e1', target: 'p1', amount: 26, hpLoss: 26, blocked: 0, block: 0, hp: 20, hit: 1, hits: 1, kind: 'attack' }, S4);
  eq(d4.map((x) => x[0]), ['en.beam', 'en.ult', 'bt.hitHeavy'], '伊瑟 · 光束：出手帧光束声 → 落点大招加层 + 受击');
  eq(d4.map((x) => +(x[1].at || 0).toFixed(3)), [0, 0.05, 0.05], '落点 = 特效飞行时长（fx:hit）');
  r4.event({ type: EV.ENEMY_ACT_END, eid: 'e1' }, S4);
  r4.event({ type: EV.ENEMY_ACT, eid: 'e2', move: 'gust', kind: 'attack' }, S4);
  const g1 = r4.event({ type: EV.DAMAGE, src: 'e2', target: 'p1', amount: 14, hpLoss: 14, blocked: 0, block: 0, hp: 30, hit: 1, hits: 1, kind: 'attack' }, S4).map((x) => x[0]);
  const g2 = r4.event({ type: EV.DAMAGE, src: 'e2', target: 'p2', amount: 14, hpLoss: 14, blocked: 0, block: 0, hp: 30, hit: 1, hits: 1, kind: 'attack' }, S4).map((x) => x[0]);
  ok(g1.includes('en.wave') && !g2.includes('en.wave'), '苍翼 · 疾风（横扫）：风暴声只在第一个人身上响一次', [g1, g2]);
  ok(!g1.includes('en.ult'), '普通招没有大招加层');
  eq(r4.event({ type: EV.ENEMY_ACT, eid: 'e1', move: 'prism', kind: 'attack' }, { phase: 'enemy', players: S.players, enemies: [{ id: 'e1', key: 'stalker', alive: true, maxHp: 40 }] }).map((x) => x[0]), ['bt.enemyAttack'], '普通敌人：只有通用前摇');
}
{
  const c = cutinCues({ kind: 'solo', quality: 'high', dur: 1500, hitT: 430, rate: 1, shakes: [[430, 6]], cues: [{ t: 430, k: 'muzzle' }, { t: 550, k: 'muzzle' }] });
  eq(c.map((x) => [x[0], x[1].at != null ? +x[1].at.toFixed(3) : x[1].when]), [['sh.cutIn', 0], ['sh.cutHit', 0.43], ['bt.shot', 0.43], ['bt.shot', 0.55], ['sh.cutOut', 1.3]], '切入：命中对到 hitT（震屏时刻），立绘开火对到 cues，收场 dur − 200 ms');
  const cb = cutinCues({ kind: 'combo', quality: 'high', dur: 1700, hitT: 950, rate: 2, shakes: [[380, 5], [950, 10]], cues: [] });
  eq(cb.filter((x) => /Hit/.test(x[0])).map((x) => [x[0], +x[1].at.toFixed(3)]), [['sh.cutHit', 0.19], ['sh.cutHitBig', 0.475]], '合体技切入：两次命中（大的那下用大声），按演出倍率缩放');
  eq(cutinCues({ kind: 'duo', quality: 'still', dur: 650 }).map((x) => x[0]), ['sh.cutIn', 'sh.cutHit'], '省电静态版：切入 + 一下');
}
// 路由能发出的每个名字都在音色库里；音色库的每个音效都有挂点
{
  const src = ['../battle_view.js', '../run_audio.js', '../card_sfx.js', '../enemy_sfx.js', '../index.js'].map((f) => fs.readFileSync(path.join(HERE, f), 'utf8')).join('\n');
  const used = new Set((src.match(/'((?:ui|card|bt|sh|st|cx|net|cs|a2|a3|en)\.[A-Za-z]+)'/g) || []).map((s) => s.slice(1, -1)));
  ok([...used].every((n) => IDS.has(n)), '路由 / 局外 / 配方表用到的音效 id 都在音色库里：缺 ' + [...used].filter((n) => !IDS.has(n)).join(','));
  ok(SOUNDS.every((d) => used.has(d.id)), '音色库的每个音效都有挂点：没挂的 ' + SOUNDS.filter((d) => !used.has(d.id)).map((d) => d.id).join(','));
}

/* —— 战斗音频视图 —— */
{
  const played = [], notes = [], holds = [];
  const subs = {};
  const listeners = {};
  const ui = { addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: (t) => { delete listeners[t]; } };
  const ctx = { on: (t, f) => { subs[t] = f; return () => { delete subs[t]; }; }, dom: { ui }, data: { CARDS }, report: (w, e) => { throw e; } };
  const fakeAudio = { play: (n, o, w) => { played.push(n); return { n }; }, stop: () => {}, notify: (t, p) => notes.push([t, p]), need: () => {}, duckHold: (k, o) => holds.push(['hold', k, o]), duckRelease: (k) => holds.push(['rel', k]), musicActive: () => false };
  const view = createAudioView({ audio: fakeAudio, cards: CARDS, config: () => ({ chars: { p1: 'lutia', p2: 'gunner' }, enc: 'E1' }) });
  view.mount(ctx);
  ok(typeof view.idle === 'undefined', '音频视图没有 idle（不会被控制器当成 fx）');
  eq(view.stats.writes, 0, '音频视图不写 DOM');
  view.play({ type: EV.TURN_START, turn: 1 }, { speed: 0, state: S });
  eq(played, [], 'speed 0 不出声（契约）');
  view.play({ type: EV.BATTLE_START }, { speed: 1, state: S });
  view.play({ type: EV.TURN_START, turn: 1 }, { speed: 1, state: S });
  view.play({ type: EV.ENERGY, pid: 'p1', value: 3, max: 3 }, { speed: 1, state: S });
  eq(played, ['card.turnStart'], '回合开始 + 回满能量 = 一声');
  ok(notes.some(([tp, p]) => tp === 'battle' && p.type === EV.BATTLE_START && p.hp && p.hp.p1 === 1), '战斗事件转发给配乐（带生命比例）');
  played.length = 0;
  subs[UI.SELECT]({ pid: 'p1', uid: 'c1' });
  subs[UI.SELECT]({ pid: 'p1', uid: null });
  subs[UI.DENY]({ reason: 'energy' });
  subs[UI.SWITCH]({ pid: 'p2' });
  eq(played, ['card.select', 'ui.cancel', 'ui.error', 'ui.page'], '选中 / 取消 / 拒绝 / 切换');
  played.length = 0;
  subs.cutin({ phase: 'start', kind: 'combo', quality: 'high', dur: 1700, hitT: 950, rate: 1, shakes: [[950, 10]], cues: [] });
  eq(played, ['sh.cutIn', 'sh.cutHitBig', 'sh.cutOut'], '切入开播：按时间轴排好三段');
  eq(holds[0], ['hold', 'cutin', { music: -12, amb: -8 }], '合体技切入期间压音乐 −12');
  subs.cutin({ phase: 'end', why: 'skip', kind: 'combo' });
  eq(holds[1], ['rel', 'cutin'], '切入结束 / 跳过：恢复');
  played.length = 0;
  const card = { closest: (s) => (s === '[data-ts="card"]' ? card : null), contains: (x) => x === card };
  listeners.pointerover({ target: card, relatedTarget: null });
  listeners.pointerover({ target: card, relatedTarget: card });
  eq(played, ['card.hover'], '卡牌悬停委托（同一张牌内移动不重复）');
  view.destroy();
  ok(!listeners.pointerover && !subs[UI.SELECT] && !subs.cutin, 'destroy 撤掉监听与订阅');
}

/* —— 局外 —— */
eq(['deck', 'ovClose', 'ovPage', 'setTab', 'rskip', 'leaveShop', 'startRun', 'campGo', 'offerYes', 'op', 'noop', 'cxPage', 'abSet'].map((a) => classifyAct(a)),
  ['ui.panelOpen', 'ui.panelClose', 'ui.page', 'ui.page', 'ui.cancel', 'ui.cancel', 'ui.confirm', 'ui.confirm', 'ui.confirm', 'ui.click', 'ui.click', 'ui.page', 'ui.confirm'], '按钮归类');
eq([classifyAct('abPlay'), classifyAct('codex')], [null, null], '试听 / 星录打开自己出声，委托不再加点击声');
eq(classifyAct('op', true), 'ui.confirm', '主按钮（is-pri）算确认');
eq([sceneOf('title', false), sceneOf('map', true), sceneOf('shop', true), sceneOf('battle', true)], ['menu', 'map', 'map', 'fold'], '界面 → 环境（第一幕）');
eq([sceneOf('map', true, 2), sceneOf('battle', true, 2), sceneOf('event', true, 3), sceneOf('battle', true, 4)], ['map2', 'fold2', 'map3', 'fold4'], '每幕一段地图 / 战斗环境');
eq([netToastSfx('露缇亚催了你一下'), netToastSfx('已经催过了'), netToastSfx('已保存')], ['net.nudge', 'nudgeSent', null], '联机提示条 → 声音');
{
  const hook = createRunAudio();
  audio.testApi().clearLog();
  hook('toast', { warn: true, msg: '能量不够' }); hook('toast', { warn: false, msg: '已保存' });
  hook('gain', { kind: '金币' }); hook('gain', { kind: '共鸣遗物' });
  hook('battle', { from: true, kind: 'fight' });
  hook('net', { kind: 'join' }); hook('net', { kind: 'drop' }); hook('toast', { msg: '菲尔催了你一下' });
  eq(audio.testApi().log().map((x) => x.name), ['ui.error', 'ui.gold', 'ui.relic', 'sh.warp', 'net.join', 'net.drop', 'net.nudge'], '局外钩子：警告 / 金币 / 遗物 / 跃迁 / 联机');
  ok(audio.testApi().log().every((x) => x.ok === false), '没 init 时只记日志不出声');
  const scenes = [];
  const off = audio.on('scene', (p) => scenes.push(p.scene));
  hook('screen', { name: 'map' }, { run: { act: 3, path: [0, 1] } });
  hook('screen', { name: 'battle' }, { run: { act: 3, path: [0, 1] } });
  off();
  eq(scenes, ['map3', 'fold3'], '换屏 → notify scene（第三幕）');
  eq(audio.testApi().state().scene, 'fold3', '第三幕战斗环境');
}

/* —— 设置与 A / B —— */
{
  const mem = { v: JSON.stringify({ master: 0.5, sfx: 2, ui: 'x', amb: 0.25, music: 0.4, mute: 1 }) };
  const s = audio.loadSettings({ getItem: () => mem.v });
  eq(s, { master: 0.5, sfx: 1, ui: 0.8, amb: 0.25, music: 0.4, mute: true }, '设置读入：越界夹紧、坏值回默认');
  eq(audio.loadSettings({ getItem: () => '{坏' }), Object.assign({}, audio.AUDIO_DEFAULTS), '存档坏了用默认');
  eq(audio.loadSettings(null), Object.assign({}, audio.AUDIO_DEFAULTS), '没有存储用默认');
  eq(audio.AUDIO_DEFAULTS.music, 0.6, '音乐默认 0.6');
  eq(audio.loadPicks({ getItem: () => JSON.stringify({ 'bt.detonate': 'b', 'ui.hover': 'b', 'ui.click': 'x' }) }), { 'bt.detonate': 'b' }, 'A/B 读入：只认有 B 版的项、只认 a / b');
  eq(audio.variants().length, 16, '音色细项 16 项');
  ok(audio.variants().every((x) => x.v === 'a' && typeof x.label === 'string'), '音色细项默认全 A');
}

/* —— 无 Web Audio —— */
ok(audio.supported() === false, 'node 里没有 Web Audio');
ok((await audio.start()) === false, 'start() 在没有 Web Audio 时 resolve false、不抛错');
ok(audio.play('ui.click') === null, 'play() 空操作');
ok(audio.context() === null && audio.musicBus() === null, '音乐总线：没 init 时是 null');
ok((await audio.renderOffline({ id: 'x', len: 1, build() {} })) === null, 'renderOffline 没 init 时 resolve null');
audio.story.open(); ok(audio.story.isOpen(), '剧情对话框打开'); audio.story.type('字'); audio.story.close(); ok(!audio.story.isOpen(), '剧情对话框关闭');
ok(audio.story.type('，') === null, '标点不出逐字音');

console.log(`${fail ? 'FAIL' : 'PASS'} 音频单测 ${pass} 项通过${fail ? '，' + fail + ' 项失败' : ''}`);
process.exit(fail ? 1 : 0);
