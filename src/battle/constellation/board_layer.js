/* 首领星位盘 · 世界层（统一渲染的全局舞台上一个 'over' 层：吃环境色、点光、泛光、LUT；design/星座与合体技_v1.md §5）
 * 规则在 core（src/core/constellation.js）；这里只画：
 *   set(geo)            整张盘的几何与当前状态：{ stars: [{x, y, lit: 'p1'|'p2'|null}], edges: [{a, b, shape}], cols: {p1, p2, gold, dim} }
 *                       （x, y = 设计坐标；只在盘 / 站位 / 亮灭变化时调，几何在 CPU 上重建一次）
 *   preview(p)          预览（选中 / 瞄准的那张牌）：{ slots: [下标], forms: [shape 下标], col: [r,g,b] } 或 null —— 静态描边，不动画
 *   pop(i)              星位点亮：放大回落 + 光晕（260 ms）
 *   flash(shape, cols)  连星成立：该图形的边与星一起闪金（700 ms）后熄灭
 *   burst()             合体技：整盘一闪（900 ms）
 * 画法：每颗星 / 每条边一个四边形（TRIANGLE_STRIP），一个程序 + uKind 分支：0 边（星座连线：细线在等距星点处断开，亮边两端识别色渐变）、
 *   1 星（四芒星 + 光晕）、2 预览环（虚线环）、3 合体技整盘光晕。
 * 性能：平时（没有动画）busy() = false，舞台按待机帧率画；动画期间 busy() = true（升动作帧率），播完即回；没有盘时 draw 直接返回、零绘制。 */
import { MO } from '../shared.js';

const STRIDE = 4;   // x, y, u, v
const MAXQ = 64;

const VS = `#version 300 es
layout(location=0) in vec2 aPos; layout(location=1) in vec2 aUV;
uniform vec4 uMap; uniform vec2 uRes;
out vec2 vUV; out vec2 vPos;
void main(){ vUV = aUV; vPos = aPos; vec2 d = uMap.xy + aPos * uMap.z; gl_Position = vec4(d.x / uRes.x * 2.0 - 1.0, 1.0 - d.y / uRes.y * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform float uKind, uLen, uA, uPop, uLit, uDash;
uniform vec3 uCol, uCol2;
uniform vec4 uPL[4]; uniform vec4 uPLC[4];
in vec2 vUV; in vec2 vPos; out vec4 o;
float aa(float d){ return clamp(0.5 - d / 0.9, 0.0, 1.0); }
void main(){
  vec3 col = uCol; float a = 0.0;
  vec3 ind = vec3(0.114, 0.133, 0.271);
  if (uKind < 0.5) {                       // 边：u 0..1 沿线，v -1..1 横向（半宽 7 px），带深靛描边衬底以利亮天可读
    float s = vUV.x * uLen, x = vUV.y * 7.0;
    float n = max(2.0, floor(uLen / 46.0 + 0.5)); float sp = uLen / n; float ln = mod(s, sp); float dn = min(ln, sp - ln);
    float ends = smoothstep(14.0, 20.0, s) * smoothstep(14.0, 20.0, uLen - s);
    float gap = uDash > 0.5 ? step(0.5, fract(s / 9.0)) : smoothstep(3.5, 7.5, dn);
    float core = aa(abs(x) - mix(1.25, 2.1, uLit)) * gap * ends;
    float caseA = aa(abs(x) - mix(2.8, 3.8, uLit)) * (uDash > 0.5 ? gap : smoothstep(2.0, 6.0, dn)) * ends * 0.65;
    vec3 threadCol = mix(uCol, uCol2, vUV.x);
    a = max(core, caseA);
    col = mix(ind, threadCol, clamp(core / max(a, 0.0001), 0.0, 1.0));
  } else if (uKind < 1.5) {                // 星：深靛底圆章 + 金边 + 四芒星（亮星底转识别色、内星转深靛；uv −1..1，方块半边 26 px）
    vec2 p = vUV * 26.0 / mix(1.0, 1.38, uPop);
    float r = length(p);
    vec3 rimCol = uCol2;
    float disc = aa(r - 14.8);
    float rim = aa(abs(r - 14.5) - 1.15);
    float rr = mix(8.5, 11.0, uLit);
    float st = aa((min(abs(p.x) / rr + abs(p.y) / (rr * 0.26), abs(p.x) / (rr * 0.26) + abs(p.y) / rr) - 1.0) * 7.0);
    float edgeFade = smoothstep(26.0, 15.0, r);
    float glw = (exp(-r / mix(7.0, 12.0, uLit)) * mix(0.22, 0.52, uLit) + uPop * exp(-r / 12.0) * 0.72) * edgeFade;
    vec3 discFill = uLit > 0.5 ? uCol : ind;
    vec3 starFill = uLit > 0.5 ? ind : rimCol;
    vec3 glowCol = uLit > 0.5 ? uCol : rimCol;
    float bodyA = max(disc, rim);
    a = max(bodyA, glw);
    vec3 innerCol = mix(discFill, starFill, st);
    vec3 medCol = mix(innerCol, rimCol, rim);
    col = mix(glowCol, medCol, smoothstep(0.0, 0.35, bodyA));
  } else if (uKind < 2.5) {                // 预览环 / 封位环：圆章外侧虚线环（半径 20.5 px）
    vec2 p = vUV * 26.0; float r = length(p);
    float seg = step(0.45, fract(atan(p.y, p.x) / 6.2831853 * 12.0));
    a = aa(abs(r - 20.5) - 1.05) * seg;
  } else {                                 // 合体技：整盘光晕（uv −1..1）
    float r = length(vUV);
    a = exp(-r * 2.2) * (1.0 - smoothstep(0.7, 1.0, r));
    col = mix(uCol, vec3(1.0), 0.35);
  }
  a *= uA;
  vec3 L = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec4 P = uPL[i]; if (P.w <= 0.0) continue; vec2 d = (vPos - P.xy) / P.z; L += uPLC[i].rgb * P.w * exp(-dot(d, d) * 2.2); }
  col += L * 0.3;
  o = vec4(col * a, a);
}`;

