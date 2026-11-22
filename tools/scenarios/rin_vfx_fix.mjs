/* 凛的冰系特效修复 · 实拍与帧耗（特效美术 2026-11-23；审核 doc/twin-spire/dev/审核_凛特效卡面演员_1123.md）
 * 运行（主管串行，走槽位锁；集显中档 1600×900）：
 *   IGPU=1 Q=mid W=1600 H=900 RUN_MAX=1 node tools/run.mjs rin_vfx_fix                 改后：实拍联排图 + 帧耗 + 断言
 *   BASE_ROOT=<改前代码目录> IGPU=1 Q=mid W=1600 H=900 RUN_MAX=1 node tools/run.mjs rin_vfx_fix
 *       同一浏览器会话里另起一个 Vite 服务改前代码，每组改前 / 改后交替各量一次（偶数组先改前、奇数组先改后），不受跨会话集显波动影响
 *   ONLY=key1,key2 只跑这几组（frames.json 里其余组保留）
 * 取帧：按特效时钟从命中 / 施放起推进 hold 秒后定格（stage.setActive(false)），同一定格帧"画 / 不画特效层"交替 5 轮取中位（美术坑 VX5）。
 * 输出：work/shots/rin_vfx_fix_1123/after/*.png、sheet.jpg、frames.json（含同会话改前 base 一栏）。
 * 牌与事件用正式规则在 node 里先算出指令序列，浏览器里 __ts.restart + dispatch 重放；冰火交织需要先摆好星位盘，走 tools/rin-vfx.html 的同一套控制器。 */
import fs from 'node:fs';
import path from 'node:path';
import { CARDS, battleConfig, createBattle, apply } from '../../src/core/index.js';
import { CELL_OF, RAMP_ROWS } from '../../src/render/fx2/atlas.js';
import { R } from '../../src/render/fx2/palette.js';
import { check, summary } from './battle_lib.mjs';

const PHASE = process.env.PHASE || 'after';
const AFTER = PHASE !== 'before';
const OUT = path.resolve('work/shots/rin_vfx_fix_1123', PHASE);
const chars = { p1: 'rin', p2: 'gunner' };
const FIRE_CELLS = ['flame0', 'flame1', 'ember', 'heart', 'muzzle', 'rose', 'petal'].map((k) => CELL_OF[k]).filter((v) => v != null);
const FIRE_ROWS = [R.fire, R.rose, R.smokeWarm, R.ember];
const STAR_ROWS = [R.star, R.thread, R.gold, R.moon];
const ROUNDS = 5;

/** steps：[pid, 卡, 目标敌人下标 | null] 或 ['end', pid]。最后一步是要拍的那一下。 */
function fixture(key, label, group, steps, o = {}) {
  const p1 = steps.filter((s) => s[0] === 'p1').map((s) => s[1]);
  const deck = p1.concat(Array(Math.max(0, 5 - p1.length)).fill('frostGuard')).slice(0, 5);
  const cfg = { ...battleConfig({ enc: 'E1', seed: 7, chars, decks: { p1: deck, p2: Array(5).fill('sparkSpray') }, noCst: true, rinBond: o.bond || 'mended',
    relics: { shared: o.relics || [] } }), chars, run: true };
  const s = createBattle(cfg).state, cmds = [];
  let special = null;
  for (const [pid, id, ti] of steps) {
    let cmd;
    if (pid === 'end') cmd = { type: 'endTurn', pid: id };
    else {
      const inst = s.players[pid].hand.find((c) => c.id === id);
      if (!inst) throw new Error(key + '：手里没有 ' + id);
      const tgt = CARDS[id].target === 'enemy' ? s.enemies[ti | 0].id : null;
      cmd = { type: 'playCard', pid, uid: inst.uid, target: tgt };
    }
    const r = apply(s, cmd);
    if (!r.ok) throw new Error(key + ' ' + JSON.stringify(cmd) + ' ' + r.reason);
    if (o.cause) for (const e of r.events) if (e.type === 'damage' && e.cause === o.cause && !special) special = { cause: e.cause, hp: e.hp, target: e.target };
    cmds.push(cmd);
  }
  if (o.cause && !special) throw new Error(key + '：没有出现 ' + o.cause);
  const last = steps[steps.length - 1];
  const id = o.cause || last[0] === 'end' ? null : last[1];
  return { key, label, group, cfg, cmds, id, kind: o.kind || (o.status ? 'status' : o.cause ? 'event' : CARDS[id].type), hold: o.hold || 0.09, special, rin: !o.cause };
}

