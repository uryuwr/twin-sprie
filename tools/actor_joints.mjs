// 断肢检查（战斗视觉岗 2026-11-22，制作人试玩反馈"维迦的左手和手臂断开、单独飘在身体外面"）。纯 node、单线程、不开浏览器，约 1–2 分钟。
// 用游戏同一份运行时（src/actors：createActorRenderer + 假 GL，敌人变体 / 亚种 / 强化档的体型缩放都在里面）逐帧求姿势、蒙皮，
// 在每个部件的不透明像素（α ≥ 0.5）上撒采样点，做两件事：
//   ① 静态漂浮件：绑定姿势下把所有采样点按 2.2 格距离连通，最大的一块 = 身体；其余每块 = 一个"漂在外面的件"。
//      设计上就漂着的件（光环、晶簇、发光件、梭、冰冠碎块…）登记在 FLOAT_OK（附理由）；没登记的 → FAIL（新资产带了断开的肢体）。
//   ② 动态脱节（缝 > --thr 6 设计px 报 WARN、> --fail 12 报 FAIL；WARN 多是关节转动时缝被头发 / 袖子盖住，带 --shots 看图确认）：绑定姿势下互相贴着的两段（不同部件，或同一网格里主骨骼不同的两片）记下贴着的采样点对；逐帧量这些点对
//      "现在的距离 − 绑定时的距离"的最小值 = 两段之间张开的缝（只要还有一处贴着就算连着）。超过阈值（设计像素）→ FAIL，
//      报演员、两段、动作、时刻、缝宽；同一网格里的两片只会被拉长不会断开，超阈值记为"拉伸"。
//   另报每根有父骨骼、且和父骨骼贴着的骨骼的关节漂移（子骨骼平移把关节带离父骨骼挂点的距离），供排查。
// 覆盖：assets/actors 下全部演员（含主角 / 回退版），每个动作（idle 跑满 6 秒、attack 带前冲、heavy 受击、down → 星魂待机 → revive、
//   death、transform、move、attack_<招式>…），连续量 levels 两端、持续姿态 modes、备战前倾；有变体规格的基础种另跑个体微差两端（壮 / 瘦），
//   LOOKS 里每个亚种 + 强化档 ^2。程序演员用 node tools/run.mjs actor_joints_proc 取实际身体纹理，再走同一套逐帧检查。
// 运行（在 twin-spire 下）：node tools/actor_joints.mjs [id …] [--thr 6] [--jump 4] [--no-variants] [--json work/joints/report.json] [--verbose] [--shots]
//   --shots：每个超阈值的贴合组在最坏那一帧出一张 CPU 光栅图（红框 = 缝），外加绑定姿势图 → work/shots/joints/
//   ③ 起步瞬移（--jump 4 设计px，2026-11-23 露缇亚出招第 0 帧瞬移 40 px 之后加）：每个动作第 0 帧和上一状态最后一帧比，
//      根骨骼关节（含前冲 / 视图 y 偏移）位移 > jump → FAIL；各骨骼关节的最大位移 > 2×jump 记 WARN（受击 / 变身不计：挨打那一下与新演员登场本来就是跳变）。
//   退出码：有 FAIL = 1。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createActorRenderer } from "../src/actors/index.js";
import { skinMesh, createInstance } from "../src/actors/mesh_rig.js";
import { variantSource, LOOKS, SPECS, JITTER, NO_JITTER } from "../src/actors/variant/index.js";
import { PALETTE } from "../src/render/palette_data.js";
import { fakeGL, fakeCanvas, fakeEnv } from "../src/actors/test/fakes.mjs";
import { readPng, writePng } from "./png.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADIR = process.env.ACTOR_DIR ? path.resolve(process.env.ACTOR_DIR) : path.join(ROOT, "assets/actors");   // ACTOR_DIR：自检用（指向旧资产副本）
const FIGH = { hero: 210, S: 120, M: 200, L: 280, B: 450 };   // = src/battle/layout.js CHIBI.figH / ECLS[cls].figH

