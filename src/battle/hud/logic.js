/* hud · 纯逻辑（不碰 DOM、不读 window）：显示怎么排、文案怎么拼、几何怎么算。
 * node 单测：src/battle/hud/test/logic.test.mjs（node 直接跑，不开浏览器）。
 * 规则相关的判断（能不能做、预计伤害、能不能唤醒）一律走 core 的 selectors（UI设计/坑.md #44、#45），这里不另算一套；
 * 这里只读契约列出的"显示字段"（hp maxHp block energy hand draw discard exhaust down ready revealed soulAidUsed phase turn …）。
 */

/** 另一名玩家（共用工具 src/battle/shared.js，唯一一份）。 */
import { other } from '../shared.js';
import { avoidPick } from '../../ui/avoid.js';
export { other };

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/** 血条比例（0..1）；max 非正、或输入是 NaN 时为 0，不把 NaN 写进样式。 */
export function frac(hp, max) {
  const v = max > 0 ? hp / max : 0;
  return v > 0 ? (v < 1 ? v : 1) : 0;   // NaN 也落到 0
}

/** 瞄准时血条上"预计扣掉"的那一段：从 (hp − loss)/max 到 hp/max，写进 out = {x, w}（0..1）并返回它；
 *  loss ≤ 0 或已无血时 w = 0。out 由调用方复用（update 里不分配）。 */
export function previewSeg(hp, max, loss, out) {
  out = out || { x: 0, w: 0 };
  if (!(max > 0) || !(loss > 0) || !(hp > 0)) { out.x = 0; out.w = 0; return out; }
  const l = Math.min(loss, hp);
  out.x = clamp((hp - l) / max, 0, 1);
  out.w = clamp(l / max, 0, 1);
  return out;
}

/** 分页：先取全量再切片（UI设计/方法论 §8）。page 越界时夹到合法范围；空集也算 1 页。 */
export function pageInfo(total, per, page) {
  const pages = Math.max(1, Math.ceil(total / per));
  const p = clamp(page | 0, 0, pages - 1);
  return { pages: pages, page: p, start: p * per, end: Math.min(total, p * per + per) };
}

/** 结束回合按钮的状态：end 结束回合 / cancel 取消准备 / enemy 敌方行动中 / over 战斗结束 / wait 其他阶段。 */
export function endTurnView(s, local) {
  if (!s || !s.players || !s.players[local]) return { mode: 'wait', label: '结束回合', enabled: false };
  if (s.phase === 'won' || s.phase === 'lost') return { mode: 'over', label: '战斗结束', enabled: false };
  if (s.phase === 'enemy') return { mode: 'enemy', label: '敌方行动中…', enabled: false };
  if (s.phase !== 'player') return { mode: 'wait', label: '结束回合', enabled: false };
  if (s.players[local].ready) return { mode: 'cancel', label: '取消准备', enabled: true };
  return { mode: 'end', label: '结束回合', enabled: true };
}

/** 某名玩家的准备状态文案（搭档面板、准备行、切换页签共用）。
 *  lan = 联机：搭档在别的屏幕上想，写"思考中"；热座（一人操控两名角色）里"搭档"就是自己，写"未准备"，不像在等远程玩家。 */
export function readyView(p, lan) {
  if (!p) return { kind: 'wait', text: '', short: '' };
  if (p.ready) return { kind: 'ready', text: '已准备 ✓', short: '已准备' };
  if (p.down) return { kind: 'soul', text: '星魂 · 未准备', short: '星魂' };
  return lan ? { kind: 'wait', text: '思考中…', short: '思考中' } : { kind: 'wait', text: '未准备', short: '未准备' };
}

/** 能量星盘上 n 颗能量星的角度（度，0 = 右，−90 = 正上），沿上半圈居中排开；3 颗 = −150 / −90 / −30（战斗小样 v1）。 */
export function pipAngles(n) {
  n = n | 0;
  const out = [];
  if (n <= 0) return out;
  const step = n === 1 ? 0 : Math.min(60, 200 / (n - 1));
  for (let i = 0; i < n; i++) out.push(-90 + (i - (n - 1) / 2) * step);
  return out;
}

