/* 演员渲染器（A 运行时岗）：一页一个——一块画布 + 一个 WebGL2 上下文 + 一个限帧循环，所有演员都画在里面。
 * 规格：doc/twin-spire/dev/演员系统_v1.md §1、§4、§7；接口见 contracts.js §4 ActorRenderer。
 *
 * 每帧：逐个演员 update（推进时间、求姿势；逐个 try/catch，出错的隐藏并记 window.__errors，其他照常）→ 按脚底 y 由远到近插入排序 →
 *   begin（整块画布 clear 一次）→ 全部影子 → 逐个演员的残影 + 部件（每部件一次 draw）。不 readPixels、不 getError、帧里不建 GPU 资源。
 * 帧率（loop.js）：有动作 / 眨眼 / 表情收尾 / 闪白 / 动作后 0.6 秒 = 30fps；只有待机 = 15fps（smoothPlayback：待机 30 / 动作 60）；idleMode 'still' 或 prefers-reduced-motion
 *   时待机 0fps（画完停）；页面隐藏 / setActive(false) / 速度 0 / 没有演员 = 停（零 rAF、零计时器）。
 * 视图：画布覆盖设计坐标矩形 rect（缺省 DEFAULT_VIEW_RECT）；画布像素 = rect × k × dpr（dpr 封顶 2，总像素封顶 3.2 MP）。
 * 托管模式（opts.host，统一渲染 v1）：不建画布 / 上下文 / 循环，作为全局舞台（src/render/stage.js）的一个世界层：
 *   GL = host.mesh（同一个上下文），视图 = host.view（舞台按留黑 / 缩放维护），帧由舞台的循环驱动：舞台每帧调 layer.update(dt)、layer.draw(pass)；
 *   影子画进场景 FBO，每个演员先把全部部件合成进 scratch，再由舞台整体做描边 / 轮廓光 / 环境染色（美术坑 U3）。帧率口径不变（layer.wantFps）。
 */
import { LOOP, DEFAULT_VIEW_RECT } from './contracts.js';
import { createRenderer as createGL, createMesh } from './mesh_rig.js';
import { createLoop } from './loop.js';
import { validateRig, buildTemplate, rigFiles, checkTextures } from './rig.js';
import { getMotion } from './motions/index.js';
import { defaultSource, alphaThumb } from './loader.js';
import { createActor } from './actor.js';
import { bakePatternTexSliced } from './variant/pattern.js';
import { withReshape, reshapeOverrides } from './reshape.js';
import { resolveAlt, altOverrides } from './alt.js';
import { planBatches } from './batch.js';

const KEY = '__tsActorRenderer';   // 挂 globalThis：热更新后模块分裂成两份时也只认一个（性能工程/坑.md #16）

/** 脚下软影贴图（128×32，预乘 alpha）：骨骼试水的径向渐变 rgba(4,6,14) .54 → .216@0.6 → 0。 */
function shadowPixels() {
  const w = 128, h = 32, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = Math.hypot((x + 0.5 - 64) / 64, (y + 0.5 - 16) / 16);
    const a = r >= 1 ? 0 : r < 0.6 ? 0.54 + (0.216 - 0.54) * (r / 0.6) : 0.216 * (1 - (r - 0.6) / 0.4);
    const o = (y * w + x) * 4;
    d[o] = Math.round(4 * a); d[o + 1] = Math.round(6 * a); d[o + 2] = Math.round(14 * a); d[o + 3] = Math.round(255 * a);
  }
  return { width: w, height: h, data: d };
}

/** 当前唯一的渲染器（没有返回 null）。 */
export function getActorRenderer() {
  const r = globalThis[KEY];
  return r && !r.disposed ? r : null;
}

