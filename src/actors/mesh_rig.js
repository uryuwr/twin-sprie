// mesh_rig.js · 2D 骨骼 + 网格蒙皮（线性混合蒙皮 LBS）+ WebGL2 渲染器
//
// 【游戏副本】src/actors/mesh_rig.js = 骨骼试水 v1（doc/twin-spire/art/骨骼试水_v1/mesh_rig.js，只读）的副本，演员系统 v1 的改动只在这份：
//   ① texture() 也接受原始像素 { width, height, data: Uint8Array(RGBA，已预乘) }（运行时生成的软影贴图、node 单测）；
//   ② 新增 prepare(inst) / upload(img)：加载时就建好 VAO / 缓冲 / 纹理，帧里不再建 GPU 资源（规格 §7 第 4 条）；
//   ③ createRenderer 的 opt.onLost / opt.onRestored 回调（上下文恢复后由演员渲染器补画一帧）。
//
// 用途：一张部件图铺三角网格，顶点按权重跟随若干根骨骼，在关节处自然弯曲，不需要新图。
//   - 角色的腿：大腿 + 小腿 + 脚掌三根骨骼（骨骼试水 v1）；
//   - "单张图 + 网格变形"档的普通怪：整只怪一张图，挂 2–4 根骨骼（一条链用 chainWeights，分叉用 segmentWeights）。
// 独立 ES 模块：不 import 别的文件，不读写页面全局变量；只有 createRenderer 在没传 canvas 时用 document / OffscreenCanvas 建画布。
// file:// 打开的演示页不能 import ES 模块，用 tools/esm_to_global.mjs 生成的 mesh_rig.global.js（全局名 MeshRig）。
//
// ── 普通怪最小示例（一张图、3 根骨骼：身体 + 两只翅膀；每帧零分配）──
//   import * as MR from './mesh_rig.js';
//   const skel = MR.createSkeleton([                                  // 关节坐标 = 图片像素（绑定坐标），父在前
//     { name: 'body', parent: null, x: 256, y: 420 },
//     { name: 'wingL', parent: 'body', x: 190, y: 230 },
//     { name: 'wingR', parent: 'body', x: 320, y: 230 }]);
//   const mesh = MR.createMesh({ x: 0, y: 0, w: 512, h: 512, cols: 8, rows: 8, bones: [0, 1, 2],   // 静态：同种怪共用
//     weight: MR.segmentWeights([[256, 420, 256, 160], [190, 230, 60, 120], [320, 230, 450, 120]], 40) });
//   const inst = MR.createInstance(mesh);                             // 每只怪一个实例（只有顶点位置）
//   const R = MR.createRenderer({ canvas: fxCanvas });                // 一页一个渲染器，直接上屏
//   const P = MR.resetPose(new Float32Array(skel.n * 5)), W = new Float32Array(skel.n * 6);
//   const VIEW = new Float32Array([0.5, 0, 0, 0.5, 400, 300]);         // 绑定坐标 → 画布设备像素
//   function frame(t) {
//     MR.resetPose(P); P[1 * 5] = 0.4 * Math.sin(t * 9); P[2 * 5] = -0.4 * Math.sin(t * 9);   // 第 k 根骨骼的转角在 P[k * 5]
//     MR.poseToSkin(skel, P, W); MR.skinMesh(inst, W, VIEW);
//     if (R.begin(0, 0, fxCanvas.width, fxCanvas.height)) R.draw(inst, monsterImg);           // 一帧只 begin 一次，再画所有怪
//   }
//   // 换场景：R.releaseMesh(mesh); R.release(monsterImg);   关页面：R.dispose()
//
// ── 坐标与矩阵约定 ──
// - 绑定坐标：部件在绑定姿势（setup）下的坐标。骨骼试水用原图 lutia_sd_01.png 的像素坐标。
// - 矩阵 6 个数一组 [a, b, c, d, e, f]：x' = a·x + c·y + e，y' = b·x + d·y + f（和 Canvas2D setTransform 同序）。
// - 姿势 P：每根骨骼 5 个数 [转角, 平移 x, 平移 y, 缩放 x, 缩放 y]（缩放是绝对值，1 = 不缩放；resetPose 置成单位姿势）。
// - poseToSkin：局部变换 = T(关节 + 平移)·R·S·T(−关节)，世界 = 父世界 · 局部。这样世界矩阵本身就是"蒙皮矩阵"
//   （把绑定坐标的点直接映射到当前姿势），可以直接传给 skinMesh，也可以直接当 Canvas2D 刚体部件的 setTransform。
// - view（可选）：当前姿势坐标 → 目标画布设备像素。skinMesh 输出的 pos / box 都在 view 之后的坐标里。
// - 角度：正 = 顺时针（屏幕 y 向下），与 Canvas2D rotate 一致。
//
// ── 网格与实例 ──
// createMesh 只放静态数据（绑定顶点、uv、权重、三角形）；createInstance 放每只怪自己的输出（pos / box）。
// 同种怪 N 只 = 1 个 mesh + N 个 instance；渲染器按 mesh 共享 uv / 索引缓冲，按 instance 建位置缓冲。
//
// ── 性能约定 ──
// createSkeleton / createMesh / createInstance / *Weights / createRenderer / texture 只在加载时调用；
// 每帧只调 resetPose / poseToSkin / skinMesh / solveLimb / limbBend / begin / draw / blit，这些函数不分配对象。
//
// ── GPU 资源 ──
// 一页一个渲染器，换场景时 release / releaseMesh / releaseInstance 释放用不到的资源，不要反复 createRenderer
// （Chrome 活动上下文超过约 16 个会强制丢掉最旧的那个）。dispose 后渲染器不可再用。

// ───────────────────────── 骨骼 ─────────────────────────

