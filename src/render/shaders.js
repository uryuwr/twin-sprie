/* 统一渲染 v1 的着色器（GLSL ES 3.00）。来源：doc/twin-spire/art/统一渲染_v1/src/app.js（小样），按游戏改：
 *  - 舞台环境只留折隙一支（"现状"档不放进同一个着色器，美术坑 U1）；几何常量全部从 layout.FOLD / PLANS 走 uniform；跃迁的地图层也在这里。
 *  - 演员不再是整张图：每个演员先在 scratch 里合成全部部件（美术坑 U3），再用 FS_ACTOR 整体做描边 / 轮廓光 / 环境染色 / 点光 / 雾；
 *    "生动性"保护：肤色与高光区降低染色，饱和度不低于原图 92%，后期 LUT 对演员只用一部分强度（场景 alpha 当演员遮罩）。
 *  - 全部固定步数，无光线步进；噪声来自 256² 预烘贴图。
 */

import { GLSL_STATUS } from './vfx.js';

export const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

/* 设备像素矩形（左上原点、y 向下）→ 裁剪空间；vUv 0..1（左上 0,0）。 */
export const VS_RECT = `#version 300 es
uniform vec4 uRect;
uniform vec2 uRes;
out vec2 vUv;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = c;
  vec2 pos = uRect.xy + c*uRect.zw;
  gl_Position = vec4(pos.x/uRes.x*2.0 - 1.0, 1.0 - pos.y/uRes.y*2.0, 0.0, 1.0);
}`;

