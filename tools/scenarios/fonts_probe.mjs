// 随包字体体检（UI 视觉系统 v2，2026-11-21）：首屏字体加载耗时（window.__fonts，main.js 启动时主动加载四个字面）、
// 实际下载的 woff2 体积（Resource Timing），以及界面里的元素确实用上了 TS 字体（不是回退的雅黑）。
// 运行：node tools/run.mjs fonts_probe（开发服；构建产物里同一套 @font-face，文件名带哈希）。
export default async function (page, c) {
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 60000 });
  const r = await page.evaluate(() => {
    const res = performance.getEntriesByType('resource').filter((e) => /\.woff2/.test(e.name))
      .map((e) => ({ f: e.name.split('/').pop().split('?')[0], kb: Math.round((e.transferSize || e.encodedBodySize || 0) / 102.4) / 10, start: Math.round(e.startTime), dur: Math.round(e.duration) }));
    const loaded = [...document.fonts].filter((f) => /^"?TS /.test(f.family)).map((f) => `${f.family.replace(/"/g, '')} ${f.weight} ${f.status}`);
    const probe = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily.split(',')[0] : null; };
    return { fonts: window.__fonts || null, res, loaded, body: probe('body'), nav: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd) };
  });
  c.log('字体加载（window.__fonts）：', JSON.stringify(r.fonts));
  c.log('woff2 请求：', JSON.stringify(r.res));
  c.log('FontFace：', r.loaded.join(' · '));
  c.log('body 字体族：', r.body, '· DOMContentLoaded', r.nav, 'ms');
  const ok1 = !!(r.fonts && r.fonts.ok), ok2 = r.res.length >= 3;
  console.log(`${ok1 ? 'PASS' : 'FAIL'} 四个常用字面都加载成功`);
  console.log(`${ok2 ? 'PASS' : 'FAIL'} 下载了 TS 字体文件（${r.res.length} 个）`);
  if (!ok1 || !ok2) throw new Error('字体体检未通过');
  await c.shot('title');
}
