/* 演示页生成文件的冒烟（纯 node）：把 doc/twin-spire/art/actors_v1/actors.global.js + actors_data.js 当经典脚本跑进 vm，
 * 用 globalSource（data: URL → Blob → 假 createImageBitmap 读 PNG 头）加载全部演员，在假 GL / 假时钟下每个演员把动作各演一遍。
 * 验证：IIFE 全局 TSActors 导出齐全、TS_ACTOR_DATA 与 assets 一致、file:// 加载路径（dataUrlToBlob）能用、零运行错误。
 * 运行：node src/actors/test/bundle.test.mjs   （先 node tools/bundle_actors.mjs 生成；没有生成文件时 WARN 跳过）
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { fakeGL, fakeCanvas, fakeEnv } from './fakes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, '..', 'doc', 'twin-spire', 'art', 'actors_v1');
let pass = 0, fail = 0;
const ok = (c, m, v) => { if (c) { pass++; return true; } fail++; console.log('FAIL ' + m + (v !== undefined ? '  → ' + JSON.stringify(v) : '')); return false; };
const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => { for (let i = 0; i < 6; i++) await tick(); };

const gjs = path.join(OUT, 'actors.global.js'), djs = path.join(OUT, 'actors_data.js');
if (!fs.existsSync(gjs) || !fs.existsSync(djs)) { console.log('WARN 没有生成文件（node tools/bundle_actors.mjs）'); process.exit(0); }

const errors = [];
const ctx = {
  console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(' ')) }, performance, Blob, atob, Promise, Math, JSON, Object, Array,
  Float32Array, Float64Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Map, Set, Error, Number, String, Symbol, isFinite, Infinity, NaN,
  // 假解码：读 PNG 头里的宽高（不解像素；alphaThumb 在 node 里拿不到画布 → 不剔格子）
  async createImageBitmap(blob) { const b = new Uint8Array(await blob.arrayBuffer()); const dv = new DataView(b.buffer); return { width: dv.getUint32(16), height: dv.getUint32(20) }; },
};
ctx.globalThis = ctx; ctx.window = ctx; ctx.__errors = [];
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(gjs, 'utf8'), ctx, { filename: 'actors.global.js' });
vm.runInContext(fs.readFileSync(djs, 'utf8'), ctx, { filename: 'actors_data.js' });
const T = ctx.TSActors, D = ctx.TS_ACTOR_DATA;
ok(T && typeof T.createActorRenderer === 'function' && typeof T.globalSource === 'function' && typeof T.createSkeletalActorFactory === 'function', 'IIFE 全局 TSActors 导出齐全', T && Object.keys(T));
ok(T.motionIds().join() === 'gunner,lutia,beast', '三个动作模块已登记', T.motionIds());
const ids = Object.keys(D || {});
const assetIds = fs.readdirSync(path.join(ROOT, 'assets', 'actors')).filter((d) => fs.existsSync(path.join(ROOT, 'assets', 'actors', d, 'rig.json')));
ok(ids.sort().join() === assetIds.sort().join(), 'TS_ACTOR_DATA 与 assets/actors 一致', { ids, assetIds });
for (const id of ids) {
  const disk = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'actors', id, 'rig.json'), 'utf8'));
  ok(JSON.stringify(disk) === JSON.stringify(D[id].rig), id + ' 的 rig 与磁盘一致（生成文件没过期）');
}

const env = fakeEnv();
const r = T.createActorRenderer(fakeCanvas(fakeGL()), { source: T.globalSource(), env });
try { await r.preload(ids); ok(true); } catch (e) { ok(false, 'globalSource 预载全部演员', e.message); }
const actors = ids.map((id, i) => {
  const a = r.spawn(id, { ref: 'x' + i });
  const hero = D[id].rig.kind === 'hero';
  a.place({ x: hero ? 430 : 960, y: 600, s: 1, face: hero ? 1 : -1, figH: hero ? 210 : D[id].rig.cls === 'S' ? 120 : 200 });
  return a;
});
for (const name of ['attack', 'hit', 'cast', 'windup', 'down', 'revive', 'death']) {
  const res = [];
  for (const a of actors) { if (a.state === 'dead') a.setState('idle'); a.playAction(name, { dx: a._dbg.tpl.kind === 'hero' ? 400 : -400, dy: 6 }).then((v) => res.push(v)); }
  for (let i = 0; i < 60; i++) env.run(1000 / 30);
  await flush();
  ok(res.length === actors.length, name + '：全部演员的 Promise 都兑现', res);
}
ok(ctx.__errors.length === 0 && errors.length === 0, '零运行错误', ctx.__errors.concat(errors).slice(0, 3));
r.dispose();
console.log((fail ? 'FAIL' : 'PASS') + ' bundle.test：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
