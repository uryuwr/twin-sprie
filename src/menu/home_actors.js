/* 主页人物 = 游戏同一套骨骼演员（主页人物 v2，美术策划 2026-11-21；制作人："加点动效 / 脚要踩在台上 / 台面要和星盘仪搭"）。
 * 不建第二个渲染器、不起循环：借用全局舞台托管的那一个演员渲染器（src/actors/renderer.js，host = 全局舞台），
 *   演员层在 home 场景也画（stage.js actorHost.attach 的缺省 scenes 含 'home'），帧跟舞台的循环走（home 场景 fpsMax 30、计时器排槽；
 *   省电 = 渲染器 idleMode 'still' 静止；页面隐藏舞台自停）。
 * 进主页：把渲染器里别的演员（战斗角色）先藏起来 → setActive(true) → 生成两位（ref home_p1 / home_p2，就绪前 α 0）→
 *   **按实际包围盒排版**（制作人：菲尔的枪管被星盘仪挡住）：以几乎看不见的 α 画二十帧，由全局舞台读实际不透明轮廓（含武器 / 马尾 / 剑尖）
 *   与菲尔枪口锚点 muzzle，要求离星盘仪外圈 ≥ 24px；不够就整组（人 + 台面）往左移，左边贴到屏边还不够再整组缩小（≥ 0.8）。
 *   锚点和包围盒都是现量的：换 rig（菲尔 v4 等）自动适配。→ 一次性上台：从台面上方 26px 落下 + 淡入；之后回主页只淡入。
 * 悬停：露缇亚看向镜头前方（glance）；菲尔看向镜头 + 眯眼笑（blink 表情；不抬枪，免得枪口伸向星盘仪）。点击无副作用。
 * 离开主页（app.js 调界面的 leave）：销毁两位、还原别的演员的可见性与渲染器的 active。 */
import { getActorRenderer } from '../actors/index.js';
import { CHIBI } from '../battle/layout.js';
import { getGlobalStage } from '../render/stage.js';

/** 基准排版（设计坐标）：台面 = 织星台碎片 [中心 x, 中心 y, 半径 x, 半径 y]；人 = 相对台面中心的脚底偏移与缩放。
 *  露缇亚在前（左），菲尔在后（右、略小）——菲尔的长双马尾垂到脚踝，放前面会盖住露缇亚的腿，读成"腿和裙摆脱节"。 */
export const HOME_BASE = Object.freeze({
  stand: Object.freeze([200, 830, 188, 36]),
  p1: Object.freeze({ id: 'lutia', dx: -62, dy: 16, s: 1.06 }),
  p2: Object.freeze({ id: 'gunner', dx: 62, dy: -16, s: 1.0 }),
});
export const HOME_DIAL_GAP = 24;   // 人物包围盒离星盘仪外圈的最小空隙（设计像素）
/** 空隙按什么量：'box' = 实际不透明轮廓的轴对齐包围盒（含枪口 / 剑尖 / 马尾；协调口径"包围盒不相交"，偏保守、人会小一点）；
 *  'shape' = 逐行真实剪影（包围盒的空角不算，人能大一些）。改这里即可切换（待确认清单）。 */
export const HOME_GAP_MODE = 'shape';   // 程序演员岗 2026-11-21（主页岗约定：缩放 < 0.92 时改按剪影）：菲尔 v4 按包围盒只能缩到 0.85，按剪影见 dev/演员接入说明_v1.md「菲尔 v4」
const EDGE = 8;                    // 整组往左移时，包围盒离屏幕左边至少留的距离

/** 排版 L = { gx, gy, k }（台面中心 + 整组缩放）→ 各量。 */
export const spotOf = (p, L) => { const B = HOME_BASE[p]; return { x: L.gx + B.dx * L.k, y: L.gy + B.dy * L.k, s: B.s * L.k }; };
export const standOf = (L) => [L.gx, L.gy, HOME_BASE.stand[2] * L.k, HOME_BASE.stand[3] * L.k];
export const feetOf = (L) => { const a = spotOf('p1', L), b = spotOf('p2', L); return [a.x, a.y, b.x, b.y]; };
export const HOME_L0 = Object.freeze({ gx: HOME_BASE.stand[0], gy: HOME_BASE.stand[1], k: 1 });

