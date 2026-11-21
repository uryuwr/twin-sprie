/* 意图连线 · 世界层（UI 动效统一 v1.1，制作人 2026-11-21 定稿：方向 C「星图连线」、不常驻；规范 doc/twin-spire/ui/UI动效统一_v1/规范.md §11）
 * 统一渲染的全局舞台上一个 'over' 世界层（吃环境色、点光、泛光、LUT），stage 只给数据：
 *   set(list)          每只敌人的连线几何（geom.gazePlan 的路径解析出的二次贝塞尔）：[{ ref, glyph, hits, lines: [{ p0, c, p2, col: [r,g,b], unc }] }]
 *   show(ref, on)      显示 / 收起某只敌人的连线：显示 = 从敌人一侧沿线长出（t2 · enter），收起 = 淡出（t2 · exit）
 *   telegraph(ref, ms) 出手前的预兆：一颗亮点沿线走到目标（ms 内走完）；走完不常驻
 * 画法：每条线在 CPU 细分成 40 段三角带（几何只在 set 时重算），一个程序按弧长画"星座连线"（细线在等距星点处断开）、
 *   未定（？）= 断续、多段 = 目标端前 N 道折角；目标端符号随敌人（扫描框 / 晶芒 / 孢团 / 准星），同一程序的方块分支。
 * 性能：平时（没有在显示的敌人）draw 直接返回、零绘制；显示 / 收起 / 预兆期间 busy() = true（舞台升动作帧率），播完即回待机。 */
import { MO, EASE4 } from '../shared.js';

const N = 40, VPL = (N + 1) * 2, MAXL = 24, MAXQ = 12;
const STRIDE = 5;   // x, y, s, v, u

const VS = `#version 300 es
layout(location=0) in vec2 aPos; layout(location=1) in vec3 aSV;
uniform vec4 uMap; uniform vec2 uShake, uRes;
out vec3 vSV; out vec2 vPos;
void main(){ vSV = aSV; vPos = aPos; vec2 d = uMap.xy + (aPos + uShake) * uMap.z; gl_Position = vec4(d.x / uRes.x * 2.0 - 1.0, 1.0 - d.y / uRes.y * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform float uKind, uW, uLen, uK, uUnc, uHits, uHead, uGrow, uFade, uT;
uniform vec3 uCol;
uniform vec4 uPL[4]; uniform vec4 uPLC[4];
in vec3 vSV; in vec2 vPos; out vec4 o;
float aa(float d){ return clamp(0.5 - d / 0.9, 0.0, 1.0); }
void main(){
  vec3 col = uCol; float a = 0.0;
  if (uKind < 0.5) {
    float s = vSV.x, x = vSV.y * uW, L = uLen;
    float n = max(2.0, floor(L / 46.0 + 0.5)); float sp = L / n; float ln = mod(s, sp); float dn = min(ln, sp - ln);
    float line = aa(abs(x) - 0.75) * smoothstep(5.0, 9.0, dn);
    vec2 q = vec2(dn, x);
    float st = aa((min(abs(q.x) / 5.5 + abs(q.y) / 1.3, abs(q.x) / 1.3 + abs(q.y) / 5.5) - 1.0) * 4.0);
    float glw = exp(-length(q) / 3.2) * 0.55 * step(s, L - 6.0);
    a = max(line * 0.9, st) + glw;
    col = mix(uCol, vec3(1.0), st * 0.4);
    for (int i = 0; i < 5; i++) { if (float(i) >= uHits || uHits < 1.5) break;
      float sc = L - 26.0 - float(i) * 9.0; float d = abs((s - sc) - abs(x) * 0.75);
      float ch = aa(d - 1.0) * step(abs(x), 6.5); a = max(a, ch); col = mix(col, vec3(1.0), ch * 0.6); }
    if (uUnc > 0.5) a *= 0.25 + 0.75 * step(0.45, fract(s / 15.0 - uT * 0.6));
    a *= smoothstep(4.0, 22.0, s) * smoothstep(0.0, 8.0, L - s);
    a *= clamp((uGrow * (L + 30.0) - s) / 30.0, 0.0, 1.0) * uFade;
    float hp = uHead >= 0.0 ? exp(-pow((s - uHead * L) / 20.0, 2.0)) * smoothstep(uW, 0.0, abs(x)) : 0.0;
    a = clamp(a * mix(0.55, 1.0, uK) + hp * 0.9 * uFade, 0.0, 1.0); col = mix(col, vec3(1.0), hp * 0.7);
  } else {
    vec2 p = vSV.xy; float r = length(p); float g = uKind;   // 1 扫描框 / 2 晶芒 / 3 孢团 / 4 准星（p 在 −1..1，方块半边 13 px）
    if (g < 1.5) { float b = max(abs(p.x), abs(p.y)); a = aa(abs(b - 0.78) * 13.0 - 0.8) * step(0.45, min(abs(p.x), abs(p.y))) + aa((r - 0.16) * 13.0); }   // 扫描框：四角括 + 中心点
    else if (g < 2.5) { float d1 = abs(p.x) / 0.75 + abs(p.y) / 0.16, d2 = abs(p.x) / 0.16 + abs(p.y) / 0.75; a = aa((min(d1, d2) - 1.0) * 8.0) + exp(-r / 0.25) * 0.5; col = mix(uCol, vec3(1.0), aa((min(d1, d2) - 0.5) * 8.0)); }
    else if (g < 3.5) { a = aa((r - 0.62) * 13.0) * 0.55 + aa((abs(r - 0.86) - 0.06) * 13.0) * step(0.42, fract(atan(p.y, p.x) / 6.2831853 * 10.0)); }
    else { float ang = atan(p.y, p.x); float tk = step(abs(fract(ang / 1.5707963 + 0.5) - 0.5), 0.07) * step(0.55, r) * step(r, 1.0); a = max(aa((abs(r - 0.78) - 0.06) * 13.0), tk); }
    a *= uFade * clamp((uGrow - 0.8) / 0.2, 0.0, 1.0);
  }
  vec3 L = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec4 P = uPL[i]; if (P.w <= 0.0) continue; vec2 d = (vPos - P.xy) / P.z; L += uPLC[i].rgb * P.w * exp(-dot(d, d) * 2.2); }
  col += L * 0.35;
  o = vec4(col * a, a);
}`;

