/* rig.json 校验与"模板"构建（A 运行时岗；纯计算，不碰 GL / DOM，node 可测）。
 * 规格：doc/twin-spire/dev/演员系统_v1.md §2–§3；字段见 contracts.js §2。
 * validateRig(rig)：加载时检查，不合格直接抛错（消息带演员 id 和字段名，一次列出全部问题，最多 12 条）。
 * buildTemplate(rig, motion, alphaOf)：骨骼表、按 z 排好的部件（每个部件一张静态网格：刚体 = 1×1 格挂 1 根骨骼）、腿表、弹簧表、
 *   表情网格、锚点、动作表。同种演员 N 个实例共用一份模板。
 * 网格权重三选一：mesh.chain（骨骼链）/ mesh.auto（线段距离）/ mesh.weights（显式逐顶点权重：程序算好的连续网格，
 *   { bones: [骨骼名…], data: base64 字节 }，每顶点 bones.length 个 0–255，行优先；苍翼 / 孢冠 2026-11-21，生成脚本 work/boss1_art/build.mjs）。
 * rig 里另写的动作名（attack_<招式>、transform …）在动作模块提供 action(名字) 工厂时现建姿势函数。
 */
import { REQUIRED_ACTIONS, REQUIRED_ANCHORS, RIG_VERSION, TEX_LIMIT } from './contracts.js';
import { createSkeleton, createMesh, chainWeights, segmentWeights, cellsFromAlpha } from './mesh_rig.js';
import { reshapeRig } from './reshape.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPt = (v) => Array.isArray(v) && v.length >= 2 && isNum(v[0]) && isNum(v[1]);
const STATES = ['idle', 'down', 'dead'];

/** mesh.weights.data（标准 base64）→ Uint8Array。只在加载时调；不依赖 atob（node / 浏览器同一份）。 */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64I = (() => { const t = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i; return t; })();
export function decodeWeights(s) {
  if (typeof s !== 'string') throw new Error('weights.data 应为 base64 字符串');
  s = s.replace(/[^A-Za-z0-9+/]/g, '');
  const n = Math.floor((s.length * 3) / 4), out = new Uint8Array(n);
  let acc = 0, bits = 0, o = 0;
  for (let i = 0; i < s.length; i++) {
    acc = (acc << 6) | B64I[s.charCodeAt(i)]; bits += 6;
    if (bits >= 8) { bits -= 8; if (o < n) out[o++] = (acc >> bits) & 255; }
    acc &= 0xffff;
  }
  return out;
}

/**
 * 校验 rig.json。合格返回 rig；不合格抛 Error（message 形如 "[rig gunner] bones[3].parent：父骨骼 hipX 不存在；…"）。
 * 只查运行时依赖的字段；美术参数（actions.*.p）归动作模块自己解释，不在这里查。
 */