const f1 = (v) => Math.round(v * 10) / 10;

/** 四角星路径（能量星、星魂之助"星印"）：外半径 R、内半径 r。 */
export function star4(x, y, R, r) {
  return 'M' + f1(x) + ' ' + f1(y - R) + ' L' + f1(x + r) + ' ' + f1(y - r) + ' L' + f1(x + R) + ' ' + f1(y) +
    ' L' + f1(x + r) + ' ' + f1(y + r) + ' L' + f1(x) + ' ' + f1(y + R) + ' L' + f1(x - r) + ' ' + f1(y + r) +
    ' L' + f1(x - R) + ' ' + f1(y) + ' L' + f1(x - r) + ' ' + f1(y - r) + ' Z';
}

/** 亮牌条里迷你卡的步距：放得下就用标准步距，放不下就压缩（最多 10 张也不出条）。 */
export function stripStep(n, avail, cw, step) {
  if (n <= 1) return step;
  return Math.max(0, Math.min(step, (avail - cw) / (n - 1)));
}

/** 浮窗摆放：先右、再左、再下、再上；左右摆时纵向夹在屏内（UI设计/方法论 §8"哪一侧放得下就放哪一侧"）。 */
export function placeTip(r, w, h, gap, W, H, m, avoid) {
  m = m == null ? 6 : m;
  if (avoid && avoid.length) {   // 合体技引导 v2 · Q3：保护区（星位盘 + 首领 + 意图牌）里不放浮窗，四个方向都碰就贴着保护区外侧摆
    const x = clamp(r.x + r.w / 2 - w / 2, m, W - w - m), yS = clamp(r.y, m, H - h - m);
    const p = avoidPick([
      { side: 'right', x: r.x + r.w + gap, y: yS, ok: r.x + r.w + gap + w <= W - m },
      { side: 'left', x: r.x - gap - w, y: yS, ok: r.x - gap - w >= m },
      { side: 'below', x, y: r.y + r.h + gap, ok: r.y + r.h + gap + h <= H - m },
      { side: 'above', x, y: r.y - gap - h, ok: r.y - gap - h >= m },
    ], w, h, avoid, { x0: m, y0: m, x1: W - m, y1: H - m }, r, gap);
    if (p) return p;
  }
  if (r.x + r.w + gap + w <= W - m) return { x: r.x + r.w + gap, y: clamp(r.y, m, H - h - m), side: 'right' };
  if (r.x - gap - w >= m) return { x: r.x - gap - w, y: clamp(r.y, m, H - h - m), side: 'left' };
  const x = clamp(r.x + r.w / 2 - w / 2, m, W - w - m);
  if (r.y + r.h + gap + h <= H - m) return { x: x, y: r.y + r.h + gap, side: 'below' };
  return { x: x, y: Math.max(m, r.y - gap - h), side: 'above' };
}

/** 回合横幅：哪些事件出横幅、写什么。胜负不走横幅（结算面板由 update 按 phase 画，play 只给它一个入场）。 */
export function bannerOf(ev) {
  if (!ev) return null;
  if (ev.type === 'turnStart') return { kind: 'turn', text: '第 ' + ev.turn + ' 回合', sub: '我方回合' };
  if (ev.type === 'phase' && ev.phase === 'enemy') return { kind: 'enemy', text: '敌方回合', sub: '敌人逐个出手' };
  return null;
}

const B_NONE = Object.freeze([]);
const B_DRAW = Object.freeze(['draw']);
const B_DISCARD = Object.freeze(['discard']);
const B_EXHAUST = Object.freeze(['exhaust']);
const B_BOTH = Object.freeze(['draw', 'discard']);

/** 牌堆计数"跳一下"：只跳本机（当前操作角色）的牌堆。返回常量数组，不分配。 */
export function pileBumps(ev, local) {
  if (!ev || ev.pid !== local) return B_NONE;
  switch (ev.type) {
    case 'draw': return B_DRAW;
    case 'shuffle': return B_BOTH;
    case 'discardHand': return B_DISCARD;
    case 'cardMove': return ev.to === 'discard' ? B_DISCARD : ev.to === 'exhaust' ? B_EXHAUST : B_NONE;
    default: return B_NONE;
  }
}

