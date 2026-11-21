/* 演员系统 v1 · 浏览器验证（测试岗在 Test 阶段跑：node tools/run.mjs actors_lab；开发岗只写不跑）
 * 页面：tools/actors_lab.html（Vite + urlSource('/assets/actors/')，布局 A 站位 2 人 + 4 怪）。
 * 量法：addInitScript 在页面脚本前包住 rAF / setTimeout 计数（同 battle_idle_perf）；CDP Performance.getMetrics 的 TaskDuration
 *   差量 = 主线程占用；浏览器级 SystemInfo.getProcessInfo 的 cpuTime 求和差量 = 全进程 CPU（性能工程/坑.md #41）；
 *   页面隐藏用"假隐藏"（给 document 定义 hidden 再派发 visibilitychange，坑 #42）。
 * 检查：
 *   A 加载：5 个演员模板、6 个实例、WebGL ok、零报错；每个演员包围盒里有不透明像素（readPixels）。
 *   B 待机 3 秒：帧率 ≈ 15（眨眼时临时 30，允许 ≤ 19）、rAF 次数 ≈ 帧数（不按 vsync 空转）、更新 + 提交 ≤ 1.0 ms/帧、
 *     全进程 CPU ≤ 11%（骨骼试水实测基线，#40）——同时打印主线程占用。
 *   C 每个演员 7 个动作：Promise 兑现值正确（attack / cast 'hit'，其余 'end'）、命中帧时刻 ≈ rig 的 hit、近战回位后不再 lunged；
 *     动作期间帧率 ≈ 30。
 *   D still 模式：2 秒零 rAF 零计时器；动作照常演完再停。
 *   E 假隐藏：零 rAF 零计时器，进行中的动作不推进；显示后接着演完。
 *   F setActive(false)：零 rAF 零计时器，进行中的 Promise 兑现 'cut'；恢复后照常。
 *   G 上下文丢失 → 恢复：零报错，恢复后像素回来。
 *   H 截图：待机、攻击命中瞬间（慢放 0.25×）、DPR 2。
 */
const RAF_IDLE_MAX = 19, MS_MAX = 1.0, ALL_MAX = 11.0;

let nPass = 0, nFail = 0;
const fmt = (d) => (d === undefined ? '' : '  ' + JSON.stringify(d).slice(0, 400));
function check(name, ok, detail) { if (ok) nPass++; else nFail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + fmt(detail)); return !!ok; }
function warn(name, detail) { console.log('WARN ' + name + fmt(detail)); }