export function validateRig(rig) {
  const errs = [];
  const id = rig && typeof rig.id === 'string' ? rig.id : '?';
  const bad = (field, msg) => { errs.push(field + '：' + msg); };
  if (!rig || typeof rig !== 'object') throw new Error('[rig ?] 不是对象');
  if (rig.v !== RIG_VERSION) bad('v', '版本应为 ' + RIG_VERSION + '，实际 ' + rig.v);
  if (typeof rig.id !== 'string' || !rig.id) bad('id', '缺少');
  if (rig.kind !== 'hero' && rig.kind !== 'enemy') bad('kind', "应为 'hero' | 'enemy'");
  if (!['hero', 'S', 'M', 'L', 'B'].includes(rig.cls)) bad('cls', "应为 'hero'|'S'|'M'|'L'|'B'");
  if (!(isNum(rig.scale) && rig.scale > 0 && rig.scale <= 1)) bad('scale', '应为 (0, 1] 的数');
  if (rig.faceDrawn !== 1 && rig.faceDrawn !== -1) bad('faceDrawn', '应为 1 或 -1');
  const fit = rig.fit;
  if (!fit || !isPt(fit.foot) || !isNum(fit.top)) bad('fit', '需要 { foot: [x, y], top }');
  else if (!(fit.foot[1] - fit.top > 1)) bad('fit.top', '头顶 y 应小于脚底 y');
  else if (fit.k !== undefined && !(isNum(fit.k) && fit.k > 0)) bad('fit.k', '应为正数');
  if (rig.range !== 'melee' && rig.range !== 'ranged') bad('range', "应为 'melee' | 'ranged'");
  if (typeof rig.motion !== 'string' || !rig.motion) bad('motion', '缺少动作模块名');

  // 骨骼：名字唯一、父在前
  const BI = Object.create(null);
  if (!Array.isArray(rig.bones) || !rig.bones.length) bad('bones', '缺少或为空');
  else rig.bones.forEach((b, i) => {
    const f = 'bones[' + i + ']';
    if (!b || typeof b.name !== 'string' || !b.name) { bad(f + '.name', '缺少'); return; }
    if (BI[b.name] !== undefined) bad(f + '.name', '重复 ' + b.name);
    if (!isNum(b.x) || !isNum(b.y)) bad(f, b.name + ' 的关节 x / y 不是数');
    if (!isNum(b.tx) || !isNum(b.ty)) bad(f, b.name + ' 的末端 tx / ty 不是数');
    if (b.parent != null && BI[b.parent] === undefined) bad(f + '.parent', b.name + ' 的父骨骼 ' + b.parent + ' 不存在或排在后面');
    if (b.spring !== undefined && !(Array.isArray(b.spring) && b.spring.length >= 4 && b.spring.every(isNum))) bad(f + '.spring', '应为 [刚度, 阻尼, 平移增益, 上限]');
    if (b.spring !== undefined && b.parent == null) bad(f + '.spring', '根骨骼不能挂弹簧');
    if (b.contact !== undefined && !(Array.isArray(b.contact) && b.contact.length && b.contact.every(isPt))) bad(f + '.contact', '应为 [[x, y], …]');
    BI[b.name] = i;
  });
  if (rig.kind === 'enemy' && Array.isArray(rig.bones)) {
    if (BI.root === undefined) bad('bones', "敌人单图档必须有 'root'");
    if (BI.body === undefined) bad('bones', "敌人单图档必须有 'body'");
  }

  // 部件
  const PN = Object.create(null);
  if (!Array.isArray(rig.parts) || !rig.parts.length) bad('parts', '缺少或为空');
  else rig.parts.forEach((p, i) => {
    const f = 'parts[' + i + ']';
    if (!p || typeof p.name !== 'string' || !p.name) { bad(f + '.name', '缺少'); return; }
    if (PN[p.name]) bad(f + '.name', '重复 ' + p.name);
    PN[p.name] = 1;
    if (![p.x, p.y, p.w, p.h, p.z].every(isNum)) bad(f, p.name + ' 的 x / y / w / h / z 不是数');
    else if (!(p.w > 0 && p.h > 0)) bad(f, p.name + ' 的 w / h 应为正');
    if (BI[p.bone] === undefined) bad(f + '.bone', p.name + ' 挂的骨骼 ' + p.bone + ' 不存在');
    if (p.alpha !== undefined && !(isNum(p.alpha) && p.alpha >= 0 && p.alpha <= 1)) bad(f + '.alpha', '应在 0..1');
    const m = p.mesh;
    if (m !== undefined) {
      if (!m || !(m.cols >= 1 && m.rows >= 1)) bad(f + '.mesh', 'cols / rows 应 ≥ 1');
      else if ((m.cols + 1) * (m.rows + 1) > 65535) bad(f + '.mesh', '顶点数超过 65535');
      if (m && m.chain !== undefined) {
        if (!Array.isArray(m.chain) || !m.chain.length) bad(f + '.mesh.chain', '应为骨骼名数组');
        else m.chain.forEach((n) => { if (BI[n] === undefined) bad(f + '.mesh.chain', '骨骼 ' + n + ' 不存在'); });
        if (m.chain && m.chain.length > 1 && m.band === undefined) bad(f + '.mesh.band', '多根骨骼的链需要 band');
      }
      if (m && m.chain && m.auto) bad(f + '.mesh', 'chain 与 auto 只能二选一');
      if (m && m.weights !== undefined) {
        // 显式逐顶点权重（程序生成，苍翼 2026-11-21）：{ bones: [骨骼名…], data: base64（每顶点 bones.length 个 0–255 字节，行优先） }
        const wt = m.weights;
        if (m.chain || m.auto) bad(f + '.mesh', 'weights 与 chain / auto 只能三选一');
        if (!wt || !Array.isArray(wt.bones) || !wt.bones.length) bad(f + '.mesh.weights.bones', '应为骨骼名数组');
        else {
          wt.bones.forEach((n) => { if (BI[n] === undefined) bad(f + '.mesh.weights.bones', '骨骼 ' + n + ' 不存在'); });
          const need = (m.cols + 1) * (m.rows + 1) * wt.bones.length;
          let got = -1;
          try { got = decodeWeights(wt.data).length; } catch (e) { /* 下面报 */ }
          if (got !== need) bad(f + '.mesh.weights.data', '解码后应有 ' + need + ' 个字节，实际 ' + got);
        }
      }
    }
  });

  // 锚点
  if (!rig.anchors || typeof rig.anchors !== 'object') bad('anchors', '缺少');
  else {
    for (const a of REQUIRED_ANCHORS) if (!rig.anchors[a]) bad('anchors.' + a, '必备锚点缺少');
    for (const k in rig.anchors) {
      const a = rig.anchors[k];
      if (!a || BI[a.bone] === undefined) bad('anchors.' + k + '.bone', '骨骼 ' + (a && a.bone) + ' 不存在');
      if (!a || !isNum(a.x) || !isNum(a.y)) bad('anchors.' + k, 'x / y 不是数');
    }
  }

  // 表情
  const fc = rig.faces;
  if (!fc || typeof fc !== 'object') bad('faces', '缺少（没有表情图也要写 { part, blink: null, items: {} }）');
  else {
    if (!fc.items || typeof fc.items !== 'object') bad('faces.items', '缺少（可以是空对象）');
    else for (const k in fc.items) {
      const it = fc.items[k];
      if (!it || typeof it.file !== 'string') bad('faces.items.' + k + '.file', '缺少');
      const part = (it && it.part) || fc.part;
      if (!PN[part]) bad('faces.items.' + k + '.part', '部件 ' + part + ' 不存在');
    }
    if (fc.blink && fc.blink.frames && !Array.isArray(fc.blink.frames)) bad('faces.blink.frames', '应为 [[表情, 帧数], …]');
  }

  if (!rig.shadow || !isNum(rig.shadow.w) || !isNum(rig.shadow.a)) bad('shadow', '需要 { w, a }');

  // 动作
  if (!rig.actions || typeof rig.actions !== 'object') bad('actions', '缺少');
  else {
    for (const a of REQUIRED_ACTIONS) if (!rig.actions[a]) bad('actions.' + a, '必备动作缺少');
    for (const k in rig.actions) {
      const A = rig.actions[k], f = 'actions.' + k;
      if (!A || !isNum(A.dur) || A.dur < 0 || (k !== 'idle' && A.dur === 0)) { bad(f + '.dur', '应为正数（秒）'); continue; }
      if (A.hit !== undefined && !(isNum(A.hit) && A.hit >= 0 && A.hit <= A.dur)) bad(f + '.hit', '应在 [0, dur]');
      if (A.stop !== undefined && !(isNum(A.stop) && A.stop >= 0)) bad(f + '.stop', '应 ≥ 0');
      if (A.stop > 0 && A.hit === undefined) bad(f + '.stop', '有顿帧就要有 hit');
      if (A.end !== undefined && !STATES.includes(A.end)) bad(f + '.end', "应为 'idle' | 'down' | 'dead'");
      if (A.travel !== undefined && !(Array.isArray(A.travel) && A.travel.length === 2 && A.travel.every(isNum) && A.travel[0] < A.travel[1])) bad(f + '.travel', '应为 [t0, t1]');
      if (A.face !== undefined) {
        if (!Array.isArray(A.face)) bad(f + '.face', '应为 [[t, 表情|null], …]');
        else {
          let t0 = -Infinity;
          A.face.forEach((e, i) => {
            if (!Array.isArray(e) || !isNum(e[0]) || !(e[1] === null || typeof e[1] === 'string')) bad(f + '.face[' + i + ']', '应为 [t, 表情|null]');
            else { if (e[0] < t0) bad(f + '.face', '时刻应升序'); t0 = e[0]; }
          });
        }
      }
    }
  }

  if (errs.length) {
    const more = errs.length > 12 ? '；…另 ' + (errs.length - 12) + ' 条' : '';
    throw new Error('[rig ' + id + '] ' + errs.slice(0, 12).join('；') + more);
  }
  return rig;
}

