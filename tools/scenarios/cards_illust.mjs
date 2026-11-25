/* 卡面程序插画 v1 · 一览截图（技术美术 2026-11-21）
 * 运行：W=1600 H=900 node tools/run.mjs cards_illust（经槽位锁、一个浏览器，约 30 秒）。
 * 截图 work/shots/cards_illust_<组>.png：露缇亚 / 菲尔 + 通用 / 诅咒 · 状态 + 诺瓦 / 双人卡，每组一屏，卡面 1.25 倍（局内卡面组件 widgets.cardHTML）。
 * 检查：全卡池没有一张走纹章兜底（data-art ≠ emblem）；程序插画卡的卡窗图层都有背景图；__cardArt 里程序卡图张数 ≥ 插画张数；静止后无运行中的卡面动画。 */
import { check, summary, checkErrors } from './battle_lib.mjs';

const GROUPS = [
  ['lutia', ['astroGuard', 'vowShield', 'haloGuard', 'starThorn', 'guardRing', 'multiply', 'oathHalo', 'thornAura', 'meteorRain', 'galaxyArray', 'starKeep', 'thornSigil'], 'lutia'],
  ['gunner_any', ['heatWave', 'flameCurtain', 'fireLine', 'wildfire', 'starSpark', 'starShells', 'starWall', 'purify', 'weakSpot', 'coreOverload', 'rewind', 'emberSpark'], 'gunner'],
  ['curse_nova', ['curse1', 'dawnBrand', 'chill', 'frostbite', 'dazzle', 'echoCard', 'stargaze', 'pinShot', 'starGuide', 'starGift', 'dawnOmen', 'starTide'], 'nova'],
  // 2026-11-22：原人物卡默认改由生成器出程序卡面（gen.js：卡表效果 + 卡名母题 + 角色元素）
  ['gen_lutia', ['fullMoon', 'starMark', 'breakStar', 'morningOath', 'auroraPierce', 'starRing', 'meteorSlash', 'dawnStrike', 'stepUp', 'shieldBash', 'chainGuard', 'heavenFall'], 'lutia'],
  ['gen_gunner', ['heartBlast', 'twinShot', 'flare', 'chamber', 'rapidFire', 'flameRounds', 'roseBloom', 'ammoBelt', 'volley', 'overwatch', 'tracer', 'sunWind'], 'gunner'],
  ['duo', ['concert', 'guideHome', 'heartShield', 'cover', 'syncDraw', 'guardBlade', 'twinWings', 'crossDet', 'twinBarrier', 'cableStrike', 'twinCrown', 'strike'], 'lutia'],
];

