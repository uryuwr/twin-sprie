/* 统一渲染 v1 · 纯 node 单测（不开浏览器）。
 * 运行：node src/render/test/render.test.mjs      （SELFCHECK=1 故意造一条失败，确认 FAIL 能报出来）
 * 覆盖：
 *   ① 色板生成文件与 JSON 一致（tools/sync_render_palette.mjs）；四幕都能出全部颜色；令牌覆盖识别色
 *   ② LUT：尺寸、灰阶单调、中灰不跑偏太远
 *   ③ 星潮：半径在一个周期里单调外扩、环峰在半径处、不活动时为 0、订阅回调
 *   ④ 点光：起亮 / 衰减到 0、4 槽满了顶掉最弱的、alive
 *   ⑤ 演员生动性（托管在假舞台上）：备战前倾进出缓动、省电直接到位、看一眼 1.2 秒后结束、呼吸变重、星潮风吹动弹簧骨骼；
 *      托管层 update / draw（raw 画影子、litActor 合成并返回有限包围盒）；托管时不建自己的循环 / 不 dispose 舞台的 GL
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPaletteData, renderModule } from '../../../tools/sync_render_palette.mjs';
import { PALETTE } from '../palette_data.js';
import { actRig, makeLut, lum } from '../palette.js';
import { createTide, tideRadius, TIDE, foldDist } from '../tide.js';
import { createLights } from '../lights.js';
import { createActorRenderer } from '../../actors/index.js';
import { createRenderer as createMeshGL } from '../../actors/mesh_rig.js';
import { createVfxGL } from '../vfx.js';
import { fakeGL, fakeCanvas, fakeEnv, heroRig, beastRig, registerTestMotions, fakeSource } from '../../actors/test/fakes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function ok(cond, msg, val) {
  if (cond) { pass++; return true; }
  fail++; console.log('FAIL ' + msg + (val !== undefined ? '  → ' + JSON.stringify(val) : ''));
  return false;
}
globalThis.__errors = [];

/* ① 色板 */
{
  const file = fs.readFileSync(path.join(HERE, '..', 'palette_data.js'), 'utf8');
  ok(file === renderModule(buildPaletteData()), '① palette_data.js 与色板 JSON 一致（不一致就重跑 node tools/sync_render_palette.mjs）');
  for (const k of ['1', '2', '3', '4']) {
    const r = actRig(k);
    const bad = [];
    for (const [n, v] of Object.entries(r.env)) if (!v || v.length !== 3 || !v.every(Number.isFinite)) bad.push(n);
    for (const [n, v] of Object.entries(r.light)) if (!v || v.length !== 3 || !v.every(Number.isFinite)) bad.push(n);
    ok(!bad.length, '① 第 ' + k + ' 幕颜色齐全', bad);
    ok(Math.abs(lum(r.light.amb) - 1) < 0.02, '① 第 ' + k + ' 幕环境染色只染色相（亮度 ≈ 1）', lum(r.light.amb));
  }
  ok(actRig('1', { '--c-p1': '#ff0000' }).p.p1[0] === 1, '① 令牌覆盖识别色');
  ok(actRig('9').key === '1', '① 不认识的幕回落第一幕');
  ok(PALETTE.acts['2'].palKey === '2b', '① 第二幕按 backgrounds.json 的 palKey 取 2b');
}

/* ② LUT */
{
  const N = 8, a = makeLut('1', N);
  ok(a.length === N * N * N * 4, '② LUT 尺寸');
  let mono = true, prev = -1;
  for (let i = 0; i < N; i++) { const o = ((i * N + i) * N + i) * 4, v = a[o] + a[o + 1] + a[o + 2]; if (v < prev) mono = false; prev = v; }
  ok(mono, '② 灰阶单调');
  const m = Math.round((N - 1) / 2), o = ((m * N + m) * N + m) * 4;
  ok(Math.abs(a[o] - 128) < 40 && Math.abs(a[o + 2] - 128) < 40, '② 中灰不跑偏太远', [a[o], a[o + 1], a[o + 2]]);
}