/** 部件 / 表情图需要的 PNG 文件名清单（加载器与打包脚本共用）。 */
export function rigFiles(rig) {
  const out = [];
  for (const p of rig.parts) out.push(p.name + '.png');
  const items = (rig.faces && rig.faces.items) || {};
  for (const k in items) if (items[k] && items[k].file && !out.includes(items[k].file)) out.push(items[k].file);
  // 敌人变体（src/actors/variant/source.js 加的 rig.variant.files：区域遮罩图）：可选文件，读不到按"没有遮罩"
  for (const f of (rig.variant && rig.variant.files) || []) if (!out.includes(f)) out.push(f);
  return out;
}

/** 纹理尺寸检查（规格 §2.1）：返回问题清单（字符串数组，空 = 合格）。sizes：文件名 → { w, h }。 */
export function checkTextures(rig, sizes) {
  const out = [];
  let total = 0;
  for (const f of rigFiles(rig)) {
    const s = sizes[f];
    if (!s) { out.push(f + ' 缺图'); continue; }
    total += s.w * s.h;
    if (s.w > TEX_LIMIT.side || s.h > TEX_LIMIT.side) out.push(f + ' 边长 ' + s.w + '×' + s.h + ' 超过 ' + TEX_LIMIT.side);
  }
  for (const p of rig.parts) {
    const s = sizes[p.name + '.png'];
    if (!s) continue;
    const w = Math.round(p.w * rig.scale), h = Math.round(p.h * rig.scale);
    if (Math.abs(s.w - w) > 1 || Math.abs(s.h - h) > 1) out.push(p.name + '.png 尺寸 ' + s.w + '×' + s.h + '，按 scale 应为 ' + w + '×' + h);
  }
  if (total > TEX_LIMIT.totalPx) out.push('纹理合计 ' + total + ' 像素，超过 ' + TEX_LIMIT.totalPx);
  return out;
}

