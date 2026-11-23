/* 战场精修 v2（场景 / 渲染美术 2026-11-23；小样 doc/twin-spire/art/战场精修_v1/index.html）。开关：URL ?stagelook=v2 或 __tsStage.setLook('v2')；缺省 v1 = 现状，逐像素不变。
 * 方法：知识库 美术风格/方法论_特效精修.md（五类诊断、一主二三中稀疏小、形内流动、受光、粒子少而有物理）+ 方法论_卡面招式定格.md（最亮点 / 最暗区、前后遮挡、头粗尾细、辉光）迁到战场：
 *   远景  暗角（四角压向深空靛）→ 穹壁光幕（三道螺旋光幕，近喉部宽、远处细，形内按热度 + 噪声走三阶渐变）→ 隙口光（全画面唯一最亮区，坐在地平线正中）+ 两道光柱（只在 y < 250）→ 本星天象（≤ 1，首领战不放）
 *   中景  每幕自己的标志物（剪影，背光、上沿一线受光边，压在隙口光晕前 = 前后遮挡）→ 地平线雾（越近隙口越亮）；首领战：虫洞门（门内深靛 = 最暗区，衬白色首领）
 *   近景  台面受光（远沿正中最亮、两侧与前沿渐暗）+ 透视空间里的材质（每幕一种：苔 / 石板缝 / 冰裂与霜 / 同心刻线）+ 隙口光在台面上的纵向反光
 *   前景  画框左右边缘的近景剪影（草叶 / 灯杆与布条 / 冰凌 / 白瓷环段），压在演员之上、只在边缘 110 px 内
 *   氛围  每幕一种粒子，远近两层（远层在演员后、近层在演员前），≤ 16 个，有物理：草籽随阵风、灯烬浮力上升加速、海雪阻力落到终速、微粒守角动量旋进隙口；星潮扫过时被推开
 *   人物  轮廓光换成隙口光色、离隙口越近越强；台面反光更亮、带本幕台面色（只改 uniform，不改 FS_ACTOR）
 * 性能：远中景 + 前景两张图在换幕 / 换尺寸 / 换开关时各烘一次（环境 FBO 分辨率）；台面的受光与材质进已有的台面缓存（同样只在重建时算）；
 *   每帧只多：环境里一次 texelFetch、前景两块边缘剪裁区一次采样、粒子 ≤ 16 个实例两次绘制。不起循环，跟舞台的帧走（省电时粒子定格）。
 * 回退：画质 low、v2 程序编译失败、没有 WebGL2（整个舞台不在）→ 现状。
 */
import { PALETTE } from './palette_data.js';
import { parseColor, mixv, actKey } from './palette.js';
import { foldDist } from './tide.js';

/* ───────── FS_ENV → FS_ENV2：按锚点插入（FS_ENV 本身一个字不改，缺省程序逐像素不变）───────── */
const UNI = `
uniform sampler2D uL2Tex;     // v2 远中景层（烘焙，预乘：c = c·(1 − a) + rgb；rgb 可以超过 a = 加光）
uniform float uL2Mode;        // 0 = 正常帧；1 = 烘焙远中景；2 = 烘焙前景
uniform float uL2Act, uL2Boss;
uniform vec3 cL2Core, cL2Land, cL2Lamp, cL2Dark, cL2Fog, cL2Door;
uniform vec4 uL2K;            // 台面反光, 穹壁光幕, 暗角, 隙口光`;

