/* fx2 · 着色器 v3（特效精修「A 精修」，小样阶段 2026-11-23；doc/twin-spire/art/特效精修_v3/）。
 * 游戏缺省 look 为 v3，本文件即常用着色程序。显式 vfx.look === 'v2' 时不编译、不使用，仍走 shaders.js，输出逐像素是旧观感。
 * v3 的精灵 / 条带程序是 v2 的超集：没带 v3 标志位的实例（星痕、状态附着、别的牌的 v2 母题）算出来和 v2 一样；带标志位的多四样东西——
 *   FLOW   形内流动：渐变映射改成"平滑渐变 + 一道硬阶"（冷段 / 热段各自连续过渡，中间一道硬边），不再是三块平涂；
 *   RADIAL 噪声走极坐标往外流（爆团、冲击星、花心）；不带时沿形状的 +x 流（刃、弹头、条带沿弧长）；
 *   RIM    受光边：贴着剪影内侧一线——朝左上的一侧提亮、朝右下的一侧压暗（距离场的屏幕梯度当法线），代替粗描边读出体积；
 *   EMIT / EMIT2 自发光档：第二遍只把"热"的部分画进 1/4 分辨率的发光缓冲，模糊后叠回场景（只有特效发光，场景本身不参与）。
 * 新的解析形（不占图集）：glow 柔光斑（地面光斑 / 光晕）、flame 程序火舌（泪滴轮廓 × 往尖端滚的噪声，每帧都在动）。
 * 泛光三件：BL_VS 全屏三角、BLUR_FS 9 抽头高斯（5 次线性采样）、COMP_FS 合成（先按发光强度把底压暗一点再加：亮底上不洗白，坑_特效 VX1 / VX18）。
 */
import { RAMP_ROWS, SPREAD_U } from './atlas.js';
import { F, STRIP_PAD } from './shaders.js';

export const F3 = Object.freeze({ FLOW: 256, RIM: 512, EMIT: 1024, EMIT2: 2048, RADIAL: 4096 });
export const EMIT_MASK = F3.EMIT | F3.EMIT2;
/** v3 的解析形格号（接在 shaders.js ANALYTIC 的 100–102 之后）：glow 柔光斑 / flame 程序火舌 / iceCrystal 多面冰棱柱 / iceBlock 多面通透冰封壳。 */
export const ANALYTIC3 = Object.freeze({ glow: 103, flame: 104, iceCrystal: 105, iceBlock: 106 });