/**
 * 建骨骼表。bones：[{ name, parent, x, y }]，parent = 父骨骼名 / 编号 / null（根）；父骨骼必须排在子骨骼前面。
 * @returns {{ n:number, parent:Int16Array, jx:Float32Array, jy:Float32Array, index:Object<string,number>, names:string[] }}
 */
function createSkeleton(bones) {
  const n = bones.length, index = Object.create(null);
  if (!n) throw new Error('createSkeleton: 骨骼表为空');
  bones.forEach((b, i) => {
    if (index[b.name] !== undefined) throw new Error('createSkeleton: 骨骼名重复 ' + b.name);
    index[b.name] = i;
  });
  const parent = new Int16Array(n), jx = new Float32Array(n), jy = new Float32Array(n);
  bones.forEach((b, i) => {
    const p = b.parent;
    const pi = p === null || p === undefined || p === -1 ? -1 : typeof p === 'number' ? p : index[p];
    if (pi === undefined) throw new Error(`createSkeleton: ${b.name} 的父骨骼 ${p} 不存在`);
    if (pi >= i) throw new Error(`createSkeleton: ${b.name} 的父骨骼必须排在它前面`);
    parent[i] = pi; jx[i] = b.x; jy[i] = b.y;
  });
  return { n, parent, jx, jy, index, names: bones.map((b) => b.name) };
}

/** 把姿势数组置成单位姿势（转角 / 平移 0，缩放 1）。返回 P。 */
function resetPose(P) {
  for (let o = 0; o + 4 < P.length; o += 5) { P[o] = P[o + 1] = P[o + 2] = 0; P[o + 3] = P[o + 4] = 1; }
  return P;
}

/**
 * 姿势 → 每根骨骼的世界矩阵（= 蒙皮矩阵）。P 每根骨骼 5 个数，W 每根骨骼 6 个数（调用方预分配）。不分配对象。
 * 局部 = T(关节 + 平移) · R(转角) · S(缩放) · T(−关节)；世界 = 父世界 · 局部。
 */
function poseToSkin(skel, P, W) {
  const n = skel.n, par = skel.parent, JX = skel.jx, JY = skel.jy;
  for (let i = 0; i < n; i++) {
    const o = i * 5, c = Math.cos(P[o]), s = Math.sin(P[o]), sx = P[o + 3], sy = P[o + 4], px = JX[i], py = JY[i];
    const a = c * sx, b = s * sx, cc = -s * sy, d = c * sy, e = px + P[o + 1] - (a * px + cc * py), f = py + P[o + 2] - (b * px + d * py);
    const k = i * 6, pi = par[i];
    if (pi < 0) { W[k] = a; W[k + 1] = b; W[k + 2] = cc; W[k + 3] = d; W[k + 4] = e; W[k + 5] = f; continue; }
    const q = pi * 6, A = W[q], B = W[q + 1], C = W[q + 2], D = W[q + 3], E = W[q + 4], F = W[q + 5];
    W[k] = A * a + C * b; W[k + 1] = B * a + D * b; W[k + 2] = A * cc + C * d; W[k + 3] = B * cc + D * d;
    W[k + 4] = A * e + C * f + E; W[k + 5] = B * e + D * f + F;
  }
  return W;
}

// ───────────────────────── 网格 ─────────────────────────

/**
 * 建一张规则网格的静态数据（cols × rows 个格子，每格两个三角形，对角线棋盘交替，弯曲时左右对称）。
 * 输出顶点在实例里（createInstance），同种怪共用一个网格。
 * @param {object} o
 * @param {number} o.x, o.y, o.w, o.h  部件图在绑定坐标里的矩形（纹理 uv 0..1 铺满这个矩形）
 * @param {number} o.cols, o.rows       网格分辨率（格子数）
 * @param {number[]} o.bones            挂的骨骼编号（skinMesh 时到骨骼矩阵数组里的下标）
 * @param {(x:number, y:number, out:Float64Array)=>void} [o.weight]  权重函数：给绑定坐标的点填 out[k]（k < bones.length），内部会归一化；只有一根骨骼时可省略
 * @param {(i:number, j:number)=>boolean} [o.keep]  可选：第 i 列第 j 行的格子要不要（例如按 alpha 剔除全透明格子；file:// 下读不到像素就别传）
 */
function createMesh(o) {
  const cols = Math.max(1, o.cols | 0), rows = Math.max(1, o.rows | 0), nb = o.bones.length;
  if (!nb) throw new Error('createMesh: bones 不能为空');
  if (nb > 1 && typeof o.weight !== 'function') throw new Error('createMesh: 多根骨骼时必须给 weight 函数');
  const nv = (cols + 1) * (rows + 1);
  if (nv > 65535) throw new Error('createMesh: 顶点数超过 65535');
  const rest = new Float32Array(nv * 2), uv = new Float32Array(nv * 2), wt = new Float32Array(nv * nb), tmp = new Float64Array(nb);
  for (let j = 0, v = 0; j <= rows; j++) for (let i = 0; i <= cols; i++, v++) {
    const u = i / cols, t = j / rows, x = o.x + o.w * u, y = o.y + o.h * t;
    rest[v * 2] = x; rest[v * 2 + 1] = y; uv[v * 2] = u; uv[v * 2 + 1] = t;
    tmp.fill(0);
    if (nb === 1) tmp[0] = 1; else o.weight(x, y, tmp);
    let s = 0;
    for (let k = 0; k < nb; k++) { if (!(tmp[k] > 0)) tmp[k] = 0; s += tmp[k]; }
    for (let k = 0; k < nb; k++) wt[v * nb + k] = s > 0 ? tmp[k] / s : k === 0 ? 1 : 0;
  }
  const tri = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (o.keep && !o.keep(i, j)) continue;
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;   // a 左上 b 右上 c 左下 d 右下
    if (((i + j) & 1) === 0) tri.push(a, b, d, a, d, c); else tri.push(a, b, c, b, d, c);
  }
  return {
    x: o.x, y: o.y, w: o.w, h: o.h, cols, rows, nv, nt: tri.length / 3, nb,
    bones: Int32Array.from(o.bones), rest, uv, wt, idx: Uint16Array.from(tri),
  };
}

