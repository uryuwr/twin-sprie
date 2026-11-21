/* 随包字体的启动加载（UI 视觉系统 v2）：主动请求四个常用字面，记录耗时到 window.__fonts，最多等 ms（缺省 3000）。
 * 不阻塞首帧（font-display: swap），只让 __ready 晚一点到，测试截图不会拍到回退字体。node 里没有 document.fonts 时直接返回。 */
const FACES = ['400 17px "TS Sans"', '500 17px "TS Sans"', '600 24px "TS Serif"', '600 20px "TS Num"'];

export function loadFonts(doc, ms = 3000) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const fonts = doc && doc.fonts;
  if (!fonts || typeof fonts.load !== 'function') return Promise.resolve(null);
  const all = Promise.all(FACES.map((f) => fonts.load(f, '字0'))).then((r) => {
    const info = { ms: Math.round(performance.now() - t0), faces: r.map((x) => x.length), ok: r.every((x) => x.length > 0) };
    if (typeof window !== 'undefined') window.__fonts = info;
    return info;
  }).catch((e) => { if (typeof window !== 'undefined') (window.__errors || []).push('字体加载失败: ' + ((e && e.message) || e)); return null; });
  return Promise.race([all, new Promise((r) => setTimeout(() => r(null), ms))]);
}