const FUNCS = `
void l2Over(inout vec4 o, vec3 c, float a){ a = clamp(a, 0.0, 1.0); o.rgb = o.rgb*(1.0 - a) + c*a; o.a += a*(1.0 - o.a); }
float l2N(vec2 uv){ return nR(uv)*0.62 + nG(uv*1.9 + 0.37)*0.38; }
vec2 l2Core(){ return uGate + vec2(0.0, 6.0); }
// 首领清空区（主基调 §2.1：x 1000–1460 · y 100–600 不放碎片 / 天象）
float l2Clear(vec2 p){ return 1.0 - uL2Boss*smoothstep(960.0, 1000.0, p.x)*smoothstep(1500.0, 1460.0, p.x)*smoothstep(640.0, 600.0, p.y); }
// 越靠近隙口受光越强（剪影上沿受光边的强度）
float l2Face(vec2 p){ return 0.35 + 0.65*exp(-abs(p.x - uGate.x)/430.0); }
// 穹壁光幕：极坐标里的螺旋带，近喉部宽、远处细（头粗尾细）
float l2Band(float th, float lz, float a0, float w0, float tw){
  float a = th - tw*(lz - 5.2);
  float da = abs(mod(a - a0 + PI, TAU) - PI);
  float w = w0*mix(1.0, 0.28, smoothstep(4.8, 7.0, lz));
  return exp(-(da/w)*(da/w))*smoothstep(4.3, 5.1, lz);
}
// 剪影：上沿 y = top，背光；颜色随离地平线的高度往雾色走（空气透视），上沿一线受光边
void l2Sil(inout vec4 o, vec2 p, float top, float aer, float face, float slope, float H){
  float d = (p.y - top)/sqrt(1.0 + slope*slope);
  float m = smoothstep(-0.7, 0.7, d)*smoothstep(H + 26.0, H + 4.0, p.y);
  if (m <= 0.0) return;
  vec3 c = mix(cL2Land, cL2Fog, clamp(aer + 0.5*smoothstep(top, H + 8.0, p.y), 0.0, 1.0));
  c = mix(c, cL2Core, smoothstep(2.6, 0.5, d)*face*0.55);
  l2Over(o, c, m);
}
// 浮岛：起伏的草顶 + 往下收窄的岩根（下缘变淡、化几粒星屑）+ 朝隙口一侧的雾瀑；岩体朝隙口一侧亮、背光侧深（受光，不是平涂）
float l2Disc(vec2 p, vec2 c, float r);
void l2Islet(inout vec4 o, vec2 p, vec2 c, float s, float aer){
  vec2 r = (p - c)/(vec2(120.0, 22.0)*s);
  if (abs(r.x) > 1.6 || r.y < -1.8 || r.y > 8.0) return;
  float side = sign(uGate.x - c.x);
  float topY = -0.92*sqrt(max(0.0, 1.0 - r.x*r.x)) + 0.12*(nG(vec2(p.x*0.03/s, c.x*0.01)) - 0.5);
  float cap = smoothstep(-0.07, 0.07, r.y - topY)*step(r.y, 0.30)*smoothstep(1.03, 0.95, abs(r.x));
  float dep = clamp(r.y/6.0, 0.0, 1.0);
  float hw = 0.95*pow(1.0 - dep, 1.3) + 0.12*(nG(vec2(r.y*0.6 + c.x*0.01, 0.7)) - 0.5);
  float root = step(0.0, r.y)*smoothstep(0.05, -0.05, abs(r.x + 0.12*sin(r.y*1.4)) - hw);
  float m = max(cap, root*smoothstep(1.0, 0.5, dep));
  float lit = smoothstep(-0.9, 0.9, r.x*side);
  vec3 rock = mix(mix(cL2Dark, cL2Land, 0.45), mix(cL2Land, cL2Fog, 0.35), lit);
  rock *= 0.92 + 0.12*nG(vec2(p.x*0.06, p.y*0.012));
  rock = mix(rock, cL2Dark, dep*0.3);
  vec3 grass = mix(cGroundDark, cGround, 0.25 + 0.6*lit);
  vec3 col = mix(rock, grass, cap*step(r.y, 0.06));
  float rimTop = smoothstep(0.22, 0.0, r.y - topY)*cap;
  float rimSide = smoothstep(hw - 0.14, hw - 0.02, abs(r.x + 0.12*sin(r.y*1.4)))*step(0.0, r.x*side)*root;
  col = mix(col, cL2Core, clamp(rimTop*0.6 + rimSide*0.45, 0.0, 1.0)*l2Face(p));
  col = mix(col, cL2Fog, aer);
  float wx = (p.x - (c.x + side*88.0*s))/(12.0*s);
  float fall = exp(-wx*wx)*smoothstep(-0.2, 0.6, r.y)*smoothstep(7.5, 1.5, r.y)*(1.0 - m);
  vec2 sg = floor(p/6.0);
  float dust = step(0.9, hash(sg + c))*smoothstep(0.55, 0.9, dep)*step(abs(r.x), 0.8)*l2Disc(fract(p/6.0)*6.0, vec2(3.0), 0.9);
  l2Over(o, col, m*0.96);
  l2Over(o, mix(cL2Fog, cL2Core, 0.35), fall*0.26);
  l2Over(o, mix(cL2Fog, cL2Core, 0.5), dust*0.7);
}
float l2Disc(vec2 p, vec2 c, float r){ return smoothstep(r + 0.9, r - 0.9, length(p - c)); }
// 本星天象（≤ 1；首领战不放）
void l2Astro(inout vec4 o, vec2 p, int act){
  if (uL2Boss > 0.5) return;
  vec2 lc = l2Core();
  if (act == 1) {        // 两轮淡月：朝隙口一侧亮
    for (int i = 0; i < 2; i++) {
      vec2 c = i == 0 ? vec2(1318.0, 132.0) : vec2(1372.0, 102.0); float r = i == 0 ? 17.0 : 9.0;
      float m = l2Disc(p, c, r); if (m <= 0.0) continue;
      float lit = dot(normalize(p - c + 0.001), normalize(lc - c));
      l2Over(o, mix(mix(cSkyLow, cSkyTop, 0.3), cL2Core, smoothstep(-0.3, 0.8, lit)), m*0.62);
    }
  } else if (act == 2) { // 挂在穹顶薄处的光环巨行星（宽 ≤ 128）：环的后半在星体后、前半压在星体前
    vec2 c = vec2(1330.0, 138.0); float R = 36.0;
    vec2 q = p - c; float cs = cos(-0.26), sn = sin(-0.26); vec2 e = vec2(cs*q.x - sn*q.y, sn*q.x + cs*q.y);
    float rr = length(e/vec2(62.0, 12.0));
    float ring = smoothstep(0.16, 0.06, abs(rr - 1.0))*0.55 + smoothstep(0.09, 0.0, abs(rr - 0.84))*0.25;
    vec3 rc = mix(cL2Lamp, cSkyLow, 0.35);
    if (e.y < 0.0) l2Over(o, rc, ring*0.7);
    float m = l2Disc(p, c, R);
    if (m > 0.0) {
      float lit = dot(normalize(q + 0.001), normalize(lc - c));
      vec3 b = mix(mix(cSkyTop, cL2Dark, 0.3), mix(cSkyLow, cL2Lamp, 0.4), smoothstep(-0.5, 0.9, lit));
      b = mix(b, b*0.86, smoothstep(0.4, 0.6, fract(e.y*0.09 + 0.3)));                       // 云带
      l2Over(o, b, m*0.78);
    }
    if (e.y >= 0.0) l2Over(o, rc, ring*0.75);
  } else if (act == 3) { // 小而冷的白矮星
    vec2 c = vec2(1262.0, 112.0); float d = length(p - c);
    o.rgb += mix(cThread, cL2Lamp, 0.4)*(0.55*exp(-d/13.0) + 0.15*exp(-d/46.0));
    l2Over(o, mix(cThread, vec3(1.0), 0.6), l2Disc(p, c, 3.6));
  }
}
// 每幕的标志物（地点带 y 230–330；中间留出隙口光）
void l2Land(inout vec4 o, vec2 p, int act, float H){
  float clr = l2Clear(p);
  float gap = smoothstep(70.0, 260.0, abs(p.x - uGate.x));
  if (act == 1) {
    // 圆润起伏的丘陵（两道，远的淡）+ 一主一小两座浮岛
    float t1 = H - (8.0 + 26.0*nR(vec2(p.x*0.0011 + 0.21, 0.21)) + 9.0*nG(vec2(p.x*0.004, 0.4)))*gap;
    float t2 = H - (4.0 + 16.0*nR(vec2(p.x*0.0019 + 0.55, 0.63)))*gap;
    l2Sil(o, p, t1, 0.58, l2Face(p)*0.6, 0.0, H);
    l2Sil(o, p, t2, 0.34, l2Face(p)*0.8, 0.0, H);      // 后排头部区（x 172–258 · y 292–358）背后要比头暗：ΔL ≥ 15（battle_unified）
    vec4 isl = vec4(0.0);
    l2Islet(isl, p, vec2(548.0, 192.0), 0.8, 0.16);
    l2Islet(isl, p, vec2(1210.0, 242.0), 0.36, 0.5);
    isl *= mix(1.0, clr, step(900.0, p.x));
    o = isl + o*(1.0 - isl.a);
  } else if (act == 2) {
    // 右：直线阶梯的城邦（台地逐级抬高、平顶楼阁与高塔、零星暖白纸灯）；左：石拱桥一段
    if (p.x > 920.0) {
      float lv = floor(clamp((p.x - 930.0)/92.0, 0.0, 6.0));
      float cw = 15.0 + 15.0*step(0.5, hash(vec2(floor(p.x/64.0), 2.3)));   // 楼宽不等（两档）
      float cell = floor(p.x/cw), fx = fract(p.x/cw);
      float bh = 6.0 + lv*10.0 + floor(hash(vec2(cell, cw))*3.0)*8.0;      // 台地逐级抬高（直线阶梯）
      bh += 26.0*step(0.9, hash(vec2(cell, 3.1 + cw)))*step(0.3, fx)*step(fx, 0.7);   // 平顶高塔
      bh *= smoothstep(920.0, 990.0, p.x);
      float top = H - bh;
      vec4 c = vec4(0.0);
      float aer = 0.22 + 0.4*exp(-abs(p.x - uGate.x)/260.0);    // 越近隙口越被光雾吃掉（空气透视）
      l2Sil(c, p, top, aer, l2Face(p), 0.0, H);
      float eL = smoothstep(1.4, 0.0, fx*cw), eR = smoothstep(1.4, 0.0, (1.0 - fx)*cw);
      c.rgb = mix(c.rgb, cL2Core, eL*0.22*c.a*l2Face(p));                // 朝隙口（左）的墙角一线亮
      c.rgb *= 1.0 - 0.12*eR;                                            // 背光的墙角暗
      vec2 wv = floor(p/vec2(5.0, 6.0));
      float lamp = step(0.968, hash(wv + 0.31))*step(top + 5.0, p.y)*step(p.y, H - 2.0);
      vec2 wc = (fract(p/vec2(5.0, 6.0)) - 0.5)*vec2(5.0, 6.0);
      c *= clr;
      o = c + o*(1.0 - c.a);
      o.rgb += cL2Lamp*lamp*clr*(0.55*smoothstep(1.7, 0.5, length(wc)) + 0.12*exp(-length(wc)/3.0));   // 暖白纸灯：加光，不是贴色点
    }
    if (p.x < 660.0 && p.x > 40.0) {
      float deck = H - 50.0;
      float sp = 116.0, fr = fract((p.x - 40.0)/sp);
      float arch = H - 6.0 - 32.0*sqrt(max(0.0, 1.0 - pow(fr*2.0 - 1.0, 2.0)*1.18));
      float pier = step(abs(fr - 0.5), 0.5)*smoothstep(0.075, 0.06, min(fr, 1.0 - fr));
      bool inB = (p.y > deck && p.y < arch) || (p.y > deck && pier > 0.5);
      float e = smoothstep(40.0, 70.0, p.x)*smoothstep(660.0, 620.0, p.x);
      if (inB) {
        vec3 c = mix(cL2Land, cL2Fog, 0.42 + 0.4*smoothstep(deck, H + 6.0, p.y));
        c = mix(c, cL2Core, smoothstep(2.4, 0.4, p.y - deck)*l2Face(p)*0.5);
        l2Over(o, c, e*smoothstep(H + 24.0, H + 4.0, p.y));
      }
      float lp = l2Disc(vec2(mod(p.x - 40.0, 58.0), p.y), vec2(29.0, deck - 5.0), 1.8)*e;
      l2Over(o, cL2Lamp, lp*0.9);
      o.rgb += cL2Lamp*0.22*exp(-length(vec2(mod(p.x - 40.0, 58.0) - 29.0, p.y - deck + 5.0))/5.0)*e;
    }
  } else if (act == 3) {
    // 尖冰棱山脊（左群高、右群矮）+ 一座冰封的殖民塔（深灰石板 + 两点冷光）+ 冰下零星的冷蓝微光点
    float best = -1.0, sl = 0.0, side = 0.0, bx = 0.0;
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float x0 = i < 5 ? 160.0 + fi*118.0 + 40.0*hash(vec2(fi, 2.0)) : 980.0 + (fi - 5.0)*150.0 + 50.0*hash(vec2(fi, 4.0));
      float h = (i < 5 ? 26.0 + 52.0*pow(hash(vec2(fi, 7.0)), 1.6) : 16.0 + 30.0*pow(hash(vec2(fi, 9.0)), 1.6))*smoothstep(60.0, 240.0, abs(x0 - uGate.x));
      float k = 1.1 + 2.6*hash(vec2(fi, 5.0));                    // 有的陡有的缓（不是一排等腰三角）
      k *= p.x > x0 ? 1.0 + 0.5*hash(vec2(fi, 6.0)) : 1.0;        // 两坡不对称
      float v = h - abs(p.x - x0)*k;
      if (v > best) { best = v; sl = k; side = sign(p.x - x0); bx = x0; }
    }
    float top = H - max(best, 0.0) + 2.0*(nG(vec2(p.x*0.08, 1.3)) - 0.5)*step(0.0, best);
    float d = (p.y - top)/sqrt(1.0 + sl*sl);
    float mm = smoothstep(-0.7, 0.7, d)*smoothstep(H + 26.0, H + 4.0, p.y)*mix(1.0, clr, step(900.0, p.x));
    if (mm > 0.0) {
      bool lit = side == sign(uGate.x - bx);                              // 朝隙口的那一面受光
      vec3 base = mix(cL2Land, cL2Fog, clamp(0.28 + 0.5*smoothstep(top, H + 8.0, p.y), 0.0, 1.0));
      vec3 col = lit ? mix(base, mix(cL2Fog, cL2Core, 0.35), 0.5) : mix(base*0.86, cL2Dark, 0.18);
      col = mix(col, cThread, smoothstep(16.0, 0.0, d)*(lit ? 0.32 : 0.12)*step(0.0, best));   // 冰棱尖上的冷光
      col = mix(col, cL2Core, smoothstep(2.4, 0.4, d)*l2Face(p)*(lit ? 0.7 : 0.2));          // 受光边
      l2Over(o, col, mm);
    }
    if (uL2Boss < 0.5 && p.x > 1078.0 && p.x < 1114.0 && p.y > 232.0) {
      vec3 tc = mix(cL2Dark, cL2Land, 0.35);
      tc = mix(tc, cL2Core, smoothstep(2.2, 0.3, 1114.0 - p.x)*0.35);
      tc = mix(tc, cL2Lamp, l2Disc(p, vec2(1096.0, 258.0), 2.2) + l2Disc(p, vec2(1092.0, 286.0), 1.8));
      float icic = step(p.y, 232.0 + 3.0 + 14.0*hash(vec2(floor(p.x/4.0), 1.0)));
      l2Over(o, mix(tc, cThread, icic*0.5), smoothstep(H + 22.0, H + 4.0, p.y));
    }
    vec2 gcell = floor(p/vec2(14.0, 8.0));
    float gl = step(0.975, hash(gcell + 0.7))*l2Disc(p, (gcell + 0.5)*vec2(14.0, 8.0), 1.3)*smoothstep(H - 6.0, H + 2.0, p.y)*smoothstep(H + 24.0, H + 10.0, p.y)*gap;
    o.rgb += cL2Lamp*gl*0.6;
  } else {
    // 白瓷同心巨环（以隙口为心，上半弧露出地平线；分段切削、淡金导光线）+ 地平线上的网格平台
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float rx = 310.0 + fi*250.0 + fi*fi*40.0, ry = rx*0.30;
      vec2 q = (p - uGate)/vec2(rx, ry);
      float e = length(q);
      float dpx = abs(e - 1.0)*length(p - uGate)/max(e, 1e-3);
      float wdt = 1.8 + fi*1.3;
      float an = atan(q.y, q.x);
      float seg = smoothstep(0.035, 0.06, abs(fract(an*12.0/TAU + fi*0.37) - 0.5));
      float m = smoothstep(wdt + 0.8, wdt - 0.8, dpx)*step(p.y, H + 2.0)*seg;
      if (m <= 0.0) continue;
      vec3 c = mix(cPorc, cL2Fog, 0.6 - fi*0.12);
      c = mix(c, cL2Core, smoothstep(wdt, wdt - 1.6, dpx)*step(e, 1.0)*0.4);
      c = mix(c, cGold, smoothstep(1.0, 0.2, abs(dpx - wdt*0.35))*0.35);
      l2Over(o, c, m*mix(1.0, 0.35, 1.0 - clr)*(0.5 + 0.1*fi)*smoothstep(-40.0, 120.0, p.y));
    }
    float gy = H - 12.0, inP = step(gy, p.y)*smoothstep(H + 20.0, H + 4.0, p.y)*gap;
    vec3 gc = mix(cL2Land, cL2Fog, 0.45);
    float grid = smoothstep(0.9, 0.2, abs(mod(p.x - uGate.x, 64.0) - 32.0) - 30.6)*0.25;
    gc = mix(gc, cL2Core, smoothstep(1.8, 0.3, p.y - gy)*0.5 + grid);
    l2Over(o, gc, inP*0.85*mix(1.0, 0.35, 1.0 - clr));
  }
}
// 首领：虫洞门（主基调 §2.5-7：圆心 (1230, 365)、rx 300、ry 220；门内深靛 = 全画面最暗区，衬白色守护者；门环白瓷细线 1.5 px、α .3）
vec4 l2Door(vec2 p){
  vec2 D = vec2(1230.0, 365.0), R = vec2(300.0, 220.0);
  vec2 q = (p - D)/R; float e = length(q);
  vec4 o = vec4(0.0);
  if (e > 1.25) return o;
  float an = atan(q.y, q.x);
  float sw = 0.5 + 0.5*sin(an*3.0 - log(max(e, 0.03))*6.5);
  vec3 inC = cL2Door;
  inC = mix(inC, mix(inC, cThread, 0.22), pow(sw, 4.0)*smoothstep(0.12, 0.9, e)*0.75);   // 很淡的旋入星丝（L ≤ 45）
  inC = mix(inC, cDeep*0.72, smoothstep(0.8, 0.0, e)*0.45);                               // 越往门心越深
  inC = mix(inC, mix(cThread, cL2Core, 0.5), smoothstep(0.86, 1.0, e)*0.16*(0.5 + 0.5*sin(an*2.0 + 1.0)));   // 门沿内侧一圈受光，朝隙口一侧亮
  l2Over(o, inC, smoothstep(1.0, 0.985, e)*0.94);
  float dpx = abs(e - 1.0)*length(p - D)/max(e, 1e-3);
  l2Over(o, mix(cPorc, cL2Core, 0.4), 0.12*exp(-dpx/9.0)*step(1.0, e));
  l2Over(o, cPorc, 0.32*smoothstep(1.5, 0.3, dpx));
  return o;
}
vec4 l2Back(vec2 p){
  vec4 o = vec4(0.0);
  float H = uPlat.x;
  int act = int(uL2Act + 0.5);
  vec2 lc = l2Core();
  float clr = l2Clear(p);
  // ① 暗角：四角与穹顶顶部压向深空靛（最暗区在四角）
  vec2 vq = (p - vec2(lc.x, lc.y + 50.0))/vec2(940.0, 610.0);
  l2Over(o, cL2Dark, smoothstep(0.30, 1.12, length(vq))*uL2K.z + smoothstep(200.0, -60.0, p.y)*0.22);
  // ② 穹壁光幕：三道螺旋光幕（一主两次），形内按热度 + 噪声走三阶渐变（FLOW）
  if (p.y < H + 6.0) {
    vec2 d = p - uGate; d.y /= uSquash;
    float r = max(length(d), 1.0), lz = log(r), th = atan(d.y, d.x);
    float heat = exp(-r/620.0);
    float band = l2Band(th, lz, -2.30, 0.36, 0.55) + 0.62*l2Band(th, lz, -0.78, 0.24, -0.45) + 0.34*l2Band(th, lz, -1.66, 0.12, 0.22);
    float n = l2N(vec2(th*0.9 + lz*0.32, lz*0.75 - th*0.18) + 0.11);
    float x = heat*1.05 + (n - 0.5)*0.5;
    vec3 col = x < 0.5 ? mix(cInner, cSkyLow, x*2.0) : mix(cSkyLow, cL2Core, clamp(x*2.0 - 1.0, 0.0, 1.0)*0.8);
    l2Over(o, col, clamp(band, 0.0, 1.0)*(0.14 + 0.40*heat)*smoothstep(H + 6.0, H - 50.0, p.y)*uL2K.y);
  }
  // ③ 两道光柱：从隙口往穹顶，只在 y < 250 出现（主基调 §2.2：战斗带不放光柱），沿柱的尘埃让它不是平涂
  { vec2 rd = p - lc; float rr = length(rd); float ph = atan(-rd.y, rd.x);
    float ray = exp(-pow((ph - 1.22)/0.045, 2.0)) + 0.7*exp(-pow((ph - 1.96)/0.06, 2.0));
    ray *= 0.5 + 0.9*nR(vec2(ph*9.0, rr*0.0025 + 0.3));
    o.rgb += cL2Core*ray*0.10*smoothstep(255.0, 150.0, p.y)*exp(-rr/900.0)*uL2K.w*clr; }
  // ④ 本星天象
  l2Astro(o, p, act);
  // ⑤ 隙口光：全画面唯一最亮区（芯 → 近晕 → 远晕 + 地平线被照亮的一线），之后的剪影压在它前面
  { vec2 cd = (p - lc)/vec2(1.0, 0.68); float cr = length(cd);
    vec3 g = cL2Core*(uL2K.w*(1.0*exp(-cr/17.0) + 0.26*exp(-cr/62.0)) + 0.10*exp(-cr/300.0));
    g += cL2Core*0.15*exp(-abs(p.y - lc.y)/7.0)*exp(-abs(p.x - lc.x)/330.0);
    o.rgb += g*(1.0 - o.a*0.6); }
  // ⑥ 本幕标志物（背光剪影，前后遮挡）
  l2Land(o, p, act, H);
  // ⑦ 地平线雾：越近隙口越亮（被隙口光照透），把剪影的根部融进地平线
  { float fx = exp(-abs(p.x - lc.x)/420.0);
    l2Over(o, mix(cL2Fog, cL2Core, 0.15 + 0.45*fx), 0.30*exp(-pow((p.y - H - 6.0)/15.0, 2.0)));
    o.rgb += cL2Core*0.10*fx*exp(-pow((p.y - H - 2.0)/26.0, 2.0)); }
  // ⑧ 首领：虫洞门
  if (uL2Boss > 0.5) { vec4 dr = l2Door(p); o = dr + o*(1.0 - dr.a); }
  o.rgb += (hash(p + 0.37) - 0.5)/255.0;   // 8 位图的抖动（暗部渐变不出台阶）
  return o;
}
// —— 前景：画框左右边缘的近景剪影（压在演员之上；只在 x < 110 / x > 1490）——
float l2Blade(vec2 p, vec2 b, float h, float bend, float w0){
  float t = (b.y - p.y)/h;
  if (t < 0.0 || t > 1.0) return 0.0;
  float cx = b.x + bend*t*t;
  float hw = w0*pow(1.0 - t, 0.85) + 0.3;
  return smoothstep(hw + 2.2, hw - 2.2, abs(p.x - cx));
}
vec4 l2Fg(vec2 p){
  vec4 o = vec4(0.0);
  int act = int(uL2Act + 0.5);
  bool left = p.x < 800.0;
  float sd = left ? 1.0 : -1.0;                         // 朝画面中心（隙口）的方向
  vec2 q = left ? p : vec2(1600.0 - p.x, p.y);          // 镜像到左边算，形状另取种子
  float seed = left ? 0.0 : 5.0;
  vec3 dark = mix(cL2Dark, cDeep, 0.4)*0.78;
  vec3 rimC = mix(cL2Core, cSkyLow, 0.3);
  float m = 0.0, rim = 0.0;
  if (act == 1) {          // 近景长草：少而宽、头粗尾细、朝隙口弯、边缘虚（离镜头近）
    for (int i = 0; i < 3; i++) {
      float fi = float(i) + seed;
      vec2 bb = vec2(4.0 + 26.0*float(i) + 8.0*hash(vec2(fi, 1.0)), 930.0);
      float h = 250.0 + 120.0*hash(vec2(fi, 2.0)) - float(i)*40.0;
      float bend = 40.0 + 46.0*hash(vec2(fi, 3.0));
      float w0 = 9.0 + 5.0*hash(vec2(fi, 4.0));
      float bl = l2Blade(q, bb, h, bend, w0);
      m = max(m, bl);
      rim = max(rim, bl - l2Blade(q - vec2(3.0, -1.0), bb, h, bend, w0));
    }
  } else if (act == 2) {   // 左：一根不亮的木灯杆 + 纸灯 + 褪色灰蓝布条；右：垂下的旧旗
    if (left) {
      float post = smoothstep(7.5, 5.5, abs(q.x - 56.0 + (q.y - 900.0)*0.006))*step(232.0, q.y);
      float bar = step(abs(q.y - 236.0), 3.5)*step(30.0, q.x)*step(q.x, 104.0);
      vec2 lq = (q - vec2(84.0, 262.0))/vec2(11.0, 15.0);
      float lamp = smoothstep(1.05, 0.95, length(lq));
      float cloth = step(abs(q.x - 46.0 - 4.0*sin(q.y*0.035)), 6.0)*step(240.0, q.y)*step(q.y, 380.0 - 20.0*sin(q.x));
      m = max(max(post, bar), max(lamp*0.95, cloth*0.9));
      float pr = smoothstep(7.5, 5.5, abs(q.x - 2.6 - 56.0 + (q.y - 900.0)*0.006))*step(232.0, q.y);
      rim = clamp(post - pr, 0.0, 1.0) + lamp*smoothstep(0.2, 0.9, lq.x)*0.6;
      dark = mix(dark, mix(cInner, cL2Fog, 0.4), cloth*0.6*(1.0 - post));
    }
  } else if (act == 3) {   // 画框上沿垂下的冰凌 + 下角的霜岩
    float cell = floor(q.x/9.0), fx = fract(q.x/9.0) - 0.5;
    float L = (28.0 + 150.0*hash(vec2(cell + seed, 1.0))*smoothstep(110.0, 10.0, q.x));
    float hw = 4.2*(1.0 - q.y/L);
    float ic = step(q.y, L)*smoothstep(hw + 0.8, hw - 0.8, abs(fx*9.0))*step(q.x, 110.0);
    float slab = step(q.y, 12.0 + 6.0*nG(vec2(q.x*0.05, seed)))*step(q.x, 120.0);
    float rock = step(q.y, 900.0)*step(760.0 - 60.0*nG(vec2(q.y*0.01, seed + 1.0)) + q.y*0.0, q.y)*step(q.x, 70.0 + 40.0*nG(vec2(q.y*0.02, seed)));
    m = max(max(ic, slab), rock);
    rim = ic*smoothstep(-0.2, 0.4, fx*sd*(left ? 1.0 : -1.0)) + slab*0.4;
    dark = mix(dark, mix(cThread, cInner, 0.55), max(ic, slab)*0.55);
  } else {                 // 白瓷巨环的近段（失焦、分段切削、淡金导光线）
    vec2 c = vec2(-250.0, 440.0); vec2 R = vec2(330.0, 560.0);
    vec2 e = (q - c)/R; float el = length(e);
    float dpx = abs(el - 1.0)*length(q - c)/max(el, 1e-3);
    float an = atan(e.y, e.x);
    float seg = step(0.07, abs(fract(an*9.0/TAU + seed*0.1) - 0.5));
    m = smoothstep(11.0, 7.0, dpx)*seg;
    rim = smoothstep(9.0, 6.0, dpx)*step(1.0, el)*seg*0.8;
    dark = mix(dark, mix(cL2Dark, cPorc, 0.12), 0.8);
    m *= 0.8;
    dark = mix(dark, cGold*0.7, smoothstep(1.6, 0.4, abs(dpx - 4.0))*seg*0.5);
  }
  m *= step(q.x, 125.0);
  vec3 col = mix(dark, rimC, clamp(rim, 0.0, 1.0)*0.75);
  return vec4(col*m*0.94, m*0.94);
}
// 台面 v2：受光（远沿正中最亮、两侧与前沿渐暗）+ 透视空间里的材质 + 隙口光的纵向反光 + 远沿受光一线；首领门立在台上的那一段
vec3 l2Plat(vec2 p, vec3 m, vec2 w, float fe, float nearY){
  float dz = clamp((p.y - fe)/max(nearY - fe, 1.0), 0.0, 1.0);
  vec2 lc = l2Core();
  float lx = (p.x - lc.x)/(470.0 + 260.0*dz);
  float lit = exp(-lx*lx)*(1.0 - 0.6*dz);
  float n1 = l2N(w*vec2(0.10, 0.30) + 0.13);
  float n2 = nG(w*vec2(1.3, 3.1) + 0.5);
  m *= mix(0.58, 0.98, lit)*(0.95 + 0.10*n1 + 0.04*(n2 - 0.5));   // 台面中心不许比隙口亮（最亮区只有一个）
  m = mix(m, m*cL2Core*1.04, lit*0.35);                                            // 受光一侧带隙口光色
  int act = int(uL2Act + 0.5);
  if (act == 1) {          // 两端石缝苔草（灰绿、比台面暗）
    float moss = smoothstep(0.52, 0.72, n1)*smoothstep(300.0, 700.0, abs(p.x - lc.x));
    m = mix(m, mix(cGround, cGroundDark, 0.5)*mix(0.8, 1.0, lit), moss*0.55);
    m *= 1.0 - 0.05*smoothstep(0.45, 0.2, n1);                                    // 潮线留下的浅色水渍（低频，ΔL ≤ 5%）
  } else if (act == 2) {   // 暖砂岩大石板：错缝的板缝（透视里自然变密）
    vec2 g = w*vec2(1.5, 1.05);
    float row = floor(g.y);
    float sx = abs(fract(g.x + 0.5*mod(row, 2.0)) - 0.5), sy = abs(fract(g.y) - 0.5);
    float seam = max(smoothstep(0.5 - fwidth(g.x)*1.2, 0.5, sx + 0.0), smoothstep(0.5 - fwidth(g.y)*1.2, 0.5, sy));
    m *= 1.0 - 0.10*seam;
    m *= 1.0 + 0.04*(hash(vec2(floor(g.x + 0.5*mod(row, 2.0)), row)) - 0.5);
    m = mix(m, m*vec3(1.04, 0.99, 0.93), 0.5);
  } else if (act == 3) {   // 薄霜 + 冰裂（细暗线）+ 霜点
    float cr = smoothstep(0.018, 0.004, abs(nG(w*vec2(0.42, 0.9) + 0.21) - 0.5));
    m *= 1.0 - 0.12*cr;
    m = mix(m, mix(cThread, m, 0.5), step(0.985, hash(floor(p/2.0)))*0.5*(1.0 - dz));
  } else {                 // 白瓷巨构：大尺度同心刻线（淡）
    vec2 q2 = w - vec2(0.0, 2.6); float rr = length(q2)*2.6;
    float ln = 1.0 - smoothstep(0.0, fwidth(rr)*1.4, abs(fract(rr + 0.5) - 0.5));
    m = mix(m, mix(m, cGold, 0.5), ln*0.16);
  }
  float rf = exp(-pow((p.x - lc.x)/(42.0 + 150.0*dz), 2.0))*exp(-dz*2.2);
  m += cL2Core*rf*uL2K.x;
  m = mix(m, cL2Core, exp(-max(p.y - fe, 0.0)/3.0)*0.28*(0.35 + 0.65*lit));
  if (uL2Boss > 0.5) { vec4 d = l2Door(p); m = m*(1.0 - d.a) + d.rgb; }
  return m;
}`;

