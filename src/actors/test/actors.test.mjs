/* 演员系统 v1 · 运行时纯 node 单测（不开浏览器 / Vite）。
 * 运行：node src/actors/test/actors.test.mjs      （SELFCHECK=1 故意造一条失败，确认 FAIL 能报出来）
 * 覆盖：
 *   ① validateRig：合格 rig 通过；缺锚点 / 父骨骼排后 / 部件挂不存在的骨骼 / 缺必备动作 / hit 越界 → 抛错且消息带 id 和字段名
 *   ② buildTemplate：部件按 z 排序、auto 权重不含 root、腿表、表情网格（缩放框单独建网格）、可选动作退化（windup / move）
 *   ③ 限帧循环（假时钟）：只有待机 15fps、动作 30fps、动作后 0.6 秒收尾、still / 减少动态 0fps（画完停）、页面隐藏零 rAF 零计时器且时间冻结、
 *      setActive(false) 停且 Promise 全部兑现、没有演员即停、rAF 次数 = 帧数（不按 vsync 空转）
 *   ④ Promise 不悬空：命中帧 'hit'（时刻与 onHit 同一帧）、onEnd 一次、被打断 'cut'、destroy / dispose 'cut'、速度 0 立即兑现、命中顿帧姿势时间冻结
 *   ⑤ 前冲：命中帧脚底到 dx（扣掉动作自带前移）、结束后停在前冲位置、move 回位；远程不前冲、瞄准点换到 ref 坐标
 *   ⑥ 锚点 / 包围盒 / 朝向翻转 / 星魂脚底留地面；表情轨道与眨眼、缺图回常态；弹簧被前冲甩起；同种怪相位不同
 *   ⑦ 出错隔离：一个演员的动作模块抛错 → 它隐藏、记 __errors、Promise 'cut'，别的演员照常
 *   ⑧ GPU：帧里不建 / 不删 GPU 资源；上下文丢失时照样推进时间、恢复后重传纹理补画；release / dispose 释放
 *   ⑨ 每帧零分配（预热后 heapUsed 增量 / 帧）
 *   ⑩ 适配器（domstub）：DOM 结构与写入、setPose 映射、lunge / return、回位被施放 / 受击打断后仍走回、连击不提前回位、远程、anchors、fallback、destroy
 *   ⑬ 星魂姿势：beast 的 idle.p.down.pose + 动作 out.soul（down 渐入 / revive 渐出 / 先切状态也接得上）
 *   ⑭ 前冲起步不瞬移：先后撤再前冲的动作，第 0 帧脚底 = 站位、后撤段不往前、命中帧到 dx
 *   ⑪ 首领生图演员扩展：mesh.weights 显式权重、beast.action 工厂、react('mode') 姿态渐变 / 省电到位 / 高空 air 与 lift、适配器 setMode 与按招式选动作
 */
import inspector from 'node:inspector/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createActorRenderer, validateRig, buildTemplate, createSkeletalActorFactory, getMotion, loadActor } from '../index.js';
import { fakeGL, fakeCanvas, fakeEnv, slotEnv, heroRig, beastRig, registerTestMotions, fakeSource } from './fakes.mjs';
import { createLoop } from '../loop.js';


const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
let pass = 0, fail = 0;
function ok(cond, msg, val) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('FAIL ' + msg + (val !== undefined ? '  → ' + JSON.stringify(val) : ''));
  return false;
}
const near = (a, b, e) => Math.abs(a - b) <= e;
const tick = () => new Promise((r) => setImmediate(r));
async function flush() { for (let i = 0; i < 6; i++) await tick(); }
globalThis.__errors = [];

registerTestMotions();
const RIGS = { thero: () => heroRig(), tbeast: () => beastRig(), tbad: () => heroRig({ id: 'tbad', motion: 'tbad' }), tgun: () => heroRig({ id: 'tgun', range: 'ranged' }) };

/** 建一套渲染器 + 假环境。 */
async function setup(o = {}) {
  const env = o.env || fakeEnv();
  const gl = fakeGL(), canvas = fakeCanvas(gl);
  const r = createActorRenderer(canvas, { source: fakeSource(RIGS, o.missing || ['head_shout.png']), env, idleMode: o.idleMode ?? 'breathe' });
  await r.preload(o.ids || ['thero', 'tbeast']);
  return { r, env, gl, canvas };
}
function placeHero(a, x = 430, y = 600, face = 1) { a.place({ x, y, s: 1, face, figH: 210 }); }
function placeBeast(a, x = 960, y = 606) { a.place({ x, y, s: 1, face: -1, figH: 120 }); }

/* ======================= ① validateRig ======================= */
{
  const tryV = (r) => { try { validateRig(r); return ''; } catch (e) { return e.message; } };
  ok(tryV(heroRig()) === '', '① 合格人形 rig 通过', tryV(heroRig()));
  ok(tryV(beastRig()) === '', '① 合格单图怪 rig 通过', tryV(beastRig()));
  const r1 = heroRig(); delete r1.anchors.head;
  ok(/\[rig thero\].*anchors\.head/.test(tryV(r1)), '① 缺必备锚点 head', tryV(r1));
  const r2 = heroRig(); r2.bones = [r2.bones[1], r2.bones[0], ...r2.bones.slice(2)];
  ok(/bones\[0\]\.parent/.test(tryV(r2)), '① 父骨骼排在后面', tryV(r2));
  const r3 = heroRig(); r3.parts[0].bone = 'nope';
  ok(/parts\[0\]\.bone/.test(tryV(r3)), '① 部件挂不存在的骨骼', tryV(r3));
  const r4 = heroRig(); delete r4.actions.death;
  ok(/actions\.death/.test(tryV(r4)), '① 缺必备动作 death', tryV(r4));
  const r5 = heroRig(); r5.actions.attack.hit = 2;
  ok(/actions\.attack\.hit/.test(tryV(r5)), '① hit 超出 dur', tryV(r5));
  const r6 = beastRig(); r6.bones = r6.bones.filter((b) => b.name !== 'body').map((b) => (b.parent === 'body' ? { ...b, parent: 'root' } : b));
  r6.parts[0].bone = 'root'; r6.anchors.chest.bone = 'root'; r6.anchors.hit.bone = 'root';
  ok(/'body'/.test(tryV(r6)), '① 敌人缺 body 骨骼', tryV(r6));
  const r7 = heroRig(); r7.actions.cast.face = [[0.3, 'attack'], [0.1, null]];
  ok(/actions\.cast\.face/.test(tryV(r7)), '① 表情轨道时刻不升序', tryV(r7));
}

/* ======================= ② buildTemplate ======================= */
{
  const t = buildTemplate(heroRig(), getMotion('tmotion'), null);
  ok(t.parts.map((p) => p.name).join(',') === 'hair_back,leg_r,leg_l,torso,head,gun', '② 部件按 z 排序', t.parts.map((p) => p.name));
  ok(t.legs.length === 2, '② 两条腿进腿表', t.legs.length);
  ok(t.parts.find((p) => p.name === 'torso').mesh.nt === 2, '② 刚体部件 = 1×1 格两个三角形');
  ok(t.faces.ids.length === 5 && t.faces.mesh[t.faces.fi.attack] === t.parts[t.PI.head].mesh, '② 同框表情共用部件网格');
  ok(t.faces.mesh[t.faces.fi.shout] !== t.parts[t.PI.head].mesh && near(t.faces.mesh[t.faces.fi.shout].w, 270, 1e-6), '② 缩放框的表情单独建网格');
  ok(t.actions.windup === undefined && t.actions.windup_auto && t.fns.windup, '② 缺 windup → cast 前 40% 退化');
  ok(t.actions.move && !t.actions.move_auto, '② rig 有 move 时不退化');
  const b = buildTemplate(beastRig(), getMotion('tbeast'), null);
  const bm = b.parts[0].mesh;
  ok(bm.nb === 2 && Array.from(bm.bones).join() === '1,2', '② auto 权重用 body + front，不含 root', Array.from(bm.bones));
  let wsum = 0; for (let v = 0; v < bm.nv; v++) wsum += bm.wt[v * 2] + bm.wt[v * 2 + 1];
  ok(near(wsum / bm.nv, 1, 1e-5), '② auto 权重归一');
  ok(b.actions.move_auto && b.actions.move_auto.name === 'move', '② 缺 move → 待机姿势平移');
}