/* ③ 星潮 */
{
  let prev = -1, mono = true;
  for (let i = 0; i < 50; i++) { const r = tideRadius((i / 50) * TIDE.period); if (r < prev) mono = false; prev = r; }
  ok(mono, '③ 一个周期内半径单调外扩');
  const T = createTide();
  let calls = 0; const off = T.subscribe(() => calls++);
  T.advance(0.1, true);
  ok(Math.abs(T.at(T.radius) - 1) < 1e-6 && T.at(T.radius + 300) < 0.01, '③ 环峰在半径处、远处为 0');
  T.advance(0.1, false);
  ok(T.at(T.radius) === 0, '③ 不活动时为 0');
  off(); T.advance(0.1, true);
  ok(calls === 2, '③ 订阅回调与取消', calls);
  ok(Math.abs(foldDist(800, 318)) < 1e-9 && foldDist(800, 318 + 62) > 99.9, '③ 折隙距离：纵向按 0.62 压扁');
}

/* ④ 点光 */
{
  const L = createLights();
  L.push({ x: 100, y: 100, color: [1, 0, 0], k: 1, r: 200, dur: 260 }, 0);
  L.sample(15); const rise = L.pos[3];
  L.sample(40); const peak = L.pos[3];
  L.sample(250); const late = L.pos[3];
  L.sample(270);
  ok(rise > 0 && rise < 1 && peak > 0.9 && late < 0.05 && L.count === 0, '④ 起亮 → 峰 → 衰减到 0', { rise, peak, late });
  ok(!L.alive(300), '④ 灭了之后 alive = false');
  for (let i = 0; i < 4; i++) L.push({ x: i, y: 0, k: 1 + i, dur: 1000 }, 1000);
  const slot = L.push({ x: 99, y: 0, k: 5, dur: 1000 }, 1100);
  ok(slot === 0, '④ 4 槽满了顶掉最弱的', slot);
  ok(L.at(99, 0, 1150) > 0.1 && L.alive(1150), '④ at / alive');
}

