/* 切入演出 · 播放器核心（技术美术 · 演出设计 2026-11-21；方案 doc/twin-spire/art/切入演出方案_v1.md）
 * A 路线"程序 2D 动画"：透明底大招立绘 + DOM（色块、立绘、名字卡，一次性 WAAPI，只动 transform / opacity）
 *   + 两块画布（后：速度线；前：局部形变立绘、枪口火、星屑、对冲星辉、冲击环）。
 * 独立 ES 模块（不 import、末尾一句 export），游戏直接 import；file:// 小样用 tools/esm_to_global.mjs 生成的经典脚本（全局 TSCutin）。
 *
 * 时间：每段演出 = 一张"绝对毫秒"的关键帧表 + 一个 frame(t) 纯函数。开播时：
 *   ① 一个看不见的元素上建 duration = dur 的 WAAPI 当主时钟；② 每个 DOM 元素只建**一个** WAAPI（关键帧 offset 分段、每段自己的 easing，坑 U2）；
 *   ③ 画布每帧读主时钟 currentTime 调 frame(t)（粒子、速度线、星辉都是 t 的解析函数，不做逐帧积分）→ 慢放 / 拖时间 / 截图零额外代码。
 *   ④ 播完或跳过：cancel 全部动画、停 rAF、藏根节点。待机零 rAF、零计时器、零动画。
 * 画质：'high' 全部（含局部形变、光扫、残影）/ 'mid' 不做形变与光扫、粒子减半 / 'low' 不建画布（纯 DOM）/ 'still' 静态版（省电：0.65 s 淡入淡出，无 rAF）。
 * 联机：spec.seed 决定全部随机（mulberry32），两端同一个事件 → 同一画面；跳过只影响本机。 */

const DW = 1600, DH = 900;
const EASE_DEF = { enter: 'cubic-bezier(0.16, 0.84, 0.3, 1)', exit: 'cubic-bezier(0.5, 0, 0.84, 0.3)', charge: 'cubic-bezier(0.55, -0.3, 0.8, 0.1)', impact: 'cubic-bezier(0.2, 1.65, 0.42, 1)', inout: 'cubic-bezier(0.45, 0, 0.55, 1)', linear: 'linear' };
const KINDS = ['solo', 'flash', 'duo', 'duoShort', 'combo', 'boss'];

/* ---------------- 小工具 ---------------- */
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, u) => a + (b - a) * u;
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
function bezier(str) {
  const m = /cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(String(str || ''));
  if (!m) return (u) => u;
  const [x1, y1, x2, y2] = [+m[1], +m[2], +m[3], +m[4]];
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, DX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (u) => {
    if (u <= 0) return 0; if (u >= 1) return 1;
    let t = u;
    for (let i = 0; i < 6; i++) { const d = DX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - u) / d; }
    t = clamp(t, 0, 1);
    return Y(t);
  };
}
const hex = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()); if (!m) return [255, 255, 255]; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgba = (c, a) => { const v = hex(c); return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; };
/** A 风格三阶的取色（特效 v2，特效美术 2026-11-22）：深 = 往深空靛拉（同色系描边，不是纯黑），亮 = 往白拉。 */
const toneOf = (c, k) => { const v = hex(c), T = k < 0 ? [29, 34, 69] : [255, 255, 255], w = Math.abs(k); return 'rgb(' + Math.round(v[0] + (T[0] - v[0]) * w) + ',' + Math.round(v[1] + (T[1] - v[1]) * w) + ',' + Math.round(v[2] + (T[2] - v[2]) * w) + ')'; };
const mix = (c1, c2, k) => { const a = hex(c1), b = hex(c2); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join(''); };

/* ---------------- 关键帧轨道：绝对毫秒 [[ms, {x, y, s, r, o}, 下一段缓动名], …] ---------------- */
const PROPS = ['x', 'y', 's', 'r', 'o'];
const DEF = { x: 0, y: 0, s: 1, r: 0, o: 1 };
function norm(kf) {
  const out = []; let last = Object.assign({}, DEF);
  for (const k of kf) { last = Object.assign({}, last, k[1]); out.push([k[0], last, k[2] || 'linear']); }
  return out;
}
function evalTrack(tr, t, EZ, out) {
  const kf = tr.kf; out = out || {};
  if (t <= kf[0][0]) { Object.assign(out, kf[0][1]); return out; }
  const n = kf.length;
  if (t >= kf[n - 1][0]) { Object.assign(out, kf[n - 1][1]); return out; }
  let i = 0; while (i < n - 2 && t >= kf[i + 1][0]) i++;
  const a = kf[i], b = kf[i + 1], u = (EZ[a[2]] || EZ.linear)((t - a[0]) / Math.max(1, b[0] - a[0]));
  for (const p of PROPS) out[p] = lerp(a[1][p], b[1][p], u);
  return out;
}
const tf = (p) => 'translate(' + p.x.toFixed(2) + 'px,' + p.y.toFixed(2) + 'px) rotate(' + p.r.toFixed(3) + 'deg) scale(' + p.s.toFixed(4) + ')';

/* ---------------- 立绘边缘渐隐（源图被画框切到的边，P.fade = {l, r, t, b} 占宽 / 高的比例） ---------------- */
function fadeMask(f) {
  if (!f) return '';
  const pc = (v) => (v * 100).toFixed(1) + '%';
  const h = 'linear-gradient(90deg, transparent 0, #000 ' + pc(f.l || 0) + ', #000 ' + pc(1 - (f.r || 0)) + ', transparent 100%)';
  const v = 'linear-gradient(180deg, transparent 0, #000 ' + pc(f.t || 0) + ', #000 ' + pc(1 - (f.b || 0)) + ', transparent 100%)';
  return h + ', ' + v;
}
/** 画布版：在源图坐标系里用 destination-out 擦边（只擦当前裁切区里已经画好的立绘）。 */
function fadeEdges(g, P) {
  const f = P.fade; if (!f) return;
  g.save(); g.globalCompositeOperation = 'destination-out';
  const band = (x0, y0, x1, y1, w, h, x, y) => { const lg = g.createLinearGradient(x0, y0, x1, y1); lg.addColorStop(0, 'rgba(0,0,0,1)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = lg; g.fillRect(x, y, w, h); };
  const M = 40;   // 形变会把像素推出图外一点：擦带往外多盖 40 源图像素
  if (f.l) band(0, 0, P.w * f.l, 0, P.w * f.l + M, P.h + 2 * M, -M, -M);
  if (f.r) band(P.w, 0, P.w * (1 - f.r), 0, P.w * f.r + M, P.h + 2 * M, P.w * (1 - f.r), -M);
  if (f.t) band(0, 0, 0, P.h * f.t, P.w + 2 * M, P.h * f.t + M, -M, -M);
  if (f.b) band(0, P.h, 0, P.h * (1 - f.b), P.w + 2 * M, P.h * f.b + M, -M, P.h * (1 - f.b));
  g.restore();
}

/* ---------------- 立绘取景 ---------------- */
/** 取景：返回 {s0, left, top, ex, ey, flip, w, h}（设计坐标；ex, ey = 眼在设计坐标里的位置 = 推拉的轴心）。 */
function frameOf(P, o) {
  let s0, ex, ey, axX, axY;
  if (P.eye) { s0 = o.K / Math.max(1, P.chin - P.eye[1]); axX = P.eye[0]; axY = P.eye[1]; }
  else { const b = P.fitBox || [0, 0, P.w, P.h]; s0 = o.H / b[3]; axX = b[0] + b[2] / 2; axY = b[1] + b[3] / 2; }
  const flip = !!o.flip;
  const lx = flip ? P.w - axX : axX;
  ex = o.ax; ey = o.ay;
  return { s0, flip, w: P.w * s0, h: P.h * s0, left: ex - lx * s0, top: ey - axY * s0, ex, ey };
}
/** 源图点 → 设计坐标（取景 + 推拉 cam + 面板位移 pane）。 */
function srcToDesign(F, P, cam, pane, sx, sy, out) {
  const lx = F.flip ? P.w - sx : sx;
  let x = F.left + lx * F.s0, y = F.top + sy * F.s0;
  // cam：绕眼（ex, ey）先 scale 再 rotate，最后平移
  const dx = (x - F.ex) * cam.s, dy = (y - F.ey) * cam.s, c = Math.cos(cam.r * Math.PI / 180), s = Math.sin(cam.r * Math.PI / 180);
  x = F.ex + dx * c - dy * s + cam.x + (pane ? pane.x : 0);
  y = F.ey + dx * s + dy * c + cam.y + (pane ? pane.y : 0);
  out = out || {}; out.x = x; out.y = y; return out;
}

/* ---------------- 局部形变（程序遮罩网格；小样的"局部形变演示"也直接用这两个函数） ---------------- */
/** 顶点位移（源图像素）：w·amp·(两个正弦叠加 − 冲入阵风)，相位按离头远近滞后（发根先动、发梢后动）。写进 sc.dx / sc.dy。 */
function swayField(rig, P, ts, ampK, gust, sc) {
  const VW = rig.cols + 1, N = VW * (rig.rows + 1), amp = ((P.sway && P.sway.amp) || 12) * (ampK || 1);
  if (!sc.dx || sc.dx.length !== N) { sc.dx = new Float32Array(N); sc.dy = new Float32Array(N); }
  const DX = sc.dx, DY = sc.dy;
  for (let v = 0; v < N; v++) {
    const w = rig.w[v] / 255;
    if (w <= 0.008) { DX[v] = 0; DY[v] = 0; continue; }
    const ph = rig.ph[v] / 255 * 2.6;
    DX[v] = w * amp * (0.62 * Math.sin(5.6 * ts - ph) + 0.38 * Math.sin(9.4 * ts - 1.3 * ph + 1.1) - 1.6 * (gust || 0));
    DY[v] = w * amp * 0.42 * Math.sin(4.4 * ts - ph + 0.7);
  }
  return sc;
}
/** 在当前变换（源图像素坐标系）下画形变立绘：静止格并集裁切一次画完，摆动格每格两个三角各自仿射（只取该格源矩形，填充量 ≈ 格面积）。
 *  ov = 外扩量（源图像素，约 0.6 设备像素）消缝。返回画了几个三角。 */
function warpDraw(g, img, P, rig, sc, ov) {
  const cols = rig.cols, rows = rig.rows, cell = rig.cell, VW = cols + 1, DX = sc.dx, DY = sc.dy;
  const kI = img.naturalWidth / P.w;
  const moving = (v) => rig.w[v] > 2 || rig.w[v + 1] > 2 || rig.w[v + VW] > 2 || rig.w[v + VW + 1] > 2;
  g.save();
  g.beginPath();
  let any = false;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!rig.occ[j * cols + i] || moving(j * VW + i)) continue;
    g.rect(i * cell - ov, j * cell - ov, cell + 2 * ov, cell + 2 * ov); any = true;
  }
  if (any) { g.clip(); g.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, 0, 0, P.w, P.h); }
  g.restore();
  let tris = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const v = j * VW + i;
    if (!rig.occ[j * cols + i] || !moving(v)) continue;
    const x0 = i * cell, y0 = j * cell, x1 = Math.min(P.w, x0 + cell), y1 = Math.min(P.h, y0 + cell);
    const p00 = [x0 + DX[v], y0 + DY[v]], p10 = [x1 + DX[v + 1], y0 + DY[v + 1]], p01 = [x0 + DX[v + VW], y1 + DY[v + VW]], p11 = [x1 + DX[v + VW + 1], y1 + DY[v + VW + 1]];
    tri(g, img, kI, [x0, y0], [x1, y0], [x0, y1], p00, p10, p01, ov, x0, y0, x1, y1);
    tri(g, img, kI, [x1, y0], [x1, y1], [x0, y1], p10, p11, p01, ov, x0, y0, x1, y1);
    tris += 2;
  }
  return tris;
}
/** 一个三角：源 s0 s1 s2（源图像素）→ 目标 d0 d1 d2（源图像素坐标系里的位移后位置）。 */
function tri(g, img, kI, s0, s1, s2, d0, d1, d2, ov, bx0, by0, bx1, by1) {
  // 目标三角外扩 ov（从重心往外推），消缝
  const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
  const ex = (p) => { const dx = p[0] - cx, dy = p[1] - cy, l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * ov * 1.4, p[1] + dy / l * ov * 1.4]; };
  const e0 = ex(d0), e1 = ex(d1), e2 = ex(d2);
  // 仿射：源 → 目标
  const sx1 = s1[0] - s0[0], sy1 = s1[1] - s0[1], sx2 = s2[0] - s0[0], sy2 = s2[1] - s0[1];
  const dx1 = d1[0] - d0[0], dy1 = d1[1] - d0[1], dx2 = d2[0] - d0[0], dy2 = d2[1] - d0[1];
  const det = sx1 * sy2 - sx2 * sy1;
  if (Math.abs(det) < 1e-6) return;
  const a = (dx1 * sy2 - dx2 * sy1) / det, b = (dy1 * sy2 - dy2 * sy1) / det;
  const c = (dx2 * sx1 - dx1 * sx2) / det, d = (dy2 * sx1 - dy1 * sx2) / det;
  const e = d0[0] - a * s0[0] - c * s0[1], f = d0[1] - b * s0[0] - d * s0[1];
  g.save();
  g.beginPath(); g.moveTo(e0[0], e0[1]); g.lineTo(e1[0], e1[1]); g.lineTo(e2[0], e2[1]); g.closePath(); g.clip();
  g.transform(a, b, c, d, e, f);
  const m = 2, sx = Math.max(0, bx0 - m), sy = Math.max(0, by0 - m), sw = Math.min(bx1 + m, img.naturalWidth / kI) - sx, sh = Math.min(by1 + m, img.naturalHeight / kI) - sy;
  g.drawImage(img, sx * kI, sy * kI, sw * kI, sh * kI, sx, sy, sw, sh);
  g.restore();
}


