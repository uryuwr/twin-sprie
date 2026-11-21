/* 演员比例重绑定（rig reshape；技术美术 2026-11-21，菲儿 Q 版比例试验）。纯计算，node 可测，不碰 GL / DOM。
 * 用同一套部件图和骨骼，在"绑定姿势"里按骨骼缩放，改头身比 / 体型，不出新图、不改 PNG。
 *
 * rig.json 写法：
 *   "reshapes": { "<名>": {
 *       "bones": { 骨骼名: 数（等比） | [沿骨, 横向] | { "s": [沿骨, 横向], "axis": "snap" | "bone" | 角度（度） } },
 *       "link":  { 骨骼名: 比例父 },        比例计算时改认的父骨骼（例：腿的父是 root，但关节要跟着 hip 走）
 *       "move":  { 骨骼名: [dx, dy] },      关节在映射后再挪多少（ref 像素；子骨骼和挂在上面的部件一起走。例：头上移露出脖子）
 *       "snap":  20,                       轴向离图像横 / 竖轴在多少度以内就对齐到横 / 竖（刚体部件不出剪切）
 *       "topBone": "head",                 fit.top（头顶）跟哪根骨骼走
 *       "parts": { 网格部件名: { "band", "spread", "cols", "rows" } }   网格参数覆盖（原几何里的值）
 *                | { 刚体部件名: { "neck": { "bone": "head", "x": [中心, 半宽, 羽化], "y": [全挂上端, 全挂下端], "cols", "rows" } } }
 *                  把刚体部件改成网格：x 列内、y 以上的顶点挂到 bone（渐变），其余仍挂原骨骼（例：躯干的颈部跟着头走 → 头上移时脖子拉长）
 *       "shadow": { "w": … },              覆盖 rig.shadow
 *       "actions": { 动作名: { "p": { 参数覆盖 }, 其余字段覆盖 } }   新比例下的动作幅度微调
 *   } },
 *   "reshape": null | "<名>"                缺省开关：null = 原比例
 * 运行时覆盖（只在加载模板时读一次）：URL ?reshape=gunner:q（多个用逗号；gunner:off 关）> localStorage 'ts.actors.reshape'（同格式）
 *   > globalThis.__tsReshape（{ gunner: 'q' }，测试用）> rig.reshape。
 *
 * 做法（每根骨骼一个"绑定变换" M_b = T(J'_b) · L_b · T(−J_b)）：
 *   L_b = 沿骨骼方向缩放 a、横向缩放 c（R(θ)·diag(a, c)·R(−θ)）；没写的骨骼沿用（比例）父骨骼的 L → 刚性跟随父骨骼。
 *   J'_b = M_父(J_b)：关节先跟着父骨骼的变换走，所以父子在关节处严丝合缝。
 *   刚体部件的四个角、网格部件的每个顶点：v' = Σ w_k · M_k(v)（用该顶点原来的蒙皮权重混合）→ 关节两侧连续、不开缝；
 *   表情头挂同一根骨骼、同一个 M → 换脸逐像素对齐。
 *   最后整体平移，让两只鞋底最低点回到原来的地面 y、两脚中点回到原来的 x（根骨骼 = 脚底锚点不动）。
 *   骨骼末端、鞋底接触点、锚点（枪口等）、fit.top 一起映射 → 贴地反解、弹簧、瞄准、特效挂点都按新比例自动算。
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const RAD = Math.PI / 180;

/** 'gunner:q,lutia:off' → { gunner: 'q', lutia: null }。 */
export function parseReshapeOverride(s) {
  const out = Object.create(null);
  if (typeof s !== 'string' || !s) return out;
  for (const kv of s.split(',')) {
    const i = kv.indexOf(':');
    if (i <= 0) continue;
    const id = kv.slice(0, i).trim(), key = kv.slice(i + 1).trim();
    if (id) out[id] = !key || key === 'off' || key === '0' || key === 'none' ? null : key;
  }
  return out;
}

