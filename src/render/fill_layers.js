/* 战斗"空"的填充（页面落地 v1，美术策划 2026-11-21；样张 doc/twin-spire/ui/页面重设计_v2「战斗填充」，制作人 2026-11-21 暂定 ① + ③ 粒子，② 只在"高"画质档）。
 * 三个世界层（都只在 battle 场景；① 台面与浮岩在 FS_ENV 里，不在这里）：
 *   fill-particles  （order 'over'）③ 的环境粒子：随幕（第一幕草籽 / 第二幕灯烬 / 第三幕海雪 / 终幕淡金微粒）+ 共享淡金微粒，≤ 32 个四边形一次实例化画完；
 *                    位置 = 时间的纯函数（定格 / 截图可复现、零分配）；凝视线 / 意图牌所在的中带（x 300–1350、y 280–470）α ×0.35。星形留给星痕：只用圆点 / 短线。
 *   fill2-under     （order 'under'，只在 high 档）② 的中景卷入碎片：左右虫洞壁各一座浮空草岛（雾瀑、下缘化星屑）+ 上方一段艾瑟拉星舟残片；只在三个剪裁区里跑。
 *   fill2-over      （order 'over'，只在 high 档）② 的前景：两个下角的虚化碎岩 + 星丝散景；只在两个下角剪裁区里跑。
 * 规则：不进凝视线区铺"线"（同"地图背景禁线"原则）；帧里不建 GPU 资源（程序首帧编译一次，上下文恢复后重建）；不常驻循环（跟舞台的帧走）。
 * 接口：attachFillLayers(gs) → 返回 detach()。stage.js 在建舞台时调一次。 */
import { actRig, actKey, parseColor } from './palette.js';
import { PALETTE } from './palette_data.js';