/* ⑤ 演员生动性（托管） */
registerTestMotions();
const RIGS = { thero: () => heroRig(), tbeast: () => beastRig() };
async function hosted(o = {}) {
  const env = fakeEnv(), gl = fakeGL(), canvas = fakeCanvas(gl);
  const R = createMeshGL({ canvas, gl, fixedSize: true });
  const V = { pk: 1, rx: 0, ry: 0, rect: { x: 0, y: 0, w: 1600, h: 900 }, k: 1, dpr: 1, cw: 1600, ch: 900 };
  const H = {
    mesh: R, view: V, kicks: 0, layer: null, running: false, fps: 0, counts: { frames: 0, rafs: 0, timers: 0 },
    kick() { H.kicks++; }, attach(L) { H.layer = L; }, detach() { H.layer = null; },
    windV: 0, wind() { return H.windV; },
  };
  const r = createActorRenderer(canvas, { source: fakeSource(RIGS, ['head_shout.png']), env, idleMode: o.idleMode || 'breathe', host: H, smoothPlayback: true, followSystemMotion: false });
  await r.preload(['thero']);
  const a = r.spawn('thero', { ref: 'p1' });
  a.place({ x: 430, y: 600, s: 1, face: 1, figH: 210 });
  return { r, a, H, gl, R };
}
const step = (H, n, dt = 1 / 30) => { for (let i = 0; i < n; i++) H.layer.update(dt); };
{
  const { r, a, H, gl, R } = await hosted();
  ok(r.hosted && H.layer && typeof H.layer.draw === 'function', '⑤ 托管：演员层挂到舞台上');
  ok(H.layer.wantFps() === 30, '⑤ 托管：流畅待机帧率口径（30）', H.layer.wantFps());
  step(H, 3);
  const S = a._dbg.S, P = a._dbg.P, ch = a._dbg.tpl.B.chest * 5;
  const c0 = P[ch];
  a.react('aim', { on: true, x: 1000, y: 500 });
  ok(H.layer.busy(), '⑤ 前倾过程中算"忙"（动作帧率）');
  step(H, 30);
  ok(S.lean === 1 && !H.layer.busy(), '⑤ 1 秒内前倾到位、不再算忙', S.lean);
  ok(P[ch] - c0 > 0.05, '⑤ 前倾：胸往前转（> 3°）', P[ch] - c0);
  const root = a._dbg.tpl.R0;
  ok(P[root + 2] > 5, '⑤ 备战：根骨骼下压（膝盖由贴地反解弯）', P[root + 2]);
  a.react('aim', { on: false });
  step(H, 40);
  ok(S.lean === 0, '⑤ 取消选择后回正', S.lean);
  a.react('glance', { x: 215, y: 400 });
  ok(S.glT === 0 && H.layer.busy(), '⑤ 看一眼开始');
  step(H, 20);
  const midHead = S.glT;
  step(H, 30);
  ok(midHead > 0 && S.glT === -1, '⑤ 看一眼 1.2 秒内结束', S.glT);
  a.react('vitals', { low: true });
  step(H, 45);
  ok(S.breath === 1, '⑤ 低血量：呼吸变重到位', S.breath);
  const g0 = S.gt; step(H, 30); const rate = (S.gt - g0) / 1;
  ok(rate > 1.3, '⑤ 低血量：待机节奏变快', rate);
  a.react('vitals', { low: false }); step(H, 45);
  // 星潮风：弹簧骨骼被吹偏
  const hair = a._dbg.tpl.B.hair * 5;
  step(H, 30); const h0 = P[hair];
  H.windV = 0.08; step(H, 30); const h1 = P[hair];
  ok(Math.abs(h1 - h0) > 0.02, '⑤ 星潮风吹动头发（弹簧骨骼）', h1 - h0);
  H.windV = 0;
  // draw：raw 画影子、litActor 合成返回包围盒
  let rawN = 0, lit = 0, box = null;
  const pass = {
    shadowTint: [0.2, 0.2, 0.4],
    raw(fn) { rawN++; R.begin(0, 0, 1600, 900, true); fn(R); },
    litActor(act, drawFn) { lit++; R.begin(0, 0, 1600, 900, true); box = Array.from(drawFn(R)); },
  };
  const d0 = gl.C.draws;
  H.layer.draw(pass);
  ok(rawN === 1 && lit === 1 && gl.C.draws > d0, '⑤ 托管 draw：影子一次 + 每个演员一次整体合成', { rawN, lit });
  ok(box && box.every(Number.isFinite) && box[2] > box[0] && box[3] > box[1], '⑤ litActor 拿到有限的设备像素包围盒', box);
  const lk = a._look;
  ok(lk.x === 430 && lk.y === 600 && lk.figH === 210 && lk.downK === 0, '⑤ _look 给舞台的量', { x: lk.x, y: lk.y });
  r.dispose();
  ok(!H.layer && R.ok, '⑤ 托管 dispose：从舞台摘下、不 dispose 舞台的 GL');
}
{
  const { a, H } = await hosted({ idleMode: 'still' });
  step(H, 2);
  a.react('aim', { on: true, x: 1000, y: 500 });
  ok(a._dbg.S.lean === 1 && !H.layer.busy(), '⑤ 省电：前倾直接到位（画一帧，不放过程）');
  a.react('glance', { x: 215, y: 400 });
  ok(a._dbg.S.glT === -1, '⑤ 省电：不放"看一眼"');
}

