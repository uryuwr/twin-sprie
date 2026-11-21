/* 比例重绑定（src/actors/reshape.js）纯 node 单测。运行：node src/actors/test/reshape.test.mjs
 * 覆盖：
 *   ① 开关：parseReshapeOverride / withReshape / reshapeOverrides（URL > localStorage > __tsReshape）；rig.reshape 为空 → 原样（模板与旧逻辑逐值相同）
 *   ② 恒等方案（bones 空）→ 骨骼、锚点、网格顶点都不动；未知骨骼 / 链接排后 → 抛错带演员 id
 *   ③ 火枪少女 q：映射后 rig 过 validateRig；头身比（头顶 → 下巴 / 头顶 → 鞋底）在 2.95–3.25；鞋底最低点回原地面、两脚中点 x 不变；
 *      关节连续（子骨骼关节 = 父骨骼变换后的同一点）；表情网格与 head 同骨骼同变换（逐顶点一致）；刚体部件 / 网格绑定姿势不翻面；
 *      腿网格相邻顶点间距不突变（关节处无缝）；躯干改成颈部网格（parts.torso.neck）；动作参数覆盖生效；星魂蜷身 crouch 生效
 *   ④ 动作全时段（30fps）：姿势有限、腿网格不翻面且最小面积比 > 0.3、待机贴地
 *   ⑤ 渲染器：opts.reshape 覆盖生效（模板 figRef 变）、默认（rig.reshape null）不变
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRig, buildTemplate } from '../rig.js';
import { reshapeRig, parseReshapeOverride, withReshape, reshapeOverrides } from '../reshape.js';
import { resetPose, poseToSkin, createInstance, skinMesh } from '../mesh_rig.js';
import { solveLegs } from '../motions/kit.js';
import gunnerMotion from '../motions/gunner.js';
import { createActorRenderer } from '../renderer.js';
import { fakeGL, fakeCanvas, fakeEnv, fakeSource } from './fakes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
let pass = 0, fail = 0;
const ok = (c, m, v) => { if (c) { pass++; return true; } fail++; console.log('FAIL ' + m + (v !== undefined ? '  → ' + JSON.stringify(v) : '')); return false; };
const near = (a, b, e) => Math.abs(a - b) <= e;
// 程序比例方案 q 是按旧 4.4 头身图做的：2026-11-21 起旧图在 assets/actors/gunner_v2（运行时以 id gunner 加载，见 alt.js）；assets/actors/gunner 是 v4 新图，不启用 q
const gunner = () => Object.assign(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors/gunner_v2/rig.json'), 'utf8')), { id: 'gunner' });
const CHIN = [760, 451];   // 原图下巴（work/actors/gunner_q/measure.mjs 的读数）

/* ① 开关 */
{
  const o = parseReshapeOverride('gunner:q, lutia:off ,x');
  ok(o.gunner === 'q' && o.lutia === null && !('x' in o), '① parseReshapeOverride', o);
  const r = { id: 'gunner', reshape: null };
  ok(withReshape(r, { gunner: 'q' }).reshape === 'q' && r.reshape === null, '① withReshape 返回浅拷贝、不改原 rig');
  ok(withReshape(r, { lutia: 'q' }) === r, '① withReshape 没有覆盖时原样返回');
  const g = { location: { search: '?enc=H1&reshape=gunner:q' }, localStorage: { getItem: () => 'gunner:off,lutia:z' }, __tsReshape: { spore: 'k' } };
  const ov = reshapeOverrides(g);
  ok(ov.gunner === 'q' && ov.lutia === 'z' && ov.spore === 'k', '① reshapeOverrides：URL 优先于 localStorage，再合 __tsReshape', ov);
  ok(Object.keys(reshapeOverrides({})).length === 0, '① 没有 location / localStorage 时为空表');
  const rig = gunner();
  ok(rig.reshape === null || rig.reshape === undefined, '① 默认关：assets 的 gunner rig.json 里 reshape 为 null（等制作人看对比图再切）', rig.reshape);
  ok(rig.reshapes && rig.reshapes.q, '① 方案 q 已登记在 rig.reshapes');
  ok(reshapeRig(rig) === null, '① reshape 为空 → reshapeRig 返回 null');
  const t0 = buildTemplate(rig, gunnerMotion, null), t1 = buildTemplate(Object.assign({}, rig, { reshape: undefined }), gunnerMotion, null);
  ok(t0.parts.every((p, j) => p.mesh.rest.every((v, k) => v === t1.parts[j].mesh.rest[k])) && t0.figRef === t1.figRef, '① 关闭时模板与没有该字段时逐值相同');
}

