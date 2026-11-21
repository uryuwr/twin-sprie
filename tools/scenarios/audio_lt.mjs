/* 音频 · 就绪后长任务归因（音效补完岗 2026-11-21，主页岗问"就绪 → 音频空闲"这段的长任务是不是音频预渲染的同步段）
 * 运行：node tools/run.mjs audio_lt          对照：XQ=audio=0 node tools/run.mjs audio_lt
 * 做法：从首帧起收 longtask（> 50 ms）；给 window.__ready 装一个 setter 记下就绪时刻；等音效队列空 + 配乐不在渲 / 不排队；
 *       然后把每个就绪后的长任务和音频同步段（__audio.stats().segs：≥ 8 ms 的建图 / 建离线上下文 / 切片 / 循环段 / 缩放，带页面时间戳）、
 *       离线渲染完成回到主线程的时刻（jobs[].done）逐个对时。 */
import { open, check, summary, watchConsole, checkErrors } from './battle_lib.mjs';

export default async function (page, c) {
  const con = watchConsole(page);
  await page.addInitScript(() => {
    const W = window; W.__lt = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) W.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { /* 不支持 */ }
    let r = false;
    Object.defineProperty(W, '__ready', { configurable: true, get: () => r, set: (v) => { r = v; if (v && !W.__readyAt) { W.__readyAt = Math.round(performance.now()); try { performance.mark('ts_ready'); } catch (e) { /* */ } } } });
  });
  // Chrome trace：按 ts_ready 标记对时，把就绪后的长任务（RunTask > 50 ms）拆成子事件（脚本按 url:函数、解码、布局、GC…）
  const browser = page.context().browser();
  let tracing = false;
  try { await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'v8.execute', 'disabled-by-default-v8.gc', 'toplevel'] }); tracing = true; } catch (e) { c.log('拿不到 trace：' + (e && e.message)); }
  // 采样分析（100 µs）：微任务里的脚本在 trace 里没有 FunctionCall，用采样按 url:函数 归账（时间戳与 trace 同一 TimeTicks）
  const prof = await page.context().newCDPSession(page);
  await prof.send('Profiler.enable'); await prof.send('Profiler.setSamplingInterval', { interval: 100 }); await prof.send('Profiler.start');
  await open(page, process.env.XQ || '', { noIdle: true });
  const aud = await page.evaluate(() => new Promise((res) => {
    const t0 = performance.now(), lim = 40000;
    const music = () => { const m = window.__music && window.__music.state ? window.__music.state() : null; return !m || (!m.rendering && !(m.queued && m.queued.length)); };
    const poll = () => { if (music() || performance.now() - t0 > lim) res({ wait: Math.round(performance.now() - t0), idleAt: Math.round(performance.now()), music: music() }); else setTimeout(poll, 200); };
    const a = window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(true);
    Promise.race([a, new Promise((r) => setTimeout(r, lim))]).then(poll);
  }));
  await page.waitForTimeout(300);
  const { profile } = await prof.send('Profiler.stop');
  const pnode = new Map(profile.nodes.map((n) => [n.id, n]));
  const ptimes = []; { let t = profile.startTime; for (const d of profile.timeDeltas) { t += d; ptimes.push(t); } }
  const clean = (u) => String(u || '').replace(new RegExp('^https?://[^/]+'), '').replace(new RegExp('[?].*$'), '');
  const parentOf = new Map(); for (const n of profile.nodes) for (const ch of n.children || []) parentOf.set(ch, n);
  const sampleTop = (a0, a1) => {
    const agg = {};
    for (let k = 0; k < profile.samples.length; k++) {
      const t = ptimes[k]; if (t < a0 || t > a1) continue;
      let n = pnode.get(profile.samples[k]); let key = clean(n.callFrame.url) + ':' + (n.callFrame.functionName || '(anon)');
      if (!n.callFrame.url) { let p = parentOf.get(n.id); while (p && !p.callFrame.url) p = parentOf.get(p.id); if (p) key = (n.callFrame.functionName || '(native)') + ' ← ' + clean(p.callFrame.url) + ':' + (p.callFrame.functionName || '(anon)'); }
      agg[key] = (agg[key] || 0) + 1;
    }
    return Object.entries(agg).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k2, v]) => k2 + ' ' + (v * 0.1).toFixed(1) + 'ms');
  };
  if (tracing) {
    const buf = await browser.stopTracing();
    const T = JSON.parse(buf.toString()).traceEvents || JSON.parse(buf.toString());
    const mark = T.find((e) => e.name === 'ts_ready');
    const main = T.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args && e.args.name === 'CrRendererMain' && (!mark || e.pid === mark.pid));
    if (mark && main) {
      const t0 = mark.ts, onMain = (e) => e.pid === main.pid && e.tid === main.tid;
      const tasks = T.filter((e) => onMain(e) && e.ph === 'X' && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') && e.dur > 50000 && e.ts >= t0 - 1000 && e.ts <= t0 + 15e6);
      for (const k of tasks) {
        const kids = T.filter((e) => onMain(e) && e.ph === 'X' && e !== k && e.ts >= k.ts && e.ts + (e.dur || 0) <= k.ts + k.dur + 1);
        const agg = {};
        for (const e of kids) {
          let key = e.name;
          if (e.name === 'FunctionCall' || e.name === 'EvaluateScript' || e.name === 'TimerFire' || e.name === 'FireIdleCallback' || e.name === 'FireAnimationFrame' || e.name === 'EventDispatch') {
            const d = (e.args && e.args.data) || {};
            key = e.name + ' ' + String(d.url || d.type || '').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '') + (d.functionName ? ':' + d.functionName : '');
          }
          agg[key] = (agg[key] || 0) + (e.dur || 0);
        }
        const top = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, d]) => n + ' ' + (d / 1000).toFixed(1) + 'ms');
        c.log(`  [trace] 长任务 就绪+${Math.round((k.ts - t0) / 1000)} ms，${(k.dur / 1000).toFixed(0)} ms：${top.join(' | ')}`);
        c.log(`    [采样] ${sampleTop(k.ts, k.ts + k.dur).join(' | ')}`);
      }
      if (!tasks.length) c.log('  [trace] 就绪后 15 s 内没有 > 50 ms 的 RunTask');
    } else c.log('  [trace] 没找到 ts_ready 标记或主线程');
  }
  const R = await page.evaluate(() => {
    const st = window.__audio && window.__audio.stats ? window.__audio.stats() : null;
    return { lt: window.__lt.slice(), readyAt: window.__readyAt || 0, segs: st ? st.segs || [] : [], jobs: st ? st.jobs.map((j) => ({ kind: j.kind, done: j.done, ms: j.ms })) : [], main: st ? st.main : null, pre: window.__audio && window.__audio.preloaded ? window.__audio.preloaded() : null };
  });
  const rd = R.readyAt, idleAt = aud.idleAt;
  c.log(`就绪 ${rd} ms · 音频 / 配乐空闲 ${idleAt} ms（等了 ${aud.wait} ms，配乐空闲 ${aud.music}）· 预渲染 ${R.pre} · 音频同步段累计 ${R.main ? Math.round(R.main.total) : '-'} ms、最长 ${R.main ? R.main.max.toFixed(1) : '-'} ms（${R.main ? R.main.maxAt : '-'}）`);
  const pre = R.lt.filter((x) => x[0] < rd), post = R.lt.filter((x) => x[0] >= rd && x[0] <= idleAt);
  c.log(`就绪之前的长任务 ${pre.length} 个：${JSON.stringify(pre)}`);
  c.log(`就绪 → 空闲的长任务 ${post.length} 个：${JSON.stringify(post)}`);
  let audioLong = 0;
  for (const [t, d] of post) {
    const segs = R.segs.filter((s) => s.t + s.ms >= t && s.t <= t + d);
    const sum = segs.reduce((m, s) => m + s.ms, 0);
    const jobs = R.jobs.filter((j) => j.done >= t - 2 && j.done <= t + d + 2);
    if (sum >= d * 0.5) audioLong++;
    c.log(`  长任务 @${t} ${d} ms：音频同步段 ${sum.toFixed(1)} ms ${JSON.stringify(segs.map((s) => `${s.tag} ${s.ms}`))} · 期间完成的离线渲染 ${JSON.stringify(jobs.map((j) => j.kind))}`);
  }
  const big = R.segs.filter((s) => s.ms >= 16);
  c.log(`音频同步段 ≥ 16 ms：${big.length} 个 ${JSON.stringify(big.map((s) => `${s.tag} ${s.ms}@${s.t}`))}`);
  check('就绪 → 空闲的长任务里，音频同步段占一半以上的 = 0', audioLong === 0, { audioLong, post });
  check('音频单个同步段 < 50 ms', !R.segs.some((s) => s.ms >= 50), big);
  await checkErrors(page, 'audio_lt');
  summary('audio_lt');
  con.dispose && con.dispose();
}