/* ⑥ 世界层 UI（world_ui.js，世界层迁 GPU 2026-11-21）：保留式元素表、命中测试、调试清单、动画生命周期、跟身体、零重建、图标路径解析 */
{
  const { createWorldUI } = await import('../world_ui.js');
  const { partsFromSvg } = await import('../glyph_atlas.js');
  const w = createWorldUI({});
  ok(w.debugList().length === 0 && w.hitTest(0, 0) === null, '⑥ 没开（setEnabled false）：清单空、命中 null（DOM 版在显示）');
  let act = null; w.onActive((on) => { act = on; });
  w.setEnabled(true);
  ok(act === true && w.active(), '⑥ setEnabled 通知订阅者');
  const hp = { show: true, boxed: true, x: 100, y: 200, w: 140, h: 16, hp: 30, max: 40, player: false, local: false, pv: [0.5, 0.2], lethal: false, block: 5, blk: { x: 74, y: 196, s: 22 }, bpv: 0, bpvAt: { right: 72, cy: 207 }, k: 1 };
  w.set('hp:e1', 'hp', 'e1', hp);
  w.set('st:e1', 'chips', 'e1', { show: true, x: 100, y: 218, h: 20, items: [{ key: 'weak', icon: 'u:weak', iconCol: '--debuff', col: '--debuff', value: '2', dot: '--c-p2' }, { key: 'spore', passive: '孢爆' }] });
  w.set('it:e1', 'intent', 'e1', { show: true, hit: true, boxed: true, x: 120, y: 100, w: 104, h: 40, icon: 'u:i-attack', iconCol: '--danger', num: '6×2', target: 'p1', charged: true, lit: false, extra: [] });
  w.set('mk:e1', 'marks', 'e1', { show: true, cx: 170, cy: 150, w: 64, h: 20, p1: 1, p2: 0, zeroA: 0.35, follow: { ref: 'e1', x: 170, y: 216 } });
  w.set('tp:p1#t0', 'trap', 'p1#t0', { show: true, hit: true, x: 300, y: 500, w: 34, h: 46, state: 'down', by: 'p1', name: '护星', left: 1 });
  const L = w.debugList(), by = (t) => L.find((o) => o.type === t);
  ok(by('hp').text === '30/40' && by('hp').preview === 0.2 && by('hp').block === 5, '⑥ 血条：文字 / 预计扣血 / 格挡进清单', by('hp'));
  ok(by('chip').key === 'weak' && by('chip').text === '2' && by('chip').dot === 'p2' && by('passive').text === '孢爆', '⑥ 状态行：小标 + 被动各一条', L.filter((o) => o.type === 'chip' || o.type === 'passive'));
  ok(by('intent').text === '6×2' && by('marks').text === '✦1 ✦0' && by('trap').state === 'down' && by('trap').text === '护星', '⑥ 意图牌 / 星痕 / 伏星进清单');
  const hI = w.hitTest(150, 120), hT = w.hitTest(317, 520), hC = w.hitTest(104, 228);
  ok(hI && hI.type === 'intent' && hT && hT.type === 'trap' && hT.ref === 'p1#t0' && hC && hC.type === 'chip' && hC.key === 'weak', '⑥ 命中测试：意图牌 / 伏星位 / 状态小标', { hI, hT, hC });
  ok(w.hitTest(10, 10) === null && w.rectOf('intent', 'e1').w === 104, '⑥ 空处 null；rectOf 给设计坐标矩形');
  // 零重建：值没变 set 返回 false，不标脏
  w.rebuild();
  const v0 = w.packed.version;
  ok(w.set('hp:e1', 'hp', 'e1', Object.assign({}, hp, { blk: { x: 74, y: 196, s: 22 } })) === false && !w.dirty, '⑥ 浅比较：值没变不重建');
  w.step(16); w.rebuild();
  ok(w.packed.version === v0 && !w.busy(), '⑥ 静止：帧里不重建、不忙（待机零开销）');
  // 血量变：填充 / 滞后条动画 → busy，播完回静止
  w.set('hp:e1', 'hp', 'e1', Object.assign({}, hp, { hp: 20 }));
  w.rebuild();
  ok(w.busy(), '⑥ 掉血：滑动动画期间 busy（舞台升动作帧率）');
  for (let i = 0; i < 80; i++) { w.step(16); w.rebuild(); }
  ok(!w.busy(), '⑥ 滑动播完回静止');
  // 跳字：池化、到期消失
  w.num({ x: 200, y: 150, text: '6', kind: 'dmg', dur: 700 });
  w.num({ x: 200, y: 150, text: '格挡', kind: 'label', col: '--c-p1', dur: 700, delay: 100 });
  w.step(120); w.rebuild();
  const nums = w.debugList().filter((o) => o.type === 'num');
  ok(nums.length === 2 && nums.some((o) => o.visible && o.text === '6'), '⑥ 跳字进读数批（含延时的浮签）', nums);
  for (let i = 0; i < 60; i++) { w.step(16); w.rebuild(); }
  ok(w.debugList().filter((o) => o.type === 'num').length === 0 && !w.busy(), '⑥ 跳字到期回收、不再忙');
  // 跟身体：锚点位移 → 星痕牌平移
  let foot = { x: 170, y: 216 };
  w.setAnchor((ref, part, out) => { out.x = foot.x; out.y = foot.y; return true; });
  w.step(16); w.rebuild();
  const m0 = w.rectOf('marks', 'e1');
  foot = { x: 250, y: 216 };
  ok(w.step(16) === true, '⑥ 前冲：跟身体的元素标脏');
  w.rebuild();
  ok(w.rectOf('marks', 'e1').x - m0.x === 80 && w.rectOf('hp', 'e1').x === 100, '⑥ 星痕牌跟身体走 80、血条锚槽位不动', { m0, m1: w.rectOf('marks', 'e1') });
  // 名单变了：prune 清掉不在表里的
  w.prune('it:', new Set());
  ok(!w.debugList().some((o) => o.type === 'intent'), '⑥ prune 删掉旧元素');
  w.setEnabled(false);
  ok(act === false && w.debugList().length === 0, '⑥ 关掉（画质 low / 无 WebGL）→ 清单空');
  // 图标路径：ui/icons.js 的 SVG 片段 → 部件表（实心 / 半透明 / 圆 / 品级托弧跳过）
  const P = partsFromSvg('<path d="M1 1L2 2"/><path class="h" d="M3 3"/><circle class="a" cx="5" cy="6" r="1.5"/><path class="rr" d="M9 9"/>');
  ok(P.length === 3 && !P[0].fill && P[1].half && P[2].fill && P[2].circle[2] === 1.5, '⑥ 图标 SVG 片段解析', P);
}

