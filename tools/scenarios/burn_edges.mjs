/* 常驻附着（灼烧 / 易伤）· 边缘自检（战斗视觉岗 2026-11-21 建；2026-11-22 改口径：灼烧 v2 余烬热染 + 易伤 v2 冷紫内缘，都不出剪影）
 * 运行：node tools/run.mjs burn_edges（一个浏览器，约 2–3 分钟；W=1600 H=900 再跑一次；ONLY=id,id 只跑几只）
 * 做法（借 codex_bake 的摆法）：进调试战斗（?enc=E1&powersave=1），藏起场上演员，逐个 loadActor(全部敌人演员：本种 / 亚种 / 首领阶段二) 摆在 (800, 860)，
 *   分别挂 { burn: 6 }（最高档 + 刚点燃的 ignite）和 { vuln: 3 }，请全局舞台 probeActor 在画它时把同一套整体着色单独画进透明 FBO 读回：
 *   ① 着色矩形四边一圈（1 设备像素）的 α 必须 ≤ 2/255 —— 被矩形切出直边就过不了；
 *   ② 不出剪影：带附着比不带附着 α 多出来的像素（> 2/255），左右 / 上下 2 px 之内必须有实心剪影（scratch α ≥ 0.4）——
 *      旧口径允许火舌往上 fireH（整圈火盖住模型，坑_特效 VX42），新口径两种附着都只落在剪影内；半透明门扇 / 帷幕 / 光晕上也不许长东西；
 *   ③ 看得见：带 / 不带附着 RGB 差之和 > 30 的像素 ≥ 50（灼烧 = 橙红热染 + 内侧暖光，易伤 = 上半身冷紫内缘）。
 * 产出：work/shots/burn_edges_<尺寸>_<演员>_<附着>.png（重点演员，左右并排"不带 | 带"）、work/burn_edges/report_<尺寸>.json。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, open, checkErrors, summary } from './battle_lib.mjs';
import { ENEMY_ACTORS, ENEMY_ACTORS_P2 } from '../../src/battle/stage/cast.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUTD = path.join(ROOT, 'work', 'burn_edges');
const SHOTS = path.join(ROOT, 'work', 'shots');
const FOCUS = ['hengSun', 'hengUnion', 'abyssVeil', 'qiandeng2', 'vegaWeft', 'spore'];
const MODES = [['burn', { burn: 6 }], ['vuln', { vuln: 3 }]];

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
  const res = await page.evaluate(async ({ FOCUS, jobs, MODES }) => {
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
      for (const [mode, st] of MODES) {
        vfx.setUnit('burnprobe', null); await frame();
        vfx.setUnit('burnprobe', st);
        await frame(); await frame();
        const p = await probe(a);
        vfx.setUnit('burnprobe', null);
        if (!p) { out.push({ id, key, mode, err: '没量到' }); continue; }
        const { w, h, kp } = p, A = (b, x, y) => b[(y * w + x) * 4 + 3];   // y 自下而上
        // ① 四边一圈
        let border = 0, bAt = null;
        for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const v = A(p.on, x, y); if (v > border) { border = v; bAt = [x, y]; } }
        for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const v = A(p.on, x, y); if (v > border) { border = v; bAt = [x, y]; } }
        // ② 不出剪影：实心掩码的积分图，窗口 [x ± sx] × [y − up, y + 2]
        const I = new Uint32Array((w + 1) * (h + 1));
        for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += A(p.sil, x, y) >= 102 ? 1 : 0; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
        const sum = (xa, ya, xb, yb) => { xa = Math.max(0, xa); ya = Math.max(0, ya); xb = Math.min(w - 1, xb); yb = Math.min(h - 1, yb); if (xb < xa || yb < ya) return 0; return I[(yb + 1) * (w + 1) + xb + 1] - I[ya * (w + 1) + xb + 1] - I[(yb + 1) * (w + 1) + xa] + I[ya * (w + 1) + xa]; };
        const sx = 2, up = Math.ceil(p.fireH) + 2;
        let addPx = 0, stray = 0, sb = null, seen = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          if (Math.abs(p.on[o] - p.off[o]) + Math.abs(p.on[o + 1] - p.off[o + 1]) + Math.abs(p.on[o + 2] - p.off[o + 2]) > 30) seen++;
          const d = A(p.on, x, y) - A(p.off, x, y);
          if (d <= 2) continue;
          addPx++;
          if (sum(x - sx, y - up, x + sx, y + 2) > 0) continue;
          stray++;
          const yy = h - 1 - y;   // 换成自上而下
          if (!sb) sb = [x, yy, x, yy]; else { sb[0] = Math.min(sb[0], x); sb[1] = Math.min(sb[1], yy); sb[2] = Math.max(sb[2], x); sb[3] = Math.max(sb[3], yy); }
        }
        out.push({ id, key, cls, mode, rect: p.rect, border, bAt, addPx, stray, strayBox: sb, seen });
        if (FOCUS.includes(id)) {
          // 裁切图：叠在战斗带中间调上（预乘 over），左右并排"不带 | 带"
          const cv = document.createElement('canvas'); cv.width = w * 2 + 8; cv.height = h;
          const cx = cv.getContext('2d'), img = cx.createImageData(cv.width, h), bg = [178, 186, 204];
          for (let y = 0; y < h; y++) for (let x = 0; x < cv.width; x++) {
            const d = (y * cv.width + x) * 4; const side = x < w ? 0 : x >= w + 8 ? 1 : -1;
            let rgb = bg;
            if (side >= 0) { const xs = side ? x - w - 8 : x, s = ((h - 1 - y) * w + xs) * 4, b = side ? p.on : p.off, al = b[s + 3] / 255; rgb = [b[s] + bg[0] * (1 - al), b[s + 1] + bg[1] * (1 - al), b[s + 2] + bg[2] * (1 - al)]; }
            img.data[d] = rgb[0]; img.data[d + 1] = rgb[1]; img.data[d + 2] = rgb[2]; img.data[d + 3] = 255;
          }
          cx.putImageData(img, 0, 0);
          crops[id + '_' + mode] = cv.toDataURL('image/png');
        }
      }
      a.destroy();
      await frame();
    }
    return { out, crops };
  }, { FOCUS, jobs, MODES });
  for (const [id, url] of Object.entries(res.crops)) {
    const f = path.join(SHOTS, `burn_edges_${SZ}_${id}.png`);
    fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
    c.log('shot', f);
  }
  fs.writeFileSync(path.join(OUTD, `report_${SZ}${process.env.ONLY ? '_subset' : ''}.json`), JSON.stringify(res.out, null, 1));
  const ok = res.out.filter((o) => !o.err), errs = res.out.filter((o) => o.err);
  const bad1 = ok.filter((o) => o.border > 2), bad2 = ok.filter((o) => o.stray > 0), bad3 = ok.filter((o) => o.seen < 50);
  for (const o of ok) if (o.border > 2 || o.stray > 0 || o.seen < 50) c.log(`  ${o.id}（${o.key}）${o.mode} rect ${o.rect} 可见 ${o.seen}px 四边 α ${o.border}${o.bAt ? '@' + o.bAt : ''} 出剪影 ${o.stray}px ${o.strayBox ? '框 ' + o.strayBox : ''}`);
  const measured = new Set(ok.map((o) => o.id));
  const missing = ids.filter((id) => !measured.has(id));
  const tag = (o) => `${o.id}/${o.mode}`;
  check(`${SZ} 常驻附着：${measured.size}/${ids.length} 个敌人演员都量到（灼烧 + 易伤）`, ids.length > 0 && !missing.length && !errs.length, { missing, errs });
  check(`${SZ} 常驻附着：着色矩形四边一圈 α ≤ 2/255（无矩形切边）`, bad1.length === 0, bad1.map((o) => `${tag(o)}:${o.border}`));
  check(`${SZ} 常驻附着：不出剪影（灼烧不再整圈冒火、易伤只在内缘；半透明件上不长东西）`, bad2.length === 0, bad2.map((o) => `${tag(o)}:${o.stray}`));
  check(`${SZ} 常驻附着：每个演员的灼烧 / 易伤都看得见（≥ 50 个像素变色）`, bad3.length === 0, bad3.map((o) => `${tag(o)}:${o.seen}`));
  await checkErrors(page, `${SZ} burn_edges`);
  summary('burn_edges');
}
