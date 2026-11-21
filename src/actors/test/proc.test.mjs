// 程序演员单测（纯 Node，< 1 秒）：node --test src/actors/test/proc.test.mjs
// 守住：①每个程序演员的 rig（模板派生）都过 validateRig、能 buildTemplate；纹理尺寸在 TEX_LIMIT 内；
//       ②画纹理不抛错、不往画布传 NaN / Infinity（用记录调用的假 2D 上下文）、确实画了东西；
//       ③stage 的 ENEMY_ACTORS 里每个指向程序演员的 key 都在 core ENEMIES 里；④procSource 对非程序演员原样转给底层源。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROC_ACTORS, procRig, paintActor, procSource, isProcActor } from '../proc/index.js';
import { validateRig, buildTemplate } from '../rig.js';
import { getMotion } from '../motions/index.js';
import { TEX_LIMIT } from '../contracts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tplRig = (id) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', id, 'rig.json'), 'utf8'));

function fakeCanvas(w, h) {
  const calls = { n: 0, bad: [] };
  const chk = (name, args) => { calls.n++; for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) calls.bad.push(name); };
  const grad = () => ({ addColorStop(o, c) { if (!(o >= 0 && o <= 1)) calls.bad.push('stop ' + o); if (typeof c !== 'string') calls.bad.push('color'); } });
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a) => { chk(k, a); return grad(); };
      if (k in t) return t[k];
      return (...a) => chk(k, a);
    },
    set(t, k, v) { t[k] = v; if (typeof v === 'number' && !Number.isFinite(v)) calls.bad.push(k); return true; },
  });
  return { width: w, height: h, getContext: () => ctx, calls };
}

test('程序演员：rig 过校验、能建模板、纹理尺寸在上限内', () => {
  for (const id of Object.keys(PROC_ACTORS)) {
    const r = procRig(id, tplRig(PROC_ACTORS[id].tpl));
    assert.doesNotThrow(() => validateRig(r), id);
    const p = r.parts[0], w = Math.round(p.w * r.scale), h = Math.round(p.h * r.scale);
    assert.ok(w <= TEX_LIMIT.side && h <= TEX_LIMIT.side && w * h <= TEX_LIMIT.totalPx, `${id} 纹理 ${w}×${h}`);
    assert.doesNotThrow(() => buildTemplate(r, getMotion(r.motion), () => null), id + ' buildTemplate');
    assert.equal(r.id, id); assert.equal(r.kind, 'enemy'); assert.equal(r.faceDrawn, -1, id + ' 朝左');
  }
});

test('程序演员：画纹理不抛错、没有 NaN、确实画了东西', () => {
  for (const id of Object.keys(PROC_ACTORS)) {
    const r = procRig(id, tplRig(PROC_ACTORS[id].tpl)), p = r.parts[0];
    const cv = fakeCanvas(Math.round(p.w * r.scale), Math.round(p.h * r.scale));
    assert.doesNotThrow(() => paintActor(id, cv), id);
    assert.deepEqual(cv.calls.bad, [], id + ' 传了非有限数');
    assert.ok(cv.calls.n > 30, id + ' 画得太少：' + cv.calls.n);
  }
});

test('stage 映射：指向程序演员的敌人 key 都在 core 里；第一幕的水母 / 维护机 / 木桩不再是灰盒', async () => {
  const { ENEMY_ACTORS } = await import('../../battle/stage/cast.js');
  const { ENEMIES } = await import('../../core/index.js');
  for (const [k, v] of Object.entries(ENEMY_ACTORS)) if (v && isProcActor(v)) assert.ok(ENEMIES[k], k);
  for (const k of ['jelly', 'drone', 'dummy']) assert.ok(isProcActor(ENEMY_ACTORS[k]), k);
});

test('procSource：程序演员从模板派生，其余原样转给底层源', async () => {
  const base = { kind: 'fake', rig: async (id) => tplRig(id), image: async (id, f) => ({ id, f }) };
  const s = procSource(base, null);
  const r = await s.rig('jelly');
  assert.equal(r.id, 'jelly');
  assert.equal((await s.rig('spore')).id, 'spore');
  assert.deepEqual(await s.image('spore', 'body.png'), { id: 'spore', f: 'body.png' });
});