const FIX = [
  // 冻伤路线（R1）
  fixture('rimeCut', '雪切（冻伤）', 'R1', [['p1', 'rimeCut', 0]]),
  fixture('iceLock', '凝冰锁（冻伤）', 'R1', [['p1', 'coldWake', 0], ['p1', 'iceLock', 0]], { hold: 0.14 }),
  fixture('thousandFrost', '千霜葬（冻伤 · 稀有）', 'R1', [['p1', 'rimeCut', 0], ['p1', 'thousandFrost', null]]),
  // 凝锋路线（R2）：重剑
  fixture('fullArc', '斩月（凝锋）', 'R2', [['p1', 'fullArc', 0]], { hold: 0.08 }),
  fixture('sunderPeak', '断岳（凝锋 · 重斩）', 'R2', [['p1', 'stillBreath', null], ['p1', 'sunderPeak', 0]], { hold: 0.08 }),
  fixture('snowHorizon', '雪际一线（凝锋 · 稀有）', 'R2', [['p1', 'stillBreath', null], ['p1', 'snowHorizon', 0]], { hold: 0.1 }),
  // 霜铠路线（R3）
  fixture('frostPlate', '凝甲（霜铠）', 'R3', [['p1', 'frostPlate', null]], { hold: 0.2 }),
  fixture('iceRampart', '冰垣（霜铠 · 能力）', 'R3', [['p1', 'iceRampart', null]], { hold: 0.22 }),
  fixture('armorBloom', '碎铠·冰華（霜铠 · 稀有）', 'R3', [['p1', 'frostPlate', null], ['p1', 'armorBloom', null]]),
  // 审核点名的四张扩散牌
  fixture('frostVine', '霜蔓（扩散）', 'spread', [['p1', 'coldWake', 0], ['p1', 'frostVine', 0]], { hold: 0.12 }),
  fixture('winterComing', '凛冬将至（扩散 · 能力）', 'spread', [['p1', 'winterComing', null]], { hold: 0.12 }),
  fixture('glacierFall', '冰原坠雪（扩散 · 稀有）', 'spread', [['p1', 'glacierFall', null]], { hold: 0.12 }),
  fixture('starfallIce', '星落霜庭（扩散 · 稀有）', 'spread', [['p1', 'starfallIce', null]], { hold: 0.12 }),
  // 冰火：冷热冲击（裂隙）/ 融化（和解 + 融雪之约，回合结束灼烧结算）
  fixture('thermalShock', '冷热冲击', 'icefire', [['p2', 'sparkSpray', null], ['p1', 'coldWake', 0]], { bond: 'rift', cause: 'thermalShock', hold: 0.09 }),
  fixture('melt', '融化', 'icefire', [['p2', 'sparkSpray', null], ['p1', 'coldWake', 0], ['end', 'p1'], ['end', 'p2']], { relics: ['rimePromise'], cause: 'melt', hold: 0.1 }),
  // 四种冰系状态（常驻附着）+ 碎冰收割
  fixture('stFrost', '状态 · 冻伤（霜斑）', 'status', [['p1', 'coldWake', 0], ['p1', 'rimeCut', 1]], { status: true }),
  fixture('stFrozen', '状态 · 冻结（冰壳）', 'status', [['p1', 'coldWake', 0], ['p1', 'iceLock', 0]], { status: true }),
  fixture('stArmor', '状态 · 霜铠（身前冰片）', 'status', [['p1', 'frostPlate', null], ['p1', 'guardPartner', null]], { status: true }),
  fixture('stShatter', '状态 · 碎冰（收割碎片）', 'status', [['p1', 'coldWake', 0], ['p1', 'rimeCut', 0], ['p1', 'shatter', 0]], { hold: 0.12, kind: 'attack' }),
];
const COMBO_CFG = { ...battleConfig({ chars, enc: 'B1', seed: 1, rinBond: 'mended', relics: { shared: ['rimePromise'] } }), chars, run: true };

