/* 资产版本切换（src/actors/alt.js，菲尔 v4 缺省 / 旧 4.4 头身回退）纯 node 单测。运行：node src/actors/test/alt.test.mjs
 *   ① parseAltOverride / altOverrides（?gunnerSd= 简写 > ?actorAlt= > localStorage > __tsActorAlt）/ resolveAlt（self、use、未知键）
 *   ② assets：gunner/rig.json 的 alt 指向存在的 gunner_v2 目录；两版 rig 都过 validateRig、动作模块同为 gunner、锚点名一致（特效只认 muzzle / muzzle2）
 *   ③ 渲染器：缺省加载 v4；opts.alt { gunner: 'v2' } 换目录读旧图、id 仍是 gunner；未知版本 warn 不抛错；v4 上 ?reshape=gunner:q 忽略（warn）不抛错
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAltOverride, altOverrides, resolveAlt } from '../alt.js';
import { validateRig } from '../rig.js';
import { createActorRenderer } from '../renderer.js';
import { fakeGL, fakeCanvas, fakeEnv, fakeSource } from './fakes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
let pass = 0, fail = 0;
const ok = (c, m, v) => { if (c) { pass++; return true; } fail++; console.log('FAIL ' + m + (v !== undefined ? '  → ' + JSON.stringify(v) : '')); return false; };
const read = (d) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/actors', d, 'rig.json'), 'utf8'));

/* ① */
{
  const o = parseAltOverride('gunner:v2, lutia:x ,bad');
  ok(o.gunner === 'v2' && o.lutia === 'x' && !('bad' in o), '① parseAltOverride', o);
  const g = { location: { search: '?enc=H1&gunnerSd=v2&actorAlt=gunner:v9,lutia:z' }, localStorage: { getItem: () => 'gunner:v7,spore:k' }, __tsActorAlt: { hawk: 'q' } };
  const ov = altOverrides(g);
  ok(ov.gunner === 'v2' && ov.lutia === 'z' && ov.spore === 'k' && ov.hawk === 'q', '① altOverrides：?gunnerSd 优先，其次 actorAlt、localStorage、__tsActorAlt', ov);
  ok(Object.keys(altOverrides({})).length === 0, '① 没有 location / localStorage → 空表');
  const rig = { id: 'gunner', alt: { self: 'v4', use: null, dirs: { v2: 'gunner_v2' } } };
  ok(resolveAlt(rig, {}) === null, '① 缺省（use null）→ 本目录');
  ok(resolveAlt(rig, { gunner: 'v4' }) === null, '① 覆盖成 self → 本目录');
  const r2 = resolveAlt(rig, { gunner: 'v2' });
  ok(r2 && r2.dir === 'gunner_v2' && r2.key === 'v2', '① 覆盖 v2 → gunner_v2', r2);
  ok(resolveAlt(Object.assign({}, rig, { alt: Object.assign({}, rig.alt, { use: 'v2' }) }), {}).dir === 'gunner_v2', '① rig.alt.use = v2 → 整体回退');
  const r3 = resolveAlt(rig, { gunner: 'zz' });
  ok(r3 && r3.unknown && r3.dir === null, '① 未知版本 → unknown', r3);
  ok(resolveAlt({ id: 'lutia' }, { lutia: 'v2' }) === null, '① 没写 alt 的演员 → 不切换');
}

/* ② */
const v4 = read('gunner'), v2 = read('gunner_v2');
{
  ok(v4.alt && v4.alt.self === 'v4' && v4.alt.use === null && v4.alt.dirs.v2 === 'gunner_v2', '② gunner/rig.json：alt = { self v4, use null, dirs.v2 gunner_v2 }', v4.alt);
  let e = null; try { validateRig(JSON.parse(JSON.stringify(v4))); validateRig(Object.assign(JSON.parse(JSON.stringify(v2)), { id: 'gunner' })); } catch (x) { e = x.message; }
  ok(!e, '② 两版 rig 都过 validateRig', e);
  ok(v4.motion === 'gunner' && v2.motion === 'gunner', '② 两版动作模块都是 gunner');
  ok(Object.keys(v4.anchors).sort().join() === Object.keys(v2.anchors).sort().join() && v4.anchors.muzzle.bone === 'gunL' && v4.anchors.muzzle2.bone === 'gunR', '② 锚点名一致，muzzle 挂 gunL（举起的主枪）、muzzle2 挂 gunR（垂下的副枪）');
  ok(!v4.reshapes && v2.reshapes && v2.reshapes.q, '② 程序比例方案 q 只在旧版');
}

/* ③ */
{
  const rigs = { gunner: () => v4, gunner_v2: () => v2 };
  const warns = [];
  const mk = async (opts) => {
    const r = createActorRenderer(fakeCanvas(fakeGL()), Object.assign({ source: fakeSource(rigs), env: fakeEnv(), idleMode: 'still' }, opts));
    await r.preload(['gunner']);
    const a = r.spawn('gunner', { ref: 'p2' }); a.place({ x: 400, y: 600, s: 1, face: 1, figH: 210 });
    const f = { x: 0, y: 0 }, h = { x: 0, y: 0 }, m = { x: 0, y: 0 }; a.getAnchor('foot', f); a.getAnchor('head', h); a.getAnchor('muzzle', m);
    const t = a._dbg && a._dbg.tpl;
    const res = { foot: [f.x, f.y], head: [h.x, h.y], muzzle: [m.x, m.y], figRef: t && t.figRef, id: t && t.rig && t.rig.id, warns: (r.warnings ? r.warnings() : []) };
    r.dispose();
    return res;
  };
  const d4 = await mk({ alt: {} }), d2 = await mk({ alt: { gunner: 'v2' } });
  ok(Math.abs(d4.figRef - (v4.fit.foot[1] - v4.fit.top)) < 1, '③ 缺省加载 v4（figRef = v4 身高）', d4.figRef);
  ok(Math.abs(d2.figRef - (v2.fit.foot[1] - v2.fit.top)) < 1 && d2.id === 'gunner', '③ alt v2 → 读 gunner_v2 目录，模板 id 仍是 gunner', { figRef: d2.figRef, id: d2.id });
  ok(Math.abs(d4.foot[0] - d2.foot[0]) < 0.5 && Math.abs(d4.foot[1] - d2.foot[1]) < 0.5, '③ 两版脚底锚点（设计坐标）相同 = 同一站位', { v4: d4.foot, v2: d2.foot });
  ok(Math.abs((d4.foot[1] - d4.head[1]) - (d2.foot[1] - d2.head[1])) < 3, '③ 两版头顶锚点高度相近（同身高 210）', { v4: d4.head, v2: d2.head });
  let e1 = null; try { await mk({ alt: { gunner: 'zz' } }); } catch (x) { e1 = x.message; }
  ok(!e1, '③ 未知版本：按缺省目录加载、不抛错', e1);
  let e2 = null; try { await mk({ alt: {}, reshape: { gunner: 'q' } }); } catch (x) { e2 = x.message; }
  ok(!e2, '③ v4 上 reshape gunner:q：忽略（v4 没有 reshapes.q），不抛错', e2);
  let e3 = null; try { await mk({ alt: { gunner: 'v2' }, reshape: { gunner: 'q' } }); } catch (x) { e3 = x.message; }
  ok(!e3, '③ v2 + reshape q 照常可用', e3);
}

console.log((fail ? 'FAIL' : 'PASS') + ' alt.test：' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