/* 设计上就漂着的件（部件名或骨骼名，正则）。每条写理由；新加资产先看报告再登记，不要整只演员放行。 */
const FLOAT_OK = {
  ise: [/^halo/, /^cry/, /^arm[LR]$/, "第一幕首领伊瑟：光环 8 段、5 枚晶簇、两条前臂是设计好的分离肢体（rig _说明：每个部件挂自己的骨骼、各自漂浮）"],
  loomGuard: [/^(r1|r2|r4|r5|cone|shL|shR)$/, "织机守卫：一串分开漂着的环 / 倒锥 / 两枚梭（bosses.mjs LG）"],
  loomGuard2: [/^(r1|r2|r4|r5|cone|shL|shR|shL2|shR2|net)$/, "织机守卫·织网：同上 + 第二对梭 + 经纬网"],
  warpLoom: [/^(shL|shR|body)$/, "经：两侧悬着的梭形'手' + 中心悬着的内环与菱核（终幕设计）"],
  jian: [/^(fore|hand|head|arm)/, "缄·冰封：冰石偶，头盔与两条前臂 / 手悬在身体旁（第三幕设计'冰甲按伊瑟做法分件'），缝 6–7 设计px"],
  hawk32: [/^crown[LMR]$/, "霍克阶段二：冰冠碎成三块漂在头边（坑 PA61）"],
  shuttleLord2: [/^(disc|sh2)$/, "梭长·终考：头后经纬盘、身后第二枚梭（代码画附加件）"],
  qiandeng: [/^lamp/, /^glow/, /^fist[LR]$/, /^legs$/, "千灯：环绕的灯件 + 两只悬空的石拳（灯笼石偶）"],
  starTide: [/./, "星潮：代码画的光潮，本来就是散开的形"],
  starTide2: [/./, "星潮大潮：同上"],
  loomHeart: [/./, "经纬之心：同心光环，中心是空的"],
  hengUnion: [/^(sun|moon|pan|beam|glow)/, "衡：秤盘 / 日月件"],
  huanmu: [/./, "环暮：光环"], huanmu2: [/./, "环暮：光环"],
  qiandeng2: [/./, "千灯核心：灯架、石拳、石腿、灯笼都是分开漂着的件（生图就是散开的石偶，同伊瑟做法）"],
  jian2: [/^s[1-5]$/, /^ring$/, "缄·心核：封印碎成 5 片 + 3 道环漂在心核四周（阶段二设计）"],
  iceArmor: [/^chip$/, "冰甲：旁边一块小冰棱（程序占位，设计就是分开的）"],
  spore: [/^(body|front)$/, "孢子菇：身边飘着的几粒孢子（每粒 < 1%）"],
  lutia: [/^cape$/, "露缇亚：58% 半透明薄纱披肩的一片下摆尖，源图就分开（0.1%）"],
  dawnHerald: [/^glow/, "执灯使：发光件"],
  bellTower: [/./, "鸣钟机楼：钟摆 / 缆绳附加件"],
  haulGolem: [/./, "拽阶巨偶：缆绳附加件"],
};
const GLOW_PART = /^(glow|halo|light|aura)/;   // 发光件：叠在身体上的光，不算肢体（不参与贴合 / 漂浮判定）

function args(argv) {
  const o = { ids: [], thr: 6, fail: 12, jump: 4, variants: true, json: null, verbose: false, shots: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--thr") o.thr = +argv[++i];
    else if (a === "--fail") o.fail = +argv[++i];
    else if (a === "--jump") o.jump = +argv[++i];
    else if (a === "--no-variants") o.variants = false;
    else if (a === "--json") o.json = argv[++i];
    else if (a === "--verbose") o.verbose = true;
    else if (a === "--shots") o.shots = true;
    else o.ids.push(a);
  }
  return o;
}

const disk = {
  kind: "disk",
  async rig(id) { return JSON.parse(fs.readFileSync(path.join(ADIR, id, "rig.json"), "utf8")); },
  async image(id, f) { const p = readPng(path.join(ADIR, id, f)); return { width: p.w, height: p.h, data: p.data }; },
};

/* ───────── 采样 ───────── */
// 两种网格对角线都由绘制用的索引识别。用同一三角形的重心权重跟踪像素，弯曲时也贴在纹理上。
function triangleSample(mesh, offset, fu, fv) {
  const a = mesh.idx[offset], b = a + 1, c = a + mesh.cols + 1, d = c + 1;
  if (mesh.idx[offset + 2] === d) {
    if (fu >= fv) return { vertices: [a, b, d], weights: [1 - fu, fu - fv, fv] };
    return { vertices: [a, d, c], weights: [1 - fv, fu, fv - fu] };
  }
  if (fu + fv <= 1) return { vertices: [a, b, c], weights: [1 - fu - fv, fu, fv] };
  return { vertices: [b, d, c], weights: [1 - fv, fu + fv - 1, 1 - fu] };
}

