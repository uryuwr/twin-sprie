// 程序合成事件插画（内容 / 美术接入岗 2026-11-22）：配置表 tools/event_compose/config.mjs + 页内渲染库 tools/event_compose/lib.js。
// 用法（工程根目录；经 tools/slot.mjs 槽位锁开一个无头 Chromium，全部事件串行渲染，跑完即关）：
//   node tools/event_compose.mjs [事件 id…]            → work/event_compose/out/<key>.webp（1040×880，与 events_bake 成品同规格）
//   node tools/event_compose.mjs --sample [id…]        → 另外生成样本页 doc/twin-spire/art/事件插画合成_v1/（index.html + img/）
//   node tools/event_compose.mjs --assets [id…]        → 另外写进 assets/events/cmp_<key>.webp（制作人确认后接入用）
// 前置：程序底图 work/event_compose/bg/*.png 由 `W=1600 H=900 node tools/run.mjs event_compose_bg` 从游戏全局舞台采集（只需采一次，换了场景着色器再采）。
// 素材全部是已验收的生图（doc/twin-spire/art/ 下的原图）+ 程序画的地台 / 光 / 粒子；构图见配置表每条的 comp。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = path.resolve(ROOT, '..');
const OUT = path.join(ROOT, 'work', 'event_compose', 'out');
const SAMPLE = path.join(HTML, 'doc', 'twin-spire', 'art', '事件插画合成_v1');
const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--'))), want = args.filter((a) => !a.startsWith('--')).map(Number);
const { EVENTS, BG, C } = await import(pathToFileURL(path.join(ROOT, 'tools', 'event_compose', 'config.mjs')).href);
const list = EVENTS.filter((e) => !want.length || want.includes(e.id));
fs.mkdirSync(OUT, { recursive: true });

const PAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'bg_palette.json'), 'utf8'));
const tokens = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'tokens.css'), 'utf8');
const tok = (n) => { const m = tokens.match(new RegExp(n.replace(/-/g, '\\-') + '\\s*:\\s*([^;]+);')); if (!m) throw new Error('tokens.css 里没有 ' + n); return m[1].trim(); };
const COL = { porc: PAL.global['白瓷'], domeLow: PAL.global['穹顶母版低'], rim: PAL.global['边缘光'], ink: tok('--indigo') };

// 函数（自定义 draw）序列化成源码，页内还原
const ser = (o) => JSON.stringify(o, (k, v) => (typeof v === 'function' ? { __fn: v.toString() } : v));

const { acquireSlot, chromeExe } = await import(pathToFileURL(path.join(ROOT, 'tools', 'slot.mjs')).href);
const { chromium } = await import('playwright-core');
await acquireSlot();
const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const MIME = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.js': 'text/javascript' };
await page.route('http://compose.local/**', (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>compose</title><script src="/lib.js"></script>' });
  if (u.pathname === '/lib.js') return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'tools', 'event_compose', 'lib.js')) });
  const f = path.resolve(u.searchParams.get('p') || '');
  if (!f.startsWith(HTML) || !fs.existsSync(f)) { console.log('缺文件', f); return route.fulfill({ status: 404, body: '' }); }
  return route.fulfill({ contentType: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(f) });
});
await page.goto('http://compose.local/');
await page.waitForFunction(() => !!window.EC);
await page.evaluate((c) => { window.EC_C = c; }, C);   // 配置表的常用色（draw 函数序列化后没有闭包，经 H.C 取）

