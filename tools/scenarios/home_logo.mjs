/* 游戏名「星途」+ 主菜单 Logo（UI 美术 2026-11-21；草图 doc/twin-spire/ui/星途Logo_v1/）
 * 运行：node tools/run.mjs home_logo（默认 1280×720）；W=1600 H=900 node tools/run.mjs home_logo
 * 查：标签页标题 = 星途；主菜单 Logo 是 aria-label="星途" 的 SVG；页面上看不到旧名（twin / spire / 代号 / 双人爬塔）；
 *     标题区不压菜单项、不压"全屏游玩"、不出舞台；入场播完后没有在跑的动画（静止零动画帧）；三个方案（ts.home.logo = a / b / c）都能渲染。
 * 截图：work/shots/home_logo_<方案>.png；LOGO_BG=1 时另拍一张去掉标题区的主菜单底图 home_logo_bg.png。
 * 草图实拍：LOGO_SKETCH=<目录>（建议 W=1600 H=900）时把 a / b / c / 旧版（注入旧 twin ✦ spire 标题）四张主菜单存成 <目录>/home_<a|b|c|old>.jpg。 */
import { check, summary } from './battle_lib.mjs';
import { strandSVG } from '../../src/menu/title_logo.js';

const SK = process.env.LOGO_SKETCH || '';
async function sketchShot(page, name) {
  if (!SK) return;
  const f = SK.replace(/[\\/]+$/, '') + '/home_' + name + '.jpg';
  await page.screenshot({ path: f, type: 'jpeg', quality: 86 });
  console.log('sketch', f);
}
// 改名前的标题（twin ✦ spire + 代号小签），只给草图页做"旧版"对照
const OLD_CSS = '.hv-title.old{top:62px;width:460px}.old .o-logo{display:flex;align-items:center;gap:12px;font:600 60px/1.2 var(--font-num);letter-spacing:.04em;color:var(--porcelain-hi)}' +
  '.old .o-tw{position:relative;width:40px;height:40px;flex:none}.old .o-tw i{position:absolute;top:4px;width:32px;height:32px;clip-path:polygon(50% 0,57% 43%,100% 50%,57% 57%,50% 100%,43% 57%,0 50%,43% 43%)}' +
  '.old .o-tw .s1{left:-2px;background:var(--c-p1)}.old .o-tw .s2{left:10px;background:var(--c-p2);opacity:.92}.old .hv-strand{margin-top:14px}.old .hv-sub{margin-top:16px;display:flex;align-items:baseline;gap:12px}' +
  '.old .hv-sub small{font:400 15px/1 var(--font-ui);letter-spacing:0;padding:4px 8px;border-radius:var(--radius-s);background:var(--surf-on-dark);color:var(--text-on-indigo-dim)}';

async function boot(page, v) {
  await page.evaluate((x) => { if (x) localStorage.setItem('ts.home.logo', x); else localStorage.removeItem('ts.home.logo'); }, v);
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  await page.waitForFunction(() => window.__run && window.__run.screen() === 'title' && document.querySelector('.hv-title .lg'), null, { timeout: 15000 });
  await page.waitForTimeout(1800);   // 入场约 1.1 秒
}