export default async function (page, c) {
  await page.addInitScript(() => {
    const W = window, C = (W.__probe = { raf: 0, to: 0 });
    const raf = W.requestAnimationFrame.bind(W), st = W.setTimeout.bind(W);
    W.requestAnimationFrame = (f) => { C.raf++; return raf(f); };
    W.setTimeout = (f, ms, ...a) => { C.to++; return st(f, ms, ...a); };
  });
  const base = new URL(page.url());
  const open = async (qs = '') => {
    await page.goto(base.origin + '/tools/actors_lab.html' + qs);
    await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 60000 });
    const fatal = await page.evaluate(() => window.__fatal || null);
    if (fatal) throw new Error('actors_lab 启动失败：' + fatal);
    await page.waitForTimeout(800);   // 首帧 + 预热
  };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const td = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  let bcdp = null;
  try { bcdp = await page.context().browser().newBrowserCDPSession(); } catch (e) { warn('拿不到浏览器级 CDP，跳过全进程 CPU', String((e && e.message) || e)); }
  const allCpu = async () => (bcdp ? (await bcdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((a, p) => a + p.cpuTime, 0) : 0);
  const probe = () => page.evaluate(() => ({ ...window.__probe, frames: window.__lab.stats().loop.frames }));
  async function measure(ms) {
    const p0 = await probe(), a0 = await allCpu(), t0 = await td();
    await page.waitForTimeout(ms);
    const t1 = await td(), a1 = await allCpu(), p1 = await probe();
    const s = ms / 1000;
    return { raf: (p1.raf - p0.raf) / s, to: (p1.to - p0.to) / s, fps: (p1.frames - p0.frames) / s, main: ((t1 - t0) / s) * 100, all: bcdp ? ((a1 - a0) / s) * 100 : null };
  }
  const errors = () => page.evaluate(() => window.__errors.slice());

  /* ── A 加载 ── */
  await open();
  const st0 = await page.evaluate(() => window.__lab.stats());
  check('A WebGL 可用', st0.gl === 'ok', st0.gl);
  check('A 6 个实例', st0.actors === 6, st0.actors);
  check('A 纹理数 = 全部部件 + 表情 + 影子', st0.textures >= 13 + 17 + 3 + 1, st0.textures);
  const cov = await page.evaluate(() => window.__lab.coverage());
  c.log('coverage', JSON.stringify(cov));
  check('A 画布有内容', cov.all > 0.02, cov.all);
  for (const k of Object.keys(cov.per)) check('A ' + k + ' 包围盒里有不透明像素', cov.per[k] > 0.15, cov.per[k]);
  check('A 零报错', (await errors()).length === 0, await errors());
  await c.shot('idle');

  /* ── B 待机 ── */
  // 启动时的贴图上传、readPixels 和截图编码先完成，再测稳态全进程 CPU。
  await page.waitForTimeout(6000);
  const B = await measure(5000);
  c.log('idle', JSON.stringify(B));
  check('B 待机帧率 ≈ 15（眨眼临时 30）', B.fps >= 12 && B.fps <= RAF_IDLE_MAX, B.fps);
  check('B rAF 次数 ≈ 帧数（不按 vsync 空转）', B.raf <= B.fps * 1.1 + 1, { raf: B.raf, fps: B.fps });
  const sB = await page.evaluate(() => window.__lab.stats());
  check('B 更新 + 提交 ≤ 1.0 ms/帧（2 人 + 4 怪）', sB.frameMs <= MS_MAX, sB.frameMs);
  if (B.all !== null) check('B 待机全进程 CPU ≤ 11%（骨骼试水基线）', B.all <= ALL_MAX, { all: B.all.toFixed(1), main: B.main.toFixed(2) });
  else warn('B 全进程 CPU 没量到', B);

  /* ── C 每个演员 7 个动作 ── */
  const keys = ['P1', 'P2', 'E1', 'E2', 'E3', 'E4'];
  for (const k of keys) {
    for (const name of ['attack', 'hit', 'cast', 'windup', 'down', 'revive', 'death']) {
      if (k[0] === 'E' && (name === 'down' || name === 'revive')) continue;
      const res = await page.evaluate(([k, n]) => window.__lab.play(k, n), [k, name]);
      const want = name === 'attack' || name === 'cast' ? 'hit' : 'end';
      const hitAt = await page.evaluate(([k]) => { const c = window.__lab.cast.find((x) => x.key === k); return c.actor._dbg.tpl.actions.attack.hit; }, [k]);
      check('C ' + k + ' ' + name + ' 兑现 ' + want, res.v === want, res);
      if (name === 'attack') {
        check('C ' + k + ' 命中帧时刻 ≈ rig hit（±80ms）', Math.abs(res.hitMs - hitAt * 1000) <= 80, { hitMs: res.hitMs, hit: hitAt });
        check('C ' + k + ' 攻击后回位', !res.lunged, res);
      }
      if (name === 'death') {
        check('C ' + k + ' death 后 dead', res.state === 'dead', res.state);
        await page.evaluate(([k]) => window.__lab.cast.find((x) => x.key === k).actor.setState('idle'), [k]);
      }
    }
  }
  // 动作期间帧率
  await page.evaluate(() => { window.__lab.r.setSpeed(0.25); window.__lab.play('P1', 'attack'); });
  const Cf = await measure(1500);
  check('C 动作期间 ≈ 30fps', Cf.fps >= 26 && Cf.fps <= 33, Cf.fps);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__lab.r.setSpeed(0.25));
  await c.shot('attack_slow');
  await page.evaluate(() => window.__lab.r.setSpeed(1));
  await page.waitForTimeout(3000);
  check('C 零报错', (await errors()).length === 0, await errors());

  /* ── D still ── */
  await page.evaluate(() => window.__lab.r.setIdleMode('still'));
  await page.waitForTimeout(1200);
  const D = await measure(2000);
  check('D still：零 rAF 零计时器', D.raf === 0 && D.to === 0, D);
  const dRes = await page.evaluate(() => window.__lab.play('E1', 'hit'));
  check('D still：动作照常演完', dRes.v === 'end', dRes);
  await page.waitForTimeout(1200);
  const D2 = await measure(1500);
  check('D still：演完收尾后又停', D2.raf === 0, D2);
  await page.evaluate(() => window.__lab.r.setIdleMode('breathe'));

  /* ── E 假隐藏 ── */
  await page.evaluate(() => {
    window.__labHit = null;
    window.__lab.cast[0].actor.playAction('attack', { dx: 300, dy: 6 }).then((v) => { window.__labHit = v; });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  const E = await measure(2000);
  check('E 隐藏：零 rAF 零计时器', E.raf === 0 && E.to === 0, E);
  check('E 隐藏：动作不推进（Promise 未兑现）', (await page.evaluate(() => window.__labHit)) === null);
  await page.evaluate(() => {
    delete document.hidden; delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(1500);
  check('E 显示后接着演完', (await page.evaluate(() => window.__labHit)) === 'hit');
  await page.evaluate(() => window.__lab.cast[0].actor.playAction('move'));
  await page.waitForTimeout(800);

  /* ── F setActive(false) ── */
  await page.evaluate(() => {
    window.__labF = null;
    window.__lab.cast[2].actor.playAction('attack', { dx: -400, dy: -6 }).then((v) => { window.__labF = v; });
    window.__lab.r.setActive(false);
  });
  await page.waitForTimeout(300);
  check('F setActive(false)：Promise 兑现 cut', (await page.evaluate(() => window.__labF)) === 'cut');
  const F = await measure(2000);
  check('F setActive(false)：零 rAF 零计时器', F.raf === 0 && F.to === 0, F);
  await page.evaluate(() => { window.__lab.r.setActive(true); window.__lab.cast[2].actor.place({ x: 960, y: 606, s: 1, face: -1, figH: 200 }); });
  await page.waitForTimeout(500);
  const F2 = await measure(1500);
  check('F 恢复后循环照常', F2.fps >= 10, F2);

  /* ── G 上下文丢失 → 恢复 ── */
  const lost = await page.evaluate(() => window.__lab.loseContext());
  if (lost) {
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__lab.play('E3', 'hit'));
    await page.evaluate(() => window.__lab.restoreContext());
    await page.waitForTimeout(800);
    const cov2 = await page.evaluate(() => window.__lab.coverage());
    check('G 恢复后像素回来', cov2.all > 0.02, cov2.all);
    check('G 上下文丢失 / 恢复零报错', (await errors()).length === 0, await errors());
  } else warn('G 没有 WEBGL_lose_context，跳过');

  /* ── H DPR 2 ── */
  await open('?dpr=2');
  const sH = await page.evaluate(() => window.__lab.stats());
  const cv = await page.evaluate(() => ({ w: document.getElementById('gl').width, h: document.getElementById('gl').height }));
  check('H DPR 2：画布 ≤ 3.2 MP', cv.w * cv.h <= 3200000, cv);
  const H = await measure(3000);
  c.log('idle dpr2', JSON.stringify(H), JSON.stringify(sH));
  if (H.all !== null) check('H DPR 2 待机全进程 CPU ≤ 11%', H.all <= ALL_MAX, { all: H.all.toFixed(1), main: H.main.toFixed(2) });
  await c.shot('idle_dpr2');
  check('H 零报错', (await errors()).length === 0, await errors());

  console.log(`[actors_lab] 小计：PASS ${nPass}，FAIL ${nFail}`);
}
