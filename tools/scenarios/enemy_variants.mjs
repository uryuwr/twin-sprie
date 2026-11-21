/* 敌人变体 / 亚种 · 浏览器验收（技术美术 · 敌人变体 v1，2026-11-21）
 * 运行：node tools/run.mjs enemy_variants            （两种尺寸：再 W=1600 H=900 跑一次）
 *       IGPU=1 BENCH=1 Q=mid node tools/run.mjs enemy_variants   集显中档：变体开 / 关同一帧交替量背靠背帧耗（不截图）
 * 检查：
 *   ① 调试入口 ?enc=H3&sub=1:stalker_night：第 2 只是夜纹掠食者、骨骼演员用亚种外观 'stalker~night'（有遮罩、有条纹花纹）；
 *      同族两只的个体微差不同（vslot 0 / 1）；名字条显示亚种名
 *   ② E2 孢子菇 ×3：三只的整体缩放两两不同（分层错开）；同一种子重开 → 三只的微差逐位相同（联机两端口径）
 *   ③ 局内配置（run: true）第二幕 HA2 换入塔盾巡卫偶 + 石鳞砂阶蜥、第三幕 HB4 换入霜壳冰棱蛛蟹：骨骼演员、装饰部件在
 *   ④ 画质低档：装饰部件不画（绘制次数下降），回到高档恢复
 *   ⑤ 灼烧附着贴合：亚种（带装饰）挂上灼烧 → 着色器拿到边缘火强度（截图看火舌沿新剪影走）
 *   ⑥ 全程 __errors 为空
 * 截图：work/shots/enemy_variants_<W>x<H>_*.png（看完即可）。
 */
import { check, warn, watchConsole, checkErrors, open, idle, summary } from './battle_lib.mjs';

const TAG = 'V';
const ren = () => globalThis.__tsActorRenderer;