/* ================================================================
 * 播放器
 * ================================================================ */
function createCutin(opts) {
  opts = opts || {};
  const doc = opts.doc || globalThis.document, win = opts.win || globalThis.window;
  const host = opts.host;
  const report = opts.report || ((w, e) => { try { console.error('[cutin] ' + w, e); } catch (x) { /* */ } });
  const EZ = {};
  const easeStr = Object.assign({}, EASE_DEF, opts.ease || {});
  for (const k in easeStr) EZ[k] = easeStr[k] === 'linear' ? (u) => u : bezier(easeStr[k]);
  const stats = { plays: 0, frames: 0, drawMs: 0, tris: 0, skipped: 0, last: null };
  let cur = null;          // 当前演出 {plan, anims, master, raf, resolve, gen}
  let pending = 0;         // 已调 play、还在等图解码的个数（busy() 也算它）
  let gen = 0;

  /* ---------- DOM（只建一次） ---------- */
  const el = (cls, tag) => { const e = doc.createElement(tag || 'div'); e.className = cls; return e; };
  const root = el('ts-ci'); root.hidden = true; root.setAttribute('aria-hidden', 'true');
  const shake = el('ts-ci-shake'); root.appendChild(shake);
  const dim = el('ts-ci-dim'); shake.appendChild(dim);
  const cvB = el('ts-ci-cv ts-ci-cvb', 'canvas'); shake.appendChild(cvB);
  const bands = [el('ts-ci-band ts-ci-band-a'), el('ts-ci-band ts-ci-band-b'), el('ts-ci-band ts-ci-band-c')];
  for (const b of bands) shake.appendChild(b);
  const panes = [0, 1].map((i) => {
    const p = el('ts-ci-pane ts-ci-pane-' + (i ? 'r' : 'l'));
    const bg = el('ts-ci-pbg'); p.appendChild(bg);
    const fig = el('ts-ci-fig'); p.appendChild(fig);
    const ghosts = [el('ts-ci-img ts-ci-ghost', 'img'), el('ts-ci-img ts-ci-ghost', 'img')];
    const gw = ghosts.map((g) => { const w = el('ts-ci-figw'); w.appendChild(g); fig.appendChild(w); return w; });
    const img = el('ts-ci-img', 'img'); const iw = el('ts-ci-figw'); iw.appendChild(img); fig.appendChild(iw);
    for (const im of [img].concat(ghosts)) { im.alt = ''; im.decoding = 'async'; im.draggable = false; }
    const seam = el('ts-ci-seam'); p.appendChild(seam);
    shake.appendChild(p);
    return { p, bg, fig, img, iw, ghosts, gw, seam };
  });
  const cvF = el('ts-ci-cv ts-ci-cvf', 'canvas'); shake.appendChild(cvF);
  const bars = [el('ts-ci-bar ts-ci-bar-t'), el('ts-ci-bar ts-ci-bar-b')];
  for (const b of bars) shake.appendChild(b);
  const name = el('ts-ci-name');
  const namePlate = el('ts-ci-plate'); name.appendChild(namePlate);
  const nameKick = el('ts-ci-kick', 'small'); name.appendChild(nameKick);
  const nameTitle = el('ts-ci-title', 'b'); name.appendChild(nameTitle);
  const nameSub = el('ts-ci-sub', 'i'); name.appendChild(nameSub);
  shake.appendChild(name);
  const big = el('ts-ci-big');
  const bigKick = el('ts-ci-kick', 'small'); big.appendChild(bigKick);
  const bigTitle = el('ts-ci-title', 'b'); big.appendChild(bigTitle);
  const bigSub = el('ts-ci-sub', 'i'); big.appendChild(bigSub);
  shake.appendChild(big);
  const flash = el('ts-ci-flash'); shake.appendChild(flash);
  const hint = el('ts-ci-hint'); hint.textContent = '点击跳过'; root.appendChild(hint);
  const clockEl = el('ts-ci-clock'); root.appendChild(clockEl);
  if (host) host.appendChild(root);
  root.addEventListener('pointerdown', (e) => { if (cur) { e.preventDefault(); e.stopPropagation(); skip(); } });
  let keyOff = null;
  if (opts.bindKeys && win) {
    const onKey = (e) => { if (!cur) return; if (e.key === 'Escape' || e.key === ' ' || e.code === 'Space') { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); skip(); } };
    win.addEventListener('keydown', onKey, true);
    keyOff = () => win.removeEventListener('keydown', onKey, true);
  }

  /* ---------- 图片 ---------- */
  const imgCache = new Map();   // url → HTMLImageElement（解码好的，给画布用）
  function loadImg(url) {
    if (!url) return Promise.resolve(null);
    let p = imgCache.get(url);
    if (!p) {
      const im = new (win.Image)(); im.decoding = 'async'; im.src = url;
      p = (im.decode ? im.decode() : new Promise((r, j) => { im.onload = r; im.onerror = j; })).then(() => im, (e) => { report('图片加载失败 ' + url, e); imgCache.delete(url); return null; });
      imgCache.set(url, p);
    }
    return p;
  }
  /** 预加载 + 预解码（战斗开场调；切入那一刻就不等解码）。 */
  function preload(urls) { return Promise.all((urls || []).filter(Boolean).map(loadImg)); }

  /* ---------- 开播 ---------- */
  function play(spec) {
    if (cur) finish('cut');
    spec = Object.assign({ colorA: '#7fe0f0', colorB: '#f0b45a' }, spec || {});
    if (!spec.colorB) spec.colorB = spec.colorA;
    if (!(spec.speed > 0) && spec.speed !== undefined) return Promise.resolve('off');
    if (KINDS.indexOf(spec.kind) < 0) return Promise.resolve('off');
    const my = ++gen;
    pending++;
    return Promise.race([
      Promise.all([spec.a, spec.b].map((s) => (s ? loadImg(s.src) : null))),
      new Promise((r) => setTimeout(() => r(null), spec.decodeWait != null ? Math.max(0, spec.decodeWait) : 900 / (spec.speed > 0 ? spec.speed : 1))),   // 解码最多等 0.9 s ÷ 倍率（视图按节拍预算再压），过了就先演（图到了再显示）
    ]).then((imgs) => {
      pending--;
      if (my !== gen) return 'cut';
      return start(spec, imgs || [], my);
    }, (e) => { pending--; throw e; }).catch((e) => { report('play', e); return 'off'; });
  }

  function start(spec, imgs, my) {
    const Q = spec.quality === 'still' ? 'still' : spec.quality === 'low' ? 'low' : spec.quality === 'mid' ? 'mid' : 'high';
    const rate = spec.speed > 0 ? spec.speed : 1;
    const plan = buildPlan(spec, Q, imgs);
    stats.plays++; stats.last = { kind: spec.kind, quality: Q, dur: plan.dur };
    if (opts.onStart) { try { opts.onStart({ kind: spec.kind, quality: Q, dur: plan.dur, hitT: plan.hitT || 0, rate, shakes: (plan.shakes || []).map((x) => [x[0], x[1]]), cues: (plan.cues || []).slice() }); } catch (e) { report('onStart', e); } }   // 音效按实际开播对齐
    // 静态内容（每次开播写一次）
    root.dataset.kind = spec.kind; root.dataset.q = Q;
    root.style.setProperty('--ci-a', spec.colorA || '#7fe0f0');
    root.style.setProperty('--ci-b', spec.colorB || spec.colorA || '#f0b45a');
    root.style.setProperty('--ci-deep', (spec.tone && spec.tone.deep) || '#2c3160');
    root.style.setProperty('--ci-shadow', (spec.tone && spec.tone.shadow) || '#4b5687');
    root.style.setProperty('--ci-thread', (spec.tone && spec.tone.thread) || '#efe9d6');
    nameKick.textContent = spec.kicker || ''; nameTitle.textContent = spec.title || ''; nameSub.textContent = spec.sub || '';
    bigKick.textContent = spec.kicker || ''; bigTitle.textContent = spec.title || ''; bigSub.textContent = spec.sub || '';
    for (let i = 0; i < 3; i++) bands[i].style.clipPath = plan.bandClip[i] || 'none';
    panes.forEach((pn, i) => {
      const side = plan.sides[i];
      pn.p.style.clipPath = side ? side.clip : 'none';
      pn.seam.style.clipPath = side && side.seamClip ? side.seamClip : 'none';
      pn.seam.hidden = !(side && side.seamClip);
      pn.p.style.setProperty('--ci-c', side ? side.color : 'transparent');
      pn.p.hidden = !side;
      if (!side) return;
      const F = side.F;
      for (const [wrap, im, op] of [[pn.iw, pn.img, 1]].concat(pn.gw.map((w, k) => [w, pn.ghosts[k], 0]))) {
        im.src = side.src || '';
        im.style.width = F.w + 'px'; im.style.height = F.h + 'px';
        im.style.left = F.left + 'px'; im.style.top = F.top + 'px';
        im.style.transform = F.flip ? 'scaleX(-1)' : '';
        im.style.maskImage = im.style.webkitMaskImage = fadeMask(side.P.fade);
        im.style.maskComposite = 'intersect'; im.style.webkitMaskComposite = 'source-in';
        wrap.style.transformOrigin = F.ex + 'px ' + F.ey + 'px';
        im.style.visibility = op && side.canvasFig ? 'hidden' : '';
      }
      for (const g of pn.ghosts) g.hidden = !side.ghosts;
    });
    // 画布
    const useCv = Q === 'high' || Q === 'mid';
    let k = 1;
    try { const r = host && host.getBoundingClientRect ? host.getBoundingClientRect() : null; k = r && r.width > 0 ? r.width / DW : 1; } catch (e) { k = 1; }
    const dpr = Math.max(1, (win && win.devicePixelRatio) || 1);
    const kF = useCv ? clamp(k * dpr, 0.5, Q === 'high' ? 1.5 : 1.0) : 0, kB = useCv ? clamp(k * dpr, 0.5, Q === 'high' ? 1.0 : 0.6) : 0;
    for (const [cv, kk] of [[cvF, kF], [cvB, kB]]) {
      cv.hidden = !kk;
      if (!kk) continue;
      const w = Math.round(DW * kk), h = Math.round(DH * kk);
      if (cv.width !== w) cv.width = w;
      if (cv.height !== h) cv.height = h;
      cv._k = kk;
      const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    }
    root.hidden = false;
    // 动画
    const anims = [];
    const anim = (e, tr) => {
      if (!e || !tr) return;
      const kf = tr.kf, t0 = kf[0][0], t1 = kf[kf.length - 1][0], span = Math.max(1, t1 - t0);
      const frames = kf.map((k2) => {
        const f = { offset: (k2[0] - t0) / span, easing: easeStr[k2[2]] || 'linear' };
        if (tr.t !== false) f.transform = tf(k2[1]);
        if (tr.o !== false) f.opacity = k2[1].o;
        return f;
      });
      const a = e.animate(frames, { delay: t0 / 1, duration: span, fill: 'both' });
      a.playbackRate = rate; anims.push(a);
    };
    for (const tr of plan.tracks) anim(tr.el, tr);
    const master = clockEl.animate([{ opacity: 0 }, { opacity: 0 }], { duration: plan.dur, fill: 'none' });
    master.playbackRate = rate;
    const me = { plan, anims, master, raf: 0, resolve: null, gen: my, Q, rate, kind: spec.kind };
    cur = me;
    const p = new Promise((res) => { me.resolve = res; });
    master.onfinish = () => { if (cur === me) finish('end'); };
    if (useCv) loop(me);
    else drawAt(me, 0);
    return p;
  }

  function loop(me) {
    const step = () => {
      if (cur !== me) return;
      me.raf = 0;
      const t = me.master.currentTime || 0;
      drawAt(me, t);
      if (me.master.playState !== 'paused') me.raf = win.requestAnimationFrame(step);
    };
    me.raf = win.requestAnimationFrame(step);
  }

  function drawAt(me, t) {
    if (!me.plan.frame) return;
    const t0 = (globalThis.performance ? performance.now() : 0);
    try {
      const gB = cvB.hidden ? null : cvB.getContext('2d'), gF = cvF.hidden ? null : cvF.getContext('2d');
      if (gB) { gB.setTransform(1, 0, 0, 1, 0, 0); gB.clearRect(0, 0, cvB.width, cvB.height); gB.setTransform(cvB._k, 0, 0, cvB._k, 0, 0); }
      if (gF) { gF.setTransform(1, 0, 0, 1, 0, 0); gF.clearRect(0, 0, cvF.width, cvF.height); gF.setTransform(cvF._k, 0, 0, cvF._k, 0, 0); }
      me.plan.frame(t, gB, gF, cvF._k || 1);
    } catch (e) { report('frame', e); }
    stats.frames++;
    const dt = (globalThis.performance ? performance.now() : 0) - t0;
    stats.drawMs = stats.drawMs ? stats.drawMs * 0.9 + dt * 0.1 : dt;
  }

  function finish(why) {
    const me = cur;
    if (!me) return;
    cur = null;
    if (me.raf) { try { win.cancelAnimationFrame(me.raf); } catch (e) { /* */ } me.raf = 0; }
    me.master.onfinish = null;
    try { me.master.cancel(); } catch (e) { /* */ }
    for (const a of me.anims) { try { a.cancel(); } catch (e) { /* */ } }
    root.hidden = true;
    for (const cv of [cvB, cvF]) { if (!cv.hidden) { const g = cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); } }
    if (why === 'skip') stats.skipped++;
    if (opts.onEnd) { try { opts.onEnd({ why, kind: me.kind }); } catch (e) { report('onEnd', e); } }
    if (me.resolve) me.resolve(why);
  }
  function skip() { if (cur) finish('skip'); else if (pending) gen++; }   // 还在等解码时跳过 = 作废这次开播
  function busy() { return !!cur || pending > 0; }
  /** 小样 / 截图：停在第 ms 毫秒（演出本地时间）。 */
  function seek(ms) {
    if (!cur) return false;
    const me = cur;
    for (const a of me.anims.concat([me.master])) { try { a.pause(); a.currentTime = ms; } catch (e) { /* */ } }
    if (me.raf) { win.cancelAnimationFrame(me.raf); me.raf = 0; }
    drawAt(me, ms);
    return true;
  }
  function resume() { if (!cur) return; const me = cur; for (const a of me.anims.concat([me.master])) { try { a.play(); } catch (e) { /* */ } } if (!cvF.hidden || !cvB.hidden) loop(me); }
  function setRate(r) { if (!cur || !(r > 0)) return; cur.rate = r; for (const a of cur.anims.concat([cur.master])) { try { a.updatePlaybackRate ? a.updatePlaybackRate(r) : (a.playbackRate = r); } catch (e) { /* */ } } }
  function destroy() { finish('cut'); if (keyOff) keyOff(); if (root.parentNode) root.parentNode.removeChild(root); imgCache.clear(); }

  /* ================================================================
   * 演出编排
   * ================================================================ */
  function buildPlan(spec, Q, imgs) {
    const R = rng(spec.seed || 1);
    const still = Q === 'still', useCv = Q === 'high' || Q === 'mid', hi = Q === 'high';
    const pk = hi ? 1 : 0.5;                                     // 粒子密度
    const tone = Object.assign({ deep: '#2c3160', shadow: '#4b5687', thread: '#efe9d6', main: '#fff3de' }, spec.tone || {});
    const tracks = [], emit = [], lines = [], streams = [], rings = [], flares = [], sweeps = [], focus = [], bursts = [], blades = [];
    const kind = spec.kind;
    let dur = 1500;
    const plan = { dur, tracks, sides: [null, null], bandClip: [null, null, null], frame: null };
    const shakeAt = [];
    plan.shakes = shakeAt; plan.cues = [];   // 给音效对齐（音效补完岗 2026-11-21）：震屏时刻 = 命中帧；cues = 立绘上的武器动作时刻

    const sideOf = (s, img, i, o) => {
      if (!s || !s.P) return null;
      const P = s.P;
      const flip = o.face && P.facing && P.facing !== 'F' && P.facing !== o.face && P.mirrorOk !== false;
      const F = frameOf(P, { K: o.K, H: o.H, ax: o.ax, ay: o.ay, flip });
      return { s, P, F, img, src: s.src, color: s.color || '#ffffff', tint: s.tint || [tone.main, s.color || tone.main, tone.shadow],
        clip: o.clip, seamClip: o.seamClip, canvasFig: hi && !!(img && s.rig), ghosts: !still && Q !== 'low' && o.ghosts !== false,
        cam: null, pane: null, poly: o.poly, i };
    };
    const poly = (pts) => 'polygon(' + pts.map((p) => p[0] + 'px ' + p[1] + 'px').join(',') + ')';

    // ---------------------------------------------------------------- 静态版（省电）
    if (still) {
      dur = 650;
      tracks.push({ el: dim, kf: norm([[0, { o: 0 }, 'enter'], [150, { o: 0.62 }], [500, { o: 0.62 }, 'exit'], [650, { o: 0 }]]), t: false });
      const two = kind === 'duo' || kind === 'duoShort' || kind === 'combo';
      const bandPts = [[-40, 250], [1640, 120], [1640, 760], [-40, 860]];
      plan.bandClip[0] = poly(bandPts);
      tracks.push({ el: bands[0], kf: norm([[0, { o: 0 }, 'enter'], [150, { o: 1 }], [500, { o: 1 }, 'exit'], [650, { o: 0 }]]), t: false });
      const L = [[0, 0], [812, 0], [756, 900], [0, 900]], Rr = [[836, 0], [1600, 0], [1600, 900], [780, 900]];
      if (two) {
        plan.sides[0] = sideOf(spec.a, imgs[0], 0, { K: 96, ax: 470, ay: 330, face: 'R', clip: poly(L), ghosts: false });
        plan.sides[1] = sideOf(spec.b, imgs[1], 1, { K: 96, ax: 1130, ay: 330, face: 'L', clip: poly(Rr), ghosts: false });
      } else if (kind === 'boss') {
        plan.sides[0] = sideOf(spec.a, imgs[0], 0, { H: 700, ax: 1080, ay: 470, clip: poly(bandPts), ghosts: false });
      } else {
        plan.sides[0] = sideOf(spec.a, imgs[0], 0, { K: 120, ax: 560, ay: 430, face: 'R', clip: poly(bandPts), ghosts: false });
      }
      plan.sides.forEach((sd, i) => { if (!sd) return; sd.canvasFig = false; tracks.push({ el: panes[i].iw, kf: norm([[0, { o: 0 }, 'enter'], [180, { o: 1 }], [480, { o: 1 }, 'exit'], [650, { o: 0 }]]) }); });
      const nm = two || kind === 'boss' ? big : name;
      tracks.push({ el: nm, kf: norm([[60, { o: 0 }, 'enter'], [220, { o: 1 }], [480, { o: 1 }, 'exit'], [650, { o: 0 }]]) });
      tracks.push({ el: hint, kf: norm([[0, { o: 0 }], [650, { o: 0 }]]), t: false });
      plan.dur = dur;
      return plan;
    }

    // ---------------------------------------------------------------- 单人：稀有卡 / 大招（solo 1.5 s、flash 0.95 s）
    if (kind === 'solo' || kind === 'flash') {
      const fl = kind === 'flash';
      const k = fl ? 0.62 : 1, t = (v) => Math.round(v * k);
      dur = fl ? 950 : 1500;
      const top0 = [-80, 232], top1 = [1680, 46], bot0 = [-80, 862], bot1 = [1680, 676];
      const bandPts = [top0, top1, bot1, bot0];
      plan.bandClip[0] = poly(bandPts);
      plan.bandClip[1] = poly([[-80, 206], [1680, 20], [1680, 40], [-80, 226]]);          // 上沿识别色细带
      plan.bandClip[2] = poly([[-80, 868], [1680, 682], [1680, 690], [-80, 876]]);        // 下沿淡金白细线
      tracks.push({ el: dim, kf: norm([[0, { o: 0 }, 'enter'], [t(140), { o: 0.74 }], [t(1290), { o: 0.74 }, 'exit'], [dur, { o: 0 }]]), t: false });
      tracks.push({ el: bands[0], kf: norm([[t(60), { x: -1760, o: 1 }, 'enter'], [t(300), { x: 0 }], [t(1250), { x: 0 }, 'exit'], [t(1450), { x: 1760, o: 0.4 }]]) });
      tracks.push({ el: bands[1], kf: norm([[t(30), { x: -1760, o: 1 }, 'enter'], [t(250), { x: 0 }], [t(1260), { x: 0 }, 'exit'], [t(1440), { x: 1760, o: 0 }]]) });
      tracks.push({ el: bands[2], kf: norm([[t(100), { x: 1760, o: 1 }, 'enter'], [t(330), { x: 0 }], [t(1240), { x: 0 }, 'exit'], [t(1430), { x: -1760, o: 0 }]]) });
      const sd = plan.sides[0] = sideOf(spec.a, imgs[0], 0, { K: 112, ax: 560, ay: 420, face: 'R', clip: poly(bandPts), poly: bandPts });
      const paneTr = { kf: norm([[t(60), { x: -1760 }, 'enter'], [t(300), { x: 0 }], [t(1250), { x: 0 }, 'exit'], [t(1450), { x: 1760 }]]) };
      tracks.push(Object.assign({ el: panes[0].p, o: false }, paneTr));
      if (sd) {
        sd.pane = paneTr;
        sd.cam = { kf: norm([[t(120), { x: -240, s: 0.95, r: -2, o: 0 }, 'enter'], [t(200), { o: 1 }, 'enter'], [t(430), { x: 0, s: 1.0, r: 0 }, 'linear'], [t(1250), { x: 26, s: 1.06 }, 'exit'], [t(1450), { x: 140, s: 1.08, o: 0 }]]) };
        tracks.push(Object.assign({ el: panes[0].iw }, sd.cam));
        if (sd.ghosts) [45, 90].forEach((d, gi) => {
          const a = gi ? 0.16 : 0.32;
          tracks.push({ el: panes[0].gw[gi], kf: norm([[t(120 - d), { x: -240, s: 0.95, r: -2, o: 0 }, 'enter'], [t(200 - d), { o: a }, 'enter'], [t(430 - d), { x: 0, s: 1, r: 0, o: a * 0.5 }], [t(520), { x: 8, s: 1.003, o: 0 }]]) });
        });
      }
      // 名字卡（flash：只留一行小名，不定格）
      tracks.push({ el: name, kf: norm(fl
        ? [[t(380), { x: 160, o: 0 }, 'enter'], [t(560), { x: 0, o: 1 }], [t(1240), { x: 0, o: 1 }, 'exit'], [t(1420), { x: 120, o: 0 }]]
        : [[640, { x: 260, o: 0 }, 'enter'], [840, { x: 0, o: 1 }], [1250, { x: 0, o: 1 }, 'exit'], [1420, { x: 160, o: 0 }]]) });
      // 冲击：闪白 + 震
      const hitT = t(430);
      tracks.push({ el: flash, kf: norm([[hitT - 10, { o: 0 }], [hitT + 30, { o: 0.32 }, 'exit'], [hitT + 140, { o: 0 }]]), t: false });
      shakeAt.push([hitT, fl ? 4 : 6, 170]);
      // 后画布：速度线（立绘往右冲 → 线往左流）
      if (useCv) {
        const n = Math.round((hi ? 46 : 26));
        for (let i = 0; i < n; i++) lines.push({ y: lerp(70, 840, R()), len: lerp(160, 520, R()), th: lerp(1.2, 3.4, R()), v: lerp(2.2, 4.6, R()), ph: R() * 1800, a: lerp(0.25, 0.7, R()), c: R() < 0.25 ? spec.colorA : tone.main, t0: t(140), t1: t(1050), dir: -1 });
        focusLines(focus, R, hitT, 150, sd ? 'anchor0' : null, pk);
        if (sd) fxFor(sd, hitT, fl);
        if (sd && hi && !fl) sweeps.push({ side: 0, t0: 760, t1: 1080 });
      }
      plan.hitT = hitT;
    }

    // ---------------------------------------------------------------- 双人卡：左右分屏（duo 1.2 s，duoShort 0.7 s）
    if (kind === 'duo' || kind === 'duoShort') {
      const sh = kind === 'duoShort', k = sh ? 0.58 : 1, t = (v) => Math.round(v * k);
      dur = sh ? 700 : 1200;
      const L = [[0, 0], [812, 0], [756, 900], [0, 900]], Rr = [[836, 0], [1600, 0], [1600, 900], [780, 900]];
      tracks.push({ el: dim, kf: norm([[0, { o: 0 }, 'enter'], [t(120), { o: 0.78 }], [t(1000), { o: 0.78 }, 'exit'], [dur, { o: 0 }]]), t: false });
      plan.bandClip[0] = poly([[0, 0], [1600, 0], [1600, 900], [0, 900]]);   // 两块面板之间的缝：深空底 + 中线微光，不透出下面的界面字
      tracks.push({ el: bands[0], kf: norm([[t(40), { o: 0 }, 'enter'], [t(260), { o: 1 }], [t(980), { o: 1 }, 'exit'], [t(1180), { o: 0 }]]), t: false });
      const a = plan.sides[0] = sideOf(spec.a, imgs[0], 0, { K: 100, ax: 500, ay: 330, face: 'R', clip: poly(L), poly: L, seamClip: poly([[806, 0], [812, 0], [756, 900], [750, 900]]) });
      const b = plan.sides[1] = sideOf(spec.b, imgs[1], 1, { K: 100, ax: 1100, ay: 330, face: 'L', clip: poly(Rr), poly: Rr, seamClip: poly([[836, 0], [842, 0], [786, 900], [780, 900]]) });
      const pl = { kf: norm([[t(40), { x: -900 }, 'enter'], [t(300), { x: 0 }], [t(980), { x: 0 }, 'exit'], [t(1180), { x: -380 }]]) };
      const pr = { kf: norm([[t(80), { x: 900 }, 'enter'], [t(340), { x: 0 }], [t(980), { x: 0 }, 'exit'], [t(1180), { x: 380 }]]) };
      tracks.push(Object.assign({ el: panes[0].p }, pl, { kf: norm([[t(40), { x: -900, o: 1 }, 'enter'], [t(300), { x: 0 }], [t(980), { x: 0, o: 1 }, 'exit'], [t(1180), { x: -380, o: 0 }]]) }));
      tracks.push(Object.assign({ el: panes[1].p }, pr, { kf: norm([[t(80), { x: 900, o: 1 }, 'enter'], [t(340), { x: 0 }], [t(980), { x: 0, o: 1 }, 'exit'], [t(1180), { x: 380, o: 0 }]]) }));
      [[a, pl, -1], [b, pr, 1]].forEach(([sd, pn, sg], i) => {
        if (!sd) return;
        sd.pane = pn;
        sd.cam = { kf: norm([[t(60), { x: 120 * sg, s: 1.04, o: 0 }, 'enter'], [t(160), { o: 1 }, 'enter'], [t(380), { x: 0, s: 1 }], [t(980), { x: -30 * sg, s: 1.05 }, 'exit'], [t(1180), { x: -60 * sg, s: 1.06, o: 0 }]]) };
        tracks.push(Object.assign({ el: panes[i].iw }, sd.cam));
        if (sd.ghosts) [40, 80].forEach((d, gi) => {
          const al = gi ? 0.14 : 0.28;
          tracks.push({ el: panes[i].gw[gi], kf: norm([[t(60 - d), { x: 120 * sg, s: 1.04, o: 0 }, 'enter'], [t(160 - d), { o: al }, 'enter'], [t(380 - d), { x: 0, s: 1, o: al * 0.4 }], [t(460), { o: 0 }]]) });
        });
      });
      const hitT = t(420);
      tracks.push({ el: flash, kf: norm([[hitT - 10, { o: 0 }], [hitT + 30, { o: 0.28 }, 'exit'], [hitT + 150, { o: 0 }]]), t: false });
      tracks.push({ el: name, kf: norm(sh
        ? [[t(300), { y: 30, o: 0 }, 'enter'], [t(480), { y: 0, o: 1 }], [t(1000), { o: 1 }, 'exit'], [dur, { o: 0 }]]
        : [[440, { y: 40, o: 0 }, 'enter'], [620, { y: 0, o: 1 }], [1000, { y: 0, o: 1 }, 'exit'], [1160, { y: 20, o: 0 }]]) });
      shakeAt.push([hitT, 5, 160]);
      if (useCv) {
        const n = hi ? 40 : 22;
        for (let i = 0; i < n; i++) { const left = i % 2 === 0; lines.push({ y: lerp(40, 860, R()), len: lerp(140, 420, R()), th: lerp(1.2, 3, R()), v: lerp(2.4, 4.4, R()), ph: R() * 1600, a: lerp(0.25, 0.6, R()), c: left ? spec.colorA : spec.colorB, t0: t(100), t1: t(900), dir: left ? 1 : -1, half: left ? 'L' : 'R' }); }
        for (let i = 0; i < Math.round(36 * pk); i++) {   // 中线星屑
          const y = lerp(40, 860, R()), x = lerp(812, 756, y / 900) + 12, ang = (R() < 0.5 ? Math.PI : 0) + lerp(-0.6, 0.6, R()), sp = lerp(260, 820, R());
          emit.push({ t0: hitT + R() * 60, x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, k: 3.2, g: 0, life: lerp(260, 520, R()), size: lerp(2, 5, R()), shape: 'star', c: R() < 0.5 ? spec.colorA : spec.colorB });
        }
        if (a) fxFor(a, hitT - 40, true);
        if (b) fxFor(b, hitT - 40, true);
      }
      plan.hitT = hitT;
    }

    // ---------------------------------------------------------------- 合体技：左右对冲 → 中线星辉交汇 → 合体技名（1.7 s）
    if (kind === 'combo') {
      dur = 1700;
      const L = [[0, 0], [790, 0], [730, 900], [0, 900]], Rr = [[870, 0], [1600, 0], [1600, 900], [810, 900]];
      tracks.push({ el: dim, kf: norm([[0, { o: 0 }, 'enter'], [150, { o: 0.86 }], [1460, { o: 0.86 }, 'exit'], [1700, { o: 0 }]]), t: false });
      plan.bandClip[0] = poly([[0, 0], [1600, 0], [1600, 900], [0, 900]]);
      tracks.push({ el: bands[0], kf: norm([[100, { o: 0 }, 'enter'], [320, { o: 1 }], [940, { o: 1 }, 'exit'], [1160, { o: 0 }]]), t: false });
      const a = plan.sides[0] = sideOf(spec.a, imgs[0], 0, { K: 104, ax: 470, ay: 330, face: 'R', clip: poly(L), poly: L, seamClip: poly([[782, 0], [790, 0], [730, 900], [722, 900]]) });
      const b = plan.sides[1] = sideOf(spec.b, imgs[1], 1, { K: 104, ax: 1130, ay: 330, face: 'L', clip: poly(Rr), poly: Rr, seamClip: poly([[870, 0], [878, 0], [818, 900], [810, 900]]) });
      const pl = { kf: norm([[100, { x: -960 }, 'impact'], [380, { x: 0 }], [940, { x: 0 }, 'exit'], [1140, { x: -260 }]]) };
      const pr = { kf: norm([[100, { x: 960 }, 'impact'], [380, { x: 0 }], [940, { x: 0 }, 'exit'], [1140, { x: 260 }]]) };
      tracks.push({ el: panes[0].p, kf: norm([[100, { x: -960, o: 1 }, 'impact'], [380, { x: 0 }], [940, { x: 0, o: 1 }, 'exit'], [1140, { x: -260, o: 0 }]]) });
      tracks.push({ el: panes[1].p, kf: norm([[100, { x: 960, o: 1 }, 'impact'], [380, { x: 0 }], [940, { x: 0, o: 1 }, 'exit'], [1140, { x: 260, o: 0 }]]) });
      [[a, pl, -1], [b, pr, 1]].forEach(([sd, pn, sg], i) => {
        if (!sd) return;
        sd.pane = pn;
        sd.cam = { kf: norm([[120, { x: 80 * sg, s: 1.06, o: 0 }, 'enter'], [220, { o: 1 }, 'enter'], [420, { x: 0, s: 1 }, 'linear'], [940, { x: -46 * sg, s: 1.07 }, 'exit'], [1140, { x: -80 * sg, s: 1.1, o: 0 }]]) };
        tracks.push(Object.assign({ el: panes[i].iw }, sd.cam));
        if (sd.ghosts) [45, 90].forEach((d, gi) => {
          const al = gi ? 0.14 : 0.3;
          tracks.push({ el: panes[i].gw[gi], kf: norm([[120 - d, { x: 80 * sg, s: 1.06, o: 0 }, 'enter'], [220 - d, { o: al }, 'enter'], [420 - d, { x: 0, s: 1, o: al * 0.4 }], [520, { o: 0 }]]) });
        });
      });
      const meet = 950;
      tracks.push({ el: flash, kf: norm([[380, { o: 0 }], [400, { o: 0.18 }, 'exit'], [480, { o: 0 }], [meet - 10, { o: 0 }], [meet + 30, { o: 0.62 }, 'exit'], [meet + 260, { o: 0 }]]), t: false });
      tracks.push({ el: big, kf: norm([[meet + 40, { s: 1.45, o: 0 }, 'impact'], [meet + 260, { s: 1, o: 1 }], [1480, { s: 1.02, o: 1 }, 'exit'], [1680, { s: 1.06, o: 0 }]]) });
      shakeAt.push([380, 5, 140]); shakeAt.push([meet, 10, 240]);
      if (useCv) {
        const n = hi ? 44 : 24;
        for (let i = 0; i < n; i++) { const left = i % 2 === 0; lines.push({ y: lerp(30, 870, R()), len: lerp(160, 480, R()), th: lerp(1.2, 3.4, R()), v: lerp(2.8, 5, R()), ph: R() * 1600, a: lerp(0.3, 0.7, R()), c: left ? spec.colorA : spec.colorB, t0: 120, t1: 960, dir: left ? 1 : -1, half: left ? 'L' : 'R' }); }
        // 两股星辉：从各自的出手点（枪口 / 剑尖 / 星盘）沿弧线流向中线交汇点
        const C = { x: 800, y: 440 };
        [[a, spec.colorA, -1], [b, spec.colorB, 1]].forEach(([sd, col, sg]) => {
          const from = sd ? anchorDesign(sd, 560) : { x: 800 + sg * 520, y: 470 };
          const n2 = Math.round(70 * pk);
          for (let i = 0; i < n2; i++) streams.push({ x0: from.x, y0: from.y, cx: lerp(from.x, C.x, 0.5) + lerp(-60, 60, R()), cy: lerp(from.y, C.y, 0.5) + sg * 0 - lerp(80, 220, R()) * (i % 2 ? 1 : -0.6), x1: C.x, y1: C.y, t0: 520 + i * (400 / n2) + R() * 40, d: lerp(260, 380, R()), c: col, size: lerp(2.2, 5.5, R()) });
          if (sd) fxFor(sd, 450, true);
        });
        rings.push({ x: C.x, y: C.y, t0: meet, d: 520, r0: 20, r1: 760, w: 10, c: spec.colorA }, { x: C.x, y: C.y, t0: meet + 40, d: 560, r0: 10, r1: 640, w: 6, c: spec.colorB }, { x: C.x, y: C.y, t0: meet, d: 300, r0: 0, r1: 260, w: 26, c: '#ffffff' });
        flares.push({ x: C.x, y: C.y, t0: meet - 20, d: 320, s0: 0.4, s1: 1.8, c: 'white' });
        // A 风格交汇（制作人"合体技放了好像没放"，特效美术 2026-11-22）：两道识别色月牙刃交叉劈过中线 → 双色冲击星（先弧再尖的刃、同色系深描边、三阶、芯只在热处）
        const mA = spec.meetA || spec.colorA, mB = spec.meetB || spec.colorB;   // v1.8 合体技种类的交汇配色（星锁 = 星辉青蓝、焚星 = 橙 + 粉、双星 = 两人识别色）
        blades.push({ x0: C.x - 260, y0: C.y - 200, x1: C.x + 260, y1: C.y + 200, t0: meet - 70, d: 420, w: 40, c: mA },   // 只在两块面板之间的中线一带交叉，刃尖离两张脸（眼 ≈ (470,330) / (1130,330)）≥ 110 px
          { x0: C.x - 260, y0: C.y + 200, x1: C.x + 260, y1: C.y - 200, t0: meet - 50, d: 420, w: 40, c: mB });
        bursts.push({ x: C.x, y: C.y, t0: meet - 10, d: 620, r0: 50, r1: 330, n: 10, cA: mA, cB: mB, rot: R() * Math.PI });
        for (let i = 0; i < Math.round(90 * pk); i++) {
          const ang = R() * Math.PI * 2, sp = lerp(300, 1500, R());
          emit.push({ t0: meet + R() * 40, x: C.x, y: C.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, k: 2.6, g: 0, life: lerp(380, 760, R()), size: lerp(2, 6, R()), shape: R() < 0.6 ? 'star' : 'dot', c: R() < 0.5 ? spec.colorA : spec.colorB });
        }
        focusLines(focus, R, meet, 200, { x: C.x, y: C.y }, pk);
      }
      plan.hitT = meet;
    }

    // ---------------------------------------------------------------- 首领登场（1.9 s）
    if (kind === 'boss') {
      dur = 1900;
      const bandPts = [[-60, 300], [1660, 170], [1660, 720], [-60, 850]];
      plan.bandClip[0] = poly(bandPts);
      plan.bandClip[1] = poly([[-60, 288], [1660, 158], [1660, 164], [-60, 294]]);
      plan.bandClip[2] = poly([[-60, 856], [1660, 726], [1660, 732], [-60, 862]]);
      tracks.push({ el: dim, kf: norm([[0, { o: 0 }, 'enter'], [180, { o: 0.72 }], [1640, { o: 0.72 }, 'exit'], [1900, { o: 0 }]]), t: false });
      tracks.push({ el: bars[0], kf: norm([[0, { y: -120 }, 'enter'], [260, { y: 0 }], [1640, { y: 0 }, 'exit'], [1880, { y: -120 }]]) });
      tracks.push({ el: bars[1], kf: norm([[0, { y: 120 }, 'enter'], [260, { y: 0 }], [1640, { y: 0 }, 'exit'], [1880, { y: 120 }]]) });
      tracks.push({ el: bands[0], kf: norm([[120, { x: 1760, o: 1 }, 'enter'], [420, { x: 0 }], [1600, { x: 0, o: 1 }, 'exit'], [1860, { x: -600, o: 0 }]]) });
      tracks.push({ el: bands[1], kf: norm([[160, { x: 1760, o: 1 }, 'enter'], [440, { x: 0 }], [1600, { x: 0, o: 1 }, 'exit'], [1860, { x: -600, o: 0 }]]) });
      tracks.push({ el: bands[2], kf: norm([[200, { x: -1760, o: 1 }, 'enter'], [460, { x: 0 }], [1600, { x: 0, o: 1 }, 'exit'], [1860, { x: 600, o: 0 }]]) });
      const sd = plan.sides[0] = sideOf(spec.a, imgs[0], 0, { H: 720, ax: 1120, ay: 470, clip: poly([[0, 0], [1600, 0], [1600, 900], [0, 900]]), poly: [[0, 0], [1600, 0], [1600, 900], [0, 900]], ghosts: false });
      if (sd) {
        sd.pane = { kf: norm([[0, {}], [1, {}]]) };
        sd.cam = { kf: norm([[180, { x: 340, s: 1.14, o: 0 }, 'enter'], [300, { o: 1 }, 'enter'], [760, { x: 0, s: 1 }, 'inout'], [1200, { y: -10, s: 1.01 }, 'inout'], [1600, { y: 4, s: 1.02, o: 1 }, 'exit'], [1880, { y: -20, s: 1.05, o: 0 }]]) };
        tracks.push(Object.assign({ el: panes[0].iw }, sd.cam));
      }
      tracks.push({ el: big, kf: norm([[620, { x: -200, o: 0 }, 'enter'], [900, { x: 0, o: 1 }], [1600, { x: 0, o: 1 }, 'exit'], [1840, { x: -80, o: 0 }]]) });
      const hitT = 760;
      tracks.push({ el: flash, kf: norm([[hitT - 10, { o: 0 }], [hitT + 30, { o: 0.22 }, 'exit'], [hitT + 200, { o: 0 }]]), t: false });
      shakeAt.push([hitT, 6, 220]);
      if (useCv) {
        const n = hi ? 40 : 22;
        for (let i = 0; i < n; i++) lines.push({ y: lerp(140, 760, R()), len: lerp(200, 600, R()), th: lerp(1, 2.6, R()), v: lerp(1.6, 3.4, R()), ph: R() * 1800, a: lerp(0.2, 0.5, R()), c: R() < 0.3 ? spec.colorA : tone.main, t0: 160, t1: 1300, dir: -1 });
        if (sd) {
          const c = anchorDesign(sd, hitT);
          flares.push({ x: c.x, y: c.y, t0: hitT - 30, d: 520, s0: 0.3, s1: 2.6, c: 'warm' });
          for (let i = 0; i < Math.round(40 * pk); i++) { const ang = R() * Math.PI * 2, sp = lerp(120, 520, R()); emit.push({ t0: hitT + R() * 200, x: c.x, y: c.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, k: 2, g: -40, life: lerp(500, 1000, R()), size: lerp(1.5, 4, R()), shape: 'dot', c: tone.main }); }
        }
        for (let i = 0; i < Math.round(50 * pk); i++) emit.push({ t0: 200 + R() * 1200, x: lerp(0, 1600, R()), y: lerp(180, 760, R()), vx: lerp(-60, -20, R()), vy: lerp(-30, 10, R()), k: 0.4, g: 0, life: lerp(600, 1200, R()), size: lerp(1, 2.6, R()), shape: 'dot', c: tone.thread });
      }
      plan.hitT = hitT;
    }

    // 震屏：一个元素一条轨道（多次震合进同一条）
    if (shakeAt.length) {
      const kf = [[0, { x: 0, y: 0 }]];
      shakeAt.sort((p, q) => p[0] - q[0]);
      for (const [t0, amp, d] of shakeAt) {
        const steps = 6;
        for (let i = 0; i <= steps; i++) { const u = i / steps, a = amp * (1 - u) * (1 - u); kf.push([t0 + d * u, { x: i === steps ? 0 : (i % 2 ? -a : a) * (0.6 + 0.4 * R()), y: i === steps ? 0 : (i % 2 ? a : -a) * 0.5 * R() }]); }
      }
      kf.push([dur, { x: 0, y: 0 }]);
      const clean = []; let lastT = -1;
      for (const k2 of kf) { if (k2[0] <= lastT) k2[0] = lastT + 1; if (k2[0] > dur) k2[0] = dur; if (k2[0] > lastT) { clean.push(k2); lastT = k2[0]; } }
      tracks.push({ el: shake, kf: norm(clean), o: false });
    }
    tracks.push({ el: hint, kf: norm([[0, { o: 0 }], [260, { o: 0 }, 'enter'], [420, { o: 0.75 }], [Math.max(500, dur - 200), { o: 0.75 }], [dur, { o: 0 }]]), t: false });
    plan.dur = dur;

    /* ---------- 特效辅助（闭包里用 sd.cam / sd.pane） ---------- */
    function anchorDesign(sd, t, which) {
      const P = sd.P, A = P.anchors || {};
      let p = null;
      if (A.muzzle) p = A.muzzle[which | 0] || A.muzzle[0];
      else if (A.blade) p = A.blade[1];
      else if (A.orb) p = A.orb[0];
      else if (A.core) p = A.core[0];
      if (!p) return { x: sd.F.ex, y: sd.F.ey };
      const cam = evalTrack(sd.cam, t, EZ, {}), pane = sd.pane ? evalTrack(sd.pane, t, EZ, {}) : null;
      // blade：剑尖常在画外，取剑身 82% 处
      if (A.blade && !which) { const q = A.blade[0]; p = [lerp(q[0], p[0], 0.82), lerp(q[1], p[1], 0.82)]; }
      return srcToDesign(sd.F, P, cam, pane, p[0], p[1], {});
    }
    function fxFor(sd, t0, short) {
      const P = sd.P, A = P.anchors || {}, tint = sd.tint;
      if (P.fx === 'muzzle' && A.muzzle) {
        const shots = short ? 2 : 3;
        for (let s = 0; s < shots; s++) {
          const mi = s % A.muzzle.length, ts = t0 + s * 120;
          plan.cues.push({ t: ts, k: 'muzzle' });
          const m = anchorDesign(sd, ts, mi);
          const ang = (A.muzzle[mi][2] || 0) * Math.PI / 180 * (sd.F.flip ? -1 : 1), dir = sd.F.flip ? Math.PI - ang : ang;
          flares.push({ x: m.x, y: m.y, t0: ts, d: 110, s0: 0.5, s1: 1.6, c: 'warm' });
          for (let i = 0; i < Math.round(18 * pk); i++) {
            const a = dir + lerp(-0.42, 0.42, R()), sp = lerp(700, 1700, R());
            emit.push({ t0: ts + R() * 30, x: m.x, y: m.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, k: 5.5, g: 900, life: lerp(160, 380, R()), size: lerp(1.6, 3.2, R()), shape: 'streak', c: R() < 0.5 ? tint[1] : tint[0] });
          }
          for (let i = 0; i < Math.round(8 * pk); i++) {
            const a = dir + lerp(-1, 1, R()), sp = lerp(80, 300, R());
            emit.push({ t0: ts + 40 + R() * 80, x: m.x, y: m.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, k: 1.5, g: -60, life: lerp(400, 800, R()), size: lerp(1.5, 3, R()), shape: 'dot', c: tint[2] });
          }
        }
      } else if (P.fx === 'blade' && A.blade) {
        // 剑身光扫 + 沿剑身迸出星屑
        sweeps.push({ side: sd.i, t0, t1: t0 + 260, blade: true });
        plan.cues.push({ t: t0, k: 'blade' });
        for (let i = 0; i < Math.round(30 * pk); i++) {
          const u = lerp(0.35, 0.95, R()), q0 = A.blade[0], q1 = A.blade[1];
          const pt = [lerp(q0[0], q1[0], u), lerp(q0[1], q1[1], u)];
          const tt = t0 + u * 180;
          const cam = evalTrack(sd.cam, tt, EZ, {}), pane = sd.pane ? evalTrack(sd.pane, tt, EZ, {}) : null;
          const m = srcToDesign(sd.F, P, cam, pane, pt[0], pt[1], {});
          const a = -Math.PI / 2 + lerp(-1.3, 1.3, R()), sp = lerp(120, 520, R());
          emit.push({ t0: tt, x: m.x, y: m.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, k: 2.4, g: 120, life: lerp(380, 720, R()), size: lerp(2, 5.5, R()), shape: 'star', c: R() < 0.5 ? tint[0] : tint[2] });
        }
        const tip = anchorDesign(sd, t0 + 180);
        flares.push({ x: tip.x, y: tip.y, t0: t0 + 150, d: 260, s0: 0.4, s1: 1.8, c: 'cool' });
      } else if (P.fx === 'orb' && A.orb) {
        const o = anchorDesign(sd, t0);
        plan.cues.push({ t: t0, k: 'orb' });
        flares.push({ x: o.x, y: o.y, t0, d: 320, s0: 0.4, s1: 2.2, c: 'warm' });
        for (let i = 0; i < Math.round(26 * pk); i++) { const a = R() * Math.PI * 2, sp = lerp(100, 420, R()); emit.push({ t0: t0 + R() * 120, x: o.x, y: o.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, k: 2.2, g: 0, life: lerp(400, 800, R()), size: lerp(2, 4.5, R()), shape: 'star', c: R() < 0.5 ? tint[0] : tint[1] }); }
      }
    }
    function focusLines(arr, R2, t0, d, at, k) {
      const n = Math.round(30 * k);
      for (let i = 0; i < n; i++) arr.push({ t0, d, ang: (i / n) * Math.PI * 2 + R2() * 0.15, w: lerp(0.006, 0.02, R2()), r0: lerp(0.32, 0.55, R2()), at });
    }

    /* ---------- 帧函数（纯：t → 画面） ---------- */
    if (useCv) {
      const sprites = flareSprites(doc, tone, spec);
      const lineSprite = lineGrad(doc);
      const tmpCam = {}, tmpPane = {};
      plan.frame = (t, gB, gF, kF) => {
        // —— 后画布：速度线
        if (gB) {
          for (const L of lines) {
            if (t < L.t0 || t > L.t1) continue;
            const env = sstep(L.t0, L.t0 + 160, t) * (1 - sstep(L.t1 - 220, L.t1, t));
            if (env <= 0.01) continue;
            const span = DW + L.len;
            let x = ((L.ph + (t - L.t0) * L.v) % span);
            x = L.dir < 0 ? DW - x : x - L.len;
            if (L.half === 'L' && x > 780) continue;
            if (L.half === 'R' && x + L.len < 820) continue;
            gB.globalAlpha = L.a * env;
            gB.save(); gB.translate(x, L.y); if (L.dir < 0) { gB.scale(-1, 1); gB.translate(-L.len, 0); }
            gB.drawImage(tinted(lineSprite, L.c), 0, -L.th / 2, L.len, L.th);
            gB.restore();
          }
          gB.globalAlpha = 1;
        }
        if (!gF) return;
        // —— 前画布：形变立绘（high）
        for (const sd of plan.sides) {
          if (!sd || !sd.canvasFig || !sd.img) continue;
          drawFigure(gF, sd, t, kF, tmpCam, tmpPane);
        }
        // 光扫（只扫画布里的立绘）
        if (hi) for (const sw of sweeps) {
          const sd = plan.sides[sw.side];
          if (!sd || !sd.canvasFig || t < sw.t0 || t > sw.t1) continue;
          const u = (t - sw.t0) / (sw.t1 - sw.t0);
          gF.save();
          gF.globalCompositeOperation = 'source-atop';
          const cam = evalTrack(sd.cam, t, EZ, tmpCam), pane = sd.pane ? evalTrack(sd.pane, t, EZ, tmpPane) : null;
          let x0, y0, x1, y1;
          if (sw.blade && sd.P.anchors.blade) {
            const q0 = sd.P.anchors.blade[0], q1 = sd.P.anchors.blade[1];
            const a = srcToDesign(sd.F, sd.P, cam, pane, q0[0], q0[1], {}), b = srcToDesign(sd.F, sd.P, cam, pane, q1[0], q1[1], {});
            x0 = a.x; y0 = a.y; x1 = b.x; y1 = b.y;
          } else { x0 = sd.F.ex - 700; y0 = sd.F.ey + 300; x1 = sd.F.ex + 700; y1 = sd.F.ey - 300; }
          const cx = lerp(x0, x1, u), cy = lerp(y0, y1, u);
          const g = gF.createLinearGradient(cx - 120, cy - 60, cx + 120, cy + 60);
          g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,252,240,' + (0.55 * Math.sin(u * Math.PI)).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
          gF.fillStyle = g; gF.fillRect(0, 0, DW, DH);
          gF.restore();
        }
        // 集中线
        for (const f of focus) {
          if (t < f.t0 || t > f.t0 + f.d) continue;
          const u = (t - f.t0) / f.d, al = (1 - u) * 0.55;
          let cx = 800, cy = 450;
          if (f.at === 'anchor0' && plan.sides[0]) { const p = anchorDesign(plan.sides[0], f.t0); cx = p.x; cy = p.y; }
          else if (f.at && f.at.x != null) { cx = f.at.x; cy = f.at.y; }
          const R0 = 1100 * lerp(f.r0, f.r0 * 0.7, u), R1 = 1900;
          gF.fillStyle = rgba(tone.main, al.toFixed(3));
          gF.beginPath();
          gF.moveTo(cx + Math.cos(f.ang - f.w) * R1, cy + Math.sin(f.ang - f.w) * R1);
          gF.lineTo(cx + Math.cos(f.ang) * R0, cy + Math.sin(f.ang) * R0);
          gF.lineTo(cx + Math.cos(f.ang + f.w) * R1, cy + Math.sin(f.ang + f.w) * R1);
          gF.closePath(); gF.fill();
        }
        // A 风格的刃与冲击星（普通混合，靠深描边 + 三阶读出来）
        for (const b of blades) {
          const u = (t - b.t0) / b.d; if (u < 0 || u > 1) continue;
          const grow = sstep(0, 0.3, u), al = 1 - sstep(0.55, 1, u);
          const ex = lerp(b.x0, b.x1, grow), ey = lerp(b.y0, b.y1, grow), dx = ex - b.x0, dy = ey - b.y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
          const mx = (b.x0 + ex) / 2, my = (b.y0 + ey) / 2, k1 = b.w * 2.2 * grow, k2 = b.w * 0.85 * grow;
          const crescent = (o1, o2) => { gF.beginPath(); gF.moveTo(b.x0, b.y0); gF.quadraticCurveTo(mx + nx * o1, my + ny * o1, ex, ey); gF.quadraticCurveTo(mx + nx * o2, my + ny * o2, b.x0, b.y0); gF.closePath(); };
          gF.globalAlpha = al;
          crescent(k1, k2); gF.lineJoin = 'round'; gF.lineWidth = 6; gF.strokeStyle = toneOf(b.c, -0.6); gF.stroke();
          gF.fillStyle = toneOf(b.c, -0.15); gF.fill();
          crescent(k1, (k1 + k2) / 2); gF.fillStyle = b.c; gF.fill();
          if (u < 0.4) { crescent(k1 * 0.96, k1 * 0.8); gF.fillStyle = toneOf(b.c, 0.8); gF.fill(); }   // 刃口最热的一线
        }
        for (const b of bursts) {
          const u = (t - b.t0) / b.d; if (u < 0 || u > 1) continue;
          const tq = b.t0 + Math.floor((t - b.t0) / 41.67) * 41.67, uq = clamp((tq - b.t0) / b.d, 0, 1);   // 有限动画：1/24 s 一档
          const r = lerp(b.r0, b.r1, 1 - Math.pow(1 - Math.min(1, uq / 0.45), 3)), al = 1 - sstep(0.5, 1, u);
          const blade = (a, len, w) => { const ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca; gF.beginPath(); gF.moveTo(b.x - px * w, b.y - py * w);
            gF.quadraticCurveTo(b.x + ca * len * 0.5 - px * w * 1.15, b.y + sa * len * 0.5 - py * w * 1.15, b.x + ca * len, b.y + sa * len);
            gF.quadraticCurveTo(b.x + ca * len * 0.5 + px * w * 1.15, b.y + sa * len * 0.5 + py * w * 1.15, b.x + px * w, b.y + py * w); gF.closePath(); };
          gF.globalAlpha = al; gF.lineJoin = 'round';
          for (let pass = 0; pass < 3; pass++) {
            for (let i = 0; i < b.n; i++) {
              const a = b.rot + (i / b.n) * Math.PI * 2, long = i % 2 === 0, c = long ? b.cA : b.cB, len = r * (long ? 1 : 0.64), w = r * (long ? 0.13 : 0.1);
              if (pass === 0) { blade(a, len, w); gF.lineWidth = 6; gF.strokeStyle = toneOf(c, -0.6); gF.stroke(); }
              else if (pass === 1) { blade(a, len, w); gF.fillStyle = toneOf(c, -0.12); gF.fill(); blade(a, len * 0.82, w * 0.62); gF.fillStyle = c; gF.fill(); }
              else if (u < 0.35) { blade(a, len * 0.5, w * 0.35); gF.fillStyle = toneOf(c, 0.85); gF.fill(); }   // 芯只在热的时候、只在刃根
            }
          }
        }
        gF.globalAlpha = 1;
        gF.globalCompositeOperation = 'lighter';
        // 星辉流
        for (const s of streams) {
          if (t < s.t0) continue;
          const u = (t - s.t0) / s.d;
          if (u > 1) continue;
          for (let k2 = 0; k2 < 3; k2++) {
            const v = clamp(u - k2 * 0.05, 0, 1), iv = 1 - v;
            const x = iv * iv * s.x0 + 2 * iv * v * s.cx + v * v * s.x1, y = iv * iv * s.y0 + 2 * iv * v * s.cy + v * v * s.y1;
            gF.globalAlpha = (k2 ? 0.45 / k2 : 1) * sstep(0, 0.08, u) * (1 - sstep(0.92, 1, u));
            dot(gF, sprites, x, y, s.size * (k2 ? 0.7 : 1), s.c, 'star');
          }
        }
        // 粒子（解析解：带阻尼的初速 + 重力）
        for (const p of emit) {
          const age = t - p.t0;
          if (age < 0 || age > p.life) continue;
          const a = age / 1000, e = Math.exp(-p.k * a), q = (1 - e) / p.k;
          const x = p.x + p.vx * q, y = p.y + p.vy * q + 0.5 * p.g * a * a;
          const u = age / p.life;
          gF.globalAlpha = (1 - u) * (1 - u) * 0.95 + 0.05 * (1 - u);
          if (p.shape === 'streak') {
            const vx = p.vx * e, vy = p.vy * e + p.g * a, sp = Math.hypot(vx, vy) || 1, ln = clamp(sp * 0.03, 4, 34);
            gF.strokeStyle = p.c; gF.lineWidth = p.size; gF.lineCap = 'round';
            gF.beginPath(); gF.moveTo(x, y); gF.lineTo(x - vx / sp * ln, y - vy / sp * ln); gF.stroke();
          } else dot(gF, sprites, x, y, p.size * (1 - u * 0.4), p.c, p.shape);
        }
        // 闪光
        for (const f of flares) {
          if (t < f.t0 || t > f.t0 + f.d) continue;
          const u = (t - f.t0) / f.d, fl = f.c === 'warm' || f.c === 'cool' ? (0.6 + 0.4 * Math.abs(Math.sin(u * Math.PI * 3))) : 1;
          const s = lerp(f.s0, f.s1, Math.sqrt(u)) * fl;
          gF.globalAlpha = (1 - u) * (1 - u);
          const sp = sprites[f.c] || sprites.white, sz = 128 * s;
          gF.drawImage(sp, f.x - sz / 2, f.y - sz / 2, sz, sz);
        }
        // 冲击环
        for (const r of rings) {
          if (t < r.t0 || t > r.t0 + r.d) continue;
          const u = (t - r.t0) / r.d, e2 = 1 - (1 - u) * (1 - u) * (1 - u);
          gF.globalAlpha = (1 - u) * 0.9;
          gF.strokeStyle = r.c; gF.lineWidth = r.w * (1 - u * 0.7);
          gF.beginPath(); gF.ellipse(r.x, r.y, lerp(r.r0, r.r1, e2), lerp(r.r0, r.r1, e2) * 0.62, 0, 0, Math.PI * 2); gF.stroke();
        }
        gF.globalAlpha = 1; gF.globalCompositeOperation = 'source-over';
      };
    }

    /** 局部形变立绘：静止格一次画（并集裁切），摆动格逐三角仿射（只取该格的源矩形，填充量 ≈ 格面积）。 */
    function drawFigure(g, sd, t, kF, tmpCam2, tmpPane2) {
      const P = sd.P, rig = sd.s.rig, img = sd.img, F = sd.F;
      const cam = evalTrack(sd.cam, t, EZ, tmpCam2), pane = sd.pane ? evalTrack(sd.pane, t, EZ, tmpPane2) : { x: 0, y: 0 };
      if (cam.o <= 0.01) return;
      // 源图像素 → 设计坐标的仿射（取景 + 镜像 + cam + pane），写成 [a, b, c, d, e, f]
      const c = Math.cos(cam.r * Math.PI / 180), s = Math.sin(cam.r * Math.PI / 180), S = F.s0 * cam.s;
      const fx = F.flip ? -1 : 1;
      // 设计点 = R·S·(F.left + fx'·x·s0 − ex, …) + ex + cam + pane
      const ox = (F.flip ? F.left + P.w * F.s0 : F.left) - F.ex, oy = F.top - F.ey;
      const a = c * S * fx, b = s * S * fx, cc = -s * S, d = c * S;
      const e = F.ex + cam.x + pane.x + (c * ox - s * oy) * cam.s, f = F.ey + cam.y + pane.y + (s * ox + c * oy) * cam.s;
      g.save();
      g.globalAlpha = cam.o;
      // 面板裁切
      if (sd.poly) { g.beginPath(); sd.poly.forEach((q, i) => (i ? g.lineTo(q[0] + pane.x, q[1] + pane.y) : g.moveTo(q[0] + pane.x, q[1] + pane.y))); g.closePath(); g.clip(); }
      if (!rig) { g.transform(a, b, cc, d, e, f); g.drawImage(img, 0, 0, P.w, P.h); fadeEdges(g, P); g.restore(); return; }
      const ts = t / 1000, gust = sstep(0, 0.35, ts) * (1 - sstep(0.35, 1.1, ts));   // 冲入时的风：发梢向后甩
      sd._sc = sd._sc || {};
      swayField(rig, P, ts, 1, gust, sd._sc);
      g.transform(a, b, cc, d, e, f);
      const tris = warpDraw(g, img, P, rig, sd._sc, 0.6 / Math.max(0.05, S * kF));
      fadeEdges(g, P);
      stats.tris = tris;
      g.restore();
    }
    return plan;
  }

  /* ---------- 精灵 ---------- */
  let spriteCache = null;
  function flareSprites(d, tone, spec) {
    const key = [tone.main, spec.tintWarm, spec.tintCool].join('|');
    if (spriteCache && spriteCache.key === key) return spriteCache;
    const mk = (core, glow, star) => {
      const c = d.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      rg.addColorStop(0, rgba(core, 1)); rg.addColorStop(0.16, rgba(core, 0.9)); rg.addColorStop(0.4, rgba(glow, 0.35)); rg.addColorStop(1, rgba(glow, 0));
      g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
      if (star) {
        g.globalCompositeOperation = 'lighter';
        for (const [w, h] of [[62, 3.2], [3.2, 62], [30, 2], [2, 30]]) {
          const lg = g.createRadialGradient(64, 64, 0, 64, 64, Math.max(w, h));
          lg.addColorStop(0, rgba(core, 0.95)); lg.addColorStop(1, rgba(glow, 0));
          g.save(); g.translate(64, 64); if (w === 30 || w === 2) g.rotate(Math.PI / 4);
          g.fillStyle = lg; g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); g.fill(); g.restore();
        }
      }
      return c;
    };
    const warm = spec.tintWarm || ['#fff4d6', '#ffb347'], cool = spec.tintCool || ['#fffaf0', '#d9c99a'];
    spriteCache = { key, warm: mk(warm[0], warm[1], true), cool: mk(cool[0], cool[1], true), white: mk('#ffffff', tone.main, true), dots: new Map() };
    return spriteCache;
  }
  function dot(g, sprites, x, y, size, color, shape) {
    let sp = sprites.dots.get(color + shape);
    if (!sp) {
      const c = doc.createElement('canvas'); c.width = c.height = 32;
      const q = c.getContext('2d');
      const rg = q.createRadialGradient(16, 16, 0, 16, 16, 16);
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, rgba(color, 0.95)); rg.addColorStop(1, rgba(color, 0));
      q.fillStyle = rg; q.fillRect(0, 0, 32, 32);
      if (shape === 'star') { q.fillStyle = 'rgba(255,255,255,0.9)'; q.beginPath(); q.moveTo(16, 1); q.lineTo(18, 14); q.lineTo(31, 16); q.lineTo(18, 18); q.lineTo(16, 31); q.lineTo(14, 18); q.lineTo(1, 16); q.lineTo(14, 14); q.closePath(); q.fill(); }
      sprites.dots.set(color + shape, sp = c);
    }
    const s = size * 3.2;
    g.drawImage(sp, x - s / 2, y - s / 2, s, s);
  }
  function lineGrad(d) {
    const c = d.createElement('canvas'); c.width = 256; c.height = 4;
    const g = c.getContext('2d'), lg = g.createLinearGradient(0, 0, 256, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.75, 'rgba(255,255,255,0.9)'); lg.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = lg; g.fillRect(0, 0, 256, 4);
    c._tint = new Map();
    return c;
  }
  function tinted(base, color) {
    let t = base._tint.get(color);
    if (!t) {
      t = doc.createElement('canvas'); t.width = base.width; t.height = base.height;
      const g = t.getContext('2d'); g.drawImage(base, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height);
      base._tint.set(color, t);
    }
    return t;
  }

  return { el: root, play, skip, busy, seek, resume, setRate, preload, destroy, stats, get playing() { return cur ? { kind: cur.plan && stats.last && stats.last.kind, t: cur.master.currentTime, dur: cur.plan.dur } : null; } };
}

/** 单测 / 小样用：同一 spec 的演出时长（不建 DOM）。 */
function cutinDuration(kind, quality) {
  if (quality === 'still') return 650;
  return { solo: 1500, flash: 950, duo: 1200, duoShort: 700, combo: 1700, boss: 1900 }[kind] || 0;
}

export { createCutin, cutinDuration, frameOf, srcToDesign, evalTrack, norm, bezier, swayField, warpDraw, KINDS, mix };
