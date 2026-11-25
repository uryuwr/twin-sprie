/* cards 模块 · 卡图运行时准备（只在浏览器里跑；node 单测不加载本文件）。
 * 启动时一次：
 *   1. 卡背景：一个临时 WebGL2 上下文，用折隙片元着色器（与统一渲染同一套折隙语言：壁、双股星丝、星云、星点、光束；色板 = src/render/palette_data.js，
 *      噪声贴图 = render/palette.js 的 makeNoise）按"类型 × 品级"渲染 12 张静态图（卡图盒 168×140 的 3 倍），给纹章兜底用。
 *      程序卡面是 C v3 徽记线描（art/c3）：整张 504×420 自己带靛釉底，toBlob 成 webp。首批在主线程画，其余空闲分片画（画家是 2D，不进 glyph Worker）。
 *      然后立即释放 GL 上下文（不常驻）。
 *   2. 人物卡图：assets/cards/<id>.webp（tools/cards_bake.mjs 离线烘好），URL 由调用方给（构建产物带哈希，见 art/assets.js）。
 *   3. 往文档里插一张 <style id="ts-card-art">：.ts-card-bgl[data-k=…] / .ts-card-figl[data-k=…] 的 background-image 都在这里。
 *      卡面 DOM 只带 data-k，不带 URL：art 准备好之前建的卡（包括局内界面缓存的 outerHTML）也会在规则插入后自动显示；准备好之前显示靛色兜底。
 * 性能：只在启动时花一次（window.__cardArt.ms 记耗时）；之后没有任何循环，卡面悬停只用 CSS 过渡。 */
import { PALETTE } from '../../../render/palette_data.js';
import { makeNoise, parseColor } from '../../../render/palette.js';
import { CARDS_UP } from '../../../core/data/cards.js';
import { PAINT, BG_PX, setGlyphColors } from './glyphs.js';
import { setIllustRows, ILLUST } from './illust.js';
import { ELEMENT_TOKENS } from './elements.js';
import { rampFromColors } from './illust_kit.js';
import { paletteFromTokens, VFX_TOKEN_KEYS } from '../../../render/vfx.js';
import { rowsFromPalette } from '../../../render/fx2/palette.js';
import { FIGURES } from './figures.js';
import { BAKED } from './figures_baked.js';
import { bgKey, c3Key } from './keys.js';
import { setArtHooks } from './index.js';
import { hash32, rng } from './seed.js';
import { createPainter3, KITS, readTokens } from './c3/index.js';

/** 背景生成参数：类型定构图（隙口位置 / 压扁 / 星丝扭转 / 同心环 / 星盘刻度 / 星丝根数 / 点缀色取自哪一幕的哪个色），品级定强度。 */
export const BG_TYPE = Object.freeze({
  attack: { gap: [44, 30], squash: 0.78, twist: 0.02, rings: 0, dial: 0, N: 12, accent: ['1', 'accent'] },
  skill: { gap: [92, 56], squash: 0.72, twist: 0.12, rings: 1.4, dial: 0, N: 8, accent: ['1', 'skyTop'] },
  power: { gap: [84, 52], squash: 0.66, twist: 0.36, rings: 0.7, dial: 1, N: 8, accent: ['2', 'skyTop'] },
  trap: { gap: [84, 92], squash: 0.34, twist: 0.06, rings: 1.6, dial: 0, N: 8, accent: ['3', 'locFog'] },
  curse: { gap: [84, 58], squash: 0.7, twist: 0.6, rings: 0, dial: 0, N: 6, accent: ['4', 'shadow'] },   // 诅咒（v1.4）：拧紧的暗旋涡
});
/** 品级强度表按 RARITY 的 order 取（0 / 1 / ≥2），不按键名。 */
const BG_TIER = [
  { thread: 0.2, glow: 0.2, neb: 0.0, shaft: 0.0, stars: 0.55 },
  { thread: 0.34, glow: 0.32, neb: 0.24, shaft: 0.12, stars: 0.8 },
  { thread: 0.52, glow: 0.5, neb: 0.4, shaft: 0.34, stars: 1 },
];