export default async function (page, c) {
  watchConsole(page);
  const vp = page.viewportSize(), SZ = `${vp.width}x${vp.height}`;
  const Q = process.env.Q ? '&quality=' + process.env.Q : '';
  const loaded = () => page.waitForFunction(() => { const l3 = document.querySelector('.ts-l3'); return l3 && !l3.hasAttribute('data-actors'); }, null, { timeout: 30000 }).then(() => true, () => false);
  const stageReady = () => page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready, null, { timeout: 30000 }).then(() => true, () => false);
  const actorsInfo = () => page.evaluate(() => {
    const r = globalThis.__tsActorRenderer;
    if (!r) return null;
    return r.actors.map((a) => ({ id: a.id, ref: a.ref, v: a.variant ? { look: a.variant.look, k: +a.variant.k.toFixed(4), t: +a.variant.t.toFixed(4), size: +a.variant.jit.size.toFixed(4), hue: +a.variant.jit.hue.toFixed(4), pat: a.variant.U ? a.variant.U.P[0] : 0 } : null }));
  });

  /* ---------- BENCH：集显中档，变体开 / 关同一画面交替（性能工程/坑.md #76 的方法） ---------- */
  if (process.env.BENCH) {
    await open(page, 'enc=H1&seed=2&speed=1&sub=0:crystal_thorn,1:spore_violet' + Q);
    await loaded(); await stageReady(); await page.waitForTimeout(1500);
    const b = await page.evaluate(() => {
      const g = window.__tsStage, med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      g.bench(30); g.bench(30); g.bench(30);
      const on = [], off = [];
      for (let i = 0; i < 3; i++) {
        globalThis.__tsVariantOff = false; g.bench(10); on.push(g.bench(30));
        globalThis.__tsVariantOff = true; g.bench(10); off.push(g.bench(30));
      }
      globalThis.__tsVariantOff = false;
      const gl = g.gl, e = gl.getExtension('WEBGL_debug_renderer_info');
      return { on: med(on), off: med(off), onRuns: on, offRuns: off, quality: g.stats().quality, gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '' };
    });
    c.log('[bench 变体]', JSON.stringify(b));
    check(`${TAG} 整帧（变体开）≤ 6 ms（${b.quality}）`, b.on <= 6, b);
    check(`${TAG} 变体增量 ≤ 0.5 ms`, b.on - b.off <= 0.5, { on: b.on, off: b.off });
    // 3 只强化亚种（档 2：更大、装饰 + 2、星蚀环）同屏：把三只敌人换成档 2 演员（原位、原体型），同一帧开 / 关变体交替
    const b2 = await page.evaluate(async () => {
      const g = window.__tsStage, r = globalThis.__tsActorRenderer, med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      const ids = ['crystal~thorn^2', 'spore~violet^2', 'stalker~night^2'];
      const en = r.actors.filter((a) => a.ref && /^e\d/.test(a.ref));
      const added = [];
      for (let i = 0; i < en.length && i < 3; i++) {
        const L = en[i]._look, a = await r.loadActor(ids[i], { ref: 'tier2_' + i });
        a.place({ x: L.x, y: L.y, s: L.s, face: -1, figH: L.figH }); en[i].setVisible(false); added.push(a);
      }
      g.bench(30); g.bench(30);
      const on = [], off = [];
      for (let i = 0; i < 3; i++) {
        globalThis.__tsVariantOff = false; g.bench(10); on.push(g.bench(30));
        globalThis.__tsVariantOff = true; g.bench(10); off.push(g.bench(30));
      }
      globalThis.__tsVariantOff = false;
      const st = r.stats();
      for (const a of added) a.destroy();
      for (const a of en) a.setVisible(true);
      return { on: med(on), off: med(off), onRuns: on, offRuns: off, draws: st.draws, actors: st.actors };
    });
    c.log('[bench 档 2 ×3]', JSON.stringify(b2));
    check(`${TAG} 3 只强化亚种同屏：整帧 ≤ 6 ms（${b.quality}）`, b2.on <= 6, b2);
    check(`${TAG} 3 只强化亚种同屏：变体增量 ≤ 0.6 ms`, b2.on - b2.off <= 0.6, { on: b2.on, off: b2.off });
    try { (await import('node:fs')).writeFileSync('work/variant_v1/bench_' + (process.env.IGPU ? 'igpu' : 'dgpu') + '_' + (process.env.Q || 'auto') + '.json', JSON.stringify({ when: new Date().toISOString(), viewport: page.viewportSize(), variants: b, tier2x3: b2 }, null, 1)); } catch (e) { /* */ }
    await checkErrors(page, TAG + ' bench');
    summary(TAG);
    return;
  }

  /* ① 调试入口：H3 第 2 只换成夜纹掠食者 */
  await open(page, 'enc=H3&seed=3&speed=1&sub=1:stalker_night' + Q);
  await loaded(); await stageReady(); await page.waitForTimeout(800);
  const st = await page.evaluate(() => window.__ts.state().enemies.map((e) => ({ id: e.id, key: e.key, name: e.name })));
  check(`${TAG} H3：第 2 只是夜纹掠食者`, st[1] && st[1].key === 'stalker_night' && st[1].name === '夜纹掠食者', st);
  let A = await actorsInfo();
  const night = A && A.find((a) => a.id === 'stalker~night'), base = A && A.find((a) => a.id === 'stalker');
  check(`${TAG} H3：亚种用外观演员 stalker~night（条纹花纹）`, night && night.v && night.v.look === 'night' && night.v.pat === 2, night);
  check(`${TAG} H3：本种掠食者也吃个体微差（有变体参数、没有外观）`, base && base.v && base.v.look === null, base);
  check(`${TAG} H3：同族两只的个体微差不同`, night && base && night.v.size !== base.v.size, { night: night && night.v.size, base: base && base.v.size });
  const skel = await page.evaluate(() => [...document.querySelectorAll('.ts-stg-actor[data-kind="enemy"]')].map((e) => e.hasAttribute('data-skel')));
  check(`${TAG} H3：敌人都是骨骼演员（不是灰盒）`, skel.length === 3 && skel.every(Boolean), skel);
  const nm = await page.evaluate(() => document.body.innerText.includes('夜纹掠食者'));
  if (!nm) warn(`${TAG} H3：界面文字里没找到"夜纹掠食者"（名字可能画在世界层 GPU 文字里）`);
  await c.shot(SZ + '_H3_night');
  await checkErrors(page, TAG + ' H3');

  /* ② E2：三只孢子菇个体微差 + 同种子重开逐位相同 */
  await page.evaluate(() => window.__ts.restart({ enc: 'E2', seed: 4, subs: null }));
  await idle(page); await loaded(); await page.waitForTimeout(600);
  A = await actorsInfo();
  const sp = (A || []).filter((a) => a.id === 'spore').map((a) => a.v && a.v.k);
  check(`${TAG} E2：三只孢子菇整体缩放两两不同`, sp.length === 3 && new Set(sp).size === 3, sp);
  await c.shot(SZ + '_E2_crowd');
  await page.evaluate(() => window.__ts.restart({ enc: 'E2', seed: 4, subs: null }));
  await idle(page); await loaded(); await page.waitForTimeout(300);
  const sp2 = ((await actorsInfo()) || []).filter((a) => a.id === 'spore').map((a) => a.v && a.v.k);
  check(`${TAG} E2：同一种子重开，三只的微差逐位相同`, JSON.stringify(sp) === JSON.stringify(sp2), { sp, sp2 });

  /* ③ 第二幕 / 第三幕（局内配置） */
  for (const [enc, subs, want] of [['HA2', { 0: 'wardenPuppet_tower', 1: 'stepLizard_scale' }, ['wardenPuppet~tower', 'stepLizard~scale']], ['HB4', { 0: 'spikeCrab_frost' }, ['spikeCrab~frost']], ['HA3', { 1: 'sandRay_glass' }, ['sandRay~glass']]]) {
    await page.evaluate((o) => window.__ts.restart({ enc: o.enc, seed: 5, run: true, subs: o.subs }), { enc, subs });
    await idle(page); await loaded(); await page.waitForTimeout(800);
    A = await actorsInfo();
    for (const id of want) {
      const a = (A || []).find((x) => x.id === id);
      check(`${TAG} ${enc}：亚种外观 ${id} 已上场`, a && a.v && a.v.look === id.split('~')[1], a);
    }
    await c.shot(SZ + '_' + enc);
    await checkErrors(page, TAG + ' ' + enc);
  }

  /* ④ 画质低档：装饰不画 */
  await page.evaluate(() => window.__ts.restart({ enc: 'HA2', seed: 5, run: true, subs: { 0: 'wardenPuppet_tower', 1: 'stepLizard_scale' } }));
  await idle(page); await loaded(); await page.waitForTimeout(600);
  const draws = async (q) => page.evaluate(async (q) => { const g = window.__tsStage; g.setQuality(q); g.bench(3); await new Promise((r) => setTimeout(r, 200)); g.bench(3); return globalThis.__tsActorRenderer.stats().draws; }, q);
  const dHigh = await draws('high'), dLow = await draws('low'), dHigh2 = await draws('high');
  check(`${TAG} 低画质：装饰部件不画（绘制次数 高 ${dHigh} > 低 ${dLow}），切回高档恢复`, dLow < dHigh && dHigh2 === dHigh, { dHigh, dLow, dHigh2 });

  /* ④b 外观强度档 2（强化亚种）：演员 'stalker~night^2' 能载、档 2、比档 1 大，装饰里有头顶光环；低画质光环照画 */
  const t2 = await page.evaluate(async () => {
    const r = globalThis.__tsActorRenderer;
    const a1 = await r.loadActor('stalker~night', { ref: 'tierA' }), a2 = await r.loadActor('stalker~night^2', { ref: 'tierB' });
    a1.place({ x: 1200, y: 640, s: 1, face: -1, figH: 200 }); a2.place({ x: 1400, y: 640, s: 1, face: -1, figH: 200 });
    const o = { t1: a1.variant.tier, t2: a2.variant.tier, k1: a1.variant.k, k2: a2.variant.k };
    a1.destroy(); a2.destroy();
    return o;
  });
  check(`${TAG} 强度档 2：stalker~night^2 能载、更大`, t2 && t2.t2 === 2 && t2.t1 === 1 && t2.k2 > t2.k1, t2);

  /* ⑤ 灼烧附着贴合（亚种带装饰） */
  const bt = await page.evaluate(() => {
    const S = window.__ts.state(), e = S.enemies.find((x) => x.key === 'wardenPuppet_tower');
    if (!e) return null;
    const v = window.__tsStage.vfx; v.setUnit(e.id, { burn: 6 });
    window.__tsStage.kick && window.__tsStage.kick();
    const f = v.unitFx(e.id);
    return { id: e.id, burn: f && f.burn };
  });
  check(`${TAG} 灼烧附着：亚种（带装饰）拿到边缘火强度`, bt && bt.burn > 0.9, bt);
  await page.waitForTimeout(500);
  await c.shot(SZ + '_burn_on_variant');
  await checkErrors(page, TAG + ' 收尾');
  summary(TAG);
}