const t0 = Date.now(), done = [];
for (const e of list) {
  const r = await page.evaluate(async ({ s, COL }) => {
    const cfg = JSON.parse(s, (k, v) => (v && typeof v === 'object' && v.__fn ? (0, eval)('(' + v.__fn + ')') : v));
    try { return { b64: await window.EC.render(cfg, COL) }; } catch (err) { return { err: String(err && err.stack || err) }; }
  }, { s: ser({ layers: e.layers, shadow: e.shadow, fxBlend: e.fxBlend }), COL });
  if (r.err) { console.log(`✘ ${e.id} ${e.title}：${r.err}`); continue; }
  const buf = Buffer.from(r.b64, 'base64');
  fs.writeFileSync(path.join(OUT, e.key + '.webp'), buf);
  if (flags.has('--assets')) fs.writeFileSync(path.join(ROOT, 'assets', 'events', 'cmp_' + e.key + '.webp'), buf);
  { const pv = await page.evaluate(({ b64, p }) => window.EC.preview(b64, p, [40, 120, 620, 525]), { b64: r.b64, p: path.join(BG, `page${e.act}.png`) }); fs.mkdirSync(path.join(OUT, 'preview'), { recursive: true }); fs.writeFileSync(path.join(OUT, 'preview', e.key + '.jpg'), Buffer.from(pv, 'base64')); }   // 自检：铺在事件页底色上
  console.log(`合成 ${e.id} ${e.title} → ${e.key}.webp ${(buf.length / 1024).toFixed(0)} KB`);
  done.push(e);
}

if (flags.has('--sheet')) {   // 自检拼图 work/event_compose/out/sheet.jpg
  const items = done.map((e) => ({ p: path.join(OUT, 'preview', e.key + '.jpg'), label: e.id + ' ' + e.title }));
  fs.writeFileSync(path.join(OUT, 'sheet.jpg'), Buffer.from(await page.evaluate(({ items }) => window.EC.sheet(items, 4, 400), { items }), 'base64'));
  console.log('拼图', path.join(OUT, 'sheet.jpg'));
}
if (flags.has('--sample')) {
  const IMG = path.join(SAMPLE, 'img');
  fs.mkdirSync(IMG, { recursive: true });
  const th = async (p, w, h, crop, q, fmt) => Buffer.from(await page.evaluate(({ p, w, h, crop, q, fmt }) => window.EC.thumb(p, w, h, crop, q, fmt), { p, w, h, crop, q, fmt }), 'base64');
  // 各幕事件页的真实底色（隙光帷幕，取事件主视觉所在的左侧一块）
  for (const a of [1, 2, 3, 4]) fs.writeFileSync(path.join(IMG, `page${a}.jpg`), await th(path.join(BG, `page${a}.png`), 520, 440, [40, 120, 620, 525], 0.85, 'image/jpeg'));
  for (const e of done) {
    fs.copyFileSync(path.join(OUT, e.key + '.webp'), path.join(IMG, `cmp_${e.key}.webp`));
    fs.writeFileSync(path.join(IMG, `fb_${e.id}.webp`), await th(path.join(ROOT, 'assets', 'events', e.fallback + '.webp'), 520, 440));
    for (const [i, o] of (e.others || []).entries()) fs.writeFileSync(path.join(IMG, `ot_${e.id}_${i}.webp`), await th(o.p, 360, 440));
  }
  writeSample(EVENTS.filter((e) => fs.existsSync(path.join(IMG, `cmp_${e.key}.webp`))));
  console.log('样本页', path.join(SAMPLE, 'index.html'));
}
console.log(`完成 ${done.length} / ${list.length}，${((Date.now() - t0) / 1000).toFixed(1)}s`);
await browser.close();
process.exit(done.length === list.length ? 0 : 1);

