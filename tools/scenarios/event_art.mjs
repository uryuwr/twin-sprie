/* 事件插画全量体检（内容 / 美术接入岗 2026-11-22，起因：第二幕「干河床的机关残骸」事件页没有插画）：node tools/run.mjs event_art（W / H 可调，默认 1280×720）
 * 第一幕到终幕的每个事件 + 各幕伏击 + 局外解锁事件，逐个造一局停在事件页：
 *   页面是 event、有 [data-ts="runEvArt"] <img>、图加载成功、不出舞台、没有回落到"？"纹章（.pg-emblem）。
 * 截图只截干河床（208）和几张样例（合成 209 / 220 / 320 / 405、借图兜底 308），其余只断言。只截图、不评审美。 */
import { check, summary, watchConsole, checkErrors } from './battle_lib.mjs';

const SHOTS = new Set([208, 209, 220, 308, 320, 405]);

async function jump(page, id, act) {
  await page.evaluate(async ([id, act]) => {
    const G = await import('/src/story/gate.js');
    const R = window.__run, A = R.app, flow = R.flow;
    const run = G.initStory(flow.newRun(31, { p1: 'lutia', p2: 'gunner' }, 'single'));
    run.story.seen.push('a1.open');
    for (let a = 1; a < act; a++) { run.steps = []; run.step = null; flow.nextAct(run); }
    run.story.seen.push('a2.land', 'a3.land', 'a4.land', 'ev.' + id);   // 事件 NPC 对话标成看过，直接看事件页
    run.met = (run.met || []).concat(['soren', 'lan']);
    run.steps = []; run.step = { t: 'event', ev: id, phase: 'choose', res: [], each: { p1: null, p2: null }, offer: null, after: null };
    A.ov = null;
    A.startRun(run);
  }, [id, act]);
  await page.waitForTimeout(250);
}

export default async function (page, c) {
  const con = watchConsole(page);
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const list = await page.evaluate(async () => {
    const E = await import('/src/run/events.js'), M = await import('/src/run/events_meta.js'), A = await import('/src/run/ui/event_art.js');
    return [...E.ALL_EVENTS, ...E.ALL_AMBUSH, ...M.EVENTS_META].map((e) => ({ id: e.id, act: e.act || 1, name: e.name, fb: A.eventArtIsFallback(e.id), src: A.eventArtSource(e.id), key: A.eventArtKey(e.id) }));
  });
  check(`事件清单读到 ${list.length} 个`, list.length >= 50, list.length);
  const bad = [];
  for (const e of list) {
    await jump(page, e.id, e.act);
    const r = await page.evaluate(async () => {
      const img = document.querySelector('[data-ts="runEvArt"] img');
      if (img && !img.complete) await new Promise((res) => { img.onload = img.onerror = res; });
      const b = img && img.getBoundingClientRect(), st = (document.getElementById('rn-stage') || document.body).getBoundingClientRect();
      return { scr: window.__run.screen(), ev: window.__run.app.run.step && window.__run.app.run.step.ev, has: !!img, ok: !!(img && img.naturalWidth > 0), emblem: !!document.querySelector('.rn-ev-art.pg-emblem'),
        src: img && img.getAttribute('src'), inside: !!(b && b.left >= st.left - 1 && b.right <= st.right + 1 && b.top >= st.top - 1 && b.bottom <= st.bottom + 1) };
    });
    const ok = r.scr === 'event' && r.ev === e.id && r.has && r.ok && r.inside && !r.emblem;
    check(`第${e.act}幕 ${e.id}「${e.name}」：插画加载成功、不出舞台、不是"？"纹章${e.src === 'art' ? '' : `（${e.src === 'composed' ? '合成' : '兜底'} ${e.key}）`}`, ok, r);
    if (!ok) bad.push(e.id);
    if (SHOTS.has(e.id)) await c.shot('event_' + e.id);
    await checkErrors(page, '事件 ' + e.id);
  }
  check('控制台没有 error', con.error.length === 0, con.error.slice(0, 5));
  console.log(`事件插画：${list.length} 个，合成 ${list.filter((e) => e.src === 'composed').length}，兜底 ${list.filter((e) => e.fb).length}，失败 ${bad.length}${bad.length ? '：' + bad.join(', ') : ''}`);
  summary('event_art');
}