/* ② 恒等方案 / 报错 */
{
  const rig = gunner(); rig.reshape = { bones: {} };
  const R = reshapeRig(rig);
  let id = true;
  for (let i = 0; i < rig.bones.length; i++) { const M = R.M.subarray(i * 6, i * 6 + 6); if (!(near(M[0], 1, 1e-9) && near(M[3], 1, 1e-9) && near(M[1], 0, 1e-9) && near(M[2], 0, 1e-9) && near(M[4], 0, 1e-6) && near(M[5], 0, 1e-6))) id = false; }
  ok(id && near(R.d[0], 0, 1e-6) && near(R.d[1], 0, 1e-6), '② 恒等方案：每根骨骼的绑定变换都是单位阵、不平移');
  const t0 = buildTemplate(gunner(), gunnerMotion, null), t1 = buildTemplate(rig, gunnerMotion, null);
  ok(t0.parts.every((p, j) => p.mesh.rest.every((v, k) => near(v, t1.parts[j].mesh.rest[k], 1e-3))), '② 恒等方案：网格顶点不动');
  let e1 = '';
  try { const r = gunner(); r.reshape = { bones: { nope: 1.2 } }; reshapeRig(r); } catch (e) { e1 = e.message; }
  ok(/gunner/.test(e1) && /nope/.test(e1), '② 未知骨骼 → 抛错带演员 id 和骨骼名', e1);
  let e2 = '';
  try { const r = gunner(); r.reshape = { link: { hip: 'footL' } }; reshapeRig(r); } catch (e) { e2 = e.message; }
  ok(/link\.hip/.test(e2), '② 比例父排在后面 → 抛错', e2);
  let e3 = '';
  try { const r = gunner(); r.reshape = 'zz'; reshapeRig(r); } catch (e) { e3 = e.message; }
  ok(/zz/.test(e3), '② 不存在的方案名 → 抛错', e3);
}