/* 特效和演员共用 GL。演员上传图片后预乘可能开启，图集的 RGBA 四个数据通道须逐字节保留。 */
{
  const gl = fakeGL();
  gl.getProgramParameter = (_, key) => key === gl.LINK_STATUS;
  gl.vertexAttribDivisor = () => {};
  const unpack = new Map();
  gl.pixelStorei = (key, value) => unpack.set(key, value);
  const uploads = [];
  gl.texImage2D = gl.texSubImage2D = () => uploads.push(unpack.get(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL));
  const vfx = {
    atlasReady: false, rampRev: 0, counts: { live: 0 },
    atlasData: () => new Uint8Array([255, 100, 50, 0]), noiseData: () => new Uint8Array(4),
    rampData: () => new Uint8Array(4),
    pack: () => ({ nUnder: 0, nLow: 0, nHigh: 0, nStripU: 0, nStrip: 0, nDist: 0, nImpact: 0 }),
  };
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const fx = createVfxGL(gl, vfx);
  ok(uploads.length === 3 && uploads.every(value => value === false), '特效数据纹理创建时关闭预乘', uploads.slice());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  vfx.atlasReady = true;
  fx.upload();
  ok(uploads.length === 4 && uploads[3] === false, '图集空闲生成后的首次上传关闭预乘', uploads.slice());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  vfx.rampRev++;
  fx.upload();
  ok(uploads.length === 5 && uploads[4] === false, '色带独立更新时关闭预乘', uploads.slice());
}

