/* 特效图集就绪时刻探针（战斗视觉岗 2026-11-22；性能坑 108）：常驻附着（余烬 / 星芒 / 易伤碎晶）的精灵全靠特效图集，图集是空闲分片生成的，
 * GL 要等 atlasReady 才上传。量"进战斗后多久就绪"，并在图集就绪之前就给一只敌人挂上灼烧 + 易伤（= 读档回到"身上带状态、还没出过招"），
 * 看图集就绪之后舞台有没有补画（stats().frames 变了 = 补画了；省电模式下没人 kick 就一直是空的）。
 * 运行：node tools/run.mjs atlas_probe（一个浏览器，约 30 秒）。两种：默认待机 / ?powersave=1。CONTROL=1：对照（去掉补画钩子，省电模式应补画 0 帧）。 */
import { check, summary } from './battle_lib.mjs';

export default async function (page) {
  for (const q of ['enc=E1&seed=1', 'enc=E1&seed=1&powersave=1']) {
    await page.goto(new URL(page.url()).origin + '/?' + q);
    const t0 = Date.now();
    await page.waitForFunction(() => window.__tsStage && window.__tsStage.vfx && globalThis.__tsActorRenderer && globalThis.__tsActorRenderer.actors.length > 2, null, { timeout: 60000, polling: 50 });
    const pre = await page.evaluate((CONTROL) => {
      const v = window.__tsStage.vfx, a = globalThis.__tsActorRenderer.actors.find((x) => !/^p[12]$/.test(String(x.ref)));
      const ref = a ? String(a.ref) : null;
      if (ref) v.setUnit(ref, { burn: 3, vuln: 2 });
      if (CONTROL) v.onAtlasReady = null;   // 对照：去掉"图集就绪补画一帧"
      window.__ap = { ref };
      return { ready: v.atlasReady, ref };
    }, !!process.env.CONTROL);
    let ready = -1, f0 = 0;
    for (let i = 0; i < 80; i++) {
      // 每次轮询都把状态重挂一次：战斗的特效视图会按真实状态（e1 本来没状态）同步回去，hasStatus() 只认正在显示的状态
      const v = await page.evaluate(() => { const g = window.__tsStage, ref = window.__ap.ref; if (ref && !g.vfx.atlasReady) g.vfx.setUnit(ref, { burn: 3, vuln: 2 }); return { r: g.vfx.atlasReady, f: g.stats().frames }; });
      if (v.r) { ready = Date.now() - t0; f0 = v.f; break; }
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => {
      const g = window.__tsStage, v = g.vfx, ref = window.__ap.ref;
      v.setUnit(ref, null); v.setUnit(ref, { burn: 3, vuln: 2 });   // 再摆一次（fx 视图可能在等待期间按真实状态清掉了）
      return { f: g.stats().frames, still: g.stats().still, sprites: v.counts.over + v.counts.under };
    });
    console.log(`[atlas_probe] ${q}：挂状态时图集已就绪 = ${pre.ready}（${pre.ref}）；图集就绪 ${ready} ms；就绪后 0.8 s 内舞台补画 ${after.f - f0} 帧（still ${after.still}）`);
    check(`${q}：图集 8 秒内空闲生成完`, ready >= 0);
    check(`${q}：图集就绪后舞台至少补画一帧（带状态的精灵不会停在空图集上）`, pre.ready || after.f > f0, { f0, f1: after.f });
  }
  summary('atlas_probe');
}