/* —— 浏览器里的小工具（序列化进页面） —— */
function holdFrame(hold) {
  const stage = window.__tsStage;
  if (window.__cueT == null) return false;
  if (stage.vfx.time - window.__cueT < hold) return false;
  stage.setActive(false);
  return { cue: window.__cueT, held: stage.vfx.time };
}
function readSprites(a) {
  const { counts, inst, stride } = window.__tsStage.vfx;
  const out = { n: counts.under + counts.over, fire: 0, fireRow: 0, starRow: 0, cells: {} };
  for (let i = 0; i < out.n; i++) {
    const o = i * stride;
    if (!(inst[o + 11] > 0 && inst[o + 2] > 0)) continue;
    const cell = inst[o + 5], row = inst[o + 6] % a.rampRows;
    out.cells[cell] = (out.cells[cell] || 0) + 1;
    if (a.fireCells.includes(cell)) out.fire++;
    if (a.fireRows.includes(row)) out.fireRow++;
    if (a.starRows.includes(row)) out.starRow++;
  }
  out.strips = counts.strips; out.stripVerts = counts.stripVerts;
  // 填充面积（设计 px²，和集显片元开销成正比、没有计时噪声）：精灵 = 四边形面积之和；条带 = 三角形面积之和。定格中再打包一次，时间不走
  const pk = window.__tsStage.vfx.pack();
  let px = 0, spx = 0;
  for (let i = 0; i < out.n; i++) { const o = i * stride; if (inst[o + 11] > 0) px += 4 * Math.abs(inst[o + 2] * inst[o + 3]); }
  const st = pk.st, nv = pk.nStripU + pk.nStrip, F = a.stFl;
  for (let v = 0; v + 2 < nv; v += 3) { const ax = st[v * F], ay = st[v * F + 1], bx = st[(v + 1) * F], by = st[(v + 1) * F + 1], cx = st[(v + 2) * F], cy = st[(v + 2) * F + 1]; spx += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2; }
  out.px = Math.round(px); out.stripPx = Math.round(spx);
  return out;
}
function measureHeld(n) {
  const stage = window.__tsStage, gi = stage.gl.getExtension('WEBGL_debug_renderer_info');
  const rounds = [];
  try {
    stage.bench(20); stage.debugVfx(true); stage.bench(20);
    for (let r = 0; r < n; r++) { stage.debugVfx(false); const on = stage.bench(30); stage.debugVfx(true); const off = stage.bench(30); rounds.push({ on, off }); }
  } finally { stage.debugVfx(false); }
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const on = med(rounds.map((r) => r.on)), off = med(rounds.map((r) => r.off)), vfx = med(rounds.map((r) => r.on - r.off));
  return { gpu: gi ? stage.gl.getParameter(gi.UNMASKED_RENDERER_WEBGL) : null, quality: stage.stats().quality, on, off, vfx, rounds };
}
const SPRITE_ARG = { fireCells: FIRE_CELLS, fireRows: FIRE_ROWS, starRows: STAR_ROWS, rampRows: RAMP_ROWS, stFl: 20 };

async function waitIdle(page) { await page.evaluate(() => window.__ts.idle()); }

/** 在 origin 上把一组牌 / 事件 / 状态演到取帧时刻，定格、（shoot 时）截图、量帧耗。 */
async function runFixture(page, origin, Q, f, shoot) {
  await page.goto(origin + '/?enc=E1&quality=' + Q);
  await page.waitForFunction(() => window.__ready && window.__ts);
  await page.evaluate(async (cfg) => { window.__ts.speed(0); await window.__ts.restart(cfg); }, f.cfg);
  await page.waitForFunction(() => window.__tsStage?.vfx && window.__tsActorRenderer?.actors.some((a) => a.id === 'rin' && a.placed && a.ref === 'p1'));
  await page.evaluate(() => { window.__tsStage.setActive(true); window.__tsStage.vfx.atlasData(); });
  for (const cmd of f.cmds.slice(0, -1)) {
    await page.evaluate((cmd) => { const r = window.__ts.dispatch(cmd); if (r?.ok !== true) throw new Error(JSON.stringify(r)); }, cmd);
    await waitIdle(page);
  }
  await page.evaluate(({ id, kind }) => {
    window.__ts.speed(1);
    window.__cueT = null;
    const vfx = window.__tsStage.vfx;
    vfx.onCue((cu) => {
      if (window.__cueT != null || !id) return;
      if (kind === 'attack' ? cu.type === 'land' && cu.recipe?.id === id : cu.type === 'card' && cu.ev?.id === id) window.__cueT = vfx.time;
    });
  }, { id: f.id, kind: f.kind });
  await page.evaluate((cmd) => { const r = window.__ts.dispatch(cmd); if (r?.ok !== true) throw new Error(JSON.stringify(r)); }, f.cmds[f.cmds.length - 1]);
  let beat;
  if (f.kind === 'status') {
    await waitIdle(page);
    await page.waitForTimeout(500);
    beat = await page.evaluate(() => { const st = window.__tsStage; st.setActive(false); return { held: st.vfx.time }; });
  } else {
    if (f.special) {
      // 直接伤害没有出牌 cue：等这次伤害真的演到（呈现血量变成事件里的值）再开始计时
      await page.waitForFunction((e) => {
        if (window.__ts.shown().enemies.find((v) => v.id === e.target)?.hp !== e.hp) return false;
        window.__cueT ??= window.__tsStage.vfx.time;
        return true;
      }, f.special, { timeout: 30000, polling: 'raf' });
    }
    const h = await page.waitForFunction(holdFrame, f.hold, { timeout: 30000, polling: 'raf' });
    beat = await h.jsonValue(); await h.dispose();
  }
  let sprites, timing, jpg = null;
  try {
    sprites = await page.evaluate(readSprites, SPRITE_ARG);
    if (shoot) { await page.screenshot({ path: path.join(OUT, f.key + '.png') }); jpg = await page.screenshot({ type: 'jpeg', quality: 82 }); }
    timing = await page.evaluate(measureHeld, ROUNDS);
  } finally {
    await page.evaluate(() => window.__tsStage.setActive(true));
  }
  await waitIdle(page);
  const replay = await page.evaluate(() => window.__ts.replayCheck().ok);
  const errors = await page.evaluate(() => (window.__errors || []).slice(0, 4));
  return { beat, sprites, timing, jpg, replay, errors };
}