let cur = null;   // 当前这一次进主页的状态（同一时刻只有一份）

/**
 * 进主页。返回 Promise<boolean>（false = 没有托管渲染器 / 加载失败：主页只有台面）。
 * @param {object} o  { intro: 'full' | 'fade', win, dial: { x, y, r }（星盘仪外圈）, onLayout(L)（排好后回调：台面 / 脚底 / 热区跟着走） }
 */
export function enterHomeCast(o) {
  o = o || {};
  const r = getActorRenderer();
  if (!r || !r.hosted || !r.ok) return Promise.resolve(false);
  if (cur) return cur.ready;
  const st = { r, mine: {}, hid: [], gen: 0, ready: null, off: false, L: HOME_L0 };
  cur = st;
  for (const a of r.actors) if (a._visible && a._visible()) { a.setVisible(false); st.hid.push(a); }
  r.setActive(true);
  const spawn = (p) => r.loadActor(HOME_BASE[p].id, { ref: 'home_' + p, kind: 'hero' }).then((a) => {
    if (st.off) { a.destroy(); return null; }
    st.mine[p] = a; put(a, spotOf(p, HOME_L0)); a.setAlpha(0); return a;   // 就绪前不露面
  });
  const win = o.win || globalThis;
  st.ready = Promise.all([spawn('p1'), spawn('p2')]).then((list) => {
    if (st.off || list.some((a) => !a)) return false;
    r.setActive(true);   // 启动时战斗演员的可见性同步可能晚到一步把渲染器停掉（cast.js 在 home 场景下不再停，这里再兜一次）
    return measure(st, win).then((M) => {
      if (st.off) return false;
      const L = M ? solve(M, o.dial) : HOME_L0;
      st.L = L;
      for (const p of ['p1', 'p2']) put(st.mine[p], spotOf(p, L));
      globalThis.__homeLayout = { L, dial: o.dial || null, gap: M ? gapOf(M, L, o.dial) : null, boxes: M ? M.boxes : null, muzzle: M ? M.muzzle : null, tight: !!(M && M.tight), ready: false };
      if (typeof o.onLayout === 'function') { try { o.onLayout(L); } catch (e) { /* 页面已换 */ } }
      intro(st, win, o.intro === 'full' ? 'full' : 'fade');
      return true;
    });
  }, (e) => { if (Array.isArray(globalThis.__errors)) globalThis.__errors.push('[home] 演员加载失败：' + (e && e.message)); leaveHomeCast(); return false; });
  return st.ready;
}
function put(a, s) { a.place({ x: s.x, y: s.y, s: s.s, face: 1, figH: CHIBI.figH }); }

/** 量包围盒：以 α 0.02（几乎看不见）画约 0.7 秒（待机循环里的二十个时刻）；每帧请全局舞台从 scratch 读一次实际不透明轮廓
 *  （stage.measureActor：只读这半秒，平时零开销），取每人轮廓并集（设计坐标）+ 菲尔枪口锚点。没有 measureActor 时退回网格包围盒（偏保守）。 */
