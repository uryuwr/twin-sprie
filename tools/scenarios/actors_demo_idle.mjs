// 在系统「减少动态」下比较演员区域的实际截图。静态背景、脚底标签和工具栏均在计数范围之外或不变。
import assert from 'node:assert/strict';
import { readPng } from '../png.mjs';

export default async function actorsDemoIdle(page, ctx) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const demo = process.env.ACTORS_DEMO_URL || new URL('../../../doc/twin-spire/art/actors_v1/index.html', import.meta.url).href;
  await page.goto(demo);
  await page.waitForFunction(() => window.__ready || window.__fatal);
  const rects = await page.evaluate(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const scale = stage.width / 1600;
    return window.__demo.cast.map(c => ({
      key: c.key,
      x: Math.floor(stage.left + (c.x - c.w * c.s * 0.40) * scale),
      y: Math.floor(stage.top + (c.y - c.figH * c.s * 0.85) * scale),
      w: Math.floor(c.w * c.s * 0.80 * scale),
      h: Math.floor(c.figH * c.s * 0.75 * scale),
    }));
  });
  async function capture(name) {
    return readPng(await ctx.shot(name));
  }
  function changed(a, b, rect) {
    let count = 0;
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const i = (y * a.w + x) * 4;
        const delta = Math.max(...[0, 1, 2].map(ch => Math.abs(a.data[i + ch] - b.data[i + ch])));
        if (delta > 18) count++;
      }
    }
    return count;
  }
  async function sample(name) {
    await page.waitForTimeout(800);
    const first = await capture(name + '_a');
    await page.waitForTimeout(450);
    const next = await capture(name + '_b');
    return rects.map(r => changed(first, next, r));
  }
  const playing = await sample('autoplay');
  console.log('autoplay changed pixels', playing);
  assert.ok(playing.every(n => n > 25), '默认打开后六个演员均应有可见像素变化');
  await page.check('#still');
  await page.waitForFunction(() => !window.__demo.r.stats().running);
  assert.deepEqual(await sample('paused'), rects.map(() => 0));
  await page.click('#allIdle');
  const resumed = await sample('resume');
  console.log('resumed changed pixels', resumed);
  assert.ok(resumed.every(n => n > 25), '从暂停恢复后六个演员均应有可见像素变化');
  console.log('PASS 六个演员在减少动态设置下自动播放、暂停定格、恢复播放');
}