/* ③ 火枪少女 q */
const rigQ = gunner(); rigQ.reshape = 'q';
const RQ = reshapeRig(rigQ);
const tpl = buildTemplate(rigQ, gunnerMotion, null), r2 = tpl.rig;
{
  let valid = true; try { validateRig(r2); } catch (e) { valid = false; console.log(e.message); }
  ok(valid, '③ 映射后的 rig 过 validateRig');
  const hb = tpl.B.head * 6, M = RQ.M, chin = M[hb + 1] * CHIN[0] + M[hb + 3] * CHIN[1] + M[hb + 5];
  const foot = Math.max(...r2.bones.filter((b) => b.contact).flatMap((b) => b.contact.map((c) => c[1])));
  const ratio = (foot - r2.fit.top) / (chin - r2.fit.top);
  ok(ratio > 2.95 && ratio < 3.25, '③ 头身比 2.95–3.25（露缇亚旧版 Q 同量法 3.04）', +ratio.toFixed(2));
  const R0 = gunner();
  const g0 = Math.max(...R0.bones.filter((b) => b.contact).flatMap((b) => b.contact.map((c) => c[1])));
  ok(near(foot, g0, 1e-6), '③ 鞋底最低点回到原地面 y', [foot, g0]);
  const mid = (r) => (r.bones.find((b) => b.name === 'footR').tx + r.bones.find((b) => b.name === 'footL').tx) / 2;
  ok(near(mid(r2), mid(R0), 1e-6), '③ 两脚中点 x 不变', [mid(r2), mid(R0)]);
  ok(r2.fit.foot[0] === R0.fit.foot[0] && r2.fit.foot[1] === R0.fit.foot[1] && r2.anchors.foot.x === R0.anchors.foot.x && r2.anchors.foot.y === R0.anchors.foot.y, '③ 脚底锚点不变（站位 / 主页台面不用改）');
  // 关节连续：子骨骼的新关节 = 比例父的变换作用在旧关节上 = 自己的变换作用在旧关节上
  const BI = tpl.B, link = (rigQ.reshapes.q.link || {});
  let worst = 0, wn = '';
  R0.bones.forEach((b, i) => {
    if (b.parent == null || (rigQ.reshapes.q.move || {})[b.name]) return;   // move 过的关节（头上移露脖子）本来就不跟父变换
    const pi = BI[link[b.name] || b.parent], p = pi * 6, o = i * 6, dd = pi === tpl.root ? RQ.d : [0, 0];   // 根骨骼（脚底）不吃整体平移
    const a = [M[p] * b.x + M[p + 2] * b.y + M[p + 4] + dd[0], M[p + 1] * b.x + M[p + 3] * b.y + M[p + 5] + dd[1]];
    const c = [M[o] * b.x + M[o + 2] * b.y + M[o + 4], M[o + 1] * b.x + M[o + 3] * b.y + M[o + 5]];
    const e = Math.max(Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(a[0] - r2.bones[i].x, a[1] - r2.bones[i].y));
    if (e > worst) { worst = e; wn = b.name; }
  });
  ok(worst < 1e-6, '③ 关节连续（子关节 = 父变换后的同一点 = 新骨骼表里的关节）', { worst, wn });
  // 链内末端 = 下一节关节（腿：大腿末端 = 膝，小腿末端 = 踝）
  const bn = (n) => r2.bones[BI[n]];
  ok(near(bn('legR').tx, bn('shinR').x, 1e-6) && near(bn('legR').ty, bn('shinR').y, 1e-6) && near(bn('shinL').tx, bn('footL').x, 1e-6) && near(bn('shinL').ty, bn('footL').y, 1e-6), '③ 腿链末端与下一节关节重合');
  // 表情网格：与 head 同骨骼、同变换（同框表情共用 head 网格；缩放框的也逐顶点经同一变换）
  const hj = tpl.PI.head;
  let faceOk = tpl.faces.ids.length > 0;
  tpl.faces.ids.forEach((k, i) => { const m = tpl.faces.mesh[i]; if (tpl.faces.part[i] !== hj || m.bones[0] !== tpl.parts[hj].bi) faceOk = false; if (m !== tpl.parts[hj].mesh && m.rest.some((v, q) => !near(v, tpl.parts[hj].mesh.rest[q], 1e-3))) faceOk = false; });
  ok(faceOk, '③ 全部表情头与 head 同骨骼、同绑定变换（换脸逐像素对齐）', tpl.faces.ids);
  // 绑定姿势不翻面、全部有限
  const t0 = buildTemplate(gunner(), gunnerMotion, null);
  let flip = 0, nan = 0;
  tpl.parts.forEach((p, j) => {
    const m = p.mesh, m0 = t0.parts[j].mesh;
    for (let k = 0; k < m.rest.length; k++) if (!Number.isFinite(m.rest[k])) nan++;
    for (let t = 0; t < m.idx.length; t += 3) {
      const a = m.idx[t], b = m.idx[t + 1], d = m.idx[t + 2];
      const ar = (R) => (R[b * 2] - R[a * 2]) * (R[d * 2 + 1] - R[a * 2 + 1]) - (R[d * 2] - R[a * 2]) * (R[b * 2 + 1] - R[a * 2 + 1]);
      if (ar(m.rest) * ar(m0.rest) <= 0) flip++;
    }
  });
  ok(nan === 0 && flip === 0, '③ 绑定姿势：顶点全部有限、没有三角形翻面', { nan, flip });
  // 腿网格：相邻顶点间距（新 / 旧）在一条腿内平滑变化（膝、踝处不开缝、不挤成一条线）
  for (const nm of ['leg_l', 'leg_r']) {
    const m = tpl.parts[tpl.PI[nm]].mesh, m0 = t0.parts[t0.PI[nm]].mesh, C1 = m.cols + 1;
    let lo = Infinity, hi = 0;
    for (let j = 0; j < m.rows; j++) for (let i = 0; i <= m.cols; i++) {
      const v = j * C1 + i, w = v + C1;
      const L = Math.hypot(m.rest[w * 2] - m.rest[v * 2], m.rest[w * 2 + 1] - m.rest[v * 2 + 1]), L0 = Math.hypot(m0.rest[w * 2] - m0.rest[v * 2], m0.rest[w * 2 + 1] - m0.rest[v * 2 + 1]);
      lo = Math.min(lo, L / L0); hi = Math.max(hi, L / L0);
    }
    ok(lo > 0.55 && hi < 1.25, '③ ' + nm + ' 竖向相邻顶点间距比在 0.55–1.25（无缝、无挤压线）', { lo: +lo.toFixed(2), hi: +hi.toFixed(2) });
  }
  ok(!!(r2.parts.find((q) => q.name === 'torso').mesh || {}).weights && tpl.parts[tpl.PI.torso].mesh.nb === 2, '③ 躯干改成颈部网格（挂 chest + head 两根骨骼）');
  ok(r2.actions.hit.p.knee === 8 && r2.actions.hit.p.push === 80 && r2.actions.hit.p.lean === R0.actions.hit.p.lean, '③ 动作参数覆盖生效（hit.knee / push），未覆盖的保留');
  ok(tpl.K.SOUL[tpl.K.i.root + 2] === r2.actions.down.p.crouch, '③ 星魂蜷身下压 crouch 生效', tpl.K.SOUL[tpl.K.i.root + 2]);
  const am = r2.anchors.muzzle;
  ok(am.bone === 'gunL' && am.x !== R0.anchors.muzzle.x, '③ 枪口锚点随 gunL 重新映射', am);
  ok(gunner().reshapes.q && JSON.stringify(rigQ.reshapes.q) === JSON.stringify(gunner().reshapes.q), '③ 原 rig 对象没被改（reshapeRig 深拷）');
}