/** 一只怪 / 一个部件的输出：pos = skinMesh 写入的顶点（view 之后的坐标），box = pos 的包围盒 [minX, minY, maxX, maxY]。 */
function createInstance(mesh) {
  return { mesh, pos: new Float32Array(mesh.nv * 2), box: new Float32Array(4) };
}

/**
 * 骨骼链权重：pts = [p0, p1, …, pn]（绑定坐标），第 k 根骨骼从 p_k 到 p_{k+1}，共 n 根，顺序与 createMesh 的 bones 一致。
 * 第 k 个关节（p_{k+1}，k = 0..n−2）处按"沿链方向的投影"做 smoothstep 过渡。判断面 = 过关节、垂直于前后两段方向平均的直线，
 * 所以斜着的腿也按腿的方向分段，不按图片的横行分段。权重：w0 = 1 − S1，w1 = S1·(1 − S2)，…，w_{n−1} = S1·…·S_{n−1}（和恒为 1）。
 * 过渡半宽 r_eff = max(bands[k], spread[k] × 点到链轴的横向距离)：
 *   - bands：肢体内部的过渡半宽。经验：≥ 肢体半宽 × tan(最大弯曲角 / 2) 时内侧不打折；再宽，关节读成一段圆弧（Q 版合适）。
 *   - spread：离轴越远过渡越宽。LBS 下离关节横向 d 的点，两根骨骼的位移差 ≈ d × 相对转角 θ，压缩率 ≈ dθ / 2r，
 *     取 spread ≈ θmax / 1.2 可保证面积比 ≥ 0.4、不翻面。斜着的肢体图片矩形里有大片透明角落离轴很远，不加这一项会在那里打折。
 * 只适合单条骨骼链；分叉（身体 + 两只翅膀 / 两条触手）用 segmentWeights。
 * @param {number[][]} pts
 * @param {number|number[]} bands  每个关节的过渡半宽（或统一一个数）
 * @param {number|number[]} [spread=0]  每个关节的横向放宽系数
 */
function chainWeights(pts, bands, spread = 0) {
  const n = pts.length - 1;
  if (n < 1) throw new Error('chainWeights: 至少两个点（一根骨骼）');
  const J = new Float64Array(Math.max(1, n - 1) * 6);    // 每个关节：x, y, 法向 nx, ny, 半宽 r, 放宽 k
  for (let k = 0; k < n - 1; k++) {
    const p0 = pts[k], p1 = pts[k + 1], p2 = pts[k + 2];
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], bx = p2[0] - p1[0], by = p2[1] - p1[1];
    const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
    const dx = ax / la + bx / lb, dy = ay / la + by / lb, l = Math.hypot(dx, dy) || 1;
    J[k * 6] = p1[0]; J[k * 6 + 1] = p1[1]; J[k * 6 + 2] = dx / l; J[k * 6 + 3] = dy / l;
    J[k * 6 + 4] = Math.max(1e-3, typeof bands === 'number' ? bands : bands[k]);
    J[k * 6 + 5] = Math.max(0, typeof spread === 'number' ? spread : spread[k] || 0);
  }
  return function weight(x, y, out) {
    let acc = 1;
    for (let k = 0; k < n; k++) {
      let S = 0;
      if (k < n - 1) {
        const o = k * 6, rx = x - J[o], ry = y - J[o + 1], nx = J[o + 2], ny = J[o + 3];
        const s = rx * nx + ry * ny, r = Math.max(J[o + 4], J[o + 5] * Math.abs(rx * ny - ry * nx));
        const u = Math.min(1, Math.max(0, (s + r) / (2 * r))); S = u * u * (3 - 2 * u);
      }
      out[k] = acc * (1 - S); acc *= S;
    }
  };
}

/**
 * 线段距离权重（分叉骨骼用）：segs[k] = [x0, y0, x1, y1] = 第 k 根骨骼在绑定坐标里的线段（关节 → 末端），顺序与 createMesh 的 bones 一致。
 * w_k = 1 / (d_k² + falloff²)^(power/2)，d_k = 点到第 k 条线段的距离；createMesh 内部归一化。
 * falloff = 过渡的柔和程度（绑定坐标像素，约等于"两根骨骼之间各占一半"的那条带的半宽）；power 越大分界越硬。
 * 例：离 A 骨 0、离 B 骨 2·falloff 的点，power 4 时 A 占 96%。
 */
function segmentWeights(segs, falloff = 24, power = 4) {
  const n = segs.length;
  if (!n) throw new Error('segmentWeights: 至少一条线段');
  const S = new Float64Array(n * 4);
  segs.forEach((s, k) => { S[k * 4] = s[0]; S[k * 4 + 1] = s[1]; S[k * 4 + 2] = s[2]; S[k * 4 + 3] = s[3]; });
  const f2 = Math.max(1e-6, falloff * falloff), hp = power / 2;
  return function weight(x, y, out) {
    for (let k = 0; k < n; k++) {
      const o = k * 4, ax = S[o], ay = S[o + 1], vx = S[o + 2] - ax, vy = S[o + 3] - ay, px = x - ax, py = y - ay;
      const vv = vx * vx + vy * vy, t = vv > 0 ? Math.min(1, Math.max(0, (px * vx + py * vy) / vv)) : 0;
      const dx = px - t * vx, dy = py - t * vy;
      out[k] = 1 / Math.pow(dx * dx + dy * dy + f2, hp);
    }
  };
}

/**
 * 按 alpha 剔除全透明的格子，返回 createMesh 的 keep(i, j)。alpha 来源：{ w, h, data }（RGBA，像素与部件图一致，可以是缩小过的）。
 * 每个格子向外多看 pad 个像素（防止三角形边缘切掉半透明的轮廓）。file:// 页面读不到 file:// 图片的像素，用 data: URL 版的图读。
 */
