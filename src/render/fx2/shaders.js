/* fx2 · 着色器（特效 v2 · A 风格化二次元）：三个程序，种类 / 风格走实例属性分支，不切变体。
 *   SPRITE  实例化四边形：图集距离场（或解析形）→ 彩色描边 / 主体 / 亮芯 / 侵蚀亮边；两张滚动噪声相乘调制热度 → 渐变映射（分 3 阶）
 *   STRIP   拖尾条带：CPU 每帧写三角形；横向距离场式轮廓（几何比内宽外扩 STRIP_PAD，边上 α 恒 0），纵向条纹噪声沿 u 滚动，尾先侵蚀，两端渐隐
 *   SCENE   读场景半分辨率拷贝：扭曲（冲击环 / 热浪）、冲击帧（只压暗不全黑：暗部压成偏靛的中暗调、亮部保留并偏芯色，命中点附近压得轻）
 * 混合一律预乘 α：rgb = c·a，alpha = a·(1 − add)（同一次 draw 里普通混合与加法并存，亮底上读得出，坑_特效 VX1）。
 * 四边 α 恒 0 的三道保险（制作人："不许有矩形边"）：① 图集每格边上的距离场在形状外（edgeCheck 单测）；② 精灵片元按 |q|∞ 在 0.92–1 收到 0；
 *   ③ 条带几何外扩 STRIP_PAD、两端 u 渐隐。描边宽度按尺寸自适应（≤ 0.14 × 四边形半宽），小件不糊成一团黑。
 */
import { RAMP_ROWS, SPREAD_U, SHAPES } from './atlas.js';

export const SP_FL = 28;      // 精灵每实例 float 数（7 × vec4）
export const ST_FL = 20;      // 条带每顶点 float 数（5 × vec4）
export const DS_FL = 12;      // 扭曲 / 冲击帧每实例 float 数（3 × vec4）
export const STRIP_PAD = 6;   // 条带几何外扩（设计 px）：描边 ≤ 2 + 抗锯齿余量（≥ 4 设计 px；1280 宽时也有 ≥ 2 设备 px，边缘像素中心离几何边最多 1 px）
export const NCELL = SHAPES.length;

/** 标志位（实例里存 float，着色器 int 解）。 */
export const F = Object.freeze({ CEL3: 1, CEL2: 2, GLOW: 4, SOFT: 16, BACKSOFT: 32, DETDARK: 64, TINT: 128 });
/** 解析形的格号（不进图集）。 */
export const ANALYTIC = Object.freeze({ dot: 100, ring: 101, capsule: 102 });