export const FS_ENV = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uT, uFlow, uStreak, uTideR, uTideK, uPlatA, uWinA, uFlash, uSuck, uMapA;
uniform sampler2D uNoise, uMap;
uniform vec4 uMapXf;          // 设计坐标 → 地图贴图 uv：uv = p*zw + xy
uniform vec2 uGateMap;        // 跃迁起点（地图上被点的节点，设计坐标）
uniform vec3 cSkyTop, cSkyLow, cInner, cDeep, cThread, cFog, cMain, cPlat, cPorc, cEdge, cGold, cAccent, cShadow, cVoid;
uniform vec3 cLoc, cLocFog, cGround, cGroundDark;
uniform vec3 uXf;             // 本目标的设备像素：设计坐标 p = (像素(y 向下) − xy) / z（留黑区也画：折隙自然延伸）
uniform vec4 uFold;           // bleed, wallAlpha, threadAlpha, handDark
uniform vec2 uFL;             // fogAlpha, lightAlpha
uniform vec2 uGate;           // 隙口（设计坐标）
uniform float uSquash;
uniform vec4 uWinG;           // 窗：椭圆半径 rx, ry；贴图铺开 u, v
uniform float uWinV0;
uniform vec4 uPlat;           // horizonY, farY, nearY, faceH
uniform vec4 uPlat2;          // farBow, depth, fogY, handY
uniform float uFill1;         // 战斗填充 ①（页面落地 v1）：1 = 台面与浮岩（缺省），0 = 原来的细金环线（对照 / 量代价用）
// 台面着色缓存（集显帧账 2026-11-21）：台面颜色只有星潮加亮会变、且对星潮强度是线性的 → 缓存两张（星潮 0 / 1，A = 台面覆盖），
// 帧里两次 texelFetch + mix 代替整段台面着色。uPlatMode：0 = 正常画（uPlatC = 1 时读缓存），1 / 2 = 只画缓存（星潮 0 / 1）。
uniform float uPlatMode, uPlatC;
uniform sampler2D uPlat0, uPlat1;
out vec4 fragColor;
const float PI = 3.14159265;
const float TAU = 6.2831853;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nR(vec2 uv){ return texture(uNoise, uv).r; }
float nG(vec2 uv){ return texture(uNoise, uv).g; }
float threads(float u, float lz, float r, float flow){
  float th = 0.0;
  for (int s = 0; s < 2; s++){
    float fs = float(s);
    float N = 8.0;
    float tw = 0.10*sin(lz*1.6 - flow*0.30 + fs*PI) + fs*(0.5/N) + lz*0.035*(fs*2.0 - 1.0);
    float q = (u + tw) * N;
    float id0 = floor(q + 0.5);
    float px = abs(q - id0) * TAU * r / N;
    float id = mod(id0, N);
    float line = smoothstep(1.9, 0.35, px) + 0.3*smoothstep(8.0, 0.0, px);
    float dash = nR(vec2(id*0.173 + fs*0.41, lz*0.55/(1.0 + uStreak) - flow*0.16));
    th += line * smoothstep(0.36, 0.70, dash) * (0.75 + 0.25*fs);
  }
  return th;
}
// 远端的窗：程序生成的星球远景（天空渐变 + 左上主光 + 薄云 + 远山 / 近丘两道剪影 + 地面 + 地平线薄雾）。颜色全来自本幕色板。
vec3 winProc(vec2 uv){
  float h = uWinV0, x = uv.x, aa = 0.007;
  vec3 sky = mix(cSkyTop, cSkyLow, smoothstep(-0.1, h, uv.y));
  sky += cMain*0.18*exp(-length((uv - vec2(0.32, 0.16))*vec2(1.0, 1.5))*5.0);
  float cl = smoothstep(0.5, 0.82, nR(vec2(x*1.3 + uT*0.003, uv.y*3.0 + 0.2)));
  sky = mix(sky, mix(cSkyLow, cMain, 0.4), cl*0.22*smoothstep(h, h - 0.35, uv.y));
  vec3 c = sky;
  float r1 = h - 0.13 + 0.10*(nR(vec2(x*0.9 + 0.13, 0.27)) - 0.5) - 0.05*nG(vec2(x*2.3, 0.61));
  float r2 = h - 0.05 + 0.06*(nR(vec2(x*1.4 + 0.57, 0.83)) - 0.5);
  c = mix(c, mix(cLocFog, cSkyLow, 0.5), smoothstep(r1 - aa, r1 + aa, uv.y));
  c = mix(c, mix(cLoc, cLocFog, 0.45), smoothstep(r2 - aa, r2 + aa, uv.y));
  c = mix(c, mix(cGround, cGroundDark, smoothstep(h, h + 0.45, uv.y)), smoothstep(h - aa, h + aa, uv.y));
  c = mix(c, cSkyLow, exp(-abs(uv.y - h)/0.035)*0.30);
  return c;
}
// 战斗填充 ①（页面落地 v1，美术策划 2026-11-21；制作人暂定）：平台边缘的浮岩 / 瓷片（白瓷台沿 + 断面化星屑，轻浮动）
// 平台边缘的浮岩 / 瓷片：顶面（椭圆，左上受光）+ 往下收窄的楔形体 + 下缘化星屑；轻微上下浮动
vec4 shard(vec2 p, vec2 c, vec2 r, float ph){
  if (abs(p.x - c.x) > r.x*1.4 || p.y < c.y - r.y*1.6 || p.y > c.y + r.y*3.8) return vec4(0.0);   // 包围盒外直接跳过（按区域分支，GPU 上是成片一致的）
  c.y += 3.0*sin(uT*0.7 + ph);
  vec2 d = (p - c)/r;
  // 顶面：压扁的不规则六边形（织星台断下来的一块：白瓷台沿 + 雾青灰台面）
  float sk = 0.18*sin(ph*3.1);
  vec2 e = vec2(d.x + sk*d.y, d.y);
  float hexd = max(abs(e.x)*0.92 + abs(e.y)*0.42, abs(e.y)*1.0);
  float top = smoothstep(1.0, 0.9, hexd);
  // 断面：从顶面下沿往下收窄，下缘参差、化星屑
  float depth = (p.y - c.y)/(r.y*3.4);
  float half_ = (0.95 - 0.55*clamp(depth, 0.0, 1.0)) + 0.10*(nG(vec2(p.x*0.06 + ph, ph)) - 0.5);
  float body = step(0.0, d.y)*smoothstep(0.02, -0.02, abs(e.x) - half_)*step(depth, 1.0 - 0.25*nG(vec2(p.x*0.09, ph*0.7)));
  body *= 1.0 - smoothstep(0.55, 1.0, depth)*smoothstep(0.35, 0.65, hash(floor(p/2.0) + ph));
  float a = max(top, body);
  vec3 face = mix(mix(cEdge, cDeep, 0.30), mix(cEdge, cDeep, 0.65), clamp(depth*1.4, 0.0, 1.0));
  face = mix(face, face*1.25, smoothstep(0.0, -0.6, e.x)*0.6);          // 断面朝光（左）的一侧亮一点
  vec3 topc = mix(mix(cPlat, cPorc, 0.35), cPorc, clamp(-d.y*0.5 - e.x*0.35 + 0.2, 0.0, 1.0));
  topc = mix(topc, cPorc, smoothstep(0.80, 0.98, hexd)*0.6);              // 白瓷台沿
  vec3 col = mix(face, topc, top);
  return vec4(col, a);
}

