/* cards 模块 · 程序卡图后台烘焙 Worker（技术美术 2026-11-21）。
 * 主线程（bake.js）启动时只画背景（WebGL）和首批卡图需要的东西，其余程序卡图交给这里：OffscreenCanvas 2D 画招式图形 / 程序插画 → convertToBlob(webp) → 把 Blob 发回主线程。
 * 主线程上几乎不花时间（只收 Blob、建 URL、插一条样式规则）；Worker 用完由主线程 terminate，不常驻。
 * 消息：{ t: 'init', bgs: {背景键: ImageBitmap}, rows, gcol, px } → { t: 'ready' }；{ t: 'job', j: {k, id, g, tier, bk} } → { t: 'done', k, blob, ms } / { t: 'fail', k, err }。 */
import { PAINT, setGlyphColors } from './glyphs.js';
import { setIllustRows } from './illust.js';
import { hash32, rng } from './seed.js';

let BGS = null, PX = 3;
self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.t === 'init') {
    BGS = m.bgs; PX = m.px || 3;
    setGlyphColors(m.gcol); setIllustRows(m.rows, m.names);
    self.postMessage({ t: 'ready' });
    return;
  }
  if (m.t !== 'job' || !BGS) return;
  const j = m.j, t0 = performance.now();
  try {
    const base = BGS[j.bk];
    const cv = new OffscreenCanvas(base.width, base.height), x = cv.getContext('2d');
    x.drawImage(base, 0, 0);
    x.setTransform(PX, 0, 0, PX, 0, 0);
    PAINT[j.g](x, rng(hash32(j.id + j.g)), j.tier);
    const blob = await cv.convertToBlob({ type: 'image/webp', quality: 0.9 });
    self.postMessage({ t: 'done', k: j.k, blob, ms: Math.round((performance.now() - t0) * 10) / 10 });
  } catch (err) {
    self.postMessage({ t: 'fail', k: j.k, err: String((err && err.message) || err) });
  }
};