const SHADE = `
uniform sampler2D uAtlas, uNoise, uRamp;
uniform vec3 uAmb;
uniform float uKpx;
vec3 rampC(float row, float x){ return texture(uRamp, vec2(clamp(x, 0.004, 0.996), (row + 0.5)/${RAMP_ROWS}.0)).rgb; }
bool has(int fl, int b){ return (fl & b) != 0; }
vec3 unpackRGB(float p){ float r = floor(p/65536.0); float g = floor((p - r*65536.0)/256.0); float b = p - r*65536.0 - g*256.0; return vec3(r, g, b)/255.0; }
/* sd = 屏幕像素有符号距离（正 = 里面）；heat 0..1；eo = 侵蚀顺序；det = 细节；n = 噪声
 * P1 = (ero, edgePx, outlinePx, corePx)  P2 = (heatOff, heatK, noiseK, add)  rows = (row, row2)  tint / tint2：TINT 模式的主体 / 芯色 */
vec4 shade(float sd, float heat, float eo, float det, float n, vec4 P1, vec4 P2, vec2 rows, int fl, vec3 tint, vec3 tint2, float lit){
  float e = P1.x;
  bool soft = has(fl, ${F.SOFT});
  float ek = soft ? 34.0 : 120.0;                          // 侵蚀边锐度（像素 / 单位场值）
  float ef = mix(eo, n, soft ? 0.55 : 0.4);
  float dE = e > 0.001 ? (ef - e) * ek * uKpx : 1e4;
  float sdE = min(sd, dE);
  float aa = max(fwidth(sdE), 0.35) * (soft ? 1.6 : 0.85) + (soft ? 1.2*uKpx : 0.0);
  float body = smoothstep(-aa, aa, sdE);
  float outl = P1.z > 0.0 ? smoothstep(-aa, aa, sdE + P1.z) : 0.0;
  float core = P1.w > 0.0 ? smoothstep(-aa, aa, sdE - P1.w) * smoothstep(0.5, 0.78, heat) : 0.0;   // 只有热的地方才白
  float eb = (e > 0.001 && P1.y > 0.0) ? body * (1.0 - smoothstep(0.0, P1.y, dE)) * step(dE, sd + 0.5) : 0.0;
  float x = clamp(heat*P2.y + P2.x + (n - 0.5)*P2.z, 0.0, 1.0);
  if (has(fl, ${F.CEL3})) { float q = min(floor(x*3.0), 2.0); x = 0.22 + (q + 0.5)/3.0*0.7; }
  else if (has(fl, ${F.CEL2})) { x = x < 0.5 ? 0.38 : 0.72; }
  else x = 0.18 + x*0.74;
  vec3 cBody, cBack, cCore, cEdge;
  if (has(fl, ${F.TINT})) {                                   // 自定颜色（旧接口 / 首领孢子）：主体 = 本色明暗、芯 = 第二色、描边 = 本色压深
    cBody = tint * (0.62 + 0.38*x/0.92); cCore = tint2; cBack = tint * 0.42; cEdge = tint2;
  } else {
    cBody = rampC(rows.x, x); cBack = rampC(rows.x, 0.0); cCore = rampC(rows.x, 1.0); cEdge = rampC(rows.y, 0.9);
  }
  if (has(fl, ${F.DETDARK})) cBody *= 1.0 - det*0.32; else cBody = mix(cBody, cCore, det*0.5);
  vec4 o = vec4(cBack, 1.0) * outl;
  o = o*(1.0 - body) + vec4(cBody, 1.0)*body;
  o = o*(1.0 - core) + vec4(cCore, 1.0)*core;
  o = o*(1.0 - eb) + vec4(cEdge, 1.0)*eb;
  if (has(fl, ${F.BACKSOFT})) { float h = exp(-max(-sd, 0.0)/(10.0*uKpx)) * (1.0 - body) * 0.42; o = o + vec4(cBack, 1.0)*h*(1.0 - o.a); }
  float addK = P2.w + core*0.25 + eb*0.3;
  if (has(fl, ${F.GLOW})) { float g = exp(-max(-sdE, 0.0)/(12.0*uKpx)) * (1.0 - body) * 0.42; o.rgb += (has(fl, ${F.TINT}) ? tint : rampC(rows.x, 0.66))*g; o.a += g*0.35; }
  o.rgb *= mix(vec3(1.0), uAmb, lit);
  return vec4(o.rgb, o.a * (1.0 - clamp(addK, 0.0, 1.0)));
}`;

