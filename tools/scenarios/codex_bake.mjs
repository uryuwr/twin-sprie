/* 星录 · 敌人立像烘焙（UI 设计 + 前端 2026-11-21）：用游戏同一套骨骼演员渲染（全局舞台托管的演员渲染器 + 敌人变体 / 星蚀强化外观）给每个敌人拍一张静帧，
 * 存成 assets/codex/enemies/<敌人键>.webp，并写尺寸表 src/run/data/codex_enemy_art.js。星录界面只贴这些静态图：不加载演员、不起 rAF。
 * 运行（占一个浏览器槽位，约 1–2 分钟）：W=1600 H=900 node tools/run.mjs codex_bake        只烘缺的：ONLY_MISSING=1；指定：KEYS=stalker,ise_p2
 * 做法：进调试战斗（?enc=E1&powersave=1：省电 = 待机静止姿势），藏起场上的演员，逐个 loadActor(演员 id) 摆在 (800, 860)、按体型 figH、朝左（和战斗一致），
 *   请全局舞台 measureActor 在画这个演员时回调——回调时演员的 scratch 帧缓冲还绑着，从里面读一次 RGBA（预乘 → 还原），
 *   再加一圈和舞台描边同色系的靛色细描边（--indigo），toDataURL('image/webp', .9)。每个演员先按战斗尺寸（s 1）量自然尺寸，
 *   再放大到最长边约 340（s ≤ 3）重拍——贴图按 2–3 倍显示尺寸预缩，放大拍才清楚；尺寸表记 r = 图像素 / 战斗显示像素，界面据此排体型。
 *   scratch 是"部件合成之后、舞台整体着色之前"的那一层：区域换色 / 花纹 / 装饰 / 星蚀环都在，环境染色和轮廓光不在（星录底色是靛釉，不需要）。
 * 换了演员资产 / 新增敌人后重跑；test_codex 会列出缺图的敌人。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, watchConsole, open } from './battle_lib.mjs';
import { enemyBook } from '../../src/run/codex_enemies.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'assets', 'codex', 'enemies');
const MANI = path.join(ROOT, 'src', 'run', 'data', 'codex_enemy_art.js');

/** 要拍的全部立像：本种 / 亚种 / 星蚀强化亚种 / 首领各阶段（阶段二有换造型演员的拍 <键>_p2）。 */
function jobs() {
  const out = new Map();
  for (const e of enemyBook().entries) {
    for (const k of e.keys) out.set(k, { file: k, key: k, p2: false });
    for (const s of e.subs) { out.set(s.key, { file: s.key, key: s.key, p2: false }); if (s.strong) out.set(s.strong.key, { file: s.strong.key, key: s.strong.key, p2: false }); }
    for (const ph of e.phases || []) for (const a of ph.arts) {
      if (a.endsWith('_p2')) out.set(a, { file: a, key: a.slice(0, -3), p2: true });
      else out.set(a, { file: a, key: a, p2: false });
    }
  }
  return [...out.values()];
}

function readManifest() {
  try { const t = fs.readFileSync(MANI, 'utf8'); const m = t.match(/ENEMY_ART = Object\.freeze\(([\s\S]*)\);\s*$/); return m ? JSON.parse(m[1]) : {}; } catch (e) { return {}; }
}

