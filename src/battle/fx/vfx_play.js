/* 特效播放器（特效规范 v1 §7.2）：把战斗事件 + 卡牌配方翻译成母题调用。游戏（fx/index.js）与小样共用。
 * 不 import 游戏的视图模块；宿主 host 提供位置、卡表、点光、震屏等：
 *   host.anchor(ref, part, out) → bool     part = chest | head | foot | hit | muzzle | muzzle2（没有就退回胸口）
 *   host.scale(ref) / host.face(ref)       站位缩放 / 朝向（玩家 1、敌人 −1）
 *   host.cardDef(id) / host.charOf(pid)    卡表定义 / 出牌人的角色键
 *   host.foes() → [ref…]（活着的敌人）、host.allies() → ['p1','p2']（没倒下的）
 *   host.light({x, y, gy, color, k, r, dur})  瞬时点光（游戏 = gs.light）
 *   host.stageLights                        true = 舞台自己已给受击 / 刻印 / 引爆打光（游戏），播放器不再重复
 *   host.shake(lv) / host.hitStop(档) → ms  震屏（档 1–3）/ 导演命中档的顿帧时长
 *   host.tier                               强制档（小样三档对比用：'common' | 'uncommon' | 'rare'；缺省按卡的品级）
 *   host.lead                               弹道飞行时长（秒，缺省 0.06 = fx 的 T.shotLead）
 *   host.unitKey(ref) / host.intentOf(eid)  敌人的种类键 / 当前意图（{ target: 'p1'|'p2'|'both'|'?' }）：精英 / 首领出招按 vfx_enemy.js 的专属配方演
 * 敌人出招（特效 v2 · 敌人母题，2026-11-21）：enemyAct（预兆 + 施放，跟敌人挂点）→ 每段 damage 走 enemyHit（出手 → 飞行 lead → 冲击 + 余韵；大招加屏幕级）
 *   → enemyEnd；没有专属配方的普通敌人照旧走 enemyHit 母题（按种类换形，金白斩击色）。
 */
import { makeRng, hashStr, deepen, R } from '../../render/vfx.js';
import { MOTIFS, KIT, flightOf } from './vfx_motifs.js';
import { recipeFor, TIER } from './vfx_recipes.js';
import { FOE, FAM, FAM_PAL, foeRecipe } from './vfx_enemy.js';
import { ENEMIES } from '../../core/data/enemies.js';
import { ITEMS } from '../../core/data/items.js';
import { detSide } from '../director.js';
import { overFor } from './vfx_look3.js';   // 特效精修 v3：缺省 look 下共用零件 + 单卡覆盖（配方、节拍、音效不变）；显式 v2 不套这层

const WHITE = [1, 1, 1];
const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const isPid = (r) => r === 'p1' || r === 'p2';
const deepOf = (c) => deepen(c, 0.85);
const other = (p) => (p === 'p1' ? 'p2' : 'p1');
/** 敌人大招的屏幕级（比玩家稀有收尾 TIER.rare.post 轻一档；不放冲击帧）。 */
/** 合体技的屏幕级 / 导演节拍：比稀有收尾（TIER.rare.post：闪光 0.45、推镜 1.045、慢放 0.35× 180 ms、暗场 0.16、顿帧 3 档 120 ms、震屏 2 档）再高一档（特效美术 2026-11-22）。 */
export const COMBO = Object.freeze({ flash: 0.55, streak: 0.5, zoom: 1.065, zoomMs: 520, slow: 0.25, slowMs: 260, dim: 0.2, ms: 640, impact: 1, stop: 180, shake: 3, fly: 0.16, tell: 0.34 });
export const FOE_ULT = Object.freeze({ flash: 0.22, dim: 0.12, zoom: 1.03, zoomMs: 360, slow: 0.55, slowMs: 160, ms: 460 });

/** 主题色：core 芯（亮）/ body 主体（深一档，亮底上读得出）/ glow 辉光（中）/ halo 外晕（浅）/ ember 余烬 / ink 暗托（大爆点下面垫一层，亮底上托出亮色）。 */
export function themeColors(theme, pal, pid) {
  const ink = pal.ink || [0.114, 0.133, 0.271];
  switch (theme) {
    case 'ice': {   // 凛的冰：只取 --ice-light / --ice-mid / --ice-deep（不借敌人的霜色、露缇亚的星辉）
      const i1 = pal.ice1 || pal.star1, i2 = pal.ice2 || pal.star2, i3 = pal.ice3 || pal.starDeep;
      return { core: mixc(i1, WHITE, 0.45), body: i3, glow: i2, halo: i1, ember: i2, starGold: i1, ink };
    }
    case 'star': return { core: pal.star0, body: mixc(pal.star2, pal.starDeep, 0.7), glow: mixc(pal.star2, pal.starDeep, 0.4), halo: pal.star2, ember: pal.starGold, starGold: pal.starGold, ink };
    case 'fire': { const f4 = pal.fire4 || pal.fire3; return { core: pal.fire1, body: deepen(mixc(pal.fire2, pal.fire3, 0.3), 0.35), glow: pal.fire2, halo: pal.fire3, tip: pal.fire3, ember: mixc(pal.fire3, f4, 0.4), smoke: f4, ink: mixc(ink, f4, 0.35) }; }   // 火焰：芯 → 中段 → 焰尖（方案 B 粉红）→ 烟 / 余烬（暗红紫）
    case 'astro': return { core: pal.hit, body: mixc(pal.neutral, pal.starDeep, 0.4), glow: pal.star2, halo: pal.star2, ember: pal.neutral, starGold: pal.neutral, ink };
    case 'duo': return { core: WHITE, body: pal[(pid || 'p1') + 'D'] || pal.p1D, glow: pal[pid] || pal.p1, halo: mixc(pal.p1, pal.p2, 0.5), ember: mixc(pal.p1, pal.p2, 0.5), ink };
    case 'enemy': return { core: pal.hit, body: pal.slashD, glow: pal.slash, halo: pal.slash, ember: pal.slashD, ink };
    default: return { core: pal.hit, body: mixc(pal.neutral, pal.slashD, 0.5), glow: pal.neutral, halo: pal.hit, ember: pal.slashD, starGold: pal.neutral, ink };
  }
}

/** 主题 → 渐变条行（v2 母题用）：main 主体、light 亮（星屑 / 星芒）、accent 点缀、sub 副弧（剑弧 / 月牙外侧那一道细弧）、smoke 烟、ember 余烬。 */
export function themeRows(theme, pid) {
  switch (theme) {
    case 'ice': return { main: R.ice, light: R.iceLt, accent: R.iceLt, sub: R.iceLt, smoke: R.smoke, ember: R.iceLt };   // 凛：冰棱主体 + 霜晶亮部，寒雾用冷灰烟（不用暖烟）
    case 'star': return { main: R.star, light: R.star, accent: R.thread, sub: R.thread, smoke: R.smoke, ember: R.thread };
    case 'fire': return { main: R.fire, light: R.fire, accent: R.rose, sub: R.rose, smoke: R.smokeWarm, ember: R.ember };
    case 'astro': return { main: R.gold, light: R.thread, accent: R.star, sub: R.thread, smoke: R.smoke, ember: R.thread };
    case 'duo': { const r = pid === 'p2' ? R.p2 : R.p1; return { main: r, light: r, accent: r === R.p1 ? R.p2 : R.p1, sub: R.thread, smoke: R.smoke, ember: R.thread }; }
    case 'enemy': return { main: R.slash, light: R.slash, accent: R.thread, sub: R.thread, smoke: R.smoke, ember: R.ember };
    default: return { main: R.gold, light: R.thread, accent: R.star, sub: R.thread, smoke: R.smoke, ember: R.thread };
  }
}
/** 主题 → 形状（v2 母题用）：star 命中星芒、dust 余韵屑、shard 碎片。凛的冰换成六角霜晶 / 冰棱（不出四角星芒、不出弯刃碎片）。 */
const CELLS_ICE = Object.freeze({ star: 'frost', dust: 'frost', shard: 'icicle' });
const CELLS_STAR = Object.freeze({ star: 'glint', dust: 'glint', shard: null });
export function themeCells(theme) { return theme === 'ice' ? CELLS_ICE : CELLS_STAR; }
const MARK_ROW = { p1: R.p1, p2: R.p2 };