/* ───────── 精灵 ───────── */
export const SP_VS = `#version 300 es
layout(location=0) in vec4 iA;   // x, y, sx, sy（设计 px：四边形半宽 / 半高）
layout(location=1) in vec4 iB;   // rot, cell, rows, flags
layout(location=2) in vec4 iC;   // r g b a
layout(location=3) in vec4 iD;   // ero, edge, outline, core（设计 px）
layout(location=4) in vec4 iE;   // heatOff, heatK, noiseK, add
layout(location=5) in vec4 iF;   // t, seed, nScale, nScroll
layout(location=6) in vec4 iG;   // warp, ringTh, 第二色（打包 RGB）, lit
uniform vec3 uXf; uniform vec2 uRes;
uniform vec4 uCell[${NCELL}];
out vec2 vQ; out float vHalf; flat out vec4 vCell;
flat out vec4 vB; out vec4 vC; flat out vec4 vD; flat out vec4 vE; flat out vec4 vF; flat out vec4 vG;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1))*2.0 - 1.0;
  float cs = cos(iB.x), sn = sin(iB.x);
  vec2 q = c*iA.zw;
  vec2 pos = iA.xy + vec2(cs*q.x - sn*q.y, sn*q.x + cs*q.y);
  vec2 dev = uXf.xy + pos*uXf.z;
  vQ = c;
  float hs = sqrt(max(iA.z*iA.w, 0.01));
  vHalf = hs * uXf.z;                                  // 屏幕像素 / 单位（四边形半宽）
  int ci = int(iB.y + 0.5);
  vCell = ci < ${NCELL} ? uCell[ci] : vec4(0.0);
  float ow = min(iD.z, hs*0.14), ew = min(iD.y, hs*0.2), cw = min(iD.w, hs*0.3);   // 线宽按尺寸自适应
  vB = iB; vC = iC; vD = vec4(iD.x, ew*uXf.z, ow*uXf.z, cw*uXf.z); vE = iE; vF = iF; vG = iG;
  gl_Position = vec4(dev.x/uRes.x*2.0 - 1.0, 1.0 - dev.y/uRes.y*2.0, 0.0, 1.0);
}`;
export const SP_FS = `#version 300 es
precision highp float;
in vec2 vQ; in float vHalf; flat in vec4 vCell;
flat in vec4 vB; in vec4 vC; flat in vec4 vD; flat in vec4 vE; flat in vec4 vF; flat in vec4 vG;
out vec4 fragColor;
${SHADE}
void main(){
  float cell = vB.y; int fl = int(vB.w + 0.5);
  float t = vF.x, seed = vF.y, ns = vF.z, sc = vF.w;
  vec2 nuv = vQ*0.35*ns + vec2(seed, seed*1.37);
  float n1 = texture(uNoise, nuv + vec2(-t*sc, 0.0)).r;
  float n2 = texture(uNoise, nuv*0.5 + vec2(-t*sc*0.63, t*0.11)).r;
  float n = clamp(n1*n2*2.0, 0.0, 1.0);
  vec2 q = vQ;
  if (vG.x > 0.0) {                                    // 距离场扭动：形状边缘随噪声流动（火、烟、爆团）
    vec2 wv = vec2(texture(uNoise, vQ*0.5 + vec2(seed*3.1, -t*sc*0.8)).r, texture(uNoise, vQ*0.5 + vec2(0.47 + seed, -t*sc*0.8 + 0.31)).r) - 0.5;
    q += wv * vG.x * 2.0;
  }
  float r = length(q), sd, heat, eo, det = 0.0;
  if (cell < 99.5) {
    vec2 uv = vCell.xy + clamp(q*0.5 + 0.5, 0.004, 0.996) * vCell.zw;
    vec4 a = texture(uAtlas, uv);
    sd = (a.r - 0.5) * ${(2 * SPREAD_U).toFixed(3)} * vHalf; heat = a.g; eo = a.b; det = a.a;
  } else if (cell < 100.5) {                           // DOT：软圆
    sd = (0.62 - r) * vHalf; heat = 1.0 - r/0.62; eo = 1.0 - r;
  } else if (cell < 101.5) {                           // RING：细环（半厚 0.035 × ringTh）
    float th = 0.035 * max(vG.y, 0.2);
    sd = (th - abs(r - 0.72)) * vHalf; heat = 0.55 + 0.45*(1.0 - abs(r - 0.72)/th);
    eo = fract(atan(q.y, q.x)/6.2831853 + 0.5)*0.6 + n*0.4;
  } else {                                             // CAPSULE：沿 +x 的细长光痕，头亮、尾收尖
    vec2 p = q; float w = 0.2;
    float d = length(vec2(max(abs(p.x) - (0.78 - w), 0.0), p.y)) - w*(0.3 + 0.7*(p.x*0.5 + 0.5));
    sd = -d * vHalf; heat = p.x*0.5 + 0.5; eo = p.x*0.5 + 0.5;
  }
  float rr = vB.z;
  vec4 o = shade(sd, heat, eo, det, n, vD, vE, vec2(mod(rr, ${RAMP_ROWS}.0), floor(rr/${RAMP_ROWS}.0)), fl, vC.rgb, unpackRGB(vG.z), vG.w);
  float edgeFade = 1.0 - smoothstep(0.86, 0.96, max(abs(vQ.x), abs(vQ.y)));   // 外 4% 恒为 0：任何尺寸下边上一圈像素中心都落在这里
  if (!has(fl, ${F.TINT})) o.rgb *= vC.rgb;
  fragColor = o * vC.a * edgeFade;
}`;

