/* 战斗演员接入 · 浏览器自检（演员接入岗 2026-11-20）
 * 运行：node tools/run.mjs battle_actors        （1280×720；W=1600 H=900 另跑一次）
 * 覆盖：
 *   ① 调试战斗 E1 / E3 / H1 / H3（seed=1）：骨骼演员加载完（L3 去掉 data-actors=loading）、有资产的单位是骨骼演员（data-skel）、
 *      浮游水母 / 维护机是程序演员（src/actors/proc，代码画，同样挂 data-skel；多幕框架 2026-11-21 起不再是灰盒）；待机动作默认开：渲染器在跑、2 秒内帧数 ≈ 30fps、两只同种怪不同步；__errors 为空；截图。
 *   ② 打一张攻击牌（1P 打击 → 第一个敌人）：动作期间帧率 > 待机、演完回到待机；__errors 为空。
 *   ③ 省电模式（localStorage ts.actors.powerSave = 1）：静止待机，2 秒内 rAF 0 次。
 *   ④ 正式入口（主菜单，战斗舞台被藏起来）：演员渲染器 setActive(false)，2 秒内 rAF 0 次。
 *   ⑤ 首领 / 精英（局内配置 run:true，经 __ts.restart）：B1 伊瑟、L2 浮岩巨兽 + 浮岩、L3 猎手 + 猎鹰、L1 哨兵 + 维护机都是骨骼演员。
 *   ⑥ 第二幕（局内配置）：EA1 灯烬蛾 ×3（代码画）、HA4 弩车 + 学徒 + 灯笼精、LA1 执灯使 + 灯笼（剪影 + 部件）都是骨骼演员（程序演员）。
 */
import { check, summary, watchConsole, checkErrors, open, idle } from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;

const R = () => globalThis.__tsActorRenderer;   // 仅在 page.evaluate 里用（渲染器挂在 globalThis，见 src/actors/renderer.js）

async function loaded(page) {
  return page.waitForFunction(() => {
    const l3 = document.querySelector('.ts-l3');
    return l3 && !l3.hasAttribute('data-actors') && document.querySelectorAll('[data-ts="actor"][data-skel]').length >= 2;
  }, null, { timeout: 15000 }).then(() => true, () => false);
}
async function frames(page, ms) {
  return page.evaluate((ms) => new Promise((res) => {
    const r = globalThis.__tsActorRenderer;
    if (!r) { res(null); return; }
    const a = r.stats().loop;
    setTimeout(() => { const b = r.stats().loop; res({ frames: b.frames - a.frames, rafs: b.rafs - a.rafs, timers: b.timers - a.timers, running: r.stats().running, mode: r.idleMode, active: r.active }); }, ms);
  }), ms);
}