/** 锚点（FS_ENV 里必须各出现一次）→ 插入方式。改 FS_ENV 时这里会抛错（单测 render.test 也查）。 */
export const LOOK2_ANCHORS = Object.freeze([
  ['uniform sampler2D uPlat0, uPlat1;', 'after', UNI],
  ['float nG(vec2 uv){ return texture(uNoise, uv).g; }', 'after', FUNCS],
  ['    m += cThread*tide*0.06;', 'before', '    m = l2Plat(p, m, w, fe, nearY);'],
  ['  }   // !solid', 'before', '  { vec4 l2 = texelFetch(uL2Tex, ivec2(gl_FragCoord.xy), 0); c = c*(1.0 - l2.a*uWinA) + l2.rgb*uWinA; }'],   // 跃迁时随远端的窗一起淡入
  ['  vec3 c = stageFold(p);', 'before', '  if (uL2Mode > 0.5) { fragColor = uL2Mode < 1.5 ? l2Back(p) : l2Fg(p); return; }'],
]);
/** 每帧用的 v2 程序只多一次 texelFetch（远中景合成）；烘焙 / 台面缓存用的程序带全部 v2 函数（集显实测：同一个程序里带着烘焙分支，每帧环境 +0.37 ms，拆开后见交付说明）。 */
const FRAME_ANCHORS = Object.freeze([
  ['uniform sampler2D uPlat0, uPlat1;', 'after', 'uniform sampler2D uL2Tex;     // v2 远中景层（烘焙好的）'],
  LOOK2_ANCHORS[3],
]);
/** FS_ENV → v2 程序源码。mode：'frame'（每帧，缺省）| 'bake'（烘远中景 / 前景、建台面缓存）。 */
export function buildEnv2(fs, mode) {
  let s = fs;
  for (const [a, how, ins] of mode === 'bake' ? LOOK2_ANCHORS : FRAME_ANCHORS) {
    const i = s.indexOf(a);
    if (i < 0 || s.indexOf(a, i + 1) >= 0) throw new Error('战场精修 v2：FS_ENV 锚点缺失或不唯一：' + a);
    s = how === 'after' ? s.slice(0, i + a.length) + '\n' + ins + '\n' + s.slice(i + a.length) : s.slice(0, i) + ins + '\n' + s.slice(i);
  }
  return s;
}