export function createVfxPlayer(vfx, host) {
  const P = { x: 0, y: 0 };
  function pt(ref, part) {
    if (!ref || !host.anchor(ref, part, P)) return null;
    return { x: P.x, y: P.y };
  }
  const tierOf = (rec) => { const f = vfx.forceTier || host.tier; return TIER[f && TIER[f] ? f : rec ? rec.rarity : 'common']; };   // 强制档：引擎 forceTier（小样 / 调试）或 host.tier

  /* —— 当前正在结算的牌 —— */
  let curE = null;  // 正在出手的精英 / 首领：{ eid, move, rec, T, budget, rnd, aoeDone, ultDone, ultTgt, hitN, tgts }
  let cur = null;   // { uid, id, pid, rec, T, left, rnd, hitN, aoeDone, rareDone, unc, gun }

  /** 建母题上下文。ref = 目标（单位或伏星位）。 */
  function ctx(o) {
    const pal = vfx.palette, T = o.T || TIER.common, q = vfx.q;
    const src = o.src ? pt(o.src, 'chest') : null;
    const at = o.at || (o.ref ? pt(o.ref, 'hit') || pt(o.ref, 'chest') : null) || src || { x: 800, y: 450 };
    const atFoot = (o.ref && pt(o.ref, 'foot')) || { x: at.x, y: at.y + 100 };
    const srcFoot = (o.src && pt(o.src, 'foot')) || { x: (src || at).x, y: (src || at).y + 100 };
    const pid = isPid(o.src) ? o.src : null, mateId = pid ? other(pid) : null;
    const C = {
      vfx, pal, T, ord: T.ord, tk: T.k * q.k, th: themeColors(o.theme || 'neutral', pal, pid), rw: themeRows(o.theme || 'neutral', pid), cl: themeCells(o.theme), rnd: o.rnd || makeRng(1),
      s: o.ref && !isPid(o.ref) && o.ref.indexOf('#') < 0 ? host.scale(o.ref) : (o.src ? host.scale(o.src) : 1),
      at, atFoot, src: src || at, srcFoot, ref: o.ref || null,
      face: o.src ? host.face(o.src) : 1, hit: o.hit | 0, hits: o.hits | 0, lead: o.lead || 0,
      pid, mateId, mate: mateId && host.allies().indexOf(mateId) >= 0 ? pt(mateId, 'chest') : null, char: pid && host.charOf ? host.charOf(pid) : null, mateChar: mateId && host.charOf ? host.charOf(mateId) : null,
      markCol: o.markCol ? deepOf(o.markCol) : null, markLt: o.markCol || null, markCol2: o.markCol2 ? deepOf(o.markCol2) : null, slot: o.slot || null,
      markRow: MARK_ROW[o.markKey] != null ? MARK_ROW[o.markKey] : R.slash, markRow2: MARK_ROW[o.markKey2] != null ? MARK_ROW[o.markKey2] : null,
      mz: null, mz2: null, grip: null,
      budget: o.budget || null,
      over: o.over || null, srcRef: o.src || null,   // v3：本牌的精修母题表（按母题名覆盖）；出手者的引用（现取枪口挂点用）
      /** v3：不占本牌点光预算的点光（枪口照亮菲尔自己、爆点照亮地面）；舞台只有 4 盏，时长要短。 */
      hostLight(x, y, c, k, r, dur, gy) { host.light({ x, y, gy: gy != null ? gy : y + 110, color: c, k, r, dur }); },
      n(base) {
        const b = C.budget;
        let n = Math.max(1, Math.round(base * C.tk));
        if (b) n = Math.min(n, Math.max(0, b.cap - vfx.groupLive(b.g)));
        return n;
      },
      light(x, y, c, k, r, dur) {
        const b = C.budget;
        if (b) { if (b.lights <= 0) return; b.lights--; }
        host.light({ x, y, gy: y + 110, color: c, k: Math.min(k, T.lightK), r: Math.min(r, T.lightR), dur });
      },
      baseLight(x, y, c, k, r, dur) { if (!host.stageLights) host.light({ x, y, gy: y + 110, color: c, k, r, dur }); },
      foes() {
        const out = [];
        for (const ref of host.foes()) { const c = pt(ref, 'chest'); if (!c) continue; const f = pt(ref, 'foot') || { x: c.x, y: c.y + 100 }; out.push({ ref, x: c.x, y: c.y, fx: f.x, fy: f.y }); }
        return out;
      },
      allies() { const out = []; for (const r of host.allies()) { const c = pt(r, 'chest'); if (c) out.push(c); } return out; },
    };
    if (o.src) {
      const gunIdx = o.gun | 0;
      C.mz = pt(o.src, gunIdx ? 'muzzle2' : 'muzzle') || pt(o.src, 'muzzle') || { x: C.src.x + 40 * C.face, y: C.src.y };
      C.mz2 = pt(o.src, 'muzzle2') || C.mz;
      C.grip = pt(o.src, 'hand') || C.mz;
    }
    return C;
  }
  function run(C, list, phaseArg) {
    if (!list || !list.length || vfx.muteAttacks) return;
    for (const it of list) {
      if (C.ord < it.min) continue;
      const fn = (C.over && C.over[it.m]) || MOTIFS[it.m];
      if (!fn) { report(new Error('vfx 母题不存在：' + it.m)); continue; }
      try { fn(C, phaseArg ? Object.assign({}, it.a, phaseArg) : it.a); } catch (e) { report(e); }
    }
  }
  function later(sec, fn) {
    if (!(sec > 0)) { fn(); return; }
    vfx.emit({ delay: sec, dur: 0.0001, tick() { try { fn(); } catch (e) { report(e); } return false; } });
  }
  function report(e) { if (host.report) host.report(e); else if (typeof console !== 'undefined') console.error(e); }

  /* ───────── 敌人 / 首领出招（vfx_enemy.js） ───────── */
  /** 敌人母题上下文：src = 敌人胸口，at = 被打的玩家（没有就是敌人自己），A(part) = 敌人挂点的现取函数。 */
  function ectx(o) {
    const pal = vfx.palette, T = o.T, q = vfx.q, eid = o.eid, rec = o.rec;
    const src = pt(eid, 'chest') || { x: 1100, y: 450 };
    const srcFoot = pt(eid, 'foot') || { x: src.x, y: src.y + 120 };
    const at = o.ref ? pt(o.ref, 'hit') || pt(o.ref, 'chest') || src : src;
    const atFoot = o.ref ? pt(o.ref, 'foot') || { x: at.x, y: at.y + 100 } : srcFoot;
    const fc = pal[FAM_PAL[rec.fam]] || pal.slash, main = FAM[rec.fam] != null ? FAM[rec.fam] : R.slash, acc = FAM[rec.acc] != null ? FAM[rec.acc] : R.smoke;
    const es = host.scale(eid) || 1;
    const C = {
      vfx, pal, T, ord: T.ord, tk: T.k * q.k, rnd: o.rnd, budget: o.budget,
      th: { core: pal.hit, body: deepen(fc), glow: fc, halo: fc, ember: fc, ink: pal.ink || [0.114, 0.133, 0.271] },
      rw: { main, light: main, accent: acc, sub: acc, smoke: R.smoke, ember: main }, cl: themeCells(null),
      eid, es, ef: host.face(eid) || -1, face: host.face(eid) || -1, s: o.ref ? host.scale(o.ref) || 1 : es,
      src, srcFoot, at, atFoot, ref: o.ref || null, hit: (o.hit | 0) - 1, hits: o.hits | 0, lead: 0,
      pid: null, mateId: null, mate: null, char: null, mateChar: null, mz: null, mz2: null, grip: null, markRow: R.slash, markRow2: null,
      A(part) { return (out) => { if (!host.anchor(eid, part, out)) { out.x = src.x; out.y = src.y; } return out; }; },
      /** 这一招点名的人（预兆的锁定落在他们胸口）。 */
      tgts() { const out = []; for (const r of o.tgts || []) { const c = pt(r, 'chest'); if (c) out.push({ x: c.x, y: c.y, s: host.scale(r) || 1 }); } return out; },
      /** 没倒下的两人：胸口 + 脚底 + 缩放（风暴扫腰腿高度用）。 */
      allyPts() { const out = []; for (const r of host.allies()) { const c = pt(r, 'chest'); if (!c) continue; const f = pt(r, 'foot') || { x: c.x, y: c.y + 100 }, h = pt(r, 'head'); out.push({ ref: r, x: c.x, y: c.y, fy: f.y, hy: h ? h.y : 0, s: host.scale(r) || 1 }); } return out; },
      /** 别人的脸：不是这一段目标的那位玩家的头锚点（出手路径要从它下面绕过去，见 vfx_enemy.js avoidCtrl）。 */
      obst() { const out = []; for (const r of host.allies()) { if (r === o.ref) continue; const h = pt(r, 'head'); if (h) out.push({ x: h.x, y: h.y, s: host.scale(r) || 1 }); } return out; },
      foes() { return []; },
      allies() { const out = []; for (const r of host.allies()) { const c = pt(r, 'chest'); if (c) out.push(c); } return out; },
      n(base) {
        const b = C.budget;
        let n = Math.max(1, Math.round(base * C.tk));
        if (b) n = Math.min(n, Math.max(0, b.cap - vfx.groupLive(b.g)));
        return n;
      },
      light(x, y, c, k, r, dur) {
        const b = C.budget;
        if (b) { if (b.lights <= 0) return; b.lights--; }
        host.light({ x, y, gy: y + 110, color: c, k: Math.min(k, T.lightK), r: Math.min(r, T.lightR), dur });
      },
      baseLight() {},
    };
    return C;
  }
  function runFoe(C, list) {
    let lead = 0;
    if (!list || !list.length) return 0;
    for (const it of list) {
      const fn = FOE[it.m];
      if (!fn) { report(new Error('敌人母题不存在：' + it.m)); continue; }
      try { const r = fn(C, it.a || {}); if (r > lead) lead = r; } catch (e) { report(e); }
    }
    return lead;
  }
  /** 敌人出手（ENEMY_ACT）：有专属配方的精英 / 首领放预兆 + 施放；记下本招，给之后每段 damage 用。 */
  function enemyAct(ev) {
    curE = null;
    if (!ev || !ev.eid || vfx.muteAttacks) return;
    const key = host.unitKey ? host.unitKey(ev.eid) : null;
    const rec = foeRecipe(key, ev.move, ENEMIES);
    if (!rec) return;
    const T = TIER[rec.tier] || TIER.uncommon;
    const iv = host.intentOf ? host.intentOf(ev.eid) : null, t = iv && iv.target;
    const tgts = t === 'p1' || t === 'p2' ? [t] : t === 'both' ? host.allies() : [];
    curE = { eid: ev.eid, key, move: ev.move, rec, T, budget: { g: vfx.group(), cap: Math.round(T.parts * vfx.q.k), lights: T.lights }, rnd: makeRng(hashStr(key + '|' + ev.move + '|' + ev.eid)),
      aoeDone: false, ultDone: false, ultTgt: null, hitN: 0, tgts };
    const C = ectx({ eid: ev.eid, rec, T, rnd: curE.rnd, budget: curE.budget, tgts });
    vfx.cue({ type: 'foe', phase: 'tell', ev, at: C.src, src: C.src, lead: 0, tier: T.key || null, theme: rec.fam, recipe: rec });
    runFoe(C, rec.tell);
    runFoe(C, rec.self);
  }
  function enemyEnd(ev) { if (curE && (!ev || ev.eid === curE.eid)) curE = null; }
  /** 凝视揭晓：预兆里有锁定的招，揭晓时把准星补到被选中的人身上。 */
  function reveal(ev) {
    if (!curE || !ev || ev.eid !== curE.eid || vfx.muteAttacks) return;
    const lk = curE.rec.tell.find((x) => x.m === 'lock');
    if (!lk) return;
    curE.tgts = [ev.target];
    FOE.lock(ectx({ eid: curE.eid, rec: curE.rec, T: curE.T, rnd: curE.rnd, budget: curE.budget, tgts: curE.tgts }), lk.a || {});
  }
  /** 敌人一段伤害：出手（光束 / 弹 / 鞭从挂点打出）→ 飞行 lead → 冲击 + 余韵；大招第一次落点加屏幕级。返回落点推迟的毫秒。 */
  function enemyHit(ev, stop) {
    const E = curE, rec = E.rec, T = E.T;
    E.hitN++;
    const C = ectx({ eid: E.eid, rec, T, rnd: E.rnd, budget: E.budget, ref: ev.target, hit: ev.hit, hits: ev.hits, tgts: E.tgts });
    if (!E.aoeDone && rec.aoe.length) { E.aoeDone = true; runFoe(C, rec.aoe); }
    const lead = Math.min(0.24, runFoe(C, rec.shot));
    C.lead = lead;
    vfx.cue({ type: 'foe', phase: 'hit', ev, at: C.at, src: C.src, lead, tier: T.key || null, theme: rec.fam, recipe: rec });
    const blocked = !((ev.hpLoss | 0) > 0) && (ev.blocked | 0) > 0;
    later(lead, () => {
      vfx.cue({ type: 'foe', phase: 'land', ev, at: C.at, src: C.src, lead, tier: T.key || null, theme: rec.fam, recipe: rec });
      runFoe(C, rec.hit);
      if (blocked) MOTIFS.blockedHit(C);
      else runFoe(C, rec.after);
      if (rec.p.ult && !E.ultDone && !blocked) { E.ultDone = true; foeUlt(C, rec); }
      if (stop > 0) vfx.freeze(stop);
    });
    return Math.round(lead * 1000);
  }
  /** 敌人大招的屏幕级：比玩家稀有收尾轻一档——柔压暗 + 色系闪光 + 推镜 1.03 + 慢放 0.55×（演员跟着慢，见 stage/cast.js）+ 震屏 2 档；不放冲击帧。 */
  function foeUlt(C, rec) {
    const fc = vfx.palette[FAM_PAL[rec.fam]] || vfx.palette.slash, x = C.at.x, y = C.at.y;
    vfx.screen({ flash: { x, y, r: 380, k: FOE_ULT.flash, c: deepen(fc, 0.6), dur: FOE_ULT.ms / 1000 }, dim: { k: FOE_ULT.dim, dur: FOE_ULT.ms / 1000 },
      zoom: { x, y, k: FOE_ULT.zoom, dur: FOE_ULT.zoomMs / 1000, hold: 0.2 } });
    vfx.slow(FOE_ULT.slow, FOE_ULT.slowMs / 1000);
    if (host.shake) host.shake(2);
    C.light(x, y, fc, C.T.lightK * 0.8, C.T.lightR, 420);
  }

  /* ───────── 事件 ───────── */
  /** 出牌（CARD_PLAY）：记下配方与本卡预算；放施放类母题；伏星牌放"盖下"。 */
  function cardStart(ev) {
    const def = host.cardDef(ev.id);
    const rec = recipeFor(def || { id: ev.id, type: 'skill', rarity: 'common', char: 'colorless' }, host.charOf(ev.pid));
    const T = tierOf(rec);
    cur = {
      uid: ev.uid, id: ev.id, pid: ev.pid, rec, T, target: ev.target || null,
      budget: { g: vfx.group(), cap: Math.round(T.parts * vfx.q.k), lights: T.lights }, rnd: makeRng(hashStr(ev.id + '|' + (ev.uid || ''))),
      hitN: 0, aoeDone: false, rareDone: false, unc: false,
      over: vfx.look === 'v3' ? overFor(ev.id) : null,
    };
    const base = { T, theme: rec.theme, src: ev.pid, rnd: cur.rnd, budget: cur.budget, over: cur.over };
    if (ev.slot != null && def && def.type === 'trap') {
      const owner = ev.target || ev.pid, slot = pt(owner + '#t' + ev.slot, 'chest');
      run(ctx(Object.assign({}, base, { ref: owner, slot })), rec.cast);
      return;
    }
    const tgt = ev.target && ev.target !== ev.pid ? ev.target : null;
    const C = ctx(Object.assign({}, base, { ref: tgt || ev.pid }));
    if (!tgt) C.at = C.src;
    run(C, rec.cast);
    if (cur.over && cur.over._cast && !vfx.muteAttacks) { try { cur.over._cast(C, {}); } catch (e) { report(e); } }   // v3：出牌那一刻的预兆（枪口蓄光）
    vfx.cue({ type: 'card', ev, at: C.at, src: C.src, mz: C.mz, lead: 0, tier: T.key || null, theme: rec.theme, recipe: rec });
    // 非攻击牌的全体母题（热浪、燎原、星火相引…）在施放时放
    if (rec.aoe.length && def && def.type !== 'attack') { run(C, rec.aoe); cur.aoeDone = true; }
    if (def && def.type !== 'attack') { if (vfx.rim && !vfx.muteAttacks && def.type !== 'trap') vfx.rim(ev.pid, T.ord >= 1 ? 1 : 0.75); rareExtras(C, tgt ? C.at : C.src, true); }
  }
  function cardEnd(uid) {
    if (cur && cur.uid === uid) {
      if (cur.shatter && !vfx.muteAttacks) for (const t in cur.shatter) { const C = ctx({ T: cur.T, theme: 'ice', src: cur.pid, ref: t, rnd: cur.rnd, over: vfx.look === 'v3' ? overFor(cur.id) : null }); ((C.over && C.over.iceShatter) || MOTIFS.iceShatter)(C, { n: cur.shatter[t] }); }   // 没等到命中（非攻击牌收割）就在出牌结束时炸
      cur = null;
    }
  }

  /** 收尾段的档外加成：罕见 = 一盏二次命中光 + 泛光脉冲；稀有 = 屏幕闪光 + 横向光条 + 推镜 + 慢放 + 暗场 + 震屏（每张牌一次）。 */
  function rareExtras(C, at, isCast) {
    if (!cur || vfx.muteAttacks) return;
    const T = cur.T, th = C.th;
    // 施放（技能 / 能力 / 增益，at = 出手者或队友）：不在人物身上打点光 / 屏幕闪光 / 横向光条（制作人 2026-11-21："人物四周的光很违和，一大团雾状光把人包住"），
    // 只保留泛光脉冲（罕见）与暗场（稀有）；人物本身由母题给一圈剪影描边光（vfx.rim）。
    if (T.ord >= 1 && !cur.unc) {
      cur.unc = true;
      if (!isCast) C.light(at.x, at.y, th.glow, T.lightK * 0.85, T.lightR * 0.85, 320);
      if (T.post && T.post.bloom) vfx.screen({ bloom: { k: T.post.bloom * (isCast ? 0.5 : 1), dur: (T.post.bloomMs || 160) / 1000 } });
    }
    const hlAt = cur.rec.p.hl != null ? Math.max(0, +cur.rec.p.hl || 0) : 0;   // 配方 p: hl=秒：高光 / 收尾拍等主星落地之类的高潮
    if (T.ord === 1 && T.hl && cur.rec.p.hl != null && !isCast && !cur.hlDone) {
      // 罕见攻击的高光拍（2026-11-22）：比稀有收尾低一档——闪光 + 推镜 1.025 + 轻暗场 + 震 2 档（顿帧 2 档在 stopFloor），无慢放、无冲击帧
      cur.hlDone = true;
      const h = T.hl, d = h.ms / 1000, x = at.x, y = at.y;
      vfx.cue({ type: 'hl', ev: null, at: { x, y }, src: C.src, lead: hlAt, tier: T.key, theme: cur.rec.theme, recipe: cur.rec });
      later(hlAt, () => {
        vfx.screen({ flash: { x, y, r: 340, k: h.flash, c: th.body, dur: d }, dim: { k: h.dim, dur: d }, zoom: { x, y, k: h.zoom, dur: h.zoomMs / 1000, hold: 0.18 } });
        if (host.shake) host.shake(Math.min(T.shake, h.shake));
        C.light(x, y, th.core, T.lightK, T.lightR, 380);
      });
    }
    if (T.ord >= 2 && !cur.rareDone) {
      cur.rareDone = true;
      const p = T.post, d = p.ms / 1000;
      if (isCast) { vfx.screen({ dim: { k: p.dim * 0.7, dur: d } }); return; }
      if (hlAt > 0) { const at2 = { x: at.x, y: at.y }; later(hlAt, () => rarePost(C, at2, T, th, p, d)); return; }
      rarePost(C, at, T, th, p, d);
    }
  }
  function rarePost(C, at, T, th, p, d) {
    {
      vfx.screen({
        flash: { x: at.x, y: at.y, r: 420, k: p.flash, c: th.body, dur: d },
        streak: { x: at.x, y: at.y, k: p.streak, c: mixc(th.core, th.glow, 0.4), dur: d * 0.8 },
        dim: { k: p.dim, dur: d },
      });
      // 冲击帧（A 风格：只压暗不全黑、入 / 峰 / 出各 1 帧、命中点附近压得轻；减少闪烁时引擎自己不放）
      if (p.impact) vfx.impactFrame({ x: at.x, y: at.y, row: C.rw.light, row2: R.ink, th: 0.76, a: p.impact });
      vfx.screen({ zoom: { x: at.x, y: at.y, k: p.zoom, dur: p.zoomMs / 1000, hold: 0.3 } });
      vfx.slow(p.slow, p.slowMs / 1000);
      if (host.shake) host.shake(Math.min(T.shake, 2));
      C.light(at.x, at.y, th.core, T.lightK, T.lightR, 480);
    }
  }

  /**
   * 一段伤害（DAMAGE）。stop = 导演给这一段的顿帧（ms，已含本卡的稀有下限）。返回命中落点推迟的毫秒（弹道飞行时间；近战 0）。
   */
  function hit(ev, stop) {
    const tgt = ev.target;
    if (ev.trapCard && ev.kind === 'thorns' && isPid(ev.src) && !isPid(tgt)) {
      const rec = recipeFor(host.cardDef(ev.trapCard), host.charOf(ev.src));
      if (rec?.hit.length) {
        const T = tierOf(rec), C = ctx({ T, theme: rec.theme, src: ev.src, ref: tgt, rnd: makeRng(hashStr(ev.trapCard + tgt)), over: vfx.look === 'v3' ? overFor(ev.trapCard) : null });
        vfx.cue({ type: 'land', ev, at: C.at, src: C.src, mz: C.mz, lead: 0, tier: T.key, theme: rec.theme, recipe: rec, last: true });
        run(C, rec.hit);
        if (stop > 0) vfx.freeze(stop);
        return 0;
      }
    }
    if (curE && ev.src === curE.eid && ev.kind === 'attack' && !vfx.muteAttacks) return enemyHit(ev, stop);
    if (!cur || ev.src !== cur.pid || ev.kind !== 'attack') {
      if (ev.cause === 'combo') return comboHit(ev, stop);
      if ((ev.cause === 'thermalShock' || ev.cause === 'melt') && (ev.hpLoss | 0) > 0 && !vfx.muteAttacks) {   // 冰火：冷热冲击 / 融化（冰蓝 + 橙红并置，不走通用爪痕）
        const melt = ev.cause === 'melt';
        const Ci = ctx({ T: melt ? TIER.uncommon : TIER.common, theme: 'ice', ref: tgt, rnd: makeRng(hashStr(ev.cause + tgt + (ev.hp | 0))),
          budget: { g: vfx.group(), cap: Math.round((melt ? TIER.uncommon : TIER.common).parts * vfx.q.k), lights: 1 } });
        vfx.cue({ type: 'iceFire', phase: ev.cause, ev, at: Ci.at, src: null, lead: 0, theme: 'ice' });
        MOTIFS.iceFireClash(Ci, { melt, n: ev.amount | 0 });
        if (stop > 0) vfx.freeze(stop);
        return 0;
      }
      if (ev.cause === 'burn' && (ev.hpLoss | 0) > 0 && !vfx.muteAttacks) {   // 灼烧结算：v3 走专属内燃上窜（burnTick3），v2 走小团火光（flameHit）
        const Cb = ctx({ T: TIER.common, theme: 'fire', ref: tgt, rnd: makeRng(hashStr('burn' + tgt + (ev.hp | 0))), over: vfx.look === 'v3' ? overFor(null) : null });
        ((Cb.over && Cb.over.burnTick) || MOTIFS.flameHit)(Cb, { size: 0.6, amount: ev.amount | 0 });
        if (stop > 0) vfx.freeze(stop);   // 导演时钟：特效和演员同一个顿帧
        return 0;
      }
      // 敌人出手 / 荆棘 / 直接伤害：通用命中
      const C = ctx({ T: TIER.common, theme: 'enemy', ref: tgt, src: isPid(ev.src) ? ev.src : null, rnd: makeRng(hashStr(String(tgt) + (ev.hit | 0))) });
      if (ev.kind === 'attack' && !isPid(ev.src)) {
        if ((ev.hpLoss | 0) > 0) MOTIFS.enemyHit(C, { heavy: (ev.amount | 0) >= 15, key: host.unitKey ? host.unitKey(ev.src) : null, from: pt(ev.src, 'chest') });
        else if ((ev.blocked | 0) > 0) MOTIFS.blockedHit(C);
      } else if ((ev.hpLoss | 0) > 0) MOTIFS.enemyHit(C, { heavy: false });
      if (stop > 0) vfx.freeze(stop);
      return 0;
    }
    const rec = cur.rec, T = cur.T;
    cur.hitN++;
    const shot = rec.travel.length > 0 || rec.launch.length > 0;
    const gun = rec.p.guns === 2 ? (cur.hitN + 1) % 2 : 0;
    const base = { T, theme: rec.theme, src: cur.pid, ref: tgt, rnd: cur.rnd, budget: cur.budget, hit: (ev.hit | 0) - 1, hits: ev.hits | 0, lead: 0, gun, over: cur.over };
    const C = ctx(base);
    // 弹道类：落点等子弹飞到（按枪口到目标的距离算飞行时长，0.07–0.16 秒）；近战 0
    const lead = shot ? flightOf(C.mz.x, C.mz.y, C.at.x, C.at.y) : 0;
    C.lead = lead; cur.lead = lead;
    vfx.cue({ type: 'hit', ev, at: C.at, src: C.src, mz: C.mz, lead, tier: T.key || null, theme: rec.theme, recipe: rec });
    const first = cur.hitN === 1;
    // 武器上（命中帧）：枪口焰、弹壳、转轮；弹道
    run(C, rec.launch);
    run(C, rec.travel);
    if (!cur.aoeDone && rec.aoe.length) { cur.aoeDone = true; run(C, rec.aoe); }
    const last = (ev.hit | 0) >= (ev.hits | 0) || !(ev.hits > 1);
    const sh = cur.shatter && cur.shatter[tgt];
    if (sh) delete cur.shatter[tgt];
    later(lead, () => {
      vfx.cue({ type: 'land', ev, at: C.at, src: C.src, mz: C.mz, lead, tier: T.key || null, theme: rec.theme, recipe: rec, last });
      run(C, rec.hit);
      if (sh && !vfx.muteAttacks) ((C.over && C.over.iceShatter) || MOTIFS.iceShatter)(C, { n: sh });   // 碎冰：收割冻伤的那一段，碎冰从目标身上炸开
      if (last) {
        run(C, rec.final);
        rareExtras(C, C.at, false);
      }
      if (stop > 0) vfx.freeze(stop);
    });
    void first;
    return Math.round(lead * 1000);
  }

  /** 合体技（damage{cause: 'combo'}，切入演出之后的那一下）：两人的识别色星辉从两人胸口沿相反弧线汇向首领 → 双色冲击星 + 两道一笔环 + 星屑迸散，
   *  按稀有档的最强一档收尾（冲击帧 + 推镜 + 暗场 + 震屏 2 档 + 特效慢放）。不新增母题名（音效母题表按名字对），用 duo / duoBurst 组合。 */
  function comboHit(ev, stop) {
    combo = null;
    if (vfx.muteAttacks) return 0;
    const T = TIER.rare, by = ev.by && ev.by.length ? ev.by : host.allies();
    const C = ctx({ T, theme: 'duo', src: by[0] || 'p1', ref: ev.target, rnd: makeRng(hashStr('combo' + ev.target)), budget: { g: vfx.group(), cap: Math.round(T.parts * 1.3 * vfx.q.k), lights: 2 } });
    const kind = ev.comboKind || lastKind || 'duo';   // v1.8：种类用 comboFire 记下的（damage 的 kind 字段是 attack / direct，不是合体技种类）
    lastKind = null;
    vfx.cue({ type: 'combo', phase: 'hit', ev, at: C.at, src: C.src, lead: COMBO.fly, kind });
    if (kind === 'lock') MOTIFS.comboHitLock(C);
    else if (kind === 'rimeSeal') MOTIFS.comboHitLock(C, ICE_LOCK);   // 霜封：凛偏色的锁缚，链与环换成冰色
    else if (kind === 'burst') MOTIFS.comboHitBurst(C);
    else if (kind === 'iceFire') MOTIFS.comboHitIceFire(C);   // 冰火交织：冰与火两股螺旋交缠着钻进首领 → 对冲
    else MOTIFS.comboCross(C, { dur: COMBO.fly });
    later(COMBO.fly, () => {
      vfx.cue({ type: 'combo', phase: 'land', ev, at: C.at, src: C.src, lead: COMBO.fly, kind });
      if (kind !== 'lock' && kind !== 'burst' && kind !== 'iceFire' && kind !== 'rimeSeal') MOTIFS.comboBurst(C);
      const pal = vfx.palette, x = C.at.x, y = C.at.y, ice = pal.ice2 || pal.star2;
      const cA = kind === 'lock' ? pal.p1 : kind === 'burst' ? pal.fire2 : kind === 'iceFire' || kind === 'rimeSeal' ? ice : pal.p1;
      const cB = kind === 'lock' ? pal.star2 : kind === 'burst' ? pal.fire3 : kind === 'iceFire' ? pal.fire2 : kind === 'rimeSeal' ? (pal.ice1 || pal.star1) : pal.p2;
      vfx.impactFrame({ x, y, row: kind === 'burst' ? R.fire : kind === 'iceFire' || kind === 'rimeSeal' ? R.iceLt : R.star, row2: R.ink, th: 0.74, a: COMBO.impact });
      vfx.screen({ flash: { x, y, r: 520, k: COMBO.flash, c: mixc(cA, cB, 0.5), dur: COMBO.ms / 1000 }, streak: { x, y, k: COMBO.streak, c: mixc(cA, cB, 0.5), dur: COMBO.ms * 0.8 / 1000 },
        dim: { k: COMBO.dim, dur: COMBO.ms / 1000 }, zoom: { x, y, k: COMBO.zoom, dur: COMBO.zoomMs / 1000, hold: 0.32 } });
      vfx.slow(COMBO.slow, COMBO.slowMs / 1000);
      if (host.shake) host.shake(COMBO.shake);
      C.light(x - 30, y, cA, 1.7, 380, 560);   // 两盏点光（双星 = 两人识别色；星锁 = 青 + 星辉蓝；焚星 = 橙 + 粉）：同时照两人和首领
      C.light(x + 30, y, cB, 1.7, 380, 560);
      if (stop > 0) vfx.freeze(stop);
      later(0.26, () => (kind === 'iceFire' ? MOTIFS.comboAfterIceFire(C) : MOTIFS.comboAfter(C)));
    });
    return Math.round(COMBO.fly * 1000);
  }
  const ICE_LOCK = Object.freeze({ rowA: R.ice, rowB: R.iceLt, link: 'icicle' });
  /** 合体技预兆（comboFire，切入播完之后）：两人武器同时起反应 + 脚下识别色刻环 + 两色星辉往首领汇；记下"合体技进行中"（护盾碎裂认它）。 */
  let combo = null, lastKind = null, v18 = false;
  function comboTell(ev) {
    combo = { eid: ev.eid, broke: false };
    lastKind = ev.kind || 'duo';
    if (ev.kind) v18 = true;   // v1.8：comboFire 带 kind = 有星障 / 破防（清格挡在合体伤害、guardBreak 之前，不能等第一次 guardBreak 才认）
    if (vfx.muteAttacks) return;
    const by = ev.by && ev.by.length ? ev.by : host.allies();
    const C = ctx({ T: TIER.rare, theme: 'duo', src: by[0] || 'p1', ref: ev.eid, rnd: makeRng(hashStr('comboTell' + ev.eid)), budget: { g: vfx.group(), cap: Math.round(TIER.rare.parts * vfx.q.k), lights: 1 } });
    vfx.cue({ type: 'combo', phase: 'tell', ev, at: C.at, src: C.src, lead: 0, kind: lastKind });
    if (lastKind === 'lock') MOTIFS.comboTellLock(C);
    else if (lastKind === 'rimeSeal') MOTIFS.comboTellLock(C, ICE_LOCK);
    else if (lastKind === 'iceFire') MOTIFS.comboTellIceFire(C);
    else if (lastKind === 'burst') MOTIFS.comboTellBurst(C);
    else MOTIFS.comboTell(C);
    if (vfx.rim) { for (const p of by) vfx.rim(p, 1); }
  }
  /** v1.8 星露 itemUse {pid, slot, id, target, ally}：按效果分 5 套（滋养 / 护佑 / 助势 / 投敌 / 同享）。喝自己的 = 从手边升到胸口；投给搭档 / 敌人 = 露滴沿弧线飞过去。
   *  返回落点推迟的毫秒（fx 用它当这一拍的节拍，随后的回复 / 格挡 / 状态跳字等露滴到了才出）。 */
  function itemUse(ev) {
    const it = ev && ITEMS[ev.id];
    if (!it || !ev.pid || vfx.muteAttacks) return 0;
    const fx = it.fx, big = !!ev.ally, foes = host.foes ? host.foes() : [];
    const cat = fx.heal ? 'heal' : fx.block ? 'guard' : (fx.draw || fx.energy || fx.load) && it.target !== 'both' ? 'boost' : it.target === 'enemy' ? 'splash' : 'share';
    const ref = it.target === 'board' ? foes[0] || null : it.target === 'both' ? ev.pid : ev.target || ev.pid;
    const C = ctx({ T: TIER.uncommon, theme: it.target === 'enemy' ? 'neutral' : 'duo', src: ev.pid, ref, rnd: makeRng(hashStr('dew' + ev.id + ev.pid + (ev.slot | 0))), budget: { g: vfx.group(), cap: Math.round(TIER.uncommon.parts * vfx.q.k), lights: 1 },
      markCol: vfx.palette[ev.pid], markKey: ev.pid });
    const hand = pt(ev.pid, 'hand') || { x: C.src.x + 30 * C.face, y: C.src.y + 20 };
    const self = it.target === 'ally' && ref === ev.pid;
    const row = cat === 'heal' ? R.thread : cat === 'guard' ? R.block : cat === 'boost' ? (fx.load ? R.fire : fx.energy ? R.gold : R.star)
      : cat === 'splash' ? (fx.mark ? C.markRow : fx.burn ? R.fire : fx.vuln ? R.vuln : R.weak) : R.thread;
    let dur = 0.3;
    if (self) { dur = 0.2; KIT.travel(C, hand.x, hand.y, C.src.x, C.src.y + 6, dur, { bulge: 20, head: { cell: 'tear', s: 11, row, align: true }, trail: { W: 3, row, tail: 0.5 } }); }
    else if (cat === 'share' && it.target === 'both') {
      const al = host.allies().map((r) => pt(r, 'chest')).filter(Boolean);
      const mid = al.length > 1 ? { x: (al[0].x + al[1].x) / 2, y: (al[0].y + al[1].y) / 2 + 10 } : { x: C.src.x + 60 * C.face, y: C.src.y };
      KIT.dewFly(C, hand.x, hand.y, mid.x, mid.y, 0.24, row, false); dur = 0.24;
      MOTIFS.dewShare(C, { delay: dur, mid });
      dur += 0.26;
    } else KIT.dewFly(C, hand.x, hand.y, C.at.x, C.at.y, dur, row, big);
    vfx.cue({ type: 'item', ev, at: C.at, src: C.src, lead: dur, cat, ally: big });
    if (cat === 'heal') MOTIFS.dewHeal(C, { big, delay: dur });
    else if (cat === 'guard') MOTIFS.dewGuard(C, { big, delay: dur });
    else if (cat === 'boost') MOTIFS.dewBoost(C, { big, delay: dur, row, cell: fx.load ? 'bullet' : 'glint' });
    else if (cat === 'splash') MOTIFS.dewSplash(C, { delay: dur, row, kind: fx.mark ? 'mark' : fx.burn ? 'burn' : fx.vuln ? 'vuln' : 'weak' });
    else if (it.target === 'board') MOTIFS.dewShare(C, { delay: dur, board: true });
    if (big && vfx.rim && ref && isPid(ref)) later(dur, () => vfx.rim(ref, 1));   // 投给搭档：搭档剪影描边亮一下
    return Math.round(dur * 1000);
  }
  /** 蓄力被打断（intentBroken {eid} / 星锁 guardBreak {daze}）：蓄力光被打散 + 震 2 档；出手轮被打断大一号。 */
  function chargeBreak(ev) {
    if (!ev || !ev.eid || vfx.muteAttacks) return;
    const info = vfx.chargeOf ? vfx.chargeOf(ev.eid) : null;
    const C = bossCtx(ev.eid, 'chgBreak', TIER.uncommon);
    vfx.cue({ type: 'break', phase: 'charge', ev, at: C.at, src: C.src, lead: 0 });
    MOTIFS.chargeBreak(C, { final: !info || !!info.final });
    if (ev.to === 'daze') MOTIFS.dazeBurst(C, { delay: 0.24 });   // v1.8 打断口径统一：结果 = 失衡（这一招作废）
    C.light(C.at.x, C.at.y, vfx.palette.foeWarn || vfx.palette.hit, 1.1, 260, 320);
    if (host.shake) host.shake(2);
  }
  function thornsHit(ev) {
    if (vfx.muteAttacks) return;
    const C = ctx({ T: TIER.common, theme: 'star', src: ev.pid, ref: ev.eid, rnd: makeRng(hashStr('thorns' + ev.pid + ev.eid)) });
    MOTIFS.thornRing(C);
  }

  /** v1.8 迎击 intercept { pid, eid, dmg }：菲尔的焰弹与敌人来袭的攻击在半路对撞。返回对撞点（fx 把"迎击 −N"跳在这里）。 */
  function intercept(ev) {
    if (!ev || !ev.pid || !ev.eid || vfx.muteAttacks) return null;
    const C = ctx({ T: TIER.uncommon, theme: 'fire', src: ev.pid, ref: ev.eid, rnd: makeRng(hashStr('icpt' + ev.eid + ev.pid)), budget: { g: vfx.group(), cap: Math.round(TIER.uncommon.parts * vfx.q.k), lights: 1 } });
    vfx.cue({ type: 'intercept', ev, at: C.at, src: C.src, mz: C.mz, lead: 0.1 });
    const P = MOTIFS.interceptClash(C);
    later(0.1, () => C.light(P.x, P.y, vfx.palette.fire2 || C.th.glow, 0.9, 220, 260));
    return P;
  }

  /* —— v1.8 首领星障 / 破防 / 失衡（事件名：主数值岗 2026-11-22）—— */
  function bossCtx(eid, salt, T) { return ctx({ T: T || TIER.rare, theme: 'duo', src: 'p1', ref: eid, rnd: makeRng(hashStr(salt + eid)), budget: { g: vfx.group(), cap: Math.round(TIER.rare.parts * vfx.q.k), lights: 1 } }); }
  /** guardBreak { eid, kind: duo | lock | burst, vuln, weak, daze }：合体技击碎星障 = 破防那一下。 */
  function guardBreak(ev) {
    v18 = true;
    if (!ev || !ev.eid || vfx.muteAttacks) return;
    const C = bossCtx(ev.eid, 'guard');
    vfx.cue({ type: 'break', phase: 'guard', ev, at: C.at, src: C.src, lead: 0, kind: ev.kind });
    MOTIFS.guardBreak(C, { kind: ev.kind, vuln: !!ev.vuln, weak: !!ev.weak, daze: !!ev.daze });
    if (ev.daze && vfx.chargeOf && vfx.chargeOf(ev.eid)) MOTIFS.chargeBreak(C, { final: true });   // 星锁打断了正在蓄的招：蓄力光一起被打散
    C.light(C.at.x, C.at.y, vfx.palette.foeVoid || vfx.palette.block, 1.4, 320, 400);
    if (host.shake) host.shake(2);
    if (combo && combo.eid === ev.eid) combo.broke = true;
  }
  /** ward { eid, value, cause: open | form | hold }：星障展开 / 被连星削弱 / 攒着时重聚（外壳的常驻部分由 setUnit 的 ward % 画）。 */
  function ward(ev) {
    if (!ev || !ev.eid || vfx.muteAttacks) return;
    const C = bossCtx(ev.eid, 'ward' + ev.cause, TIER.uncommon);
    vfx.cue({ type: 'ward', phase: ev.cause || 'open', ev, at: C.at, src: C.src, lead: 0 });
    if (ev.cause === 'form') MOTIFS.wardChip(C);
    else MOTIFS.wardUp(C, { small: ev.cause === 'hold' });
  }
  /** dazed { eid, move }：首领被星锁打断、本回合失衡。 */
  function dazed(ev) {
    if (!ev || !ev.eid || vfx.muteAttacks) return;
    const C = bossCtx(ev.eid, 'daze', TIER.uncommon);
    vfx.cue({ type: 'daze', phase: 'daze', ev, at: C.at, src: C.src, lead: 0 });
    MOTIFS.dazeBurst(C);
  }

  /** 首领破防（合体技清格挡 / 护盾被打穿 / 以后数值岗的破绽事件）：护盾碎裂 → 破绽标记。kind = 'shield'（合体技、完整版）| 'pierce'（普通攻击打穿格挡，小号）| 'expose'（只亮破绽）。 */
  function bossBreak(o) {
    if (!o || !o.eid || vfx.muteAttacks) return;
    const big = o.kind !== 'pierce';
    const C = ctx({ T: big ? TIER.rare : TIER.uncommon, theme: 'duo', src: 'p1', ref: o.eid, rnd: makeRng(hashStr('break' + o.eid + (o.kind || ''))), budget: { g: vfx.group(), cap: Math.round(TIER.rare.parts * vfx.q.k), lights: 1 } });
    vfx.cue({ type: 'break', phase: o.kind || 'shield', ev: o, at: C.at, src: C.src, lead: 0 });
    if (o.kind !== 'expose') {
      MOTIFS.shieldBreak(C, { small: !big });
      C.light(C.at.x, C.at.y, vfx.palette.block, big ? 1.3 : 0.8, 300, 360);
      if (big && host.shake) host.shake(2);
    }
    if (big) MOTIFS.exposeMark(C, { delay: o.kind === 'expose' ? 0 : 0.3 });
    if (combo && combo.eid === o.eid) combo.broke = true;
  }

  /** 引爆（DETONATE）：星痕先收后炸；样式按正在结算的牌（火 / 双色交错），否则碎芒。 */
  /** 引爆：side = 'coop' 配合引爆（引爆搭档的星痕，两色）| 'self' 自爆（引爆自己的星痕，单色、小一圈）；缺省按 director.detSide(ev)。 */
  function detonate(ev, side) {
    side = side || detSide(ev);
    const co = side === 'coop';
    const own = cur && cur.pid === ev.by ? cur : null;
    const rec = own ? own.rec : null, T = own ? own.T : TIER.common;
    const style = rec && rec.det.length ? rec.det[0].m : 'shatter';
    const pal = vfx.palette, k2 = co ? (ev.by && ev.by !== ev.color ? ev.by : other(ev.color)) : null;   // 第二色 = 引爆者色（只配合引爆有）
    // 引爆走独立预算组：避免配合引爆（15–19 个精灵）占满普通攻击牌的预算（如双枪点射 cap 48 / mid 34 / low 22），导致随后多段命中的 v3 hit3 火舌 / 冲击环被偶发裁掉
    const detBudget = { g: vfx.group(), cap: Math.round(T.parts * vfx.q.k), lights: Math.max(1, T.lights) };
    const C = ctx({ T, theme: rec ? rec.theme : 'neutral', src: ev.by, ref: ev.target, rnd: own ? own.rnd : makeRng(hashStr('det' + ev.target)), budget: detBudget,
      markCol: pal[ev.color] || pal.hit, markCol2: k2 ? pal[k2] : null, markKey: ev.color, markKey2: k2 });
    vfx.cue({ type: 'det', ev, at: C.at, src: C.src, mz: C.mz, lead: 0, tier: T.key || null, theme: rec ? rec.theme : 'neutral', recipe: rec, style, side });
    if (vfx.muteAttacks) return;
    MOTIFS.detonate(C, { layers: ev.layers, style, side });
    if (co) { C.baseLight(C.at.x - 24, C.at.y, C.markCol, 1.6, 340, 400); if (C.markCol2) C.baseLight(C.at.x + 24, C.at.y, C.markCol2, 1.4, 400, 460); }
    else C.baseLight(C.at.x, C.at.y, C.markCol, 1.0, 260, 320);
  }
  /** 紧跟引爆的那段伤害（fx/index 按 director.detHitOf 认出来）：配合引爆在落点加两色十字星芒；自爆不加（跳字 / 命中档由 fx/index、stage 处理）。 */
  function detHit(ev, side, leadMs) {
    if (side !== 'coop' || vfx.muteAttacks || !ev || !ev.target || !((ev.hpLoss | 0) > 0)) return;
    const c2 = isPid(ev.src) ? ev.src : 'p1', c1 = other(c2), pal = vfx.palette;
    const C = ctx({ T: TIER.common, theme: 'duo', src: ev.src, ref: ev.target, rnd: makeRng(hashStr('dh' + ev.target + (ev.hit | 0))), markCol: pal[c1], markCol2: pal[c2], markKey: c1, markKey2: c2 });
    vfx.cue({ type: 'det', phase: 'hit', ev, at: C.at, src: C.src, lead: (leadMs || 0) / 1000, side });
    later((leadMs || 0) / 1000, () => MOTIFS.detHitCoop(C));
  }

  /** 星痕（MARK）：出牌刻印 = 飞入 / 星落 / 倍增；星魂之助 = 从星魂飞来；回响 = 飞向搭档；消耗 / 衰减不演。 */
  function mark(ev) {
    const pal = vfx.palette, col = pal[ev.color] || pal.hit;
    if (ev.cause === 'card') {
      if (!(ev.delta > 0)) return;
      const own = cur && (cur.pid === ev.by || !ev.by) ? cur : null;
      const style = own && own.rec.mark.length ? own.rec.mark[0].m : 'fly';
      const C = ctx({ T: own ? own.T : TIER.common, theme: own ? own.rec.theme : 'neutral', src: ev.by || (own && own.pid), ref: ev.target, rnd: own ? own.rnd : makeRng(7), budget: own ? own.budget : null, markCol: col, markKey: ev.color });
      const shotLead = own && (own.rec.travel.length || own.rec.launch.length) ? (own.lead != null ? own.lead : host.lead != null ? host.lead : 0.06) : 0;
      if (vfx.muteAttacks) return;
      later(shotLead, () => {
        if (style === 'fall') MOTIFS.markFall(C, { delta: ev.delta });
        else if (style === 'multiply') MOTIFS.markMultiply(C, { delta: ev.delta });
        else MOTIFS.markFly(C, { delta: ev.delta });
        C.baseLight(C.at.x, C.at.y, col, 0.5, 170, 220);
      });
    } else if (ev.cause === 'soul') {
      const C = ctx({ T: TIER.common, theme: 'neutral', src: ev.by, ref: ev.target, markCol: col, markKey: ev.color, rnd: makeRng(11) });
      MOTIFS.markFly(C, { delta: 1 });
    } else if (ev.cause === 'echo' && !ev.lethal) {
      const to = pt(other(ev.by), 'chest');
      const C = ctx({ T: TIER.common, theme: 'neutral', ref: ev.target, markCol: col, markKey: ev.color, rnd: makeRng(13) });
      MOTIFS.echo(C, { to });
    }
  }

  /** 格挡（BLOCK）：本卡给的格挡按配方样式（护盾 / 光环 / 双人盾）；伏星 / 星魂 / 被动给的走护盾普通档。 */
  function block(ev) {
    if (!(ev.delta > 0) || vfx.muteAttacks) return;
    if (curE && ev.target === curE.eid && curE.rec.self.some((x) => x.m === 'guard')) return;   // 本招自己的护甲母题已经演了（色系六角框）
    const own = cur && ev.cause === 'card' && ev.src === cur.pid ? cur : null;
    const style = own && own.rec.block.length ? own.rec.block[0].m : 'shield';
    const fn = style === 'halo' ? MOTIFS.halo : style === 'duoShield' ? MOTIFS.duoShield : MOTIFS.shield;
    const C = ctx({ T: own ? own.T : TIER.common, theme: own ? own.rec.theme : 'neutral', src: isPid(ev.src) ? ev.src : null, ref: ev.target, rnd: own ? own.rnd : makeRng(17), budget: own ? own.budget : null });
    C.at = pt(ev.target, 'chest') || C.at;
    fn(C, { fromMate: isPid(ev.src) && ev.src !== ev.target, face: host.face(ev.target) });
  }

  /** 状态（STATUS）：灼烧层数涨 = 引燃（边缘火窜高 + 火舌圈）；易伤 / 虚弱 / 力量 = 附上那一下。 */
  function status(ev) {
    iceStatus(ev);
    if (!(ev.delta > 0)) return;
    const own = cur && (!ev.src || ev.src === cur.pid) ? cur : null;
    if (ev.key === 'burn') {
      vfx.ignite(ev.target);
      const C = ctx({ T: own ? own.T : TIER.common, theme: 'fire', src: own ? own.pid : null, ref: ev.target, rnd: own ? own.rnd : makeRng(19), budget: own ? own.budget : null, over: vfx.look === 'v3' ? ((own && own.over) || overFor(null)) : null });
      C.at = pt(ev.target, 'chest') || C.at;
      const lead = own && (own.rec.travel.length || own.rec.launch.length) ? (own.lead != null ? own.lead : host.lead != null ? host.lead : 0.06) : 0;
      if (!vfx.muteAttacks) later(lead, () => ((C.over && C.over.ignite) || MOTIFS.ignite)(C, {}));
      return;
    }
    if (ev.key === 'vuln' || ev.key === 'weak' || ev.key === 'weakNext' || ev.key === 'str') {
      const C = ctx({ T: TIER.common, theme: 'neutral', ref: ev.target, rnd: makeRng(23) });
      C.at = pt(ev.target, 'chest') || C.at;
      if (!vfx.muteAttacks) MOTIFS.statusPop(C, { key: ev.key });
    }
  }
  /** 凛的冰系状态（特效美术 2026-11-23）：冻伤 / 冻结 / 霜铠附上那一下（常驻部分由 setUnit 画）；冻伤被本张牌收割（碎冰）记下，等这张牌落在该目标的那一段命中时炸开。 */
  function iceStatus(ev) {
    if (ev.key === 'frost' && ev.delta < 0) {
      const def = cur && host.cardDef(cur.id);
      if (def && def.shatter && (!ev.src || ev.src === cur.pid)) { cur.shatter = cur.shatter || {}; cur.shatter[ev.target] = (cur.shatter[ev.target] || 0) - ev.delta; }
      return;
    }
    if (!(ev.delta > 0) || vfx.muteAttacks) return;
    if (ev.key !== 'frost' && ev.key !== 'frozen' && ev.key !== 'armor') return;
    const own = cur && (!ev.src || ev.src === cur.pid) ? cur : null;
    const C = ctx({ T: TIER.common, theme: 'ice', ref: ev.target, rnd: makeRng(hashStr('ice' + ev.key + ev.target + (ev.value | 0))), over: vfx.look === 'v3' ? overFor(own ? own.id : null) : null });
    C.at = pt(ev.target, 'chest') || C.at;
    const lead = own && (own.rec.travel.length || own.rec.launch.length) ? (own.lead || 0) : 0;
    later(lead, () => ((C.over && C.over.statusPop) || MOTIFS.statusPop)(C, { key: ev.key, n: ev.delta }));
  }

  /** 伏星翻开（TRAP_FLIP）：封印碎开（盖牌人色）+ 配方里的追加母题；按这张伏星牌的品级。 */
  function trapFlip(ev) {
    const def = host.cardDef(ev.id);
    const rec = recipeFor(def || { id: ev.id, type: 'trap', rarity: 'common', char: 'colorless' }, host.charOf(ev.by));
    const T = tierOf(rec), pal = vfx.palette;
    const slot = pt(ev.owner + '#t' + ev.slot, 'chest');
    const C = ctx({ T, theme: rec.theme, src: ev.by, ref: ev.owner, slot, markCol: pal[ev.by] || pal.hit, markKey: ev.by, rnd: makeRng(hashStr('flip' + ev.id + ev.slot)), budget: { g: vfx.group(), cap: Math.round(T.parts * vfx.q.k), lights: T.lights }, over: vfx.look === 'v3' ? overFor(ev.id) : null });
    C.at = pt(ev.owner, 'chest') || C.at;
    C.foe = ev.src && !isPid(ev.src) ? pt(ev.src, 'hit') || pt(ev.src, 'chest') : null;   // 触发伏星的敌人（进攻向伏星朝它回敬）
    const list = rec.flip.length ? rec.flip : [{ m: 'trapFlip', min: 0, a: {} }];
    vfx.cue({ type: 'flip', ev, at: C.at, src: C.src, mz: C.mz, lead: 0, tier: T.key || null, theme: rec.theme, recipe: rec, slot, foe: C.foe });
    run(C, list);
  }

  function simple(kind, ref, by) {
    if (vfx.muteAttacks) return;
    const pal = vfx.palette;
    const C = ctx({ T: TIER.common, theme: 'neutral', ref, rnd: makeRng(hashStr(kind + ref)), markCol: pal[ref] || pal.hit, markKey: ref });
    C.at = pt(ref, 'chest') || C.at;
    if (kind === 'revive' && by) C.markCol = pal[ref] || pal.hit;
    MOTIFS[kind](C, {});
  }

  /** 本段（收尾段）顿帧下限（ms）：稀有卡收尾段至少导演 3 档；只在掉血时（全挡住不顿帧）。 */
  function stopFloor(ev) {
    if (ev && ev.cause === 'combo' && (ev.hpLoss | 0) > 0) return COMBO.stop;   // 合体技：顿帧比导演 3 档（120）再长一档
    if (curE && ev && ev.src === curE.eid && ev.kind === 'attack' && curE.rec.p.ult && (ev.hpLoss | 0) > 0 && host.hitStop) {   // 敌人大招：第一个被打的人、最后一段，导演 3 档
      if ((ev.hit | 0) < (ev.hits | 0) && ev.hits > 1) return 0;
      if (curE.ultTgt == null) curE.ultTgt = ev.target;
      return ev.target === curE.ultTgt ? host.hitStop(3) | 0 : 0;
    }
    if (!cur || !ev || ev.src !== cur.pid || ev.kind !== 'attack' || !((ev.hpLoss | 0) > 0)) return 0;
    const last = (ev.hit | 0) >= (ev.hits | 0) || !(ev.hits > 1);
    const st = cur.T.stop || (cur.T.hl && cur.rec.p.hl != null ? cur.T.hl.stop : 0);   // 罕见攻击的高光拍：收尾段顿帧 2 档
    if (!last || !st || !host.hitStop) return 0;
    return host.hitStop(st) | 0;
  }

  return {
    cardStart, cardEnd, hit, detonate, detHit, thornsHit, intercept, chargeBreak, itemUse, mark, block, status, trapFlip, stopFloor, enemyAct, enemyEnd, reveal, comboTell, bossBreak, guardBreak, ward, dazed,
    /** 收到过 v1.8 的 guardBreak（之后合体技清格挡不再另放一遍护盾碎裂）。 */
    get v18() { return v18; },
    /** 合体技进行中（comboFire 之后、合体伤害之前）的首领 id：护盾碎裂只在这段里按完整版放。 */
    comboOn(eid) { return !!(combo && (!eid || combo.eid === eid)); },
    /** 测试 / 自检用：敌人母题上下文（vfx_edges / 小样逐招演）。 */
    _ectx: ectx, get currentFoe() { return curE; },
    /** 测试 / 自检用：建母题上下文（tools/vfx_edges.mjs 逐个母题渲染查矩形边）。 */
    _ctx: ctx,
    death: (ev) => simple('death', ev.target),
    down: (ev) => simple('down', ev.pid),
    revive: (ev) => simple('revive', ev.pid, ev.by),
    get current() { return cur; },
    clear() { cur = null; curE = null; combo = null; lastKind = null; },
  };
}