// 台面（不含 uPlatA）：rgb = 台面颜色，a = 台面覆盖 pm。星潮强度 tide 是参数（缓存时取 0 / 1，结果对 tide 线性）。
vec4 platShade(vec2 p, float tide, float fe, float nearY, float faceE, vec3 fogC){
    float dz = p.y - uPlat.x;
    vec2 w = vec2((p.x - uGate.x)/dz, uPlat2.y/dz);
    vec2 q = w - vec2(0.0, 2.6);
    float rho = length(q);
    vec3 base = mix(cPlat, cPorc, 0.42);
    float far = smoothstep(1.3, 4.3, w.y);
    float refl = exp(-pow(w.x/(0.75 + 0.22*w.y), 2.0))*far;
    vec3 m = base*(0.80 + 0.22*far);
    m = mix(m, mix(cSkyLow, cMain, 0.5), refl*0.32);
    m *= 0.97 + 0.06*nG(w*vec2(0.35, 0.9));
    if (uFill1 > 0.5) {
    // 战斗填充 ① 织星台精修（页面落地 v1）：原来的细金环线换成"面"——中心白瓷章（12 颗金钉）、靛釉嵌带、外圈分格面板（相邻格亮度差 ≤ 5%、缝只压暗 4%）；
    // 刻度只留前沿一圈、只在脚下以外（y > 640），不进凝视线经过的高度（地图背景禁线同一原则）
    float ang = atan(q.y, q.x);
    float aw = fwidth(rho)*1.2 + 0.004;
    float med = smoothstep(0.50 + aw, 0.50 - aw, rho);
    float inlay = smoothstep(1.02 - aw, 1.02 + aw, rho)*smoothstep(1.30 + aw, 1.30 - aw, rho);
    float sx = (ang/TAU + 0.5)*20.0; float sec = floor(sx); float rin = floor(rho*1.4);
    float outer = smoothstep(1.30, 1.36, rho);
    m *= 1.0 - 0.025*outer + 0.05*outer*hash(vec2(sec, rin) + 3.1);
    float seam = smoothstep(0.014, 0.004, (0.5 - abs(fract(sx) - 0.5))*(TAU/20.0)*rho) + smoothstep(0.014, 0.004, abs(fract(rho*1.4 + 0.5) - 0.5)*(1.0/1.4));
    m = mix(m, m*0.96, clamp(seam, 0.0, 1.0)*outer);
    m = mix(m, mix(m, cShadow, 0.40), inlay*0.36);
    m = mix(m, mix(cPorc, cPlat, 0.22), med*0.55);
    float a12 = floor(ang/(TAU/12.0) + 0.5)*(TAU/12.0);
    m = mix(m, cGold, smoothstep(0.038, 0.020, length(q - vec2(cos(a12), sin(a12))*0.40))*0.65*med);
    m = mix(m, cGold, smoothstep(0.05, 0.03, rho)*0.6);
    float a48 = ang/TAU*48.0;
    float tick = (1.0 - smoothstep(0.0, fwidth(a48)*1.4, abs(fract(a48 + 0.5) - 0.5)))*smoothstep(1.62, 1.60, rho)*smoothstep(1.53, 1.55, rho);
    m = mix(m, cGold, tick*0.30*smoothstep(640.0, 660.0, p.y));
    } else {
    float f = rho*2.0;
    float ringL = 1.0 - smoothstep(0.0, fwidth(f)*1.4, abs(fract(f + 0.5) - 0.5));
    float a = atan(q.y, q.x)/TAU*48.0;
    float tick = (1.0 - smoothstep(0.0, fwidth(a)*1.4, abs(fract(a + 0.5) - 0.5))) * smoothstep(1.62, 1.60, rho) * smoothstep(1.38, 1.40, rho);
    m = mix(m, cGold, clamp(ringL*0.28 + tick*0.35, 0.0, 0.6)*smoothstep(3.4, 2.4, rho));
    }
    m += cThread*tide*0.06;
    m = mix(m, fogC, uFL.x*1.7*exp(-(p.y - fe)/70.0));
    m = mix(m, cPorc, exp(-abs(p.y - fe)/1.3)*0.55);
    float face = smoothstep(nearY, nearY + 1.5, p.y);
    vec3 fc = mix(cEdge, cDeep, smoothstep(nearY, faceE, p.y));
    fc = mix(fc, cGold, exp(-abs(p.y - nearY - 1.0))*0.6);
    // ① 前沿立面：嵌入式导光槽（短亮段，随星潮微亮）+ 面板分缝（暗）
    float slot = step(0.62, fract(p.x/46.0))*smoothstep(nearY + 3.0, nearY + 4.5, p.y)*smoothstep(nearY + 8.0, nearY + 6.5, p.y);
    fc = mix(fc, mix(cThread, cGold, 0.4), slot*(0.30 + 0.5*tide)*uFill1);
    fc *= 1.0 - 0.25*uFill1*smoothstep(1.4, 0.4, abs(mod(p.x - 20.0, 120.0) - 60.0) - 58.4)*step(nearY + 9.0, p.y);
    m = mix(m, fc, face);
    float pm = smoothstep(fe - 1.5, fe + 1.0, p.y)*(1.0 - smoothstep(faceE - 1.0, faceE + 1.0, p.y));
    return vec4(m, pm);
}
vec3 stageFold(vec2 p){
  vec2 d = p - uGate;
  vec2 e = d / vec2(1.0, uSquash);
  float r = max(length(e), 1.0);
  float u = atan(e.y, e.x)/TAU + 0.5;
  float lz = log(r);
  float bleed = uFold.x;
  float winS = 0.82 + 0.3*bleed;
  float flow = uFlow;
  // 集显帧账（图形程序 2026-11-21）：台面实心区（台面上沿以下 1 px、前沿立面以上 1 px，平台不透明）的天空 / 星丝 / 星云 / 窗 / 雾
  // 最后都被台面整块盖掉（pm = 1）——这里直接跳过，结果逐像素不变；窗的程序星球只在窗的椭圆里算。
  float tide = uTideK * exp(-pow((r - uTideR)/75.0, 2.0));
  vec3 fogC = mix(cFog, cSkyLow, 0.35);
  float fe = uPlat.y + uPlat2.x*(p.x - uGate.x)*(p.x - uGate.x);
  float nearY = uPlat.z, faceE = uPlat.z + uPlat.w;
  bool solid = uPlatA > 0.9999 && p.y > fe + 1.0 && p.y < faceE - 1.0;
  vec3 c = vec3(0.0);
  float wm = 0.0;
  if (!solid) {
  float glow = exp(-r/(170.0*winS));
  c = mix(mix(cDeep, cShadow, 0.5), cInner, smoothstep(950.0, 260.0, r));
  c = mix(c, cSkyTop, bleed*0.45);
  c = mix(c, cSkyLow, glow*(0.40 + 0.45*bleed));
  float rib = nG(vec2(u*2.0, lz*1.3 - flow*0.05));
  c *= 0.92 + 0.30*uFold.y*(rib - 0.5) + 0.04;
  float n1 = nR(vec2(u*3.0, lz*0.42 - flow*0.012));
  float n2 = nG(vec2(u*4.0 + 0.3, lz*0.80 - flow*0.020));
  float neb = smoothstep(0.42, 0.82, n1*0.7 + n2*0.3) * exp(-pow((lz - 5.8)/0.55, 2.0));
  c = mix(c, mix(cSkyTop, cAccent, n2), neb*0.30);
  vec2 g = vec2(u*120.0, lz*14.0 - flow*0.6);
  vec2 cell = floor(g); float hs = hash(vec2(mod(cell.x, 120.0), cell.y));
  vec2 off = vec2(hash(cell + 7.1), hash(cell + 3.7)) - 0.5;
  vec2 dd = (fract(g) - 0.5 - off*0.6) * vec2(TAU*r/120.0, r/14.0);
  c += cThread * smoothstep(1.6, 0.3, length(dd)) * step(0.86, hs) * smoothstep(60.0, 260.0, r) * 0.55;
  float ray = nR(vec2(u*6.0, 0.37 + uT*0.006));
  vec3 shaft = cMain * pow(ray, 3.0) * exp(-r/560.0) * uFL.y * 2.2;
  vec2 wq = d / (uWinG.xy*winS);
  float wr = length(wq) + (nR(vec2(u*3.0, 0.53)) - 0.5)*0.28;
  wm = smoothstep(1.0, 0.62, wr) * uWinA;
  if (wm > 0.0) {
    vec2 wuv = vec2(0.5, uWinV0) + d / (uWinG.zw*winS);
    vec3 win = winProc(wuv);
    win = mix(win, cSkyLow, 0.16 + 0.22*smoothstep(0.4, 1.0, wr));
    c = mix(c, win, wm);
  }
  c += cThread * exp(-pow((wr - 0.9)/0.06, 2.0)) * 0.12 * uWinA;
  float th = threads(u, lz, r, flow) * smoothstep(40.0, 150.0, r);
  float thA = clamp(uFold.z*2.2*th*(1.0 + 2.0*tide), 0.0, 1.0);
  c = mix(c, cThread, thA*(1.0 - 0.55*wm));
  c += cThread*tide*0.05;
  c += shaft*(1.0 - 0.6*wm);
  float dy = p.y - uPlat2.z;
  float hx = exp(-pow((p.x - uGate.x)/900.0, 2.0));
  c = mix(c, fogC, exp(-abs(dy)/14.0)*(0.35 + 0.5*hx)*(1.0 - 0.5*wm)*(0.25 + 0.75*uPlatA));
  if (dy > 0.0) {
    float ff = smoothstep(0.0, 16.0, dy)*(0.55 + 0.35*exp(-dy/45.0))*(1.0 - smoothstep(fe + 4.0, fe + 40.0, p.y))*uPlatA;
    c = mix(c, fogC*mix(1.0, 0.88, smoothstep(0.0, 120.0, dy)), ff);
  }
  }   // !solid
  if (p.y > fe - 2.0 && p.y < faceE + 2.0 && uPlatA > 0.0) {
    vec4 pc;
    if (uPlatC > 0.5) { ivec2 ip = ivec2(gl_FragCoord.xy); vec4 a0 = texelFetch(uPlat0, ip, 0), a1 = texelFetch(uPlat1, ip, 0); pc = vec4(mix(a0.rgb, a1.rgb, tide), a0.a); }
    else pc = platShade(p, tide, fe, nearY, faceE, fogC);
    c = mix(c, pc.rgb, pc.a*uPlatA);
  }
  // ① 台底：两级收窄的织星台底座（暗靛，台缘一排淡金导光点），往下化进手牌带；只在两个下角和牌缝里看得见
  if (uFill1 > 0.5 && p.y > faceE - 1.0 && p.y < faceE + 112.0 && uPlatA > 0.0) {
    float t2 = step(faceE + 30.0, p.y);
    float xl = 40.0 + (p.y - faceE)*1.5 + t2*70.0, xr = 1560.0 - (p.y - faceE)*1.5 - t2*70.0;
    float inside = smoothstep(xl - 2.0, xl + 2.0, p.x)*smoothstep(xr + 2.0, xr - 2.0, p.x)*smoothstep(faceE + 112.0, faceE + 42.0, p.y);
    vec3 uc = mix(mix(cEdge, cDeep, 0.55), cDeep*0.8, smoothstep(faceE, faceE + 100.0, p.y));
    uc *= 1.0 + 0.10*smoothstep(xl + 40.0, xl, p.x);
    float lipY = faceE + t2*30.0;
    uc = mix(uc, cGold*0.9, smoothstep(2.6, 1.0, length(vec2(mod(p.x, 92.0) - 46.0, p.y - lipY - 5.0)))*0.55);
    c = mix(c, uc, inside*0.92*uPlatA);
  }
  // ① 边缘浮岩 / 瓷片（L2.5）：台面左右两端外侧 + 台前沿下方
  if (uFill1 > 0.5 && p.y > 560.0 && uPlatA > 0.0) {
    vec4 s;
    s = shard(p, vec2(64.0, 616.0), vec2(36.0, 11.0), 0.0);   c = mix(c, s.rgb, s.a*uPlatA);
    s = shard(p, vec2(132.0, 668.0), vec2(20.0, 7.0), 1.7);   c = mix(c, s.rgb, s.a*uPlatA);
    s = shard(p, vec2(1542.0, 604.0), vec2(42.0, 12.0), 2.9); c = mix(c, s.rgb, s.a*uPlatA);
    s = shard(p, vec2(1478.0, 662.0), vec2(22.0, 8.0), 4.1);  c = mix(c, s.rgb, s.a*uPlatA);
    s = shard(p, vec2(236.0, 760.0), vec2(30.0, 9.0), 5.3);   c = mix(c, s.rgb, s.a*uPlatA);
    s = shard(p, vec2(1372.0, 770.0), vec2(34.0, 10.0), 0.8); c = mix(c, s.rgb, s.a*uPlatA);
  }
  c *= 1.0 - uFold.w*1.2*smoothstep(uPlat2.w, 900.0, p.y);
  c += cMain*uFlash;
  return c;
}
// 跃迁的起始画面（全局舞台当前画面的快照 = 地图 A 的程序星球地表）：绕被点的节点旋进、往节点拉近，节点处像虫洞口一样从里往外撕开（软边 + 噪声撕边 + 一圈主光色淡光），
// 露出后面的折隙。快照始终铺满全屏（采样点只往节点收，落在节点和像素之间），任何时刻都看不到快照的矩形边。
// 旧版把整张地图缩成一张旋进隙口的"纸片"，硬矩形边 + 皱纸感，制作人 2026-11-21 嫌丑（战斗视觉岗改）。
vec4 mapLayer(vec2 p){
  float s = uSuck;
  vec2 q = p - uGateMap;
  float rr = length(q*vec2(1.0, 1.0/uSquash));
  float sw = s*s*2.4*exp(-rr/560.0);
  float cs = cos(sw), sn = sin(sw);
  vec2 sp = uGateMap + vec2(cs*q.x - sn*q.y, sn*q.x + cs*q.y)*(1.0 - 0.55*s*s);
  vec3 m = textureLod(uMap, clamp(sp*uMapXf.zw + uMapXf.xy, 0.0, 1.0), s*2.5).rgb;
  m = mix(m, cDeep, 0.22*s);
  float tear = (nR(vec2(atan(q.y, q.x)*0.159155 + 0.5, 0.37 + s*0.5)) - 0.5)*150.0*smoothstep(0.0, 0.3, s);
  float R = mix(-120.0, 2500.0, smoothstep(0.06, 0.95, s));
  float d = rr + tear - R;
  float rim = exp(-d*d/5000.0)*smoothstep(0.04, 0.2, s);
  m = mix(m, mix(m, cMain, 0.5), rim*0.7);
  return vec4(m, smoothstep(-90.0, 90.0, d));
}
void main(){
  vec2 p = (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uXf.xy) / uXf.z;
  if (uPlatMode > 0.5) {   // 台面缓存：只画台面带，其余透明
    float fe = uPlat.y + uPlat2.x*(p.x - uGate.x)*(p.x - uGate.x), nearY = uPlat.z, faceE = uPlat.z + uPlat.w;
    fragColor = p.y > fe - 2.0 && p.y < faceE + 2.0 ? platShade(p, uPlatMode - 1.0, fe, nearY, faceE, mix(cFog, cSkyLow, 0.35)) : vec4(0.0);
    return;
  }
  vec3 c = stageFold(p);
  if (uMapA > 0.0) { vec4 m = mapLayer(p); c = mix(c, m.rgb, m.a*uMapA); }
  fragColor = vec4(c, 1.0);
}`;

/* 环境 FBO（可降分辨率）→ 场景 FBO；alpha 写 0（场景 alpha 只记演员覆盖，后期据此保护人物）。 */
export const FS_COPY = `#version 300 es
precision mediump float;
uniform sampler2D uSrc;
uniform vec2 uRes;
uniform vec2 uShift;      // 震屏（画布像素，GL 方向）
out vec4 fragColor;
void main(){ fragColor = vec4(texture(uSrc, (gl_FragCoord.xy - uShift)/uRes).rgb, 0.0); }`;

/* 地面贴花：kind 0 = 本机脚下识别色光圈；kind 1 = 点光在地面上的光斑（叠加）。 */
export const FS_DECAL = `#version 300 es
precision mediump float;
uniform float uKind;
uniform vec4 uCol;        // rgb + 强度 / 不透明度
uniform float uLine;      // 光圈线宽（uv 单位）
in vec2 vUv;
out vec4 fragColor;
void main(){
  vec2 q = vUv*2.0 - 1.0; float r = length(q);
  if (uKind < 0.5) {
    float aa = fwidth(r)*1.2;
    float ring = 1.0 - smoothstep(uLine*0.5 - aa, uLine*0.5 + aa, abs(r - (1.0 - uLine)));
    float fill = (1.0 - smoothstep(1.0 - uLine*2.0 - aa, 1.0 - uLine*2.0 + aa, r)) * 0.22;
    float a = clamp(ring + fill, 0.0, 1.0) * uCol.a;
    fragColor = vec4(uCol.rgb*a, a);
  } else {
    float a = exp(-r*r*3.2) * (1.0 - smoothstep(0.85, 1.0, r)) * uCol.a;
    fragColor = vec4(uCol.rgb*a, 0.0);
  }
}`;

/* 演员整体着色：uScratch = 这一个演员全部部件合成好的预乘图（与画布同尺寸，同一像素位置）。 */
export const FS_ACTOR = `#version 300 es
precision highp float;
uniform sampler2D uScratch;
uniform vec2 uRes;
uniform vec3 uAmb, uShadowN, uRimCol, uFogCol, uOutCol, uBounce, uSoulCol;
uniform float uAmbK, uRimK, uFogK, uOutW, uProtect, uSatKeep, uSoul, uFootY, uPk, uHeadR, uFade;
uniform vec2 uHeadC;      // 头部中心（设备像素，y 向下）
uniform vec2 uRimDir;     // 设备像素，y 向下（朝隙口）
uniform vec4 uLPos[4];    // 设备像素 x, y（y 向下）, 半径, 强度
uniform vec4 uLCol[4];
out vec4 fragColor;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
float mx3(vec3 c){ return max(c.r, max(c.g, c.b)); }
float mn3(vec3 c){ return min(c.r, min(c.g, c.b)); }
uniform sampler2D uNoise;
vec4 tap(vec2 offPx){ return texture(uScratch, (gl_FragCoord.xy + vec2(offPx.x, -offPx.y))/uRes); }
${GLSL_STATUS}
void main(){
  vec4 s = tap(vec2(0.0));
  float ao = 0.0;
  // 全不透明的内部像素不贡献外描边，八个相邻采样只用于边缘和透明处。
  if (s.a < 1.0) {
    for (int i = 0; i < 8; i++) {
      float an = float(i)*0.785398;
      vec2 offset = vec2(cos(an), -sin(an))*uOutW;
      ao = max(ao, textureLod(uScratch, (gl_FragCoord.xy + offset)/uRes, 0.0).a);
    }
  }
  vec2 P = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  // 常驻附着（特效规范 §5）：灼烧边缘火 / 易伤内缘紫光 / v3 冻伤寒霜与冻结冰光；uStat & uIceStat 全 0 时整段跳过
  vec4 st = (uStat.x + uStat.y + uStat.z + uIceStat.x + uIceStat.y > 0.0) ? statusFx(P, s.a) : vec4(0.0);
  if (s.a < 0.002 && ao < 0.002 && st.a < 0.002) discard;
  vec3 c0 = s.rgb / max(s.a, 1e-4);
  float L0 = luma(c0);
  float sat0 = mx3(c0) - mn3(c0);
  // 保护：肤色（暖、r > g > b、中等色度、偏亮）与高光、头部，染色和雾都减弱（人物不被压脏）
  float rb = c0.r - c0.b;
  float skin = smoothstep(0.40, 0.58, L0) * step(c0.b, c0.g + 0.02) * step(c0.g, c0.r + 0.01) * smoothstep(0.03, 0.10, rb) * (1.0 - smoothstep(0.38, 0.55, rb));
  float hi = smoothstep(0.66, 0.92, L0);
  float head = 1.0 - smoothstep(uHeadR*0.8, uHeadR*1.3, length(P - uHeadC));
  float prot = clamp(max(max(skin, hi), head*0.6), 0.0, 1.0) * uProtect;
  vec3 c = c0 * mix(vec3(1.0), uAmb, uAmbK*(1.0 - 0.8*prot));
  c = mix(c, c*uShadowN, (1.0 - L0)*0.30*(1.0 - prot));
  // 饱和度不低于原图的 uSatKeep（保亮度、只拉色度）
  float L1 = luma(c), sat1 = mx3(c) - mn3(c);
  c = L1 + (c - L1) * max(1.0, uSatKeep*sat0 / max(sat1, 1e-4));
  // 平台反光（脚下一段）
  c += uBounce * smoothstep(uFootY - 46.0*uPk, uFootY, P.y) * 0.07;
  // 朝隙口一侧的轮廓光："托"出剪影
  float aL = tap(uRimDir).a;
  c += uRimCol * s.a * (1.0 - aL) * uRimK;
  // 瞬时点光（剑光、枪口火、引爆）：正面一层补光 + 朝光一侧的边缘更亮
  for (int i = 0; i < 4; i++) {
    vec4 L = uLPos[i];
    if (L.w <= 0.0) continue;
    vec2 dv = P - L.xy;
    float att = L.w * exp(-dot(dv, dv)/(L.z*L.z)*2.2);
    vec2 dir = -dv / max(length(dv), 1.0);
    float aT = tap(dir*5.0*uPk).a;
    // 补光不把人物洗成一片白：越亮的地方加得越少（受击闪白另有动作层的闪白）
    c += uLCol[i].rgb * att * (0.22 + 0.5*(1.0 - aT)) * (1.0 - 0.5*L0);
  }
  // 虚弱：去饱和偏冷（常驻附着）
  if (uStat.w > 0.5) c = mix(c, vec3(luma(c))*vec3(0.9, 0.94, 1.06), 0.35);
  if (uStat.x > 0.001 || uStat.y > 0.001) c = burnBody(c, P, s.a);   // 灼烧对身体颜色的改动（灼烧 v2 小样 b / c：被火光从下往上照亮；现状 / a 原样返回）
  if (uIceStat.x > 0.001 || uIceStat.y > 0.001) c = iceBody(c, P, s.a);   // v3 冰系：冻伤自下而上结霜 / 冻结全身通透冰封折光（保护脸部可读）
  // 后排远近雾（头部保护：脸要读得清）
  c = mix(c, uFogCol, uFogK*(1.0 - 0.6*prot));
  // 星魂：冷光、半透明发光
  c = mix(c, c*0.55 + uSoulCol*0.75, uSoul*0.55);
  float oa = max(ao - s.a, 0.0) * mix(0.85, 0.7, uSoul);
  vec3 outc = mix(mix(uOutCol, uFogCol, uFogK), uSoulCol, uSoul);
  vec4 base = vec4(c*s.a + outc*oa*(1.0 - s.a), s.a + oa*(1.0 - s.a)*(1.0 - uSoul));
  fragColor = (st + base*(1.0 - clamp(st.a, 0.0, 1.0))) * uFade;
}`;

/* 没有常驻附着（灼烧 / 易伤 / 施放描边）时用的整体着色：statusFx 整段编掉（图形程序 2026-11-22，千灯集显帧账）。
 * statusFx 里有隐式导数采样（texture / fwidth），D3D 编译器没法按 uniform 分支跳过，会把它摊平成每个像素都跑（约 30 次采样）；
 * uStat 全 0 时它本来就返回 0，所以换这个程序输出逐像素不变（虚弱 uStat.w 仍在 main 里读）。 */
const ST_LINE = 'vec4 st = (uStat.x + uStat.y + uStat.z + uIceStat.x + uIceStat.y > 0.0) ? statusFx(P, s.a) : vec4(0.0);';
const BURN_LINE = 'if (uStat.x > 0.001 || uStat.y > 0.001) c = burnBody(c, P, s.a);';
const ICE_LINE = 'if (uIceStat.x > 0.001 || uIceStat.y > 0.001) c = iceBody(c, P, s.a);';
export const FS_ACTOR_LITE = (FS_ACTOR.includes(ST_LINE) ? FS_ACTOR.replace(ST_LINE, 'vec4 st = vec4(0.0);') : FS_ACTOR).replace(BURN_LINE, '').replace(ICE_LINE, '');

export const FS_POST = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uScene;
uniform sampler3D uLut;
uniform vec2 uRes;
uniform float uPost, uSeed, uActorLut, uBloom, uGrain, uDim;
uniform vec3 uVigCol;
// 特效的屏幕级瞬时量（特效规范 §2.3；全 0 / 1 时与改动前逐像素一致）：推镜（中心 uv、倍率）、闪光（中心 uv、半径（高度比例）、强度）、横向光条（中心 uv、强度、暗场）、泛光脉冲
uniform vec4 uZoom, uSfx, uStreak;
uniform vec3 uSfxC, uStreakC;
uniform float uBloomK;
out vec4 fragColor;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
void main(){
  vec2 uv0 = gl_FragCoord.xy/uRes;
  vec2 uv = uZoom.z > 1.0001 ? uZoom.xy + (uv0 - uZoom.xy)/uZoom.z : uv0;
  vec4 s = textureLod(uScene, uv, 0.0);
  vec3 c = s.rgb;
  float m = clamp(s.a, 0.0, 1.0);          // 演员覆盖
  if (uPost > 0.5) {
    if (uBloom > 0.5) {
      vec3 b = textureLod(uScene, uv, 3.0).rgb*0.55 + textureLod(uScene, uv, 5.0).rgb*0.45;
      c += max(b - vec3(0.58 - 0.18*uBloomK), 0.0)*(0.55 + 1.4*uBloomK);
    }
    // 高光肩部：最大分量超过 0.85 时按比例压回（保色相与饱和度；点光 / 泛光把人物推过 1 时不被 clamp 洗白）
    float mxc = max(c.r, max(c.g, c.b));
    if (mxc > 0.85) c *= (0.85 + 0.15*(1.0 - exp(-(mxc - 0.85)/0.15))) / mxc;
    vec3 g = texture(uLut, clamp(c, 0.0, 1.0)*(31.0/32.0) + 0.5/32.0).rgb;
    c = mix(g, c, m*(1.0 - uActorLut));    // 人物只吃一部分调色（不压平、不压暗肤色）
    float v = smoothstep(0.34, 0.80, length((uv - 0.5)*vec2(1.0, 0.72)));
    c = mix(c, c*uVigCol, v*0.55*(1.0 - 0.5*m));
    c += (hash(gl_FragCoord.xy + uSeed*17.13) - 0.5)*0.032*(1.0 - 0.6*m)*uGrain;
  }
  if (uSfx.w > 0.0 || uStreak.z > 0.0 || uStreak.w > 0.0) {
    vec2 fd = (uv0 - uSfx.xy)*vec2(uRes.x/uRes.y, 1.0);
    float fo = exp(-dot(fd, fd)/max(uSfx.z*uSfx.z, 1e-4));
    c *= 1.0 - uStreak.w*0.55*(1.0 - fo);                    // 暗场：焦点以外压暗
    c += uSfxC*uSfx.w*fo;                                     // 屏幕闪光（主题色）
    vec2 sd = uv0 - uStreak.xy;
    c += uStreakC*uStreak.z*(exp(-abs(sd.y)*uRes.y/5.0)*exp(-abs(sd.x)*2.4) + 0.25*exp(-abs(sd.y)*uRes.y/22.0)*exp(-abs(sd.x)*1.2));   // 横向光条
  }
  c *= 1.0 - uDim;                         // 场景压暗（页面盖在上面时用）
  fragColor = vec4(c, 1.0);
}`;