export default async function (page, c) {
  const con = watchConsole(page);
  void R;

  /* ① 调试战斗：四个遭遇 */
  for (const enc of ['E1', 'E3', 'H1', 'H3']) {
    await page.evaluate(() => { try { localStorage.removeItem('ts.actors.powerSave'); } catch (e) { /* */ } }).catch(() => {});
    await open(page, `enc=${enc}&seed=1`);
    const ok = await loaded(page);
    check(`${TAG} ${enc} 骨骼演员加载完`, ok);
    const info = await page.evaluate(() => {
      const S = window.__ts.state();
      const skel = {};
      for (const a of document.querySelectorAll('[data-ts="actor"]')) skel[a.getAttribute('data-ref')] = a.getAttribute('data-skel');
      const cv = document.querySelector('canvas.ts-stg-actors');
      const r = globalThis.__tsActorRenderer;
      return { keys: Object.fromEntries(S.enemies.map((e) => [e.id, e.key])), skel, canvas: cv ? { w: cv.width, h: cv.height, cssW: cv.style.width } : null, stats: r ? r.stats() : null, errors: window.__errors.slice() };
    });
    check(`${TAG} ${enc} 有演员画布`, !!info.canvas, info.canvas);
    check(`${TAG} ${enc} 两名角色是骨骼演员（露缇亚 / 火枪少女）`, info.skel.p1 === 'lutia' && info.skel.p2 === 'gunner', info.skel);
    for (const [id, key] of Object.entries(info.keys)) {
      const want = { crystal: 'crystal', stalker: 'stalker', spore: 'spore', jelly: 'jelly', drone: 'drone' }[key] || null;   // jelly / drone：程序演员
      check(`${TAG} ${enc} ${id}（${key}）${want ? '是骨骼演员' : '是灰盒'}`, (info.skel[id] || null) === want, info.skel[id]);
    }
    const f = await frames(page, 2000);
    check(`${TAG} ${enc} 待机动作默认开：渲染器在跑`, f && f.mode === 'breathe' && f.running, f);
    check(`${TAG} ${enc} 待机帧率 ≈ 30（2 秒 40–70 帧）`, f && f.frames >= 40 && f.frames <= 70, f);
    if (enc === 'H1') {
      const diff = await page.evaluate(() => {
        const r = globalThis.__tsActorRenderer, sp = r.actors.filter((a) => a.id === 'spore');
        if (sp.length < 2) return null;
        const a = sp[0]._dbg.W, b = sp[1]._dbg.W;
        let d = 0; for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
        return d;
      });
      check(`${TAG} H1 两只孢子菇待机不同步`, diff !== null && diff > 1e-3, diff);
    }
    await c.shot(`${TAG}_${enc}`);
    check(`${TAG} ${enc} 没有运行错误`, info.errors.length === 0, info.errors.slice(0, 3));
  }

  /* ② 出一张攻击牌：动作帧率、演完回待机 */
  {
    await open(page, 'enc=E3&seed=1');
    await loaded(page);
    const played = await page.evaluate(async () => {
      const S = window.__ts.state();
      const p = S.players.p1, foe = S.enemies.find((e) => e.alive);
      const card = p.hand.find((h) => h.id === 'strike' || h.id === 'starMark');
      if (!card || !foe) return { skip: true };
      const r = globalThis.__tsActorRenderer, a0 = r.stats().loop.frames, t0 = performance.now();
      window.__ts.dispatch({ type: 'playCard', pid: 'p1', uid: card.uid, target: foe.id });
      await new Promise((res) => setTimeout(res, 500));
      const mid = { frames: r.stats().loop.frames - a0, ms: performance.now() - t0, action: (r.actors.find((x) => x.ref === 'p1') || {}).action };
      await window.__ts.idle();
      return { mid, errors: window.__errors.slice() };
    });
    if (played.skip) check(`${TAG} 出牌：没有可用的攻击牌（跳过）`, true);
    else {
      // 动作目标 60fps（smoothPlayback）；无头 Chromium 的刷新信号约 32Hz，实测只能到 ~31fps，这里只断言"动作期间循环在跑"
      check(`${TAG} 出牌：动作期间循环在跑（0.5 秒 ≥ 14 帧）`, played.mid.frames >= 14 && played.mid.action === 'attack', played.mid);
      check(`${TAG} 出牌：没有运行错误`, played.errors.length === 0, played.errors.slice(0, 3));
      await page.waitForTimeout(1500);
      const back = await page.evaluate(() => { const r = globalThis.__tsActorRenderer, a = r.actors.find((x) => x.ref === 'p1'); return { action: a.action, lunged: a.lunged }; });
      check(`${TAG} 出牌：演完回到待机、回到槽位`, back.action === null && back.lunged === false, back);
      await c.shot(`${TAG}_after_attack`);
    }
  }

  /* ③ 省电模式：静止待机 */
  {
    await page.evaluate(() => localStorage.setItem('ts.actors.powerSave', '1'));
    await open(page, 'enc=H1&seed=1');
    await loaded(page);
    await page.waitForTimeout(1200);
    const f = await frames(page, 2000);
    check(`${TAG} 省电模式：静止待机，2 秒内 rAF 0 次`, f && f.mode === 'still' && f.rafs === 0 && f.timers === 0, f);
    await page.evaluate(() => localStorage.removeItem('ts.actors.powerSave'));
  }

  /* ④ 正式入口：主菜单盖住战斗 → 演员循环停 */
  {
    await open(page, '', { noIdle: true });
    await page.waitForTimeout(2500);
    const f = await frames(page, 2000);
    // 页面落地 v1 起主菜单 = 全局舞台的 home 场景（星盘仪，待机 30fps 星潮）：演员托管在舞台时，计数是舞台循环的，
    // 这时断言"演员不活动 + 舞台在画 home、≤ 30fps"；不托管（旧渲染）仍要求 rAF 0
    const gs = await page.evaluate(() => { const g = window.__tsStage, r = globalThis.__tsActorRenderer; return g && g.ok ? { scene: g.scene, visible: r ? r.actors.filter((a) => a._visible()).map((a) => a.ref) : [] } : null; });
    const hostedHome = !!(gs && gs.scene === 'home' && f && f.rafs <= 64);
    // 主页人物 v2（2026-11-21）：主页借用同一个渲染器画两位主角（ref home_p1 / home_p2），此时 active = true 是预期；战斗演员必须全藏
    const homeOnly = !!(gs && gs.visible.length && gs.visible.every((x) => /^home_/.test(x)));
    check(`${TAG} 主菜单（战斗舞台藏起来）：战斗演员不画；循环 rAF 0 次（或只剩全局舞台 home 场景 ≤ 30fps，画的只是主页两位）`, f === null || (f.active === false && f.rafs === 0) || (hostedHome && (f.active === false || homeOnly)), { f, gs });
  }

  /* ⑤ 精英 / 首领（局内配置） */
  const MAPPED = { ise: 'ise', behemoth: 'behemoth', rock: 'rock', hunter: 'hunter', hawk: 'hawk', sentinel: 'sentinel', drone: 'drone',
    emberMoth: 'emberMoth', ballista: 'ballista', lampAcolyte: 'lampAcolyte', lanternSprite: 'lanternSprite', dawnHerald: 'dawnHerald', heraldLantern: 'heraldLantern' };   // drone 与第二幕：程序演员
  for (const [enc, want] of [['B1', ['ise']], ['L2', ['behemoth', 'rock']], ['L3', ['hunter', 'hawk']], ['L1', ['sentinel', 'drone']], ['EA1', ['emberMoth']], ['HA4', ['ballista', 'lampAcolyte', 'lanternSprite']], ['LA1', ['dawnHerald', 'heraldLantern']]]) {
    await open(page, 'enc=E1&seed=1');
    await loaded(page);
    await page.evaluate((enc) => window.__ts.restart({ enc, seed: 1, run: true }), enc);
    await idle(page);
    await page.waitForTimeout(800);
    const info = await page.evaluate(() => {
      const S = window.__ts.state();
      const skel = {};
      for (const a of document.querySelectorAll('[data-ts="actor"]')) skel[a.getAttribute('data-ref')] = a.getAttribute('data-skel');
      return { keys: S.enemies.map((e) => e.id + ':' + e.key), skel, errors: window.__errors.slice() };
    });
    const ids = info.keys.map((s) => s.split(':')[0]);
    const got = [...new Set(ids.map((id) => info.skel[id]).filter(Boolean))].sort();
    const okEach = info.keys.every((s) => { const [id, key] = s.split(':'); return (info.skel[id] || null) === (MAPPED[key] || null); });
    check(`${TAG} ${enc} 有资产的敌人是骨骼演员（${want.join(' + ')}），其余灰盒`, JSON.stringify(got) === JSON.stringify(want.slice().sort()) && okEach, { keys: info.keys, skel: info.skel });
    check(`${TAG} ${enc} 没有运行错误`, info.errors.length === 0, info.errors.slice(0, 3));
    await c.shot(`${TAG}_${enc}`);
    if (enc === 'L2') {
      // 浮岩巨兽：投掷碎一块浮岩、积岩长出新 id 的浮岩 → 编队不溢出、新浮岩不和活着的叠在一起（测试岗 2026-11-20）
      await page.evaluate(() => window.__ts.speed(0));
      for (let r = 0; r < 4; r++) {
        const ph = await page.evaluate(() => window.__ts.state().phase);
        if (ph !== 'player') break;
        for (const pid of ['p1', 'p2']) { await page.evaluate((pid) => window.__ts.dispatch({ type: 'endTurn', pid }), pid); await idle(page); }
      }
      await page.evaluate(() => window.__ts.speed(1));
      await idle(page);
      await page.waitForTimeout(600);
      const rk = await page.evaluate(() => {
        const S = window.__ts.state();
        const rocks = S.enemies.filter((e) => e.key === 'rock');
        const pos = rocks.filter((e) => e.alive).map((e) => { const h = document.querySelector(`.ts-stg-hit[data-hit="${e.id}"]`); const r = h && h.getBoundingClientRect(); return { id: e.id, x: r ? Math.round(r.x + r.width / 2) : null, y: r ? Math.round(r.y + r.height / 2) : null }; });
        return { ids: rocks.map((e) => e.id + (e.alive ? '' : '†')), pos, turn: S.turn };
      });
      const spread = rk.pos.every((a, i) => rk.pos.every((b, j) => i >= j || Math.hypot(a.x - b.x, a.y - b.y) > 30));
      check(`${TAG} L2 积岩长出新浮岩：浮岩换过 id（有死有新）`, rk.ids.some((s) => s.endsWith('†')) && rk.ids.length > 3, rk);
      check(`${TAG} L2 活着的浮岩各占一个位置（不叠在一起）`, rk.pos.length > 0 && spread, rk.pos);
      check(`${TAG} L2 没有"编队放不下"告警`, !con.warn.some((w) => /放不下/.test(w)), con.warn.filter((w) => /放不下/.test(w)).slice(0, 3));
      await c.shot(`${TAG}_L2_regrow`);
    }
  }

  await checkErrors(page, TAG);
  check(`${TAG} 没有节拍超时（演员动作没卡住控制器）`, con.beat.length === 0, con.beat.slice(0, 3));
  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  summary('battle_actors ' + TAG);
}