/** 记录部件的不透明采样点、绑定坐标和主骨骼；每一段由部件和主骨骼共同标识。 */
function samplesOf(tpl, g) {
  const S = [], segs = [], segKey = new Map();
  tpl.parts.forEach((p, j) => {
    if (p.deco || p.alpha === 0 || !p.img || !p.img.data) return;
    const m = p.mesh, img = p.img, C1 = m.cols + 1, nb = m.nb;
    const cw = m.w / m.cols, ch = m.h / m.rows, nu = Math.max(1, Math.round(cw / g)), nv = Math.max(1, Math.round(ch / g));
    for (let t = 0; t < m.idx.length; t += 6) {
      const a = m.idx[t];
      const ci = a % C1, cj = (a - ci) / C1;
      for (let sv = 0; sv < nv; sv++) for (let su = 0; su < nu; su++) {
        const fu = (su + 0.5) / nu, fv = (sv + 0.5) / nv;
        const u = (ci + fu) / m.cols, v = (cj + fv) / m.rows;
        const tx = Math.min(img.width - 1, Math.floor(u * img.width)), ty = Math.min(img.height - 1, Math.floor(v * img.height));
        if (img.data[(ty * img.width + tx) * 4 + 3] < 128) continue;
        const { vertices, weights } = triangleSample(m, t, fu, fv);
        let bx = 0, by = 0; const bw = new Float64Array(nb);
        for (let q = 0; q < 3; q++) {
          const v = vertices[q], weight = weights[q];
          bx += weight * m.rest[v * 2];
          by += weight * m.rest[v * 2 + 1];
          for (let k = 0; k < nb; k++) bw[k] += weight * m.wt[v * nb + k];
        }
        let kb = 0; for (let k = 1; k < nb; k++) if (bw[k] > bw[kb]) kb = k;
        const bone = m.bones[kb], key = j + "/" + bone;
        let s = segKey.get(key);
        if (s === undefined) { s = segs.length; segKey.set(key, s); segs.push({ j, part: p.name, bone, boneName: tpl.skel.names[bone], glow: GLOW_PART.test(p.name), n: 0 }); }
        segs[s].n++;
        S.push({ j, vertices, weights, seg: s, bx, by });
      }
    }
  });
  return { S, segs };
}

/** 网格哈希：近邻点对。 */
function pairsWithin(S, d, filter) {
  const H = new Map(), k = (x, y) => x + "," + y, out = [];
  S.forEach((s, i) => { const key = k(Math.floor(s.bx / d), Math.floor(s.by / d)); if (!H.has(key)) H.set(key, []); H.get(key).push(i); });
  S.forEach((s, i) => {
    const cx = Math.floor(s.bx / d), cy = Math.floor(s.by / d);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const L = H.get(k(cx + dx, cy + dy)); if (!L) continue;
      for (const t of L) { if (t <= i) continue; const o = S[t], dd = Math.hypot(o.bx - s.bx, o.by - s.by); if (dd <= d && filter(s, o)) out.push([i, t, dd]); }
    }
  });
  return out;
}

