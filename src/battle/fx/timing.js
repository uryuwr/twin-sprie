/* 特效的时长、节拍与判定（纯数据 + 纯函数，node 可测）。
 * 时长都是 speed = 1 时的基准毫秒；实际 = 基准 / vm.speed（再叠 fx 自己的慢放，见 index.js setSlowmo）。
 * 节拍（beat）= play() 返回的 Promise 等的部分，控制器等它播完才推进下一个事件；
 * 尾巴（浮字飘散、粒子、回响飞行的后半段）继续播，不挡下一个事件。
 * 预算（契约 §7）：出一张牌全程 ≤ 600（其中 cards 的飞行 ≈ 180、每段命中 ≈ 120）；敌人一次出手 ≤ 900（前摇 ≈ 260 在 stage）。
 * 本表是工程参数（与节拍预算绑定），不是视觉参数，所以不进 tokens.css。
 */
export const T = Object.freeze({
  // —— 节拍 ——
  hit: 120,          // 每段命中
  hitMulti: 90,      // 3 段及以上的多段攻击，每段压短
  shotLead: 60,      // 弹道：光束从施放者飞到目标的时间（命中落点随后）
  block: 90,         // 格挡到账
  mote: 180,         // 小星芒从一个单位飞到另一个单位（给搭档加盾、星魂之助、孢爆 / 虚弱飞来）
  mark: 110,         // 刻印星芒落点
  markFall: 150,     // 刻印：每枚星芒落下的时长（尾巴）
  markGap: 35,       // 刻印：多枚星芒之间的错开
  echoLift: 90,      // 回响：星芒离开目标胸口（节拍只等这一下，飞行是尾巴）
  detonate: 140,     // 引爆爆点
  trapFlip: 190,     // 伏星翻开（"被攻击时"）
  trapFallback: 150, // 伏星兜底翻开
  reveal: 130,       // 凝视：？ 揭晓
  broken: 120,       // 蓄力被打断
  // —— 尾巴（不计入节拍）—— UI 动效统一 v1（2026-11-21）：一律落在五档时长上（90 / 160 / 240 / 400 / 700），档外数字 = 两档相加
  num: 700, numBig: 700, label: 700,          // t5
  slash: 240, slashHeavy: 240,                // t3
  impact: 240, ring: 400, ringIn: 240, shield: 400, glint: 400, beam: 160, flip: 400, cast: 240,
  echo: 560,         // 回响全程（拱起 + 沿连线）= t4 + t2
  echoSplit: 0.55,   // 回响：拱起段占全程的比例
  shake: 240, shakeBig: 400, jitter: 90,      // 震屏 2 档 t3 / 3 档 t4 / 1 档 t1（= director.SHAKE_DUR）
});

/* 伤害判"重击"：格挡前 ≥ 15，或这一下掉了最大生命的 30% 以上。 */
export const HEAVY_ABS = 15;
export const HEAVY_FRAC = 0.3;

import { isPid, other } from '../shared.js';   // 共用工具（唯一一份），转出去保持旧的导入路径
export { isPid, other };
/** 敌人 id（'e1'…）；伏星位 'p1#t0' 不算。 */
export function isEnemyRef(ref) { return typeof ref === 'string' && ref.charCodeAt(0) === 101 && ref.indexOf('#') < 0; }

/** 卡定义 → 演出类型：'slash' 斩击 | 'shot' 弹道 | 'cast' 施放。缺省规则（攻击 = slash，其余 = cast）只有 core 一份
 *  （src/core/engine.js cardFx，selectors.cardView 与 stage 也用它）。 */
export { cardFx as cardFxKind } from '../shared.js';

/** damage 事件的演出类型：玩家攻击按卡（cardFx），敌人攻击 = 'impact'，荆棘 = 'thorns'，直接伤害 = 'direct'。 */
export function damageKind(ev, cardFx) {
  if (ev.kind === 'thorns') return 'thorns';
  if (ev.kind === 'direct') return 'direct';
  return isPid(ev.src) ? (cardFx || 'slash') : 'impact';
}

