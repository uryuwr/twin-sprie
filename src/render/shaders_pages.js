/* 页面场景的着色器（页面落地 v1，美术策划 2026-11-21；来源：doc/twin-spire/ui/页面重设计_v2/src/render.js 的 FS_ASTRO2 / FS_SKY2，制作人看过的草图）。
 *  - astro：地图 A 的星球地表，每幕一个程序（#define ACT 1–4，统一渲染坑 U1：不在一个着色器里靠 uniform 跳大段分支）。
 *    规则（制作人 2026-11-21）：地图背景只用"面"和"点"，不画任何与路线同类的线（同心环、放射刻度、扫描线、细亮线）。
 *  - sky：主页② 星盘仪背后的深空：底板是一片靛釉透镜（透过它看见身后的星空）、盘外朝光一侧光晕 / 背光一侧环境遮蔽、盘前浮台。
 *  口径与 FS_ENV 相同：画进环境 FBO（画质档分辨率），uXf 把设备像素换成设计坐标；暗场 / LUT / 暗角 / 颗粒交给后期（FS_POST）。
 */
const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uXf;             // 本目标的设备像素 → 设计坐标：p = (像素(y 向下) − xy) / z（与 FS_ENV 同一口径）
uniform float uT, uTideR, uTideK;
uniform sampler2D uNoise;
uniform vec3 cSkyTop, cSkyLow, cInner, cDeep, cThread, cFog, cMain, cPlat, cPorc, cEdge, cGold, cAccent, cShadow;
uniform vec3 cGround, cGroundDk, cLoc, cLocFog, cGateIn;
out vec4 fragColor;
const float PI = 3.14159265;
const float TAU = 6.2831853;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nR(vec2 uv){ return texture(uNoise, uv).r; }
float nG(vec2 uv){ return texture(uNoise, uv).g; }
float nRl(vec2 uv, float l){ return textureLod(uNoise, uv, l).r; }
float nGl(vec2 uv, float l){ return textureLod(uNoise, uv, l).g; }
vec2 dp(){ return (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uXf.xy) / uXf.z; }
float starL(vec2 p, float s, float th, float seed){
  vec2 g = p/s; vec2 c = floor(g); float h = hash(c + seed);
  vec2 off = vec2(hash(c + 7.1 + seed), hash(c + 3.7 + seed)) - 0.5;
  float d = length((fract(g) - 0.5 - off*0.7)*s);
  return step(th, h)*smoothstep(1.5, 0.2, d)*(0.4 + 0.6*hash(c + 1.3 + seed));
}
`;

/** 地图 A：第 act 幕的星球地表片元着色器源码。 */
export function fsAstro(act) {
  const n = Math.max(1, Math.min(4, act | 0)) || 1;
  return HEAD.replace('precision highp float;', '#define ACT ' + n + String.fromCharCode(10) + 'precision highp float;') + `