/* ⑨ 战场精修 v2（stage_look2.js；缺省 v1 不受影响） */
{
  const { FS_ENV } = await import('../shaders.js');
  const L2 = await import('../stage_look2.js');
  const fr = L2.buildEnv2(FS_ENV, 'frame'), bk = L2.buildEnv2(FS_ENV, 'bake');
  ok(fr.startsWith('#version 300 es') && bk.startsWith('#version 300 es'), '⑨ v2 两个程序都能按锚点拼出来');
  ok(fr.length - FS_ENV.length < 400 && fr.includes('texelFetch(uL2Tex') && !fr.includes('l2Back'), '⑨ 每帧程序只多一次远中景 texelFetch（烘焙函数不进每帧程序）', fr.length - FS_ENV.length);
  ok(bk.includes('l2Back(p)') && bk.includes('l2Plat(p, m, w, fe, nearY)') && bk.includes('l2Fg(p)'), '⑨ 烘焙程序带远中景 / 前景 / 台面三段');
  ok(!FS_ENV.includes('uL2'), '⑨ 缺省 FS_ENV 一个字不改（v2 只在拼出来的程序里）');
  for (const k of [1, 2, 3, 4]) {
    const P = L2.look2Params(k), bad = [];
    for (const [n, v] of Object.entries(P.env)) if (!v || v.length !== 3 || !v.every(Number.isFinite)) bad.push(n);
    for (const n of ['rim', 'bounce']) if (!P[n].every(Number.isFinite)) bad.push(n);
    ok(!bad.length && P.K.length === 4 && P.act === k, '⑨ 第 ' + k + ' 幕 v2 参数齐全', bad);
  }
  const Pa = new Float32Array(64), Ca = new Float32Array(64), Pb = new Float32Array(64), Cb = new Float32Array(64);
  let maxN = 0, finite = true, same = true;
  for (const act of [1, 2, 3, 4]) {
    const cols = L2.look2PartCols(act);
    for (let t = 0; t < 60; t += 0.73) for (const near of [false, true]) {
      const n = L2.look2ParticlesInto(t, act, cols, null, near, Pa, Ca), n2 = L2.look2ParticlesInto(t, act, cols, null, near, Pb, Cb);
      maxN = Math.max(maxN, n + (near ? 0 : L2.LOOK2_PART.near));
      for (let i = 0; i < n * 4; i++) { if (!Number.isFinite(Pa[i]) || !Number.isFinite(Ca[i])) finite = false; if (Pa[i] !== Pb[i] || Ca[i] !== Cb[i]) same = false; }
    }
  }
  ok(maxN <= 16 && L2.LOOK2_PART.far + L2.LOOK2_PART.near <= 24, '⑨ 氛围粒子 ≤ 16（主基调上限 24）', maxN);
  ok(finite && same, '⑨ 粒子位置有限、同一时刻可复现（定格 / 截图）');
  // 有物理：灯烬向上且加速；海雪向下、速度趋于终速；微粒越近隙口转得越快
  const o = [0, 0, 0, 0], q = [0, 0, 0, 0];
  let up = 0, acc = 0, n = 0, fall = 0, term = 0, m = 0;
  for (let i = 0; i < 6; i++) for (let t = 0.5; t < 40; t += 0.37) {
    const y = (tt) => (L2.look2PartPos('ember', i, tt, false, o), o[1]);
    const a0 = y(t), a1 = y(t + 0.1), a2 = y(t + 0.2);
    if (Math.abs(a2 - a0) < 50) { n++; if (a1 < a0) up++; if ((a2 - a1) <= (a1 - a0) + 1e-6) acc++; }
    const s = (tt) => (L2.look2PartPos('snow', i, tt, false, q), q[1]);
    const b0 = s(t), b1 = s(t + 0.1), b2 = s(t + 0.2);
    if (Math.abs(b2 - b0) < 50) { m++; if (b1 > b0) fall++; if ((b2 - b1) >= (b1 - b0) - 1e-6) term++; }
  }
  ok(up / n > 0.97 && acc / n > 0.97, '⑨ 灯烬：浮力向上、越升越快', { n, up, acc });
  ok(fall / m > 0.97 && term / m > 0.97, '⑨ 海雪：向下落、阻力下速度只增不减（趋于终速）', { m, fall, term });
}

if (process.env.SELFCHECK === '1') ok(false, '自检：故意失败一条');
console.log((fail ? 'FAIL' : 'PASS') + ` render.test：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