const GLYPH = { scan: 1, shard: 2, spore: 3, reticle: 4 };
/** 敌人 → 目标端符号（方向 C：敌人母题只落在这一处）。新敌人在这里补一行；缺省 = 准星。 */
export const ENEMY_GLYPH = Object.freeze({ sentinel: 'scan', mender: 'scan', drone: 'scan', crystal: 'shard', rock: 'shard', ise: 'shard', spore: 'spore', jelly: 'spore',
  ballista: 'scan', bellTower: 'scan', wardenPuppet: 'shard', haulGolem: 'shard', stepLizard: 'shard', emberMoth: 'spore', lanternSprite: 'spore', heraldLantern: 'spore',   // 第二幕（多幕框架 2026-11-21）
  colonyBot: 'scan', anchor7: 'scan', spikeCrab: 'shard', abyssEel: 'shard', songWhale: 'shard', iceWisp: 'spore', glintFish: 'spore', lampAngler: 'spore', abyssVeil: 'spore', veilMote: 'spore',   // 第三幕普通 / 精英（霜裔猎手 = 缺省准星）
  jian: 'shard', iceArmor: 'shard', snowfang: 'shard', qianxu: 'spore',   // 第三幕首领（霜冠霍克 = 缺省准星）
  // 终幕首领（终幕程序演员岗 2026-11-21）：终幕母题是同心环与网格、不许尖棱 → 不用晶芒；网格类（织机 / 考线）= 扫描框，环与潮 = 孢团的双环，其余准星
  loomGuard: 'reticle', starTide: 'spore', shuttleLord: 'scan', warpLoom: 'scan', vegaWeft: 'reticle', loomHeart: 'spore' });

function ease(p, x) {   // cubic-bezier(p) 的近似求值（二分），只给显示动画用
  if (x <= 0) return 0; if (x >= 1) return 1;
  const cx = 3 * p[0], bx = 3 * (p[2] - p[0]) - cx, ax = 1 - cx - bx, cy = 3 * p[1], by = 3 * (p[3] - p[1]) - cy, ay = 1 - cy - by;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 20; i++) { const v = ((ax * t + bx) * t + cx) * t; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
  return ((ay * t + by) * t + cy) * t;
}
const bez = (s) => s.slice(s.indexOf('(') + 1, s.indexOf(')')).split(',').map(Number);
const E_ENTER = bez(EASE4.enter), E_EXIT = bez(EASE4.exit);

