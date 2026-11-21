/* 资源加载源（A 运行时岗）：rig.json + 部件 PNG → ImageBitmap（预乘 alpha）。规格 §2.1、§6。
 *   urlSource(base)      游戏 / Vite：fetch(base + id + '/rig.json')、fetch(base + id + '/' + 文件)
 *   globalSource(data)   演示页（file://）：window.TS_ACTOR_DATA[id] = { rig, tex: { 文件名: dataURL } }（tools/bundle_actors.mjs 生成）
 * 纹理一律 createImageBitmap(blob, { premultiplyAlpha: 'premultiply' })（ImageBitmap 不吃 UNPACK_PREMULTIPLY_ALPHA，mesh_rig.js 的说明）。
 * alphaThumb：网格部件剔除全透明格子用的缩略 alpha（≤ 128px，只在加载时读一次）。
 */
import { ASSET_ROOT, GLOBALS } from './contracts.js';

/** Blob → 预乘 alpha 的位图；没有 createImageBitmap 的环境退回 <img>（此时由 UNPACK_PREMULTIPLY 预乘）。 */
export async function decodeBlob(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

/** data: URL → Blob（不走 fetch：file:// 页面里也可靠）。 */
export function dataUrlToBlob(u) {
  const i = u.indexOf(',');
  if (u.slice(0, 5) !== 'data:' || i < 0) throw new Error('不是 data: URL');
  const meta = u.slice(5, i), body = u.slice(i + 1);
  const type = meta.split(';')[0] || 'application/octet-stream';
  if (!/;base64/.test(meta)) return new Blob([decodeURIComponent(body)], { type });
  const bin = atob(body), arr = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
  return new Blob([arr], { type });
}

async function fetchOk(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('[actors] 读不到 ' + url + '（HTTP ' + r.status + '）');
  return r;
}

/** 游戏用：按 URL 取（缺省 '/assets/actors/'，Vite 开发服务器下 = 工程根的 assets/actors/）。 */
export function urlSource(base = '/' + ASSET_ROOT) {
  const b = base.endsWith('/') ? base : base + '/';
  const get = fetchOk;
  return {
    kind: 'url', base: b,
    async rig(id) { return (await get(b + id + '/rig.json')).json(); },
    async image(id, file) { return decodeBlob(await (await get(b + id + '/' + file)).blob()); },
    /** 原始文件（不解码；敌人变体的遮罩要按"不预乘"解码，见 src/actors/variant/source.js）。 */
    async blob(id, file) { return (await get(b + id + '/' + file)).blob(); },
  };
}

/** 演示页用：读 window.TS_ACTOR_DATA（或传入的同结构对象）。 */
export function globalSource(data) {
  const D = () => data || globalThis[GLOBALS.data] || {};
  return {
    kind: 'global',
    async rig(id) {
      const d = D()[id];
      if (!d || !d.rig) throw new Error('[actors] ' + GLOBALS.data + ' 里没有演员 ' + id + '（node tools/bundle_actors.mjs 重新生成）');
      return d.rig;
    },
    async image(id, file) {
      const d = D()[id], u = d && d.tex && d.tex[file];
      if (!u) throw new Error('[actors] ' + GLOBALS.data + '[' + id + '] 里没有图 ' + file);
      return decodeBlob(dataUrlToBlob(u));
    },
    async blob(id, file) {
      const d = D()[id], u = d && d.tex && d.tex[file];
      if (!u) throw new Error('[actors] ' + GLOBALS.data + '[' + id + '] 里没有图 ' + file);
      return dataUrlToBlob(u);
    },
  };
}

/**
 * 构建产物用：按"工程内路径 → 实际 URL"的表取（Vite 的 import.meta.glob（assets/actors 下每个演员目录的 json + png，query '?url'、eager）
 * 的结果；开发时 URL 就是原路径，构建后是带哈希的产物路径、自动带上部署基础路径）。表里没有的文件按读不到处理（表情图缺了回常态脸）。
 * @param {Record<string,string>} urls  键 = prefix + id + '/' + 文件名
 * @param {string} [prefix]            缺省 '/assets/actors/'
 */
export function mapSource(urls, prefix = '/' + ASSET_ROOT) {
  const p = prefix.endsWith('/') ? prefix : prefix + '/';
  const look = (id, f) => {
    const u = urls && urls[p + id + '/' + f];
    if (!u) throw new Error('[actors] 资源表里没有 ' + p + id + '/' + f);
    return u;
  };
  return {
    kind: 'map', base: p,
    async rig(id) { return (await fetchOk(look(id, 'rig.json'))).json(); },
    async image(id, file) { return decodeBlob(await (await fetchOk(look(id, file))).blob()); },
    async blob(id, file) { return (await fetchOk(look(id, file))).blob(); },
  };
}

/** 缺省加载源：页面有 TS_ACTOR_DATA 用它，否则按 URL。 */
export function defaultSource() {
  return globalThis[GLOBALS.data] ? globalSource() : urlSource();
}

/**
 * 读一张图的缩略 alpha（长边 ≤ max），给 mesh_rig.cellsFromAlpha 用；读不到（没有画布 / 被污染）返回 null（网格不剔格子，照样能画）。
 */
const thumbs = typeof WeakMap === 'function' ? new WeakMap() : null;   // 同一张图只读一次（亚种 / 强化档共用本种的位图，性能 2026-11-21）
export function alphaThumb(img, max = 128) {
  const c = thumbs && img && typeof img === 'object' ? thumbs.get(img) : null;
  if (c && c.has(max)) return c.get(max);
  const t = alphaThumbRead(img, max);
  if (thumbs && img && typeof img === 'object') { const m = c || new Map(); m.set(max, t); if (!c) thumbs.set(img, m); }
  return t;
}
function alphaThumbRead(img, max) {
  try {
    const iw = img.width || img.naturalWidth || 0, ih = img.height || img.naturalHeight || 0;
    if (!iw || !ih) return null;
    const k = Math.min(1, max / Math.max(iw, ih)), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    let cv = null;
    if (typeof OffscreenCanvas === 'function') cv = new OffscreenCanvas(w, h);
    else if (typeof document !== 'undefined' && document.createElement) { cv = document.createElement('canvas'); cv.width = w; cv.height = h; }
    if (!cv) return null;
    const x = cv.getContext('2d', { willReadFrequently: true });
    if (!x) return null;
    x.clearRect(0, 0, w, h);
    x.drawImage(img, 0, 0, w, h);
    return { w, h, data: x.getImageData(0, 0, w, h).data };
  } catch (e) { return null; }
}