/* ───────── 条带 ───────── */
export const ST_VS = `#version 300 es
layout(location=0) in vec4 aA;   // x, y, u, v（v = ±1 在几何外缘 = 内宽 + STRIP_PAD）
layout(location=1) in vec4 aB;   // hw（内半宽，设计 px）, rows, flags, ero
layout(location=2) in vec4 aC;   // r g b a
layout(location=3) in vec4 aD;   // heatOff, heatK, noiseK, add
layout(location=4) in vec4 aE;   // t, seed, len（设计 px）, scroll
uniform vec3 uXf; uniform vec2 uRes;
out vec2 vUV; out float vHw;
flat out vec4 vB; out vec4 vC; flat out vec4 vD; flat out vec4 vE;
void main(){
  vec2 dev = uXf.xy + aA.xy*uXf.z;
  vUV = aA.zw; vHw = aB.x;
  vB = aB; vC = aC; vD = aD; vE = aE;
  gl_Position = vec4(dev.x/uRes.x*2.0 - 1.0, 1.0 - dev.y/uRes.y*2.0, 0.0, 1.0);
}`;
export const ST_FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vHw;
flat in vec4 vB; in vec4 vC; flat in vec4 vD; flat in vec4 vE;
out vec4 fragColor;
${SHADE}
void main(){
  float u = vUV.x, v = vUV.y;
  float hw = max(vHw, 0.0) * uKpx, W = max(vHw + ${STRIP_PAD}.0, 0.01) * uKpx;   // vHw 可为负（急弯处几何比 PAD 还窄）：W 始终 = 真几何半宽
  float sd = hw - abs(v) * W;                               // 横向轮廓：中线最深；几何外缘 sd = −PAD（α 0）
  float t = vE.x, seed = vE.y, len = vE.z, sc = vE.w;
  vec2 nuv = vec2(u*len/150.0 - t*sc, v*0.18 + seed);
  float st = texture(uNoise, nuv).b;
  float n1 = texture(uNoise, nuv*vec2(0.5, 1.0) + vec2(-t*sc*0.5, 0.3)).r;
  float n = clamp(st*n1*2.0, 0.0, 1.0);
  float vin = clamp(abs(v) * W / max(hw, 0.001), 0.0, 1.0);
  float heat = clamp(u*0.75 + (1.0 - vin)*0.35 - 0.1, 0.0, 1.0);
  float eo = clamp(u*0.8 + (1.0 - vin)*0.2, 0.0, 1.0);    // 尾先散
  int fl = int(vB.z + 0.5);
  vec4 P1 = vec4(vB.w, 3.0*uKpx, 0.0, 0.0);
  P1.z = (has(fl, ${F.CEL3}) || has(fl, ${F.CEL2})) ? min(2.0*uKpx, hw*0.35) : 0.0;
  P1.w = hw*0.55;
  float rr = vB.y;
  vec4 o = shade(sd, heat, eo, 0.0, n, P1, vD, vec2(mod(rr, ${RAMP_ROWS}.0), floor(rr/${RAMP_ROWS}.0)), fl, vec3(1.0), vec3(1.0), 0.0);
  float dT = u * len * uKpx, dH = (1.0 - u) * len * uKpx;                // 到尾端 / 头端的设备像素
  float ends = smoothstep(0.0, 0.035, u) * smoothstep(1.0, 0.965, u) * smoothstep(1.0, 3.0, dT) * smoothstep(1.0, 3.0, dH);   // 两端渐隐：不出截断的方头（离端口 ≤ 1 设备 px 恒 0）
  // 第三道保险：离几何边 ≤ 1.5 设备 px 恒 0。像素距离取两种估计里小的那个：按参数算（(1−|v|)·W、u·len）+ 按屏幕导数算（(1−|v|)/fwidth(v)、u/fwidth(u)）——
  // 后者直接量真实几何（急弯压窄、端口斜切、点距不均时参数估计会偏大，vfx_edges 查出的最后 1 像素就是这么漏的）；fwidth 是 |dx|+|dy|，只会把距离估小，偏保守
  float fv = max(fwidth(v), 1e-4), fu = max(fwidth(u), 1e-6);
  float dSide = min((1.0 - abs(v)) * W, (1.0 - abs(v)) / fv);
  float dEnd = min(min(dT, dH), min(u, 1.0 - u) / fu);
  float sideV = smoothstep(1.5, 2.5, dSide) * smoothstep(1.5, 3.0, dEnd);
  fragColor = o * vC.a * ends * sideV * vec4(vC.rgb, 1.0);
}`;

/* ───────── 读场景：扭曲 / 冲击帧 ───────── */
export const DS_VS = `#version 300 es
layout(location=0) in vec4 iA;   // x, y, r（设计 px）, kind（0 环 / 1 热浪 / 2 冲击帧）
layout(location=1) in vec4 iB;   // 强度, 环宽比例, t, a
layout(location=2) in vec4 iC;   // 冲击帧：亮色行, 暗色行, 阈值, sy
uniform vec3 uXf; uniform vec2 uRes;
out vec2 vQ; flat out vec4 vA; flat out vec4 vB; flat out vec4 vCc; flat out vec2 vCen;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1))*2.0 - 1.0;
  vQ = c; vA = iA; vB = iB; vCc = iC;
  vec2 cd = uXf.xy + iA.xy*uXf.z; vCen = vec2(cd.x, uRes.y - cd.y);
  if (iA.w > 1.5) { gl_Position = vec4(c, 0.0, 1.0); return; }
  vec2 pos = iA.xy + c*vec2(iA.z, iA.z*(iC.w > 0.0 ? iC.w : 1.0));
  vec2 dev = uXf.xy + pos*uXf.z;
  gl_Position = vec4(dev.x/uRes.x*2.0 - 1.0, 1.0 - dev.y/uRes.y*2.0, 0.0, 1.0);
}`;
export const DS_FS = `#version 300 es
precision highp float;
in vec2 vQ; flat in vec4 vA; flat in vec4 vB; flat in vec4 vCc; flat in vec2 vCen;
uniform sampler2D uCopy, uNoise, uRamp;
uniform vec2 uRes;
out vec4 fragColor;
vec3 rampC(float row, float x){ return texture(uRamp, vec2(clamp(x, 0.004, 0.996), (row + 0.5)/${RAMP_ROWS}.0)).rgb; }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float kind = vA.w;
  if (kind > 1.5) {
    // 冲击帧（v2 柔化，制作人 2026-11-21："黑屏有点突兀"）：不换成纯两色——
    //   暗部 = 原图压到约 0.45 + 偏靛 / 深紫的中暗调（保留细节与角色剪影），亮部 = 原图往芯色推（保留亮部），
    //   命中点附近压得轻（径向：中心 0.55 → 外圈 1）；强度由 CPU 按"入 1 帧 → 峰 1 帧 → 出 1 帧"给（vB.w）。
    vec3 s = texture(uCopy, uv).rgb;
    float L = dot(s, vec3(0.299, 0.587, 0.114));
    float hi = smoothstep(vCc.z - 0.1, vCc.z + 0.1, L);
    vec3 tintD = rampC(vCc.y, 0.12), tintL = rampC(vCc.x, 1.0);
    vec3 dark = s * 0.42 * vec3(0.78, 0.8, 1.1) + tintD * 0.3;
    vec3 light = mix(s, tintL, 0.5);
    vec3 c = mix(dark, light, hi);
    float d = length((gl_FragCoord.xy - vCen) / uRes.y);
    float k = vB.w * mix(0.55, 1.0, smoothstep(0.06, 0.42, d));
    fragColor = vec4(c, 1.0) * k;
    return;
  }
  float r = length(vQ);
  float m; vec2 off;
  if (kind < 0.5) {                                   // 环：r ≈ 0.85 一圈，向外推
    float w = max(vB.y, 0.02);
    m = smoothstep(w, 0.0, abs(r - 0.85)) * smoothstep(1.0, 0.95, r);
    off = (r > 0.001 ? vQ/r : vec2(0.0)) * m * vB.x * sign(r - 0.85 + 0.0001);
    off.y = -off.y;
  } else {                                            // 热浪：椭圆内往上流的噪声
    m = smoothstep(1.0, 0.4, r);
    vec2 nq = vQ*0.6 + vec2(0.0, vB.z*0.9);
    float a = texture(uNoise, nq).r, b = texture(uNoise, nq*1.7 + vec2(0.31, vB.z*0.4)).r;
    off = (vec2(a, b) - 0.5) * 2.0 * m * vB.x;
  }
  vec3 s = texture(uCopy, uv + off/uRes).rgb;
  float al = m * vB.w;
  fragColor = vec4(s*al, al);
}`;