function cellsFromAlpha(img, cols, rows, pad = 1) {
  const keep = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = Math.max(0, Math.floor((i / cols) * img.w) - pad), x1 = Math.min(img.w - 1, Math.ceil(((i + 1) / cols) * img.w) + pad);
    const y0 = Math.max(0, Math.floor((j / rows) * img.h) - pad), y1 = Math.min(img.h - 1, Math.ceil(((j + 1) / rows) * img.h) + pad);
    let any = 0;
    for (let y = y0; y <= y1 && !any; y++) for (let x = x0; x <= x1; x++) if (img.data[(y * img.w + x) * 4 + 3] > 0) { any = 1; break; }
    keep[j * cols + i] = any;
  }
  return (i, j) => keep[j * cols + i] === 1;
}

/**
 * 蒙皮：inst.pos[v] = view · Σ_k w_k · W[bone_k] · rest[v]。不分配对象。
 * @param inst  createInstance 的结果（inst.mesh = 静态网格）
 * @param {Float32Array|Float64Array|number[]} W  骨骼蒙皮矩阵，6 个数一组（poseToSkin 的输出）
 * @param {ArrayLike<number>|null} view  可选的 6 数视图矩阵
 * @param {number} [off=0]  W 里的起始偏移（以"数"为单位；残影等多套姿势放在同一个数组里时用）
 */
function skinMesh(inst, W, view, off = 0) {
  const m = inst.mesh, nb = m.nb, B = m.bones, rest = m.rest, wt = m.wt, pos = inst.pos;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const hv = !!view;
  const va = hv ? view[0] : 1, vb = hv ? view[1] : 0, vc = hv ? view[2] : 0, vd = hv ? view[3] : 1, ve = hv ? view[4] : 0, vf = hv ? view[5] : 0;
  for (let v = 0, n = m.nv; v < n; v++) {
    const x = rest[v * 2], y = rest[v * 2 + 1];
    let px = 0, py = 0;
    for (let k = 0; k < nb; k++) {
      const w = wt[v * nb + k]; if (w === 0) continue;
      const o = off + B[k] * 6;
      px += w * (W[o] * x + W[o + 2] * y + W[o + 4]);
      py += w * (W[o + 1] * x + W[o + 3] * y + W[o + 5]);
    }
    const X = va * px + vc * py + ve, Y = vb * px + vd * py + vf;
    pos[v * 2] = X; pos[v * 2 + 1] = Y;
    if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
  }
  inst.box[0] = x0; inst.box[1] = y0; inst.box[2] = x1; inst.box[3] = y1;
  return inst;
}

/**
 * 两节肢体的关键帧换算（腿、手臂、怪物的足）：动画师只给"整条肢体摆角 swing"和"关节弯曲 bend"，
 * 这里算出上段、下段的局部转角，使"根 → 末端"连线的方向 = 绑定方向转 swing（弯曲不会把脚甩到别处）。
 * 坐标都在肢体父骨骼的局部（= 绑定坐标）。bend 正 = 下段顺时针转（朝右的角色膝盖朝前弯）；朝左的角色由视图镜像，不改符号。
 * @returns out = [上段局部转角, 下段局部转角, 末端位移 dx, 末端位移 dy]（dy < 0 = 末端被抬高）
 */
function solveLimb(sx, sy, kx, ky, ax, ay, swing, bend, out) {
  const c = Math.cos(bend), s = Math.sin(bend), vx = ax - kx, vy = ay - ky;
  const bx = kx + c * vx - s * vy - sx, by = ky + s * vx + c * vy - sy;         // 只弯膝盖后，末端相对根的向量
  let d = Math.atan2(by, bx) - Math.atan2(ay - sy, ax - sx);                      // 弯膝盖让"根 → 末端"连线转了多少
  if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
  const th = swing - d, ct = Math.cos(th), st = Math.sin(th);
  out[0] = th; out[1] = bend;
  out[2] = sx + ct * bx - st * by - ax; out[3] = sy + st * bx + ct * by - ay;
  return out;
}

/**
 * 两节肢体"根 → 末端"要缩到长度 len 时的弯曲角（与 solveLimb 的 bend 同义：相对绑定姿势，正 = 下段顺时针 / 膝朝前）。
 * 余弦定理：len² = L1² + L2² + 2·L1·L2·cos κ，κ = 上段方向到下段方向的有向夹角，bend = κ − κ绑定（取膝朝前那一支 κ ≥ 0）。
 * len 超过伸直长度时返回"伸直"对应的 bend（可能为负 = 绑定姿势本来就弯着），由调用方决定夹不夹到 0。和 solveLimb 配合做贴地 / 够点（IK）。
 */
function limbBend(sx, sy, kx, ky, ax, ay, len) {
  const tx = kx - sx, ty = ky - sy, ux = ax - kx, uy = ay - ky;
  const L1 = Math.hypot(tx, ty), L2 = Math.hypot(ux, uy);
  const k0 = Math.atan2(tx * uy - ty * ux, tx * ux + ty * uy);
  const c = Math.max(-1, Math.min(1, (len * len - L1 * L1 - L2 * L2) / (2 * L1 * L2)));
  return Math.acos(c) - k0;
}

/** 调试：把网格线画进 Canvas2D（坐标 = inst.pos，调用前设好 strokeStyle / lineWidth，变换设成单位阵）。 */
function strokeMesh(ctx, inst) {
  const p = inst.pos, m = inst.mesh, C = m.cols + 1;
  ctx.beginPath();
  for (let j = 0; j <= m.rows; j++) for (let i = 0; i <= m.cols; i++) { const v = (j * C + i) * 2; i ? ctx.lineTo(p[v], p[v + 1]) : ctx.moveTo(p[v], p[v + 1]); }
  for (let i = 0; i <= m.cols; i++) for (let j = 0; j <= m.rows; j++) { const v = (j * C + i) * 2; j ? ctx.lineTo(p[v], p[v + 1]) : ctx.moveTo(p[v], p[v + 1]); }
  ctx.stroke();
}