/** 卡图用的 2D 画布一律走 CPU（willReadFrequently）：之后每张都要 toBlob 编码，GPU 画布每次 toBlob 都要把积压的绘制命令冲掉再回读（实测单次 23–93 ms 的同步卡顿）。 */
const CPU2D = Object.freeze({ willReadFrequently: true });
const VS = '#version 300 es\nvoid main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }';
const FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uBox, uGap;
uniform float uSeed, uStars, uDial;
uniform vec4 uRar, uShape;
uniform sampler2D uNoise;
uniform vec3 cInk, cDeep, cInner, cSkyLow, cSkyTop, cCore, cThread, cGold, cMain, cAccent;
out vec4 fragColor;
const float PI = 3.14159265;
const float TAU = 6.2831853;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float nR(vec2 uv){ return texture(uNoise, uv).r; }
float nG(vec2 uv){ return texture(uNoise, uv).g; }
float threads(float u, float lz, float r, float twist, float N, float pxk, float seed){
  float th = 0.0;
  for (int s = 0; s < 2; s++){
    float fs = float(s);
    float tw = 0.10*sin(lz*1.6 + fs*PI + seed) + fs*(0.5/N) + lz*twist*(fs*2.0 - 1.0);
    float q = (u + tw) * N;
    float id0 = floor(q + 0.5);
    float px = abs(q - id0) * TAU * r / N * pxk;
    float id = mod(id0, N);
    float line = smoothstep(1.9, 0.35, px) + 0.3*smoothstep(8.0, 0.0, px);
    float dash = nR(vec2(id*0.173 + fs*0.41 + seed*0.11, lz*0.55));
    th += line * smoothstep(0.36, 0.70, dash) * (0.75 + 0.25*fs);
  }
  return th;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uBox.x/uRes.x);
  vec2 d = p - uGap; vec2 e = d / vec2(1.0, uShape.y);
  float r = max(length(e), 0.5); float u = atan(e.y, e.x)/TAU + 0.5; float lz = log(r);
  float rn = r/150.0;
  vec3 c = mix(cInk, cDeep, smoothstep(1.3, 0.2, rn));
  c = mix(c, cInner, smoothstep(0.8, 0.06, rn)*0.6);
  c = mix(c, cSkyLow, exp(-rn/0.15)*uRar.y);
  c += cCore*exp(-rn/0.045)*uRar.y*0.55;
  float rib = nG(vec2(u*2.0 + uSeed, lz*1.3)); c *= 0.94 + 0.18*(rib - 0.5);
  float n1 = nR(vec2(u*3.0 + uSeed*0.37, lz*0.42 + uSeed)); float n2 = nG(vec2(u*4.0 + 0.3 + uSeed, lz*0.8));
  float neb = smoothstep(0.45, 0.85, n1*0.7 + n2*0.3)*smoothstep(0.05, 0.28, rn)*smoothstep(1.25, 0.5, rn);
  c = mix(c, mix(cAccent, cSkyTop, n2*0.6), neb*uRar.z);
  vec2 sg = p/6.0 + vec2(uSeed*13.0, uSeed*7.0); vec2 sc = floor(sg); float sh = hash(sc);
  vec2 so = vec2(hash(sc + 7.1), hash(sc + 3.7)) - 0.5; float sd = length((fract(sg) - 0.5 - so*0.7)*6.0);
  c += cThread*smoothstep(0.62, 0.12, sd)*step(0.88, sh)*(0.3 + 0.7*hash(sc + 1.3))*uStars*0.75;
  float th = threads(u, lz, r, uShape.x, uShape.w, 2.4, uSeed)*smoothstep(4.0, 20.0, r);
  c = mix(c, cThread, clamp(th*uRar.x, 0.0, 1.0));
  float ray = nR(vec2(u*6.0 + uSeed, 0.37)); c += cMain*pow(ray, 3.0)*exp(-rn/0.45)*uRar.w*0.9;
  if (uShape.z > 0.0) { float f = rn*uShape.z*8.0; float ring = 1.0 - smoothstep(0.0, fwidth(f)*1.3, abs(fract(f + 0.5) - 0.5));
    c = mix(c, cGold, ring*0.2*smoothstep(0.9, 0.25, rn)*smoothstep(0.04, 0.12, rn)*(0.55 + uRar.x)); }
  if (uDial > 0.0) { float a = u*72.0; float tk = 1.0 - smoothstep(0.0, fwidth(a)*1.3, abs(fract(a + 0.5) - 0.5));
    float band = smoothstep(0.30, 0.305, rn)*smoothstep(0.345, 0.34, rn); c = mix(c, cGold, tk*band*0.45);
    float rl = 1.0 - smoothstep(0.0, fwidth(rn)*1.3, abs(rn - 0.345)); c = mix(c, cGold, rl*0.3); }
  vec2 q = p/uBox; float vg = smoothstep(0.28, 0.74, length((q - vec2(0.5, 0.42))*vec2(1.0, 1.1)));
  fragColor = vec4(mix(c, cInk, vg*0.72), 1.0);
}`;

const mix3 = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);

function makeGL(doc, colors) {
  const cv = doc.createElement('canvas');
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('卡背景着色器：' + gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('卡背景着色器：' + gl.getProgramInfoLog(p));
  gl.useProgram(p);
  const U = (n) => gl.getUniformLocation(p, n);
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, makeNoise(256));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.uniform1i(U('uNoise'), 0);
  gl.bindVertexArray(gl.createVertexArray());
  for (const k of ['cInk', 'cDeep', 'cInner', 'cSkyLow', 'cSkyTop', 'cCore', 'cThread', 'cGold', 'cMain']) gl.uniform3fv(U(k), colors[k]);
  const W = 168 * BG_PX, H = 140 * BG_PX;
  cv.width = W; cv.height = H; gl.viewport(0, 0, W, H);
  gl.uniform2f(U('uRes'), W, H); gl.uniform2f(U('uBox'), 168, 140);
  return {
    /** 画一张（类型 × 档位 × 种子），拷进一张新的 2D 画布返回。 */
    draw(doc2, type, tier, seedStr) {
      const T = BG_TYPE[type] || BG_TYPE.skill, R = BG_TIER[Math.max(0, Math.min(BG_TIER.length - 1, tier))];
      gl.uniform2f(U('uGap'), T.gap[0], T.gap[1]);
      gl.uniform1f(U('uSeed'), (hash32(seedStr) % 997) / 997 * 6.0);
      gl.uniform4f(U('uRar'), R.thread, R.glow, R.neb, R.shaft);
      gl.uniform4f(U('uShape'), T.twist, T.squash, T.rings, T.N);
      gl.uniform1f(U('uStars'), R.stars); gl.uniform1f(U('uDial'), T.dial);
      gl.uniform3fv(U('cAccent'), colors.accent[type] || colors.cGold);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = doc2.createElement('canvas'); out.width = W; out.height = H;
      out.getContext('2d', CPU2D).drawImage(cv, 0, 0);
      return out;
    },
    free() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
}

/** 没有 WebGL2 时的兜底：同一组色板的径向渐变。 */
function fallback(doc, type, tier, colors) {
  const T = BG_TYPE[type] || BG_TYPE.skill, c = doc.createElement('canvas'); c.width = 168 * BG_PX; c.height = 140 * BG_PX;
  const x = c.getContext('2d', CPU2D), css = (v) => 'rgb' + '(' + v.map((n) => Math.round(n * 255)).join(',') + ')';   // 色板值拼成 CSS 串（拆开写，见 glyphs.js withA）
  x.scale(BG_PX, BG_PX);
  const g = x.createRadialGradient(T.gap[0], T.gap[1], 0, T.gap[0], T.gap[1], 130);
  g.addColorStop(0, css(mix3(colors.cDeep, colors.cSkyLow, 0.3 + 0.15 * tier))); g.addColorStop(0.45, css(colors.cDeep)); g.addColorStop(1, css(colors.cInk));
  x.fillStyle = g; x.fillRect(0, 0, 168, 140);
  return c;
}

let ready = null;
/**
 * 准备全部卡图（只跑一次，重复调用返回同一个 Promise）。
 * @param {{doc?: Document, RARITY: Object, CARDS: Object, figureUrl?: (file: string) => string}} o
 * @returns {Promise<{ms:number, bg:number, glyph:number, fig:number, gl:boolean}>}
 */
export function prepareCardArt(o) {
  if (ready) return ready;
  ready = run(o).catch((e) => {
    (globalThis.__errors || (globalThis.__errors = [])).push('卡图准备失败: ' + ((e && e.message) || e));
    return { ms: 0, bg: 0, glyph: 0, fig: 0, gl: false, error: String((e && e.message) || e) };
  });
  return ready;
}

async function run(o) {
  const doc = o.doc || document, t0 = performance.now();
  const css = getComputedStyle(doc.documentElement), tok = (n) => css.getPropertyValue(n).trim();
  const col = (s, fb) => parseColor(s) || parseColor(fb) || [0.5, 0.5, 0.5];
  const G = PALETTE.global, A = PALETTE.acts, a1 = A['1'].pal;
  const porc = col(G.porc), sh1 = col(a1.shadow), deep = col(G.deep);
  // 色板里没有"穹顶母版"两档：按白瓷 / 第一幕影色 / 深空靛影推出来（卡背景的隙口光与星云底）
  const colors = {
    cInk: col(tok('--space-0'), G.deep), cDeep: deep, cInner: sh1, cSkyLow: mix3(porc, sh1, 0.55), cSkyTop: mix3(deep, sh1, 0.5),
    cCore: col(G.core), cThread: col(G.thread), cGold: col(G.gold), cMain: col(G.main),
    accent: Object.fromEntries(Object.entries(BG_TYPE).map(([k, T]) => [k, col((A[T.accent[0]] || A['1']).pal[T.accent[1]], G.gold)])),
  };
  // 程序插画（illust*.js）的颜色 = 特效 v2 的渐变条（fx2 rowsFromPalette，令牌 --fx-* / --ch-lutia-* 等现算），和战斗特效同源
  LATE.rows = rowsFromPalette(paletteFromTokens(Object.fromEntries(Object.values(VFX_TOKEN_KEYS).map((k) => [k, tok(k)])), parseColor));
  // 角色元素色板（elements.js ELEMENT_TOKENS：tokens.css 的亮 / 中 / 暗三档）→ 扩展渐变条，接在 fx2 的 16 行后面；行名 → 行号主线程和 Worker 一致
  LATE.names = {};
  for (const [name, [t1, t2, t3]] of Object.entries(ELEMENT_TOKENS)) { LATE.names[name] = LATE.rows.length; LATE.rows.push(rampFromColors(col(tok(t1), G.thread), col(tok(t2), G.thread), col(tok(t3), G.deep))); }
  setIllustRows(LATE.rows, LATE.names);
  setGlyphColors(LATE.gcol = {
    core: G.core, thread: G.thread, gold: G.gold, main: G.main,
    ink: tok('--indigo'), ink0: tok('--space-0'), ind2: tok('--indigo-2'), goldB: tok('--gold-bright'), block: tok('--block'),
    l1: tok('--ch-lutia-1'), l2: tok('--ch-lutia-2'), l3: tok('--ch-lutia-3'), g1: tok('--ch-gunner-1'), g2: tok('--ch-gunner-2'), g3: tok('--ch-gunner-3'),
  });
  const tiers = [...new Set(Object.values(o.RARITY || {}).map((r) => (r && typeof r.order === 'number' ? r.order : 0)))];
  if (!tiers.length) tiers.push(0, 1, 2);
  const tierOf = (rk) => (o.RARITY && o.RARITY[rk] && typeof o.RARITY[rk].order === 'number' ? o.RARITY[rk].order : 0);
  // 分几段做、段间让出主线程（setTimeout 0），启动时单次阻塞不超过最长一段；maxBlock 记最长一段
  let maxBlock = 0, tStep = performance.now();
  const step = async () => { maxBlock = Math.max(maxBlock, performance.now() - tStep); await (globalThis.scheduler && globalThis.scheduler.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0))); tStep = performance.now(); };   // scheduler.yield：让出后优先接着做，不排到其它启动任务后面
  await step();
  const wk = o.worker === false ? null : makeWorker();   // 先起 Worker：它加载模块的时间和下面的 GL 背景重叠
  let G2 = null;
  const tGL0 = performance.now();
  try { G2 = makeGL(doc, colors); } catch (e) { (globalThis.__errors || []).push(String((e && e.message) || e)); G2 = null; }
  const draw = (type, tier, seed) => (G2 ? G2.draw(doc, type, tier, seed) : fallback(doc, type, tier, colors));
  const tInit = performance.now() - tGL0;
  await step();
  const jobs = [];
  const toURL = (cv) => new Promise((res) => cv.toBlob((b) => res(b ? URL.createObjectURL(b) : ''), 'image/webp', 0.9));
  const rules = [];
  // 1) 背景：类型 × 档位（全部；程序卡图都画在这些背景画布的拷贝上，不再按卡 id 重跑 GL）
  const bgCv = {};
  for (const type of Object.keys(BG_TYPE)) for (const tier of tiers) {
    const k = bgKey(type, tier), cv = draw(type, tier, k);
    bgCv[k] = cv;
    jobs.push(toURL(cv).then((u) => { if (u) { if (LATE.style) addRule(k, u); else rules.push(`.ts-card-bgl[data-k="${k}"]{background-image:url("${u}")}`); } }));
  }
  if (G2) G2.free();   // 背景画完立即释放 GPU 上下文（之后的程序卡图只用 2D 画布）
  await step();
  const tBg = performance.now() - tGL0 - tInit;
  // 2) C v3 程序卡面：每张非凛牌烘基础版，有 up 再烘升级版。三人共有牌按出牌人分三张。
  //    首批 = 起始牌 + 存档牌组（o.priority），且只烘 firstChars 里的出牌人；__ready 之前要好。其余空闲分片烘。
  const pri = new Set(o.priority || []);
  const all = new Map();
  for (const [id, c] of Object.entries(o.CARDS || {})) {
    if (c.char === 'rin') continue;
    const asses = c.char === 'any' ? ['lutia', 'gunner', 'nova'] : [''];
    const ups = c.up ? [false, true] : [false];
    for (const as of asses) for (const up of ups) {
      const k = c3Key(id, as, up);
      const first = pri.has(id) && (!as || !o.firstChars || o.firstChars.includes(as));
      all.set(k, { k, id, as, up, c3: true, first });
    }
  }
  LATE.cards = o.CARDS || {}; LATE.tierOf = tierOf; LATE.rar = o.RARITY; LATE.keepBg = !!o.keepBg; LATE.painter = null;
  LATE.doc = doc; LATE.bgCv = bgCv; LATE.rules = rules; LATE.left = all.size; LATE.allJobs = all;
  LATE.stats = { mode: 'worker', left: all.size, worker: 0, workerMaxMs: 0, idle: 0, sync: 0, flush: 0, slices: 0, maxSlice: 0, maxJob: 0, done: false };
  const firstJobs = [...all.values()].filter((j) => j.first), restJobs = [...all.values()].filter((j) => !j.first);
  // 首批在主线程画（9 张左右，确定、不等 Worker 加载）；其余在 __ready 之后交给 Worker（没有 Worker 就空闲分片）
  const nFirst = firstJobs.length;
  for (const j of firstJobs) {
    const cv = paintJob(j);
    LATE.done.add(j.k); LATE.left--;
    jobs.push(toURL(cv).then((u) => emit(j.k, u)));
    if (performance.now() - tStep > 24) await step();
  }
  if (o.late !== false) LATE.queue.push(...restJobs);   // late: false = 对比页 / 预览页只要背景，不做后台烘焙
  else { LATE.left = 0; for (const j of restJobs) LATE.done.add(j.k); }
  const tGlyph = performance.now() - tGL0 - tInit - tBg;
  // 3) 人物卡图：离线烘好的 webp
  const figUrl = o.figureUrl || ((file) => '/assets/cards/' + file);
  let nFig = 0;
  for (const id of Object.keys(BAKED)) { if (!FIGURES[id]) continue; rules.push(`.ts-card-figl[data-k="${id}"]{background-image:url("${figUrl(BAKED[id].file)}")}`); nFig++; }
  const tDraw = performance.now() - t0;
  // 不等编码：画完就插样式表、放行 __ready；背景与首批的 webp 编码在后台完成后逐条 insertRule（几百毫秒内到齐，之前显示靛色兜底）
  const tEnc0 = performance.now();
  Promise.all(jobs).then(() => { if (LATE.stats) LATE.stats.encMs = Math.round(performance.now() - tEnc0); });
  let st = doc.getElementById('ts-card-art');
  if (!st) { st = doc.createElement('style'); st.id = 'ts-card-art'; doc.head.appendChild(st); }
  st.textContent = rules.join('\n');
  LATE.style = st;
  LATE.stats.left = LATE.left;
  const res = { ms: Math.round(performance.now() - t0), drawMs: Math.round(tDraw), initMs: Math.round(tInit), bgMs: Math.round(tBg), glyphMs: Math.round(tGlyph), maxBlock: Math.round(maxBlock),
    bg: Object.keys(BG_TYPE).length * tiers.length, glyph: 0, c3: all.size, first: nFirst, fig: nFig, gl: !!G2, late: LATE.stats };
  globalThis.__cardArt = res;
  setArtHooks({ demand: demandOne, flush: flushAll });
  const glyphLeft = [...LATE.allJobs.values()].some((j) => !j.c3 && !LATE.done.has(j.k));
  if (LATE.left <= 0) { if (wk) wk.terminate(); finishLate(); }
  else if (glyphLeft && wk) startWorker(wk, bgCv).then((ok) => { if (!ok) { LATE.stats.mode = 'idle'; scheduleIdle(); } });
  else { if (wk) { try { wk.terminate(); } catch (e) { /* 忽略 */ } LATE.worker = null; } LATE.stats.mode = 'idle'; scheduleIdle(); }
  return res;
}

/* ---------- 首批以外的程序卡图：后台 Worker 烘（没有 Worker 时退回空闲分片）/ 用到时同步补 / 全量页面前一次烘完 ---------- */
const LATE = { allJobs: new Map(), doc: null, bgCv: null, style: null, rules: null, stats: null, worker: null, queue: [], done: new Set(), wait: new Map(), left: 0, est: 5, scheduled: false, rows: null, gcol: null, rar: null, painter: null };
const SLICE_MS = 8;   // 空闲分片（退回路径）：每片不超过 8 ms（按上一张的耗时估计下一张放不放得下）
/** 一张程序卡图到手：记完成、写规则（样式表还没插就进首批规则表）、唤醒等它的首批。 */
function emit(k, u) {
  if (!LATE.done.has(k)) { LATE.done.add(k); LATE.left--; }
  if (u) { if (LATE.style) addRule(k, u); else LATE.rules.push(`.ts-card-bgl[data-k="${k}"]{background-image:url("${u}")}`); }
  const r = LATE.wait.get(k); if (r) { LATE.wait.delete(k); r(); }
  if (LATE.stats) LATE.stats.left = Math.max(0, LATE.left);
  if (LATE.left <= 0 && LATE.style) finishLate();
}
/** 起 Worker（浏览器不支持、或打包环境里拿不到 Worker 文件时返回 null，走空闲分片）。 */
function makeWorker() {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  try { return new Worker(new URL('./bake_worker.js', import.meta.url), { type: 'module' }); } catch (e) { return null; }
}
/** 把背景交给 Worker 并发出其余任务；失败返回 false（调用方退回空闲分片）。 */
async function startWorker(w, bgCv) {
  try {
    const bgs = {};
    for (const [k, cv] of Object.entries(bgCv)) bgs[k] = await createImageBitmap(cv);
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.t === 'done') {
        LATE.stats.worker++; LATE.stats.workerMaxMs = Math.max(LATE.stats.workerMaxMs, m.ms || 0);
        if (!LATE.done.has(m.k)) emit(m.k, URL.createObjectURL(m.blob));
      } else if (m.t === 'fail') (globalThis.__errors || (globalThis.__errors = [])).push('卡图 Worker：' + m.k + ' ' + m.err);
    };
    w.onerror = (e) => { (globalThis.__errors || (globalThis.__errors = [])).push('卡图 Worker 出错：' + ((e && e.message) || e)); workerFailed(); };
    LATE.worker = w;
    w.postMessage({ t: 'init', bgs, rows: LATE.rows, names: LATE.names, gcol: LATE.gcol, px: BG_PX }, Object.values(bgs));
    for (const j of pendingJobs()) w.postMessage({ t: 'job', j });
    LATE.queue.length = 0;
  } catch (e) { try { w.terminate(); } catch (e2) { /* 忽略 */ } LATE.worker = null; return false; }
  return true;
}
/** Worker 中途坏了：还没烘的转去空闲分片。 */
function workerFailed() {
  if (LATE.worker) { try { LATE.worker.terminate(); } catch (e) { /* 忽略 */ } LATE.worker = null; }
  if (!LATE.stats) return;
  LATE.stats.mode = 'idle';
  LATE.queue.push(...missingJobs());
  for (const r of LATE.wait.values()) r();
  LATE.wait.clear();
  scheduleIdle();
}
/** 主线程画一张。C v3 整张自带底；旧图形键仍是「折隙背景 + 招式」（现在的队列不再产生这种任务）。 */
function paintJob(j) {
  if (j.c3) return paintC3(j);
  const base = LATE.bgCv[j.bk];
  const cv = LATE.doc.createElement('canvas'); cv.width = base.width; cv.height = base.height;
  const x = cv.getContext('2d', CPU2D);
  x.drawImage(base, 0, 0);
  x.setTransform(BG_PX, 0, 0, BG_PX, 0, 0);
  PAINT[j.g](x, rng(hash32(j.id + j.g)), j.tier);   // 第 3 个参数 = 档位（程序插画按它加细节；旧图形忽略）
  return cv;
}
function paintC3(j) {
  if (!LATE.painter) LATE.painter = createPainter3({ doc: LATE.doc, tok: readTokens(LATE.doc), RARITY: LATE.rar, KITS });
  const base = LATE.cards[j.id];
  const c = j.up && CARDS_UP[j.id] ? CARDS_UP[j.id] : base;
  return LATE.painter.paint(c, { as: j.as || undefined, up: !!j.up, W: 168 * BG_PX, H: 140 * BG_PX });
}
function addRule(k, u) {
  const sh = LATE.style && LATE.style.sheet;
  if (!sh || !u) return;
  try { sh.insertRule(`.ts-card-bgl[data-k="${k}"]{background-image:url("${u}")}`, sh.cssRules.length); } catch (e) { /* 规则写不进去就保持兜底色 */ }
}
function finishLate() {
  if (LATE.worker) { try { LATE.worker.terminate(); } catch (e) { /* 忽略 */ } LATE.worker = null; }
  if (!LATE.keepBg) LATE.bgCv = null;
  LATE.queue.length = 0;
  if (LATE.stats) { LATE.stats.done = true; LATE.stats.left = 0; }
}
/** 剩下的还没烘的（跳过已经到手的）。 */
function pendingJobs() { return LATE.queue.filter((j) => !LATE.done.has(j.k)); }
function nextJob() { while (LATE.queue.length) { const j = LATE.queue.shift(); if (!LATE.done.has(j.k)) return j; } return null; }
function scheduleIdle() {
  if (LATE.scheduled) return;
  if (!pendingJobs().length) { if (LATE.bgCv && LATE.left <= 0) finishLate(); return; }
  LATE.scheduled = true;
  const ric = globalThis.requestIdleCallback ? (fn) => globalThis.requestIdleCallback(fn, { timeout: 3000 }) : (fn) => setTimeout(() => fn(null), 16);
  ric(idleSlice);
}
/** 空闲分片：一片只画一张 C v3（单张大约数毫秒到三十毫秒，再叠一张就会超 8 ms）。画完立刻 getImageData，把光栅化留在本片，toBlob 只剩编码。 */
function idleSlice(dl) {
  LATE.scheduled = false;
  if (!LATE.bgCv) return;
  const S = LATE.stats, t0 = performance.now();
  const j = (dl && dl.timeRemaining && dl.timeRemaining() < 1) ? null : nextJob();
  if (!j) {
    if (pendingJobs().length || LATE.queue.length) scheduleIdle(); else finishLate();
    return;
  }
  const cv = paintJob(j);
  cv.getContext('2d', CPU2D).getImageData(0, 0, 1, 1);
  const c = performance.now() - t0;
  LATE.est = Math.max(2, LATE.est * 0.6 + c * 0.4); S.maxJob = Math.max(S.maxJob, Math.round(c * 10) / 10); S.idle++;
  LATE.done.add(j.k); LATE.left--;
  cv.toBlob((b) => { if (b) addRule(j.k, URL.createObjectURL(b)); }, 'image/webp', 0.9);
  S.slices++; S.maxSlice = Math.max(S.maxSlice, Math.round(c * 10) / 10); S.left = Math.max(0, LATE.left);
  if (pendingJobs().length || LATE.queue.length) scheduleIdle(); else finishLate();
}
/** 同步烘一张并立即写规则（toDataURL 同步编码，建卡的这一帧就有图）。 */
function bakeSync(j) { emit(j.k, paintJob(j).toDataURL('image/webp', 0.9)); }
/** 所有还没到手的任务（Worker 路径里任务不在 queue，按样式表里缺的键找）。 */
function missingJobs() { return [...LATE.allJobs.values()].filter((j) => !LATE.done.has(j.k)); }
/** 建卡时用到还没烘的程序卡图：只同步补这一张（Worker 稍后送来的同一张会被忽略）。 */
function demandOne(k) {
  if (!LATE.bgCv || LATE.done.has(k)) return;
  const j = LATE.allJobs.get(k);
  if (!j) return;
  bakeSync(j); LATE.stats.sync++;
}
/** 全量卡图页面之前：剩下的一次烘完（后台已经烘完时是空操作）。 */
function flushAll() {
  if (!LATE.bgCv) return;
  const js = missingJobs();
  for (const j of js) bakeSync(j);
  if (js.length) LATE.stats.flush += js.length;
  finishLate();
}
/** 测试 / 调试用：后台烘焙是否已经结束（不触发烘焙）。 */
export function cardArtSettled() { return !!(LATE.stats && LATE.stats.done); }
/** 预览 / 对比页用：某类型 × 档位的卡背景画布拷贝（prepareCardArt 时要传 keepBg: true）。 */
export function cardBgCanvas(type, tier) {
  const base = LATE.bgCv && LATE.bgCv[bgKey(BG_TYPE[type] ? type : 'skill', tier)];
  if (!base) return null;
  const cv = LATE.doc.createElement('canvas'); cv.width = base.width; cv.height = base.height;
  cv.getContext('2d').drawImage(base, 0, 0);
  return cv;
}
/** 预览 / 对比页用：同步画一张 C v3 程序卡面（基础版）。char = 出牌人（三人共有的牌按它）。 */
export function paintCardArt(id, char) {
  const c = LATE.cards && LATE.cards[id];
  if (!LATE.doc || !c || c.char === 'rin') return null;
  const as = c.char === 'any' ? (char || 'lutia') : '';
  return paintC3({ id, as, up: false });
}
