// 「星途」宣传片 · 游戏内操作（虚拟时钟逐帧模式下用）。所有等待都靠逐帧推进（R.frame 录 / R.skip 不录），不 await 游戏的 Promise。
// 出牌一律真鼠标：（必要时 Tab 切人）→ 缓动移到手牌 → 悬停抬起 → 点选 → 移到目标（单位走 DOM 命中层，伏星位走世界层命中测试）→ 点击。
import { hitPoint, worldPoint } from "../scenarios/battle_lib.mjs";
import { cmdLine } from "./plan.mjs";

export const cardSel = (pid, uid) => `[data-ts="card"][data-pid="${pid}"][data-uid="${uid}"]`;

/** 战斗空闲：控制器不忙、没有排队指令、切入没在播、特效层收尾完。 */
export const BATTLE_IDLE = () => {
  const t = window.__ts, v = t && t.vm();
  if (!v || v.busy || (v.queued && v.queued.length) || (v.pending && v.pending.length)) return !1;
  if (window.__cutin && window.__cutin.busy()) return !1;
  const g = window.__tsStage;
  if (g && g.vfx && g.vfx.busy && g.vfx.busy()) return !1;
  return !0;
};

/** 逐帧推进直到 fn 成立，再多推 tail 帧；rec = 是否录进片段（片段外一律不录）。 */
export async function waitF(R, fn, { max = 900, tail = 0, arg } = {}) {
  let ok = !1;
  for (let i = 0; i < max; i++) {
    if (await R.ev(fn, arg)) { ok = !0; break; }
    await R.frame();
  }
  if (tail) await R.frames(tail);
  return ok;
}
/** 界面稳定：sel 里没有在播的有限时长动画（vt.busy），至少 min 秒。 */
export async function settle(R, sel = "body", { min = 0.4, max = 8 } = {}) {
  const n0 = Math.round(min * 60);
  await R.frames(n0);
  return waitF(R, (s) => window.__vt.busy(s) === 0, { max: Math.round(max * 60), arg: sel });
}
export const battleIdle = (R, o = {}) => waitF(R, BATTLE_IDLE, { max: 1800, ...o });

/** 一条战斗指令 → 真鼠标 / 键盘。返回 { ok, why }。o.slowAim：瞄准停留帧数。 */
export async function doCmd(R, c, o = {}) {
  const page = R.page;
  const log0 = await R.ev(() => window.__ts.log().length);
  const vm = await R.ev(() => { const v = window.__ts.vm(); return { local: v.local }; });
  const S = await R.ev(() => window.__ts.state());
  if (c.type === "combo") {
    const p = await hitPoint(page, '[data-ts="comboBtn"]');
    if (!p) return { ok: !1, why: "合体按钮点不到" };
    await R.click(p.x, p.y, { move: 22, dwell: o.dwell ?? 14 });
  } else {
    if (c.pid && vm.local !== c.pid) {
      // 切人：鼠标在两人之间不乱晃，直接按 Tab（热座切换键）
      await R.key("Tab", 3);
      const sw = await waitF(R, (pid) => window.__ts.vm().local === pid, { max: 90, arg: c.pid });
      if (!sw) return { ok: !1, why: "Tab 没切过去" };
      await R.frames(o.afterSwitch ?? 10);
    }
    if (c.type === "endTurn") {
      const p = await hitPoint(page, '[data-ts="endTurn"]');
      if (p && !o.endKey) await R.click(p.x, p.y, { move: 20, dwell: 8 });
      else await R.key("e", 3);
    } else if (c.type === "playCard" || c.type === "setTrap" || c.type === "discard") {
      const cs = cardSel(c.pid, c.uid);
      let a = await hitPoint(page, cs);
      if (!a) { await R.frames(20); a = await hitPoint(page, cs); }
      if (!a) return { ok: !1, why: "手牌点不到 " + cs };
      await R.mouseTo(a.x, a.y, o.toCard ?? 16);
      await R.frames(o.hover ?? 2); // 悬停短：关键词浮签一闪即过（悬停即出，移开即收）
      a = (await hitPoint(page, cs)) || a; // 悬停抬起后重新取点
      await R.click(a.x, a.y, { move: 3, dwell: 2 });
      if (c.type !== "discard") {
        const picked = await waitF(R, (c) => { const v = window.__ts.vm(); return !!(v.prep && v.prep[c.pid] && v.prep[c.pid].uid === c.uid) || window.__ts.log().length > c.n; }, { max: 60, arg: { pid: c.pid, uid: c.uid, n: log0 } });
        if (!picked) return { ok: !1, why: "选牌没生效" };
        const already = await R.ev((n) => window.__ts.log().length > n, log0);
        const target = c.type === "setTrap" ? c.owner : c.target;
        if (!already) {
          if (!target) {
            await R.frames(10);
            const b = (await hitPoint(page, cs)) || a;
            await R.click(b.x, b.y, { move: 6, dwell: 2 });
          } else {
            let t = null;
            if (c.type === "setTrap") {
              const P = S.players[c.owner];
              const i = P.traps.findIndex((x) => !x);
              if (i >= 0) t = await worldPoint(page, "trap", `${c.owner}#t${i}`);
            }
            if (!t) t = await hitPoint(page, `[data-hit="${target}"]`);
            if (!t) return { ok: !1, why: "目标点不到 " + target };
            await R.mouseTo(t.x, t.y, o.toTarget ?? 18);
            await R.frames(o.slowAim ?? 10); // 瞄准停一下：预览数字 / 星位预览出来
            await R.click(null, null, { dwell: 0, hold: 3 });
          }
        }
      }
    } else if (c.type === "soulAid") {
      const p = await hitPoint(page, `[data-ts="soulOpt"][data-kind="${c.kind}"]`);
      if (!p) return { ok: !1, why: "星魂之助点不到" };
      await R.click(p.x, p.y);
    } else if (c.type === "revive") {
      const p = await hitPoint(page, '[data-ts="revive"]');
      if (!p) return { ok: !1, why: "唤醒点不到" };
      await R.click(p.x, p.y);
    } else return { ok: !1, why: "不认识的指令 " + c.type };
  }
  // 等这条指令进日志（热座合体技一键两条）
  const got = await waitF(R, (n) => window.__ts.log().length > n, { max: 120, arg: log0 });
  if (!got) return { ok: !1, why: "指令没进日志：" + cmdLine(S, c) };
  return { ok: !0 };
}

/** 把鼠标挪到战场上方空处（不压可悬停元素） */
export async function park(R, frames = 16) {
  await R.mouseTo(800, 210, frames);
}