function writeSample(evs) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const V = { good: ['可直接用', 'ok'], fair: ['能用，有拼接感', 'mid'], poor: ['效果差，建议生图', 'bad'] };
  const rows = evs.map((e) => {
    const v = V[e.verdict] || ['待看', 'mid'];
    const others = (e.others || []).map((o, i) => `<figure><div class="pic pic-o" style="background-image:url(img/page${e.act}.jpg)"><img src="img/ot_${e.id}_${i}.webp" alt=""></div><figcaption>${esc(o.label)}</figcaption></figure>`).join('') || '<figure><div class="pic pic-none">该事件没有其他已有的图</div><figcaption>—</figcaption></figure>';
    return `<section class="ev" id="e${e.id}">
  <header><h2><span class="act">${['', '第一幕', '第二幕', '第三幕', '终幕'][e.act]}</span>${e.id} ${esc(e.title)}</h2><span class="tag ${v[1]}">${v[0]}</span></header>
  <p class="comp"><b>构图</b>${esc(e.comp)}</p>
  <div class="row">
    <figure><div class="pic" style="background-image:url(img/page${e.act}.jpg)"><img src="img/fb_${e.id}.webp" alt=""></div><figcaption>现在的兜底：${esc(e.fallbackLabel)}</figcaption></figure>
    <figure class="main"><div class="pic" style="background-image:url(img/page${e.act}.jpg)"><img src="img/cmp_${e.key}.webp" alt=""></div><figcaption>程序合成（cmp_${e.key}）</figcaption></figure>
    ${others}
  </div>
  <p class="src"><b>素材</b>${esc(e.srcNote)}</p>
  ${e.note ? `<p class="note"><b>自评</b>${esc(e.note)}</p>` : ''}
</section>`;
  }).join('\n');
  const cnt = (k) => evs.filter((e) => e.verdict === k).length;
  const nav = evs.map((e) => `<a href="#e${e.id}" class="${(V[e.verdict] || ['', 'mid'])[1]}">${e.id}</a>`).join('');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>事件插画 · 程序合成 v1 样本</title>
<style>
:root{--bg:#141832;--panel:#1d2244;--ink:#e9ebf4;--dim:#a6abc6;--gold:#d8b878;--ok:#7fc8a0;--mid:#d8b878;--bad:#e07a6a}
*{box-sizing:border-box}html{scrollbar-width:none}html::-webkit-scrollbar{display:none}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 "Microsoft YaHei","PingFang SC",sans-serif}
.top{position:sticky;top:0;z-index:5;background:rgba(20,24,50,.96);padding:12px 24px;border-bottom:1px solid #2c3260}
.top h1{margin:0 0 4px;font-size:18px}.top p{margin:0;color:var(--dim);font-size:13px}
.nav{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.nav a{padding:2px 8px;border-radius:10px;background:#262c58;color:var(--ink);text-decoration:none;font-size:12px;border-left:3px solid var(--mid)}
.nav a.ok{border-color:var(--ok)}.nav a.bad{border-color:var(--bad)}
main{padding:16px 24px 60px;max-width:1700px}
.ev{background:var(--panel);border-radius:10px;padding:14px 18px;margin:0 0 18px}
.ev header{display:flex;align-items:center;gap:12px}.ev h2{margin:0;font-size:16px}.act{color:var(--gold);margin-right:8px;font-weight:400}
.tag{font-size:12px;padding:1px 8px;border-radius:9px;background:#2a3060}.tag.ok{color:var(--ok)}.tag.mid{color:var(--mid)}.tag.bad{color:var(--bad)}
.comp,.src,.note{margin:6px 0;color:var(--dim)}.comp b,.src b,.note b{color:var(--ink);margin-right:8px;font-weight:600}.note{color:#e6d6b0}
.row{display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap}
figure{margin:0}figcaption{font-size:12px;color:var(--dim);margin-top:4px}
.pic{width:416px;height:352px;background-size:cover;background-position:center;border-radius:6px;display:flex;align-items:center;justify-content:center;overflow:hidden}
.main .pic{box-shadow:0 0 0 2px var(--gold)}
.pic img{width:100%;height:100%;object-fit:contain}
.pic-o{width:288px}.pic-none{width:200px;background:#232850;color:var(--dim);font-size:12px}
</style></head><body>
<div class="top"><h1>事件插画 · 程序合成 v1（${evs.length} 个事件）</h1>
<p>每行三列：现在游戏里的兜底图 ｜ <b style="color:var(--gold)">程序合成图（金框）</b> ｜ 该事件其他已有的图。底色是该幕事件页的真实背景（隙光帷幕截图）。自评：可直接用 ${cnt('good')} ／ 能用但有拼接感 ${cnt('fair')} ／ 建议生图 ${cnt('poor')}。审美由制作人定；确认后合成图替换兜底，不满意的继续走生图（生图节点清单「事件插画补缺」）。</p>
<div class="nav">${nav}</div></div>
<main>
${rows}
</main></body></html>`;
  fs.writeFileSync(path.join(SAMPLE, 'index.html'), html);
}