/** 冰火交织（合招）：首领打进阶段二，再摆好星位盘（formed 2、已解锁、均衡 2:2），两人各确认一次（tools/rin-vfx.html 的同一套控制器）。 */
async function runCombo(page, origin, Q, shoot) {
  await page.goto(origin + '/tools/rin-vfx.html?quality=' + Q);
  await page.waitForFunction(() => window.__rinFx?.start && /播放完毕|播放失败/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 120000 });
  await page.evaluate(async (cfg) => {
    const F = window.__rinFx;
    F.ctrl.setSpeed(1);
    await F.start(cfg);
    let s = F.channel.state();
    s.enemies[0].hp = 1; s.players.p1.energy = 3; F.sync();
    const atk = s.players.p1.hand.find((x) => F.core.CARDS[x.id].type === 'attack' && F.core.CARDS[x.id].target === 'enemy');
    F.send({ type: 'playCard', pid: 'p1', uid: atk.uid, target: s.enemies[0].id });
    await F.idle();
    s = F.channel.state();
    if (!s.const) throw new Error('首领没有进入阶段二');
    s.const.formed = 2; s.const.unlocked = true; s.const.tally = { p1: 2, p2: 2 };
    s.enemies.filter((e) => e.alive).forEach((e, i) => { e.burn = 3 + i; e.frost = 2 + i; });
    for (const pid of ['p1', 'p2']) s.players[pid].energy = 3;
    F.sync();
    await F.idle();
    const vfx = window.__tsStage.vfx;
    window.__cueT = null;
    vfx.onCue((cu) => { if (window.__cueT == null && cu.type === 'combo' && cu.phase === 'hit') window.__cueT = vfx.time; });   // 出手那一刻起 0.13 秒：两股螺旋刚钻到首领身前、对冲前一拍
    F.send({ type: 'combo', pid: 'p1', on: true });
    F.send({ type: 'combo', pid: 'p2', on: true });
  }, COMBO_CFG);
  const h = await page.waitForFunction(holdFrame, 0.13, { timeout: 30000, polling: 'raf' });
  const beat = await h.jsonValue(); await h.dispose();
  const kind = await page.evaluate(() => (window.__rinFx.events().find((e) => e.type === 'comboFire') || {}).kind || null);
  let sprites, timing, jpg = null;
  try {
    sprites = await page.evaluate(readSprites, SPRITE_ARG);
    if (shoot) {
      const box = await page.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      await page.screenshot({ path: path.join(OUT, 'iceFire.png'), clip: box });
      jpg = await page.screenshot({ type: 'jpeg', quality: 82, clip: box });
    }
    timing = await page.evaluate(measureHeld, ROUNDS);
  } finally {
    await page.evaluate(() => window.__tsStage.setActive(true));
  }
  await page.evaluate(() => window.__rinFx.idle());
  const errors = await page.evaluate(() => (window.__errors || []).slice(0, 4));
  return { beat, sprites, timing, jpg, kind, errors };
}