/* ======================= ③ 限帧循环 ======================= */
// 有些 Windows 预览窗口每 31.25ms 才发出一次刷新信号。以刚性 33.33ms 为界会周期性漏画整帧。
for (const refreshHz of [32, 60, 120]) {
  const env = fakeEnv(refreshHz);
  const times = [];
  let target = 30;
  const loop = createLoop({ env, syncToDisplay: true, wantFps: () => target, onFrame: (_, t) => times.push(t) });
  loop.run();
  for (target of [30, 60]) {
    loop.kick();
    times.length = 0;
    env.run(1000);
    const interval = 1000 / (refreshHz === 32 ? 32 : target);
    ok(times.length >= 28 && times.slice(1).every((t, i) => near(t - times[i], interval, 0.01)),
      '预览每帧间隔均匀：刷新 ' + refreshHz + 'Hz，目标 ' + target + 'fps');
  }
  loop.stop();
  ok(env.pending() === 0, '预览停止后不再申请刷新');
}
{
  const { r, env } = await setup();
  const h = r.spawn('thero', { ref: 'p1' }), e = r.spawn('tbeast', { ref: 'e1' });
  placeHero(h); placeBeast(e);
  env.run(400);   // 进入稳态
  const f0 = r.stats().loop.frames, raf0 = env.N.raf;
  env.run(2000);
  const fr = r.stats().loop.frames - f0;
  // 动作 / 眨眼期间是 30fps：只数"没有眨眼"的窗口不好控，这里允许眨眼带来的少量额外帧
  ok(fr >= 28 && fr <= 40, '③ 只有待机 ≈ 15fps（2 秒 30 帧，含眨眼临时 30fps）', fr);
  ok(Math.abs(env.N.raf - raf0 - fr) <= 1, '③ rAF 次数 = 帧数（两帧之间不空转）', { raf: env.N.raf - raf0, fr });
  ok(r.stats().fpsTarget === 15 || r.stats().fpsTarget === 30, '③ 待机目标帧率 15', r.stats().fpsTarget);

  // 动作 30fps
  const f1 = r.stats().loop.frames;
  h.playAction('attack', { dx: 300, dy: 6 });
  env.run(600);
  const fa = r.stats().loop.frames - f1;
  ok(fa >= 17 && fa <= 20, '③ 动作期间 30fps（0.6 秒 ≈ 18 帧）', fa);
  env.run(300);   // 动作结束（0.66 秒）后进入 0.6 秒收尾
  ok(r.stats().fpsTarget === 30, '③ 动作后 0.6 秒内仍 30fps', r.stats().fpsTarget);
  env.run(800);
  const f2 = r.stats().loop.frames; env.run(1000);
  const fi = r.stats().loop.frames - f2;
  ok(fi >= 14 && fi <= 20, '③ 收尾后回到 15fps', fi);

  // still：画完停
  r.setIdleMode('still');
  env.run(200);
  ok(env.pending() === 0 && !r.stats().running, '③ still 模式待机：零 rAF 零计时器', env.pending());
  const fs = r.stats().loop.frames; env.run(2000);
  ok(r.stats().loop.frames === fs, '③ still 模式 2 秒没有帧');
  h.setTint(1, 0, 0, 0.3);
  env.run(100);
  ok(r.stats().loop.frames === fs + 1 && env.pending() === 0, '③ still 模式改属性只补画一帧', r.stats().loop.frames - fs);
  // still 下动作照样 30fps，演完再停
  let res = null; h.playAction('cast').then((v) => { res = v; });
  env.run(300); await flush();
  ok(res === 'hit', '③ still 模式下动作照常推进（cast 命中帧兑现）', res);
  env.run(1500);
  ok(env.pending() === 0, '③ still：动作 + 收尾后停', env.pending());
  r.setIdleMode('breathe');
  env.run(200);
  ok(r.stats().running, '③ 切回 breathe 恢复循环');

  // 减少动态 = 待机 0fps
  env.setReduced(true); env.run(300);
  ok(env.pending() === 0, '③ prefers-reduced-motion：待机零循环', env.pending());
  env.setReduced(false); env.run(100);
  ok(r.stats().running, '③ 关掉减少动态后恢复');

  // 页面隐藏：停 + 时间冻结
  let rr = null; h.playAction('attack', { dx: 300 }).then((v) => { rr = v; });
  env.run(100);
  const pt0 = h._dbg.S.at;
  env.setHidden(true);
  ok(env.pending() === 0, '③ 页面隐藏：零 rAF 零计时器', env.pending());
  env.run(3000); await flush();
  ok(rr === null && h._dbg.S.at === pt0, '③ 隐藏期间时间冻结（动作没推进、Promise 未兑现）', { rr, at: h._dbg.S.at, pt0 });
  env.setHidden(false);
  env.run(400); await flush();
  ok(rr === 'hit', '③ 显示后接着演（命中帧兑现）', rr);
  ok(h._dbg.S.at < 0.5, '③ 显示后第一帧 dt = 0（不补隐藏期间的时间）', h._dbg.S.at);

  // setActive(false)：停 + 全部兑现
  let ra = null, onHitN = 0, onEndN = 0;
  e.playAction('attack', { dx: -400, dy: -6, onHit: () => onHitN++, onEnd: () => onEndN++ }).then((v) => { ra = v; });
  env.run(50);
  r.setActive(false); await flush();
  ok(ra === 'cut' && onHitN === 1 && onEndN === 1, '③ setActive(false)：进行中的动作快进到结束（cut，onHit / onEnd 各一次）', { ra, onHitN, onEndN });
  ok(env.pending() === 0 && !r.stats().running, '③ setActive(false)：零 rAF 零计时器', env.pending());
  let rb = null; h.playAction('hit').then((v) => { rb = v; }); await flush();
  ok(rb === 'end', '③ 停用时 playAction 立即兑现', rb);
  ok(env.pending() === 0, '③ 停用时 playAction 不启动循环', env.pending());
  r.setActive(true); env.run(100);
  ok(r.stats().running, '③ setActive(true) 恢复');

  // 没有演员即停
  h.destroy(); e.destroy(); env.run(200);
  ok(env.pending() === 0 && r.stats().actors === 0, '③ 没有演员：零循环', env.pending());
  r.dispose();
}

/* ======================= ④ Promise 不悬空 ======================= */
{
  const { r, env } = await setup();
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h);
  const e = r.spawn('tbeast', { ref: 'e1' }); placeBeast(e);
  env.run(100);
  // 命中帧
  let t0 = env.now(), tHit = -1, nHit = 0, nEnd = 0, v1 = null, settledAtHit = null;
  h.playAction('attack', { dx: 300, onHit: () => { nHit++; tHit = env.now(); settledAtHit = h._dbg.S.settled; }, onEnd: () => nEnd++ }).then((v) => { v1 = v; });
  env.run(1500); await flush();
  ok(v1 === 'hit' && nHit === 1 && nEnd === 1, '④ attack：兑现 hit、onHit / onEnd 各一次', { v1, nHit, nEnd });
  ok(tHit - t0 >= 300 && tHit - t0 <= 300 + 70, '④ 命中帧时刻 ≈ 0.30 秒（30fps 量化）', tHit - t0);
  ok(settledAtHit === true, '④ Promise 与 onHit 同一帧兑现（onHit 调用时 Promise 已 resolve）', settledAtHit);
  // 没有 hit 的动作：结束时 'end'
  let v2 = null; h.playAction('hit').then((v) => { v2 = v; });
  env.run(600); await flush();
  ok(v2 === 'end', '④ 没有 hit 的动作结束时兑现 end', v2);
  // 打断
  let v3 = null, e3 = 0; h.playAction('attack', { dx: 300, onEnd: () => e3++ }).then((v) => { v3 = v; });
  env.run(100);
  let v4 = null; h.playAction('hit', { heavy: true }).then((v) => { v4 = v; });
  await flush();
  ok(v3 === 'cut' && e3 === 1, '④ 被下一个动作打断：cut，onEnd 照调', { v3, e3 });
  env.run(600); await flush();
  ok(v4 === 'end', '④ 打断者照常演完', v4);
  // 命中顿帧：姿势时间冻结在 hit
  h.playAction('attack', { dx: 300 });
  const pts = [];
  for (let i = 0; i < 30; i++) { env.run(1000 / 30); const S = h._dbg.S; if (S.act && S.at >= 0.3 && S.at < 0.36) pts.push(S.pt); }
  ok(pts.length >= 1 && pts.every((p) => p === 0.3), '④ 顿帧期间姿势时间冻结在 hit', pts);
  env.run(1000);
  // 销毁
  let v5 = null; e.playAction('death').then((v) => { v5 = v; });
  env.run(50);
  e.destroy(); await flush();
  ok(v5 === 'cut', '④ destroy：cut', v5);
  let wi = false; h.whenIdle().then(() => { wi = true; }); await flush();
  ok(wi, '④ 空闲时 whenIdle 立即兑现');
  let v6 = null; h.playAction('cast').then((v) => { v6 = v; });
  let wi2 = false; h.whenIdle().then(() => { wi2 = true; });
  env.run(100);
  // 速度 0：立即兑现
  r.setSpeed(0); await flush();
  ok(v6 === 'hit' && wi2, '④ setSpeed(0)：进行中的动作兑现、whenIdle 兑现', { v6, wi2 });
  let v7 = null; h.playAction('attack', { dx: 300 }).then((v) => { v7 = v; }); await flush();
  ok(v7 === 'hit' && h.lunged, '④ 速度 0：playAction 立即兑现（近战停在前冲位置）', { v7, l: h.lunged });
  r.setSpeed(1);
  // dispose
  let v8 = null; h.playAction('attack', { dx: 100 }).then((v) => { v8 = v; });
  env.run(30);
  r.dispose(); await flush();
  ok(v8 === 'cut', '④ dispose：cut', v8);
  let v9 = null; h.playAction('hit').then((v) => { v9 = v; }); await flush();
  ok(v9 === 'cut', '④ dispose 后 playAction 立即 cut', v9);
}

