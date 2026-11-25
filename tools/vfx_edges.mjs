// 特效"矩形边 / 截断边"自检（v2）：制作人 2026-11-21——"所有形状走距离场 + 抗锯齿边，四边形四边 α 必须为 0，不要出现贴图方框"。
// 做什么：用游戏同一份源码（src/render/vfx.js v2 + src/battle/fx/vfx_*.js，esbuild 打包）在浏览器里
//   ① 每个母题按 普通 / 罕见 / 稀有 各放一次、② 常驻附着（星痕 / 灼烧余烬 / 虚弱 / 格挡 / 易伤）各打一帧，逐帧打包；
//   ③ 精灵：每个实例**单独**画进透明 FBO（实例四边形正好铺满 FBO），四边一圈像素 rgba 必须全为 0；
//   ④ 条带：同一母题的条带一起画进 800×450 FBO，再用纯色把条带几何画一遍当遮罩，几何轮廓上的像素（遮罩边界）α 必须 ≤ 2/255；
//   ⑤ 图集：每格边上 2 像素一圈的距离场都在形状外至少 0.6 个量程（atlas.edgeCheck）。
// 运行（在 D:\workspace\html\twin-spire 下）：node tools/vfx_edges.mjs —— 占浏览器槽位锁、一个 Chromium、约 30 秒
// 产物：work/vfx_sketch/edges.json；有失败退出码 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'work', 'vfx_sketch');
fs.mkdirSync(OUT, { recursive: true });
const { build } = await import(pathToFileURL(path.join(ROOT, 'node_modules', 'esbuild', 'lib', 'main.js')).href);
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'node_modules', 'playwright-core', 'index.mjs')).href);
const { acquireSlot, chromeExe } = await import(pathToFileURL(path.join(ROOT, 'tools', 'slot.mjs')).href);

const entry = `
export * from './src/render/vfx.js';
export * as SH from './src/render/fx2/shaders.js';
export { edgeCheck, cellTable, ATLAS, NOISE, RAMP_W, RAMP_ROWS } from './src/render/fx2/atlas.js';
export { createVfxPlayer } from './src/battle/fx/vfx_play.js';
export { TIER } from './src/battle/fx/vfx_recipes.js';
export { MOTIFS } from './src/battle/fx/vfx_motifs.js';
export { ENEMY_FX } from './src/battle/fx/vfx_enemy.js';
export { ENEMIES } from './src/core/data/enemies.js';
export * as SH3 from './src/render/fx2/shaders3.js';
export { LOOK3 } from './src/battle/fx/vfx_look3.js';
`;
const V3 = process.env.LOOK === 'v3';   // 特效精修 v3（小样阶段）：LOOK=v3 只查 LOOK3 的精修母题 + 常驻附着，用 v3 着色程序画
const res = await build({ stdin: { contents: entry, resolveDir: ROOT, loader: 'js', sourcefile: 'edges_entry.js' }, bundle: true, format: 'iife', globalName: 'TSVFX', write: false, target: 'es2020', logLevel: 'warning' });
const lib = res.outputFiles[0].text;