function measure(st, win) {
  const r = st.r, V = r.view, B = new Float32Array(4), gs = getGlobalStage();
  const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(() => f(Date.now()), 16);
  const boxes = { p1: [Infinity, Infinity, -Infinity, -Infinity], p2: [Infinity, Infinity, -Infinity, -Infinity] };
  const grow = (p, d) => { if (!d) return; const bx = boxes[p], x0 = d[0] / V.pk + V.rx, y0 = d[1] / V.pk + V.ry, x1 = d[2] / V.pk + V.rx, y1 = d[3] / V.pk + V.ry; if (x0 < bx[0]) bx[0] = x0; if (y0 < bx[1]) bx[1] = y0; if (x1 > bx[2]) bx[2] = x1; if (y1 > bx[3]) bx[3] = y1; };
  const tight = !!(gs && typeof gs.measureActor === 'function');
  const rows = { p1: new Map(), p2: new Map() };     // 剪影：设计 y（取整）→ [xMin, xMax]，多帧并集
  const growRows = (p, R) => { if (!R) return; const m = rows[p]; for (const [y, a0, a1] of R) { const yy = Math.round(y / V.pk + V.ry), x0 = a0 / V.pk + V.rx, x1 = a1 / V.pk + V.rx, e = m.get(yy); if (!e) m.set(yy, [x0, x1]); else { if (x0 < e[0]) e[0] = x0; if (x1 > e[1]) e[1] = x1; } } };
  let muzzle = null, n = 0;
  const mz = { x: 0, y: 0 };
  for (const p of ['p1', 'p2']) st.mine[p].setAlpha(0.02);
  return new Promise((done) => {
    const tick = () => {
      if (st.off) { done(null); return; }
      for (const p of ['p1', 'p2']) {
        const a = st.mine[p];
        if (tight) gs.measureActor(a, (d, R) => { grow(p, d); growRows(p, R); });
        else { a._box(B); if (B[2] > B[0] && B[3] > B[1] && isFinite(B[0])) grow(p, [B[0], B[1], B[2], B[3]]); }
      }
      const g = st.mine.p2;
      if (g.getAnchor && g.getAnchor('muzzle', mz)) { if (!muzzle || mz.x > muzzle[0]) muzzle = [mz.x, mz.y]; }
      n++;
      if (n >= 20) {
        const ok = isFinite(boxes.p1[0]) && isFinite(boxes.p2[0]);
        done(ok ? { boxes, muzzle, tight, rows: tight ? { p1: [...rows.p1].map(([y, e]) => [y, e[0], e[1]]), p2: [...rows.p2].map(([y, e]) => [y, e[0], e[1]]) } : null } : null);
        return;
      }
      r.redraw();
      setTimeout(() => raf(tick), 34);   // 约每个舞台帧量一次（舞台在主页 30fps）
    };
    r.redraw();
    raf(tick);
  });
}
/** 排版 L 下，人物（在 L0 量的）与枪口离星盘仪外圈的最小空隙：HOME_GAP_MODE 'box' = 实际轮廓的包围盒；'shape' = 逐行剪影。 */
function gapOf(M, L, dial) {
  if (!dial) return Infinity;
  const X = (x) => L.gx + (x - HOME_L0.gx) * L.k, Y = (y) => L.gy + (y - HOME_L0.gy) * L.k;
  let g = Infinity;
  for (const p of ['p1', 'p2']) {
    if (HOME_GAP_MODE === 'shape' && M.rows && M.rows[p].length) {
      for (const [y, a0, a1] of M.rows[p]) { const yy = Y(y), x0 = X(a0), x1 = X(a1), cx = Math.max(x0, Math.min(dial.x, x1)); const d = Math.hypot(dial.x - cx, dial.y - yy) - dial.r; if (d < g) g = d; }
      continue;
    }
    const b = M.boxes[p], x0 = X(b[0]), y0 = Y(b[1]), x1 = X(b[2]), y1 = Y(b[3]);
    const cx = Math.max(x0, Math.min(dial.x, x1)), cy = Math.max(y0, Math.min(dial.y, y1));
    g = Math.min(g, Math.hypot(dial.x - cx, dial.y - cy) - dial.r);
  }
  if (M.muzzle) g = Math.min(g, Math.hypot(dial.x - X(M.muzzle[0]), dial.y - Y(M.muzzle[1])) - dial.r);
  return g;
}
/** 先整组左移（离屏左 ≥ 8px 为止），还不够再整组缩小（每档 3%，最小 0.8）；都在台面中心附近变换，人始终站在台面上。 */
function solve(M, dial) {
  if (!dial) return HOME_L0;
  const left = (L) => Math.min(L.gx + (M.boxes.p1[0] - HOME_L0.gx) * L.k, L.gx + (M.boxes.p2[0] - HOME_L0.gx) * L.k, L.gx - HOME_BASE.stand[2] * L.k);
  for (let k = 1; k >= 0.8 - 1e-6; k -= 0.03) {
    for (let gx = HOME_L0.gx; ; gx -= 2) {
      const L = { gx, gy: HOME_L0.gy + (1 - k) * HOME_BASE.stand[3], k };   // 缩小时台面略往下沉一点，保持贴着屏底的构图
      if (left(L) < EDGE) break;
      if (gapOf(M, L, dial) >= HOME_DIAL_GAP) return L;
    }
  }
  return { gx: HOME_L0.gx, gy: HOME_L0.gy, k: 0.8 };
}