/* ───────── 每幕参数（颜色全部从色板派生，不写死）───────── */
const K = { 1: [0.13, 0.85, 0.55, 0.75], 2: [0.11, 0.85, 0.6, 0.8], 3: [0.15, 1.0, 0.64, 0.95], 4: [0.12, 1.0, 0.68, 0.9] };   // [台面反光, 穹壁光幕, 暗角, 隙口光]
/** 第 act 幕的 v2 参数：env uniform 值 + 演员受光。 */
export function look2Params(act) {
  const k = actKey(act), A = PALETTE.acts[k], G = PALETTE.global, pal = A.pal, h = (x) => parseColor(x) || [0, 0, 0];
  const core = mixv(h(G.core), h(pal.main), 0.5);
  const dark = mixv(h(pal.shadow), h(G.deep), 0.5).map((v) => v * 0.82);
  const land = mixv(h(pal.loc), h(pal.shadow), +k === 1 ? 0.32 : 0.4);
  const fog = mixv(h(pal.locFog), h(pal.skyLow), 0.3);
  const lamp = +k === 1 ? mixv(h(pal.accent), h(G.core), 0.5) : +k === 4 ? h(G.gold) : h(pal.accent);
  const plat = h(pal.plat), porc = h(G.porc);
  return {
    act: +k,
    env: { cL2Core: core, cL2Land: land, cL2Lamp: lamp, cL2Dark: dark, cL2Fog: fog, cL2Door: h('#404561') },   // 门内深靛：主基调 §2.5-7 全游戏一个值（同 stage.js 页面场景的 cGateIn）
    K: K[+k] || K[1],
    rim: mixv(mixv(h(G.rim), h(pal.main), 0.5), core, 0.6),         // 轮廓光 = 隙口光色
    bounce: mixv(mixv(plat, porc, 0.42), core, 0.25).map((v) => v * 1.7),   // 台面反光：更亮、带隙口光（FS_ACTOR 里 × 0.07）
    rimNear: 0.55,                                                    // 离隙口越近轮廓光越强：× (1 + rimNear·e^(−d/650))
  };
}