export function isHeavy(ev, maxHp) {
  const loss = ev.hpLoss | 0;
  return (ev.amount | 0) >= HEAVY_ABS || (maxHp > 0 && loss >= maxHp * HEAVY_FRAC);
}

/** 震屏档：0 不震 | 1 轻抖（敌人掉血）| 2 震（你掉血、敌人重击 / 被打死、引爆）| 3 大震（你挨重击）。引爆固定 2 档（index.js DETONATE，director.DETONATE_TIER）。 */
export function shakeLevel(ev, maxHp) {
  const loss = ev.hpLoss | 0;
  if (loss <= 0) return 0;
  const heavy = isHeavy(ev, maxHp);
  if (isPid(ev.target)) return heavy ? 3 : 2;
  if (heavy || ev.hp === 0) return 2;
  return 1;
}

/** 状态浮字要不要出：只出"获得"（小额递减、清零不出，避免每回合末满屏 −1）；力量减少例外；锁定出名字。 */
export function statusShown(ev) {
  if (typeof ev.delta === 'number') return ev.delta > 0 || (ev.key === 'str' && ev.delta < 0);
  return ev.key === 'lock' && ev.value != null;
}
/** 增益 / 减益（决定浮字颜色）。 */
export function statusTone(key, delta) {
  if (key === 'str') return delta < 0 ? 'debuff' : 'buff';
  if (key === 'plating' || key === 'armor' || key === 'edge' || key === 'iceCrack') return 'buff';
  return 'debuff';
}

/** 第 hit 段的跳字偏移（相对胸口；"胸口右上 70×80 区内"，多段错开不叠字）。写进 out。 */
export function numOffset(hit, out) {
  const i = ((hit | 0) - 1 + 300) % 3;
  out.x = 22 + (i - 1) * 26;
  out.y = -30 - i * 16;
  return out;
}

/** 第 hit 段斩击的角度（度）：多段交替换向。 */
const SLASH_ANG = [-20, 32, -58, 12];
export function slashAngle(hit) { return SLASH_ANG[(((hit | 0) - 1) % 4 + 4) % 4]; }
/** 第 hit 段斩击是否镜像（偶数段反手）。 */
export function slashFlip(hit) { return ((hit | 0) & 1) === 0; }

/** 星芒 / 刻印要落几枚（刻 N 层落 N 枚，最多 4 枚，层数看星痕牌）。 */
export function markStars(delta) { const d = delta | 0; return d <= 0 ? 0 : d > 4 ? 4 : d; }

/**
 * 某事件的节拍（speed = 1 的毫秒）。cardFx = 当前这张牌的演出类型（damage 用）。
 * 与 index.js 的各处理函数一一对应；改演出时两边一起改（单测会核对预算）。
 */
export function beatOf(ev, cardFx) {
  switch (ev.type) {
    case 'damage': {
      const kind = damageKind(ev, cardFx);
      const lead = kind === 'shot' ? T.shotLead : 0;
      return lead + ((ev.hits | 0) >= 3 ? T.hitMulti : T.hit);
    }
    case 'block':
      return (ev.cause === 'card' && isPid(ev.src) && ev.src !== ev.target ? T.mote : 0) + T.block;
    case 'status':
      return statusShown(ev) && isEnemyRef(ev.src) && ev.src !== ev.target ? T.mote : 0;
    case 'mark':
      if (ev.cause === 'card') return T.mark;
      if (ev.cause === 'soul') return T.mote;
      if (ev.cause === 'echo') return ev.lethal ? 0 : T.echoLift;   // 引爆致死：回响随死亡清零，不飞
      return 0;   // consume / decay 不演
    case 'detonate': return T.detonate;
    case 'trapFlip': return ev.cause === 'fallback' ? T.trapFallback : T.trapFlip;
    case 'targetReveal': return T.reveal;
    case 'soulAid': return ev.kind === 'mark' ? 0 : T.mote;   // 星印的飞行由随后的 mark(soul) 演
    case 'intentBroken': return T.broken;
    default: return 0;
  }
}
