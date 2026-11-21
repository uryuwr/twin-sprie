/* 演员资产体检（纯 node，不开浏览器）：扫 assets/actors/<id>/，对每个演员：
 *   ① rig.json 过 validateRig；② 部件 / 表情 PNG 都在、尺寸 = round(w·scale) × round(h·scale)、单张边长 ≤ 1024、合计 ≤ 1.2 MP；
 *   ③ 纹理身高 ≈ 规格 §2.1 的目标（人物 480、S 280、M 480，±15%）；④ 动作模块已登记、setup 不抛错；
 *   ⑤ 用假 GL 把 7 个必备动作（+ windup / move）各演一遍：Promise 按时兑现、姿势与锚点全是有限数、近战命中帧脚底到达 dx。
 * 运行：node src/actors/test/assets.test.mjs [id…]      没有资产的演员记 WARN（B / C / D 还没交付），不算失败。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createActorRenderer, validateRig, checkTextures, rigFiles, getMotion, ACTOR_IDS, TEX_TARGET, REQUIRED_ACTIONS, REQUIRED_ANCHORS } from '../index.js';
import { fakeGL, fakeCanvas, fakeEnv } from './fakes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DIR = path.join(ROOT, 'assets', 'actors');
let pass = 0, fail = 0, warnN = 0;
const ok = (c, m, v) => { if (c) { pass++; return true; } fail++; console.log('FAIL ' + m + (v !== undefined ? '  → ' + JSON.stringify(v) : '')); return false; };
const warn = (m) => { warnN++; console.log('WARN ' + m); };
const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };

function pngSize(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(file + ' 不是 PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const want = process.argv.slice(2);
// 缺省：契约里的演员 + assets/actors 下所有带 rig.json 的目录（精英 / 首领 / 部件敌人是后加的，不在 ACTOR_IDS 里）
const onDisk = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((d) => fs.existsSync(path.join(DIR, d, 'rig.json'))) : [];
const ids = want.length ? want : [...new Set([...ACTOR_IDS.heroes, ...ACTOR_IDS.enemies, ...onDisk])];
const ready = [];
for (const id of ids) {
  const rf = path.join(DIR, id, 'rig.json');
  if (!fs.existsSync(rf)) { warn(id + '：还没有 ' + path.relative(ROOT, rf)); continue; }
  let rig;
  try { rig = JSON.parse(fs.readFileSync(rf, 'utf8')); } catch (e) { ok(false, id + ' rig.json 不是合法 JSON', e.message); continue; }
  try { validateRig(rig); ok(true); } catch (e) { ok(false, id + ' validateRig', e.message); continue; }
  ok(rig.id === id, id + ' rig.id 与目录名一致', rig.id);
  const sizes = {};
  for (const f of rigFiles(rig)) { const p = path.join(DIR, id, f); if (fs.existsSync(p)) sizes[f] = pngSize(p); }
  const issues = checkTextures(rig, sizes);
  const missFace = issues.filter((s) => /缺图/.test(s) && !rig.parts.some((p) => p.name + '.png' === s.split(' ')[0]));
  const hard = issues.filter((s) => !missFace.includes(s));
  ok(hard.length === 0, id + ' 纹理尺寸 / 上限', hard);
  for (const s of missFace) warn(id + ' 表情图' + s + '（运行时回常态脸）');
  const total = Object.values(sizes).reduce((a, s) => a + s.w * s.h, 0);
  const texH = Math.round((rig.fit.foot[1] - rig.fit.top) * rig.scale), tgt = TEX_TARGET[rig.cls] && TEX_TARGET[rig.cls].texH;
  console.log('INFO ' + id + '：' + Object.keys(sizes).length + ' 张图，合计 ' + (total / 1e6).toFixed(3) + ' MP，纹理身高 ' + texH + 'px（目标 ' + tgt + '），scale ' + rig.scale);
  // 目标是"显示身高"要的纹理：fit.k < 1 的怪显示得更小，纹理下限按 k 放宽（又宽又矮的浮岩巨兽、首领要压进 1024 边长 / 1.2 MP）
  const kk = (rig.fit && rig.fit.k) || 1;
  if (tgt) ok(texH >= tgt * kk * 0.85 && texH <= tgt * 1.15, id + ' 纹理身高 ≈ 目标 × fit.k（−15% … +15%，规格 §2.1）', { texH, tgt, k: kk });
  for (const a of REQUIRED_ANCHORS) ok(!!rig.anchors[a], id + ' 必备锚点 ' + a);
  if (rig.kind === 'enemy' && rig.faceDrawn !== -1) warn(id + ' 敌人 faceDrawn 不是 -1（生图朝左时应为 -1）');
  const m = getMotion(rig.motion);
  if (!ok(!!m, id + ' 动作模块 ' + rig.motion + ' 已登记')) continue;
  const missing = REQUIRED_ACTIONS.filter((a) => a !== 'idle' && !(m.actions && typeof m.actions[a] === 'function'));
  if (missing.length) warn(id + ' 动作模块缺姿势函数：' + missing.join(' ') + '（只演待机层）');
  ready.push(id);
}

/* ───────── ⑤ 假 GL 空演 ───────── */
if (ready.length) {
  const env = fakeEnv();
  const src = {
    async rig(id) { return JSON.parse(fs.readFileSync(path.join(DIR, id, 'rig.json'), 'utf8')); },
    async image(id, f) { const s = pngSize(path.join(DIR, id, f)); return { width: s.w, height: s.h }; },
  };
  const gl = fakeGL();
  globalThis.__errors = [];
  const r = createActorRenderer(fakeCanvas(gl), { source: src, env });
  for (const id of ready) {
    try { await r.preload([id]); } catch (e) { ok(false, id + ' 加载模板（setup）', e.message); continue; }
    const a = r.spawn(id, { ref: 'x' });
    const hero = a._dbg.tpl.kind === 'hero';
    const figH = hero ? 210 : { S: 120, M: 200, L: 280, B: 450 }[a._dbg.tpl.cls];
    const fx = hero ? 430 : 960, fy = 600, face = hero ? 1 : -1, dx = hero ? 400 : -400;
    a.place({ x: fx, y: fy, s: 1, face, figH });
    env.run(200);
    const finite = () => { const W = a._dbg.W; for (let i = 0; i < W.length; i++) if (!Number.isFinite(W[i])) return false; return true; };
    const out = { x: 0, y: 0 };
    const acts = [...REQUIRED_ACTIONS.filter((x) => x !== 'idle'), 'windup', 'move'];
    for (const name of acts) {
      if (name === 'revive' && a.state !== 'down') { a.setState('down'); }
      if (name === 'move' && !a.lunged) { await new Promise((res) => { a.playAction('attack', { dx, dy: 6 }).then(res); env.run(3000); }); await flush(); }
      let v = null, hitFoot = null, bad = false;
      const A = a._dbg.tpl.actions[name] || (name === 'windup' ? a._dbg.tpl.actions.windup_auto : a._dbg.tpl.actions.move_auto);
      const melee = name === 'attack' && a._dbg.tpl.range === 'melee';
      a.playAction(name, { dx: name === 'attack' ? dx : 0, dy: name === 'attack' ? 6 : 0, aim: { x: fx + dx, y: fy - 100 },
        onHit: (x) => { if (melee) { x.getAnchor('foot', out); hitFoot = { x: out.x, y: out.y }; } } }).then((x) => { v = x; });
      const steps = Math.ceil(((A ? A.dur + A.stop : 1) + 0.3) * 30);
      for (let i = 0; i < steps; i++) {
        env.run(1000 / 30);
        if (!finite()) bad = true;
        for (const k of REQUIRED_ANCHORS) { if (!a.getAnchor(k, out) || !Number.isFinite(out.x) || !Number.isFinite(out.y)) bad = true; }
      }
      await flush();
      const want2 = A && A.hit >= 0 ? 'hit' : 'end';
      ok(v === want2, id + ' ' + name + ' 兑现 ' + want2, v);
      ok(!bad, id + ' ' + name + ' 姿势 / 锚点全是有限数');
      if (melee) ok(hitFoot && Math.abs(hitFoot.x - (fx + dx)) < 8, id + ' 近战命中帧脚底到达 dx（扣掉动作自带前移）', hitFoot);
      if (name === 'death') { ok(a.state === 'dead', id + ' death 后 dead', a.state); a.setState('idle'); }
      if (name === 'down') ok(a.state === 'down', id + ' down 后停在 down', a.state);
      if (name === 'revive') ok(a.state === 'idle', id + ' revive 后 idle', a.state);
    }
    ok(globalThis.__errors.length === 0, id + ' 空演没有运行错误', globalThis.__errors.slice(0, 3));
    globalThis.__errors.length = 0;
    a.destroy();
  }
  r.dispose();
}

console.log((fail ? 'FAIL' : 'PASS') + ' assets.test：' + pass + ' 通过，' + fail + ' 失败，' + warnN + ' 条 WARN');
process.exit(fail ? 1 : 0);
