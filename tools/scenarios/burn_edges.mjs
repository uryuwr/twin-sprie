/* 灼烧附着 · 边缘自检（战斗视觉岗 2026-11-21；vfx_edges 同口径，严格线 2/255）
 * 运行：node tools/run.mjs burn_edges（一个浏览器，约 1–2 分钟；W=1600 H=900 再跑一次）
 * 做法（借 codex_bake 的摆法）：进调试战斗（?enc=E1&powersave=1），藏起场上演员，逐个 loadActor(全部敌人演员：本种 / 亚种 / 首领阶段二) 摆在 (800, 860)，
 *   vfx.setUnit(ref, { burn: 6 })（边缘火最高档 + 刚点燃的 ignite），请全局舞台 probeActor 在画它时把同一套整体着色单独画进透明 FBO 读回：
 *   ① 着色矩形四边一圈（1 设备像素）的 α 必须 ≤ 2/255 —— 火 / 剪影 / 描边被矩形切出直边就过不了（"矩形火焰""矩形边"）；
 *   ② 火只能长在实心剪影上：火像素（带附着 − 不带附着 α > 2/255）往下 fireH、左右 6 px 之内必须有实心剪影（scratch α ≥ 0.4），
 *      半透明的门扇 / 帷幕 / 光晕上冒出的火（读成矩形火焰 / 一团火）过不了。
 * 产出：work/shots/burn_edges_<演员>.png（重点演员的带火裁切，叠在战斗带中间调上）、work/burn_edges/report.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, open, checkErrors, summary } from './battle_lib.mjs';
import { ENEMY_ACTORS, ENEMY_ACTORS_P2 } from '../../src/battle/stage/cast.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUTD = path.join(ROOT, 'work', 'burn_edges');
const SHOTS = path.join(ROOT, 'work', 'shots');
const FOCUS = ['hengSun', 'hengMoon', 'hengUnion', 'abyssVeil', 'veilMote', 'qiandeng', 'qiandeng2'];

export default async function (page, c) {
  watchConsole(page);
  fs.mkdirSync(OUTD, { recursive: true });
  const SZ = `${page.viewportSize().width}x${page.viewportSize().height}`;
  await open(page, 'enc=E1&seed=1&powersave=1');
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready && globalThis.__tsActorRenderer, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  const roster = new Map();
  for (const [key, id] of [...Object.entries(ENEMY_ACTORS), ...Object.entries(ENEMY_ACTORS_P2)]) {
    if (id && !roster.has(id)) roster.set(id, key);
  }
  const ids = process.env.ONLY ? [...new Set(process.env.ONLY.split(',').map((s) => s.trim()))] : [...roster.keys()];
  for (const id of ids) if (!roster.has(id)) throw new Error(`burn_edges: 未登记的演员 ${id}`);
  const jobs = ids.map((id) => [id, roster.get(id)]);
  const res = await page.evaluate(async ({ FOCUS, jobs }) => {
    const r = globalThis.__tsActorRenderer, gs = window.__tsStage, vfx = gs.vfx;
    const F = await import('/src/battle/stage/formation.js'), Lay = await import('/src/battle/layout.js');
    for (const a of r.actors) a.setVisible(false);
    const frame = () => new Promise((f) => requestAnimationFrame(() => f()));
    const probe = (a) => new Promise((done) => { gs.probeActor(a, (p) => done(p)); r.redraw(); gs.kick(); setTimeout(() => done(null), 4000); });
    const out = [], crops = {};
    for (const [id, key] of jobs) {
      let a = null;
      try { a = await r.loadActor(id, { ref: 'burnprobe' }); } catch (e) { out.push({ id, key, err: '加载失败 ' + e.message }); continue; }
      const cls = (F.lookOf(key.split('~')[0]) || F.lookOf(key) || { cls: 'M' }).cls, figH = Lay.ECLS[cls].figH;
      a.place({ x: 800, y: 860, s: 1, face: -1, figH });
      a.setVisible(true);
      vfx.setUnit('burnprobe', null); await frame();
      vfx.setUnit('burnprobe', { burn: 6 });   // burn 6 = 边缘火最高档；从 0 升上来 → ignite = 1（刚点燃最高的火舌）
      await frame(); await frame();
      const p = await probe(a);
      vfx.setUnit('burnprobe', null);
      if (!p) { out.push({ id, key, err: '没量到' }); a.destroy(); continue; }
      const { w, h, kp } = p, A = (b, x, y) => b[(y * w + x) * 4 + 3];   // y 自下而上
      // ① 四边一圈
      let border = 0, bAt = null;
      for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const v = A(p.on, x, y); if (v > border) { border = v; bAt = [x, y]; } }
      for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const v = A(p.on, x, y); if (v > border) { border = v; bAt = [x, y]; } }
      // ② 火要贴实心剪影：实心掩码的积分图，窗口 [x ± sx] × [y − fireH − 2, y + 2]（自下而上：往下 = y 减小）
      const I = new Uint32Array((w + 1) * (h + 1));
      for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += A(p.sil, x, y) >= 102 ? 1 : 0; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
      const sum = (xa, ya, xb, yb) => { xa = Math.max(0, xa); ya = Math.max(0, ya); xb = Math.min(w - 1, xb); yb = Math.min(h - 1, yb); if (xb < xa || yb < ya) return 0; return I[(yb + 1) * (w + 1) + xb + 1] - I[ya * (w + 1) + xb + 1] - I[(yb + 1) * (w + 1) + xa] + I[ya * (w + 1) + xa]; };
      const sx = Math.ceil(6 * kp) + 2, up = Math.ceil(p.fireH) + 2;
      let firePx = 0, stray = 0, sb = null;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = A(p.on, x, y) - A(p.off, x, y);
        if (d <= 2) continue;
        firePx++;
        if (sum(x - sx, y - up, x + sx, y + 2) > 0) continue;
        stray++;
        const yy = h - 1 - y;   // 换成自上而下
        if (!sb) sb = [x, yy, x, yy]; else { sb[0] = Math.min(sb[0], x); sb[1] = Math.min(sb[1], yy); sb[2] = Math.max(sb[2], x); sb[3] = Math.max(sb[3], yy); }
      }
      out.push({ id, key, cls, rect: p.rect, fireH: Math.round(p.fireH), burn: p.burn, ignite: Math.round(p.ignite * 100) / 100, border, bAt, firePx, stray, strayBox: sb });
      if (FOCUS.includes(id)) {
        // 裁切图：带火着色叠在战斗带中间调上（预乘 over），左右并排"不带火 | 带火"
        const cv = document.createElement('canvas'); cv.width = w * 2 + 8; cv.height = h;
        const cx = cv.getContext('2d'), img = cx.createImageData(cv.width, h), bg = [178, 186, 204];
        for (let y = 0; y < h; y++) for (let x = 0; x < cv.width; x++) {
          const d = (y * cv.width + x) * 4; const side = x < w ? 0 : x >= w + 8 ? 1 : -1;
          let rgb = bg;
          if (side >= 0) { const xs = side ? x - w - 8 : x, s = ((h - 1 - y) * w + xs) * 4, b = side ? p.on : p.off, al = b[s + 3] / 255; rgb = [b[s] + bg[0] * (1 - al), b[s + 1] + bg[1] * (1 - al), b[s + 2] + bg[2] * (1 - al)]; }
          img.data[d] = rgb[0]; img.data[d + 1] = rgb[1]; img.data[d + 2] = rgb[2]; img.data[d + 3] = 255;
        }
        cx.putImageData(img, 0, 0);
        crops[id] = cv.toDataURL('image/png');
      }
      a.destroy();
      await frame();
    }
    return { out, crops };
  }, { FOCUS, jobs });
  for (const [id, url] of Object.entries(res.crops)) {
    const f = path.join(SHOTS, `burn_edges_${SZ}_${id}.png`);
    fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
    c.log('shot', f);
  }
  fs.writeFileSync(path.join(OUTD, `report_${SZ}${process.env.ONLY ? '_subset' : ''}.json`), JSON.stringify(res.out, null, 1));
  const errs = res.out.filter((o) => o.err), bad1 = res.out.filter((o) => !o.err && o.border > 2), bad2 = res.out.filter((o) => !o.err && o.stray > 0);
  for (const o of res.out) if (!o.err && (o.border > 2 || o.stray > 0 || FOCUS.includes(o.id))) c.log(`  ${o.id}（${o.key}）rect ${o.rect} fireH ${o.fireH} 火 ${o.firePx}px 四边 α ${o.border}${o.bAt ? '@' + o.bAt : ''} 离剪影的火 ${o.stray}px ${o.strayBox ? '框 ' + o.strayBox : ''}`);
  const measured = new Set(res.out.filter((o) => !o.err).map((o) => o.id));
  const missing = ids.filter((id) => !measured.has(id));
  check(`${SZ} 灼烧：${measured.size}/${ids.length} 个敌人演员都量到`, ids.length > 0 && !missing.length && !errs.length, { missing, errs });
  check(`${SZ} 灼烧：着色矩形四边一圈 α ≤ 2/255（无矩形切边）`, bad1.length === 0, bad1.map((o) => `${o.id}:${o.border}`));
  check(`${SZ} 灼烧：火只长在实心剪影上（半透明件不冒火，无矩形火焰）`, bad2.length === 0, bad2.map((o) => `${o.id}:${o.stray}`));
  check(`${SZ} 灼烧：每个演员都真的有火`, res.out.filter((o) => !o.err && o.firePx < 50).length === 0, res.out.filter((o) => !o.err && o.firePx < 50).map((o) => `${o.id}:${o.firePx}`));
  await checkErrors(page, `${SZ} burn_edges`);
  summary('burn_edges');
}