const SHADE3 = `
uniform sampler2D uAtlas, uNoise, uRamp;
uniform vec3 uAmb;
uniform float uKpx, uEmit;
vec3 rampC(float row, float x){ return texture(uRamp, vec2(clamp(x, 0.004, 0.996), (row + 0.5)/${RAMP_ROWS}.0)).rgb; }
bool has(int fl, int b){ return (fl & b) != 0; }
vec3 unpackRGB(float p){ float r = floor(p/65536.0); float g = floor((p - r*65536.0)/256.0); float b = p - r*65536.0 - g*256.0; return vec3(r, g, b)/255.0; }
float emitLv(int fl){ return (has(fl, ${F3.EMIT}) ? 0.55 : 0.0) + (has(fl, ${F3.EMIT2}) ? 0.95 : 0.0); }
vec4 shade(float sd, float heat, float eo, float det, float n, vec4 P1, vec4 P2, vec2 rows, int fl, vec3 tint, vec3 tint2, float lit){
  float e = P1.x;
  bool soft = has(fl, ${F.SOFT});
  float ek = soft ? 34.0 : 120.0;
  float ef = mix(eo, n, soft ? 0.55 : 0.4);
  float dE = e > 0.001 ? (ef - e) * ek * uKpx : 1e4;
  float sdE = min(sd, dE);
  float aa = max(fwidth(sdE), 0.35) * (soft ? 1.6 : 0.85) + (soft ? 1.2*uKpx : 0.0);
  float body = smoothstep(-aa, aa, sdE);
  float outl = P1.z > 0.0 ? smoothstep(-aa, aa, sdE + P1.z) : 0.0;
  float core = P1.w > 0.0 ? smoothstep(-aa, aa, sdE - P1.w) * smoothstep(0.5, 0.78, heat) : 0.0;   // v2 实例照旧；FLOW 的亮芯在算完 x 之后改按「带噪声的热度」取（下面）
  float eb = (e > 0.001 && P1.y > 0.0) ? body * (1.0 - smoothstep(0.0, P1.y, dE)) * step(dE, sd + 0.5) : 0.0;
  float x = clamp(heat*P2.y + P2.x + (n - 0.5)*P2.z, 0.0, 1.0);
  float xr = x;
  bool flow = has(fl, ${F3.FLOW});
  if (flow) {                                               // 平滑渐变 + 一道硬阶：冷段 .30–.46、热段 .60–.96
    float bw = clamp(fwidth(x)*1.5, 0.008, 0.05);
    float band = smoothstep(0.5 - bw, 0.5 + bw, x);
    x = mix(0.27 + 0.46*x, 0.30 + 0.66*x, band);
    if (P1.w > 0.0) core = smoothstep(-aa, aa, sdE - P1.w) * smoothstep(0.7, 0.9, xr);   // 亮芯跟着流动的热度走（被噪声撕成一缕一缕，不是一块圆白）
  }
  else if (has(fl, ${F.CEL3})) { float q = min(floor(x*3.0), 2.0); x = 0.22 + (q + 0.5)/3.0*0.7; }
  else if (has(fl, ${F.CEL2})) { x = x < 0.5 ? 0.38 : 0.72; }
  else x = 0.18 + x*0.74;
  vec3 cBody, cBack, cCore, cEdge;
  if (has(fl, ${F.TINT})) {
    cBody = tint * (0.62 + 0.38*x/0.92); cCore = tint2; cBack = tint * 0.42; cEdge = tint2;
  } else {
    cBody = rampC(rows.x, x); cBack = rampC(rows.x, 0.0); cCore = rampC(rows.x, 1.0); cEdge = rampC(rows.y, 0.9);
  }
  if (has(fl, ${F.DETDARK})) cBody *= 1.0 - det*0.32; else cBody = mix(cBody, cCore, det*0.5);
  if (has(fl, ${F3.RIM})) {                                   // 受光边：外法线 · 左上光（片元坐标 y 向上）
    vec2 g = vec2(dFdx(sd), dFdy(sd)); float gl = length(g);
    float side = gl > 1e-4 ? dot(-g/gl, vec2(-0.6, 0.8)) : 0.0;
    float rw = max(2.4*uKpx, 1.3);
    float rimIn = 1.0 - smoothstep(rw*0.6, rw*1.6, sdE);
    cBody = mix(cBody, rampC(rows.x, 0.95), rimIn * smoothstep(0.05, 0.7, side) * 0.9);
    cBody = mix(cBody, rampC(rows.x, 0.22), rimIn * smoothstep(-0.05, -0.7, side) * 0.6);
  }
  vec4 o = vec4(cBack, 1.0) * outl;
  o = o*(1.0 - body) + vec4(cBody, 1.0)*body;
  o = o*(1.0 - core) + vec4(cCore, 1.0)*core;
  o = o*(1.0 - eb) + vec4(cEdge, 1.0)*eb;
  if (uEmit > 0.5) {                                          // 发光遍：只出"热"的部分（主体的热段 + 亮芯 + 侵蚀亮边），颜色取这一行的饱和中段
    float em = (body * smoothstep(0.36, 0.8, xr) * 0.85 + core * 0.6 + eb * 0.5) * emitLv(fl);
    vec3 ce = has(fl, ${F.TINT}) ? tint : mix(rampC(rows.x, 0.62), rampC(rows.x, 0.88), smoothstep(0.55, 1.0, xr));
    return vec4(ce * em, em);
  }
  if (has(fl, ${F.BACKSOFT})) { float h = exp(-max(-sd, 0.0)/(10.0*uKpx)) * (1.0 - body) * 0.42; o = o + vec4(cBack, 1.0)*h*(1.0 - o.a); }
  float addK = P2.w + core*0.25 + eb*0.3;
  if (has(fl, ${F.GLOW})) { float g = exp(-max(-sdE, 0.0)/(12.0*uKpx)) * (1.0 - body) * 0.42; o.rgb += (has(fl, ${F.TINT}) ? tint : rampC(rows.x, 0.66))*g; o.a += g*0.35; }
  o.rgb *= mix(vec3(1.0), uAmb, lit);
  return vec4(o.rgb, o.a * (1.0 - clamp(addK, 0.0, 1.0)));
}`;

