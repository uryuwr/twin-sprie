/* hud · 保护区与演出开关（局内 UI 岗 2026-11-22，合体技引导 v2 · Q3，制作人定 B；对比页 doc/twin-spire/ui/合体技引导_v2）
 * services.guard（hud 挂、别的视图读）：
 *   - set(key, rect | null) / list()：保护区（设计坐标）。星位盘视图在首领战开盘后登记"星位盘 + 首领 + 意图牌"一块；
 *     关键词浮窗（overlay.tip）与啾比气泡（src/tutorial/bubble.js）摆位时都不进保护区（src/ui/avoid.js）。
 *   - perfOn() / sub(fn)：首领演出期间（登场 / 转阶段 / 开盘 / ✦ 蓄力招出手 / 打断 / 失衡 / 合体技 / 星障破碎）为 true：
 *     浮窗收起、悬停不弹；新手提示收成左上"啾比有话 N"小签（src/tutorial/battle_view.js）。
 *     开始 = hud.play 收到演出事件；结束 = 事件队列播完（hud.update 看到 vm.busy = false）。
 * 没有计时器、没有 rAF；只在事件 / update 里翻开关。 */
import { ENEMIES } from '../../core/index.js';

/** 这条事件算不算"首领演出"（只在首领战）。S = 已推进到这条事件的呈现状态。 */
export function isPerfEv(ev, S) {
  if (!ev || !S || S.tier !== 'boss') return false;
  switch (ev.type) {
    case 'battleStart': case 'enemyPhase': case 'constOpen': case 'comboFire': case 'guardBreak': case 'dazed': case 'intentBroken':
      return true;
    case 'enemyAct': {
      const e = (S.enemies || []).find((x) => x && x.id === ev.eid);
      const d = e && ENEMIES[e.key];
      return !!(d && d.boss && e.intent && e.intent.charged);
    }
    default: return false;
  }
}

export function createGuard() {
  const zones = new Map();
  const subs = new Set();
  let perf = false;
  const fire = (on) => { for (const f of subs) { try { f(on); } catch (e) { /* 订阅方自己的错不影响开关 */ } } };
  return {
    set(key, r) { if (r && r.w > 0 && r.h > 0) zones.set(key, { x: r.x, y: r.y, w: r.w, h: r.h }); else zones.delete(key); },
    has: (key) => zones.has(key),
    list() { return zones.size ? [...zones.values()] : null; },
    perfOn: () => perf,
    start() { if (perf) return; perf = true; fire(true); },
    end() { if (!perf) return; perf = false; fire(false); },
    sub(fn) { subs.add(fn); return () => subs.delete(fn); },
    clear() { zones.clear(); if (perf) { perf = false; fire(false); } },
  };
}