/* ======================= ⑤ 前冲 / ⑥ 锚点 ======================= */
{
  const { r, env } = await setup({ ids: ['thero', 'tbeast', 'tgun'] });
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h);
  const out = { x: 0, y: 0 };
  r.setIdleMode('still'); env.run(100);
  h.getAnchor('foot', out);
  ok(near(out.x, 430, 0.5) && near(out.y, 600, 3), '⑥ 绑定附近：foot 锚点 = 站位', { ...out });
  h.getAnchor('chest', out);
  const u = 210 / 900;
  ok(near(out.x, 430, 2) && near(out.y, 600 - 500 * u, 6), '⑥ chest 锚点 = 脚底上方 (950−450)·u', { ...out, want: 600 - 500 * u });
  ok(h.getAnchor('nope', out) === null, '⑥ 未知锚点返回 null');
  const bx = { x: 0, y: 0, w: 0, h: 0 };
  h.bounds(bx);
  ok(near(bx.y + bx.h, 600, 8) && near(bx.h, 210, 25), '⑥ bounds 底 = 脚底、高 ≈ figH', { ...bx });

  // 前冲：命中帧脚底到 dx
  r.setIdleMode('breathe');
  let footAtHit = null, hairMax = 0;
  h.playAction('attack', { dx: 300, dy: 6, onHit: (a) => { a.getAnchor('foot', out); footAtHit = { ...out }; } });
  const hairI = h._dbg.tpl.B.hair * 5;
  for (let i = 0; i < 36; i++) { env.run(1000 / 30); hairMax = Math.max(hairMax, Math.abs(h._dbg.P[hairI])); }
  await flush();
  ok(footAtHit && near(footAtHit.x, 430 + 300, 6) && near(footAtHit.y, 606, 4), '⑤ 命中帧脚底到达 dx / dy', footAtHit);
  ok(near(h._dbg.c.dx, 300 / u, 1e-3), '⑤ c.dx = 前向距离（ref 像素，朝前为正）', h._dbg.c.dx);
  ok(h.lunged, '⑤ 动作结束后停在前冲位置（lunged）');
  h.getAnchor('foot', out);
  const own = 120 * u;   // 测试动作命中帧根平移 120 ref px
  ok(near(out.x, 430 + 300 - own, 6), '⑤ 结束时 = dx − 动作自带前移（动作根平移回 0）', { x: out.x, want: 430 + 300 - own });
  // 弹簧被甩起
  ok(hairMax > 0.05, '⑥ 弹簧（后发）被前冲甩起', hairMax);
  let mv = null; h.playAction('move').then((v) => { mv = v; });
  env.run(800); await flush();
  h.getAnchor('foot', out);
  ok(mv === 'end' && !h.lunged && near(out.x, 430, 1.5) && near(out.y, 600, 3), '⑤ move 回到原位', { mv, l: h.lunged, ...out });

  // 远程：不前冲、瞄准点换到 ref 坐标
  const g = r.spawn('tgun', { ref: 'p2' }); placeHero(g, 215, 492);
  g.playAction('attack', { dx: 600, dy: 100, aim: { x: 960, y: 500 } });
  env.run(100);
  const c = g._dbg.c, ug = 210 / 900;
  ok(near(c.aimX, 500 + (960 - 215) / ug, 1) && near(c.aimY, 950 + (500 - 492) / ug, 1), '⑤ 远程瞄准点换到 ref 坐标', { ax: c.aimX, ay: c.aimY });
  env.run(1500);
  g.getAnchor('foot', out);
  ok(!g.lunged && near(out.x, 215, 1.5), '⑤ 远程不前冲', { l: g.lunged, x: out.x });

  // 朝向翻转：敌人生图朝左、face −1 → 不翻；face 1 → 翻
  const e = r.spawn('tbeast', { ref: 'e1' }); placeBeast(e);
  env.run(100);
  e.getAnchor('head', out); const hx1 = out.x;
  e.setFacing(1); env.run(100);
  e.getAnchor('head', out); const hx2 = out.x;
  const ub = 120 / 480;
  ok(near(hx1, 960 + (200 - 300) * ub, 3) && near(hx2, 960 - (200 - 300) * ub, 3), '⑥ setFacing 绕脚底水平翻转', { hx1, hx2 });
  e.setFacing(-1);
  // 敌人前冲（朝左）
  let ef = null;
  e.playAction('attack', { dx: -400, dy: -6, onHit: (a) => { a.getAnchor('foot', out); ef = { ...out }; } });
  env.run(1200); await flush();
  ok(ef && near(ef.x, 960 - 400, 6), '⑤ 朝左的怪前冲到 dx', ef);
  ok(near(e._dbg.c.dx, 400 / ub, 1e-3), '⑤ 朝左的怪 c.dx 也是朝前为正', e._dbg.c.dx);
  let wu = null; e.playAction('windup').then((v) => { wu = v; }); env.run(50);
  ok(e._dbg.c.act === 'windup', '② 退化的 windup 对动作模块仍叫 windup', e._dbg.c.act);
  env.run(1000); await flush();
  ok(wu === 'end', '② 退化的 windup 演完兑现 end', wu);

  // 星魂：foot 留在地面
  h.playAction('down'); env.run(800); await flush();
  h.getAnchor('foot', out);
  ok(h.state === 'down' && near(out.y, 600, 0.5), '⑥ 星魂：脚底锚点留在地面', { s: h.state, y: out.y });
  h.getAnchor('chest', out);
  ok(out.y < 600 - 500 * u - 5, '⑥ 星魂：胸口随动作模块上浮', out.y);
  h.setState('down');
  ok(h.state === 'down', '⑥ setState 同状态不动');
  let sc = null; h.playAction('cast').then((v) => { sc = v; }); env.run(800); await flush();
  ok(sc === 'hit' && h.state === 'down', '⑥ 星魂施放（cast 没写 end）完仍是星魂', { sc, s: h.state });
  h.playAction('revive'); env.run(800); await flush();
  ok(h.state === 'idle', '⑥ revive 结束回 idle', h.state);
  // setState 不打断"结局相同"的动作
  let dv = null; h.playAction('down').then((v) => { dv = v; }); env.run(100);
  h.setState('down'); await flush();
  ok(h.action === 'down' && dv === null, '⑥ setState(down) 不打断正在演的 down', h.action);
  env.run(800); await flush();
  h.setState('idle'); env.run(50);
  ok(h.state === 'idle' && h.action === null, '⑥ setState(idle) 静止切换', h.state);
  r.dispose();
}