/* ───────── 精灵（顶点程序沿用 shaders.js 的 SP_VS） ───────── */
export const SP3_FS = `#version 300 es
precision highp float;
in vec2 vQ; in float vHalf; flat in vec4 vCell;
flat in vec4 vB; in vec4 vC; flat in vec4 vD; flat in vec4 vE; flat in vec4 vF; flat in vec4 vG;
out vec4 fragColor;
${SHADE3}
void main(){
  float cell = vB.y; int fl = int(vB.w + 0.5);
  if (uEmit > 0.5 && (fl & ${EMIT_MASK}) == 0) { fragColor = vec4(0.0); return; }
  float t = vF.x, seed = vF.y, ns = vF.z, sc = vF.w;
  float rr = vB.z;
  vec2 rows = vec2(mod(rr, ${RAMP_ROWS}.0), floor(rr/${RAMP_ROWS}.0));
  if (cell > 102.5 && cell < 103.5) {                  // GLOW：柔光斑（高斯，r ≥ 0.96 恒 0）；heatOff 挪色、add 定加法量
    float r0 = length(vQ);
    float g = exp(-r0*r0*2.2) * smoothstep(0.96, 0.5, r0);   // 四边形半宽 = 1.4 × 看得见的半径（原来 2 ×：同样的衰减，填充面积减半）
    vec3 col = rampC(rows.x, clamp(0.42 + vE.x + 0.24*g, 0.0, 1.0)) * vC.rgb;   // 边缘偏焰尖色、中心到中段色：亮底上是一片有饱和度的暖光，不往白里洗
    float a = g * vC.a;
    if (uEmit > 0.5) { fragColor = vec4(col * a * emitLv(fl), 0.0); return; }
    fragColor = vec4(col * a, a * (1.0 - clamp(vE.w, 0.0, 1.0)));
    return;
  }
  vec2 q = vQ;
  float n;
  if (has(fl, ${F3.RADIAL})) {                             // 极坐标噪声：往外流（角向整数圈，接缝无痕；固定 lod 免得接缝处取到最糊的一级）
    float ang = atan(vQ.y, vQ.x)/6.2831853, rad = length(vQ);
    float n1 = textureLod(uNoise, vec2(rad*0.55*ns - t*sc + seed, ang*2.0 + seed*1.37), 0.0).r;
    float n2 = textureLod(uNoise, vec2(rad*0.3*ns - t*sc*0.6 + 0.37, ang*1.0 + seed), 0.0).r;
    n = clamp(n1*n2*2.0, 0.0, 1.0);
  } else {
    vec2 nuv = vQ*0.35*ns + vec2(seed, seed*1.37);
    float n1 = texture(uNoise, nuv + vec2(-t*sc, 0.0)).r;
    float n2 = texture(uNoise, nuv*0.5 + vec2(-t*sc*0.63, t*0.11)).r;
    n = clamp(n1*n2*2.0, 0.0, 1.0);
  }
  if (vG.x > 0.0) {
    vec2 wv = vec2(texture(uNoise, vQ*0.5 + vec2(seed*3.1, -t*sc*0.8)).r, texture(uNoise, vQ*0.5 + vec2(0.47 + seed, -t*sc*0.8 + 0.31)).r) - 0.5;
    q += wv * vG.x * 2.0;
  }
  float r = length(q), sd, heat, eo, det = 0.0;
  if (cell < 99.5) {
    vec2 uv = vCell.xy + clamp(q*0.5 + 0.5, 0.004, 0.996) * vCell.zw;
    vec4 a = texture(uAtlas, uv);
    sd = (a.r - 0.5) * ${(2 * SPREAD_U).toFixed(3)} * vHalf; heat = a.g; eo = a.b; det = a.a;
  } else if (cell < 100.5) {
    sd = (0.62 - r) * vHalf; heat = 1.0 - r/0.62; eo = 1.0 - r;
  } else if (cell < 101.5) {
    float th = 0.035 * max(vG.y, 0.2);
    sd = (th - abs(r - 0.72)) * vHalf; heat = 0.55 + 0.45*(1.0 - abs(r - 0.72)/th);
    eo = fract(atan(q.y, q.x)/6.2831853 + 0.5)*0.6 + n*0.4;
  } else if (cell < 102.5) {
    vec2 p = q; float w = 0.2;
    float d = length(vec2(max(abs(p.x) - (0.78 - w), 0.0), p.y)) - w*(0.3 + 0.7*(p.x*0.5 + 0.5));
    sd = -d * vHalf; heat = p.x*0.5 + 0.5; eo = p.x*0.5 + 0.5;
  } else if (cell < 104.5) {                           // FLAME：程序火舌（尖朝 −y）。ty 0 根 → 1 尖；轮廓 = 泪滴 × 往尖端滚的噪声，尖端随噪声左右摆
    float ty = clamp((0.64 - vQ.y)/1.38, 0.0, 1.0);
    float na = texture(uNoise, vec2(vQ.x*0.22 + seed, vQ.y*0.26 + t*sc + seed*1.7)).r;
    float nb = texture(uNoise, vec2(vQ.x*0.6 + seed*2.3, vQ.y*0.55 + t*sc*1.7 + 0.21)).r;
    float sway = (na - 0.5) * 0.62 * ty;
    float w = 0.5 * pow(sin(3.14159*pow(ty, 0.46)), 0.85);
    w *= 0.72 + 0.56*nb;
    w -= ty * 0.2 * smoothstep(0.5, 0.78, nb);
    float ax = abs(vQ.x - sway);
    sd = (w - ax) * vHalf * 0.72;
    sd = min(sd, (0.64 - vQ.y) * vHalf);
    heat = clamp((1.0 - ty*1.05) * (1.0 - ax/max(w, 0.06)*0.55) + 0.12, 0.0, 1.0);
    eo = clamp(1.0 - ty*0.9, 0.0, 1.0);
    n = clamp(nb*1.2 - 0.1, 0.0, 1.0);
  } else if (cell < 105.5) {                           // ICE_CRYSTAL（105）：二次元切面冰晶棱柱（尖朝 −y、平底贴在 y = +0.66；纯多项式收尖避免 D3D/ANGLE 下 pow(0) 出 NaN）
    vec2 p = vQ;
    if (seed > 0.5) p.x = -p.x;
    float h = clamp((0.66 - p.y) / 1.40, 0.0, 1.0);
    float uL = clamp((h - 0.28) / 0.72, 0.0, 1.0), tL = 1.0 - uL;
    float uR = clamp((h - 0.40) / 0.60, 0.0, 1.0), tR = 1.0 - uR;
    float wL = mix(0.22 + 0.14*smoothstep(0.0, 0.30, h), 0.36*tL*(0.88 + 0.12*tL), smoothstep(0.22, 0.36, h));
    float wR = mix(0.20 + 0.12*smoothstep(0.0, 0.42, h), 0.32*tR*(0.84 + 0.16*tR), smoothstep(0.34, 0.48, h));
    float sdM = min(min(p.x + wL, wR - p.x) * 0.86, min(0.66 - p.y, p.y + 0.74));
    vec2 q2 = p - vec2(0.24, 0.34);
    vec2 sp2 = vec2(q2.x*0.936 + q2.y*0.352, -q2.x*0.352 + q2.y*0.936);
    float h2 = clamp((0.30 - sp2.y) / 0.72, 0.0, 1.0);
    float u2 = clamp((h2 - 0.22) / 0.78, 0.0, 1.0), t2 = 1.0 - u2;
    float w2 = 0.16 * t2 * (0.88 + 0.12*t2) * (0.75 + 0.25*smoothstep(0.0, 0.25, h2));
    float sdS = min((w2 - abs(sp2.x))*0.88, min(0.30 - sp2.y, sp2.y + 0.42));
    bool hasSide = fract(seed * 7.3) > 0.25;
    float sdN = hasSide ? max(sdM, sdS) : sdM;
    sdN = min(sdN, min(0.76 - abs(p.x), 0.76 - abs(p.y)));
    sd = sdN * vHalf;
    float inBody = smoothstep(-0.005, 0.025, sdN);
    float ridge = -0.03 + 0.06 * h;
    float fac = smoothstep(-0.02, 0.02, p.x - ridge);
    float sideK = (hasSide && sdS > sdM) ? 0.18 : 0.0;
    heat = clamp(mix(0.76 - 0.12*(1.0 - h), 0.26 + 0.24*h, fac) + 0.16*smoothstep(0.72, 1.0, h) - sideK, 0.05, 0.98);
    float rLine = (1.0 - smoothstep(0.008, 0.036, abs(p.x - ridge))) * smoothstep(0.06, 0.20, h);
    float glintBand = 1.0 - smoothstep(0.025, 0.065, abs((p.x*0.55 + p.y*0.68) + 0.08 - 0.05*sin(t*1.1 + seed*6.28)));
    float rimBev = (1.0 - smoothstep(0.0, 0.055, sdN)) * (1.0 - fac*0.5);
    det = clamp(max(max(rLine*0.9, glintBand*0.72), rimBev*0.65), 0.0, 1.0) * inBody;
    eo = clamp(0.86 - h*0.62 + n*0.22, 0.0, 1.0);
  } else {                                             // ICE_BLOCK（106）：二次元多面通透冰封棱罩（尖冠不对称晶体切面、绝无平顶横线、平底锚地 + 双斜向折光高光）
    vec2 p = vQ;
    if (seed > 0.5) p.x = -p.x;
    // 主晶柱：尖冠顶点 (-0.12, -0.70)，左右斜顶切面自然交汇成锐角晶冠，两侧向底略收并平切在 y = +0.66
    float p0 = 0.66 - p.y;
    float p1 = 0.56 + p.x*0.955 - (p.y - 0.06)*0.295;
    float p2 = 0.54 - p.x*0.960 - (p.y - 0.08)*0.280;
    float p3 = (p.x + 0.12)*0.764 + (p.y + 0.70)*0.646;
    float p4 = -(p.x + 0.12)*0.660 + (p.y + 0.70)*0.751;
    float sdA = min(p0, min(min(p1, p2), min(p3, p4)));
    // 右肩副晶尖：顶点 (+0.42, -0.46)，和主晶组成不对称二次元冰冠剪影
    float b0 = 0.65 - p.y;
    float b1 = (p.x - 0.14)*0.96 + (p.y - 0.08)*0.28;
    float b2 = 0.66 - p.x*0.94 - (p.y - 0.12)*0.34;
    float b3 = (p.x - 0.42)*0.80 + (p.y + 0.46)*0.60;
    float b4 = -(p.x - 0.42)*0.82 + (p.y + 0.46)*0.57;
    float sdB = min(b0, min(min(b1, b2), min(b3, b4)));
    float sdN = min(max(sdA, sdB), min(0.75 - abs(p.x), 0.75 - abs(p.y)));
    sd = sdN * vHalf;
    float inBody = smoothstep(-0.005, 0.025, sdN);
    float fL = smoothstep(-0.02, 0.02, p.x*0.84 - p.y*0.26 + 0.12);
    float fR = smoothstep(-0.02, 0.02, p.x*0.70 + p.y*0.44 - 0.14);
    float bev = (1.0 - smoothstep(0.015, 0.15, sdN)) * inBody;
    heat = clamp(0.42 - 0.16*fL - 0.16*fR + 0.30*bev*(1.0 - 0.55*fR) + 0.12*smoothstep(0.45, -0.55, p.y), 0.06, 0.96);
    float sh = 0.04 * sin(t*0.9 + seed*6.28);
    float g1 = 1.0 - smoothstep(0.028, 0.062, abs((p.x*0.62 + p.y*0.58) + 0.14 - sh));
    float g2 = 1.0 - smoothstep(0.012, 0.026, abs((p.x*0.62 + p.y*0.58) - 0.05 - sh));
    float ridgeIn = (1.0 - smoothstep(0.008, 0.024, abs(sdN - 0.12))) * 0.78;
    float crease = (1.0 - smoothstep(0.006, 0.020, abs(p.x*0.84 - p.y*0.26 + 0.12))) * 0.72;
    det = clamp(max(max(g1*0.85, g2*0.96), max(ridgeIn, crease)), 0.0, 1.0) * inBody;
    eo = clamp(0.55 + (0.66 - p.y)*0.28 + n*0.25, 0.0, 1.0);
  }
  vec4 o = shade(sd, heat, eo, det, n, vD, vE, rows, fl, vC.rgb, unpackRGB(vG.z), vG.w);
  float edgeFade = 1.0 - smoothstep(0.86, 0.96, max(abs(vQ.x), abs(vQ.y)));
  if (uEmit > 0.5) { fragColor = vec4(o.rgb * vC.rgb * vC.a * edgeFade, 0.0); return; }
  if (!has(fl, ${F.TINT})) o.rgb *= vC.rgb;
  fragColor = o * vC.a * edgeFade;
}`;