// ───────────────────────── 渲染器（WebGL2） ─────────────────────────

import { uploadBatchAtlas } from './batch.js';

const VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aTop;
layout(location = 3) in vec4 aBottom;
layout(location = 4) in vec4 aCell;
uniform bool uLamps;
uniform vec4 uXf;
out highp vec2 vUv;
flat out highp vec4 vCell;
flat out highp vec2 vMip;
void main() {
  vec2 pos = aPos;
  vUv = aUv;
  vCell = aCell;
  vMip = vec2(0.0);
  if (uLamps) {
    vec4 row = gl_VertexID < 2 ? aTop : aBottom;
    pos = (gl_VertexID & 1) == 0 ? row.xy : row.zw;
    float levels = log2(max(aCell.z, aCell.w));
    vMip = vec2(exp2(ceil(levels)), floor(levels));
  }
  gl_Position = vec4(pos * uXf.xy + uXf.zw, 0.0, 1.0);
}`;
// 纹理预乘 alpha；uTint = 往某色混（残影），uFlash = 往白混（受击闪白），uAlpha = 部件整体不透明度。
// vUv 用 highp：移动 GPU 的 mediump 是 fp16（精度约 1/2048），1024–2048px 的怪物图会取样抖动。
// 敌人变体（技术美术 · 敌人变体 v1，2026-11-21；src/actors/variant/）：uVar = 1 时按区域遮罩（单元 3，RGBA = 主色 / 次色 / 晶体发光 / 眼睛）
//   在 YIQ 里转色相、乘饱和 / 明度、给近灰区域补色度（uRA / uRB 各 4 组），再在遮罩区内叠程序花纹（花纹图集在单元 4：R Worley、G 裂缝、B 符文、A 噪声）。
//   uVar = 0（主角、没有变体的演员）时整段跳过（uniform 分支）；花纹强度 uPA.w = 0（低画质）时不取花纹图集。
const FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform sampler2D uMask;
uniform sampler2D uPat;
uniform float uAlpha;
uniform float uFlash;
uniform float uBias;
uniform float uVar;
uniform bool uLamps;
uniform vec4 uTint;
uniform vec4 uRA[4];
uniform vec4 uRB[4];
uniform vec4 uPA;
uniform vec4 uPB;
uniform vec4 uPC;
uniform vec4 uPD;
in highp vec2 vUv;
flat in highp vec4 vCell;
flat in highp vec2 vMip;
out vec4 outColor;
const vec3 KY = vec3(0.299, 0.587, 0.114);
const vec3 KI = vec3(0.596, -0.274, -0.322);
const vec3 KQ = vec3(0.211, -0.523, 0.312);
vec3 fromYiq(float y, vec2 q) { return vec3(y + 0.956 * q.x + 0.621 * q.y, y - 0.272 * q.x - 0.647 * q.y, y - 1.106 * q.x + 1.703 * q.y); }
vec3 region(vec3 rgb, float Y, vec2 iq, vec4 A, vec4 B) {
  vec2 q = vec2(A.x * iq.x - A.y * iq.y, A.y * iq.x + A.x * iq.y) * A.z + B.xy * (Y * B.z);
  return fromYiq(Y * A.w, q * A.w) - rgb;
}
float pattern(highp vec2 uv, float Y) {
  float k = uPA.x;
  highp vec2 p = vec2(uv.x * uPD.x, uv.y);
  float ca = cos(uPA.z), sa = sin(uPA.z);
  if (k > 2.5 && k < 3.5) {   // 环纹：以 (uPD.y, uPD.z) 为心
    highp vec2 d = vec2((uv.x - uPD.y) * uPD.x, uv.y - uPD.z);
    float r = length(d) * uPA.y;
    float s = abs(fract(r) - 0.5) * 2.0;
    float aa = fwidth(r) * 2.0 + 0.02;
    return 1.0 - smoothstep(uPD.w - aa, uPD.w + aa, s);
  }
  p = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y) * uPA.y + uPD.yz;
  vec4 t = texture(uPat, p);
  if (k < 1.5) { float aa = fwidth(t.r) * 1.5 + 0.015; return 1.0 - smoothstep(uPD.w - aa, uPD.w + aa, t.r); }                       // 斑点
  if (k < 2.5) { float w = (t.a - 0.5) * 0.4; float s = 0.5 + 0.5 * sin((p.x + w) * 6.2831853); float aa = fwidth(s) + 0.02;           // 条纹
                 return smoothstep(1.0 - uPD.w - aa, 1.0 - uPD.w + aa, s); }
  if (k < 4.5) { float aa = fwidth(t.g) * 1.5 + 0.01; return (1.0 - smoothstep(uPD.w - aa, uPD.w + aa, t.g)) * smoothstep(0.25, 0.55, t.a); }   // 裂纹（噪声打断，不成网格）
  if (k < 5.5) { return smoothstep(0.35, 0.75, t.b) * uPD.w * 2.0; }                                                                 // 符文
  float rid = 1.0 - abs(2.0 * t.a - 1.0); float aa = fwidth(rid) * 1.5 + 0.02;                                                       // 荧光纹（脊线噪声）
  return smoothstep(1.0 - uPD.w - aa, 1.0 - uPD.w * 0.35, rid);
}
vec4 lampMip(highp float level) {
  highp float scale = exp2(-level);
  highp vec2 size = max(vec2(1.0), floor(vCell.zw * scale));
  highp vec2 origin = vCell.xy + vec2(0.0, 2.0 * vMip.x * (1.0 - scale));
  highp vec2 pixel = origin + clamp(vUv * size, vec2(0.5), size - 0.5);
  return textureLod(uTex, pixel / vec2(textureSize(uTex, 0)), 0.0);
}
vec4 lampColor() {
  highp vec2 texel = vUv * vCell.zw;
  highp vec2 dx = dFdx(texel), dy = dFdy(texel);
  highp float lod = clamp(0.5 * log2(max(dot(dx, dx), dot(dy, dy))) + uBias, 0.0, vMip.y);
  return mix(lampMip(floor(lod)), lampMip(ceil(lod)), fract(lod));
}
void main() {
  vec4 c = uLamps ? lampColor() : texture(uTex, vUv, uBias);
  if (uVar > 0.5) {
    vec4 m = texture(uMask, vUv);
    float a = max(c.a, 0.0001);
    vec3 rgb = c.rgb / a;
    float Y = dot(rgb, KY);
    vec2 iq = vec2(dot(rgb, KI), dot(rgb, KQ));
    vec3 acc = rgb + m.r * region(rgb, Y, iq, uRA[0], uRB[0]) + m.g * region(rgb, Y, iq, uRA[1], uRB[1])
                   + m.b * region(rgb, Y, iq, uRA[2], uRB[2]) + m.a * region(rgb, Y, iq, uRA[3], uRB[3]);
    float pv = uPA.w > 0.001 ? pattern(vUv, Y) : 0.0;
    float pw = clamp(dot(m, uPC), 0.0, 1.0) * pv * uPA.w;
    acc = uPB.w > 0.5 ? acc + uPB.rgb * pw * 0.8 : mix(acc, uPB.rgb * (0.4 + 0.9 * dot(acc, KY)), pw);
    c.rgb = clamp(acc, 0.0, 1.0) * c.a;
  }
  c.rgb = mix(c.rgb, uTint.rgb * c.a, uTint.a);
  c.rgb = mix(c.rgb, vec3(c.a), uFlash);
  outColor = c * uAlpha;
}`;