/* ======================= ⑥ 表情 / 眨眼 / 相位 ======================= */
{
  const { r, env } = await setup();
  const h = r.spawn('thero', { ref: 'p1', seed: 7 }); placeHero(h);
  const fi = h._dbg.tpl.faces.fi;
  env.run(200);
  h.playAction('attack', { dx: 0 });
  env.run(100);
  ok(h._dbg.S.expr === fi.attack, '⑥ 攻击表情轨道换 attack 脸', h._dbg.S.expr);
  env.run(1200);
  ok(h._dbg.S.expr === -1, '⑥ 轨道走完回常态', h._dbg.S.expr);
  let blinked = false;
  for (let i = 0; i < 200 && !blinked; i++) { env.run(33); if (h._dbg.S.blinkT >= 0) blinked = true; }
  ok(blinked, '⑥ 待机 3–5 秒内眨眼');
  h.setFace('shout'); env.run(50);
  ok(h._dbg.S.expr === -1, '⑥ 缺图的表情回常态', h._dbg.S.expr);
  h.setFace('hurt'); env.run(50);
  ok(h._dbg.S.expr === fi.hurt, '⑥ setFace 强制表情', h._dbg.S.expr);
  h.setFace(null);
  const s1 = r.spawn('tbeast', { ref: 'e2' }), s2 = r.spawn('tbeast', { ref: 'e4' });
  ok(s1._dbg.c.phase !== s2._dbg.c.phase, '⑥ 同种怪按 ref 取不同相位', [s1._dbg.c.phase, s2._dbg.c.phase]);
  r.dispose();
}

/* ======================= ⑦ 出错隔离 ======================= */
{
  globalThis.__errors.length = 0;
  const { r, env } = await setup({ ids: ['thero', 'tbad'] });
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h);
  const b = r.spawn('tbad', { ref: 'p2' }); placeHero(b, 215, 492);
  let vb = null; b.playAction('attack', { dx: 100 }).then((v) => { vb = v; });
  let vh = null; h.playAction('cast').then((v) => { vh = v; });
  env.run(600); await flush();
  ok(globalThis.__errors.some((m) => /tbad/.test(m)), '⑦ 出错的演员记进 __errors', globalThis.__errors.slice(0, 2));
  ok(vb === 'cut', '⑦ 出错演员的 Promise 以 cut 兑现', vb);
  ok(vh === 'hit', '⑦ 别的演员照常', vh);
  ok(r.stats().running, '⑦ 循环照常');
  globalThis.__errors.length = 0;
  r.dispose();
}

/* ======================= ⑧ GPU 资源 ======================= */
{
  const { r, env, gl, canvas } = await setup();
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h);
  const e = r.spawn('tbeast', { ref: 'e1' }); placeBeast(e);
  env.run(100);
  const c0 = gl.C.creates, d0 = gl.C.deletes, tex0 = gl.C.textures;
  h.playAction('longcast'); h.setFace('hurt');
  env.run(2000);
  ok(gl.C.creates === c0 && gl.C.deletes === d0, '⑧ 帧里不建 / 不删 GPU 资源（含残影、表情）', { c: gl.C.creates - c0, d: gl.C.deletes - d0 });
  ok(gl.C.draws > 0, '⑧ 有 draw');
  // 每帧 draw 数 = 影子 + 部件（+ 残影）
  const st = r.stats();
  ok(st.draws === 2 + 6 + 5 * 2 + 1, '⑧ 每帧 draw = 2 影子 + 人 6 部件 + 2×5 残影 + 怪 1', st.draws);
  ok(tex0 === 6 + 4 + 1 + 1, '⑧ 纹理数 = 人 6 部件 + 4 表情（缺 1 张）+ 怪 1 + 影子 1', tex0);
  // 上下文丢失
  gl.C.lost = true; canvas.fire('webglcontextlost');
  let vl = null; e.playAction('hit').then((v) => { vl = v; });
  const dr0 = gl.C.draws;
  env.run(600); await flush();
  ok(vl === 'end' && gl.C.draws === dr0, '⑧ 上下文丢失：时间照常推进、不画', { vl, d: gl.C.draws - dr0 });
  gl.C.lost = false; canvas.fire('webglcontextrestored');
  env.run(100);
  ok(gl.C.draws > dr0, '⑧ 恢复后补画', gl.C.draws - dr0);
  h.destroy(); e.destroy();
  r.release();
  ok(r.stats().textures === 1, '⑧ release 后只剩影子贴图', r.stats().textures);
  r.dispose();
  ok(canvas.listeners('webglcontextlost') === 0 && env.doc.listeners('visibilitychange') === 0, '⑧ dispose 移除监听');
  let threw = false; try { loadActor('thero'); } catch (e2) { threw = true; }
  ok(threw, '⑧ dispose 后模块级 loadActor 抛错');
}

/* ======================= 单例 ======================= */
{
  const { r } = await setup();
  let threw = false;
  try { createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource(RIGS) }); } catch (e) { threw = /一页只能有一个/.test(e.message); }
  ok(threw, '单例：第二次 createActorRenderer 抛错');
  const a = await loadActor('thero', { ref: 'x' });
  ok(a && a.id === 'thero', '单例：模块级 loadActor 走当前渲染器');
  r.dispose();
  const env2 = fakeEnv();
  const r2 = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource(RIGS), env: env2 });
  ok(!!r2, '单例：dispose 后可以再建');
  let err = '';
  try { await r2.loadActor('nope'); } catch (e) { err = e.message; }
  ok(/没有 nope/.test(err), '加载失败把错误抛给调用方', err);
  let err2 = '';
  try { r2.spawn('thero'); } catch (e) { err2 = e.message; }
  ok(/还没加载/.test(err2), '模板没加载时 spawn 抛错', err2);
  const defaultActor = await r2.loadActor('thero');
  placeHero(defaultActor); env2.run(1200);
  ok(!r2.stats().running, '正式默认待机停循环');
  r2.dispose();
}