const FACE_BLINK0 = { min: 3, range: 2, dur: 0.1, fps: 30, frames: null, double: 0, gap: 0.25 };

/**
 * 由 rig 建模板（纯计算）。motion = 动作模块（MotionDef，可为 null：没有动作模块时只有绑定姿势）。
 * alphaOf(partName) → { w, h, data(RGBA) } | null：网格部件按 alpha 剔除全透明格子（读不到就不剔）。
 */
export function buildTemplate(rig0, motion, alphaOf) {
  // 比例重绑定（reshape.js；rig.reshape 为空 = 原比例）：网格权重按原几何算，建好后把顶点搬到新比例；其余一律用映射后的 rig
  const RS = reshapeRig(rig0), rig = RS ? RS.rig : rig0;
  const skel = createSkeleton(rig.bones);
  const nb = skel.n, BI = skel.index;
  const TX = Float32Array.from(rig.bones, (b) => b.tx), TY = Float32Array.from(rig.bones, (b) => b.ty);
  const skel0 = RS ? createSkeleton(rig0.bones) : skel;
  const TX0 = RS ? Float32Array.from(rig0.bones, (b) => b.tx) : TX, TY0 = RS ? Float32Array.from(rig0.bones, (b) => b.ty) : TY;
  const root = BI.root !== undefined ? BI.root : 0;
  const footX = rig.fit.foot[0], footY = rig.fit.foot[1];

  // 部件：按 z 稳定排序（越大越靠前）
  const order = rig.parts.map((p, i) => i).sort((a, b) => rig.parts[a].z - rig.parts[b].z || a - b);
  const parts = order.map((i) => {
    const p = rig.parts[i], bi = BI[p.bone], m = p.mesh;
    let mesh;
    if (!m) mesh = createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: 1, rows: 1, bones: [bi] });
    else {
      const a = alphaOf ? alphaOf(p.name) : null;
      const keep = a ? cellsFromAlpha(a, m.cols, m.rows) : undefined;
      let bones = [bi], weight;
      if (m.weights) {
        // 显式权重：顶点就在规则网格的格点上，(x, y) 反算格点下标取表（createMesh 里内部再归一化）
        bones = m.weights.bones.map((n) => BI[n]);
        const nbw = bones.length, D = decodeWeights(m.weights.data), C1 = m.cols + 1;
        weight = (x, y, out) => {
          const i = Math.round(((x - p.x) / p.w) * m.cols), j = Math.round(((y - p.y) / p.h) * m.rows), v = (j * C1 + i) * nbw;
          for (let k = 0; k < nbw; k++) out[k] = D[v + k];
        };
      } else if (m.chain && m.chain.length) {
        bones = m.chain.map((n) => BI[n]);
        if (bones.length > 1) {
          const last = bones[bones.length - 1];
          const pts = bones.map((k) => [skel0.jx[k], skel0.jy[k]]).concat([[TX0[last], TY0[last]]]);
          weight = chainWeights(pts, m.band, m.spread || 0);
        }
      } else if (m.auto) {
        const segIdx = [];
        for (let k = 0; k < nb; k++) if (k !== root || nb === 1) segIdx.push(k);
        if (segIdx.length > 1) {
          bones = segIdx;
          const segs = segIdx.map((k) => [skel0.jx[k], skel0.jy[k], TX0[k], TY0[k]]);
          weight = segmentWeights(segs, m.falloff || 0.12 * Math.min(p.w, p.h), m.power || 4);
        } else bones = segIdx.length ? segIdx : [bi];
      }
      mesh = createMesh({ x: p.x, y: p.y, w: p.w, h: p.h, cols: m.cols, rows: m.rows, bones, weight, keep });
    }
    if (RS) RS.warp(mesh);
    return {
      name: p.name, file: p.name + '.png', bi, mesh, alpha: p.alpha === undefined ? 1 : p.alpha,
      after: p.afterimage !== false, flash: p.flash !== false, img: null,
      chain: m && m.chain ? m.chain.map((n) => BI[n]) : null, limb: m ? m.limb || null : null,
      deco: !!p.deco, keepLow: !!p.keepLow, mask: null,   // 敌人变体：deco = 程序装饰部件（低画质不画，keepLow 的除外：强化亚种的头顶光环）；mask = 区域遮罩（渲染器加载后挂上）
    };
  });
  const PI = Object.create(null);
  parts.forEach((p, j) => { PI[p.name] = j; });

  // 腿（网格部件 limb === 'leg' 且链长 3：大腿 / 小腿 / 脚掌）
  const legs = [];
  for (const p of parts) {
    if (p.limb !== 'leg' || !p.chain || p.chain.length !== 3) continue;
    const [thi, shi, fti] = p.chain, con = rig.bones[fti].contact || [[TX[fti], TY[fti]]];
    const ux = skel.jx[fti] - skel.jx[thi], uy = skel.jy[fti] - skel.jy[thi], len0 = Math.hypot(ux, uy) || 1;
    legs.push({
      thi, shi, fti, len0, ux: ux / len0, uy: uy / len0, cn: con.length,
      cx: Float64Array.from(con, (c) => c[0] - skel.jx[fti]), cy: Float64Array.from(con, (c) => c[1] - skel.jy[fti]),
      ground: Math.max(...con.map((c) => c[1])), sw: 0, bk: 0, tl: 0, bend: 0, lift: 0,
    });
  }
  let soleMid0 = footX, soleSpan0 = 0;
  if (legs.length) {
    let a = Infinity, b = -Infinity;
    for (const L of legs) { a = Math.min(a, TX[L.fti]); b = Math.max(b, TX[L.fti]); }
    soleMid0 = (a + b) / 2; soleSpan0 = b - a;
  }

  // 弹簧：每根 [骨骼, 刚度, 阻尼, 平移增益, 上限]
  const sprList = [];
  rig.bones.forEach((b, i) => { if (b.spring) sprList.push([i, b.spring[0], b.spring[1], b.spring[2], b.spring[3]]); });
  const spr = Float64Array.from(sprList.flat());

  // 表情：每个表情一张网格（铺在所在部件的框里，绕框中心缩放 s、平移 dx / dy），跟所在部件同一根骨骼
  const F = rig.faces || { part: 'head', blink: null, items: {} };
  const faceIds = [], faceFi = Object.create(null), facePart = [], faceMesh = [], faceFile = [];
  for (const k in F.items || {}) {
    const it = F.items[k], j = PI[it.part || F.part];
    if (j === undefined || !it.file) continue;
    const p = parts[j], s = it.s || 1, dx = it.dx || 0, dy = it.dy || 0;
    const rp = rig.parts.find((q) => q.name === p.name);
    // 同框替换（s 1、dx dy 0）共用部件网格；否则在缩放 / 平移后的框上建一张挂同一根骨骼的刚体网格
    const mesh = s === 1 && dx === 0 && dy === 0 ? p.mesh
      : createMesh({ x: rp.x + (rp.w * (1 - s)) / 2 + dx, y: rp.y + (rp.h * (1 - s)) / 2 + dy, w: rp.w * s, h: rp.h * s, cols: 1, rows: 1, bones: [p.bi] });
    if (RS && mesh !== p.mesh) RS.warp(mesh);   // 缩放 / 平移框的表情头：同一根骨骼、同一个绑定变换 → 换脸逐像素对齐
    faceFi[k] = faceIds.length; faceIds.push(k); facePart.push(j); faceMesh.push(mesh); faceFile.push(it.file);
  }
  const blink = F.blink ? Object.assign({}, FACE_BLINK0, F.blink) : null;

  // 锚点
  const anchors = Object.create(null);
  for (const k in rig.anchors) { const a = rig.anchors[k]; anchors[k] = { bi: BI[a.bone], x: a.x, y: a.y }; }
  if (!anchors.hit && anchors.chest) anchors.hit = anchors.chest;

  // 动作
  const actions = Object.create(null);
  for (const k in rig.actions) {
    const A = rig.actions[k];
    actions[k] = {
      name: k, dur: A.dur, hit: A.hit === undefined ? -1 : A.hit, stop: A.stop || 0,
      face: Array.isArray(A.face) && A.face.length ? A.face : null,
      // 结束后的状态：写了就按写的；没写时 down → 'down'、death → 'dead'、revive / idle → 'idle'，其余保持开始时的状态（星魂施放完仍是星魂）
      end: A.end || (k === 'down' ? 'down' : k === 'death' ? 'dead' : k === 'revive' || k === 'idle' ? 'idle' : null),
      travel: A.travel || null, p: A.p || {},
    };
  }
  // 动作 → 姿势函数；可选动作的退化（contracts.js ACTION）：windup 缺 → cast 的前 40%（0 → 40% → 0 的三角往返，不跳帧）；move 缺 → 待机姿势平移
  const MA = (motion && motion.actions) || {};
  const fns = Object.create(null);
  // rig 里另写的动作（例 attack_dive / transform）：动作模块提供 action(名字) 工厂时按名字现建姿势函数
  for (const k in actions) fns[k] = typeof MA[k] === 'function' ? MA[k] : motion && typeof motion.action === 'function' ? motion.action(k) : null;
  const castFn = typeof MA.cast === 'function' ? MA.cast : null, castA = actions.cast;
  const triCast = (dur) => (castFn && castA ? (P, t, c) => castFn(P, 0.4 * castA.dur * (1 - Math.abs(1 - (2 * t) / dur)), c) : null);
  if (!actions.windup && castA) {
    const dur = castA.dur * 0.8;
    actions.windup_auto = { name: 'windup', dur, hit: -1, stop: 0, face: null, end: null, travel: null, p: castA.p };
    fns.windup = triCast(dur);
  } else if (actions.windup && !fns.windup) fns.windup = triCast(actions.windup.dur);
  if (!actions.move) {
    actions.move_auto = { name: 'move', dur: 0.35, hit: -1, stop: 0, face: null, end: null, travel: null, p: {} };
    fns.move = typeof MA.move === 'function' ? MA.move : null;
  }

  const tpl = {
    id: rig.id, rig, kind: rig.kind, cls: rig.cls, range: rig.range, faceDrawn: rig.faceDrawn,
    footX, footY, figRef: footY - rig.fit.top, fitK: rig.fit.k || 1,
    // 绑定姿势下所有可见部件的上边缘，包括超过头顶锚点的角、翼和头饰。
    partTop: rig.parts.reduce((top, part) => part.alpha === 0 ? top : Math.min(top, part.y), Infinity),
    skel, nb, B: BI, BX: skel.jx, BY: skel.jy, TX, TY, PAR: skel.parent, root, R0: root * 5,
    parts, np: parts.length, PI, legs, soleMid0, soleSpan0, spr, ns: sprList.length,
    faces: { ids: faceIds, fi: faceFi, part: Int16Array.from(facePart), mesh: faceMesh, file: faceFile, img: faceIds.map(() => null), blink },
    anchors, actions, fns, shadow: { w: rig.shadow.w, a: rig.shadow.a },
    motion: motion || null, K: null, refs: 0, released: false,
  };
  if (motion && typeof motion.setup === 'function') tpl.K = motion.setup(rig, BI);
  return tpl;
}