/** 被拒绝的指令该把原因字贴在 hud 的哪个元素上（出牌类由 cards 自己贴在牌上）。 */
export function denyAnchor(cmd) {
  switch (cmd && cmd.type) {
    case 'endTurn': case 'unready': return 'endTurn';
    case 'revealHand': return 'reveal';
    case 'revive': return 'revive';
    case 'soulAid': return 'soul:' + (cmd.kind || '');
    default: return null;
  }
}

/** 结算面板：phase = won / lost 时出现（屏幕上停留的样子 = f(vm)）。 */
export function resultView(s) {
  if (!s) return null;
  if (s.phase === 'won') return { outcome: 'won', title: '胜利', sub: '第 ' + s.turn + ' 回合 · 两人合力击退了敌人' };
  if (s.phase === 'lost') return { outcome: 'lost', title: '失败', sub: '第 ' + s.turn + ' 回合 · 两人都化作了星魂' };
  return null;
}

/** 原型开放的遭遇（契约 §1：界面只开放第一幕普通 E / H）。 */
export const ENC_GROUPS = Object.freeze([
  Object.freeze({ label: '简单', ids: Object.freeze(['E1', 'E2', 'E3']) }),
  Object.freeze({ label: '困难', ids: Object.freeze(['H1', 'H2', 'H3', 'H4']) }),
]);

/** 遭遇显示名：优先 core 的 ENCOUNTERS[id].name；也兼容模拟器 "E1 浮游水母×2" 这种键名；查不到返回空串（不把 id 当名字给玩家）。 */
export function encName(data, id) {
  const t = data && data.ENCOUNTERS;
  if (!t || !id) return '';
  const e = t[id];
  if (e && typeof e.name === 'string') return e.name;
  const pre = id + ' ';
  for (const k in t) if (k.indexOf(pre) === 0) return k.slice(pre.length);
  return '';
}

/** 状态行的签名（值没变就不重建状态行）。 */
export function statusSig(list) {
  if (!list || !list.length) return '';
  let s = '';
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    s += (i ? '|' : '') + it.key + ':' + it.value + ':' + (it.kind || '');
    if (it.show) s += ':' + it.show;
    if (it.lines && it.lines.length) s += ':' + it.lines.map((l) => (l.name || '') + (l.text || '')).join('/');
  }
  return s;
}

/** 状态值的显示：数字照写；锁定（value = 'p1'|'p2'）画成识别色圆点，不写字。 */
export function statusValue(it) {
  if (!it) return '';
  if (it.show) return String(it.show);
  if (it.key === 'ward' && typeof it.value === 'number') return '−' + it.value + '%';   // 星障：受到的伤害 −N%（战斗视觉岗 2026-11-22：读成"减伤百分比"，不是层数）
  if (typeof it.value === 'number') return String(it.value);
  return '';
}

/** 指向的名字：玩家 / 敌人 / 伏星位（"诺瓦的伏星位"）。查不到返回空串。 */
export function refName(s, ref) {
  if (!s || !ref) return '';
  const pl = s.players && s.players[ref];
  if (pl) return pl.name || '';
  const t = ref.indexOf('#t');
  if (t > 0) {
    const o = s.players && s.players[ref.slice(0, t)];
    return o ? (o.name || '') + '的伏星位' : '';
  }
  const es = s.enemies || [];
  for (let i = 0; i < es.length; i++) if (es[i].id === ref) return es[i].name || '';
  return '';
}

/** 找敌人（星魂之助·星印选目标用）。 */
export function findEnemy(s, ref) {
  const es = (s && s.enemies) || [];
  for (let i = 0; i < es.length; i++) if (es[i].id === ref) return es[i];
  return null;
}