/* ======================= ⑨ 每帧零分配 ======================= */
{
  const env = slotEnv();
  const { r } = await setup({ env });
  const actorsList = [];
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h); actorsList.push(h);
  const g = r.spawn('thero', { ref: 'p2' }); placeHero(g, 215, 492); actorsList.push(g);
  for (let i = 0; i < 5; i++) { const e = r.spawn('tbeast', { ref: 'e' + i }); placeBeast(e, 960 + i * 110, i % 2 ? 500 : 606); actorsList.push(e); }
  const steps = (n) => { for (let i = 0; i < n; i++) env.step(); };
  // V8 采样堆分析（间隔 32 字节）按函数统计分配；只算 src/actors 里的函数（排除 inspector 自己）
  const ses = new inspector.Session(); ses.connect();
  await ses.post('HeapProfiler.enable');
  const measure = async (n) => {
    await ses.post('HeapProfiler.startSampling', { samplingInterval: 32 });
    steps(n);
    const { profile } = await ses.post('HeapProfiler.stopSampling');
    let tot = 0;
    (function walk(nd) { if (/src\/actors\//.test(nd.callFrame.url)) tot += nd.selfSize; for (const ch of nd.children) walk(ch); })(profile.head);
    return tot / n;
  };
  steps(4000);               // 预热（让 TurboFan 优化掉装箱）
  const idleB = await measure(4000);
  h.playAction('longcast'); g.playAction('longcast');   // 长动作：残影 + 闪白 + 表情一直在算
  steps(2000);
  const actB = await measure(4000);
  ses.disconnect();
  console.log('INFO 每帧分配（采样）：待机 ' + idleB.toFixed(1) + ' B/帧，动作（残影 + 闪白 + 表情）' + actB.toFixed(1) + ' B/帧（2 人 + 5 怪；只剩调用边界的数字装箱）');
  ok(idleB < 64, '⑨ 待机每帧零分配（< 64 B/帧：只允许数字装箱）', idleB);
  ok(actB < 64, '⑨ 动作 + 残影每帧零分配（< 64 B/帧）', actB);
  // 帧耗时（node，假 GL：只算更新 + 蒙皮 + 提交调用的 CPU）
  const t0 = performance.now(); steps(2000); const ms = (performance.now() - t0) / 2000;
  console.log('INFO node 下 2 人 + 5 怪每帧更新 + 蒙皮 ' + ms.toFixed(3) + ' ms（假 GL）');
  ok(ms < 1.0, '⑨ 每帧更新 + 提交 < 1 ms（node 假 GL）', ms);
  r.dispose();
}

/* ======================= ⑩ 适配器 ======================= */
{
  const { makeDom } = await import(join(ROOT, 'tools/integ/domstub.mjs').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
  const { doc } = makeDom();
  const stats = { writes: 0 };
  const cache = new Map();
  const w = {
    style(el, k, v) { const key = el; const c = cache.get(key) || {}; cache.set(key, c); if (c['s' + k] === v) return false; c['s' + k] = v; if (v == null) el.style.removeProperty(k); else el.style.setProperty(k, String(v)); stats.writes++; return true; },
    attr(el, k, v) { const c = cache.get(el) || {}; cache.set(el, c); if (c['a' + k] === v) return false; c['a' + k] = v; if (v == null) el.removeAttribute(k); else el.setAttribute(k, String(v)); stats.writes++; return true; },
  };
  const { r, env } = await setup({ ids: ['thero', 'tbeast', 'tgun'] });
  let fb = 0;
  const fallback = (o) => { fb++; return { el: null, ref: o.ref, fallback: true }; };
  const make = createSkeletalActorFactory(r, { heroes: { p1: 'thero', p2: 'tgun' }, fallback });
  const CHIBI = { w: 160, h: 220, figH: 210, chestDy: 118, headDy: 232 }, S = { w: 120, h: 130, figH: 120, chestDy: 70, headDy: 142 };
  const fig = (x, y, d, face) => ({ x, y, s: 1, face, box: { x: x - d.w / 2, y: y - d.h, w: d.w, h: d.h }, chest: { x, y: y - d.chestDy }, head: { x, y: y - d.headDy } });
  const p1 = make({ doc, ref: 'p1', kind: 'player', pid: 'p1', shape: 'player', dims: CHIBI, w, soulLift: 24 });
  const p2 = make({ doc, ref: 'p2', kind: 'player', pid: 'p2', shape: 'player', dims: CHIBI, w, soulLift: 24 });
  const e1 = make({ doc, ref: 'e1', kind: 'enemy', shape: 'tbeast', dims: S, w, soulLift: 24 });
  const x1 = make({ doc, ref: 'e2', kind: 'enemy', shape: 'jelly', dims: S, w, soulLift: 24 });
  ok(x1.fallback && fb === 1, '⑩ 没预载的演员走 fallback');
  const el = p1.el;
  ok(el.getAttribute('class') === 'ts-stg-actor ts-p1' && el.getAttribute('data-ts') === 'actor' && el.getAttribute('data-ref') === 'p1' && el.getAttribute('data-kind') === 'player', '⑩ 根元素类名与 data-ts / ref / kind', el.getAttribute('class'));
  ok(el.children.length === 1 && el.children[0].getAttribute('class') === 'ts-stg-a-frame', '⑩ 只有一个高亮框子元素（不放 SVG）');
  const f1 = fig(430, 600, CHIBI, 1), fe = fig(960, 606, S, -1);
  p1.place(f1); p2.place(fig(215, 492, CHIBI, 1)); e1.place(fe);
  ok(el.style.getPropertyValue('left') === f1.box.x + 'px' && el.style.getPropertyValue('z-index') === '600', '⑩ place 写位置与 z-index', el.style.getPropertyValue('left'));
  const w0 = stats.writes; p1.place(f1);
  ok(stats.writes === w0, '⑩ 同样的站位再 place 不写 DOM', stats.writes - w0);
  p1.setPose('ready');
  ok(el.getAttribute('data-pose') === 'ready' && p1.actor.state === 'idle', '⑩ setPose(ready) → idle 状态');
  p1.setHighlight('acting');
  ok(el.getAttribute('data-hl') === 'acting', '⑩ setHighlight 写 data-hl');
  const out = { x: 0, y: 0 };
  ok(p1.anchorInto('chest', out) && near(out.x, 430, 3), '⑩ anchorInto 零分配取锚点', { ...out });
  const an = p1.anchors();
  ok(an && an.foot && an.chest && an.head && near(an.foot.x, 430, 1), '⑩ anchors() = { foot, chest, head }', an);
  // lunge / return
  let lr = 'pending';
  p1.act('lunge', { dx: 400, dy: 6, dur: 999 }).then(() => { lr = 'done'; });
  ok(p1.lunged, '⑩ lunge 后 lunged = true');
  env.run(250); await flush();
  ok(lr === 'pending', '⑩ lunge 的 Promise 不按 opts.dur，等命中帧', lr);
  env.run(150); await flush();
  ok(lr === 'done', '⑩ lunge 在命中帧兑现', lr);
  e1.act('hit', { heavy: true }); env.run(30);
  ok(e1.actor.action === 'hit' && e1.actor._dbg.c.heavy === true, '⑩ hit 透传 heavy');
  let rt = 'pending';
  p1.act('return', {}).then(() => { rt = 'done'; });
  ok(!p1.lunged, '⑩ return 后 lunged = false');
  env.run(400); await flush();
  ok(rt === 'pending' || p1.actor.action === 'move', '⑩ return 等 attack 演完再 move', { rt, act: p1.actor.action });
  env.run(1200); await flush();
  p1.anchorInto('foot', out);
  ok(rt === 'done' && near(out.x, 430, 1.5), '⑩ return：回到原位', { rt, ...out });
  // 还没点回位时，原地施放不能把人拉回去（人就该停在前面等 cardMove）
  p1.act('lunge', { dx: 400, dy: 6 });
  env.run(1200); await flush();
  p1.anchorInto('foot', out);
  const heldX = out.x;
  ok(p1.lunged && p1.actor.lunged && heldX > 500, '⑩ 收势后停在前面', { flag: p1.lunged, x: heldX });
  p1.act('cast');
  env.run(800); await flush();
  p1.anchorInto('foot', out);
  ok(p1.lunged && p1.actor.lunged && out.x > 500, '⑩ 未回位时施放演完仍停在前面', { flag: p1.lunged, x: out.x, act: p1.actor.action });
  // 回位起步后立刻被施放 / 受击打断（进度仍是 0）：打断的动作演完要再走回去
  let cutRt = 'pending';
  p1.act('return', {}).then(() => { cutRt = 'done'; });
  await flush();
  ok(cutRt === 'done' && p1.actor.action === 'move' && !p1.lunged, '⑩ 回位节拍在起步时兑现，不等走完', { cutRt, act: p1.actor.action, flag: p1.lunged });
  p1.act('cast');
  ok(p1.actor.action === 'cast' && p1.actor.lunged, '⑩ 施放打断回位，人还在前面', { act: p1.actor.action, l: p1.actor.lunged });
  env.run(800); await flush();
  ok(p1.actor.action === 'move', '⑩ 施放演完后补走回位', p1.actor.action);
  env.run(800); await flush();
  p1.anchorInto('foot', out);
  ok(!p1.actor.lunged && near(out.x, 430, 1.5), '⑩ 施放打断回位后仍回到原位', { ...out, act: p1.actor.action });
  p1.act('lunge', { dx: 400, dy: 6 });
  env.run(1200); await flush();
  p1.act('return', {});
  await flush();
  p1.act('hit', { heavy: true });
  ok(p1.actor.action === 'hit' && p1.actor.lunged, '⑩ 受击打断回位，人还在前面', { act: p1.actor.action });
  env.run(800); await flush();
  ok(p1.actor.action === 'move', '⑩ 受击演完后补走回位', p1.actor.action);
  env.run(800); await flush();
  p1.anchorInto('foot', out);
  ok(!p1.actor.lunged && near(out.x, 430, 1.5), '⑩ 受击打断回位后仍回到原位', { ...out, act: p1.actor.action });
  // 连击：新的前冲取消上一段没走完的回位，收势后停在前面，等这次自己的 return
  p1.act('lunge', { dx: 400, dy: 6 });
  env.run(1200); await flush();
  const chain = p1.act('return', {});
  await flush();
  ok(p1.actor.action === 'move', '⑩ 连击前先起步回位');
  p1.act('lunge', { dx: 400, dy: 6 });
  ok(p1.actor.action === 'attack' && p1.lunged, '⑩ 新前冲打断回位并自己占住 lunged');
  await chain;
  env.run(1200); await flush();
  p1.anchorInto('foot', out);
  ok(p1.actor.action !== 'move' && p1.actor.lunged && out.x > 500, '⑩ 新前冲演完停在前面，不吃上一段回位', { act: p1.actor.action, x: out.x });
  p1.act('return', {});
  env.run(800); await flush();
  env.run(800); await flush();
  p1.anchorInto('foot', out);
  ok(!p1.actor.lunged && near(out.x, 430, 1.5), '⑩ 连击的这次 return 走回原位', { ...out, act: p1.actor.action });
  // 远程
  let gr = 'pending';
  p2.act('lunge', { dx: 700, dy: 110 }).then(() => { gr = 'done'; });
  ok(!p2.lunged, '⑩ 远程 lunge 不设 lunged（stage 不会叫 return）');
  env.run(30);
  ok(Number.isFinite(p2.actor._dbg.c.aimX), '⑩ 远程带 aim');
  env.run(800); await flush();
  ok(gr === 'done', '⑩ 远程开火在命中帧兑现', gr);
  p2.act('cast', { fx: 'shot', aim: { x: 980, y: 510 } });
  ok(p2.actor.action === 'attack', '⑩ 远程射击牌使用普通攻击姿势');
  const muzzle = {};
  ok(p2.anchorInto('muzzle', muzzle) && muzzle.x > p2.anchors().chest.x, '⑩ 适配器提供枪口锚点');
  env.run(1000);
  // die / soul / revive
  let dd = 'pending';
  e1.act('die').then(() => { dd = 'done'; });
  e1.setPose('dead');   // stage 的 update 在 play 之后：不打断 death
  ok(e1.actor.action === 'death', '⑩ setPose(dead) 不打断正在演的 death', e1.actor.action);
  env.run(1000); await flush();
  ok(dd === 'done' && e1.actor.state === 'dead', '⑩ die → death，结束 dead', { dd, s: e1.actor.state });
  p1.act('soul'); p1.setPose('down');
  ok(el.getAttribute('data-down') === '' && p1.actor.action === 'down', '⑩ soul → down（data-down）');
  env.run(800); await flush();
  ok(p1.actor.state === 'down', '⑩ soul 结束停在 down');
  p1.act('revive'); p1.setPose('idle');
  env.run(800); await flush();
  ok(p1.actor.state === 'idle' && !el.hasAttribute('data-down'), '⑩ revive → idle');
  // 灰盒口径别名
  let pa = 'pending';
  p1.playAction('attack', { dx: 300, dy: 0 }).then(() => { pa = 'done'; });
  for (let i = 0; i < 50; i++) { env.run(50); await flush(); }
  p1.anchorInto('foot', out);
  ok(pa === 'done' && near(out.x, 430, 1.5), '⑩ playAction(attack) = 前冲 → 回位', { pa, ...out });
  // destroy
  const parent = doc.createElement('div'); parent.appendChild(e1.el);
  e1.destroy();
  ok(!e1.el.parentNode && r.stats().actors === 2, '⑩ destroy 移除 DOM 并释放实例', r.stats().actors);
  r.dispose();
}

/* ======================= ⑪ 首领生图演员的运行时扩展（苍翼 / 孢冠，技术美术 2026-11-21）=======================
 * 显式权重 mesh.weights（base64 解码、按格点取表、校验长度）、动作模块 action(名字) 工厂（attack_dive / transform）、
 * 持续姿态 react('mode')（0.4 秒渐变、省电直接到位、高空 air 叠加、动作 lift 落地）、适配器 setMode / 按招式选攻击 / transform 退回 cast。 */
{
  const { decodeWeights } = await import('../rig.js');
  const bytes = Uint8Array.from({ length: 7 * 7 * 2 }, (_, i) => (i % 2 ? 255 - ((i * 37) % 256) : (i * 37) % 256));
  const b64 = Buffer.from(bytes).toString('base64');
  ok(decodeWeights(b64).every((v, i) => v === bytes[i]) && decodeWeights(b64).length === bytes.length, '⑪ decodeWeights 与 Buffer base64 逐字节一致');
  const bossRig = (o) => beastRig(Object.assign({
    id: 'tboss', motion: 'beast', cls: 'B',
    bones: [
      { name: 'root', parent: null, x: 300, y: 560, tx: 300, ty: 400 },
      { name: 'body', parent: 'root', x: 300, y: 560, tx: 300, ty: 260 },
      { name: 'wing', parent: 'body', x: 300, y: 300, tx: 450, ty: 100 },
    ],
    parts: [{ name: 'skin', x: 60, y: 60, w: 480, h: 510, z: 10, bone: 'body', mesh: { cols: 6, rows: 6, weights: { bones: ['body', 'wing'], data: b64 } } }],
    anchors: { foot: { bone: 'root', x: 300, y: 560 }, chest: { bone: 'body', x: 300, y: 330 }, head: { bone: 'body', x: 300, y: 60 }, hit: { bone: 'body', x: 300, y: 330 } },
    faces: { part: 'skin', blink: null, items: {} },
    actions: {
      idle: { dur: 2, p: { waves: [{ bone: 'body', ch: 'sy', amp: 0.01, period: 2 }], modes: { high: { air: 50, base: 0.5, pose: { wing: [0, 0, 0, 1, 0.9] }, waves: [{ bone: 'wing', ch: 'rot', amp: 0.1, period: 0.8 }] } } } },
      attack: { dur: 0.6, hit: 0.3, p: {} }, hit: { dur: 0.3, p: {} }, cast: { dur: 0.5, hit: 0.25, p: {} },
      down: { dur: 0.4, end: 'down', p: {} }, revive: { dur: 0.4, p: {} }, death: { dur: 0.5, end: 'dead', p: {} },
      attack_dive: { dur: 0.8, hit: 0.5, travel: [0.2, 0.5], p: { keys: { wing: [[0, 0], [0.5, 0, 0, 0, 1, 0.7]] }, out: { lift: [[0, 1], [0.5, 0, 'in'], [0.8, 1]] } } },
    },
  }, o || {}));
  const tryV = (r) => { try { validateRig(r); return ''; } catch (e) { return e.message; } };
  ok(tryV(bossRig()) === '', '⑪ 带 mesh.weights 的 rig 通过校验', tryV(bossRig()));
  const bad = bossRig(); bad.parts[0].mesh.weights.data = b64.slice(0, 40);
  ok(/weights\.data/.test(tryV(bad)), '⑪ 权重字节数不对 → 报 weights.data', tryV(bad));
  const bad2 = bossRig(); bad2.parts[0].mesh.auto = true;
  ok(/三选一/.test(tryV(bad2)), '⑪ weights 与 auto 同时写 → 报错', tryV(bad2));
  const tpl = buildTemplate(bossRig(), getMotion('beast'), null), m = tpl.parts[0].mesh;
  let wOk = true;
  for (let v = 0; v < m.nv; v++) { const a = bytes[v * 2], b = bytes[v * 2 + 1], s = a + b; if (s > 0 && (!near(m.wt[v * 2], a / s, 1e-5) || !near(m.wt[v * 2 + 1], b / s, 1e-5))) wOk = false; }
  ok(wOk && Array.from(m.bones).join() === '1,2', '⑪ 逐顶点权重按格点取表（归一后与字节表一致），骨骼 = weights.bones', Array.from(m.bones));
  ok(typeof tpl.fns.attack_dive === 'function', '⑪ rig 另写的动作 attack_dive 由 beast.action 工厂建出姿势函数');

  // 运行时：姿态渐变 / 高空 air / 俯冲 lift / 适配器
  const env = fakeEnv(), gl = fakeGL();
  const r = createActorRenderer(fakeCanvas(gl), { source: fakeSource({ tboss: () => bossRig() }), env, idleMode: 'breathe' });
  await r.preload(['tboss']);
  const a = r.spawn('tboss', { ref: 'e1' });
  placeBeast(a);
  env.run(200);
  const foot = { x: 0, y: 0 };
  a.getAnchor('chest', foot); const y0 = foot.y;
  a.react('mode', { name: 'high' });
  env.run(200);
  const S = a._dbg.S;
  ok(S.mode === 'high' && S.modeK > 0.2 && S.modeK < 0.8 && a._busy(), '⑪ react(mode) 0.4 秒渐变：0.2 秒时一半左右、渐变中算忙', { k: S.modeK });
  env.run(400);
  a.getAnchor('chest', foot);
  ok(S.modeK === 1 && foot.y < y0 - 10, '⑪ 高空到位：胸口抬高（air 50 ref px）', { k: S.modeK, dy: foot.y - y0 });
  // 适配器：lunge 带 move = dive → attack_dive；没有的招式 → attack；transform 没有 → cast；setMode 值没变不重发
  {
    const { makeDom } = await import(join(ROOT, 'tools/integ/domstub.mjs').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
    const { doc } = makeDom();
    const w = { style(el, k, v) { el.style.setProperty(k, String(v)); return true; }, attr(el, k, v) { if (v == null) el.removeAttribute(k); else el.setAttribute(k, String(v)); return true; } };
    const make = createSkeletalActorFactory(r, { enemies: { boss: 'tboss' }, fallback: () => ({ fallback: true }) });
    const BD = { w: 420, h: 470, figH: 450, chestDy: 250, headDy: 486 };
    const e = make({ doc, ref: 'e9', kind: 'enemy', key: 'boss', shape: 'blob', dims: BD, w, soulLift: 24 });
    e.place({ x: 1200, y: 606, s: 1, face: -1, box: { x: 990, y: 136, w: 420, h: 470 }, chest: { x: 1200, y: 356 }, head: { x: 1200, y: 120 } });
    const seen = [];
    const pa = e.actor.playAction.bind(e.actor);
    e.actor.playAction = (n, o) => { seen.push(n); return pa(n, o); };
    e.act('lunge', { dx: -300, dy: 0, move: 'dive' }); e.act('lunge', { dx: -300, dy: 0, move: 'peck' }); e.act('lunge', { dx: -300, dy: 0 }); e.act('transform', {});
    ok(seen.join() === 'attack_dive,attack,attack,cast', '⑪ 适配器按招式选动作：dive → attack_dive，peck / 不带 → attack；transform 缺 → cast', seen);
    let reacts = 0; const rc = e.actor.react.bind(e.actor); e.actor.react = (k, o) => { if (k === 'mode') reacts++; return rc(k, o); };
    e.setMode('high'); e.setMode('high'); e.setMode(null); e.setMode(undefined);
    ok(reacts === 2, '⑪ setMode 值没变不重发（high、high、null、undefined → 2 次）', reacts);
    e.destroy();
  }
  r.dispose();
  // 省电：直接到位
  const env2 = fakeEnv(), r2 = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource({ tboss: () => bossRig() }), env: env2, idleMode: 'still' });
  await r2.preload(['tboss']);
  const a2 = r2.spawn('tboss', { ref: 'e2' }); placeBeast(a2); env2.run(100);
  a2.react('mode', { name: 'high' });
  ok(a2._dbg.S.modeK === 1 && a2._dbg.S.mode === 'high', '⑪ 省电（still）：姿态直接到位，不放渐变', a2._dbg.S.modeK);
  // 俯冲 lift：命中帧落回地面（air 只剩动作自己的 0）
  const pr = a2.playAction('attack_dive', { dx: -200 });
  let hitY = null; a2._dbg.S.onHit = null;
  pr.then(() => { const o = { x: 0, y: 0 }; a2.getAnchor('foot', o); hitY = o.y; });
  for (let i = 0; i < 40 && hitY === null; i++) { env2.run(20); await flush(); }
  ok(hitY !== null && a2._dbg.c.out.air < 6, '⑪ 高空里播 attack_dive：lift 在命中帧把高空的 air（50）收到接近 0', { air: a2._dbg.c.out.air });
  ok(a2.hasAction('attack_dive') && !a2.hasAction('attack_peck') && !a2.hasAction('transform'), '⑪ hasAction 按 rig 动作表回答');
  r2.dispose();
}

/* ======================= ⑫ 连续量 react('level')（第二幕技术美术 2026-11-21：千灯灯数 / 衡的秤倾）=======================
 * beast 的 idle.p.levels：权重 clamp((level − a)/(b − a)) × pose；运行时线性逼近（LEVEL_RATE 2.8 格/秒）、省电直接到位、逼近中算忙；适配器 setLevel 值没变不重发。 */
{
  const lvRig = () => beastRig({
    id: 'tlamp', motion: 'beast', cls: 'B',
    bones: [
      { name: 'root', parent: null, x: 300, y: 560, tx: 300, ty: 400 },
      { name: 'body', parent: 'root', x: 300, y: 560, tx: 300, ty: 260 },
      { name: 'g1', parent: 'body', x: 200, y: 300, tx: 200, ty: 260 }, { name: 'g2', parent: 'body', x: 400, y: 300, tx: 400, ty: 260 },
    ],
    parts: [{ name: 'body', x: 60, y: 60, w: 480, h: 510, z: 10, bone: 'body' },
      { name: 'g1', x: 160, y: 260, w: 80, h: 80, z: 20, bone: 'g1' }, { name: 'g2', x: 360, y: 260, w: 80, h: 80, z: 20, bone: 'g2' }],
    anchors: { foot: { bone: 'root', x: 300, y: 560 }, chest: { bone: 'body', x: 300, y: 330 }, head: { bone: 'body', x: 300, y: 60 }, hit: { bone: 'body', x: 300, y: 330 } },
    faces: { part: 'body', blink: null, items: {} },
    actions: {
      idle: { dur: 2, p: { waves: [], levels: [{ bone: 'g1', a: 1, b: 0, pose: [0, 0, 0, 0, 0] }, { bone: 'g2', a: 2, b: 1, pose: [0, 0, 0, 0, 0] }, { bone: 'body', a: 0, b: -1, pose: [0, 0, 20, 1, 1] }] } },
      attack: { dur: 0.6, hit: 0.3, p: {} }, hit: { dur: 0.3, p: {} }, cast: { dur: 0.5, hit: 0.25, p: {} },
      down: { dur: 0.4, end: 'down', p: {} }, revive: { dur: 0.4, p: {} }, death: { dur: 0.5, end: 'dead', p: {} },
    },
  });
  const { resetPose } = await import('../mesh_rig.js');
  const tpl = buildTemplate(lvRig(), getMotion('beast'), null), mo = getMotion('beast');
  const poseAtLevel = (level) => { const P = resetPose(new Float32Array(tpl.nb * 5)); const c = { K: tpl.K, out: { air: 0, flash: 0, alpha: 1 }, state: 'idle', phase: 0, level }; mo.idle(P, 0.3, c); return P; };
  const g1 = tpl.B.g1 * 5, g2 = tpl.B.g2 * 5, bd = tpl.B.body * 5;
  const p2 = poseAtLevel(2), p15 = poseAtLevel(1.5), p0 = poseAtLevel(0), pm = poseAtLevel(-1);
  const nr = (x, y) => near(x, y, 1e-5);
  ok(nr(p2[g1 + 3], 1) && nr(p2[g2 + 3], 1) && nr(p15[g1 + 3], 1) && nr(p15[g2 + 3], 0.5) && nr(p0[g1 + 3], 0) && nr(p0[g2 + 4], 0),
    '⑫ levels：level 2 两盏都在、1.5 第二盏一半、0 两盏都缩没（权重 clamp((level − a)/(b − a))）', [p15[g2 + 3], p0[g1 + 3]]);
  ok(nr(pm[bd + 2], 20) && nr(p0[bd + 2], 0), '⑫ levels：b < a 反向（level −1 时 body 下沉 20）', [pm[bd + 2], p0[bd + 2]]);
  const env = fakeEnv(), r = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource({ tlamp: () => lvRig() }), env, idleMode: 'breathe' });
  await r.preload(['tlamp']);
  const a = r.spawn('tlamp', { ref: 'e1' }); placeBeast(a); env.run(100);
  a.react('level', { v: 2 }); env.run(360);
  const L = a._dbg.c.level;
  ok(L > 0.8 && L < 1.3 && a._busy(), '⑫ react(level) 线性逼近（2.8 格/秒：0.36 秒约 1 格）、逼近中算忙', L);
  env.run(800);
  ok(a._dbg.c.level === 2, '⑫ 逼近到位', a._dbg.c.level);
  a.react('level', { v: 0, snap: true });
  ok(a._dbg.c.level === 0, '⑫ snap：直接到位（stage 第一次给值用）', a._dbg.c.level);
  {
    const { makeDom } = await import(join(ROOT, 'tools/integ/domstub.mjs').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
    const { doc } = makeDom();
    const w = { style(el, k, v) { el.style.setProperty(k, String(v)); return true; }, attr(el, k, v) { if (v == null) el.removeAttribute(k); else el.setAttribute(k, String(v)); return true; } };
    const e = createSkeletalActorFactory(r, { enemies: { boss: 'tlamp' }, fallback: () => ({ fallback: true }) })({ doc, ref: 'e9', kind: 'enemy', key: 'boss', shape: 'blob', dims: { w: 420, h: 470, figH: 450, chestDy: 250, headDy: 486 }, w, soulLift: 24 });
    let n = 0; const rc = e.actor.react.bind(e.actor); e.actor.react = (k, o) => { if (k === 'level') n++; return rc(k, o); };
    e.setLevel(8, true); e.setLevel(8); e.setLevel(7); e.setLevel(7);
    ok(n === 2, '⑫ 适配器 setLevel 值没变不重发（8 snap、8、7、7 → 2 次）', n);
    e.destroy();
  }
  r.dispose();
  const env2 = fakeEnv(), r2 = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource({ tlamp: () => lvRig() }), env: env2, idleMode: 'still' });
  await r2.preload(['tlamp']);
  const a2 = r2.spawn('tlamp', { ref: 'e2' }); placeBeast(a2); env2.run(100);
  a2.react('level', { v: 2 });
  ok(a2._dbg.c.level === 2, '⑫ 省电（still）：连续量直接到位，不放过程', a2._dbg.c.level);
  r2.dispose();
}