/* ───────── 氛围粒子 v2：少而有物理（≤ 16 个；远层在演员后、近层在演员前）───────── */
const hs = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const SZ = (i) => (i % 5 === 0 ? 1.6 : i % 2 ? 1 : 0.66);           // 三档尺寸 1.6 : 1 : 0.66（方法论_特效精修 §2.1）
const avoid = (x, y) => (x > 300 && x < 1350 && y > 280 && y < 470 ? 0.35 : 1);   // 凝视线 / 意图牌中带让路（同 fill_layers）
export const LOOK2_PART = Object.freeze({ far: 11, near: 4 });      // 合计 15（主基调 §3：本地粒子 + 共享星屑 ≤ 24）
const GX = 800, GY = 318;
/** 第 i 个粒子在时间 t 的位置（纯函数：定格 / 截图可复现）。返回 [x, y, α 包络, 冷却 0..1]，写进 out。 */
export function look2PartPos(kind, i, t, near, out) { return partPos(kind, i, t, near, out); }   // 单测用
function partPos(kind, i, t, near, out) {
  const sp = near ? 1.6 : 1;                                        // 近层视差：动得快、大
  if (kind === 'ember') {                                           // 灯烬：浮力向上且加速、湍流摆幅随寿命增大、边升边冷却
    const T = 6 + 3 * hs(i + 1), u = ((t / T + hs(i + 9)) % 1 + 1) % 1, tt = u * T;
    const x0 = 120 + 1360 * hs(i + 3), y0 = 640 + 60 * hs(i + 4);
    const v0 = (14 + 12 * hs(i + 5)) * sp, a = (5 + 6 * hs(i + 6)) * sp;
    const A = (4 + 12 * u) * sp, w = 1.6 + 1.4 * hs(i + 7);
    out[0] = x0 + A * Math.sin(w * tt + 6.28 * hs(i + 8)) - 18 * u * sp; out[1] = y0 - (v0 * tt + 0.5 * a * tt * tt);
    out[2] = Math.min(1, u * 8) * (1 - u) ** 1.5; out[3] = u;
  } else if (kind === 'snow') {                                     // 海雪：阻力下落到终速（y = vt·(t − (1 − e^(−kt))/k)）、左右摆
    const vt = (20 + 18 * hs(i + 1)) * sp, k = 1.1, T = 940 / vt, u = ((t / T + hs(i + 9)) % 1 + 1) % 1, tt = u * T;
    const x0 = 60 + 1480 * hs(i + 3);
    out[0] = x0 + (10 + 14 * hs(i + 4)) * Math.sin((0.6 + 0.7 * hs(i + 5)) * tt + 6.28 * hs(i + 6)) + 12 * tt * (hs(i + 2) - 0.5);
    out[1] = -30 + vt * (tt - (1 - Math.exp(-k * tt)) / k);
    out[2] = Math.min(1, u * 10) * Math.min(1, (1 - u) * 6); out[3] = 0;
  } else if (kind === 'mote') {                                     // 淡金微粒：守角动量旋进隙口（越近越快），到喉部熄灭
    const T = 10 + 6 * hs(i + 1), u = ((t / T + hs(i + 9)) % 1 + 1) % 1;
    const r0 = (520 + 420 * hs(i + 3)) * (near ? 1.25 : 1), r = 40 + (r0 - 40) * (1 - u) ** 1.15;
    const th = 6.28 * hs(i + 4) + (near ? -1 : 1) * 2.2 * Math.pow(r0 / r, 1.2) * 0.35;
    out[0] = GX + r * Math.cos(th); out[1] = GY + r * Math.sin(th) * 0.62;
    out[2] = Math.min(1, u * 6) * Math.min(1, (r - 40) / 90); out[3] = u;
  } else {                                                          // 草籽：顺阵风往隙口方向漂（阵风 = 两个慢正弦叠加，籽有惯性 → 相位滞后）、伞状微微起伏
    const T = 11 + 5 * hs(i + 1), u = ((t / T + hs(i + 9)) % 1 + 1) % 1, tt = u * T;
    const x0 = (hs(i + 3) < 0.5 ? 1640 : -40), dir = x0 > 800 ? -1 : 1;
    const y0 = 380 + 300 * hs(i + 4);
    const W = (62 + 30 * hs(i + 5)) * sp, g = Math.sin(0.55 * tt + 6.28 * hs(i + 6) - 0.6) * 0.45 + Math.sin(1.3 * tt) * 0.15;
    out[0] = x0 + dir * (W * tt + W * 0.45 / 0.55 * (Math.cos(6.28 * hs(i + 6) - 0.6) - Math.cos(0.55 * tt + 6.28 * hs(i + 6) - 0.6)) * 0.6);
    out[1] = y0 - (y0 - GY - 40) * u * 0.55 + 10 * Math.sin(2.1 * tt + i) + 18 * g;
    out[2] = Math.min(1, u * 7) * Math.min(1, (1 - u) * 5); out[3] = g;
  }
}
const KIND2 = { 1: 'seed', 2: 'ember', 3: 'snow', 4: 'mote' };
/** 写进预分配的 P（x, y, 尺寸, 角度）/ C（r, g, b, α；α < 0 = 沿速度拉长的短线）。tideAt(x, y) = 星潮此刻在该处的强度。返回个数。 */
export function look2ParticlesInto(t, act, cols, tideAt, near, P, C) {
  const kind = KIND2[act] || 'seed', n = near ? LOOK2_PART.near : LOOK2_PART.far;
  const a = [0, 0, 0, 0], b = [0, 0, 0, 0];
  let k = 0;
  for (let j = 0; j < n; j++) {
    const i = near ? 100 + j : j;
    partPos(kind, i, t, near, a); partPos(kind, i, t - 0.06, near, b);
    let x = a[0], y = a[1];
    // 星潮扫过：从隙口往外推一下（环过去后弹回，像风压）
    const tp = tideAt ? tideAt(x, y) : 0;
    if (tp > 0.001) { const dx = x - GX, dy = (y - GY) / 0.62, dd = Math.hypot(dx, dy) || 1; x += (dx / dd) * 22 * tp; y += (dy / dd) * 0.62 * 22 * tp; }
    if (x < -20 || x > 1620 || y < -20 || y > 920) continue;
    const vx = a[0] - b[0], vy = a[1] - b[1];
    const s = (near ? 4.2 : 2.6) * SZ(j);
    let c = cols.main, al = 0.7;
    if (kind === 'ember') { const u = a[3]; c = [cols.lamp[0] + (cols.ember[0] - cols.lamp[0]) * u, cols.lamp[1] + (cols.ember[1] - cols.lamp[1]) * u, cols.lamp[2] + (cols.ember[2] - cols.lamp[2]) * u]; al = 0.9 * (0.82 + 0.18 * Math.sin(t * 13 + j)); }
    else if (kind === 'snow') { c = cols.snow; al = 0.75; }
    else if (kind === 'mote') { c = cols.gold; al = 0.85; }
    else { c = cols.seed; al = 0.8; }
    al *= a[2] * avoid(x, y) * (near ? 0.55 : 1);
    if (al < 0.01) continue;
    const o = k * 4;
    P[o] = x; P[o + 1] = y; P[o + 2] = s; P[o + 3] = Math.atan2(vy, vx);
    C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2];
    C[o + 3] = kind === 'snow' || near ? al : -al;      // 草籽 / 灯烬 / 微粒沿速度拉成短线（拉长 = 在动）；海雪与近层散景是圆点
    k++;
  }
  return k;
}
/** 粒子颜色（每幕一次）。 */
export function look2PartCols(act) {
  const k = actKey(act), A = PALETTE.acts[k], G = PALETTE.global, h = (x) => parseColor(x) || [1, 1, 1];
  return { main: h(G.thread), gold: h(G.gold), seed: mixv(h(G.core), h(A.pal.ground), 0.25), lamp: h(G.core), ember: mixv(h(A.pal.accent), h(A.pal.skyLow), 0.5), snow: mixv(h(G.thread), h(A.pal.accent), 0.3) };
}

