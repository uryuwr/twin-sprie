/* 星潮相位（统一渲染 v1 的共享时间场）：一个周期 5.5 秒的环从隙口向外扩，扫过舞台（星丝增亮）、演员（轮廓光脉动、发梢 / 披风被轻轻吹动）、
 * 手牌（高光扫过）。舞台渲染器是唯一推进它的人（只在画帧时推进，省电 / 隐藏时冻结）；其他模块只读。
 * 纯 JS，零分配；node 可测。
 *
 *   const T = getTide();  T.t / T.radius / T.active
 *   T.at(d)          某处（折隙距离 d）此刻被环扫到的强度 0..1
 *   foldDist(x, y)   设计坐标 → 折隙距离（隙口为圆心、纵向按透视压扁）
 *   T.subscribe(fn)  每次推进后调 fn(T)（手牌高光用；返回取消函数）
 */
import { FOLD } from '../battle/layout.js';

export const TIDE = Object.freeze({ period: 5.5, r0: 60, r1: 1310, pow: 0.85, width: 75 });

export function foldDist(x, y) {
  const dy = (y - FOLD.gate.y) / FOLD.squash;
  return Math.sqrt((x - FOLD.gate.x) * (x - FOLD.gate.x) + dy * dy);
}

/** 时间 t（秒）时环的半径（折隙距离）。 */
export function tideRadius(t) {
  const ph = ((t / TIDE.period) % 1 + 1) % 1;
  return TIDE.r0 + (TIDE.r1 - TIDE.r0) * Math.pow(ph, TIDE.pow);
}

export function createTide() {
  const subs = new Set();
  const T = {
    t: 1.6, radius: tideRadius(1.6), active: false,
    /** 推进 dt 秒（舞台每画一帧调一次）；active = false 时环不显示（A 档 / 省电静帧 / 跃迁中）。 */
    advance(dt, active) {
      if (dt > 0) T.t += dt;
      T.active = !!active;
      T.radius = T.active ? tideRadius(T.t) : -9999;
      for (const fn of subs) { try { fn(T); } catch (e) { /* 订阅者自己的错不影响舞台 */ } }
    },
    at(d) { if (!T.active) return 0; const u = (d - T.radius) / TIDE.width; return Math.exp(-u * u); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
  return T;
}

const KEY = '__tsTide';
/** 全页一份（舞台渲染器建，其他模块读）。 */
export function getTide() {
  let t = globalThis[KEY];
  if (!t) { t = createTide(); globalThis[KEY] = t; }
  return t;
}