/* ======================= ⑬ 星魂姿势（战斗视觉岗 2026-11-23：凛的星魂专门姿态）=======================
 * beast 的 idle.p.down.pose：state 'down' 时叠在待机上；动作的 out.soul 轨道在 down / revive 里渐变，c.state 已是 'down' 时只补差额（值 − 1）。 */
{
  const soulRig = () => beastRig({
    id: 'tsoul', motion: 'beast', kind: 'hero', cls: 'hero', faceDrawn: 1,
    actions: {
      idle: { dur: 2, p: { waves: [], down: { air: 100, alpha: 0.6, bob: 0, pose: { body: [0.2, 0, 0, 1, 1], front: [-0.1, 0, 6, 1.1, 1] } } } },
      attack: { dur: 0.6, hit: 0.3, p: {} }, hit: { dur: 0.3, p: {} }, cast: { dur: 0.5, hit: 0.25, p: { keys: { body: [[0, 0], [0.25, 0.05], [0.5, 0]] } } },
      down: { dur: 0.4, end: 'down', p: { out: { soul: [[0, 0], [0.1, 0], [0.4, 1]], air: [[0, 0], [0.1, 0], [0.4, 100]], alpha: [[0, 1], [0.4, 0.6]] } } },
      revive: { dur: 0.4, end: 'idle', p: { out: { soul: [[0, 1], [0.2, 0]], air: [[0, 100], [0.2, 0]], alpha: [[0, 0.6], [0.2, 1]] } } },
      death: { dur: 0.5, end: 'dead', p: {} },
    },
  });
  const { resetPose } = await import('../mesh_rig.js');
  const mo = getMotion('beast'), tpl = buildTemplate(soulRig(), mo, null);
  const bd = tpl.B.body * 5, fr = tpl.B.front * 5, nr = (x, y) => near(x, y, 1e-5);
  const poseOf = (state, act, t) => {
    const P = resetPose(new Float32Array(tpl.nb * 5)), c = { K: tpl.K, out: { air: 0, flash: 0, alpha: 1 }, state, phase: 0, level: 0 };
    mo.idle(P, 0.3, c);
    if (act) tpl.fns[act](P, t, c);
    return { P, out: c.out };
  };
  const idle0 = poseOf('idle'), soul = poseOf('down');
  ok(nr(idle0.P[bd], 0) && nr(soul.P[bd], 0.2) && nr(soul.P[fr], -0.1) && nr(soul.P[fr + 2], 6) && nr(soul.P[fr + 3], 1.1) && nr(soul.out.air, 100) && nr(soul.out.alpha, 0.6),
    '⑬ down.pose：state down 时叠上星魂姿势（转角 / 平移 / 缩放）+ 上浮 + 半透明，idle 时没有', [idle0.P[bd], soul.P[bd], soul.P[fr + 3]]);
  const d0 = poseOf('idle', 'down', 0.05), dm = poseOf('idle', 'down', 0.25), d1 = poseOf('idle', 'down', 0.4);
  ok(nr(d0.P[bd], 0) && nr(dm.P[bd], 0.1) && nr(dm.out.air, 50) && nr(d1.P[bd], 0.2) && nr(d1.P[fr + 3], 1.1) && nr(d1.out.air, 100),
    '⑬ out.soul：down 动作里（状态还是 idle）姿势按轨道 0 → 1 渐入，结束时与星魂待机逐值相等', [d0.P[bd], dm.P[bd], d1.P[bd]]);
  const dAlt = poseOf('down', 'down', 0.25);
  ok(nr(dAlt.P[bd], dm.P[bd]) && nr(dAlt.P[fr + 2], dm.P[fr + 2]), '⑬ out.soul：运行时先切了状态（待机层已叠满）也是同一个姿势（只补差额）', [dAlt.P[bd], dm.P[bd]]);
  const r0 = poseOf('down', 'revive', 0), rm = poseOf('down', 'revive', 0.1), r1 = poseOf('down', 'revive', 0.3);
  ok(nr(r0.P[bd], 0.2) && nr(rm.P[bd], 0.1) && nr(rm.out.air, 50) && nr(r1.P[bd], 0) && nr(r1.P[fr + 3], 1) && nr(r1.out.air, 0) && nr(r1.out.alpha, 1),
    '⑬ out.soul：revive（状态是 down）里 1 → 0 渐出，落地后回到常态', [r0.P[bd], rm.P[bd], r1.P[bd]]);
  const cs = poseOf('down', 'cast', 0.25);
  ok(nr(cs.P[bd], 0.25) && nr(cs.out.air, 100), '⑬ 星魂状态下施放：星魂姿势与上浮照旧，动作叠在上面', [cs.P[bd], cs.out.air]);
  // 运行时走一遍：down → 星魂待机 → revive，状态与姿势接得上
  const env = fakeEnv(), r = createActorRenderer(fakeCanvas(fakeGL()), { source: fakeSource({ tsoul: () => soulRig() }), env });
  await r.preload(['tsoul']);
  const a = r.spawn('tsoul', { ref: 'p1' }); a.place({ x: 400, y: 600, s: 1, face: 1, figH: 210 }); env.run(100);
  a.playAction('down'); env.run(700);
  ok(a.state === 'down' && nr(a._dbg.P[bd], 0.2), '⑬ 运行时：down 演完停在 down，姿势 = 星魂姿势', [a.state, a._dbg.P[bd]]);
  a.playAction('revive'); env.run(700);
  ok(a.state === 'idle' && nr(a._dbg.P[bd], 0), '⑬ 运行时：revive 演完回 idle，星魂姿势撤掉', [a.state, a._dbg.P[bd]]);
  r.dispose();
}