/** 'M x y Q cx cy x y' / 'M x y L x y' → { p0, c, p2 }（直线的控制点取中点再抬 1px，避免二次退化）。 */
export function parsePath(d) {
  const n = String(d || '').match(/-?\d+(?:\.\d+)?/g);
  if (!n) return null;
  const v = n.map(Number);
  if (/Q/.test(d) && v.length >= 6) return { p0: [v[0], v[1]], c: [v[2], v[3]], p2: [v[4], v[5]] };
  if (v.length >= 4) return { p0: [v[0], v[1]], c: [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2 - 1], p2: [v[2], v[3]] };
  return null;
}

export function createIntentLines(gs, opts) {
  const now = (opts && opts.now) || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const buf = new Float32Array(MAXL * VPL * STRIDE + MAXQ * 4 * STRIDE);
  let gl = null, prog = null, U = null, vao = null, vbo = null, dirty = true;
  let list = [];                 // [{ ref, glyph, hits, lines:[{p0,c,p2,col,unc,len,first}], quads:[{first, glyph, col}] }]
  const vis = new Map();         // ref → { on, t0, g0, f0 }
  const tel = new Map();         // ref → { t0, ms }
  let disposed = false;

  function ensure(g) {
    if (gl === g && prog) return true;
    gl = g;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('intent_lines: ' + gl.getShaderInfoLog(s)); return s; };
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('intent_lines link: ' + gl.getProgramInfoLog(prog));
    gl.deleteShader(vs); gl.deleteShader(fs);
    U = {};
    for (const k of ['uMap', 'uShake', 'uRes', 'uKind', 'uW', 'uLen', 'uK', 'uUnc', 'uHits', 'uHead', 'uGrow', 'uFade', 'uT', 'uCol', 'uPL', 'uPLC']) U[k] = gl.getUniformLocation(prog, k);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE * 4, 8);
    gl.bindVertexArray(null);
    dirty = true;
    return true;
  }

  function strip(off, p0, c, p2, hw) {
    let len = 0, px = p0[0], py = p0[1], o = off * STRIDE;
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const x = u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], y = u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1];
      const dx = 2 * u * (c[0] - p0[0]) + 2 * t * (p2[0] - c[0]), dy = 2 * u * (c[1] - p0[1]) + 2 * t * (p2[1] - c[1]), dl = Math.hypot(dx, dy) || 1;
      if (i) len += Math.hypot(x - px, y - py);
      px = x; py = y;
      const nx = -dy / dl * hw, ny = dx / dl * hw;
      buf[o++] = x + nx; buf[o++] = y + ny; buf[o++] = len; buf[o++] = 1; buf[o++] = t;
      buf[o++] = x - nx; buf[o++] = y - ny; buf[o++] = len; buf[o++] = -1; buf[o++] = t;
    }
    return len;
  }
  function quad(off, x, y, h) {
    let o = off * STRIDE;
    const P = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [a, b] of P) { buf[o++] = x + a * h; buf[o++] = y + b * h; buf[o++] = a; buf[o++] = b; buf[o++] = 0; }
  }
  /** 重新拼几何（只在 set 时）。 */
  function rebuild() {
    let vi = 0, li = 0, qi = 0;
    for (const e of list) {
      for (const l of e.lines) {
        if (li >= MAXL) break;
        l.first = vi; l.len = strip(vi, l.p0, l.c, l.p2, 10); vi += VPL; li++;
      }
      e.quads = [];
      for (const l of e.lines) {
        if (!l.end || qi >= MAXQ) continue;
        quad(vi, l.p2[0], l.p2[1], 13);
        e.quads.push({ first: vi, glyph: GLYPH[e.glyph] || GLYPH.reticle, col: l.col }); vi += 4; qi++;
      }
    }
    dirty = true;
    return vi;
  }
  let vcount = 0;

  function visOf(ref, t) {
    const e = vis.get(ref);
    if (!e) return null;
    const d = MO.t2, u = (t - e.t0) / d;
    if (e.on) return { grow: e.g0 + (1 - e.g0) * ease(E_ENTER, u), fade: 1, live: u < 1 };
    const f = e.f0 * (1 - ease(E_EXIT, u));
    if (u >= 1) { vis.delete(ref); return null; }
    return { grow: 1, fade: f, live: true };
  }
  function anyLive(t) {
    for (const ref of vis.keys()) { const v = visOf(ref, t); if (v && v.live) return true; }
    for (const [ref, h] of tel) if (t - h.t0 < h.ms) return true; else tel.delete(ref);
    return false;
  }

  const LYR = {
    id: 'intentLines', scenes: ['battle'], order: 'over',
    wantFps() { return 0; },
    busy() { return anyLive(now()); },
    restored() { gl = null; prog = null; },
    draw(pass) {
      if (disposed || !list.length || !vis.size) return;
      const g = pass.gl; if (!g) return;
      if (!ensure(g)) return;
      const t = now();
      gl.useProgram(prog); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (dirty) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, vcount * STRIDE); dirty = false; }
      const V = pass.view, o0 = pass.toDev(0, 0, P0), o1 = pass.toDev(1, 0, P1);
      const k = o1.x - o0.x;
      gl.uniform4f(U.uMap, o0.x, o0.y, k, 0); gl.uniform2f(U.uShake, 0, 0); gl.uniform2f(U.uRes, V.cw, V.ch);
      gl.uniform4fv(U.uPL, pass.lights.pos); gl.uniform4fv(U.uPLC, pass.lights.col);
      gl.uniform1f(U.uT, t / 1000);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖）
      for (const e of list) {
        const v = visOf(e.ref, t); if (!v) continue;
        const h = tel.get(e.ref), head = h && t - h.t0 < h.ms ? (t - h.t0) / h.ms : -1;
        for (const l of e.lines) {
          if (l.first == null) continue;
          gl.uniform1f(U.uKind, 0); gl.uniform1f(U.uW, 10); gl.uniform1f(U.uLen, l.len);
          gl.uniform1f(U.uK, head >= 0 ? 1 : 0.8); gl.uniform1f(U.uUnc, l.unc ? 1 : 0); gl.uniform1f(U.uHits, e.hits || 1);
          gl.uniform1f(U.uHead, head); gl.uniform1f(U.uGrow, v.grow); gl.uniform1f(U.uFade, v.fade);
          gl.uniform3fv(U.uCol, l.col);
          gl.drawArrays(gl.TRIANGLE_STRIP, l.first, VPL);
        }
        for (const q of e.quads) {
          gl.uniform1f(U.uKind, q.glyph); gl.uniform1f(U.uGrow, v.grow); gl.uniform1f(U.uFade, v.fade); gl.uniform3fv(U.uCol, q.col);
          gl.drawArrays(gl.TRIANGLE_STRIP, q.first, 4);
        }
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(null);
    },
  };
  const P0 = { x: 0, y: 0 }, P1 = { x: 0, y: 0 };
  const off = gs && gs.addLayer ? gs.addLayer(LYR) : null;

  return {
    layer: LYR,
    set(next) { list = next || []; vcount = rebuild(); if (gs && gs.kick) gs.kick(); },
    show(ref, on) {
      const t = now(), e = vis.get(ref);
      const v = visOf(ref, t);
      if (on) { if (e && e.on) return; vis.set(ref, { on: true, t0: t, g0: v && v.fade < 1 ? 0 : v ? v.grow : 0, f0: 1 }); }
      else { if (!e || !e.on) return; vis.set(ref, { on: false, t0: t, g0: 1, f0: v ? v.fade * Math.min(1, v.grow * 1.5) : 1 }); }
      if (gs && gs.kick) gs.kick();
    },
    telegraph(ref, ms) { tel.set(ref, { t0: now(), ms: ms > 0 ? ms : MO.t4 }); if (gs && gs.kick) gs.kick(); },
    shown(ref) { const e = vis.get(ref); return !!(e && e.on); },
    stats() { return { enemies: list.length, shown: [...vis.keys()].filter((r) => vis.get(r).on), verts: vcount }; },
    destroy() {
      disposed = true;
      if (off) off();
      if (gl && prog) { try { gl.deleteProgram(prog); gl.deleteBuffer(vbo); gl.deleteVertexArray(vao); } catch (e) { /* 上下文已丢 */ } }
      prog = null; list = []; vis.clear(); tel.clear();
    },
  };
}