const page = String.raw`
(function () {
  var V3 = !!window.__V3;
  var L = window.TSVFX, SH = L.SH, out = { motifs: {}, fails: [], checked: 0, strips: 0, atlas: null };
  var POS = { p1: [430, 600], p2: [215, 492], e1: [1072, 606], e2: [1410, 606] };
  function anchor(ref, part, o) {
    if (ref.indexOf('#') > 0) { var b = POS[ref.slice(0, 2)]; o.x = b[0] + 92; o.y = b[1] - 34; return true; }
    var p = POS[ref]; if (!p) return false;
    var H = ref[0] === 'e' ? 260 : 200;
    o.x = p[0] + (part === 'muzzle' || part === 'muzzle2' ? 70 : 0); o.y = part === 'foot' ? p[1] : part === 'head' ? p[1] - H * 0.85 : p[1] - H * 0.55; return true;
  }
  var vfx = L.createVfx({ quality: 'high', anchor: anchor, scaleOf: function () { return 1; }, prepare: false });
  var host = { anchor: anchor, scale: function () { return 1; }, face: function (r) { return r[0] === 'p' ? 1 : -1; },
    cardDef: function () { return null; }, charOf: function (p) { return p === 'p1' ? 'lutia' : 'gunner'; },
    foes: function () { return ['e1', 'e2']; }, allies: function () { return ['p1', 'p2']; }, light: function () {}, shake: function () {}, hitStop: function () { return 0; }, report: function (e) { out.fails.push({ motif: '(report)', err: String(e && e.message || e) }); } };
  var player = L.createVfxPlayer(vfx, host);
  var TIERS = ['common', 'uncommon', 'rare'], FL = SH.SP_FL, SFL = SH.ST_FL;
  var seen = {};
  function collect(tag) {
    var n = vfx.pack(), tot = n.nUnder + n.nLow + n.nHigh, I = n.sp, list = out.motifs[tag] || (out.motifs[tag] = { inst: [], strips: [] });
    for (var i = 0; i < tot; i++) {
      var o = i * FL;
      var key = tag + '|' + I[o + 5] + '|' + [I[o + 2], I[o + 3], I[o + 12], I[o + 14]].map(function (v) { return Math.round(v * 10); }).join(',');
      if (seen[key] || list.inst.length >= 160) continue;
      seen[key] = 1; list.inst.push(Array.prototype.slice.call(I, o, o + FL));
    }
    var nsv = (n.nStripU || 0) + n.nStrip;
    if (nsv && list.strips.length < 8) list.strips.push(Array.prototype.slice.call(n.st, 0, nsv * SFL));
  }
  function runFor(tag, fn) {
    vfx.clear(); vfx.clearUnits();
    try { fn(); } catch (e) { out.fails.push({ motif: tag, err: String(e && e.message || e) }); return; }
    for (var s = 0; s < 60; s++) { vfx.step(1 / 30, 1 / 30); if (s % 3 === 0) collect(tag); }
  }
  if (!V3) vfx.look = 'v2';   // 游戏缺省已是 v3；这条回归仍要钉在旧着色程序上
  if (V3) {
    vfx.look = 'v3';
    Object.keys(L.LOOK3).forEach(function (card) {
      Object.keys(L.LOOK3[card]).forEach(function (m) {
        TIERS.forEach(function (t) {
          runFor('v3:' + card + '.' + m, function () {
            var C = player._ctx({ T: L.TIER[t], theme: 'fire', src: 'p2', ref: 'e1', rnd: L.makeRng(L.hashStr(card + m + t)), lead: 0.1, over: L.LOOK3[card] });
            L.LOOK3[card][m](C, { n: 3 });
          });
        });
      });
    });
  }
  (V3 ? [] : Object.keys(L.MOTIFS)).forEach(function (m) {
    TIERS.forEach(function (t) {
      runFor(m, function () {
        var C = player._ctx({ T: L.TIER[t], theme: /flame|fire|muzzle|tracer|ignite|rose|petal|heart|blast|spray|heat|consume|spread|barrage|gun|ember|casing|cylinder|counter|orbitShell|flare/i.test(m) ? 'fire' : 'star', src: 'p2', ref: 'e1', rnd: L.makeRng(L.hashStr(m + t)),
          markCol: vfx.palette.p1, markCol2: vfx.palette.p2, markKey: 'p1', markKey2: 'p2', slot: { x: 522, y: 566 }, lead: 0.1 });
        C.foe = { x: 1072, y: 460 };
        L.MOTIFS[m](C, { delta: 2, layers: 4, style: m === 'detonate' ? 'cross' : 'shatter', n: 6, key: 'vuln', to: { x: 215, y: 380 } });
      });
    });
  });
  // 敌人 / 首领出招（vfx_enemy.js）：每只敌人每个招式 出手 → 每段命中（横扫两人）→ 收招，逐帧收集（特效美术 2026-11-21）
  var fkey = null, fint = null;
  var hostE = Object.assign({}, host, { unitKey: function () { return fkey; }, intentOf: function () { return fint; } });
  var pe = L.createVfxPlayer(vfx, hostE);
  (V3 ? [] : Object.keys(L.ENEMY_FX)).forEach(function (k) {
    var def = L.ENEMIES[k]; if (!def || !def.moves) return;
    Object.keys(def.moves).forEach(function (mv) {
      var m = def.moves[mv], tag = 'foe:' + k + '.' + mv;
      vfx.clear(); vfx.clearUnits(); fkey = k; fint = { target: m.target === 'all' ? 'both' : 'p1' };
      try {
        pe.enemyAct({ eid: 'e1', move: mv, kind: m.dmg ? 'attack' : 'block' });
        for (var s0 = 0; s0 < 12; s0++) { vfx.step(1 / 30, 1 / 30); if (s0 % 3 === 0) collect(tag); }
        if (m.dmg) {
          var hits = m.hits || 1, tl = m.target === 'all' ? ['p1', 'p2'] : ['p1'];
          for (var h = 1; h <= hits; h++) tl.forEach(function (t) { pe.hit({ src: 'e1', target: t, kind: 'attack', amount: m.dmg, hpLoss: m.dmg, blocked: 0, hit: h, hits: hits }, 0); });
        }
        for (var s1 = 0; s1 < 45; s1++) { vfx.step(1 / 30, 1 / 30); if (s1 % 3 === 0) collect(tag); }
        pe.enemyEnd({ eid: 'e1' });
      } catch (e) { out.fails.push({ motif: tag, err: String(e && e.message || e) }); }
    });
  });
  runFor('(常驻附着)', function () { vfx.setUnit('e1', { burn: 6, p1: 4, p2: 3, vuln: 1, weak: 1, block: 8, ward: 100, dazed: 1, frost: 8, frozen: 1 }); vfx.chargeTell('e2', { n: 1, final: true, target: 'both' }); vfx.setUnit('p1', { block: 6, weak: 1, vuln: 1, armor: 6 }); });

  /* —— GL：同一套着色器 —— */
  var cv = document.createElement('canvas'), gl = cv.getContext('webgl2', { premultipliedAlpha: true, alpha: true });
  function prog(vs, fs) { function sh(t, s) { var h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); return h; }
    var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }
  function tex(w, h, d, rep) { var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var wr = rep ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr); return t; }
  var atlasData = vfx.atlasData();
  out.atlas = L.edgeCheck(atlasData).filter(function (r) { return !r.ok; });
  var TA = tex(L.ATLAS, L.ATLAS, atlasData, false), TN = tex(L.NOISE, L.NOISE, vfx.noiseData(), true), TR = tex(L.RAMP_W, L.RAMP_ROWS, vfx.rampData(), false);
  var SP = prog(SH.SP_VS, V3 ? L.SH3.SP3_FS : SH.SP_FS), ST = prog(SH.ST_VS, V3 ? L.SH3.ST3_FS : SH.ST_FS);
  var MASK = prog(SH.ST_VS, '#version 300 es\nprecision highp float; out vec4 o; void main(){ o = vec4(1.0); }');
  // 调试：超标像素处的 u / |v| / 内半宽 / 条带长度（最后画的那条），定位是哪种情况漏出来
  var DBG = prog(SH.ST_VS, '#version 300 es\nprecision highp float; in vec2 vUV; in float vHw; flat in vec4 vE; out vec4 o; void main(){ o = vec4(vUV.x, abs(vUV.y), min(vHw/64.0, 1.0), min(vE.z/1024.0, 1.0)); }');
  function U(p, n) { return gl.getUniformLocation(p, n); }
  gl.useProgram(SP); gl.uniform4fv(U(SP, 'uCell[0]') || U(SP, 'uCell'), L.cellTable());
  function bind(p) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, TA); gl.uniform1i(U(p, 'uAtlas'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, TN); gl.uniform1i(U(p, 'uNoise'), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, TR); gl.uniform1i(U(p, 'uRamp'), 2);
  }
  function vaoOf(nAttr, stride, div) { var v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, 4 * 400000, gl.DYNAMIC_DRAW);
    for (var i = 0; i < nAttr; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride * 4, i * 16); gl.vertexAttribDivisor(i, div); } return { v: v, b: b }; }
  var spV = vaoOf(7, FL, 1), stV = vaoOf(5, SFL, 0);
  var fbo = gl.createFramebuffer(), ftex = gl.createTexture();
  function target(w, h) {
    gl.bindTexture(gl.TEXTURE_2D, ftex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ftex, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  function checkSprite(tag, inst) {
    var a = new Float32Array(inst), sx = a[2], sy = a[3], k = 48 / Math.max(sx, sy, 0.01);
    var w = Math.max(8, Math.round(2 * sx * k)), h = Math.max(8, Math.round(2 * sy * k));
    a[0] = 0; a[1] = 0; a[4] = 0;
    target(w, h);
    gl.useProgram(SP); bind(SP);
    gl.uniform3f(U(SP, 'uXf'), w / 2, h / 2, k); gl.uniform2f(U(SP, 'uRes'), w, h); gl.uniform3f(U(SP, 'uAmb'), 1, 1, 1); gl.uniform1f(U(SP, 'uKpx'), k);
    gl.bindVertexArray(spV.v); gl.bindBuffer(gl.ARRAY_BUFFER, spV.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    var px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    var mx = 0;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      if (!(x === 0 || y === 0 || x === w - 1 || y === h - 1)) continue;
      var o = (y * w + x) * 4, v = Math.max(px[o], px[o + 1], px[o + 2], px[o + 3]); if (v > mx) mx = v;
    }
    out.checked++;
    if (mx > 0) out.fails.push({ motif: tag, cell: a[5], edge: mx });
    return mx;
  }
  function checkStrips(tag, verts) {
    var a = new Float32Array(verts), n = a.length / SFL, w = 800, h = 450, k = 0.5;
    function draw(p, isMask) {
      gl.useProgram(p); if (!isMask) bind(p);
      gl.uniform3f(U(p, 'uXf'), 0, 0, k); gl.uniform2f(U(p, 'uRes'), w, h); var ua = U(p, 'uAmb'); if (ua) gl.uniform3f(ua, 1, 1, 1); var uk = U(p, 'uKpx'); if (uk) gl.uniform1f(uk, k);
      gl.bindVertexArray(stV.v); gl.bindBuffer(gl.ARRAY_BUFFER, stV.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a);
      gl.drawArrays(gl.TRIANGLES, 0, n);
    }
    target(w, h); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); draw(ST, false);
    var fx = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, fx);
    target(w, h); gl.disable(gl.BLEND); draw(MASK, true);
    var mk = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, mk);
    target(w, h); gl.disable(gl.BLEND); draw(DBG, true);
    var dg = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, dg);
    var samples = [];
    var mx = 0, nb = 0, nbad = 0, wx = 0, wy = 0;
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var o = (y * w + x) * 4; if (!mk[o + 3]) continue;
      var edge = !mk[o + 3 - 4] || !mk[o + 3 + 4] || !mk[o + 3 - w * 4] || !mk[o + 3 + w * 4];
      if (!edge) continue;
      nb++; if (fx[o + 3] > 2) { nbad++; if (samples.length < 12) samples.push({ a: fx[o + 3], u: +(dg[o] / 255).toFixed(3), v: +(dg[o + 1] / 255).toFixed(3), hw: +(dg[o + 2] / 255 * 64).toFixed(1), len: Math.round(dg[o + 3] / 255 * 1024) }); }
      if (fx[o + 3] > mx) { mx = fx[o + 3]; wx = x; wy = y; }
    }
    out.strips++;
    if (mx > 2) out.fails.push({ motif: tag, strip: true, edge: mx, boundary: nb, bad: nbad, at: [wx * 2, (h - 1 - wy) * 2], samples: samples });
    if (mx > 100 && !out.dump) {   // 调试：最差的一组存图（效果 α 白、遮罩边界红、超标像素黄）
      var c2 = document.createElement('canvas'); c2.width = 160; c2.height = 160; var g2 = c2.getContext('2d'), im = g2.createImageData(160, 160);
      for (var yy = 0; yy < 160; yy++) for (var xx = 0; xx < 160; xx++) {
        var sx = wx - 80 + xx, sy = wy - 80 + (159 - yy); if (sx < 1 || sy < 1 || sx >= w - 1 || sy >= h - 1) continue;
        var o2 = (sy * w + sx) * 4, q = (yy * 160 + xx) * 4, ed = mk[o2 + 3] && (!mk[o2 + 3 - 4] || !mk[o2 + 3 + 4] || !mk[o2 + 3 - w * 4] || !mk[o2 + 3 + w * 4]);
        im.data[q] = ed ? 255 : fx[o2 + 3]; im.data[q + 1] = ed && fx[o2 + 3] > 2 ? 255 : fx[o2 + 3]; im.data[q + 2] = ed ? 0 : fx[o2 + 3]; im.data[q + 3] = 255;
      }
      g2.putImageData(im, 0, 0); out.dump = { motif: tag, png: c2.toDataURL() };
    }
    return mx;
  }
  for (var tag in out.motifs) {
    var m = out.motifs[tag]; m.n = m.inst.length; m.maxEdge = 0; m.stripEdge = 0;
    m.inst.forEach(function (x) { m.maxEdge = Math.max(m.maxEdge, checkSprite(tag, x)); });
    m.strips.forEach(function (x) { m.stripEdge = Math.max(m.stripEdge, checkStrips(tag, x)); });
    m.ns = m.strips.length; delete m.inst; delete m.strips;
  }
  window.__edges = out;
})();
`;
const html = `<!doctype html><meta charset="utf-8"><body><script>window.__V3 = ${V3};</script><script>${lib.replace(/<\/script/gi, '<\\/script')}</script><script>${page}</script>`;
const file = path.join(OUT, 'edges.html');
fs.writeFileSync(file, html);

