// 千灯真实 rig 和图片。覆盖半灭、全灭、图集各级、实例属性、资源生命周期和原逐件路径。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { planBatches } from '../batch.js';
import { createActor } from '../actor.js';
import { createRenderer } from '../mesh_rig.js';
import { buildTemplate } from '../rig.js';
import { getMotion } from '../motions/index.js';
import { fakeGL, fakeCanvas } from './fakes.mjs';

const assets = new URL('../../../assets/actors/', import.meta.url);
function load(id) {
  const dir = new URL(id + '/', assets);
  const rig = JSON.parse(fs.readFileSync(new URL('rig.json', dir)));
  const t = buildTemplate(rig, getMotion(rig.motion), null);
  for (const p of t.parts) {
    const header = fs.readFileSync(new URL(p.file, dir));
    p.img = { width: header.readUInt32BE(16), height: header.readUInt32BE(20), file: p.file };
  }
  return t;
}
for (const [id, count, maxLights] of [['qiandeng', 17, 8], ['qiandeng2', 9, 4]]) {
  const tpl = load(id);
  tpl.batches = planBatches(tpl);
  const [batch] = tpl.batches;
  assert.equal(batch.mesh.count, count);
  assert.deepEqual(tpl.parts.slice(batch.j0, batch.j1).map(p => p.img), batch.img.mipCopies.filter(c => c.level === 0).map(c => c.image));
  const copies = batch.img.mipCopies;
  for (const [n, c] of copies.entries()) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= batch.img.width && c.y + c.h <= batch.img.height);
    assert.equal(c.w, Math.max(1, c.image.width >> c.level));
    assert.equal(c.h, Math.max(1, c.image.height >> c.level));
    for (const d of copies.slice(n + 1)) {
      assert.ok(c.x + c.w <= d.x || d.x + d.w <= c.x || c.y + c.h <= d.y || d.y + d.h <= c.y);
    }
  }
  const view = { pk: 1, rx: 0, ry: 0 };
  const host = { kick() {}, live: () => false, speed: () => 0 };
  const a = createActor(host, tpl, { seed: 3 });
  a.place({ x: 256, y: 400, s: 1, figH: 320 });
  let previous = null;
  for (let level = maxLights; level >= 0; level -= 0.5) {
    a.react('level', { v: level, snap: true });
    a._update(0);
    const render = off => {
      globalThis.__tsPartBatchOff = off;
      const draws = [];
      a._draw({ draw: (inst, img) => draws.push({ corners: inst.pos.slice(), img }) }, view);
      return draws;
    };
    const off = render(true), on = render(false);
    assert.equal(off.length - on.length, count - 1);
    assert.equal(on.at(-1).img, batch.img);
    const expected = off.slice(batch.j0).flatMap(d => Array.from(d.corners));
    assert.deepEqual(Array.from(on.at(-1).corners), expected);
    if (previous) assert.notDeepEqual(expected, previous, id + ' level ' + level);
    previous = expected;
  }
  delete globalThis.__tsPartBatchOff;

  // 走真实 WebGL 调用入口，记录 draw 类型和实例数。上下文恢复后也用同一份 CPU 源图重建。
  const gl = fakeGL(), canvas = fakeCanvas(gl);
  const instances = [], divisors = [], uploads = [];
  Object.assign(gl, {
    getParameter: () => null, createFramebuffer: () => ({}), deleteFramebuffer() {}, bindFramebuffer() {},
    framebufferTexture2D() {}, checkFramebufferStatus: () => 1, FRAMEBUFFER_COMPLETE: 1,
    texStorage2D() {}, copyTexSubImage2D: (...v) => uploads.push(v),
    vertexAttribDivisor: (...v) => divisors.push(v), drawElementsInstanced: (...v) => instances.push(v),
  });
  const r = createRenderer({ canvas });
  for (let frame = 0; frame < 3; frame++) {
    if (frame === 2) { canvas.fire('webglcontextlost', { preventDefault() {} }); canvas.fire('webglcontextrestored'); }
    r.begin(0, 0, 300, 150, true);
    a._draw(r, view);
    assert.equal(instances.length, frame + 1);
    assert.deepEqual(instances[frame], [gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, count]);
    assert.equal(uploads.length, copies.length * (frame === 2 ? 2 : 1));
  }
  assert.deepEqual(divisors.slice(0, 3), [[2, 1], [3, 1], [4, 1]]);
  r.dispose();
  assert.deepEqual(r.stats(), { textures: 0, meshes: 0, instances: 0 });
  console.log('PASS', id, count, '个实例，灯数', maxLights, '至 0（含半格），', copies.length, '个 mip 区域，重建 / 销毁');
}
for (const { name } of fs.readdirSync(fileURLToPath(assets), { withFileTypes: true })) {
  if (name !== 'qiandeng' && name !== 'qiandeng2') assert.equal(planBatches({ id: name }), null);
}
console.log('PASS 其他演员沿用原路径');
