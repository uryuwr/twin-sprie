/* 凛的骨骼动作 · 实拍联排（和露缇亚并排）+ 出招与特效对时 + 集显帧耗前后对比（战斗视觉岗 2026-11-23）
 * 运行（走槽位锁，同一时间只开一个浏览器）：
 *   RUN_MAX=1 node tools/run.mjs rin_actions                              1280×720：对时断言 + 联排图
 *   IGPU=1 Q=mid W=1600 H=900 BENCH=1 SHEET=0 RUN_MAX=1 node tools/run.mjs rin_actions      只量帧耗（集显中档）
 *   BASE_RIG=<改前的 rig.json>：帧耗对比的"改前"（缺省 work/rin_legs/rig_before.json）。同一浏览器会话里把 rin/rig.json 的请求换成改前的那份
 *   （PNG 没变，所以只换 rig 就是改前的 12 骨骼演员），改前 / 改后交替各量 ROUNDS 轮取中位，不受跨会话集显波动影响。
 * 对时口径（src/battle/fx/vfx_motifs.js）：frostCharge 在出牌 cue 那一刻起，剑尖霜晶 0.13–0.28 秒亮起停住；frostCleave 在命中 cue 起。
 *   ① 出牌 cue 的那一帧演员已经开始 attack；② cue 后 0.15–0.28 秒剑尖举在头顶以上、移动 ≤ 14 设计 px（"蓄势停顿"）；
 *   ③ 命中 cue 落在演员的命中帧（rig.actions.attack.hit）；④ 命中帧剑尖砸到脚底高度附近。
 * 输出：work/shots/rin_actions/sheet_<宽>.jpg（联排）、charge_<宽>.png / cleave_<宽>.png（蓄势 / 落刃定格，含特效）、timing_<宽>.json、bench.json。
 * 取帧：演员渲染器慢放到 0.25×，姿势时间到点后 setSpeed(1e-5) 定格（美术坑 PA76），再截演员四周一块；不前冲（原地）。 */
import fs from 'node:fs';
import path from 'node:path';
import { CARDS, battleConfig, createBattle, apply } from '../../src/core/index.js';
import { check, summary, d2c } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720), TAG = String(VW);
const OUT = path.resolve('work/shots/rin_actions');
const Q = process.env.Q || 'high';
const ROUNDS = Number(process.env.ROUNDS || 5);
const chars = { p1: 'rin', p2: 'lutia' };
const RIG = JSON.parse(fs.readFileSync(path.resolve('assets/actors/rin/rig.json'), 'utf8'));
const LRIG = JSON.parse(fs.readFileSync(path.resolve('assets/actors/lutia/rig.json'), 'utf8'));
const HIT = RIG.actions.attack.hit;

function config() {
  const cfg = { ...battleConfig({ enc: 'E1', seed: 7, chars, decks: { p1: ['fullArc', 'fullArc', 'frostGuard', 'frostGuard', 'frostGuard'] }, noCst: true }), chars, run: true };
  const s = createBattle(cfg).state;
  const inst = s.players.p1.hand.find((c) => c.id === 'fullArc');
  if (!inst) throw new Error('起手没有斩月');
  const cmd = { type: 'playCard', pid: 'p1', uid: inst.uid, target: CARDS.fullArc.target === 'enemy' ? s.enemies[0].id : null };
  const r = apply(s, cmd);
  if (!r.ok) throw new Error('斩月打不出：' + r.reason);
  return { cfg, cmd };
}

async function boot(page, origin, cfg) {
  await page.goto(origin + '/?enc=E1&quality=' + Q);
  await page.waitForFunction(() => window.__ready && window.__ts);
  await page.evaluate(async (cfg) => { window.__ts.speed(0); await window.__ts.restart(cfg); }, cfg);
  await page.waitForFunction(() => window.__tsStage?.vfx && window.__tsActorRenderer?.actors.some((a) => a.id === 'rin' && a.placed && a.ref === 'p1'));
  await page.evaluate(() => { window.__tsStage.setActive(true); window.__tsStage.vfx.atlasData(); window.__ts.speed(1); });
  await page.evaluate(() => window.__ts.idle());
}