if (!process.env.SLOT_HELD) await acquireSlot();   // SLOT_HELD=1：由批量脚本统一占槽位（同一时间仍只一个浏览器）
const browser = await chromium.launch({ executablePath: chromeExe, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const pg = await browser.newPage();
const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
await pg.goto(pathToFileURL(file).href);
await pg.waitForFunction(() => window.__edges || null, null, { timeout: 120000 }).catch(() => {});
const r = await pg.evaluate(() => window.__edges || null);
await browser.close();
if (!r) { console.log('FAIL 页面没跑完', errs.join(' | ')); process.exit(1); }
if (r.dump) { fs.writeFileSync(path.join(ROOT, 'work', 'shots', 'edges_dump.png'), Buffer.from(r.dump.png.split(',')[1], 'base64')); delete r.dump.png; }
fs.writeFileSync(path.join(OUT, V3 ? 'edges_v3.json' : 'edges.json'), JSON.stringify(r, null, 1));
const bad = Object.entries(r.motifs).filter(([, m]) => m.maxEdge > 0 || m.stripEdge > 2).map(([k, m]) => `${k}(精灵 ${m.maxEdge} / 条带 ${m.stripEdge})`);
console.log(`矩形边自检 ${V3 ? 'v3（精修母题，LOOK=v3）' : 'v2'}：${Object.keys(r.motifs).length} 个母题 + 常驻附着；精灵单独渲染 ${r.checked} 个、条带 ${r.strips} 组；图集不合格格 ${r.atlas.length}`);
console.log(bad.length ? 'FAIL 边上有像素：' + bad.join(' ') : 'PASS 全部精灵四边 α = 0、条带轮廓 α ≤ 2/255');
if (r.atlas.length) console.log('FAIL 图集格边：' + JSON.stringify(r.atlas));
const errFails = r.fails.filter((f) => f.err);
if (errFails.length) console.log('母题报错：', errFails.slice(0, 6).map((f) => f.motif + ' ' + f.err).join(' | '));
if (errs.length) console.log('页面错误：', errs.join(' | '));
process.exit(bad.length || errs.length || r.atlas.length || errFails.length ? 1 : 0);