/* ④ 动作全时段 */
{
  const nb = tpl.nb, P = new Float32Array(nb * 5), W = new Float32Array(nb * 6);
  const c = { rig: tpl.rig, B: tpl.B, K: tpl.K, phase: 0, dx: 0, dy: 0, aimX: tpl.footX + 1400, aimY: tpl.footY - 600, heavy: false, blocked: false, state: 'idle', act: '',
    out: { air: 0, flash: 0, alpha: 1, ghost0: 0, ghost1: 0 }, BX: tpl.BX, BY: tpl.BY, TX: tpl.TX, TY: tpl.TY, legs: tpl.legs, R0: tpl.R0, legsDone: false, drop: 0, knee: 0 };
  const legs = tpl.parts.filter((p) => p.limb === 'leg' || p.name === 'torso'), inst = legs.map((p) => createInstance(p.mesh));
  const runs = [['idle', 'idle', 6], ['attack', 'idle'], ['cast', 'idle'], ['hit', 'idle'], ['down', 'idle'], ['revive', 'down'], ['death', 'idle']];
  for (const [act, st, d0] of runs) {
    const A = tpl.actions[act], dur = A ? A.dur : d0, fn = act === 'idle' ? null : tpl.fns[act];
    c.state = st; c.act = act === 'idle' ? '' : act; c.heavy = act === 'hit';
    let bad = 0, minR = Infinity, ground = 0;
    for (let t = 0; t <= dur + 1e-9; t += 1 / 30) {
      resetPose(P); c.out.air = 0; c.out.flash = 0; c.out.alpha = 1; c.legsDone = false;
      gunnerMotion.idle(P, t, c); if (fn) fn(P, t, c); solveLegs(P, c); poseToSkin(tpl.skel, P, W);
      for (let k = 0; k < P.length; k++) if (!Number.isFinite(P[k])) bad++;
      legs.forEach((p, q) => {
        const m = p.mesh, I = inst[q]; skinMesh(I, W, null);
        for (let s = 0; s < m.idx.length; s += 3) {
          const a = m.idx[s], b = m.idx[s + 1], d = m.idx[s + 2];
          const A0 = (m.rest[b * 2] - m.rest[a * 2]) * (m.rest[d * 2 + 1] - m.rest[a * 2 + 1]) - (m.rest[d * 2] - m.rest[a * 2]) * (m.rest[b * 2 + 1] - m.rest[a * 2 + 1]);
          if (Math.abs(A0) < 1e-6) continue;
          const A1 = (I.pos[b * 2] - I.pos[a * 2]) * (I.pos[d * 2 + 1] - I.pos[a * 2 + 1]) - (I.pos[d * 2] - I.pos[a * 2]) * (I.pos[b * 2 + 1] - I.pos[a * 2 + 1]);
          minR = Math.min(minR, A1 / A0);
        }
      });
      if (act === 'idle') for (const L of tpl.legs) {
        const k = L.fti * 6; let lowest = -Infinity;
        for (let q = 0; q < L.cn; q++) { const x = tpl.BX[L.fti] + L.cx[q], y = tpl.BY[L.fti] + L.cy[q]; lowest = Math.max(lowest, W[k + 1] * x + W[k + 3] * y + W[k + 5]); }
        ground = Math.max(ground, Math.abs(lowest - L.ground));
      }
    }
    ok(bad === 0, '④ ' + act + '：姿势全时段有限');
    ok(minR > 0.3, '④ ' + act + '：腿网格 + 躯干（颈部网格）不翻面、最小面积比 > 0.3', +minR.toFixed(2));
    if (act === 'idle') ok(ground < 1.5, '④ 待机 6 秒：两只鞋底贴地（误差 < 1.5 ref px）', +ground.toFixed(2));
  }
}