/** 静态漂浮件：连通域（并查集）。 */
function islands(S, segs, g, link) {
  const par = Int32Array.from(S, (_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const body = S.map((s) => !segs[s.seg].glow);
  for (const [i, t] of pairsWithin(S, link, (a, b) => !segs[a.seg].glow && !segs[b.seg].glow)) { const a = find(i), b = find(t); if (a !== b) par[a] = b; }
  const groups = new Map();
  S.forEach((s, i) => { if (!body[i]) return; const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  const list = [...groups.values()].sort((a, b) => b.length - a.length);
  const main = list[0] || [], tot = S.filter((_, i) => body[i]).length || 1, out = [];
  for (const L of list.slice(1)) {
    if (L.length < 4) continue;   // 几个像素的碎点（抠图残渣）不报
    let dmin = Infinity;
    const step = Math.max(1, Math.floor(main.length / 1500));
    for (const i of L) for (let q = 0; q < main.length; q += step) { const a = S[i], b = S[main[q]]; const d = Math.hypot(a.bx - b.bx, a.by - b.by); if (d < dmin) dmin = d; }
    const names = new Set(), x = [Infinity, -Infinity], y = [Infinity, -Infinity];
    for (const i of L) { const sg = segs[S[i].seg]; names.add(sg.part === "body" ? sg.boneName : sg.part + "(" + sg.boneName + ")"); x[0] = Math.min(x[0], S[i].bx); x[1] = Math.max(x[1], S[i].bx); y[0] = Math.min(y[0], S[i].by); y[1] = Math.max(y[1], S[i].by); }
    out.push({ n: L.length, pct: (100 * L.length) / tot, dist: dmin, names: [...names], box: [Math.round(x[0]), Math.round(y[0]), Math.round(x[1]), Math.round(y[1])], segs: [...new Set(L.map((i) => S[i].seg))] });
  }
  return out;
}

/* ───────── 逐帧 ───────── */
let snapOn = false, snapThr = 6;
function makeProbe(a, tpl, S, segs, g) {
  // 贴合组：不同段、绑定时距离 ≤ 1.5 格的点对；每组最多 240 对（均匀抽）。
  // 只认"挂在一起"的两段：骨骼是父子，或同父且其中一根是 body（挂在 root 上、视觉上贴着身体的件，体型缩放 body 时最容易脱开）。
  // 前后叠着的不相干部件（剑压在裙子上、后发压在披肩上）绑定时也"贴着"，出招时本来就会分开，不算。
  const par = tpl.skel.parent, bn = tpl.skel.names;
  const related = (a, b) => a === b || par[a] === b || par[b] === a || (par[a] === par[b] && (bn[a] === "body" || bn[b] === "body"));
  const raw = pairsWithin(S, 1.5 * g, (p, q) => p.seg !== q.seg && !segs[p.seg].glow && !segs[q.seg].glow && related(segs[p.seg].bone, segs[q.seg].bone));
  const G = new Map();
  for (const [i, t, d] of raw) {
    const A = Math.min(S[i].seg, S[t].seg), B = Math.max(S[i].seg, S[t].seg), key = A + "|" + B;
    if (!G.has(key)) G.set(key, { A, B, pairs: [] });
    G.get(key).pairs.push([i, t, d]);
  }
  const groups = [...G.values()].filter((x) => x.pairs.length >= 2).map((x) => {
    const st = Math.max(1, Math.floor(x.pairs.length / 240));
    return { ...x, pairs: x.pairs.filter((_, k) => k % st === 0), same: segs[x.A].j === segs[x.B].j, worst: 0, at: null };
  });
  const used = new Set(); for (const gr of groups) for (const [i, t] of gr.pairs) { used.add(i); used.add(t); }
  const idx = [...used];
  const PX = new Float64Array(S.length), PY = new Float64Array(S.length);
  const inst = tpl.parts.map((p) => createInstance(p.mesh));
  const W = a._dbg.W;
  // 关节漂移：有父骨骼、且和父骨骼的段贴着的骨骼
  const sk = tpl.skel, drift = [];
  for (let b = 0; b < sk.n; b++) {
    const pb = sk.parent[b];
    if (pb < 0) continue;
    const touch = groups.some((gr) => (segs[gr.A].bone === b && segs[gr.B].bone === pb) || (segs[gr.B].bone === b && segs[gr.A].bone === pb));
    if (touch) drift.push({ b, pb, name: sk.names[b], worst: 0, at: null });
  }
  const SDBG = a._dbg.S;
  function measure(tag, t, u) {
    if (SDBG.alpha * SDBG.oAlpha < 0.35) return;   // 淡出到看不清（death 尾段、生成前）的帧不量
    for (let j = 0; j < inst.length; j++) skinMesh(inst[j], W, null);
    for (const i of idx) {
      const s = S[i], P = inst[s.j].pos;
      const [a, b, c] = s.vertices, [wa, wb, wc] = s.weights;
      PX[i] = wa * P[a * 2] + wb * P[b * 2] + wc * P[c * 2];
      PY[i] = wa * P[a * 2 + 1] + wb * P[b * 2 + 1] + wc * P[c * 2 + 1];
    }
    for (const gr of groups) {
      let gap = Infinity;
      for (const [i, k, d0] of gr.pairs) { const d = Math.hypot(PX[i] - PX[k], PY[i] - PY[k]) - d0; if (d < gap) gap = d; if (gap <= 0) break; }
      gap *= u;
      if (gap > gr.worst) {
        gr.worst = gap; gr.at = tag + " @" + t.toFixed(2) + "s";
        if (snapOn && gap > snapThr) { gr.snap = inst.map((I) => Float32Array.from(I.pos)); const [i] = gr.pairs[0]; gr.mark = [PX[i], PY[i]]; }
      }
    }
    for (const D of drift) {
      const o = D.b * 6, q = D.pb * 6, x = sk.jx[D.b], y = sk.jy[D.b];
      const d = Math.hypot(W[o] * x + W[o + 2] * y + W[o + 4] - (W[q] * x + W[q + 2] * y + W[q + 4]), W[o + 1] * x + W[o + 3] * y + W[o + 5] - (W[q + 1] * x + W[q + 3] * y + W[q + 5])) * u;
      if (d > D.worst) { D.worst = d; D.at = tag + " @" + t.toFixed(2) + "s"; }
    }
  }
  const W0 = new Float32Array(W.length); for (let b = 0; b < W.length; b += 6) { W0[b] = 1; W0[b + 3] = 1; }
  return { groups, drift, measure, inst, W0 };
}

/** 自检图：把一帧的蒙皮结果按 z 序 CPU 光栅化（最近邻取样、α 混合），红框圈出张开的缝。 */
function renderSnap(tpl, snap, mark, file, k = 0.35) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const P of snap) for (let i = 0; i < P.length; i += 2) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
  const w = Math.ceil((x1 - x0) * k) + 4, h = Math.ceil((y1 - y0) * k) + 4, img = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { img[i * 4] = 40; img[i * 4 + 1] = 48; img[i * 4 + 2] = 70; img[i * 4 + 3] = 255; }
  tpl.parts.forEach((p, j) => {
    if (p.deco || !p.img || !p.img.data || p.alpha === 0) return;
    const m = p.mesh, P = snap[j], T = p.img;
    for (let t = 0; t < m.idx.length; t += 3) {
      const A = m.idx[t], B = m.idx[t + 1], C = m.idx[t + 2];
      const ax = (P[A * 2] - x0) * k + 2, ay = (P[A * 2 + 1] - y0) * k + 2, bx = (P[B * 2] - x0) * k + 2, by = (P[B * 2 + 1] - y0) * k + 2, cx = (P[C * 2] - x0) * k + 2, cy = (P[C * 2 + 1] - y0) * k + 2;
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-9) continue;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
        const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const u = l1 * m.uv[A * 2] + l2 * m.uv[B * 2] + l3 * m.uv[C * 2], v = l1 * m.uv[A * 2 + 1] + l2 * m.uv[B * 2 + 1] + l3 * m.uv[C * 2 + 1];
        const tx = Math.min(T.width - 1, Math.max(0, Math.floor(u * T.width))), ty = Math.min(T.height - 1, Math.max(0, Math.floor(v * T.height))), q = (ty * T.width + tx) * 4;
        const al = (T.data[q + 3] / 255) * p.alpha; if (al <= 0) continue;
        const o = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) img[o + c] = Math.round(img[o + c] * (1 - al) + T.data[q + c] * al);
      }
    }
  });
  if (mark) { const mx = Math.round((mark[0] - x0) * k + 2), my = Math.round((mark[1] - y0) * k + 2), R = 18; for (let d = -R; d <= R; d++) for (const [x, y] of [[mx + d, my - R], [mx + d, my + R], [mx - R, my + d], [mx + R, my + d]]) if (x >= 0 && y >= 0 && x < w && y < h) { const o = (y * w + x) * 4; img[o] = 255; img[o + 1] = 40; img[o + 2] = 40; } }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writePng(file, { w, h, data: img });
}

