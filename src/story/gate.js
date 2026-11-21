/* 剧情"门"：现在这一步要不要先放一段剧情（纯函数，只读 run；单人 / 联机两端同一个结果）。
 * 不插新的步骤类型：门按现有步骤的形状现算（flow.js / acts.js 不改），看过的记在 run.story.seen（cmds.js storyDone）。
 * run.story 只在真入口开局时建（initStory：主菜单选角出发、局域网主机出发）；测试钩子 __run.newRun / quickBattle 造的局没有它 = 不放剧情。
 *
 *   第 0 层 box（supply，第一幕）  → a1.open    开场（坠毁的星舟之前）
 *   box.landing                     → aN.land    着陆
 *   shop（本幕第一家）              → aN.shop    商人登场
 *   chest                           → aN.chest   前人的线索
 *   camp.fire（门前营地）           → aN.camp    篝火夜谈；终幕第 1 层营地（非 fire）→ a4.camp1
 *   battle kind 'boss'              → aN.bossPre 首领战前（终幕非 B 节点的守关首领 → a4.guard）
 *   reward 且队列里还有 frag        → aN.bossPost 首领战后（终幕没有奖励步骤：frag → a4.bossPost）
 *   worm                            → aN.worm    幕末虫洞过场；终幕的 worm（或 result 且通关）→ a4.end 结局投票
 *   event（choose 阶段）            → ev.<事件 id>  NPC 对话（只加演出，不改事件规则）
 */
import { STORY } from './data/index.js';
import { eventById } from '../run/events.js';
import * as core from '../core/index.js';
import { walkSteps, pairKey } from './script.js';

export const FINAL_ACT = 4;
const VER = 1;

/** 新的一局：建 run.story（真入口调用；只改 run，不读本机设置）。 */
export function initStory(run) {
  if (run && !run.story) run.story = { v: VER, seen: [], bar: null, votes: {}, picks: {}, split: null, end: null, ending: null };
  return run;
}

/** 终幕守关首领（第 3 层）：终幕、不在首领节点 B 上的首领 / 精英战。 */
function isGuard(run, st) { return (run.act || 1) >= FINAL_ACT && run.pos !== 'B' && (st.kind === 'boss' || st.kind === 'elite' || st.kind === 'guard'); }

/** 这一步对应的剧情门 id（不看有没有数据、看没看过）。 */
export function gateId(run) {
  const st = run && run.step;
  if (!st) return null;
  const act = run.act || 1, A = 'a' + act;
  switch (st.t) {
    case 'box':
      if (st.landing) return A + '.land';
      if (st.supply && act === 1 && (run.floor || 0) === 0) return 'a1.open';
      return null;
    case 'shop': return A + '.shop';
    case 'chest': return A + '.chest';
    case 'camp': return st.fire ? A + '.camp' : act >= FINAL_ACT ? A + '.camp1' : null;
    case 'battle':
      if (isGuard(run, st)) return A + '.guard';
      return st.kind === 'boss' ? A + '.bossPre' : null;
    case 'reward': return (run.steps || []).some((s) => s && s.t === 'frag') ? A + '.bossPost' : null;
    case 'frag': return act >= FINAL_ACT ? A + '.bossPost' : null;   // 终幕最终首领不发奖励（finale.finalDone）：战后剧情放在碎片这一步
    case 'worm': return act >= FINAL_ACT ? A + '.end' : A + '.worm';
    case 'result': return run.result && run.result.win && act >= FINAL_ACT ? A + '.end' : null;
    case 'event': return st.phase === 'choose' && st.ev != null ? 'ev.' + st.ev : null;
    default: return null;
  }
}

/** 门 id → 剧情数据（没有数据返回 null：这道门不存在）。 */
export function beatOf(run, id) {
  if (!id) return null;
  if (id.startsWith('ev.')) {
    const ev = eventById(+id.slice(3)) || null;
    if (!ev) return null;
    for (const a of Object.values(STORY)) if (a.events && a.events[ev.name]) return a.events[ev.name];
    return null;
  }
  const m = /^a(\d+)\.(\w+)$/.exec(id);
  if (!m) return null;
  const A = STORY[+m[1]];
  return (A && A.beats && A.beats[m[2]]) || null;
}

/** 本段剧情按哪位首领分支：首领战前后 / 篝火 / 虫洞 = 本幕抽到的首领；终幕守关 = 当前遭遇。 */
export function bossOf(run, id) {
  if (id && /\.guard$/.test(id) && run.step && run.step.enc) return guardKey(run.step.enc);
  return run.bossId || null;
}
/** 终幕守关首领：遭遇 id 定了之前按名字认（织机守卫 / 星潮 / 梭长）。 */
export function guardKey(enc) {
  const E = core.ENCOUNTERS[enc], nm = (E && E.name) || '';
  if (/织机/.test(nm)) return 'loomGuard';
  if (/星潮/.test(nm)) return 'tide';
  if (/梭长/.test(nm)) return 'shuttle';
  return enc;
}
export const encName = (id) => (id && core.ENCOUNTERS[id] ? core.ENCOUNTERS[id].name : '');

/** 现在要不要放剧情：{ id, beat, boss } 或 null（没有 run.story、这一步没有门、没有数据、已经看过）。 */
export function storyAt(run) {
  const S = run && run.story;
  if (!S || !run.step) return null;
  const id = gateId(run);
  if (!id || (S.seen || []).includes(id)) return null;
  const beat = beatOf(run, id);
  if (!beat) return null;
  return { id, beat, boss: bossOf(run, id) };
}

/** 段落里有没有结局投票。 */
export function beatHasEnding(beat) { let f = false; walkSteps(beat && beat.steps, (it) => { if (it.ending) f = true; }); return f; }
/** 段落里某个选择支的选项键。 */
export function choiceKeys(beat, cid) {
  let out = null;
  walkSteps(beat && beat.steps, (it) => { if (it.choice === cid && !out) out = it.opts.map((o) => o.k); });
  return out;
}

/** 展开上下文（script.createScript 用）。mode = 本机设置档。 */
export function storyCtx(run, gate, mode, names) {
  const S = run.story || {};
  return {
    chars: { p1: run.P.p1.ch, p2: run.P.p2.ch },
    names: names || { p1: run.P.p1.ch, p2: run.P.p2.ch },
    pair: pairKey(run.P.p1.ch, run.P.p2.ch),
    boss: gate.boss, bossName: encName(gate.boss) || encName(run.bossId) || '',
    picks: Object.assign({}, S.picks || {}),
    flags: Object.assign({}, run.flags || {}),
    met: (run.met || []).slice(),
    evUsed: (run.evUsed || []).slice(),
    actBosses: Object.assign(Object.fromEntries((run.acts || []).map((a) => [a.act, a.boss])), { [run.act || 1]: run.bossId || null }),
    ending: S.ending ? Object.assign({}, S.ending) : null,
    mode: mode === 'brief' ? 'brief' : 'full',
    beat: gate.id,
    act: run.act || 1,
  };
}

/** 结局：两人的投票 → 结局键。都回家 = home（归途）；都留下 = stay（双股）；一人一个 = pact（约定，stay = 留下的那位）。 */
export function endingOf(v) {
  if (!v || !v.p1 || !v.p2) return null;
  if (v.p1 === 'home' && v.p2 === 'home') return { end: 'home', stay: null };
  if (v.p1 === 'stay' && v.p2 === 'stay') return { end: 'stay', stay: null };
  return { end: 'pact', stay: v.p1 === 'stay' ? 'p1' : 'p2' };
}
export const ENDING_NAME = Object.freeze({ home: '归途', stay: '双股', pact: '约定' });