const VS_PART = `#version 300 es
uniform vec4 uP[32];
uniform vec4 uC[32];
uniform vec3 uXf;      // 设计 → 画布像素：ox, oy, kpx（含震屏前的口径）
uniform vec2 uRes;
out vec2 vQ; out vec4 vC;
void main(){
  int i = gl_InstanceID; vec4 P = uP[i]; vec4 C = uC[i];
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1))*2.0 - 1.0;
  float len = C.a < 0.0 ? 2.8 : 1.0;
  vec2 dir = vec2(cos(P.w), sin(P.w)); vec2 nrm = vec2(-dir.y, dir.x);
  vec2 pos = P.xy + (dir*c.x*len + nrm*c.y)*P.z*2.0;
  vec2 dev = uXf.xy + pos*uXf.z;
  vQ = c; vC = vec4(C.rgb, abs(C.a));
  gl_Position = vec4(dev.x/uRes.x*2.0 - 1.0, 1.0 - dev.y/uRes.y*2.0, 0.0, 1.0);
}`;
const FS_PART = `#version 300 es
precision mediump float;
in vec2 vQ; in vec4 vC; out vec4 fragColor;
void main(){ float a = exp(-dot(vQ, vQ)*3.2)*vC.a; fragColor = vec4(vC.rgb*a, a); }`;

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;
const HEAD2 = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec3 uXf; uniform float uT;
uniform sampler2D uNoise;
uniform vec3 cAccent, cShadow, cGround, cGroundDk, cInner, cSkyTop, cSkyLow, cThread, cDeep, cMain, cHand;
out vec4 fragColor;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nG(vec2 uv){ return texture(uNoise, uv).g; }
vec2 dp(){ return (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uXf.xy) / uXf.z; }
`;
/* ② 中景：浮空草岛 + 星舟残片（预乘 α 输出，叠在环境之上、演员之下） */
const FS_FILL2_UNDER = HEAD2 + `
vec4 islet(vec2 p, vec2 o, float s, float ph, float side){
  o += vec2(4.0*sin(uT*0.11 + ph), 3.0*sin(uT*0.37 + ph));
  vec2 r = (p - o)/(vec2(78.0, 22.0)*s);
  if (abs(r.x) > 1.6 || r.y < -1.6 || r.y > 7.0) return vec4(0.0);
  float cap = smoothstep(1.04, 0.94, length(r));
  float depth = max(r.y, 0.0)/5.2;
  float wid = (1.0 - depth)*(0.9 + 0.25*(nG(vec2(r.y*0.7 + ph, ph*0.3)) - 0.5));
  float root = smoothstep(0.04, -0.04, abs(r.x + 0.12*sin(r.y*1.3 + ph)) - wid)*step(0.0, r.y)*step(depth, 1.0);
  root *= 1.0 - smoothstep(0.45, 1.0, depth)*smoothstep(0.3, 0.7, hash(floor(p/2.0) + ph));
  vec3 rock = mix(mix(cAccent, cShadow, 0.55), mix(cAccent, cShadow, 0.25), smoothstep(0.6, -0.6, r.x));
  vec3 grass = mix(cGroundDk, cGround, smoothstep(0.8, -0.6, r.x + r.y));
  vec3 col = mix(rock, grass, cap*step(r.y, 0.25));
  col = mix(col, mix(cInner, cSkyTop, 0.35), smoothstep(-0.2, 1.4, r.x*side)*0.55);   // 朝壁一侧渗进穹壁色
  float m = max(cap, root)*0.82;
  float wx = (p.x - (o.x - side*40.0*s))/(12.0*s);
  float fall = exp(-wx*wx)*smoothstep(0.0, 0.6, r.y)*smoothstep(7.0, 2.0, r.y)*0.22*(1.0 - m);   // 雾瀑：宽而软的面
  return vec4(col*m + mix(cSkyLow, cThread, 0.4)*fall, m + fall);
}
vec4 hull(vec2 p, vec2 o){
  o += vec2(3.0*sin(uT*0.09), 2.5*sin(uT*0.31 + 1.0));
  float a = -0.30; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = R*(p - o);
  if (abs(q.x) > 50.0 || abs(q.y) > 30.0) return vec4(0.0);
  float tear = 30.0 + 7.0*(nG(vec2(q.y*0.12, 3.1)) - 0.5)*2.0;
  float rad = 11.0 - 2.0*smoothstep(-30.0, -40.0, q.x);
  float body = smoothstep(rad + 1.0, rad - 1.0, abs(q.y))*smoothstep(-41.0, -39.0, q.x)*smoothstep(tear + 1.0, tear - 1.0, q.x);
  float m = body*(1.0 - smoothstep(2.0, 11.0, q.y)*smoothstep(0.35, 0.7, hash(floor(p/2.0) + 3.3))*smoothstep(tear - 14.0, tear, q.x))*0.85;
  vec3 col = mix(vec3(0.53, 0.49, 0.43), cShadow, 0.30)*(0.78 + 0.34*smoothstep(rad, -rad, q.y));
  col = mix(col, col*1.18, smoothstep(1.6, 0.6, abs(mod(q.x + 40.0, 22.0) - 11.0) - 8.4)*0.6);
  col = mix(col, mix(cDeep, cShadow, 0.4), smoothstep(2.2, 1.2, length(vec2(q.x + 18.0, q.y + 2.0)))*0.8);
  return vec4(col*m, m);
}
void main(){
  vec2 p = dp();
  vec4 a = islet(p, vec2(118.0, 232.0), 1.0, 0.0, -1.0);
  vec4 b = islet(p, vec2(1496.0, 196.0), 0.78, 2.1, 1.0);
  vec4 h = hull(p, vec2(860.0, 132.0));
  vec4 o = a + b*(1.0 - a.a); o = o + h*(1.0 - o.a);
  fragColor = o;
}`;
/* ② 前景：两个下角的虚化碎岩（L5，最近、最虚、最暗，左上缘吃一点隙口光）+ 星丝散景圆斑 */
const FS_FILL2_OVER = HEAD2 + `
float blob(vec2 p, vec2 c, vec2 r, float a, float soft){
  mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = R*(p - c)/r;
  float k = max(abs(q.x)*0.9 + abs(q.y)*0.45, abs(q.y)) + 0.16*(nG(q*0.35 + c*0.01) - 0.5);
  return smoothstep(1.0 + soft, 1.0 - soft, k);
}
void main(){
  vec2 p = dp();
  vec3 dark = mix(cShadow, cDeep, 0.55)*0.62;
  vec3 col = vec3(0.0); float a = 0.0;
  vec2 C[4]; vec2 RR[4]; float AN[4];
  C[0] = vec2(40.0, 712.0);   RR[0] = vec2(190.0, 92.0); AN[0] = -0.30;
  C[1] = vec2(250.0, 880.0);  RR[1] = vec2(110.0, 52.0); AN[1] = 0.20;
  C[2] = vec2(1575.0, 700.0); RR[2] = vec2(200.0, 96.0); AN[2] = 0.28;
  C[3] = vec2(1350.0, 884.0); RR[3] = vec2(100.0, 48.0); AN[3] = -0.15;
  for (int i = 0; i < 4; i++){
    float b = blob(p, C[i], RR[i], AN[i], 0.20);
    if (b <= 0.0) continue;
    float rim = blob(p + vec2(9.0, 11.0), C[i], RR[i], AN[i], 0.20);
    vec3 rc = dark*(1.0 + 0.30*smoothstep(900.0, 680.0, p.y)) + mix(cSkyLow, cMain, 0.5)*0.22*max(b - rim, 0.0);
    col = col*(1.0 - b) + rc*b; a = a + b*(1.0 - a);
  }
  a *= 0.90; col *= 0.90;
  vec2 bk[5]; bk[0] = vec2(118.0, 600.0); bk[1] = vec2(214.0, 646.0); bk[2] = vec2(1476.0, 594.0); bk[3] = vec2(1392.0, 650.0); bk[4] = vec2(1530.0, 812.0);
  for (int i = 0; i < 5; i++){
    float fi = float(i);
    vec2 o = bk[i] + vec2(6.0*sin(uT*0.2 + fi*1.3), 4.0*sin(uT*0.27 + fi));
    float rr = 15.0 + 10.0*fract(fi*0.618);
    float dd = length(p - o)/rr;
    float ka = smoothstep(1.0, 0.86, dd)*(0.55 + 0.45*smoothstep(0.55, 0.95, dd))*(0.20 + 0.08*fract(fi*0.37));
    col = col*(1.0 - ka) + mix(cThread, cMain, 0.5)*ka; a = a + ka*(1.0 - a);
  }
  fragColor = vec4(col, a);
}`;

/* —— 粒子：随幕的一类 + 共享淡金微粒（位置 = 时间的纯函数）—— */
const hsh = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const avoid = (x, y) => (x > 300 && x < 1350 && y > 280 && y < 470 ? 0.35 : 1);
/** 第 act 幕的粒子表：[x, y, 半径, 朝向, [r,g,b], α（负 = 短线）]。 */
const KIND = { 1: 'seed', 2: 'ember', 3: 'snow', 4: 'mote' };
const XS = [120, 260, 540, 700, 980, 1180, 1400, 1520], YS = [140, 300, 90, 180, 120, 210, 300, 150];
/** 粒子直接写进预分配的 P（x, y, 尺寸, 角度）/ C（r, g, b, α）：帧里零分配（世界层迁 GPU 收尾 2026-11-21：原来每帧新建 22 个数组）。返回粒子数（≤ 32）。 */
export function fillParticlesInto(t, act, cols, P, C) {
  const kind = KIND[act] || 'seed';
  let n = 0;
  const put = (x, y, s, r, c, a) => { const o = n * 4; P[o] = x; P[o + 1] = y; P[o + 2] = s; P[o + 3] = r; C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2]; C[o + 3] = a; n++; };
  for (let i = 0; i < 14; i++) {
    if (kind === 'snow') {        // 海雪：从穹顶缓慢落下，微微横飘（圆点）
      const per = 16 + 8 * hsh(i), ph = (t / per + hsh(i + 9)) % 1;
      const x = 80 + hsh(i + 3) * 1440 + 30 * Math.sin(t * 0.4 + i), y = -20 + ph * 700;
      put(x, y, 2.2 + 1.2 * hsh(i + 5), 0, cols.thread, 0.6 * Math.sin(Math.PI * ph) * avoid(x, y));
    } else {                      // 草籽 / 灯烬 / 微粒：从右下往左上（隙口）漂（短线）
      const per = 14 + 8 * hsh(i), ph = (t / per + hsh(i + 9)) % 1;
      const x = 1640 - ph * 1700, y = 640 - ph * 520 + 60 * Math.sin(t * 0.6 + i * 2.1) + (hsh(i + 3) - 0.5) * 300;
      const c = kind === 'ember' ? cols.accent : kind === 'mote' ? cols.gold : cols.seed;
      const a = Math.min(0.85, 0.77 * Math.sin(Math.PI * ph)) * avoid(x, y);
      put(x, y, 2.6 + 0.9 * hsh(i + 5), Math.atan2(-0.31, -1) + 0.25 * Math.sin(t + i), c, kind === 'ember' ? a : -a);
    }
  }
  for (let i = 0; i < 8; i++) {   // 共享淡金微粒：穹顶与两侧壁，慢闪
    const tw = 0.5 + 0.5 * Math.sin(t * (0.7 + 0.3 * hsh(i + 20)) + i * 1.7);
    put(XS[i] + 8 * Math.sin(t * 0.2 + i), YS[i] + 6 * Math.sin(t * 0.17 + i * 2), 3.0, 0, cols.gold, 0.75 * tw * avoid(XS[i], YS[i]));
  }
  return Math.min(n, 32);
}
/** 同上，返回数组（小样 / 单测用；游戏帧里用 fillParticlesInto）。 */
export function fillParticles(t, act, cols) {
  const P = new Float32Array(128), C = new Float32Array(128), n = fillParticlesInto(t, act, cols, P, C), out = [];
  for (let i = 0; i < n; i++) { const o = i * 4; out.push([P[o], P[o + 1], P[o + 2], P[o + 3], [C[o], C[o + 1], C[o + 2]], C[o + 3]]); }
  return out;
}

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('填充着色器链接失败：' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

/**
 * @param gs 全局舞台（stage.js 的 api）。noiseTex()：取共享噪声贴图（给 ② 的噪声边）。
 */
export function attachFillLayers(gs, o) {
  const noise = (o && o.noiseTex) || (() => null);
  let prog = null, glRef = null, t = 0, colKey = '', cols = null;
  const P = new Float32Array(128), C = new Float32Array(128), TMP = { x: 0, y: 0 };
  /** 舞台 restored() 两种情况都会调：上下文真恢复（旧程序失效）/ 第一次建演员渲染器（程序好好的）。只在前者重建。 */
  function lostProg() { if (prog && glRef && !glRef.isProgram(prog.part.p)) prog = null; }
  function ensure(gl) {
    if (prog && glRef === gl) return prog;
    glRef = gl;
    prog = { part: compile(gl, VS_PART, FS_PART), under: compile(gl, VS_FULL, FS_FILL2_UNDER), over: compile(gl, VS_FULL, FS_FILL2_OVER) };
    colKey = '';
    return prog;
  }
  function palette(gl) {
    const k = actKey(gs.params.act);
    if (colKey === k) return;
    colKey = k;
    const rig = actRig(k), pal = PALETTE.acts[k].pal, G = PALETTE.global, env = rig.env;
    cols = { thread: env.cThread, gold: env.cGold, accent: env.cAccent, seed: [0.97, 0.95, 0.88] };
    const set = { cAccent: env.cAccent, cShadow: env.cShadow, cGround: parseColor(pal.ground), cGroundDk: parseColor(pal.groundDark), cInner: env.cInner, cSkyTop: env.cSkyTop,
      cSkyLow: env.cSkyLow, cThread: env.cThread, cDeep: env.cDeep, cMain: env.cMain, cHand: parseColor(pal.hand) || env.cShadow };
    for (const q of [prog.under, prog.over]) { gl.useProgram(q.p); for (const n in set) if (q.u[n]) gl.uniform3fv(q.u[n], set[n]); }
    void G;
  }
  function xf(pass) { pass.toDev(0, 0, TMP); const ox = TMP.x, oy = TMP.y; pass.toDev(1, 0, TMP); return [ox, oy, TMP.x - ox]; }
  function fullPass(pass, q, rects) {
    const gl = pass.gl, X = xf(pass), cw = pass.view.cw, ch = pass.view.ch;
    gl.useProgram(q.p);
    gl.uniform2f(q.u.uRes, cw, ch); gl.uniform3f(q.u.uXf, X[0], X[1], X[2]); gl.uniform1f(q.u.uT, t);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noise()); if (q.u.uNoise) gl.uniform1i(q.u.uNoise, 0);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖，后期据此保护人物）
    gl.enable(gl.SCISSOR_TEST);
    for (const r of rects) {
      const x0 = Math.max(0, Math.floor(X[0] + r[0] * X[2])), y0 = Math.max(0, Math.floor(X[1] + r[1] * X[2]));
      const w = Math.ceil(r[2] * X[2]), h = Math.ceil(r[3] * X[2]);
      gl.scissor(x0, Math.max(0, ch - y0 - h), w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
  }
  const high = () => gs.quality === 'high';
  const layers = [
    {
      id: 'fill-particles', scenes: ['battle'], order: 'over',
      prewarm(gl) { ensure(gl); },   // 舞台着色器就绪时先编（第一场战斗首帧不再同步编译三个填充程序）
      update(dt) { if (!gs.still) t += dt; },
      draw(pass) {
        const gl = pass.gl; if (!gl || gs.params.fill3 === 0 || gs.look === 'v2') return;   // 战场精修 v2 有自己的粒子（stage_look2.js）
        const q = ensure(gl).part; palette(gl);
        const n = fillParticlesInto(t, +actKey(gs.params.act), cols, P, C);   // 写进预分配的 P / C，帧里零分配
        const X = xf(pass);
        gl.useProgram(q.p);
        gl.uniform4fv(q.u.uP, P.subarray(0, n * 4)); gl.uniform4fv(q.u.uC, C.subarray(0, n * 4));
        gl.uniform3f(q.u.uXf, X[0], X[1], X[2]); gl.uniform2f(q.u.uRes, pass.view.cw, pass.view.ch);
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
      },
      restored: lostProg,
    },
    {
      id: 'fill2-under', scenes: ['battle'], order: 'under',
      draw(pass) { if (!high() || !pass.gl || gs.look === 'v2') return; ensure(pass.gl); palette(pass.gl); fullPass(pass, prog.under, [[20, 180, 230, 260], [1390, 130, 210, 240], [790, 80, 150, 110]]); },
      restored: lostProg,
    },
    {
      id: 'fill2-over', scenes: ['battle'], order: 'over',
      draw(pass) { if (!high() || !pass.gl || gs.look === 'v2') return; ensure(pass.gl); palette(pass.gl); fullPass(pass, prog.over, [[0, 540, 420, 360], [1180, 540, 420, 360]]); },
      restored: lostProg,
    },
  ];
  const offs = layers.map((L) => gs.addLayer(L));
  return () => offs.forEach((f) => f());
}