/** 当前页面的覆盖表（URL > localStorage > globalThis.__tsReshape）。读不到就是空表。 */
export function reshapeOverrides(g = globalThis) {
  const out = Object.create(null);
  const merge = (m) => { if (m && typeof m === 'object') for (const k in m) if (!(k in out)) out[k] = m[k] === 'off' ? null : m[k]; };
  try { const q = g.location && g.location.search; if (q) merge(parseReshapeOverride(new URLSearchParams(q).get('reshape') || '')); } catch (e) { /* 没有 location */ }
  try { const ls = g.localStorage && g.localStorage.getItem('ts.actors.reshape'); if (ls) merge(parseReshapeOverride(ls)); } catch (e) { /* 没有 localStorage */ }
  merge(g.__tsReshape);
  return out;
}

/** 按覆盖表给 rig 换开关（返回浅拷贝；没有覆盖原样返回）。 */
export function withReshape(rig, overrides) {
  if (!rig || !overrides || !(rig.id in overrides)) return rig;
  return Object.assign({}, rig, { reshape: overrides[rig.id] });
}

/** 当前生效的比例方案（对象）或 null。 */
export function activeReshape(rig) {
  const k = rig && rig.reshape;
  if (k == null) return null;
  if (typeof k === 'object') return k;
  const s = rig.reshapes && rig.reshapes[k];
  if (!s) throw new Error('[rig ' + rig.id + '] reshape：没有比例方案 ' + k + '（rig.reshapes）');
  return s;
}

/** 6 数矩阵作用到点。 */
const ax = (M, o, x, y) => M[o] * x + M[o + 2] * y + M[o + 4];
const ay = (M, o, x, y) => M[o + 1] * x + M[o + 3] * y + M[o + 5];

/**
 * 建新比例的 rig。rig.reshape 为空返回 null。
 * @returns {null | { key, rig, M: Float64Array, d: [dx, dy], warp(mesh) }}
 *   rig  = 映射后的 rig（骨骼 / 接触点 / 锚点 / fit.top / shadow / actions 已换；parts 不变，网格顶点由 warp 搬）
 *   M    = 每根骨骼的绑定变换（6 数一组，已含整体平移）
 *   warp = 把按原 rig 建好的网格（createMesh 结果）的 rest 顶点搬到新比例（原地改，返回同一个 mesh）
 */