/* ⑤ 渲染器覆盖 */
{
  const rigs = { gunner: () => gunner() };
  const mk = async (opts) => {
    const r = createActorRenderer(fakeCanvas(fakeGL()), Object.assign({ source: fakeSource(rigs), env: fakeEnv(), idleMode: 'still' }, opts));
    await r.preload(['gunner']);
    const a = r.spawn('gunner', { ref: 'p2' }); a.place({ x: 400, y: 600, s: 1, face: 1, figH: 210 });
    const o = { x: 0, y: 0 }, h = { x: 0, y: 0 }; a.getAnchor('foot', o); a.getAnchor('head', h);
    r.dispose();
    return { foot: [o.x, o.y], head: [h.x, h.y] };
  };
  const off = await mk({}), on = await mk({ reshape: { gunner: 'q' } });
  ok(near(off.foot[0], on.foot[0], 0.5) && near(off.foot[1], on.foot[1], 0.5), '⑤ 打开后脚底锚点（设计坐标）不变', { off: off.foot, on: on.foot });
  ok(Math.abs(off.head[1] - on.head[1]) > 3, '⑤ opts.reshape 覆盖生效（头顶锚点位置变了）', { off: off.head, on: on.head });
}

console.log((fail ? 'FAIL' : 'PASS') + ' reshape.test：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