/**
 * 一个 WebGL2 上下文画任意多个网格实例。**一页一个渲染器**：换场景时 release 资源，不要反复 create。两种用法：
 *  ① 合成（骨骼试水）：不传 canvas（渲染器自建、不进 DOM），每次 begin 一块目标区域（设备像素），画完 blit 进 Canvas2D 的对应位置；
 *     画布只增不减（取 64 的倍数），区域外的像素不画，填充量只有网格包围盒那么大。begin → draw → blit 必须在同一个任务里做完
 *     （默认 preserveDrawingBuffer = false，呈现后缓冲会被清掉）。
 *  ② 直接上屏（游戏建议）：传 { canvas: 页面上的画布 }（自动按固定尺寸处理，不改画布大小），每帧 begin 一次（可以是一块区域），
 *     draw 所有实例，不 blit。区域按画布左上角为原点的设备像素给，内部换成 GL 左下角原点的 viewport / scissor。
 * 纹理：texture(img) 首次调用时上传（预乘 alpha + mipmap，缩小显示不闪）；file:// 页面里用 file:// 图片会抛 SecurityError，
 *       要用 data: URL 的图片（tools/datauri_js.mjs）。ImageBitmap 不吃 UNPACK_PREMULTIPLY_ALPHA_WEBGL：
 *       用 createImageBitmap 解码的图必须带 { premultiplyAlpha: 'premultiply' }，否则 ONE / ONE_MINUS_SRC_ALPHA 混合下边缘出亮边 / 暗边。
 * 上下文丢失后 ok = false；恢复后自动重建，纹理和缓冲在下次 draw 时重新上传（dispose 之后不再重建）。
 * @param {object} [opt] { canvas, fixedSize（传了 canvas 时默认 true）, preserve = false（preserveDrawingBuffer）, lodBias = −0.3（略锐，抵消 mipmap 的软） }
 */