export function reshapeRig(rig) {
  const S = activeReshape(rig);
  if (!S) return null;
  const id = rig.id, bones = rig.bones, n = bones.length, BI = Object.create(null);
  bones.forEach((b, i) => { BI[b.name] = i; });
  const errs = [];
  const SB = S.bones || {}, LK = S.link || {}, MV = S.move || {}, snap = isNum(S.snap) ? S.snap : 20;
  for (const k in SB) if (BI[k] === undefined) errs.push('bones.' + k + ' 不存在');
  for (const k in MV) if (BI[k] === undefined) errs.push('move.' + k + ' 不存在'); else if (!(Array.isArray(MV[k]) && isNum(MV[k][0]) && isNum(MV[k][1]))) errs.push('move.' + k + ' 应为 [dx, dy]');
  for (const k in LK) { if (BI[k] === undefined) errs.push('link.' + k + ' 不存在'); else if (BI[LK[k]] === undefined || BI[LK[k]] >= BI[k]) errs.push('link.' + k + ' → ' + LK[k] + ' 不存在或排在后面'); }
  const topBone = S.topBone || (BI.head !== undefined ? 'head' : null);
  if (topBone && BI[topBone] === undefined) errs.push('topBone ' + topBone + ' 不存在');

  // 每根骨骼的线性部分 L（4 数）
  const lin = (b, v) => {
    let a, c, axis = 'snap';
    if (isNum(v)) a = c = v;
    else if (Array.isArray(v)) { a = v[0]; c = v.length > 1 ? v[1] : v[0]; }
    else if (v && typeof v === 'object' && Array.isArray(v.s)) { a = v.s[0]; c = v.s.length > 1 ? v.s[1] : v.s[0]; if (v.axis !== undefined) axis = v.axis; }
    if (!(isNum(a) && a > 0 && isNum(c) && c > 0)) { errs.push('bones.' + b.name + ' 缩放应为正数'); a = c = 1; }
    let th;
    if (isNum(axis)) th = axis * RAD;
    else {
      const dx = b.tx - b.x, dy = b.ty - b.y;
      th = dx * dx + dy * dy > 1e-6 ? Math.atan2(dy, dx) : 0;
      if (axis !== 'bone') { const q = Math.round(th / (Math.PI / 2)) * (Math.PI / 2); if (Math.abs(th - q) <= snap * RAD) th = q; }
    }
    const C = Math.cos(th), Sn = Math.sin(th);
    return [a * C * C + c * Sn * Sn, (a - c) * C * Sn, (a - c) * C * Sn, a * Sn * Sn + c * C * C];
  };

  const M = new Float64Array(n * 6);
  const J = new Float64Array(n * 2);   // 新关节（未平移）
  let root = -1;
  for (let i = 0; i < n; i++) {
    const b = bones[i], lp = LK[b.name] !== undefined ? BI[LK[b.name]] : b.parent == null ? -1 : BI[b.parent];
    if (b.parent == null && root < 0) root = i;
    let L, jx = b.x, jy = b.y;
    if (lp >= 0 && lp !== undefined) { const q = lp * 6; jx = ax(M, q, b.x, b.y); jy = ay(M, q, b.x, b.y); L = SB[b.name] !== undefined ? lin(b, SB[b.name]) : [M[q], M[q + 1], M[q + 2], M[q + 3]]; }
    if (MV[b.name]) { jx += MV[b.name][0]; jy += MV[b.name][1]; }   // 关节整体挪（例：头上移露出脖子），子骨骼跟着走
    else L = SB[b.name] !== undefined ? lin(b, SB[b.name]) : [1, 0, 0, 1];
    const o = i * 6;
    M[o] = L[0]; M[o + 1] = L[1]; M[o + 2] = L[2]; M[o + 3] = L[3];
    M[o + 4] = jx - (L[0] * b.x + L[2] * b.y); M[o + 5] = jy - (L[1] * b.x + L[3] * b.y);
    J[i * 2] = jx; J[i * 2 + 1] = jy;
  }
  if (errs.length) throw new Error('[rig ' + id + '] reshape ' + (typeof rig.reshape === 'string' ? rig.reshape : '') + '：' + errs.slice(0, 12).join('；'));

  // 整体平移：鞋底最低点回原地面、两脚中点回原 x（腿 = 网格部件 limb 'leg' 的链末骨骼）
  const feet = [];
  for (const p of rig.parts) if (p.mesh && p.mesh.limb === 'leg' && Array.isArray(p.mesh.chain) && p.mesh.chain.length === 3) feet.push(BI[p.mesh.chain[2]]);
  let dx = 0, dy = 0;
  if (feet.length) {
    let g0 = -Infinity, g1 = -Infinity, x0 = 0, x1 = 0;
    for (const f of feet) {
      const b = bones[f], o = f * 6, con = b.contact || [[b.tx, b.ty]];
      for (const c of con) { g0 = Math.max(g0, c[1]); g1 = Math.max(g1, ay(M, o, c[0], c[1])); }
      x0 += b.tx; x1 += ax(M, o, b.tx, b.ty);
    }
    dx = (x0 - x1) / feet.length; dy = g0 - g1;
  }
  for (let i = 0; i < n; i++) if (i !== root) { M[i * 6 + 4] += dx; M[i * 6 + 5] += dy; }

  // 映射后的 rig
  const r = JSON.parse(JSON.stringify(rig));
  r.bones.forEach((b, i) => {
    const o = i * 6, t = i === root ? 0 : 1;
    b.x = J[i * 2] + dx * t; b.y = J[i * 2 + 1] + dy * t;
    b.tx = ax(M, o, bones[i].tx, bones[i].ty); b.ty = ay(M, o, bones[i].tx, bones[i].ty);
    if (b.contact) b.contact = bones[i].contact.map((c) => [ax(M, o, c[0], c[1]), ay(M, o, c[0], c[1])]);
  });
  // 根骨骼末端 = 新的髋关节（只作显示 / 方向用）
  if (root >= 0) { const h = bones.findIndex((b) => b.parent === bones[root].name); if (h >= 0) { r.bones[root].tx = r.bones[h].x; r.bones[root].ty = r.bones[h].y; } }
  for (const k in r.anchors) {
    const a = rig.anchors[k], o = BI[a.bone] * 6;
    r.anchors[k].x = ax(M, o, a.x, a.y); r.anchors[k].y = ay(M, o, a.x, a.y);
  }
  if (topBone) { const o = BI[topBone] * 6, hb = bones[BI[topBone]]; r.fit.top = ay(M, o, hb.x, rig.fit.top); }
  // 网格参数覆盖（原几何里的过渡带宽：肢体沿骨缩短后，膝 / 踝的过渡带跟着变窄，要按 1 / 缩放放宽才不打折）
  // neck：把刚体部件（躯干）改成网格，颈部一列的顶点渐变挂到另一根骨骼（头）上 → 头上移 / 转动时脖子被拉长 / 跟着弯，不用补画
  if (S.parts) for (const k in S.parts) {
    const q = r.parts.find((x) => x.name === k), o = S.parts[k];
    if (!q) throw new Error('[rig ' + id + '] reshape：parts.' + k + ' 不存在');
    if (o.neck) {
      if (q.mesh) throw new Error('[rig ' + id + '] reshape：parts.' + k + '.neck 只用于刚体部件');
      q.mesh = neckMesh(q, o.neck, BI, id);
      continue;
    }
    if (!q.mesh) throw new Error('[rig ' + id + '] reshape：parts.' + k + ' 不是网格部件');
    for (const f in o) if (f === 'band' || f === 'spread' || f === 'cols' || f === 'rows') q.mesh[f] = o[f];
  }
  if (S.shadow) Object.assign(r.shadow, S.shadow);
  if (S.actions) for (const k in S.actions) {
    const A = r.actions[k], s = S.actions[k];
    if (!A || !s) continue;
    for (const f in s) if (f === 'p') A.p = Object.assign({}, A.p || {}, s.p); else A[f] = s[f];
  }
  r.reshape = typeof rig.reshape === 'string' ? rig.reshape : 'inline';

  /** 网格顶点：v' = Σ w_k · M_k(v)（权重是按原几何算的）。 */
  function warp(mesh) {
    const nb = mesh.nb, B = mesh.bones, rest = mesh.rest, wt = mesh.wt;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let v = 0; v < mesh.nv; v++) {
      const x = rest[v * 2], y = rest[v * 2 + 1];
      let nx = 0, ny = 0;
      for (let k = 0; k < nb; k++) { const w = wt[v * nb + k]; if (!w) continue; const o = B[k] * 6; nx += w * ax(M, o, x, y); ny += w * ay(M, o, x, y); }
      rest[v * 2] = nx; rest[v * 2 + 1] = ny;
      if (nx < x0) x0 = nx; if (nx > x1) x1 = nx; if (ny < y0) y0 = ny; if (ny > y1) y1 = ny;
    }
    mesh.x = x0; mesh.y = y0; mesh.w = x1 - x0; mesh.h = y1 - y0;   // 只作参考（运行时不读）
    return mesh;
  }
  return { key: r.reshape, rig: r, M, d: [dx, dy], warp };
}