const ZOOM = process.env.ZOOM === '1';
export default async function (page, c) {
  const VW = page.viewportSize().width;
  const art = await page.evaluate(() => window.__cardArt || null);
  c.log('卡图准备（__ready 之前）', JSON.stringify(art && { ms: art.ms, bgMs: art.bgMs, glyphMs: art.glyphMs, maxBlock: art.maxBlock, first: art.first, glyph: art.glyph }));
  check('__ready 之前的卡图准备 ≤ 1000 ms（首批 = 起始牌 + 存档牌组）', !!art && art.ms <= 1000, art && art.ms);
  // 其余程序卡图在空闲时分片烘焙：等它自己烘完（不触发补烘），再看分片耗时
  await page.waitForFunction(() => window.__cardArt && window.__cardArt.late && window.__cardArt.late.done, null, { timeout: 20000 }).catch(() => {});
  const late = await page.evaluate(() => window.__cardArt && window.__cardArt.late);
  c.log('空闲烘焙', JSON.stringify(late));
  check('空闲烘焙已完成', !!late && late.done, late);
  // 后台烘焙：有 Worker 时全部在 Worker 里画和编码（主线程 0 分片）。
  // C v3 走空闲分片，一片只画一张：片长不超过 8 ms，或不超过这一张本身再加 3 ms 记账。
  check(`后台烘焙不占主线程长任务（${late && late.mode}：Worker ${late && late.worker} 张、单张最长 ${late && late.workerMaxMs} ms；空闲分片 ${late && late.slices} 片、最长 ${late && late.maxSlice} ms）`,
    !!late && (late.mode === 'worker' ? late.slices === 0 : late.slices === late.idle && late.maxSlice <= Math.max(8, late.maxJob + 3)), late);
  const all = await page.evaluate(async () => {
    const core = await import('/src/core/index.js'), A = await import('/src/battle/cards/art/index.js');
    const bad = [];
    for (const [id, d] of Object.entries(core.CARDS)) { const k = A.artOf({ id, duo: d.duo, type: d.type }, d.char).kind; if (k === 'emblem') bad.push(id); }
    return { n: Object.keys(core.CARDS).length, bad };
  });
  check(`全卡池 ${all.n} 张都有新卡图（人物 / 程序 / 双人底图）`, all.bad.length === 0, all.bad);
  // 每幅插画的绘制耗时（画到一张 504×420 的空画布上，不含背景与编码）
  const perf = await page.evaluate(async () => {
    const G = await import('/src/battle/cards/art/glyphs.js'), I = await import('/src/battle/cards/art/illust.js'), core = await import('/src/core/index.js');
    const cv = document.createElement('canvas'); cv.width = 504; cv.height = 420; const x = cv.getContext('2d');
    const out = []; let tot = 0;
    for (const id of Object.keys(I.ILLUST)) { x.setTransform(3, 0, 0, 3, 0, 0); x.clearRect(0, 0, 168, 140); const t0 = performance.now(); G.PAINT[id](x, Math.random, core.RARITY[core.CARDS[id].rarity].order); x.getImageData(0, 0, 1, 1); const dt = performance.now() - t0; tot += dt; out.push([id, Math.round(dt * 10) / 10]); }
    out.sort((a, b) => b[1] - a[1]);
    return { tot: Math.round(tot), top: out.slice(0, 8) };
  });
  c.log('插画绘制耗时', JSON.stringify(perf));
  check('程序卡图都烘好了', !!art && art.c3 >= 40, art && art.c3);
  for (const [tag, ids, ch] of GROUPS) {
    const r = await page.evaluate(async ([ids, ch, VW, ZOOM]) => {
      const W = await import('/src/run/ui/widgets.js');
      const box = document.createElement('div');
      box.id = 'ci-sheet';
      const Z = ZOOM, s = Z ? 2 : Math.min(1.25, (VW - 40 - 5 * 10) / 6 / 168), cols = Z ? 4 : 6;
      box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--space-1);display:grid;grid-template-columns:repeat(' + cols + ',' + Math.round(168 * s) + 'px);gap:' + (Z ? '8px 8px' : '22px 10px') + ';padding:' + (Z ? '8px' : '40px 20px 0') + ';box-sizing:border-box;justify-content:center;align-content:start';
      box.innerHTML = ids.map((id) => Z ? '<div style="height:' + Math.round(150 * s) + 'px;overflow:hidden">' + W.cardHTML(id, false, { s, ch, skin: 'prog' }) + '</div>' : W.cardHTML(id, false, { s, ch, skin: 'prog' })).join('');
      document.body.appendChild(box);
      await new Promise((res) => setTimeout(res, 300));
      const cards = [...box.querySelectorAll('.ts-card')];
      return {
        kinds: cards.map((e) => e.dataset.id + ':' + e.dataset.art),
        noImg: [...box.querySelectorAll('.ts-card-bgl')].filter((e) => !/url\(/.test(getComputedStyle(e).backgroundImage)).map((e) => e.dataset.k),
      };
    }, [ids, ch, VW, ZOOM]);
    check(`${tag}：卡窗图层都有背景图`, r.noImg.length === 0, r.noImg);
    check(`${tag}：没有纹章兜底`, !r.kinds.some((k) => k.endsWith(':emblem')), r.kinds.filter((k) => k.endsWith(':emblem')));
    check(`${tag}：强制程序卡面是 C v3`, r.kinds.every((k) => k.endsWith(':c3')), r.kinds.filter((k) => !k.endsWith(':c3')));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await c.shot(ZOOM ? tag + '_zoom' : tag);
    await page.evaluate(() => document.getElementById('ci-sheet').remove());
  }
  const n = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.ts-tide-sheen'))).length);
  check('静止后没有运行中的卡面动画', n === 0, n);
  await checkErrors(page, 'cards_illust');
  summary('cards_illust');
}