function createRenderer(opt = {}) {
  let canvas = opt.canvas || null;
  const own = !canvas;
  if (!canvas) {
    if (typeof document !== 'undefined') canvas = document.createElement('canvas');
    else if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(64, 64);
  }
  const fixed = opt.fixedSize ?? !own;
  const R = {
    ok: false, error: '', warn: '', canvas, gl: null, lodBias: opt.lodBias ?? -0.3, disposed: false,
    x: 0, y: 0, w: 0, h: 0, draws: 0,
    texture, upload: texture, prepare, release, releaseMesh, releaseInstance, begin, draw, blit, dispose, stats, setPattern,
  };
  if (!canvas) { R.error = '没有可用的画布'; return R; }
  if (!own && !fixed) R.warn = 'createRenderer：传入的画布会被改成 64×64 起、按需增大（fixedSize: false）';
  if (!fixed) { canvas.width = 64; canvas.height = 64; }
  let gl = null;
  try {
    // 统一渲染的全局舞台先用自己的参数建好上下文（不透明画布）；这里 getContext 拿到的就是同一个上下文（参数不再生效）
    gl = opt.gl || canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: !!opt.preserve });
  } catch (e) { R.error = String(e); }
  if (!gl) { R.error = R.error || '浏览器不支持 WebGL2'; return R; }
  R.gl = gl;

  let prog = null, uXf, uAlpha, uFlash, uBias, uTint, uTex, uVar, uMask, uPat, uRA, uRB, uPA, uPB, uPC, uPD, uLamps;
  // 变体状态（程序的 uniform 跟着程序走：只在变了时写；上下文重建后清零）
  let varOn = false, lastU = null, lastVer = -1, lastPatOff = -1;
  const defMask = { width: 1, height: 1, data: new Uint8Array([255, 0, 0, 0]), kind: 'defaultMask' };   // 没有遮罩 = 整张图都算主色
  let patImg = null;
  // 资源表（强引用，按资源逐个释放）：图片 → 纹理；网格 → { uv 缓冲, 索引缓冲, 实例集合 }；实例 → { VAO, 位置缓冲 }
  const texMap = new Map(), meshMap = new Map(), instMap = new Map();
  const live = () => !gl.isContextLost();

  function shader(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && live()) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('着色器编译失败：' + log); }
    return s;
  }
  function build() {
    const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS), p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    gl.detachShader(p, vs); gl.detachShader(p, fs); gl.deleteShader(vs); gl.deleteShader(fs);   // 链接完着色器就可以删
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && live()) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('着色器链接失败：' + log); }
    prog = p;
    uLamps = gl.getUniformLocation(p, 'uLamps');
    uXf = gl.getUniformLocation(p, 'uXf'); uAlpha = gl.getUniformLocation(p, 'uAlpha'); uFlash = gl.getUniformLocation(p, 'uFlash');
    uBias = gl.getUniformLocation(p, 'uBias'); uTint = gl.getUniformLocation(p, 'uTint'); uTex = gl.getUniformLocation(p, 'uTex');
    uVar = gl.getUniformLocation(p, 'uVar'); uMask = gl.getUniformLocation(p, 'uMask'); uPat = gl.getUniformLocation(p, 'uPat');
    uRA = gl.getUniformLocation(p, 'uRA'); uRB = gl.getUniformLocation(p, 'uRB');
    uPA = gl.getUniformLocation(p, 'uPA'); uPB = gl.getUniformLocation(p, 'uPB'); uPC = gl.getUniformLocation(p, 'uPC'); uPD = gl.getUniformLocation(p, 'uPD');
    gl.useProgram(p); gl.uniform1i(uTex, 0); gl.uniform1i(uMask, 3); gl.uniform1i(uPat, 4); gl.uniform1f(uVar, 0);
    varOn = false; lastU = null; lastVer = -1; lastPatOff = -1;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // 预乘 alpha 的 source-over
    gl.enable(gl.SCISSOR_TEST);                                         // clear 只清 begin 的那块
    gl.clearColor(0, 0, 0, 0);
    texMap.clear(); meshMap.clear(); instMap.clear();                   // 上下文重建后旧对象全部失效，按需重新上传
  }
  try { build(); R.ok = true; } catch (e) { R.error = String(e.message || e); return R; }
  const onLost = (e) => { e.preventDefault(); R.ok = false; R.error = 'WebGL 上下文丢失'; if (opt.onLost) opt.onLost(); };
  const onRestored = () => {
    if (R.disposed) return;
    try { build(); R.ok = true; R.error = ''; } catch (e) { R.error = String(e.message || e); }
    if (opt.onRestored) opt.onRestored(R.ok);
  };
  if (canvas.addEventListener) { canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onRestored); }

  /** 取 / 上传纹理（每张图只传一次）。file:// 图片在 file:// 页面里会抛 SecurityError，由调用方 catch。ImageBitmap 见 createRenderer 的说明。
   *  unit：绑到第几个纹理单元（缺省 0；变体遮罩 3、花纹图集 4）。原始像素对象带 repeat: true 时按平铺采样（花纹图集）。 */
  function texture(img, unit = 0) {
    let t = texMap.get(img);
    if (t) { if (unit) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.activeTexture(gl.TEXTURE0); } return t; }
    t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    try {
      if (img && img.mipCopies) {
        uploadBatchAtlas(gl, t, img, texture);
        texMap.set(img, t);
        return t;
      }
      if (img && img.data && !(typeof img.getContext === 'function')) {   // 原始像素（已预乘 / 遮罩直通值）：9 参数形式，不再预乘
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
      } else {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      }
    } catch (e) { gl.deleteTexture(t); gl.activeTexture(gl.TEXTURE0); throw e; }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = img && img.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (unit) gl.activeTexture(gl.TEXTURE0);
    texMap.set(img, t);
    return t;
  }
  /** 释放一张图的纹理（之后再 draw 这张图会重新上传）。 */
  function release(img) {
    const t = texMap.get(img); if (!t) return;
    if (live()) gl.deleteTexture(t);
    texMap.delete(img);
  }
  function meshBufs(m) {
    let g = meshMap.get(m);
    if (g) return g;
    const ub = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ub); gl.bufferData(gl.ARRAY_BUFFER, m.uv, gl.STATIC_DRAW);
    let cells = null;
    if (m.cells) {
      cells = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cells); gl.bufferData(gl.ARRAY_BUFFER, m.cells, gl.STATIC_DRAW);
    }
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    g = { ub, ib, cells, n: m.idx.length, insts: new Set() }; meshMap.set(m, g);
    return g;
  }
  function instBufs(inst) {
    let g = instMap.get(inst);
    if (g) return g;
    const mb = meshBufs(inst.mesh);
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, inst.pos.byteLength, gl.DYNAMIC_DRAW);
    if (mb.cells) {
      for (const attr of [2, 3]) {
        gl.enableVertexAttribArray(attr); gl.vertexAttribPointer(attr, 4, gl.FLOAT, false, 32, (attr - 2) * 16);
        gl.vertexAttribDivisor(attr, 1);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, mb.cells);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1);
    } else {
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mb.ub); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mb.ib);
    gl.bindVertexArray(null);
    g = { v, pb, n: mb.n, mesh: inst.mesh }; instMap.set(inst, g); mb.insts.add(inst);
    return g;
  }
  /** 加载时预建一个实例的 VAO / 位置缓冲（以及网格的共享缓冲），帧里 draw 不再建 GPU 资源。上下文不可用时什么也不做。 */
  function prepare(inst) { if (R.ok) instBufs(inst); }
  /** 释放一个实例的 VAO 和位置缓冲（怪死了 / 离场）。 */
  function releaseInstance(inst) {
    const g = instMap.get(inst); if (!g) return;
    if (live()) { gl.deleteVertexArray(g.v); gl.deleteBuffer(g.pb); }
    instMap.delete(inst);
    const mb = meshMap.get(g.mesh); if (mb) mb.insts.delete(inst);
  }
  /** 释放一个网格的共享缓冲，连同它所有实例的 VAO / 位置缓冲（这种怪不会再出现了）。 */
  function releaseMesh(m) {
    const g = meshMap.get(m); if (!g) return;
    for (const inst of Array.from(g.insts)) releaseInstance(inst);
    if (live()) { gl.deleteBuffer(g.ub); gl.deleteBuffer(g.ib); if (g.cells) gl.deleteBuffer(g.cells); }
    meshMap.delete(m);
  }
  /** 当前占用：{ textures, meshes, instances }（查泄漏用）。 */
  function stats() { return { textures: texMap.size, meshes: meshMap.size, instances: instMap.size }; }
  /**
   * 开始画一块目标区域（设备像素，左上角原点，整数化）：清空这一块、设视口与投影。返回 false = 不用画（区域为空或上下文不可用）。
   * 合成用法：区域画在 GL 画布左下角，blit 时取回；直接上屏：区域就在画布的 (x, y)。
   */
  function begin(x, y, w, h, keep) {
    R.w = 0;
    if (!R.ok) return false;
    const X = Math.floor(x), Y = Math.floor(y), W = Math.ceil(x + w) - X, H = Math.ceil(y + h) - Y;
    if (W <= 0 || H <= 0) return false;
    let vx = 0, vy = 0;
    if (fixed) { vx = X; vy = canvas.height - Y - H; }                 // GL 的 y 从下往上
    else if (canvas.width < W || canvas.height < H) {                  // 只增不减，取 64 的倍数，避免每帧改尺寸
      canvas.width = Math.max(canvas.width, (W + 63) & ~63); canvas.height = Math.max(canvas.height, (H + 63) & ~63);
    }
    R.x = X; R.y = Y; R.w = W; R.h = H; R.draws = 0;
    // keep = true：不清这块（统一渲染：往已经画好环境的场景 FBO / 演员 scratch 上接着画；调用方先绑好帧缓冲，尺寸 = 画布）
    gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(vx, vy, W, H); gl.scissor(vx, vy, W, H);
    if (!keep) gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniform4f(uXf, 2 / W, -2 / H, -1 - (2 * X) / W, 1 + (2 * Y) / H);   // 设备像素 → 裁剪空间（y 向下）
    gl.uniform1f(uBias, R.lodBias);
    return true;
  }
  /** 画一个已蒙皮的实例（inst.pos 是设备像素）。tint = (r, g, b) 0..1 + 混合比例 ta；flash 0..1 往白混。
   *  vu（可选，敌人变体）= { U: { RA, RB, P }（Float32Array 16 × 3）, mask（遮罩图，缺省 = 整张算主色）, patOff（true = 不画花纹：低画质）}；
   *  同一个 U 连着画只写一次 uniform。没有 vu = 原样（主角、没有变体的演员）。 */
  function draw(inst, img, alpha = 1, flash = 0, tr = 0, tg = 0, tb = 0, ta = 0, vu = null) {
    if (!R.ok || !R.w) return;
    const g = instBufs(inst);
    gl.bindVertexArray(g.v);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst.pos);
    if (vu && vu.U) {
      if (!varOn) { gl.uniform1f(uVar, 1); varOn = true; }
      const U = vu.U, po = vu.patOff || !patImg ? 1 : 0;
      if (lastU !== U || lastVer !== U.ver || lastPatOff !== po) {
        gl.uniform4fv(uRA, U.RA); gl.uniform4fv(uRB, U.RB);
        const P = U.P;
        gl.uniform4f(uPA, P[0], P[1], P[2], po ? 0 : P[3]); gl.uniform4f(uPB, P[4], P[5], P[6], P[7]);
        gl.uniform4f(uPC, P[8], P[9], P[10], P[11]); gl.uniform4f(uPD, P[12], P[13], P[14], P[15]);
        lastU = U; lastVer = U.ver; lastPatOff = po;
      }
      texture(vu.mask || defMask, 3);
      if (patImg) texture(patImg, 4);
    } else if (varOn) { gl.uniform1f(uVar, 0); varOn = false; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture(img));
    gl.uniform1f(uAlpha, alpha); gl.uniform1f(uFlash, flash); gl.uniform4f(uTint, tr, tg, tb, ta);
    if (inst.mesh.cells) {
      gl.uniform1i(uLamps, 1);
      gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0, inst.mesh.count);
      gl.uniform1i(uLamps, 0);
    } else gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    R.draws++;
  }
  /** 设花纹图集（变体用；原始像素对象 { width, height, data, repeat: true }，全页一张，第一次画时上传）。 */
  function setPattern(img) { patImg = img || null; lastU = null; }
  /** （仅合成用法）把刚画好的区域合成进 Canvas2D 的同一位置（会把 ctx 的变换设成单位阵、globalAlpha 设成 alpha，调用方之后自己再设）。 */
  function blit(ctx, alpha = 1) {
    if (!R.ok || !R.w || fixed) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha;
    // WebGL 的视口在画布左下角：图像坐标里是 (0, 画布高 − h) 起的 w × h
    ctx.drawImage(canvas, 0, canvas.height - R.h, R.w, R.h, R.x, R.y, R.w, R.h);
  }
  /** 释放全部 GPU 资源、移除监听；渲染器自建的画布顺带丢掉上下文（不用等 GC）。之后渲染器不可再用。 */
  function dispose() {
    if (R.disposed) return;
    for (const inst of Array.from(instMap.keys())) releaseInstance(inst);
    for (const m of Array.from(meshMap.keys())) releaseMesh(m);
    for (const img of Array.from(texMap.keys())) release(img);
    if (prog && live()) gl.deleteProgram(prog);
    prog = null;
    if (canvas.removeEventListener) { canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored); }
    R.disposed = true; R.ok = false; R.w = 0;
    if (own) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
  }
  return R;
}

export { createSkeleton, resetPose, poseToSkin, createMesh, createInstance, chainWeights, segmentWeights, cellsFromAlpha, skinMesh, solveLimb, limbBend, strokeMesh, createRenderer };