async function scanOne(r, id, o) {
  await r.preload([id]);
  const a = r.spawn(id, { ref: "chk", vseed: 20261122, vslot: 0, vn: 1 });
  const tpl = a._dbg.tpl, cls = tpl.kind === "hero" ? "hero" : tpl.cls;
  a.place({ x: 0, y: 0, s: 1, face: 1, figH: FIGH[cls] || 200 });
  const g = Math.max(3, Math.round(tpl.figRef / 140));
  const { S, segs } = samplesOf(tpl, g);
  if (!S.length) {
    a.destroy();
    r.release([id]);
    throw new Error("没有采到实心像素");
  }
  const u0 = () => (FIGH[cls] * tpl.fitK * (a.variant ? a.variant.k : 1)) / tpl.figRef;
  // 连通距离 = 动态阈值（--thr 设计px 换算成 ref px，至少 1.5 格）：离身体超过 thr 的件都算漂浮件，静态缝和动态缝同一把尺
  const isl = islands(S, segs, g, Math.max(1.5 * g, o.thr / u0())).map((x) => ({ ...x, dist: x.dist * u0() }));
  const P = makeProbe(a, tpl, S, segs, g);
  const DT = 1 / 60, acts = tpl.rig.actions || {};
  const step = (tag, sec) => {
    const frames = Math.ceil(sec / DT);
    for (let frame = 1; frame <= frames; frame++) {
      a._update(DT);
      P.measure(tag, frame * DT, u0());
    }
  };
  // ③ 起步瞬移：关节位置（设计 px；x 前冲已在根骨骼姿势里，y 前冲走视图偏移 offY）
  const SD = a._dbg.S, sk = tpl.skel, JX = new Float64Array(sk.n), JY = new Float64Array(sk.n);
  const jump = { root: 0, rootAt: null, bone: 0, boneName: "", boneAt: null };
  const joints = (X, Y) => {
    const W = a._dbg.W, u = SD.u;
    for (let b = 0; b < sk.n; b++) { const k = b * 6, x = sk.jx[b], y = sk.jy[b]; X[b] = u * (W[k] * x + W[k + 2] * y + W[k + 4]); Y[b] = u * (W[k + 1] * x + W[k + 3] * y + W[k + 5]) + SD.offY; }
  };
  const PX0 = new Float64Array(sk.n), PY0 = new Float64Array(sk.n);
  const play = (name, opts, tag = name, maxT = 5) => {
    a._update(0); joints(PX0, PY0);                     // 上一状态最后一帧（setState 之后、动作之前）
    const seen = SD.alpha * SD.oAlpha >= 0.35;
    let done = false; a.playAction(name, opts).then(() => { done = true; }, () => { done = true; });
    let t = 0; a._update(0); P.measure(tag, 0, u0());
    if (seen && a.action === name) {
      joints(JX, JY);
      const r = tpl.root, dr = Math.hypot(JX[r] - PX0[r], JY[r] - PY0[r]);
      if (dr > jump.root) { jump.root = dr; jump.rootAt = tag; }
      // 各骨骼：受击第 0 帧就是挨打那一下（挤压 osc 从峰值起、heavy 放大），变身是新演员淡入登场，两者的起步跳变是设计，不计
      if (name !== "hit" && name !== "transform") for (let b = 0; b < sk.n; b++) { const d = Math.hypot(JX[b] - PX0[b], JY[b] - PY0[b]); if (d > jump.bone) { jump.bone = d; jump.boneName = sk.names[b]; jump.boneAt = tag; } }
    }
    for (; t < maxT && !done && a.action === name; t += DT) { a._update(DT); P.measure(tag, t + DT, u0()); }
  };
  const runAll = (pre) => {
    a.setState("idle");
    step(pre + "idle", Math.max(6, (acts.idle && acts.idle.dur) || 0));
    for (const n of Object.keys(acts)) {
      if (n === "idle" || n === "down" || n === "revive" || n === "move") continue;
      a.setState("idle");
      if (/^attack/.test(n)) { play(n, tpl.range === "melee" ? { dx: -320, dy: -6 } : {}, pre + n); if (acts.move) play("move", {}, pre + "move"); }
      else if (n === "hit") { play("hit", { heavy: true }, pre + "hit(重)"); play("hit", {}, pre + "hit(轻)"); }
      else play(n, {}, pre + n);
    }
    a.setState("idle");
    if (acts.down) { play("down", {}, pre + "down"); step(pre + "星魂待机", 2.5); if (acts.revive) play("revive", {}, pre + "revive"); }
    a.setState("idle");
  };
  runAll("");
  const ip = (acts.idle && acts.idle.p) || {};
  if (ip.levels && ip.levels.length) {
    const lv = ip.levelRange || [0, Math.max(...ip.levels.map((L) => Math.max(L.a, L.b ?? L.a + 1)))];
    for (const v of [Math.min(...lv), Math.max(...lv)]) { a.react("level", { v, snap: true }); step("idle[level " + v + "]", 4); play("attack", {}, "attack[level " + v + "]"); a.setState("idle"); }
    a.react("level", { v: 0, snap: true });
  }
  for (const m of Object.keys(ip.modes || {})) { a.react("mode", { name: m }); step("idle[" + m + "]", 4); play("attack", {}, "attack[" + m + "]"); a.setState("idle"); a.react("mode", { name: null }); step("出" + m, 0.6); }
  a.react("aim", { on: true, x: -600, y: -120 }); step("前倾瞄准", 1.5); a.react("aim", { on: false });
  a.react("vitals", { low: true }); step("低血喘息", 3); a.react("vitals", { low: false });
  // 个体微差两端（壮 / 瘦）：只有有变体规格的基础种（普通敌人）
  if (o.jitter && a.variant && tpl.cls !== "B") {
    for (const sgn of [1, -1]) {
      a.setVariant(null, { ...NO_JITTER, bulk: sgn * JITTER.bulk, size: 1 + sgn * JITTER.size });
      runAll(sgn > 0 ? "[微差·壮]" : "[微差·瘦]");
    }
  }
  if (o.shots) for (const gr of P.groups) if (gr.snap) renderSnap(tpl, gr.snap, gr.mark, path.join(ROOT, "work/shots/joints", `${id.replace(/[~^]/g, "_")}_${segs[gr.A].part}-${segs[gr.A].boneName}_${segs[gr.B].part}-${segs[gr.B].boneName}.png`));
  if (o.shots) { for (let j = 0; j < P.inst.length; j++) skinMesh(P.inst[j], P.W0, null); renderSnap(tpl, P.inst.map((I) => I.pos), null, path.join(ROOT, "work/shots/joints", `${id.replace(/[~^]/g, "_")}_bind.png`)); }
  a.destroy(); r.release([id]);
  return { id, cls, g, nSamples: S.length, segs, islands: isl, groups: P.groups, drift: P.drift, jump };
}