/* ───────── 条带（顶点程序沿用 shaders.js 的 ST_VS） ───────── */
export const ST3_FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vHw;
flat in vec4 vB; in vec4 vC; flat in vec4 vD; flat in vec4 vE;
out vec4 fragColor;
${SHADE3}
void main(){
  int fl = int(vB.z + 0.5);
  if (uEmit > 0.5 && (fl & ${EMIT_MASK}) == 0) { fragColor = vec4(0.0); return; }
  float u = vUV.x, v = vUV.y;
  float hw = max(vHw, 0.0) * uKpx, W = max(vHw + ${STRIP_PAD}.0, 0.01) * uKpx;
  float sd = hw - abs(v) * W;
  float t = vE.x, seed = vE.y, len = vE.z, sc = vE.w;
  vec2 nuv = vec2(u*len/150.0 - t*sc, v*0.18 + seed);
  float st = texture(uNoise, nuv).b;
  float n1 = texture(uNoise, nuv*vec2(0.5, 1.0) + vec2(-t*sc*0.5, 0.3)).r;
  float n = clamp(st*n1*2.0, 0.0, 1.0);
  float vin = clamp(abs(v) * W / max(hw, 0.001), 0.0, 1.0);
  float heat = clamp(u*0.75 + (1.0 - vin)*0.35 - 0.1, 0.0, 1.0);
  float eo = clamp(u*0.8 + (1.0 - vin)*0.2, 0.0, 1.0);
  bool flow = has(fl, ${F3.FLOW});
  vec4 P1 = vec4(vB.w, 3.0*uKpx, 0.0, 0.0);
  P1.z = (!flow && (has(fl, ${F.CEL3}) || has(fl, ${F.CEL2}))) ? min(2.0*uKpx, hw*0.35) : 0.0;
  P1.w = hw*(flow ? 0.42 : 0.55);
  float rr = vB.y;
  vec4 o = shade(sd, heat, eo, 0.0, n, P1, vD, vec2(mod(rr, ${RAMP_ROWS}.0), floor(rr/${RAMP_ROWS}.0)), fl, vec3(1.0), vec3(1.0), 0.0);
  float dT = u * len * uKpx, dH = (1.0 - u) * len * uKpx;
  float ends = smoothstep(0.0, 0.035, u) * smoothstep(1.0, 0.965, u) * smoothstep(1.0, 3.0, dT) * smoothstep(1.0, 3.0, dH);
  float fv = max(fwidth(v), 1e-4), fu = max(fwidth(u), 1e-6);
  float dSide = min((1.0 - abs(v)) * W, (1.0 - abs(v)) / fv);
  float dEnd = min(min(dT, dH), min(u, 1.0 - u) / fu);
  float sideV = smoothstep(1.5, 2.5, dSide) * smoothstep(1.5, 3.0, dEnd);
  if (uEmit > 0.5) { fragColor = vec4(o.rgb * vC.rgb * vC.a * ends * sideV, 0.0); return; }
  fragColor = o * vC.a * ends * sideV * vec4(vC.rgb, 1.0);
}`;

/* ───────── 泛光 ───────── */
export const BL_VS = `#version 300 es
out vec2 vUv;
void main(){ vec2 c = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUv = c; gl_Position = vec4(c*2.0 - 1.0, 0.0, 1.0); }`;
export const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uDir;
in vec2 vUv; out vec4 fragColor;
void main(){
  vec3 c = texture(uSrc, vUv).rgb*0.227027;
  c += (texture(uSrc, vUv + uDir*1.384615).rgb + texture(uSrc, vUv - uDir*1.384615).rgb)*0.316216;
  c += (texture(uSrc, vUv + uDir*3.230769).rgb + texture(uSrc, vUv - uDir*3.230769).rgb)*0.070270;
  fragColor = vec4(c, 1.0);
}`;
/* 合成：输出 (发光, 1 − 压暗量)，混合 ONE / SRC_ALPHA → 场景 = 场景 × (1 − 压暗) + 发光。压暗量跟发光强度走、封顶，亮底上先垫暗再加亮。 */
export const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D uB1, uB2; uniform vec3 uK;
in vec2 vUv; out vec4 fragColor;
void main(){
  vec3 b = texture(uB1, vUv).rgb*uK.x + texture(uB2, vUv).rgb*uK.y;
  float l = max(b.r, max(b.g, b.b));
  fragColor = vec4(b, 1.0 - min(l*uK.z, 0.42));
}`;