/* —— 颈部网格（parts.<名>.neck）—— */
const B64C = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 3) {
    const a = u8[i], b = i + 1 < u8.length ? u8[i + 1] : 0, c = i + 2 < u8.length ? u8[i + 2] : 0, n = (a << 16) | (b << 8) | c;
    s += B64C[(n >> 18) & 63] + B64C[(n >> 12) & 63] + (i + 1 < u8.length ? B64C[(n >> 6) & 63] : '=') + (i + 2 < u8.length ? B64C[n & 63] : '=');
  }
  return s;
}
const sstep = (e0, e1, x) => { const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
/** 刚体部件 → 规则网格 + 显式权重 [原骨骼, neck.bone]（rig.js 的 mesh.weights 格式；顶点在原几何上算）。 */
function neckMesh(q, nk, BI, id) {
  const cols = nk.cols || 24, rows = nk.rows || 24, bn = nk.bone || 'head';
  if (BI[bn] === undefined) throw new Error('[rig ' + id + '] reshape：neck.bone ' + bn + ' 不存在');
  const [xc, hw, fx] = nk.x, [y0, y1] = nk.y, D = new Uint8Array((cols + 1) * (rows + 1) * 2);
  for (let j = 0, v = 0; j <= rows; j++) for (let i = 0; i <= cols; i++, v++) {
    const x = q.x + (q.w * i) / cols, y = q.y + (q.h * j) / rows;
    const w = (1 - sstep(y0, y1, y)) * (1 - sstep(hw, hw + Math.max(1, fx), Math.abs(x - xc)));
    const h = Math.round(255 * w);
    D[v * 2] = 255 - h; D[v * 2 + 1] = h;
  }
  return { cols, rows, weights: { bones: [q.bone, bn], data: b64(D) } };
}