/** 星魂之助按钮下面那行说明（数值来自 selectors.soulOptions 的 amount，不在界面里写死）。 */
export function soulDesc(opt, partnerName) {
  if (!opt) return '';
  const n = opt.amount;
  switch (opt.kind) {
    case 'guard': return (partnerName || '搭档') + ' +' + n + ' 格挡';
    case 'draw': return (partnerName || '搭档') + ' 抽 ' + n + ' 张';
    case 'mark': return '点一个敌人，刻 ' + n + ' 层星痕';
    default: return '';
  }
}

/** 顶栏回合下面的小字。 */
export function phaseLabel(s) {
  if (!s) return '';
  switch (s.phase) {
    case 'player': return '我方回合';
    case 'enemy': return '敌方行动';
    case 'won': return '胜利';
    case 'lost': return '失败';
    default: return '';
  }
}

/** 牌堆查看的实例摘要（selectors.pile 缺席时的兜底：抽牌堆按 id 排序，不暴露抽牌顺序；up 留给卡面显示强化）。 */
export function fallbackPile(s, pid, which) {
  const p = s && s.players && s.players[pid];
  const arr = (p && p[which]) || [];
  const out = [];
  for (let i = 0; i < arr.length; i++) out.push({ id: arr[i].id, up: !!arr[i].up, uid: arr[i].uid || '' });
  if (which === 'draw') out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/** 唤醒按钮文案：cost 来自 selectors.canRevive；本场已用过时换文案。 */
export function reviveText(r) {
  if (r && !r.ok && r.reason === 'used') return '唤醒已用过';
  const cost = r && typeof r.cost === 'number' ? r.cost : null;
  return cost == null ? '唤醒' : '唤醒（' + cost + ' 能量）';
}

/** 牌堆中文名。 */
export const PILE_NAME = Object.freeze({ draw: '抽牌堆', discard: '弃牌堆', exhaust: '消耗堆' });

/** 牌堆查看的标题：写明是谁的（热座里两人的牌堆长得一样）。 */
export function pileTitle(name, which, n) {
  return (name ? name + '的' : '') + (PILE_NAME[which] || '') + '（' + n + ' 张）';
}

/** 预计受伤。incoming 是扣过冻伤、还没扣格挡和霜铠的攻击合计。
 *  格挡（含伏星必定给的）和霜铠一起从这合计里扣，各只扣一次。已点名的意图决定下界，加上可能点名该角色的意图得到上界。
 *  伏星"可能"给的格挡（只有"？"点到才翻开的）不算进数字，由 trapNote 单独标出（selectors.trapGuard）。 */
export function incomingLeft(rules, state, pid) {
  if (!rules?.incoming || state.phase !== 'player' || state.players[pid].down) return null;
  const most = rules.incoming(state, pid);
  if (!most) return null;
  const g = rules.trapGuard ? rules.trapGuard(state, pid) : null;
  const soak = state.players[pid].block + (g ? g.sure : 0) + (state.players[pid].armor || 0);
  const hi = Math.max(0, most - soak);
  if (hi === 0) return 0;
  const lo = Math.max(0, rules.incoming(state, pid, false) - soak);
  return hi === lo ? hi : lo + '–' + hi;
}

/** "将受 N"旁边的伏星说明：必定翻开的格挡（已算进 N）与可能翻开的格挡（没算进去）分开写；都没有返回 ''。
 *  short：搭档面板那一行很窄，只写"+8 伏星" / "+4? 伏星"（"?" = 可能）。 */
export function trapNote(rules, state, pid, short) {
  if (!rules?.trapGuard || state.phase !== 'player' || state.players[pid].down) return '';
  const g = rules.trapGuard(state, pid);
  if (!g || (!g.sure && !g.maybe)) return '';
  if (short) return (g.sure ? '+' + g.sure : '') + (g.maybe ? '+' + g.maybe + '?' : '') + ' 伏星';
  const a = [];
  if (g.sure) a.push('伏星 +' + g.sure + ' 已计');
  if (g.maybe) a.push((g.sure ? '' : '伏星 ') + '+' + g.maybe + ' 可能');
  return a.join(' · ');
}