/* —— 出招与特效对时 —— */
function armRecorder() {
  const st = window.__tsStage, vfx = st.vfx, a = window.__tsActorRenderer.actors.find((x) => x.ref === 'p1');
  const R = (window.__rec = { cues: [], frames: [], on: true });
  vfx.onCue((cu) => { if (R.on) R.cues.push({ type: cu.type, phase: cu.phase || null, id: (cu.recipe && cu.recipe.id) || (cu.ev && cu.ev.id) || null, t: performance.now() / 1000, pt: a.action ? a._dbg.S.pt : null, act: a.action }); });
  const o = { x: 0, y: 0 }, h = { x: 0, y: 0 }, f = { x: 0, y: 0 }, hd = { x: 0, y: 0 };
  const tick = () => {
    if (!R.on) return;
    a.getAnchor('tip', o); a.getAnchor('hand', h); a.getAnchor('foot', f); a.getAnchor('head', hd);
    R.frames.push({ t: performance.now() / 1000, act: a.action, pt: a.action ? +a._dbg.S.pt.toFixed(4) : null, tx: +o.x.toFixed(1), ty: +o.y.toFixed(1), hx: +h.x.toFixed(1), hy: +h.y.toFixed(1), fy: +f.y.toFixed(1), hdy: +hd.y.toFixed(1), knee: +a._dbg.c.knee.toFixed(3) });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
/** 从某个 cue 起过了 hold 秒就把整个舞台定格（含特效），返回定格时演员的姿势时间。 */
function holdAfter({ type, hold }) {
  const R = window.__rec, cu = R && R.cues.find((x) => x.type === type);
  if (!cu || performance.now() / 1000 - cu.t < hold) return false;
  const a = window.__tsActorRenderer.actors.find((x) => x.ref === 'p1');
  window.__tsStage.setActive(false);
  return { pt: a.action ? a._dbg.S.pt : null, act: a.action };
}

async function timing(page, origin, c) {
  const { cfg, cmd } = config();
  const res = {};
  for (const [name, type, hold] of [['charge', 'card', 0.21], ['cleave', 'land', 0.06]]) {
    await boot(page, origin, cfg);
    await page.evaluate(armRecorder);
    await page.evaluate((cmd) => { const r = window.__ts.dispatch(cmd); if (r?.ok !== true) throw new Error(JSON.stringify(r)); }, cmd);
    const h = await page.waitForFunction(holdAfter, { type, hold }, { timeout: 30000, polling: 'raf' });
    const at = await h.jsonValue(); await h.dispose();
    await page.screenshot({ path: path.join(OUT, `${name}_${TAG}.png`) });
    c.log(`[shot] ${name}_${TAG}.png 定格时姿势时间 ${at.pt === null ? '—' : at.pt.toFixed(3)}（${at.act}）`);
    await page.evaluate(() => window.__tsStage.setActive(true));
    await page.evaluate(() => window.__ts.idle());
    await page.waitForTimeout(900);
    res[name] = await page.evaluate(() => { const R = window.__rec; R.on = false; return { cues: R.cues, frames: R.frames, errors: (window.__errors || []).slice(0, 4) }; });
    res[name].at = at;
  }
  // 断言用落刃那一遍的完整记录（蓄势那一遍中途定格过，时间轴断开）
  const R = res.cleave, card = R.cues.find((x) => x.type === 'card'), land = R.cues.find((x) => x.type === 'land');
  check(`${TAG} 出牌 cue（frostCharge 起点）那一刻演员已开始 attack（姿势时间 ≤ 0.05）`, !!card && card.act === 'attack' && card.pt <= 0.05, card);
  const win = (a, b) => R.frames.filter((f) => f.act === 'attack' && f.t - card.t >= a && f.t - card.t <= b);
  const holdF = win(0.15, 0.28);
  const span = holdF.length ? Math.max(...holdF.map((f) => Math.hypot(f.tx - holdF[0].tx, f.ty - holdF[0].ty))) : NaN;
  const above = holdF.length ? Math.max(...holdF.map((f) => f.ty - f.hdy)) : NaN;
  check(`${TAG} 蓄势停顿：cue 后 0.15–0.28 秒剑尖移动 ≤ 14 设计 px（霜晶停在剑尖上）`, holdF.length >= 2 && span <= 14, { 帧数: holdF.length, 剑尖移动: +span.toFixed(1) });
  check(`${TAG} 蓄势停顿：剑尖举在头顶以上`, holdF.length >= 2 && above < 0, { 剑尖比头顶低: +above.toFixed(1) });
  const kneeMax = Math.max(...win(0, 0.3).map((f) => f.knee));
  check(`${TAG} 下蹲蓄力：膝盖屈到 ≥ 30°`, kneeMax >= 30 * Math.PI / 180, { 最大屈膝度: +(kneeMax * 180 / Math.PI).toFixed(1) });
  check(`${TAG} 命中 cue（frostCleave 起点）落在演员的命中帧（姿势时间 = ${HIT}）`, !!land && land.act === 'attack' && Math.abs(land.pt - HIT) <= 0.012, land);
  const dt = land && card ? land.t - card.t : NaN;
  check(`${TAG} 出牌到落刃 ${HIT} 秒（± 0.06，30fps 一帧 + 导演调度）`, Math.abs(dt - HIT) <= 0.06, { 实测: +dt.toFixed(3) });
  const hitF = R.frames.filter((f) => f.act === 'attack' && Math.abs(f.pt - HIT) < 1e-3);
  const tipAtHit = hitF.length ? hitF[0].ty - hitF[0].fy : NaN;
  check(`${TAG} 命中帧剑尖砸到地面（离脚底高度 ≤ 16 设计 px）`, hitF.length > 0 && Math.abs(tipAtHit) <= 16, { 剑尖减脚底: +tipAtHit.toFixed(1), 顿帧帧数: hitF.length });
  check(`${TAG} 对时：无运行错误`, res.charge.errors.length === 0 && res.cleave.errors.length === 0, res.cleave.errors);
  fs.writeFileSync(path.join(OUT, `timing_${TAG}.json`), JSON.stringify({ hit: HIT, card, land, dt, holdSpan: span, tipAtHit, kneeMaxDeg: kneeMax * 180 / Math.PI, frames: R.frames.filter((f) => f.act === 'attack') }, null, 1));
}

/* —— 联排图 —— */
// [行名, 动作, 取帧（[凛的姿势时刻, 露缇亚的姿势时刻, 标注]…）, 选项]；时刻 > 动作时长 = 动作结束后再等这么久
const A = RIG.actions, L = LRIG.actions;
const ROWS = [
  ['待机呼吸', 'idle', [[0.0, 0.0, '吸气'], [0.95, 0.9, ''], [1.9, 1.75, '呼气'], [2.85, 2.6, '']]],
  ['待命', 'react', [['aim', 'aim', '备战前倾（选目标时）'], ['low', 'low', '低血喘息']]],
  ['出招（重斩）', 'attack', [[0.15, 0.15, '下蹲蓄力'], [0.29, 0.2, '蓄势停顿'], [0.36, 0.25, '蹬地'], [HIT, L.attack.hit, '命中（顿帧）'], [0.52, 0.42, '余势'], [0.72, 0.6, '收势']]],
  ['施放', 'cast', [[0.22, 0.2, '凝气'], [A.cast.hit, L.cast.hit, '放出'], [0.5, 0.45, '收势']]],
  ['蓄势', 'windup', [[0.3, 0.3, '']]],
  ['轻受击', 'hit', [[0.07, 0.07, '后仰'], [0.13, 0.12, '屈膝'], [0.26, 0.25, '回正']]],
  ['重受击', 'hit', [[0.07, 0.07, '后仰'], [0.13, 0.12, '屈膝'], [0.26, 0.25, '回正']], { heavy: true }],
  ['倒地', 'down', [[0.1, 0.1, '踉跄（受击脸）'], [0.32, 0.24, '跪倒'], [0.58, 0.5, '上浮'], [A.down.dur + 1.2, L.down.dur + 1.2, '星魂待机']]],
  ['复苏', 'revive', [[0.16, 0.16, '落下'], [0.42, 0.42, '落地屈膝'], [0.58, 0.55, '起身']], { from: 'down' }],
  ['死亡', 'death', [[0.1, 0.1, '踉跄'], [0.34, 0.3, '跪倒'], [0.6, 0.6, '消散']]],
  ['回位', 'move', [[0.2, 0.18, '后跃']]],
];

/** 页面里：把 ref 的演员演到某个姿势时刻并定格。返回脚底的设计坐标。 */
async function poseActor({ ref, action, t, opts, from }) {
  const r = window.__tsActorRenderer, a = r.actors.find((x) => x.ref === ref);
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const raf = () => new Promise((res) => requestAnimationFrame(res));
  r.setSpeed(1);
  a.react('aim', { on: false }); a.react('vitals', { low: false });
  a.setState(from === 'down' ? 'down' : 'idle');
  await a.whenIdle();
  await sleep(from === 'down' ? 500 : 250);
  if (action === 'react') {
    if (t === 'aim') a.react('aim', { on: true, x: 1200, y: 420 }); else a.react('vitals', { low: true });
    await sleep(t === 'aim' ? 900 : 1900);
  } else if (action === 'idle') {
    // 待机时钟对到整拍：从 0 相位起等 t 秒（实例相位不同，这里只保证四帧间隔相同）
    await sleep(t * 1000 + 30);
  } else {
    const dur = a._dbg.tpl.actions[action].dur;
    r.setSpeed(0.25);
    a.playAction(action, opts || {});
    if (t <= dur) {
      for (let i = 0; i < 4000; i++) { if (a.action !== action || a._dbg.S.pt >= t - 1e-4) break; await raf(); }
    } else {
      r.setSpeed(1);
      await a.whenIdle();
      await sleep((t - dur) * 1000);
    }
  }
  r.setSpeed(1e-5);
  await raf(); await raf(); await raf();
  const f = { x: 0, y: 0 };
  a.getAnchor('foot', f);
  const S = a._dbg.S;
  return { x: S.fx, y: S.fy, pt: a.action ? S.pt : null, state: a.state, face: S.expr };
}
async function releaseActor(ref) {
  const r = window.__tsActorRenderer, a = r.actors.find((x) => x.ref === ref);
  r.setSpeed(1);
  a.react('aim', { on: false }); a.react('vitals', { low: false });
  await a.whenIdle();
  a.setState('idle');
  await new Promise((res) => setTimeout(res, 120));
}

async function sheet(page, origin, c) {
  const { cfg } = config();
  await boot(page, origin, cfg);
  // 血条、意图牌这些世界层小件留着（实机就是这样）；鼠标挪开
  const park = await d2c(page, 800, 150);
  await page.mouse.move(park.x, park.y);
  const cells = [];
  for (const [row, action, frames, o] of ROWS) {
    for (const [tr, tl, note] of frames) {
      const cell = { row, note, shots: [] };
      for (const [ref, t, who] of [['p1', tr, '凛'], ['p2', tl, '露缇亚']]) {
        const opts = action === 'hit' ? { heavy: !!(o && o.heavy) } : {};
        const at = await page.evaluate(poseActor, { ref, action, t, opts, from: (o && o.from) || null });
        const p0 = await d2c(page, at.x - 140, at.y - 356), p1 = await d2c(page, at.x + 200, at.y + 34);
        const clip = { x: Math.max(0, Math.round(p0.x)), y: Math.max(0, Math.round(p0.y)), width: Math.round(p1.x - p0.x), height: Math.round(p1.y - p0.y) };
        const png = await page.screenshot({ clip });
        const lab = typeof t === 'number' ? (action === 'idle' ? `+${t.toFixed(2)}s` : `@${t.toFixed(2)}s`) : '';
        cell.shots.push({ who, lab, url: 'data:image/png;base64,' + png.toString('base64') });
        await page.evaluate(releaseActor, ref);
      }
      cells.push(cell);
    }
  }
  const errs = await page.evaluate(() => (window.__errors || []).slice(0, 4));
  check(`${TAG} 联排：全部动作演完无运行错误`, errs.length === 0, errs);
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1980, height: 1000 });
  await page.setContent(`<style>
    body{margin:0;padding:14px 16px;background:#1b2338;color:#e8ecf6;font:15px "Microsoft YaHei",sans-serif}
    h1{font-size:20px;margin:0 0 4px} p{margin:0 0 10px;color:#aeb8d0;font-size:13px}
    section{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 10px;margin-bottom:8px;border-top:1px solid #33405e;padding:6px 0 0 84px;position:relative}
    h2{font-size:15px;width:78px;position:absolute;left:0;top:8px;margin:0;color:#cfe3ff}
    figure{margin:0;width:452px;flex:none} .pair{display:flex;gap:2px} .pair div{position:relative;width:225px}
    img{width:225px;display:block;border-radius:3px} b{position:absolute;left:4px;top:3px;font-size:12px;font-weight:400;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000}
    figcaption{font-size:12px;padding:2px 1px;color:#c5cde0;white-space:nowrap;overflow:hidden}
  </style><h1>凛 · 全部动作（左）　对照　露缇亚（右）</h1><p>实机 ${VW}×${VH} 逐帧定格（演员慢放后定格，原地不前冲）；每格左 = 凛、右 = 露缇亚，角标 = 各自的姿势时刻。凛 21 根骨骼：腿 = 大腿 / 小腿 / 脚掌，披摆两尾各两段，裙甲单独一根。</p>`);
  await page.evaluate(async (cells) => {
    let sec = null, last = null;
    for (const cell of cells) {
      if (cell.row !== last) { sec = document.createElement('section'); const h = document.createElement('h2'); h.textContent = cell.row; sec.append(h); document.body.append(sec); last = cell.row; }
      const fig = document.createElement('figure'), pair = document.createElement('div'), cap = document.createElement('figcaption');
      pair.className = 'pair';
      for (const s of cell.shots) { const d = document.createElement('div'), img = new Image(), b = document.createElement('b'); img.src = s.url; b.textContent = s.who + ' ' + s.lab; d.append(img, b); pair.append(d); await img.decode(); }
      cap.textContent = cell.note || '　';
      fig.append(pair, cap); sec.append(fig);
    }
  }, cells);
  const file = path.join(OUT, `sheet_${TAG}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 90, fullPage: true });
  c.log('[sheet] ' + file);
  await page.setViewportSize({ width: VW, height: VH });
}

/* —— 集显帧耗：改前（12 骨骼）/ 改后（21 骨骼）同会话交替 —— */
function benchIdle(n) {
  const stage = window.__tsStage, gi = stage.gl.getExtension('WEBGL_debug_renderer_info');
  stage.bench(20);
  const a = []; for (let i = 0; i < n; i++) a.push(stage.bench(30));
  a.sort((x, y) => x - y);
  const r = window.__tsActorRenderer, rin = r.actors.find((x) => x.ref === 'p1');
  return { ms: a[a.length >> 1], min: a[0], gpu: gi ? stage.gl.getParameter(gi.UNMASKED_RENDERER_WEBGL) : null, quality: stage.stats().quality,
    bones: rin._dbg.tpl.nb, parts: rin._dbg.tpl.np, verts: rin._dbg.tpl.parts.reduce((s, p) => s + p.mesh.nv, 0), tris: rin._dbg.tpl.parts.reduce((s, p) => s + p.mesh.nt, 0) };
}
/** 出招最重的一帧（命中帧定格）：整帧耗时。 */
async function benchHit(page, cmd) {
  await page.evaluate(armRecorder);
  await page.evaluate((cmd) => { const r = window.__ts.dispatch(cmd); if (r?.ok !== true) throw new Error(JSON.stringify(r)); }, cmd);
  const h = await page.waitForFunction(holdAfter, { type: 'land', hold: 0.035 }, { timeout: 30000, polling: 'raf' });
  await h.dispose();
  const ms = await page.evaluate(() => { const st = window.__tsStage; st.bench(20); const a = []; for (let i = 0; i < 5; i++) a.push(st.bench(30)); a.sort((x, y) => x - y); return a[2]; });
  await page.evaluate(() => { window.__rec.on = false; window.__tsStage.setActive(true); });
  await page.evaluate(() => window.__ts.idle());
  return ms;
}
async function bench(page, origin, c) {
  const baseFile = path.resolve(process.env.BASE_RIG || 'work/rin_legs/rig_before.json');
  if (!fs.existsSync(baseFile)) { c.log('WARN 没有改前 rig（' + baseFile + '），跳过帧耗对比'); return; }
  const baseBody = fs.readFileSync(baseFile, 'utf8');
  const { cfg, cmd } = config();
  let useBase = false;
  await page.route('**/assets/actors/rin/rig.json*', (route) => (useBase ? route.fulfill({ status: 200, contentType: 'application/json', body: baseBody }) : route.continue()));
  const rows = { before: [], after: [] }, hits = { before: [], after: [] };
  let info = null;
  for (let k = 0; k < ROUNDS; k++) {
    for (const which of k % 2 ? ['after', 'before'] : ['before', 'after']) {   // 交替先后，抵消集显升降频
      useBase = which === 'before';
      await boot(page, origin, cfg);
      await page.waitForTimeout(600);
      const r = await page.evaluate(benchIdle, 5);
      rows[which].push(r.ms);
      hits[which].push(await benchHit(page, cmd));
      info = info || {}; info[which] = { bones: r.bones, parts: r.parts, verts: r.verts, tris: r.tris, gpu: r.gpu, quality: r.quality };
    }
  }
  await page.unroute('**/assets/actors/rin/rig.json*');
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const out = { viewport: [VW, VH], rounds: ROUNDS, info, idle: { before: med(rows.before), after: med(rows.after), all: rows }, hit: { before: med(hits.before), after: med(hits.after), all: hits } };
  fs.writeFileSync(path.join(OUT, 'bench.json'), JSON.stringify(out, null, 1));
  c.log(`[bench] ${info.after.gpu} · ${info.after.quality} · ${VW}×${VH}`);
  c.log(`[bench] 骨骼 ${info.before.bones} → ${info.after.bones}，部件 ${info.before.parts} → ${info.after.parts}（绘制次数不变），顶点 ${info.before.verts} → ${info.after.verts}，三角形 ${info.before.tris} → ${info.after.tris}`);
  c.log(`[bench] 待机整帧 改前 ${out.idle.before.toFixed(3)} ms → 改后 ${out.idle.after.toFixed(3)} ms；落刃定格帧 改前 ${out.hit.before.toFixed(3)} ms → 改后 ${out.hit.after.toFixed(3)} ms（各 ${ROUNDS} 轮中位）`);
  check('改前那一轮确实是 12 骨骼的旧绑定', info.before.bones === 12, info.before);
  check('部件数（= 每帧绘制次数）没有增加', info.after.parts <= info.before.parts, { before: info.before.parts, after: info.after.parts });
  check('待机整帧耗时没有上涨（≤ 改前 + 0.15 ms 量测噪声）', out.idle.after <= out.idle.before + 0.15, out.idle);
  check('落刃定格帧耗时没有上涨（≤ 改前 + 0.2 ms 量测噪声）', out.hit.after <= out.hit.before + 0.2, out.hit);
}

export default async function (page, c) {
  fs.mkdirSync(OUT, { recursive: true });
  const origin = new URL(page.url()).origin;
  if (process.env.TIMING !== '0') await timing(page, origin, c);
  if (process.env.SHEET !== '0') await sheet(page, origin, c);
  if (process.env.BENCH === '1') await bench(page, origin, c);
  summary('rin_actions ' + TAG);
}
