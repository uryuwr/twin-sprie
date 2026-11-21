/* 切入演出 · node 单测（不开浏览器）：node src/render/cutin/test/cutin.test.mjs（工程根目录；SELFCHECK=1 故意造一条失败）
 * 查：频率决策（三档 × 本场首次 / 重复 × 双人 / 稀有 / 招牌 / 合体技 / 首领）、时长、取景几何（眼落点、镜像）、关键帧求值、
 *     网格数据与立绘表一致、烘焙图都在、形变绘制不出 NaN、node 桩里视图模块不建 DOM 不写值。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideCutin, CUTIN_MODES } from '../settings.js';
import { cutinDuration, frameOf, srcToDesign, evalTrack, norm, bezier, swayField, warpDraw } from '../cutin.js';
import { PORTRAITS } from '../portraits.js';
import { CUTIN_RIGS } from '../rigs_data.js';
import { createCutinView, cutinTiming, BEAT_GUARD_MS } from '../view.js';
import { CARDS, ENEMIES } from '../../../core/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// ① 频率决策
const rare = Object.values(CARDS).find((c) => c.rarity === 'rare' && !c.duo && !c.signature);
const sig = Object.values(CARDS).find((c) => c.rarity === 'rare' && !c.duo && c.signature);
const duo = Object.values(CARDS).find((c) => c.duo);
const common = Object.values(CARDS).find((c) => c.rarity === 'common');
ok(rare && sig && duo && common, '卡表里找得到稀有 / 招牌稀有 / 双人 / 普通牌');
{
  const seen = new Set(), C = { mode: 'all', seen, cards: CARDS, enemies: ENEMIES };
  const cp = (id, pid = 'p1') => ({ type: 'cardPlay', pid, uid: 'u' + Math.random(), id });
  ok(decideCutin(cp(rare.id), C).kind === 'flash', '全部：稀有首次 = 快切 0.95 s');
  ok(decideCutin(cp(rare.id), C) === null, '全部：同一张稀有第二次不切');
  ok(decideCutin(cp(rare.id, 'p2'), C).kind === 'flash', '全部：搭档打同名稀有算另一张（按出牌人分）');
  ok(decideCutin(cp(sig.id), C).kind === 'solo', '全部：招牌稀有首次 = 完整大招 1.5 s');
  ok(decideCutin(cp(duo.id), C).kind === 'duo', '全部：双人卡首次 = 1.2 s');
  ok(decideCutin(cp(duo.id), C).kind === 'duoShort', '全部：双人卡重复 = 0.7 s 短切');
  ok(decideCutin(cp(common.id), C) === null, '普通牌不切');
  ok(decideCutin({ type: 'comboFire', name: '星门洞开', by: ['p1', 'p2'] }, C).kind === 'combo', '合体技每次都切');
  const bs = { type: 'battleStart', snapshot: { tier: 'boss', enemies: [{ key: 'ise' }] } };
  const b = decideCutin(bs, C);
  ok(b && b.kind === 'boss' && b.boss === 'ise', '首领战开场 = 首领登场（认出 ise）');
  ok(decideCutin({ type: 'battleStart', snapshot: { tier: 'normal', enemies: [{ key: 'jelly' }] } }, C) === null, '普通战开场不切');
}
{
  const seen = new Set(), C = { mode: 'key', seen, cards: CARDS, enemies: ENEMIES };
  ok(decideCutin({ type: 'cardPlay', pid: 'p1', id: rare.id }, C) === null, '精简：稀有不切');
  ok(decideCutin({ type: 'cardPlay', pid: 'p1', id: duo.id }, C).kind === 'duoShort', '精简：双人首次 = 短切');
  ok(decideCutin({ type: 'cardPlay', pid: 'p1', id: duo.id }, C) === null, '精简：双人重复不切');
  ok(decideCutin({ type: 'comboFire', name: 'x' }, C).kind === 'combo', '精简：合体技照切');
}
{
  const C = { mode: 'off', seen: new Set(), cards: CARDS, enemies: ENEMIES };
  ok([{ type: 'comboFire' }, { type: 'cardPlay', pid: 'p1', id: duo.id }, { type: 'battleStart', snapshot: { tier: 'boss', enemies: [{ key: 'ise' }] } }].every((e) => decideCutin(e, C) === null), '关：一律不切');
  ok(CUTIN_MODES.join() === 'all,key,off', '三档');
}
// 两端同一事件流 → 同一决策（联机）
{
  const evs = [{ type: 'battleStart', snapshot: { tier: 'normal', enemies: [] } }, { type: 'cardPlay', pid: 'p1', id: rare.id }, { type: 'cardPlay', pid: 'p2', id: duo.id }, { type: 'cardPlay', pid: 'p1', id: rare.id }, { type: 'cardPlay', pid: 'p2', id: duo.id }];
  const run = () => { const C = { mode: 'all', seen: new Set(), cards: CARDS, enemies: ENEMIES }; return evs.map((e) => { const d = decideCutin(e, C); return d ? d.kind : '-'; }).join(); };
  ok(run() === run() && run() === '-,flash,duo,-,duoShort', '同一事件流两次决策一致：' + run());
}

// ② 时长
ok(cutinDuration('solo') === 1500 && cutinDuration('flash') === 950 && cutinDuration('duo') === 1200 && cutinDuration('duoShort') === 700 && cutinDuration('combo') === 1700 && cutinDuration('boss') === 1900, '时长表');
ok(cutinDuration('combo', 'still') === 650, '省电静态版 0.65 s');
ok(['solo', 'flash', 'duo', 'combo', 'boss'].every((k) => cutinDuration(k) <= 1900), '最长不超过 1.9 s');

// ③ 取景：眼落在指定点；镜像后眼仍在指定点、源图左边跑到右边
for (const key of ['gunner', 'lutia', 'nova']) {
  const P = PORTRAITS[key];
  for (const flip of [false, true]) {
    const F = frameOf(P, { K: 100, ax: 500, ay: 330, flip });
    const e = srcToDesign(F, P, { x: 0, y: 0, s: 1, r: 0 }, null, P.eye[0], P.eye[1]);
    ok(near(e.x, 500, 1e-6) && near(e.y, 330, 1e-6), `${key}${flip ? ' 镜像' : ''}：眼落在 (500, 330)（${e.x.toFixed(2)}, ${e.y.toFixed(2)}）`);
    const c = srcToDesign(F, P, { x: 0, y: 0, s: 1, r: 0 }, null, P.eye[0], P.chin);
    ok(near(c.y - e.y, 100, 1e-6), `${key}：眼—下巴 = K`);
    const l = srcToDesign(F, P, { x: 0, y: 0, s: 1, r: 0 }, null, 0, P.eye[1]);
    ok(flip ? l.x > 500 : l.x < 500, `${key}${flip ? ' 镜像' : ''}：源图左边在眼的${flip ? '右' : '左'}侧`);
    const z = srcToDesign(F, P, { x: 20, y: -10, s: 1.1, r: 3 }, { x: 5, y: 0 }, P.eye[0], P.eye[1]);
    ok(near(z.x, 525, 1e-6) && near(z.y, 320, 1e-6), `${key}：推拉以眼为轴（眼只受平移影响）`);
  }
}

// ④ 关键帧
{
  const tr = { kf: norm([[100, { x: -10, o: 0 }, 'linear'], [300, { x: 10, o: 1 }]]) };
  const EZ = { linear: (u) => u };
  ok(evalTrack(tr, 0, EZ).x === -10 && evalTrack(tr, 400, EZ).x === 10 && near(evalTrack(tr, 200, EZ).x, 0), '关键帧：两端夹住、中点线性');
  ok(evalTrack(tr, 200, EZ).s === 1 && evalTrack(tr, 200, EZ).r === 0, '关键帧：没写的量取缺省');
  const bz = bezier('cubic-bezier(0.16, 0.84, 0.3, 1)');
  let mono = true, prev = -1; for (let i = 0; i <= 20; i++) { const v = bz(i / 20); if (v < prev - 1e-9) mono = false; prev = v; }
  ok(mono && near(bz(0), 0) && near(bz(1), 1), 'enter 缓动单调、端点 0 / 1');
}

// ⑤ 网格数据与立绘表一致、烘焙图都在
for (const [key, P] of Object.entries(PORTRAITS)) {
  ok(fs.existsSync(path.join(ROOT, 'assets', 'cutin', key + '.webp')), `assets/cutin/${key}.webp 存在`);
  if (!P.sway) { ok(!CUTIN_RIGS[key], `${key} 不做形变也没有网格`); continue; }
  const R = CUTIN_RIGS[key];
  ok(!!R, `${key} 有网格（tools/cutin_bake.mjs 生成）`);
  if (!R) continue;
  ok(R.w.length === (R.cols + 1) * (R.rows + 1) && R.ph.length === R.w.length && R.occ.length === R.cols * R.rows, `${key} 网格数组长度`);
  ok(R.cols * R.cell >= P.w && R.rows * R.cell >= P.h, `${key} 网格盖满源图`);
  const moving = R.w.filter((v) => v > 2).length;
  ok(moving > 20 && moving < R.w.length * 0.6, `${key} 摆动顶点 ${moving} / ${R.w.length}（有东西摆、身体不摆）`);
  // 保护区（脸）里的顶点不摆
  const box = P.protect.box[0], VW = R.cols + 1;
  let faceMove = 0;
  for (let j = 0; j <= R.rows; j++) for (let i = 0; i <= R.cols; i++) { const x = i * R.cell, y = j * R.cell; if (x > box[0] + 40 && x < box[0] + box[2] - 40 && y > box[1] + 40 && y < box[1] + box[3] - 40 && R.w[j * VW + i] > 2) faceMove++; }
  ok(faceMove === 0, `${key} 脸部保护区内没有摆动顶点`);
}

// ⑥ 形变绘制：假 2D 上下文记账，不出 NaN
{
  const calls = { draw: 0, tf: 0, bad: 0 };
  const chk = (...a) => { for (const v of a) if (typeof v === 'number' && !Number.isFinite(v)) calls.bad++; };
  const g = { save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect: chk, moveTo: chk, lineTo: chk, transform: (...a) => { calls.tf++; chk(...a); }, drawImage: (im, ...a) => { calls.draw++; chk(...a); } };
  const P = PORTRAITS.gunner, R = CUTIN_RIGS.gunner, img = { naturalWidth: Math.round(P.w * 0.8), naturalHeight: Math.round(P.h * 0.8) };
  const sc = {};
  for (const t of [0, 0.3, 1.1]) { swayField(R, P, t, 1, 0.5, sc); const tris = warpDraw(g, img, P, R, sc, 0.5); ok(tris > 0, `形变 t=${t}：画了 ${tris} 个三角`); }
  ok(calls.bad === 0, '形变绘制参数无 NaN / Infinity');
  let zero = true; for (let v = 0; v < R.w.length; v++) if (R.w[v] <= 2 && (Math.abs(sc.dx[v]) > 1e-3)) zero = false;
  ok(zero, '权重为 0 的顶点不动');
  let maxd = 0; for (let v = 0; v < R.w.length; v++) maxd = Math.max(maxd, Math.hypot(sc.dx[v], sc.dy[v]));
  ok(maxd > 3 && maxd < P.sway.amp * 3, `最大位移 ${maxd.toFixed(1)} 源图像素（在摆幅量级内）`);
}

// ⑦ node 桩：视图模块不建 DOM、不写值、不返回节拍
{
  const v = createCutinView();
  v.mount({ dom: { stage: {} }, data: { CARDS, ENEMIES }, config: () => ({}) });
  const r = v.play({ type: 'cardPlay', pid: 'p1', id: duo.id }, { speed: 1, local: 'p1' });
  ok(r === undefined, 'node 桩里没有播放器 → 不返回节拍');
  v.update({}); v.clear(); v.destroy();
  ok(v.stats.writes === 0, '视图模块不写 DOM');
}

// ⑧ 演出倍率：全部时长按倍率缩放，等跃迁 + 等解码 + 播放 ≤ 控制器兜底的 80%（speed = 1 / 3 / 0）
{
  const src = fs.readFileSync(path.join(ROOT, 'src/battle/controller.js'), 'utf8');
  const m = /const BEAT_GUARD = (\d+);/.exec(src);
  ok(m && +m[1] === BEAT_GUARD_MS, `视图里的兜底常量与 controller.js 一致（${m && m[1]} / ${BEAT_GUARD_MS}）`);
  for (const sp of [1, 3, 0.5]) for (const k of ['solo', 'flash', 'duo', 'duoShort', 'combo', 'boss']) for (const q of ['high', 'still']) {
    const t = cutinTiming(k, q, sp), guard = BEAT_GUARD_MS / Math.max(sp, 0.25);
    ok(t && Math.abs(t.play - cutinDuration(k, q) / sp) < 1e-6, `${k}/${q} ×${sp}：播放时长按倍率缩放（${t && t.play.toFixed(0)} ms）`);
    ok(t && t.play + t.decodeWait + t.warpMax <= 0.8 * guard + 1e-6, `${k}/${q} ×${sp}：等跃迁 + 解码 + 播放 ${t && (t.play + t.decodeWait + t.warpMax).toFixed(0)} ≤ 兜底 80% ${(0.8 * guard).toFixed(0)}`);
    ok(t && t.cap < guard, `${k}/${q} ×${sp}：硬上限 ${t && t.cap.toFixed(0)} < 兜底 ${guard.toFixed(0)}`);
  }
  ok(cutinTiming('boss', 'high', 0) === null, '倍率 0：不切');
}
// ⑨ 视图 + 假播放器：播放器卡住时，节拍在硬上限兑现（< 兜底）并跳过；倍率 0 不返回节拍
{
  const mk = (ms) => { const pl = { skips: 0, rates: [], busy: () => !!pl.p, skip() { pl.skips++; if (pl.res) pl.res('skip'); pl.p = null; }, setRate(r) { pl.rates.push(r); }, preload: () => Promise.resolve(), play(spec) { pl.spec = spec; pl.p = new Promise((r) => { pl.res = r; if (ms != null) setTimeout(() => { pl.p = null; r('end'); }, ms); }); return pl.p; } }; return pl; };
  const ev = { type: 'comboFire', name: '星门洞开', by: ['p1', 'p2'], eid: 'e1' };
  const ctxOf = (pl) => ({ dom: {}, data: { CARDS, ENEMIES }, config: () => ({ chars: { p1: 'lutia', p2: 'gunner' } }) });
  const stuck = mk(null), v1 = createCutinView({ createPlayer: () => stuck, quality: () => 'high', mode: () => 'all' });
  v1.mount(ctxOf(stuck));
  ok(v1.play(ev, { speed: 0, local: 'p1' }) === undefined, '视图：倍率 0 不返回节拍');
  const t0 = Date.now();
  const why = await v1.play(ev, { speed: 3, local: 'p1' });
  const dt = Date.now() - t0, guard3 = BEAT_GUARD_MS / 3;
  ok(why === 'cap' && stuck.skips === 1, `视图：播放器卡住 → 到硬上限兑现并跳过（${why}，skip ${stuck.skips}）`);
  ok(dt < guard3 - 100, `视图：×3 下节拍 ${dt} ms 早于控制器兜底 ${guard3.toFixed(0)} ms`);
  ok(stuck.spec.speed === 3 && stuck.spec.decodeWait <= 300 + 1e-6, `视图：spec 带倍率 3、解码等待 ${stuck.spec.decodeWait.toFixed(0)} ms ≤ 900 ÷ 3`);
  const fine = mk(40), v2 = createCutinView({ createPlayer: () => fine, quality: () => 'high', mode: () => 'all' });
  v2.mount(ctxOf(fine));
  ok((await v2.play(ev, { speed: 1, local: 'p1' })) === 'end', '视图：正常播完兑现 end');
  const slow = mk(null), v3 = createCutinView({ createPlayer: () => slow, quality: () => 'high', mode: () => 'all' });
  v3.mount(ctxOf(slow));
  const pr = v3.play(ev, { speed: 1, local: 'p1' });
  v3.update({ speed: 2 }); ok(slow.rates.join() === '2', '视图：演出中倍率变了 → 播放器跟着改倍率');
  v3.update({ speed: 0 }); ok(slow.skips === 1, '视图：演出中倍率变 0 → 立即跳过');
  ok((await pr) === 'skip', '视图：倍率 0 跳过后节拍兑现 skip');
}

if (process.env.SELFCHECK) ok(false, '自检：故意失败');
console.log(`${fail ? 'FAIL' : 'PASS'} cutin.test：${pass} 过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