export default async function (page, c) {
  const TAG = 'home_logo';
  await boot(page, null);
  const r = await page.evaluate(() => {
    const R = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const hit = (p, q) => p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
    const t = document.querySelector('.hv-title'), lg = t && t.querySelector('svg.lg'), fs = document.querySelector('.hv-fs'), pg = document.querySelector('.hv-page');
    const T = R(t), P = R(pg), items = [...document.querySelectorAll('.hv-item')].map(R);
    // 标题区的实际墨迹：Logo / 星丝 / 副标题三块的并集（.hv-title 盒子本身留宽）
    const parts = [...t.children].map(R), ink = parts.reduce((a, p) => ({ l: Math.min(a.l, p.l), t: Math.min(a.t, p.t), r: Math.max(a.r, p.r), b: Math.max(a.b, p.b) }));
    const txt = document.body.innerText;
    return {
      title: document.title, label: lg && lg.getAttribute('aria-label'), v: lg && [...lg.classList].find((k) => /^lg-v-/.test(k)),
      sub: (t.querySelector('.hv-sub') || {}).textContent,
      old: /twin|spire|代号|双人爬塔/i.test(txt) || /twin|spire|代号/i.test(t.innerHTML.replace(/class="[^"]*"|id="[^"]*"|url\(#[^)]*\)/g, '')),
      overItems: items.some((p) => hit(p, T)), overFs: !!(fs && hit(R(fs), T)), out: !(ink.l >= P.l && ink.r <= P.r && ink.t >= P.t && ink.b <= P.b),
      gap: Math.round(Math.min(...items.map((p) => p.t)) - ink.b), scale: P.r - P.l > 0 ? 1600 / (P.r - P.l) : 1,
      running: document.getAnimations().filter((a) => a.playState === 'running' && !(a.effect && a.effect.getTiming && a.effect.getTiming().iterations === Infinity)).length,
      infinite: document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getTiming && a.effect.getTiming().iterations === Infinity).map((a) => a.effect.target && a.effect.target.className && String(a.effect.target.className.baseVal != null ? a.effect.target.className.baseVal : a.effect.target.className)),
    };
  });
  check(`${TAG} 标签页标题 = 星途`, r.title === '星途', r.title);
  check(`${TAG} 主菜单 Logo = SVG「星途」（缺省方案 b）`, r.label === '星途' && r.v === 'lg-v-b', [r.label, r.v]);
  check(`${TAG} 副标题 = 双人合作 · 爬塔卡牌（没有"代号"小签）`, r.sub === '双人合作 · 爬塔卡牌', r.sub);
  check(`${TAG} 主菜单上看不到旧名（twin / spire / 代号 / 双人爬塔）`, !r.old);
  check(`${TAG} 标题区不压菜单项、不压"全屏游玩"、不出舞台`, !r.overItems && !r.overFs && !r.out, r);
  check(`${TAG} 标题区底边离菜单首项 ≥ 8 设计像素`, r.gap * r.scale >= 8, Math.round(r.gap * r.scale));
  check(`${TAG} 入场播完后没有在跑的一次性动画`, r.running === 0, r.running);
  check(`${TAG} 主页没有无限循环的 CSS / WAAPI 动画`, r.infinite.length === 0, r.infinite);
  await c.shot('b');
  await sketchShot(page, 'b');
  for (const v of ['a', 'c']) {
    await boot(page, v);
    const q = await page.evaluate(() => {
      const t = document.querySelector('.hv-title'), lg = t.querySelector('svg.lg'), items = [...document.querySelectorAll('.hv-item')].map((e) => e.getBoundingClientRect().top);
      return { v: lg && [...lg.classList].find((k) => /^lg-v-/.test(k)), label: lg && lg.getAttribute('aria-label'), bottom: Math.max(...[...t.children].map((e) => e.getBoundingClientRect().bottom)), top0: Math.min(...items) };
    });
    check(`${TAG} 方案 ${v} 能渲染且不压菜单`, q.v === 'lg-v-' + v && q.label === '星途' && q.bottom < q.top0, q);
    await c.shot(v);
    await sketchShot(page, v);
  }
  if (SK) {
    await page.evaluate(([css, sd]) => {
      const t = document.querySelector('.hv-title'), st = document.createElement('style');
      st.textContent = css; document.head.appendChild(st);
      t.classList.add('old');
      t.innerHTML = '<div class="o-logo">twin<span class="o-tw"><i class="s1"></i><i class="s2"></i></span>spire</div>' + sd + '<div class="hv-sub">双人合作 · 爬塔卡牌<small>代号</small></div>';
    }, [OLD_CSS, strandSVG(360)]);
    await page.waitForTimeout(200);
    await sketchShot(page, 'old');
  }
  if (process.env.LOGO_BG === '1') {
    await page.evaluate(() => { document.querySelector('.hv-title').style.visibility = 'hidden'; });
    await c.shot('bg');
  }
  await page.evaluate(() => localStorage.removeItem('ts.home.logo'));
  summary(TAG);
}