export default async function (page, c) {
  watchConsole(page);
  fs.mkdirSync(OUT, { recursive: true });
  let list = jobs();
  const old = readManifest();
  if (process.env.KEYS) { const want = new Set(process.env.KEYS.split(',')); list = list.filter((j) => want.has(j.file)); }
  else if (process.env.ONLY_MISSING) list = list.filter((j) => !old[j.file] || !fs.existsSync(path.join(OUT, j.file + '.webp')));
  c.log(`[codex_bake] ${list.length} 张`);
  if (!list.length) return;
  await open(page, 'enc=E1&seed=1&powersave=1');
  await page.waitForFunction(() => window.__tsStage && window.__tsStage.stats().ready && globalThis.__tsActorRenderer, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const res = await page.evaluate(async (list) => {
    const r = globalThis.__tsActorRenderer, gs = window.__tsStage, gl = gs.gl;
    const cast = await import('/src/battle/stage/cast.js'), F = await import('/src/battle/stage/formation.js'), Lay = await import('/src/battle/layout.js');
    const indigo = getComputedStyle(document.documentElement).getPropertyValue('--indigo').trim() || 'rgb(29,34,69)';
    for (const a of r.actors) a.setVisible(false);
    const V = r.view, MAXD = 360, OUTW = 1.6, TARGET = 340, MAXS = 3;
    const out = {}, errs = [], skipped = [];
    const frame = () => new Promise((f) => requestAnimationFrame(() => f()));
    for (const j of list) {
      const id = j.p2 ? cast.ENEMY_ACTORS_P2[j.key] : cast.ENEMY_ACTORS[j.key];
      if (!id) { if (j.p2) skipped.push(j.file); else errs.push(j.file + '：没有演员'); continue; }   // 阶段二不换造型的首领（伊瑟、苍翼）：界面退回阶段一立像
      let a = null;
      try { a = await r.loadActor(id, { ref: 'cxbake' }); } catch (e) { errs.push(j.file + '：加载失败 ' + e.message); continue; }
      const cls = (F.lookOf(j.key) || { cls: 'M' }).cls, figH = Lay.ECLS[cls].figH;
      const shoot = async (s) => {
        a.place({ x: 800, y: 860, s, face: -1, figH });
        a.setVisible(true);
        await frame(); await frame();
        return new Promise((done) => {
          let n = 0;
          const ask = () => gs.measureActor(a, (box) => {
            if (!box) { if (++n < 6) { ask(); gs.kick(); } else done(null); return; }
            const vp = gl.getParameter(gl.VIEWPORT), H = vp[3];
            const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0, buf = new Uint8Array(w * h * 4);
            gl.readPixels(x0, H - y1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            done({ x0, y0, w, h, buf });
          });
          ask(); r.redraw(); gs.kick();
          setTimeout(() => done(null), 4000);
        });
      };
      // 先按战斗尺寸（s 1）量出"自然尺寸"，再按 TARGET 放大重拍：演员贴图按约 2–3 倍显示尺寸预缩，放大拍才有真细节（坑 CX9）；
      // 界面按自然尺寸算缩放（r = 图像素 / 自然像素），体型差照旧
      const nat = await shoot(1);
      if (!nat) { a.destroy(); errs.push(j.file + '：没量到'); continue; }
      const S2 = Math.max(1, Math.min(MAXS, TARGET / Math.max(nat.w, nat.h)));
      const got = S2 > 1.02 ? await shoot(S2) : nat;
      const foot = { x: 0, y: 0 };
      const hasFoot = a.getAnchor && a.getAnchor('foot', foot);
      a.destroy();
      if (!got) { errs.push(j.file + '：没量到'); continue; }
      // scratch（GL 左下原点、预乘 α）→ 画布（左上原点、非预乘）
      const src = document.createElement('canvas'); src.width = got.w; src.height = got.h;
      const sx = src.getContext('2d'), img = sx.createImageData(got.w, got.h);
      for (let y = 0; y < got.h; y++) for (let x = 0; x < got.w; x++) {
        const s = ((got.h - 1 - y) * got.w + x) * 4, d = (y * got.w + x) * 4, al = got.buf[s + 3];
        img.data[d + 3] = al;
        if (al) { img.data[d] = Math.min(255, Math.round(got.buf[s] * 255 / al)); img.data[d + 1] = Math.min(255, Math.round(got.buf[s + 1] * 255 / al)); img.data[d + 2] = Math.min(255, Math.round(got.buf[s + 2] * 255 / al)); }
      }
      sx.putImageData(img, 0, 0);
      // 描边：剪影染靛色，8 个方向各偏 OUTW 画一遍，再盖原图（舞台的"统一深靛描边"同一个意思）
      const pad = 3, k = Math.min(1, MAXD / Math.max(got.w + pad * 2, got.h + pad * 2));
      const sil = document.createElement('canvas'); sil.width = got.w; sil.height = got.h;
      const sc = sil.getContext('2d'); sc.drawImage(src, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = indigo; sc.fillRect(0, 0, got.w, got.h);
      const big = document.createElement('canvas'); big.width = got.w + pad * 2; big.height = got.h + pad * 2;
      const bc = big.getContext('2d');
      for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2; bc.drawImage(sil, pad + Math.cos(t) * OUTW, pad + Math.sin(t) * OUTW); }
      bc.drawImage(src, pad, pad);
      const W = Math.max(1, Math.round(big.width * k)), Hh = Math.max(1, Math.round(big.height * k));
      const fin = document.createElement('canvas'); fin.width = W; fin.height = Hh;
      const fc = fin.getContext('2d'); fc.imageSmoothingQuality = 'high'; fc.drawImage(big, 0, 0, W, Hh);
      // 脚底在图里的横向位置（0..1）：设计坐标 → 设备像素 → 裁切框
      const fdx = hasFoot ? (foot.x - V.rx) * V.pk : 800;
      const fx = Math.max(0, Math.min(1, (fdx - got.x0 + pad) / big.width));
      const rr = (got.w / nat.w) * k;   // 图像素 / 战斗显示像素
      out[j.file] = { url: fin.toDataURL('image/webp', 0.9), w: W, h: Hh, fx: Math.round(fx * 1000) / 1000, r: Math.round(rr * 1000) / 1000, cls };
      await frame();
    }
    return { out, errs, skipped };
  }, list);
  const mani = Object.assign({}, old);
  for (const [f, o] of Object.entries(res.out)) {
    fs.writeFileSync(path.join(OUT, f + '.webp'), Buffer.from(o.url.split(',')[1], 'base64'));
    mani[f] = { w: o.w, h: o.h, fx: o.fx, r: o.r, cls: o.cls };
  }
  const keys = Object.keys(mani).sort();
  const body = '{\n' + keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(mani[k])}`).join(',\n') + '\n}';
  fs.writeFileSync(MANI, `/* 星录敌人立像的尺寸表（生成文件：W=1600 H=900 node tools/run.mjs codex_bake；不要手改）。
 * 键 = 敌人键（首领阶段二换造型的为 <键>_p2）；w / h = webp 像素（按最长边约 340 放大 / 缩小拍的）；r = 图像素 / 战斗显示像素（1600×900 下），
 * 界面用 w / r 还原"战斗里多大"来排体型；fx = 脚底在图里的横向位置（0..1）；cls = 战斗体型（S / M / L / B）。图在 assets/codex/enemies/<键>.webp。 */
export const ENEMY_ART = Object.freeze(${body});
`);
  check(`烘焙 ${Object.keys(res.out).length} 张 + 阶段二沿用阶段一 ${res.skipped.length} 张 = ${list.length}`, Object.keys(res.out).length + res.skipped.length === list.length, res.errs);
  c.log('[codex_bake] 阶段二沿用阶段一立像：', res.skipped.join(' '));
  c.log('[codex_bake] 写入', OUT, MANI);
}