/* ======================= ⑭ 前冲起步不瞬移（战斗视觉岗 2026-11-23：露缇亚出招第 0 帧瞬移 40 设计 px）=======================
 * 测试动作 atk 先后撤（root −30 @0.15）再前冲（+120 @0.3）。旧口径进度 = (root − rMin) / 跨度，t = 0 就是 30/150 = 0.2 → 脚底先跳出 0.2·dx。
 * 现在后撤段（最低点之前）进度恒 0：第 0 帧脚底 = 站位，后撤段只往后不往前，命中帧照旧到 dx。 */
{
  const { r, env } = await setup({ ids: ['thero'] });
  const h = r.spawn('thero', { ref: 'p1' }); placeHero(h);
  r.setIdleMode('still'); env.run(100);
  const out = { x: 0, y: 0 };
  h.getAnchor('foot', out); const x0 = out.x;
  let atHit = null, f0 = null, fwd = -Infinity;
  h.playAction('attack', { dx: 300, dy: 0, onHit: (a) => { a.getAnchor('foot', out); atHit = out.x; } });
  for (let i = 0; i < 9; i++) {   // 0 → 0.15 秒（后撤段），逐 1/60 秒
    env.run(1000 / 60);
    h.getAnchor('foot', out);
    if (f0 === null) f0 = out.x;
    fwd = Math.max(fwd, out.x - x0);
  }
  env.run(600); await flush();
  ok(near(f0, x0, 1), '⑭ 前冲第 0 帧脚底 = 站位（不先跳出 0.2·dx）', { f0, x0 });
  ok(fwd <= 0.5, '⑭ 后撤段脚底只往后不往前', fwd);
  ok(atHit !== null && near(atHit, x0 + 300, 6), '⑭ 命中帧照旧到 dx', { atHit, want: x0 + 300 });
  r.dispose();
}

if (process.env.SELFCHECK === '1') ok(false, 'SELFCHECK：故意的失败');
console.log((fail ? 'FAIL' : 'PASS') + ' actors.test：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