/** 二次缓动（显示用）。 */
const easeOut = (u) => 1 - (1 - u) * (1 - u);

export function createBoardLayer(gs, opts) {
  const now = (opts && opts.now) || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const buf = new Float32Array(MAXQ * 4 * STRIDE);
  let gl = null, prog = null, U = null, vao = null, vbo = null, dirty = true, disposed = false;
  let geo = null, items = [], pv = null, vcount = 0;
  const pops = new Map();        // 星下标 → t0
  let flashes = [];              // [{shape, t0, cols}]
  let burstT = -1e9, burstC = null;

  function ensure(g) {
    if (gl === g && prog) return true;
    gl = g;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('const_board: ' + gl.getShaderInfoLog(s)); return s; };
    const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('const_board link: ' + gl.getProgramInfoLog(prog));
    gl.deleteShader(vs); gl.deleteShader(fs);
    U = {};
    for (const k of ['uMap', 'uRes', 'uKind', 'uLen', 'uA', 'uPop', 'uLit', 'uDash', 'uCol', 'uCol2', 'uPL', 'uPLC']) U[k] = gl.getUniformLocation(prog, k);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE * 4, 8);
    gl.bindVertexArray(null);
    dirty = true;
    return true;
  }

  function quadAt(q, x, y, h) {
    let o = q * 4 * STRIDE;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { buf[o++] = x + a * h; buf[o++] = y + b * h; buf[o++] = a; buf[o++] = b; }
  }
  function edgeAt(q, A, B) {
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L * 6, ny = dx / L * 6;
    let o = q * 4 * STRIDE;
    const P = [[A.x + nx, A.y + ny, 0, 1], [A.x - nx, A.y - ny, 0, -1], [B.x + nx, B.y + ny, 1, 1], [B.x - nx, B.y - ny, 1, -1]];
    for (const v of P) { buf[o++] = v[0]; buf[o++] = v[1]; buf[o++] = v[2]; buf[o++] = v[3]; }
    return L;
  }
  /** 重建几何：边在下、星在上；另留一块整盘光晕。 */
  function rebuild() {
    items = [];
    let q = 0;
    if (!geo) { vcount = 0; dirty = true; return; }
    for (const e of geo.edges) { if (q >= MAXQ - 2) break; const A = geo.stars[e.a], B = geo.stars[e.b]; items.push({ k: 0, q, e, len: edgeAt(q, A, B) }); q++; }
    geo.stars.forEach((s, i) => { if (q < MAXQ - 2) { quadAt(q, s.x, s.y, 26); items.push({ k: 1, q, i }); q++; } });
    geo.stars.forEach((s, i) => { if (q < MAXQ - 1) { quadAt(q, s.x, s.y, 26); items.push({ k: 2, q, i }); q++; } });
    const c = geo.center || { x: 0, y: 0, r: 200 };
    quadAt(q, c.x, c.y, c.r * 1.4); items.push({ k: 3, q }); q++;
    vcount = q * 4; dirty = true;
  }

  const live = (t) => {
    for (const [i, t0] of pops) if (t - t0 >= 260) pops.delete(i);
    flashes = flashes.filter((f) => t - f.t0 < MO.t5);
    return pops.size > 0 || flashes.length > 0 || t - burstT < 900;
  };

  const LYR = {
    id: 'constBoard', scenes: ['battle'], order: 'over',
    wantFps() { return 0; },
    busy() { return live(now()); },
    restored() { gl = null; prog = null; },
    draw(pass) {
      if (disposed || !geo || !items.length) return;
      const g = pass.gl; if (!g) return;
      if (!ensure(g)) return;
      const t = now();
      live(t);
      gl.useProgram(prog); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (dirty) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, vcount * STRIDE); dirty = false; }
      const V = pass.view, o0 = pass.toDev(0, 0, P0), o1 = pass.toDev(1, 0, P1);
      gl.uniform4f(U.uMap, o0.x, o0.y, o1.x - o0.x, 0); gl.uniform2f(U.uRes, V.cw, V.ch);
      gl.uniform4fv(U.uPL, pass.lights.pos); gl.uniform4fv(U.uPLC, pass.lights.col);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖）
      const C = geo.cols, colOf = (pid) => (pid ? C[pid] : C.dim);
      const flashOf = (shape) => { let m = 0; for (const f of flashes) if (f.shape === shape) m = Math.max(m, 1 - (t - f.t0) / MO.t5); return m; };
      const starFlash = (i) => { let m = 0; for (const f of flashes) if (geo.shapes[f.shape] && geo.shapes[f.shape].includes(i)) m = Math.max(m, 1 - (t - f.t0) / MO.t5); return m; };
      const bu = (t - burstT) / 900;
      for (const it of items) {
        if (it.k === 0) {
          const e = it.e, A = geo.stars[e.a], B = geo.stars[e.b];
          if (A.hidden || B.hidden) continue;   // 暗星盘：连到没显形星位的边不画
          const both = !!(A.lit && B.lit), fl = flashOf(e.shape);
          const pvOn = pv && pv.forms.includes(e.shape);
          gl.uniform1f(U.uKind, 0); gl.uniform1f(U.uLen, it.len);
          gl.uniform1f(U.uLit, both || fl > 0 ? 1 : 0); gl.uniform1f(U.uDash, pvOn ? 1 : 0); gl.uniform1f(U.uPop, 0);
          gl.uniform3fv(U.uCol, fl > 0 || pvOn ? C.gold : colOf(A.lit)); gl.uniform3fv(U.uCol2, fl > 0 || pvOn ? C.gold : colOf(B.lit));
          gl.uniform1f(U.uA, Math.max(both ? 0.9 : A.lit || B.lit ? 0.55 : 0.38, fl, pvOn ? 0.9 : 0));
          gl.drawArrays(gl.TRIANGLE_STRIP, it.q * 4, 4);
        } else if (it.k === 1) {
          if (geo.stars[it.i].hidden) continue;
          const s = geo.stars[it.i], p0 = pops.get(it.i), pop = p0 != null ? 1 - easeOut(Math.min(1, (t - p0) / 260)) : 0, fl = starFlash(it.i);
          gl.uniform1f(U.uKind, 1); gl.uniform1f(U.uLit, s.lit || fl > 0 ? 1 : 0); gl.uniform1f(U.uPop, Math.max(pop, fl * 0.6));
          gl.uniform3fv(U.uCol, fl > 0 && !s.lit ? C.gold : colOf(s.lit));
          gl.uniform3fv(U.uCol2, s.blocked && C.blk ? C.blk : C.gold);
          gl.uniform1f(U.uA, s.blocked ? 0.55 : s.lit ? 1 : 0.92 + fl * 0.08);
          gl.drawArrays(gl.TRIANGLE_STRIP, it.q * 4, 4);
          if (s.blocked && C.blk) {   // 被占位（孢子）：一圈虚线环压在星外
            gl.uniform1f(U.uKind, 2); gl.uniform3fv(U.uCol, C.blk); gl.uniform1f(U.uA, 0.9);
            gl.drawArrays(gl.TRIANGLE_STRIP, it.q * 4, 4);
          }
        } else if (it.k === 2) {
          if (!pv || !pv.slots.includes(it.i)) continue;
          gl.uniform1f(U.uKind, 2); gl.uniform3fv(U.uCol, pv.col); gl.uniform1f(U.uA, 0.95);
          gl.drawArrays(gl.TRIANGLE_STRIP, it.q * 4, 4);
        } else if (bu >= 0 && bu < 1) {
          gl.uniform1f(U.uKind, 3); gl.uniform3fv(U.uCol, burstC || C.gold); gl.uniform1f(U.uA, Math.sin(bu * Math.PI) * 0.85);
          gl.drawArrays(gl.TRIANGLE_STRIP, it.q * 4, 4);
        }
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(null);
    },
  };
  const P0 = { x: 0, y: 0 }, P1 = { x: 0, y: 0 };
  const off = gs && gs.addLayer ? gs.addLayer(LYR) : null;
  const kick = () => { if (gs && gs.kick) gs.kick(); };

  return {
    layer: LYR,
    set(next) { geo = next || null; rebuild(); kick(); },
    preview(p) { pv = p || null; kick(); },
    pop(i) { pops.set(i, now()); kick(); },
    flash(shape) { flashes.push({ shape, t0: now() }); kick(); },
    burst(col) { burstT = now(); burstC = col || null; kick(); },
    stats() { return { stars: geo ? geo.stars.length : 0, edges: geo ? geo.edges.length : 0, pops: pops.size, flashes: flashes.length, preview: pv ? pv.slots.slice() : [] }; },
    destroy() {
      disposed = true;
      if (typeof off === 'function') off();
      else if (gs && gs.removeLayer) gs.removeLayer(LYR);
      if (gl && prog) { try { gl.deleteProgram(prog); gl.deleteBuffer(vbo); gl.deleteVertexArray(vao); } catch (e) { /* 上下文已丢 */ } }
      prog = null; geo = null; items = [];
    },
  };
}