uniform float uPan, uFocusX, uZoom, uPlan, uSweepR, uSweepK;
uniform vec2 uCurP, uGateP;
const vec2 LDIR = vec2(-0.6247, -0.7809);   // 主光：左上（与隙口、白瓷面板的受光一致）
#if ACT == 1
// 翠澜星 · 潮汐草原：大块圆润的草原与潮池（随星潮慢慢涨落）+ 潮滩 + 荧光菌林（大块暗簇 + 稀疏荧光点）+ 少量浮岩（亮顶 + 右下投影）+ 南北走向的浮岩峡谷
// 只用低频：高度取 mip +1.4（去掉 60px 一档的碎纹），整幅读起来是几块大形，不是迷彩
const float SAT = 0.78, VIS = 0.62, LITK = 7.0;
const vec3 TINT = vec3(1.0);
float hgt(vec2 w, float l){ return nRl(w*0.00046, l + 1.4)*0.74 + nGl(w*0.00062 + 0.17, l + 2.2)*0.26; }
vec3 land(vec2 w, float l, float h, float lit, out vec3 em){
  em = vec3(0.0);
  float tide = 0.40 + 0.010*sin(uT*0.21);
  float sea = smoothstep(tide + 0.008, tide - 0.008, h);
  vec3 water = mix(mix(cSkyTop, cDeep, 0.58), mix(cSkyTop, cSkyLow, 0.32), smoothstep(tide - 0.16, tide, h));
  water += cThread*0.04*smoothstep(tide - 0.04, tide, h);
  float flats = smoothstep(tide - 0.004, tide + 0.010, h)*smoothstep(tide + 0.055, tide + 0.022, h);
  vec3 g = mix(cGroundDk, cGround, smoothstep(tide + 0.03, tide + 0.34, h));
  g = mix(g, mix(cLoc, cSkyTop, 0.22), 0.28*smoothstep(0.55, 0.75, nRl(w*0.0007 + 0.33, l + 1.0)));
  g = mix(g, mix(cAccent, cSkyLow, 0.45), flats*0.72);
  float grove = smoothstep(0.66, 0.74, nGl(w*0.0016 + 0.4, l + 1.2))*smoothstep(tide + 0.06, tide + 0.16, h);
  g = mix(g, mix(cGroundDk, cShadow, 0.55), grove*0.62);
  em += mix(vec3(0.42, 0.86, 0.92), vec3(0.86, 0.50, 0.82), step(0.75, hash(floor(w/14.0) + 0.7)))*starL(w, 14.0, 0.80, 3.0)*grove*0.42;
  float rk = smoothstep(0.80, 0.83, nRl(w*0.0013 + 0.61, l + 0.8))*(1.0 - sea);
  float rs = smoothstep(0.80, 0.83, nRl((w - vec2(26.0, 32.0))*0.0013 + 0.61, l + 0.8))*(1.0 - sea);
  g *= 1.0 - 0.28*rs*(1.0 - rk);
  g = mix(g, mix(cAccent, cPorc, 0.20), rk*0.80);
  float cx = 1720.0 + 150.0*sin(w.y*0.0042 + 0.6) + 70.0*(nRl(vec2(0.31, w.y*0.0021), l) - 0.5);
  float cd = w.x - cx;
  float gorge = smoothstep(74.0, 40.0, abs(cd));
  g = mix(g, mix(cShadow, cDeep, 0.35)*0.92, gorge*0.72);
  g += mix(cSkyLow, cMain, 0.5)*0.07*smoothstep(96.0, 74.0, abs(cd))*smoothstep(52.0, 74.0, abs(cd))*step(cd, 0.0);
  g = mix(g, water, sea);
  return g*(0.84 + 0.80*lit*(1.0 - sea));
}
#elif ACT == 2
// 城邦星 · 暖砂岩（非地球文化的阶梯城邦，黄昏）：宽台地（平台 + 缓坎，受光坎暖亮、背光坎冷暗，都是宽的面）+ 干河床 + 台上大小不一的街区方块与暖白灯烬
const float SAT = 1.0, VIS = 0.74, LITK = 2.4;
const vec3 TINT = vec3(1.10, 1.0, 0.88);   // 黄昏：整体往暖推（地面色本身 C 只有 10，压进深空靛后会变成灰紫）
float hraw(vec2 w, float l){ return nRl(w*0.00044 + 0.21, l + 1.2)*0.72 + nGl(w*0.00075 + 0.5, l + 2.0)*0.28; }
float hgt(vec2 w, float l){ float s = hraw(w, l)*6.0; return (floor(s) + smoothstep(0.45, 1.0, fract(s)))/6.0; }
vec3 land(vec2 w, float l, float h, float lit, out vec3 em){
  em = vec3(0.0);
  float hr = hraw(w, l);
  vec3 sand = mix(cGround, cMain, 0.18), sandDk = mix(cGroundDk, cGround, 0.35);
  vec3 g = mix(sandDk, sand, smoothstep(0.22, 0.75, h));
  g = mix(g, mix(sand, cMain, 0.30), 0.35*smoothstep(0.60, 0.95, h));
  g = mix(g, mix(cGroundDk, cShadow, 0.25), smoothstep(0.32, 0.20, hr)*0.65);
  float dist = smoothstep(0.54, 0.64, nRl(w*0.0009 + vec2(0.37, 0.11), l + 0.6))*smoothstep(0.40, 0.52, h);
  vec2 cg = w/22.0; vec2 ci = floor(cg); vec2 cf = fract(cg) - 0.5; float rr = hash(ci + 1.7);
  vec2 off = (vec2(hash(ci + 3.3), hash(ci + 6.1)) - 0.5)*0.18; float hs = 0.22 + 0.16*hash(ci + 8.2);
  vec2 bq = abs(cf - off) - vec2(hs, hs*(0.7 + 0.5*hash(ci + 2.9)));
  float blk = step(0.58, rr)*smoothstep(0.03, -0.03, max(bq.x, bq.y));
  float sh = step(0.58, rr)*smoothstep(0.03, -0.03, max(abs(cf.x - off.x - 0.08) - hs, abs(cf.y - off.y - 0.10) - hs))*(1.0 - blk);
  vec3 bc = mix(mix(cAccent, cGround, 0.66), cMain, 0.10 + 0.16*hash(ci + 9.1));
  g = mix(g, g*0.80, sh*dist);
  g = mix(g, bc, blk*dist*0.70);
  em += cAccent*step(0.88, hash(ci + 4.4))*smoothstep(0.12, 0.0, length(cf - off))*dist*0.50;
  return g*(0.90 + 0.75*clamp(lit, -0.25, 0.25));
}
#elif ACT == 3
// 冰洋星 · 极夜：暗海为主；只在近岸一圈有大块浮冰（缝宽而软、和海水只差一档）；浮冰边缘的点状生物荧光（冷蓝，慢闪）；雪原与冰棱脊（成面）；冰封殖民塔（深灰石板 + 长影）
const float SAT = 0.82, VIS = 0.60, LITK = 6.0;
const vec3 TINT = vec3(0.96, 1.0, 1.05);
float hgt(vec2 w, float l){
  float n = nRl(w*0.00050 + 0.41, l + 1.2)*0.66 + nGl(w*0.0008 + 0.13, l + 1.8)*0.34;
  float rid = 1.0 - abs(2.0*nGl(w*0.0016 + 0.77, l + 1.0) - 1.0);
  return n + 0.10*rid*rid*smoothstep(0.46, 0.62, n);
}
vec2 cellD(vec2 w, float s, out float id){
  vec2 g = w/s; vec2 i0 = floor(g); float b1 = 9.0, b2 = 9.0; vec2 bi = i0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 c = i0 + vec2(float(x), float(y)); vec2 o = vec2(hash(c + 0.3), hash(c + 5.1));
    float d = length(g - c - o);
    if (d < b1){ b2 = b1; b1 = d; bi = c; } else if (d < b2) b2 = d;
  }
  id = hash(bi + 2.2); return vec2(b1, b2 - b1);
}
vec3 land(vec2 w, float l, float h, float lit, out vec3 em){
  em = vec3(0.0);
  float seaL = 0.45;
  float sea = smoothstep(seaL + 0.008, seaL - 0.008, h);
  float id; vec2 cd = cellD(w, 110.0, id);
  float floeZone = smoothstep(seaL - 0.10, seaL - 0.035, h);
  float floe = step(0.40, id)*smoothstep(0.06, 0.18, cd.y)*floeZone;
  vec3 dark = mix(cDeep, cShadow, 0.45)*0.88;
  vec3 ice = mix(dark, mix(mix(cGround, cPorc, 0.25), cSkyLow, 0.30), 0.62 + 0.10*id);
  vec3 seaC = mix(dark, ice, floe);
  float bio = starL(w, 10.0, 0.74, 5.0)*smoothstep(0.20, 0.06, cd.y)*floeZone*(1.0 - floe);
  em += cAccent*bio*(0.65 + 0.35*sin(uT*0.9 + hash(floor(w/10.0))*6.28))*1.1;
  vec3 snow = mix(cGroundDk, mix(cGround, cPorc, 0.38), smoothstep(0.45, 0.72, h));
  vec2 tg = w/170.0; vec2 ti = floor(tg); vec2 tf = fract(tg) - 0.5; float th = hash(ti + 8.8);
  float isT = step(0.86, th)*(1.0 - sea);
  float tower = isT*smoothstep(0.065, 0.055, max(abs(tf.x), abs(tf.y)));
  vec2 sd = vec2(0.6, 0.8);
  float along = dot(tf, sd), across = abs(dot(tf, vec2(-sd.y, sd.x)));
  float tsh = isT*smoothstep(-0.01, 0.02, along)*smoothstep(0.42, 0.30, along)*smoothstep(0.06, 0.045, across)*(1.0 - tower);
  snow = mix(snow, snow*0.72, tsh);
  snow = mix(snow, mix(cShadow, cEdge, 0.5)*0.95, tower);
  vec3 g = mix(snow, seaC, sea);
  return g*(0.84 + 0.85*lit*(1.0 - sea));
}
#else
// 织星者核心 · 星界巨构：深空靛 + 淡星云 + 星点为底；白瓷同心巨环是几道"宽台"（每圈板宽约 150，分段、有缺口，明度压在中间调）；板面分格只靠明暗差（≤ 5%），没有缝线；板往右下投影；淡金微粒（点）
const float SAT = 0.85, VIS = 0.52, LITK = 0.0;
const vec3 TINT = vec3(1.0);
float hgt(vec2 w, float l){ return 0.5; }
float structure(vec2 w, float l, out float rf, out vec2 ti){
  vec2 C0 = vec2(4300.0, 520.0); vec2 dv = w - C0; float r = length(dv); float a = atan(dv.y, dv.x);
  float ringId = floor(r/340.0); rf = fract(r/340.0);
  float plate = smoothstep(0.10, 0.16, rf)*smoothstep(0.66, 0.60, rf);
  float sx = a*44.0/TAU + ringId*0.37; float seg = fract(sx);
  plate *= smoothstep(0.02, 0.05, seg)*smoothstep(0.98, 0.95, seg);
  plate *= step(0.25, hash(vec2(ringId, floor(sx)) + 1.3));
  ti = vec2(floor(sx), floor(rf*3.0) + ringId*7.0);
  return plate;
}
vec3 land(vec2 w, float l, float h, float lit, out vec3 em){
  em = vec3(0.0);
  vec3 g = mix(cDeep*0.70, cShadow*0.95, nRl(w*0.0007 + 0.3, l + 1.0));
  g = mix(g, mix(cInner, cLocFog, 0.35), 0.18*smoothstep(0.55, 0.85, nGl(w*0.0010, l + 1.0)));
  em += cThread*starL(w, 14.0, 0.93, 2.0)*0.30;
  float rf, rf2; vec2 ti, ti2;
  float body = structure(w, l, rf, ti);
  float shb = structure(w - vec2(22.0, 28.0), l, rf2, ti2);
  g *= 1.0 - 0.32*shb*(1.0 - body);
  vec3 pc = mix(mix(cGround, cPorc, 0.10), cGroundDk, 0.45)*(0.96 + 0.05*hash(ti));
  float shade = 0.86 + 0.16*(1.0 - smoothstep(0.12, 0.62, rf));
  g = mix(g, pc*shade, body);
  em += cGold*starL(w + 3.0, 23.0, 0.94, 9.0)*body*0.40;
  return g;
}
#endif
void main(){
  vec2 p = dp();
  vec2 sp = vec2(800.0, 450.0) + (p - vec2(800.0, 450.0))/uZoom;
  float dof = (smoothstep(150.0, 780.0, abs(sp.x - uFocusX)) + 0.30*smoothstep(240.0, 0.0, p.y))*(1.0 - uPlan);
  float l = 0.6 + 2.6*dof;
  vec2 w = vec2(sp.x + uPan*0.42, sp.y*1.18 - 40.0);
  float h = hgt(w, l);
  float lit = LITK > 0.0 ? clamp((h - hgt(w + LDIR*8.0, l))*LITK, -0.45, 0.45) : 0.0;
  vec3 em; vec3 g = land(w, l, h, lit, em);
  float L = dot(g, vec3(0.299, 0.587, 0.114));
  g = mix(vec3(L), g, SAT);
  g = mix(cDeep*0.80, g, VIS - 0.12*dof + 0.06*uPlan);
  g *= TINT;
  // 云影：低频大块（面），慢漂
  float cl = nRl(w*0.0009 + vec2(uT*0.004, uT*0.0015), 1.5);
  g *= 1.0 - 0.13*smoothstep(0.55, 0.78, cl);
  // 投影光池：当前位置附近亮一档、冷一点（星盘投影落在地表上的那块光；面，不是环）
  float pool = exp(-pow(length((p - uCurP)/vec2(560.0, 380.0)), 2.0));
  g = mix(g, g*1.16 + mix(cSkyLow, cThread, 0.5)*0.035, pool*(1.0 - uPlan)*0.85);
  // 首领：虫洞门在地表上的暗涡（门环由节点自己画）
  vec2 gd = (p - uGateP)/vec2(1.0, 0.82); float gr = length(gd);
  float sw = nR(vec2(atan(gd.y, gd.x)/TAU*3.0 + gr*0.004 - uT*0.02, gr*0.003));
  g = mix(g, cGateIn*(0.72 + 0.25*sw), 0.62*exp(-gr/130.0));
  // 推进 / 总览转场：一道宽 150 的亮"面波"从当前位置推开
  g += mix(cSkyLow, cThread, 0.6)*uSweepK*exp(-pow((length(p - uCurP) - uSweepR)/150.0, 2.0))*0.10;
  g += em*(1.0 - 0.45*dof);
  g += cThread*starL(p + vec2(uPan*0.1, 0.0), 26.0, 0.955, 7.0)*0.10;
  g *= 1.0 - 0.26*smoothstep(0.55, 1.08, length((p - vec2(800.0, 470.0))/vec2(900.0, 560.0)));
  fragColor = vec4(g, 1.0);
}
`;
}

/** 主页②：星盘仪背后的深空 + 底板透镜 + 盘前浮台。 */
export const FS_SKY = HEAD + `
uniform vec2 uV, uL;
uniform vec3 uDial;
uniform float uHalo, uPlate, uLens;
uniform vec4 uStand, uFeet;
const vec3 IND = vec3(0.114, 0.133, 0.271), IND2 = vec3(0.169, 0.192, 0.388);
vec3 sky(vec2 p, float lens){
  vec3 c = mix(cDeep*0.72, cDeep*0.34, smoothstep(0.0, 900.0, p.y));
  float n1 = nR(p*0.0009 + vec2(0.11, uT*0.0006)); float n2 = nG(p*0.0019 + 0.3);
  vec2 ax = normalize(uDial.xy - uL); float along = dot(p - uL, ax); float across = dot(p - uL, vec2(-ax.y, ax.x));
  float band = exp(-pow(across/280.0, 2.0))*smoothstep(-200.0, 300.0, along);
  c = mix(c, mix(cInner, cAccent, n2), smoothstep(0.42, 0.86, n1*0.7 + n2*0.3)*band*0.55);
  c += mix(cSkyLow, cThread, 0.5)*band*0.035;
  float sk = 1.0 + 0.9*lens;
  c += cThread*(starL(p, 24.0, 0.91, 1.0)*0.6 + starL(p, 10.0, 0.975 - 0.02*lens, 2.0)*0.35 + starL(p, 60.0, 0.85, 5.0)*0.5)*sk;
  c += cMain*exp(-length(p - uL)/700.0)*0.20;
  return c;
}
void main(){
  vec2 p = dp();
  vec2 d = p - uDial.xy; float r = length(d) + 1e-3;
  float inPlate = uLens*smoothstep(uPlate + 1.5, uPlate - 1.5, r);
  vec2 ps = mix(p, uDial.xy + d*0.80, inPlate);
  vec3 c = sky(ps, inPlate);
  vec2 ld = normalize(uL - uDial.xy);
  float side = dot(d/r, ld);
  // 靛釉透镜：底板内染靛、左上亮右下暗的釉面渐变，内缘一圈釉光（面）
  vec3 enamel = mix(IND, IND2, 0.5 + 0.5*side*smoothstep(0.0, uPlate, r));
  c = mix(c, c*0.62 + enamel*0.60, inPlate*0.80);
  c += mix(cThread, cMain, 0.5)*inPlate*exp(-pow((uPlate - r - 10.0)/14.0, 2.0))*max(side, 0.0)*0.16;
  c += cThread*inPlate*exp(-r/(uPlate*0.55))*0.035;
  // 盘外：朝光一侧的光晕 + 背光一侧的环境遮蔽
  float out_ = r - uDial.z;
  float halo = step(0.0, out_)*uHalo;
  c += mix(cSkyLow, cMain, 0.5)*exp(-max(out_, 0.0)/110.0)*0.17*halo*(0.45 + 0.55*side);
  c *= 1.0 - 0.30*exp(-max(out_, 0.0)/70.0)*halo*max(-side, 0.0);
  // 星潮：从盘心外扩
  c += cThread*uTideK*exp(-pow((r - uTideR)/60.0, 2.0))*0.07*(1.0 - 0.6*inPlate);
  // 盘前浮台 = 织星台碎片（主页人物 v2，美术策划 2026-11-21；制作人："底部圆盘和背景不够协调"）。与星盘仪同一设计语言：
  //   白瓷顶面（朝星盘一侧受光、釉面微拱）+ 外圈描金双线与刻度 + 一道分段靛釉嵌片 + 有厚度的侧面（金唇线 → 白瓷 → 沉入靛）
  //   + 朝光一侧的轮廓光；台下淡淡的光雾与星屑托底（台面完整，不做断口）；人物脚下环境光遮蔽（uFeet = 演员脚底锚点）。
  //   每一项都在包围盒内衰减到 0（不留硬边）；按区域 if，盘外像素不算。
  if (uStand.z > 0.0 && abs(p.x - uStand.x) < uStand.z*1.45 && p.y > uStand.y - uStand.w*1.3 && p.y < uStand.y + uStand.w + 150.0) {
    float T = uStand.w*0.62;
    vec2 q = (p - uStand.xy)/uStand.zw;
    float th = atan(q.y, q.x);
    float rr = 1.0 + 0.012*sin(th*5.0 + 1.3) + 0.008*sin(th*11.0 + 0.4);
    float e = length(q)/rr;
    float win = smoothstep(1.45, 1.15, abs(q.x));
    float topM = smoothstep(1.0, 0.985, e);                        // 完整的台面（制作人：右端断口读成渲染截断 → 不再做断口）
    vec2 qs = (p - uStand.xy - vec2(0.0, T))/uStand.zw;
    float es = length(qs)/rr;
    float sideM = smoothstep(1.0, 0.985, es)*step(0.0, q.y)*(1.0 - topM);
    vec2 Ld = normalize(uDial.xy - uStand.xy);
    float below = max(p.y - uStand.y - T - uStand.w*sqrt(max(0.0, 1.0 - q.x*q.x)), 0.0);
    float under = exp(-below/46.0)*exp(-q.x*q.x*1.6)*win*(1.0 - topM)*(1.0 - sideM)*step(uStand.y, p.y);
    c += mix(cThread, cMain, 0.4)*under*0.06;
    c += cThread*starL(p, 5.0, 0.90, 7.0)*under*0.8;
    if (sideM > 0.0) {
      float yy = clamp((p.y - (uStand.y + uStand.w*sqrt(max(0.0, 1.0 - q.x*q.x))))/T, 0.0, 1.0);
      vec3 sc = mix(mix(cPorc, cPlat, 0.30), mix(IND2, IND, 0.5), smoothstep(0.20, 1.0, yy));
      sc *= 0.80 + 0.20*clamp(0.5 + q.x*0.5, 0.0, 1.0);
      sc = mix(sc, cGold, exp(-pow(yy/0.08, 2.0))*0.9);
      sc *= 1.0 - 0.28*smoothstep(0.03, 0.0, abs(fract(q.x*3.5 + 0.5) - 0.5))*smoothstep(0.25, 0.55, yy);
      c = mix(c, sc, sideM);
    }
    if (topM > 0.0) {
      float lit = clamp(0.5 + 0.5*dot(normalize(q*vec2(1.0, 3.0) + 1e-4), Ld), 0.0, 1.0);
      vec3 tc = mix(mix(cPorc, cPlat, 0.30), cPorc, lit)*0.84;        // 比星盘仪盘缘略暗一档：人物（白裙）站上去要分得开
      tc *= 0.94 + 0.06*(1.0 - e*e);
      float px = 2.4/uStand.z;
      float seg = abs(fract((th + 3.14159)/6.28318*8.0 + 0.06) - 0.5);
      float band = smoothstep(0.655, 0.665, e)*smoothstep(0.735, 0.725, e)*smoothstep(0.035, 0.06, seg);
      tc = mix(tc, mix(IND2, IND, 0.35) + cThread*0.06*lit, band*0.85);
      float g1 = exp(-pow((e - 0.885)/px, 2.0)) + exp(-pow((e - 0.94)/(px*0.8), 2.0))*0.8 + exp(-pow((e - 0.64)/(px*0.7), 2.0))*0.6 + exp(-pow((e - 0.75)/(px*0.7), 2.0))*0.6;
      float ti = fract((th + 3.14159)/6.28318*36.0);
      float tk = smoothstep(0.06, 0.0, abs(ti - 0.5))*step(0.885, e)*step(e, mix(0.915, 0.94, step(0.5, fract((th + 3.14159)/6.28318*12.0 + 0.04))));
      tc = mix(tc, cGold*(0.72 + 0.30*lit), clamp(g1 + tk, 0.0, 1.0));
      vec2 f1 = (p - uFeet.xy)/vec2(52.0, 12.0), f2 = (p - uFeet.zw)/vec2(56.0, 13.0);
      float ao = exp(-dot(f1, f1)*1.4)*step(1.0, uFeet.x) + exp(-dot(f2, f2)*1.4)*step(1.0, uFeet.z);
      tc *= 1.0 - 0.34*clamp(ao, 0.0, 1.0);
      tc += mix(cThread, cMain, 0.5)*0.06*exp(-length(p - uDial.xy)/520.0);
      tc = mix(tc, IND2, 0.05 + 0.10*smoothstep(-0.2, 1.0, -q.x));    // 背光一侧（左）稍沉入夜色
      float rim = smoothstep(0.955, 0.985, e)*clamp(dot(normalize(q + 1e-4), Ld)*1.3, 0.0, 1.0);
      tc += mix(cThread, cMain, 0.4)*rim*0.45;
      c = mix(c, tc, topM);
    }
  }
  fragColor = vec4(c, 1.0);
}
`;

/** 局内 / 局外页面底「隙光帷幕」（UI 美术 + 前端 2026-11-21；制作人："页面背景不要违和的生图，能纯程序最好"）。
 *  替换旧 page 场景（折隙壁 + 远端的窗：窗里那团远景在页面上读成一块贴图，弯曲的星丝又和界面抢线）。
 *  只用"面"和"点"：上浅下深的靛底 → 两层低频星云（mip 取大形，不出迷彩，美术坑 RD2-3）→ 一条斜向银河带（面）→ 内容身后的聚光（隙口光）
 *  → 三档星点 → 可选的透镜门（虫洞 / 碎片 / 星匣：盘内是透镜里的星空，盘缘是一圈高斯光，不是细线）→ 四边暗角。
 *  参数（setScene / setParams，S.cur）：V 聚光中心、L 光从哪来（银河带方向 L → V）、warm 暖光比例（营地篝火）、dial [x, y, r] + plate + lens + halo（透镜门）。
 *  静帧：页面场景 fps 0，只在切换 / 参数变时画一次（待机 0 循环）；uT 不参与。 */
export const FS_VEIL = HEAD + `
uniform vec2 uV, uL;
uniform vec3 uDial;
uniform float uHalo, uPlate, uLens, uWarm;
void main(){
  vec2 p = dp();
  vec3 c = mix(cDeep*0.86, cDeep*0.40, smoothstep(-120.0, 1000.0, p.y));
  float n1 = nRl(p*0.00052 + vec2(0.37, 0.11), 2.4);
  float n2 = nGl(p*0.00105 + vec2(0.13, 0.71), 2.0);
  vec2 ax = normalize(uV - uL + vec2(1e-3, 0.0));
  float across = dot(p - uV, vec2(-ax.y, ax.x));
  float ac = across/380.0; float band = exp(-ac*ac);
  float neb = smoothstep(0.36, 0.86, n1*0.62 + n2*0.38);
  c = mix(c, mix(cInner, cAccent, n2)*0.92, neb*(0.14 + 0.30*band));
  c += mix(cSkyLow, cThread, 0.5)*band*0.030;
  vec2 fq = (p - uV)/vec2(600.0, 400.0);
  vec3 glowC = mix(mix(cThread, cMain, 0.45), vec3(1.0, 0.70, 0.40), uWarm);
  c += glowC*exp(-dot(fq, fq)*1.5)*(0.15 + 0.05*uWarm);
  float sk = 0.65 + 0.55*band;
  c += cThread*(starL(p, 22.0, 0.93, 1.0)*0.42 + starL(p, 9.0, 0.986, 2.0)*0.22 + starL(p, 58.0, 0.86, 5.0)*0.55)*sk;
  if (uLens > 0.0 && uPlate > 0.0) {
    vec2 d = p - uDial.xy; float r = length(d) + 1e-3;
    float inP = uLens*smoothstep(uPlate + 2.0, uPlate - 2.0, r);
    vec2 ps = uDial.xy + d*0.70;
    float t = r/uPlate;
    vec3 inner = mix(cInner*0.50 + cMain*0.22, cDeep*0.16, smoothstep(0.0, 0.9, t));   // 门心偏本幕主色，向外沉入深空
    inner += mix(cInner, cAccent, 0.4)*0.10*smoothstep(0.3, 0.9, nRl(ps*0.002 + 0.5, 1.5));
    inner += cThread*(starL(ps, 13.0, 0.95, 9.0)*0.85 + starL(ps, 38.0, 0.84, 11.0)*0.65);
    inner += mix(cMain, cThread, 0.55)*exp(-t*t*10.0)*0.50;                                // 门心光
    inner *= 1.0 - 0.38*smoothstep(0.72, 1.0, t);                                          // 视界：门缘内侧一圈更暗，衬出盘缘的光
    c = mix(c, inner, inP);
    float rq = (r - uPlate)/24.0; c += mix(cThread, cMain, 0.5)*exp(-rq*rq)*0.20*uLens;
    c += mix(cSkyLow, cMain, 0.5)*exp(-max(r - uPlate, 0.0)/170.0)*0.10*uHalo*step(uPlate, r);
  }
  vec2 vq = (p - vec2(800.0, 450.0))/vec2(980.0, 640.0);
  c *= 1.0 - 0.36*smoothstep(0.55, 1.15, length(vq));
  fragColor = vec4(c, 1.0);
}
`;

/** 两个页面场景各自要的 uniform（stage.js 每次画环境前调一次；p = 场景当前参数 S.cur）。 */
export function pageUniforms(gl, u, p, t) {
  const f1 = (n, v) => { if (u[n]) gl.uniform1f(u[n], v); };
  const f2 = (n, v) => { if (u[n] && v) gl.uniform2f(u[n], v[0], v[1]); };
  f1('uPan', p.pan || 0); f1('uFocusX', p.focusX == null ? 700 : p.focusX); f1('uZoom', p.zoom || 1); f1('uPlan', p.plan || 0);
  f1('uSweepR', p.sweepR || 0); f1('uSweepK', p.sweepK || 0);
  f2('uCurP', p.curP || [560, 450]); f2('uGateP', p.gateP || [2400, 450]);
  f2('uV', p.V || [660, 470]); f2('uL', p.L || [-60, -100]);
  if (u.uDial) { const d = p.dial || [0, 0, 0]; gl.uniform3f(u.uDial, d[0], d[1], d[2]); }
  f1('uPlate', p.plate || 0); f1('uLens', p.lens || 0); f1('uHalo', p.halo || 0); f1('uWarm', p.warm || 0);
  if (u.uStand) { const s = p.stand || [0, 0, 0, 0]; gl.uniform4f(u.uStand, s[0], s[1], s[2], s[3]); }
  if (u.uFeet) { const f = p.feet || [0, 0, 0, 0]; gl.uniform4f(u.uFeet, f[0], f[1], f[2], f[3]); }
  void t;
}