function allowed(id, names) {
  const base = id.split(/[~^]/)[0], rule = FLOAT_OK[base];
  if (!rule) return false;
  const res = rule.filter((x) => x instanceof RegExp);
  return names.every((n) => res.some((re) => re.test(n.replace(/\(.*\)$/, "")) || re.test((n.match(/\((.*)\)$/) || [])[1] || "")));
}

// 程序纹理是单张身体图，骨名无法辨认鱼群或光点。只登记已对照原画的静态连通域；
// 比较绑定坐标的四条边（留一格采样误差）和最大占比，逐帧动作缝仍逐一检查。
const paintedIslands = {
  glintFish: [
    { box: [333, 137, 508, 292], maxPct: 35, name: '独立游动的鱼群' },
  ],
  abyssVeil: [
    { box: [319, 197, 323, 227], maxPct: 1, name: '左侧光丝上段' },
    { box: [319, 272, 328, 292], maxPct: 1, name: '左侧光丝下段' },
    { box: [644, 92, 654, 97], maxPct: 1, name: '右上光点' },
  ],
  veilMote: [
    { box: [396, 112, 411, 122], maxPct: 2, name: '左上环星' },
    { box: [537, 122, 552, 137], maxPct: 2, name: '右上环星' },
    { box: [372, 312, 387, 327], maxPct: 2, name: '左下环星' },
    { box: [513, 327, 528, 337], maxPct: 2, name: '右下环星' },
  ],
};