/** 改前代码的第二个 Vite 服务（同一浏览器会话里 A/B）：不读改前目录的 vite.config（端口写死 5299），单独的依赖缓存目录。 */
async function startBase(root) {
  const { createServer } = await import('vite');
  const srv = await createServer({ root, configFile: false, logLevel: 'error', cacheDir: path.join(root, '.vite_cache'),
    server: { port: 6400 + Math.floor(Math.random() * 300), strictPort: false, fs: { strict: false }, hmr: false } });
  await srv.listen();
  return { srv, origin: srv.resolvedUrls.local[0].replace(/\/$/, '') };
}

export default async function (page, c) {
  fs.mkdirSync(OUT, { recursive: true });
  const origin = new URL(page.url()).origin, Q = process.env.Q || 'mid';
  const base = process.env.BASE_ROOT ? await startBase(process.env.BASE_ROOT) : null;
  const pics = [];
  const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const prev = ONLY && fs.existsSync(path.join(OUT, 'frames.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'frames.json'), 'utf8')) : [];
  const frames = ONLY ? prev.filter((f) => !ONLY.includes(f.key)) : [];
  const tag = AFTER ? '改后' : '改前';
  const fmt = (t) => `整帧 ${t.on.toFixed(3)} ms，特效层 +${t.vfx.toFixed(3)} ms`;
  const save = () => fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(frames, null, 1));
  if (process.env.SHEET_ONLY) {   // 只用已有的 png 重排联排图（补拍了几组之后）
    for (const f of prev.length ? prev : JSON.parse(fs.readFileSync(path.join(OUT, 'frames.json'), 'utf8'))) pics.push({ label: f.label, url: 'data:image/png;base64,' + fs.readFileSync(path.join(OUT, f.image)).toString('base64') });
    if (fs.existsSync(path.join(OUT, 'lowDom.png'))) pics.push({ label: '低画质 · DOM 回退（冻结 + 冻伤 + 霜铠）', url: 'data:image/png;base64,' + fs.readFileSync(path.join(OUT, 'lowDom.png')).toString('base64') });
  } else try {
    let k = 0;
    for (const f of FIX) {
      if (ONLY && !ONLY.includes(f.key)) continue;
      // 同会话 A/B：偶数组先量改前再量改后，奇数组反过来（抵消集显升降频的先后偏差）
      let A = null;
      if (base && k % 2 === 0) A = await runFixture(page, base.origin, Q, f, false);
      const B = await runFixture(page, origin, Q, f, true);
      if (base && k % 2 === 1) A = await runFixture(page, base.origin, Q, f, false);
      k++;
      pics.push({ label: f.label, url: 'data:image/jpeg;base64,' + B.jpg.toString('base64') });
      frames.push({ key: f.key, label: f.label, group: f.group, image: f.key + '.png', beat: B.beat, sprites: B.sprites, ...B.timing, replay: B.replay, errors: B.errors,
        base: A ? { sprites: A.sprites, ...A.timing } : undefined });
      c.log(`[${tag}] ${f.key} ${f.label}：${fmt(B.timing)}，填充 ${B.sprites.px + B.sprites.stripPx} px²，实例 ${B.sprites.n}，条带 ${B.sprites.strips}，火系形状 ${B.sprites.fire}，火系色行 ${B.sprites.fireRow}，星辉 / 金色行 ${B.sprites.starRow}` +
        (A ? ` ｜ 同会话改前：${fmt(A.timing)}，填充 ${A.sprites.px + A.sprites.stripPx} px²，实例 ${A.sprites.n}，火系形状 ${A.sprites.fire}，星辉 / 金色行 ${A.sprites.starRow}` : ''));
      check(`${tag} ${f.label}：回放一致、无运行错误`, B.replay && B.errors.length === 0, B.errors);
      if (AFTER && f.rin) {
        check(`${f.label}：画面里没有火苗 / 余烬 / 暖烟（形状 0、色行 0）`, B.sprites.fire === 0 && B.sprites.fireRow === 0, B.sprites);
        if (f.group === 'R2' || f.group === 'spread') check(`${f.label}：没有露缇亚星辉 / 金线色行`, B.sprites.starRow === 0, B.sprites);
      }
      if (AFTER && f.group === 'icefire') check(`${f.label}：冰行 + 火行同框（冰火并置）`, B.sprites.fireRow > 0 && (B.sprites.cells[CELL_OF.icicle] || 0) > 0, B.sprites);
      save();
    }
    if (!ONLY || ONLY.includes('iceFire')) {
      let A = null;
      const B = await runCombo(page, origin, Q, true);
      if (base) A = await runCombo(page, base.origin, Q, false);
      pics.push({ label: '冰火交织（合招）', url: 'data:image/jpeg;base64,' + B.jpg.toString('base64') });
      frames.push({ key: 'iceFire', label: '冰火交织（合招）', group: 'icefire', image: 'iceFire.png', beat: B.beat, sprites: B.sprites, ...B.timing, kind: B.kind, errors: B.errors,
        base: A ? { sprites: A.sprites, ...A.timing } : undefined });
      c.log(`[${tag}] iceFire 冰火交织（${B.kind}）：${fmt(B.timing)}，实例 ${B.sprites.n}，条带 ${B.sprites.strips}` + (A ? ` ｜ 同会话改前：${fmt(A.timing)}，实例 ${A.sprites.n}` : ''));
      check('合招按和解 + 均衡发动为冰火交织', B.kind === 'iceFire', B.kind);
      if (AFTER) check('冰火交织：冰色与火色同框（冰行 + 火行都有）', B.sprites.fireRow > 0 && ((B.sprites.cells[CELL_OF.icicle] || 0) + (B.sprites.cells[CELL_OF.frost] || 0)) > 0, B.sprites);
      check(`${tag} 冰火交织：无运行错误`, B.errors.length === 0, B.errors);
      save();
    }
  } finally {
    if (base) await base.srv.close();
  }

  // 低画质：世界层退回 DOM，冰系状态走 DOM 版（冻结 + 冻伤 + 霜铠）
  if (AFTER && !process.env.SHEET_ONLY && (!ONLY || ONLY.includes('lowDom'))) {
    const f = fixture('lowDom', '低画质 DOM 回退', 'status', [['p1', 'coldWake', 0], ['p1', 'iceLock', 0], ['p1', 'frostPlate', null]], { status: true });
    await page.goto(origin + '/?enc=E1&quality=low');
    await page.waitForFunction(() => window.__ready && window.__ts);
    await page.evaluate(async (cfg) => { window.__ts.speed(0); await window.__ts.restart(cfg); }, f.cfg);
    for (const cmd of f.cmds) { await page.evaluate((cmd) => window.__ts.dispatch(cmd), cmd); await waitIdle(page); }
    await page.waitForTimeout(400);
    const dom = await page.evaluate(() => [...document.querySelectorAll('.ts-fx-ice')].filter((e) => e.style.display !== 'none').map((e) => ({ ref: e.dataset.ref, frost: e.dataset.frost, frozen: e.dataset.frozen, armor: e.dataset.armor })));
    check('低画质：冻结 / 冻伤 / 霜铠走 DOM 回退（敌人与凛各一枚）', dom.some((d) => d.frozen === '1' && +d.frost > 0) && dom.some((d) => +d.armor > 0), dom);
    await page.screenshot({ path: path.join(OUT, 'lowDom.png') });
    const jpg = await page.screenshot({ type: 'jpeg', quality: 82 });
    pics.push({ label: '低画质 · DOM 回退（冻结 + 冻伤 + 霜铠）', url: 'data:image/jpeg;base64,' + jpg.toString('base64') });
    const errs = await page.evaluate(() => (window.__errors || []).slice(0, 4));
    check('低画质：无运行错误', errs.length === 0, errs);
  }

  // 联排图
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.setContent('<style>body{margin:0;padding:10px;background:#151c30;color:#e8ecf6;font:20px "Microsoft YaHei",sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:10px}figure{margin:0}img{width:100%;display:block}figcaption{padding:4px 2px}</style>');
  await page.evaluate(async (items) => {
    for (const { label, url } of items) {
      const fig = document.createElement('figure'), img = new Image(), cap = document.createElement('figcaption');
      img.src = url; cap.textContent = label; fig.append(img, cap); document.body.append(fig); await img.decode();
    }
  }, pics);
  const sheet = path.join(OUT, ONLY && !process.env.SHEET_ONLY ? 'sheet_' + ONLY.join('_') + '.jpg' : 'sheet.jpg');
  await page.screenshot({ path: sheet, type: 'jpeg', quality: 86, fullPage: true });
  c.log('[sheet] ' + sheet);
  summary('rin_vfx_fix ' + PHASE);
}