/** 模块级便捷函数 = 当前唯一渲染器的 loadActor；没有渲染器时抛错。 */
export function loadActor(id, opts) {
  const r = getActorRenderer();
  if (!r) throw new Error('loadActor：还没有演员渲染器（先 createActorRenderer(canvas)）');
  return r.loadActor(id, opts);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} [opts]  RendererOpts（contracts.js）另加：
 *   onFrame(r)  每画完一帧调一次（演示页画骨骼 / 写 stats 用）；
 *   env         { now, raf, caf, setTimeout, clearTimeout, doc, win }（node 单测注入假时钟 / 假文档）；
 *   lodBias     纹理 lod 偏移（缺省 −0.3）；
 *   reshape     比例方案覆盖表 { 演员 id: 方案名 | null }（缺省读 URL ?reshape= / localStorage 'ts.actors.reshape'，见 reshape.js）。
 *   alt         资产版本覆盖表 { 演员 id: 版本名 }（缺省读 URL ?gunnerSd= / ?actorAlt= / localStorage 'ts.actors.alt'，见 alt.js；菲尔 v4 ↔ 旧 4.4 头身）。
 */
export function createActorRenderer(canvas, opts = {}) {
  if (getActorRenderer()) throw new Error('createActorRenderer：一页只能有一个演员渲染器（先 dispose 旧的）');
  if (!canvas) throw new Error('createActorRenderer：需要 canvas');
  const env = opts.env || {};
  const H = opts.host || null;          // 托管：全局舞台
  const doc = env.doc !== undefined ? env.doc : (typeof document !== 'undefined' ? document : null);
  const win = env.win !== undefined ? env.win : (typeof window !== 'undefined' ? window : null);
  const perfNow = env.now || (() => globalThis.performance.now());
  const source = opts.source || defaultSource();
  // 帧率口径（演员接入说明「帧率口径」）：smoothPlayback = 演示页与正式战斗（制作人 2026-11-20 定）待机 30 / 动作 60，按屏幕刷新挑帧；
  // 不开 = 待机 15 / 动作 30，计时器排时间槽（actors_lab 与单测用）。两种都是页面隐藏 / setActive(false) / 没有演员时零 rAF、零计时器。
  const idleFps = opts.smoothPlayback ? 30 : LOOP.FPS_IDLE;
  const actionFps = opts.smoothPlayback ? 60 : LOOP.FPS_ACT;

  let disposed = false, active = true, speed = 1, idleMode = opts.idleMode === 'breathe' ? 'breathe' : 'still';
  let reduced = false;
  const tpls = new Map(), loading = new Map();
  let patP = null;                      // 敌人变体的花纹图集：第一个带变体的模板加载时在空闲期分片烘一次（全页共用；Promise）
  // 让出主线程（性能 2026-11-21）：模板加载里的同步重活（缩略 alpha、遮罩、装饰、上传纹理）各自落在单独的宏任务里，不在一个微任务检查点里连成长任务。
  // 只在真浏览器里让（node 单测 / 注入环境没有 window → 直接往下走，不碰假时钟）。
  const yieldTask = !win || opts.env ? () => undefined
    : globalThis.scheduler && typeof globalThis.scheduler.yield === 'function' ? () => globalThis.scheduler.yield()
      : () => new Promise((res) => setTimeout(res, 0));
  const actors = [], order = [];
  const warns = [];
  const V = H ? H.view : { pk: 1, rx: 0, ry: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, k: 1, dpr: 1, cw: 1, ch: 1 };
  const ST = { fps: 0, frameMs: 0, draws: 0, frames: 0, cost: 0, t0: 0 };
  const reportedMsgs = new Set();

  function warn(msg) {
    warns.push(msg);
    if (warns.length > 50) warns.shift();
    if (typeof console !== 'undefined') console.warn(msg);
  }
  function report(e, a) {
    const msg = '[actors]' + (a ? ' ' + a.id + '/' + a.ref : '') + ' ' + String((e && e.message) || e);
    const errs = globalThis.__errors;
    if (Array.isArray(errs)) errs.push(msg);
    if (!reportedMsgs.has(msg)) { reportedMsgs.add(msg); if (typeof console !== 'undefined') console.error(msg, e && e.stack ? e.stack : ''); }
  }

  // —— GL ——
  const gl = H ? H.mesh : createGL({
    canvas, fixedSize: true, lodBias: opts.lodBias,
    onRestored: (ok) => {
      if (!ok || disposed) return;
      try {
        for (const t of tpls.values()) for (const im of t.images) gl.upload(im);
        gl.upload(shadowImg);
        for (const a of actors) prepare(a);
      } catch (e) { report(e); }
      requestDraw();
    },
  });
  if (!gl.ok) warn('[actors] WebGL 不可用：' + gl.error + '（演员只推进时间、不画）');
  const onRestoredHosted = () => {          // 托管：舞台的上下文恢复后通知（mesh_rig 已重建程序）
    if (disposed) return;
    try {
      for (const t of tpls.values()) for (const im of t.images) gl.upload(im);
      gl.upload(shadowImg);
      for (const a of actors) prepare(a);
    } catch (e) { report(e); }
  };
  const shadowImg = shadowPixels();
  const shadowMesh = createMesh({ x: 0, y: 0, w: 1, h: 1, cols: 1, rows: 1, bones: [0] });
  if (gl.ok) gl.upload(shadowImg);

  const hidden = () => (H ? false : !!(doc && doc.hidden));

  // —— 循环 ——
  const loop = H ? {
    kick: () => H.kick(), stop: () => {}, run: () => H.kick(),
    get running() { return !!H.running; }, get fps() { return H.fps || 0; }, counts: H.counts || { frames: 0, rafs: 0, timers: 0 },
  } : createLoop({
    onFrame: (dt) => frame(dt),
    wantFps,
    syncToDisplay: opts.smoothPlayback,
    onError: (e) => report(e),
    env: { now: env.now, raf: env.raf, caf: env.caf, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout },
  });

  function wantFps() {
    if (disposed || !active || speed <= 0 || hidden()) return 0;
    let any = false, busy = false;
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a._busy()) { busy = true; break; }
      if (a._alive()) any = true;
    }
    if (busy) return actionFps;
    if (!any || idleMode === 'still' || reduced) return 0;
    return idleFps;
  }

  function requestDraw() {
    if (disposed || !active || hidden()) return;
    loop.kick();
  }

  function fail(a, e) {
    report(e, a);
    try { a._fail(); } catch (e2) { /* 已经坏了 */ }
  }

  function step(dt) {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      try { a._update(dt); } catch (e) { fail(a, e); }
    }
    // 按脚底 y 插入排序（远 → 近）；order 只在 spawn / destroy 时重建
    for (let i = 1; i < order.length; i++) {
      const a = order[i], y = a.y;
      let j = i - 1;
      while (j >= 0 && order[j].y > y) { order[j + 1] = order[j]; j--; }
      order[j + 1] = a;
    }
  }
  function frameStat(t0) {
    const t1 = perfNow();
    ST.cost += t1 - t0; ST.frames++;
    if (!ST.t0) ST.t0 = t0;
    if (t1 - ST.t0 >= 1000) { ST.fps = (ST.frames * 1000) / (t1 - ST.t0); ST.frameMs = ST.cost / ST.frames; ST.frames = 0; ST.cost = 0; ST.t0 = t1; }
    if (opts.onFrame) { try { opts.onFrame(api); } catch (e) { report(e); } }
  }

  /* —— 托管层（全局舞台调）：update → draw(pass)。pass 见 src/render/stage.js 的 Pass —— */
  const BOX = new Float32Array(4);
  let layerT0 = 0;
  const layer = {
    id: 'actors',
    wantFps,
    busy() { if (disposed || !active || speed <= 0) return false; for (let i = 0; i < actors.length; i++) if (actors[i]._busy()) return true; return false; },
    update(dt) { if (disposed || !active) return; layerT0 = perfNow(); step(dt); },
    draw(pass) {
      if (disposed || !active || !gl.ok) return;
      let draws = 0;
      pass.raw((R) => {
        for (let i = 0; i < order.length; i++) { const a = order[i]; try { a._drawShadow(R, V, shadowImg, pass.shadowTint); } catch (e) { fail(a, e); } }
        draws += R.draws;
      });
      for (let i = 0; i < order.length; i++) {
        const a = order[i];
        if (!a._visible()) continue;
        try {
          pass.litActor(a, (R) => { a._draw(R, V); draws += R.draws; return a._box(BOX); });
        } catch (e) { fail(a, e); }
      }
      ST.draws = draws;
      frameStat(layerT0 || perfNow());
    },
    restored: onRestoredHosted,
  };

  function frame(dt) {
    const t0 = perfNow();
    step(dt);
    let draws = 0;
    if (gl.ok && gl.begin(0, 0, V.cw, V.ch)) {
      for (let i = 0; i < order.length; i++) { const a = order[i]; try { a._drawShadow(gl, V, shadowImg); } catch (e) { fail(a, e); } }
      for (let i = 0; i < order.length; i++) { const a = order[i]; try { a._draw(gl, V); } catch (e) { fail(a, e); } }
      draws = gl.draws;
    }
    ST.draws = draws;
    frameStat(t0);
  }

  // —— 页面隐藏 / 减少动态 ——
  const onVis = () => { if (hidden()) loop.stop(); else requestDraw(); };
  if (!H && doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
  const mq = opts.followSystemMotion !== false && typeof win?.matchMedia === 'function'
    ? win.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const onMq = (e) => { reduced = !!e.matches; requestDraw(); };
  if (mq) { reduced = !!mq.matches; if (mq.addEventListener) mq.addEventListener('change', onMq); }

  // —— 模板 ——
  function ensure(id) {
    const t = tpls.get(id);
    if (t) return Promise.resolve(t);
    const l = loading.get(id);
    if (l) return l;
    const p = (async () => {
      // 资产版本（alt.js：菲尔 v4 缺省，?gunnerSd=v2 回旧 4.4 头身）：换目录读 rig 和图，id 不变（动作模块 / 锚点 / 站位照旧）
      let rig0 = await source.rig(id), dir = id;
      const alt = resolveAlt(rig0, opts.alt || altOverrides());
      if (alt && alt.unknown) warn('[actors] ' + id + ' 没有资产版本 ' + alt.key + '（rig.alt.dirs），按缺省目录');
      else if (alt) { dir = alt.dir; rig0 = Object.assign({}, await source.rig(dir), { id }); }
      let rig = withReshape(rig0, opts.reshape || reshapeOverrides());   // 比例方案开关（reshape.js：URL ?reshape= / localStorage / rig.reshape）
      if (typeof rig.reshape === 'string' && !(rig.reshapes && rig.reshapes[rig.reshape])) {   // 例：v4 没有 reshapes.q（程序比例方案只对旧图有效）→ 忽略，不抛错
        warn('[actors] ' + id + '（' + dir + '）没有比例方案 ' + rig.reshape + '，按原比例');
        rig = Object.assign({}, rig, { reshape: null });
      }
      validateRig(rig);
      if (rig.id !== id) warn('[actors] ' + id + '/rig.json 的 id 写的是 ' + rig.id);
      const motion = getMotion(rig.motion);
      if (!motion) throw new Error('[rig ' + id + '] motion：动作模块 ' + rig.motion + ' 没有登记（src/actors/motions/index.js）');
      const files = rigFiles(rig), partFiles = new Set(rig.parts.map((q) => q.name + '.png'));
      const imgs = await Promise.all(files.map((f) => source.image(dir, f).then((im) => im, (e) => {
        if (partFiles.has(f)) throw e;
        warn('[actors] ' + id + ' 表情图 ' + f + ' 读不到，按常态脸：' + ((e && e.message) || e));
        return null;
      })));
      const map = Object.create(null), sizes = Object.create(null);
      files.forEach((f, i) => { map[f] = imgs[i]; if (imgs[i]) sizes[f] = { w: imgs[i].width, h: imgs[i].height }; });
      for (const s of checkTextures(rig, sizes)) if (!/缺图/.test(s)) warn('[actors] ' + id + ' 纹理：' + s);
      await yieldTask();
      const tpl = buildTemplate(rig, motion, (name) => (map[name + '.png'] ? alphaThumb(map[name + '.png']) : null));
      for (const q of tpl.parts) q.img = map[q.file];
      // 敌人变体（src/actors/variant）：身体部件挂区域遮罩；加载源给模板级变体参数（外观 + 区域统计 + 色板）
      for (const q of tpl.parts) if (!q.deco) q.mask = map['mask_' + q.name + '.png'] || null;
      await yieldTask();
      tpl.var = typeof source.variant === 'function' ? await source.variant(id, rig, tpl) : null;
      if (tpl.var && gl.ok) {
        if (!patP) patP = bakePatternTexSliced(8).then((tex) => { if (!disposed && gl.ok) gl.setPattern(tex); });
        await patP;
      }
      tpl.faces.file.forEach((f, i) => { tpl.faces.img[i] = map[f] || null; });
      tpl.images = Array.from(new Set(imgs.filter(Boolean)));
      if (disposed) { for (const im of tpl.images) if (im.close) im.close(); throw new Error('[actors] 渲染器已 dispose，' + id + ' 的加载作废'); }
      if (gl.ok) for (const im of tpl.images) { await yieldTask(); if (disposed) throw new Error('[actors] 渲染器已 dispose，' + id + ' 的加载作废'); gl.upload(im); }
      tpl.batches = planBatches(tpl);
      if (tpl.batches) {
        const atlas = tpl.batches[0].img;
        try {
          if (gl.ok) gl.upload(atlas);
          tpl.images.push(atlas);
        } catch (e) {
          tpl.batches = null;
          warn('[actors] ' + id + ' 灯件图集不可用，逐件绘制：' + e.message);
        }
      }
      tpls.set(id, tpl);
      return tpl;
    })();
    loading.set(id, p);
    p.then(() => loading.delete(id), () => loading.delete(id));
    return p;
  }

  function prepare(a) {
    if (!gl.ok) return;
    const g = a._gpu;
    for (const I of g.inst) gl.prepare(I);
    if (g.binst) for (const I of g.binst) gl.prepare(I);
    for (const I of g.finst) if (I) gl.prepare(I);
    for (const set of g.ginst) for (const I of set) if (I) gl.prepare(I);
    if (g.shInst) gl.prepare(g.shInst);
  }
  function unprepare(a) {
    const g = a._gpu;
    for (const I of g.inst) gl.releaseInstance(I);
    if (g.binst) for (const I of g.binst) gl.releaseInstance(I);
    for (const I of g.finst) if (I) gl.releaseInstance(I);
    for (const set of g.ginst) for (const I of set) if (I) gl.releaseInstance(I);
    if (g.shInst) gl.releaseInstance(g.shInst);
  }

  const host = {
    now: perfNow,
    speed: () => speed,
    live: () => !disposed && active && speed > 0,
    kick: requestDraw,
    report, warn,
    view: V,
    shadowMesh,
    /** 托管时由舞台给：星潮吹动发梢 / 披风的目标转角（弧度，按演员位置与种子错相）；不托管为 null。 */
    wind: H && H.wind ? H.wind : null,
    flashK: H && H.flashK > 0 ? H.flashK : 1,           // 托管时舞台给的闪白缩放
    /** 画质档（'high' | 'mid' | 'low'）：托管时读全局舞台；低档不画变体花纹与装饰。 */
    quality: () => (H && H.quality) || opts.quality || 'high',
    /** 静止待机（省电 / 减少动态）：生动性反应直接到位、不放过程（省电只画静帧）。 */
    still: () => idleMode === 'still' || reduced,
    remove(a) {
      const i = actors.indexOf(a);
      if (i < 0) return;
      actors.splice(i, 1);
      order.length = 0; for (const x of actors) order.push(x);
      const t = tpls.get(a.id);
      if (t) t.refs--;
      unprepare(a);
      requestDraw();
    },
  };

  function spawn(id, sOpts) {
    if (disposed) throw new Error('spawn：渲染器已 dispose');
    const t = tpls.get(id);
    if (!t) throw new Error('spawn：演员 ' + id + ' 的模板还没加载（先 loadActor / preload）');
    const a = createActor(host, t, sOpts || {});
    t.refs++;
    actors.push(a);
    order.length = 0; for (const x of actors) order.push(x);
    prepare(a);
    return a;
  }

  // —— 视图 ——
  function setView(v) {
    if (H) { requestDraw(); return; }       // 托管：视图归舞台管
    v = v || {};
    const r = v.rect || V.rect;
    const k = v.k > 0 ? +v.k : V.k;
    const dprIn = v.dpr > 0 ? +v.dpr : (win && win.devicePixelRatio) || 1;
    const dpr = Math.min(LOOP.DPR_MAX, dprIn);
    let pk = k * dpr;
    const px = r.w * pk * r.h * pk;
    if (px > LOOP.CANVAS_MAX_PX) pk *= Math.sqrt(LOOP.CANVAS_MAX_PX / px);
    const cw = Math.max(1, Math.round(r.w * pk)), ch = Math.max(1, Math.round(r.h * pk));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    if (canvas.style) {
      canvas.style.left = r.x + 'px'; canvas.style.top = r.y + 'px';
      canvas.style.width = r.w + 'px'; canvas.style.height = r.h + 'px';
    }
    V.rect = { x: r.x, y: r.y, w: r.w, h: r.h }; V.k = k; V.dpr = dpr;
    V.cw = cw; V.ch = ch; V.pk = cw / r.w; V.rx = r.x; V.ry = r.y;
    requestDraw();
  }

  function release(ids) {
    for (const [id, t] of Array.from(tpls)) {
      if (ids && !ids.includes(id)) continue;
      if (t.refs > 0) { if (ids) warn('[actors] release：' + id + ' 还有 ' + t.refs + ' 个实例，跳过'); continue; }
      for (const q of t.parts) gl.releaseMesh(q.mesh);
      if (t.batches) for (const b of t.batches) gl.releaseMesh(b.mesh);
      for (const m of t.faces.mesh) gl.releaseMesh(m);
      for (const im of t.images) { gl.release(im); if (im.close) im.close(); }
      tpls.delete(id);
    }
  }

  function dispose() {
    if (disposed) return;
    for (const a of actors.slice()) { try { a.destroy(); } catch (e) { report(e, a); } }
    disposed = true;
    loop.stop();
    if (!H && doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis);
    if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq);
    release();
    if (H) { if (H.detach) H.detach(layer); } else gl.dispose();   // 托管：上下文归舞台，只还自己的模板 / 实例
    if (globalThis[KEY] === api) delete globalThis[KEY];
  }

  const api = {
    get disposed() { return disposed; },
    get ok() { return gl.ok; },
    get error() { return gl.error; },
    get canvas() { return canvas; },
    get view() { return V; },
    get actors() { return actors; },
    get hosted() { return !!H; },
    /** 当前播放速度（导演时钟：顿帧 0.02×、慢放 k×，stage/cast.js 写；测试读）。 */
    get speedNow() { return speed; },
    /** 托管模式的世界层（舞台 addLayer 用）。 */
    layer,
    loadActor: (id, sOpts) => ensure(id).then(() => spawn(id, sOpts)),
    preload: (ids) => Promise.all((ids || []).map(ensure)).then(() => undefined),
    has: (id) => tpls.has(id),
    /** 演员的 range（'melee' | 'ranged'；模板没加载返回 null）。 */
    rangeOf: (id) => (tpls.has(id) ? tpls.get(id).range : null),
    spawn,
    setView,
    setActive(on) {
      on = !!on;
      if (on === active) return;
      active = on;
      if (!on) { loop.stop(); for (const a of actors.slice()) a._ffwd('cut'); }
      else requestDraw();
    },
    setSpeed(s) {
      s = s > 0 ? +s : 0;
      if (s === speed) return;
      speed = s;
      if (!s) for (const a of actors.slice()) a._ffwd();
      requestDraw();
    },
    setIdleMode(m) { idleMode = m === 'still' ? 'still' : 'breathe'; requestDraw(); },
    get idleMode() { return idleMode; },
    get active() { return active; },
    redraw() { if (disposed) return; if (H) H.kick(); else frame(0); },
    release,
    stats() {
      const g = gl.ok ? gl.stats() : { textures: 0 };
      return {
        fps: Math.round(ST.fps * 10) / 10, frameMs: Math.round(ST.frameMs * 1000) / 1000, draws: ST.draws,
        actors: actors.length, textures: g.textures, running: loop.running, fpsTarget: loop.running ? loop.fps || wantFps() : 0,
        gl: gl.ok ? 'ok' : gl.error, warnings: warns.length, loop: { frames: loop.counts.frames, rafs: loop.counts.rafs, timers: loop.counts.timers },
      };
    },
    warnings: () => warns.slice(),
    dispose,
  };
  globalThis[KEY] = api;
  if (H) { if (H.attach) H.attach(layer); } else setView({ rect: opts.rect || DEFAULT_VIEW_RECT, k: 1 });
  return api;
}