export async function scanJoints(all, source, argv) {
  const o = args(argv);
  const ids = o.ids.length ? o.ids : all;
  snapOn = o.shots; snapThr = o.thr;
  const jobs = ids.map((id) => ({ id, jitter: o.variants, shots: o.shots }));
  if (o.variants && !o.ids.length) {
    for (const k of Object.keys(LOOKS)) { const b = k.split("~")[0]; if (all.includes(b)) { jobs.push({ id: k, shots: o.shots }); jobs.push({ id: k + "^2", shots: o.shots }); } }
    for (const b of Object.keys(SPECS)) if (all.includes(b)) jobs.push({ id: b + "^2", shots: o.shots });
  }
  const actorSource = source.variant ? source : variantSource(source, { palette: PALETTE });
  const r = createActorRenderer(fakeCanvas(fakeGL()), { source: actorSource, env: fakeEnv() });
  const rep = [], fails = [], warns = [], t0 = Date.now();
  for (const J of jobs) {
    let res;
    try { res = await scanOne(r, J.id, { ...J, thr: o.thr }); } catch (e) { fails.push(`${J.id}：运行出错 ${e.message}`); console.log(`ERR  ${J.id}  ${e.message}`); continue; }
    rep.push(res);
    const bad = [];
    for (const x of res.islands) {
      const painted = paintedIslands[J.id.split(/[~^]/)[0]]?.find(p =>
        x.pct <= p.maxPct && x.box.every((v, i) => Math.abs(v - p.box[i]) <= res.g));
      if (painted) x.design = painted.name;
      const ok = painted || allowed(J.id, x.names);
      const line = `${ok ? "  漂浮(登记)" : "FAIL 漂浮件"} ${x.names.join("+")}  占 ${x.pct.toFixed(1)}%  离身体 ${x.dist.toFixed(1)} 设计px  绑定框 ${x.box.join(",")}`;
      if (!ok) { bad.push(line); fails.push(`${J.id}：${line.trim()}`); } else if (o.verbose) bad.push(line);
    }
    for (const gr of res.groups) {
      if (gr.worst <= o.thr) continue;
      const A = res.segs[gr.A], B = res.segs[gr.B];
      const nm = (s) => (s.part === "body" ? s.boneName : s.part + "(" + s.boneName + ")");
      const ok = allowed(J.id, [nm(A)]) || allowed(J.id, [nm(B)]);   // 登记过的漂浮件本来就会离开身体
      const sev = ok ? "  漂离(登记)" : gr.worst > o.fail ? "FAIL" : "WARN";
      const line = `${sev} ${gr.same ? "网格拉伸" : "部件脱节"} ${nm(A)} ↔ ${nm(B)}  缝 ${gr.worst.toFixed(1)} 设计px  ${gr.at}`;
      if (sev === "FAIL") { bad.push(line); fails.push(`${J.id}：${line.slice(5)}`); } else if (sev === "WARN") { bad.push(line); warns.push(`${J.id}：${line.slice(5)}`); } else if (o.verbose) bad.push(line);
    }
    const J0 = res.jump;
    if (J0.root > o.jump) { const line = `FAIL 起步瞬移 根骨骼第 0 帧位移 ${J0.root.toFixed(1)} 设计px  ${J0.rootAt}`; bad.push(line); fails.push(`${J.id}：${line.slice(5)}`); }
    if (J0.bone > 2 * o.jump) { const line = `WARN 起步跳变 ${J0.boneName} 第 0 帧位移 ${J0.bone.toFixed(1)} 设计px  ${J0.boneAt}`; bad.push(line); warns.push(`${J.id}：${line.slice(5)}`); }
    if (o.verbose) for (const D of res.drift) if (D.worst > 1) bad.push(`  关节漂移 ${D.name}：离父骨骼挂点 ${D.worst.toFixed(1)} 设计px  ${D.at}`);
    const worst = res.groups.reduce((m, gr) => Math.max(m, gr.worst), 0);
    const worstOk = res.groups.reduce((m, gr) => Math.max(m, gr.worst), 0);
    void worstOk;
    console.log(`${bad.some((l) => l.startsWith("FAIL")) ? "FAIL" : bad.some((l) => l.startsWith("WARN")) ? "WARN" : "ok  "} ${J.id.padEnd(26)} 采样 ${String(res.nSamples).padStart(5)}（格 ${res.g}）  贴合组 ${String(res.groups.length).padStart(3)}  最大缝 ${worst.toFixed(1)} 设计px  漂浮件 ${res.islands.length}  第0帧 根 ${J0.root.toFixed(1)} / 骨 ${J0.bone.toFixed(1)}`);
    for (const l of bad) console.log("     " + l);
  }
  r.dispose();
  console.log(`\n${jobs.length} 个演员 / 外观，缝 > ${o.thr} 设计px 报 WARN、> ${o.fail} 报 FAIL，起步根骨骼位移 > ${o.jump} 报 FAIL，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒；FAIL ${fails.length} 条、WARN ${warns.length} 条`);
  if (o.json) {
    fs.mkdirSync(path.dirname(path.resolve(o.json)), { recursive: true });
    fs.writeFileSync(o.json, JSON.stringify(rep.map((x) => ({ id: x.id, cls: x.cls, islands: x.islands, groups: x.groups.map((g) => ({ a: x.segs[g.A].part + "/" + x.segs[g.A].boneName, b: x.segs[g.B].part + "/" + x.segs[g.B].boneName, same: g.same, worst: +g.worst.toFixed(2), at: g.at })), drift: x.drift.map((d) => ({ bone: d.name, worst: +d.worst.toFixed(2), at: d.at })), jump0: { root: +x.jump.root.toFixed(2), rootAt: x.jump.rootAt, bone: +x.jump.bone.toFixed(2), boneName: x.jump.boneName, boneAt: x.jump.boneAt } })), null, 1));
  }
  return { scanned: rep.map((x) => x.id), fails, warns };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (!argv.includes("--verbose")) console.warn = () => {};   // 假环境的纹理遮罩提示与几何检查无关
  const all = fs.readdirSync(ADIR).filter((d) => fs.existsSync(path.join(ADIR, d, "rig.json"))).sort();
  scanJoints(all, disk, argv).then(({ fails }) => { process.exitCode = fails.length ? 1 : 0; })
    .catch((e) => { console.error(e); process.exitCode = 2; });
}