/** 上台：'full'（第一次进主菜单）= 落下 26px + 淡入（0.55 s，后者晚 0.14 s）；'fade'（之后回主页）= 0.25 s 淡入。补间只在这段时间里跑。 */
function intro(st, win, mode) {
  const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(() => f(Date.now()), 16);
  const now = () => (win.performance ? win.performance.now() : Date.now());
  let reduced = false;
  try { reduced = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* 照常 */ }
  const still = st.r.idleMode === 'still';
  const list = mode === 'full' ? [['p1', 0], ['p2', 0.14]] : [['p1', 0], ['p2', 0]];
  if (reduced || still) { for (const [p] of list) st.mine[p].setAlpha(1); if (globalThis.__homeLayout) globalThis.__homeLayout.ready = true; return; }
  const full = mode === 'full', t0 = now(), D = full ? 0.55 : 0.25, gen = ++st.gen;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const step = () => {
    if (st.off || gen !== st.gen) return;
    const t = (now() - t0) / 1000;
    let done = true;
    for (const [p, dl] of list) {
      const a = st.mine[p], S = spotOf(p, st.L), k = Math.max(0, Math.min(1, (t - dl) / D));
      if (k < 1) done = false;
      if (full) put(a, { x: S.x, y: S.y - 26 * (1 - ease(k)), s: S.s });
      a.setAlpha(Math.min(1, k * 1.6));
    }
    if (!done) { raf(step); return; }
    if (globalThis.__homeLayout) globalThis.__homeLayout.ready = true;   // 上台完毕（测试据此取样）
    // 落定即止：不追加 cast 亮相（施放姿势在主页读成"对空出招"）
  };
  raf(step);
}

/** 悬停反应（on = 进 / 出）。点击无副作用。 */
export function homeHover(p, on) {
  const st = cur; if (!st || st.off) return;
  const a = st.mine[p]; if (!a) return;
  const S = spotOf(p, st.L);
  if (p === 'p1') {
    if (on) a.react('glance', { x: S.x + 140 * st.L.k, y: S.y - 250 * st.L.k });   // 看向镜头前方
  } else {
    // 不抬枪（抬枪会把枪口送进星盘仪方向，排版要为它整组缩小）：看向镜头 + 换眯眼笑表情
    if (on) a.react('glance', { x: S.x + 120 * st.L.k, y: S.y - 230 * st.L.k });
    a.setFace(on ? 'blink' : null);                                                  // 眯眼笑（她的自动眨眼用的同一张）
  }
}

/** 离开主页：销毁两位、还原别的演员与渲染器状态。 */
export function leaveHomeCast() {
  const st = cur; if (!st) return;
  cur = null; st.off = true; st.gen++;
  for (const p of ['p1', 'p2']) { const a = st.mine[p]; if (a) { try { a.destroy(); } catch (e) { /* 已销毁 */ } } }
  for (const a of st.hid) { try { a.setVisible(true); } catch (e) { /* 已销毁 */ } }
  try { st.r.setActive(battleVisible()); } catch (e) { /* 渲染器已 dispose */ }
}
/** 战斗舞台是否看得见（同 cast.js 的口径）：离开主页时据此还原渲染器的 active。 */
function battleVisible() {
  const doc = globalThis.document, el = doc && doc.getElementById('ts-stage');
  if (!el || typeof globalThis.getComputedStyle !== 'function') return false;
  const cs = globalThis.getComputedStyle(el);
  return !(cs.visibility === 'hidden' || cs.display === 'none' || el.hidden);
}
export function homeCastActive() { return !!(cur && !cur.off && cur.mine.p1 && cur.mine.p2); }
export function homeLayout() { return cur ? cur.L : HOME_L0; }