/* ───────── 世界层：前景边缘（烘焙图）+ 远 / 近两层粒子 ───────── */
/** 前景剪影的包围矩形（设计坐标 [x, y, w, h]；和 FUNCS 里 l2Fg 的形状对应，改形状时一起改）。 */
const FG_RECTS = {
  1: [[0, 520, 128, 380], [1472, 520, 128, 380]],                     // 近景长草
  2: [[0, 210, 128, 690]],                                             // 灯杆 + 纸灯 + 布条（只在左边）
  3: [[0, 0, 128, 210], [1472, 0, 128, 210], [0, 690, 128, 210], [1472, 690, 128, 210]],   // 上沿冰凌 + 下角霜岩
  4: [[0, 0, 128, 900], [1472, 0, 128, 900]],                         // 白瓷巨环的近段
};
const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;
const FS_FG = `#version 300 es
precision mediump float;
uniform sampler2D uFg; uniform vec2 uRes; uniform vec2 uShift;
out vec4 fragColor;
void main(){ fragColor = texture(uFg, (gl_FragCoord.xy - uShift)/uRes); }`;
const VS_PART = `#version 300 es
uniform vec4 uP[16];
uniform vec4 uC[16];
uniform vec3 uXf;
uniform vec2 uRes;
out vec2 vQ; out vec4 vC;
void main(){
  int i = gl_InstanceID; vec4 P = uP[i]; vec4 C = uC[i];
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1))*2.0 - 1.0;
  float len = C.a < 0.0 ? 2.6 : 1.0;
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

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('战场精修 v2 着色器链接失败：' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}

/**
 * @param gs 全局舞台 api。o.on() = v2 此刻生效；o.fgTex() = 前景烘焙图（环境 FBO 分辨率）。
 */
export function attachLook2Layers(gs, o) {
  let prog = null, glRef = null, t = 0, colK = '', cols = null, frame = -1;
  const PF = new Float32Array(64), CF = new Float32Array(64), PN = new Float32Array(64), CN = new Float32Array(64);
  const N = { far: 0, near: 0 }, TMP = { x: 0, y: 0 };
  const tideAt = (x, y) => (gs.tide && gs.tide.active ? gs.tide.at(foldDist(x, y)) : 0);
  function lostProg() { if (prog && glRef && !glRef.isProgram(prog.part.p)) prog = null; }
  function ensure(gl) {
    if (prog && glRef === gl) return prog;
    glRef = gl; prog = { part: compile(gl, VS_PART, FS_PART), fg: compile(gl, VS_FULL, FS_FG) };
    return prog;
  }
  function xf(pass) { pass.toDev(0, 0, TMP); const ox = TMP.x, oy = TMP.y; pass.toDev(1, 0, TMP); return [ox, oy, TMP.x - ox]; }
  function step(pass) {
    if (frame === pass.now) return;
    frame = pass.now;
    const k = actKey(gs.params.act);
    if (colK !== k) { colK = k; cols = look2PartCols(+k); }
    N.far = look2ParticlesInto(t, +k, cols, tideAt, false, PF, CF);
    N.near = look2ParticlesInto(t, +k, cols, tideAt, true, PN, CN);
  }
  function drawParts(pass, P, C, n) {
    if (!n) return;
    const gl = pass.gl, q = ensure(gl).part, X = xf(pass);
    gl.useProgram(q.p);
    gl.uniform4fv(q.u.uP, P.subarray(0, n * 4)); gl.uniform4fv(q.u.uC, C.subarray(0, n * 4));
    gl.uniform3f(q.u.uXf, X[0], X[1], X[2]); gl.uniform2f(q.u.uRes, pass.view.cw, pass.view.ch);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // 不写 alpha（alpha 只记演员覆盖）
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
  }
  function drawFg(pass) {
    const tex = o.fgTex(); if (!tex) return;
    const gl = pass.gl, q = ensure(gl).fg, cw = pass.view.cw, ch = pass.view.ch;
    pass.toDev(0, 0, TMP); const ox = TMP.x, oy = TMP.y; pass.toDev(1, 0, TMP); const kp = TMP.x - ox;
    const sh = o.shift ? o.shift() : [0, 0];
    gl.useProgram(q.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(q.u.uFg, 0); gl.uniform2f(q.u.uRes, cw, ch); gl.uniform2f(q.u.uShift, sh[0], sh[1]);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    // 只画前景剪影所在的边缘矩形（每幕一组，设计坐标；左右矩形贴到画布边，含留黑区），其余像素不跑
    for (const r of FG_RECTS[actKey(gs.params.act)] || FG_RECTS[1]) {
      const x0 = r[0] <= 0 ? 0 : Math.floor(ox + r[0] * kp), x1 = r[0] + r[2] >= 1600 ? cw : Math.ceil(ox + (r[0] + r[2]) * kp);
      const y0 = r[1] <= 0 ? 0 : Math.floor(oy + r[1] * kp), y1 = r[1] + r[3] >= 900 ? ch : Math.ceil(oy + (r[1] + r[3]) * kp);
      if (x1 > x0 && y1 > y0) { gl.scissor(x0, ch - y1, x1 - x0, y1 - y0); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
  }
  const layers = [
    { id: 'look2-far', scenes: ['battle'], order: 'under', prewarm(gl) { if (o.want && o.want()) ensure(gl); },
      update(dt) { if (!gs.still && o.on()) t += dt; },
      draw(pass) { if (!o.on() || !pass.gl) return; step(pass); drawParts(pass, PF, CF, N.far); }, restored: lostProg },
    { id: 'look2-near', scenes: ['battle'], order: 'over',
      draw(pass) { if (!o.on() || !pass.gl) return; step(pass); drawFg(pass); drawParts(pass, PN, CN, N.near); }, restored: lostProg },
  ];
  const offs = layers.map((L) => gs.addLayer(L));
  return () => offs.forEach((f) => f());
}
