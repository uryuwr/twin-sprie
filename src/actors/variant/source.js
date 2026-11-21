/* 敌人变体 · 加载源包装（技术美术 · 敌人变体 v1，2026-11-21）。
 *   variantSource(inner, { palette, raw, doc })
 *     inner   内层加载源（游戏里 = procSource(browserSource)：程序演员现画、生图演员按 URL 取）
 *     raw     能取原始文件的加载源（有 blob(id, file)；遮罩图要按"不预乘"解码，否则眼睛通道会把 RGB 乘掉）；缺省 = inner
 *     palette src/render/palette_data.js 的 PALETTE（颜色只从这里解析；src/actors 不 import src/render，由调用方传入）
 *     looks   临时外观表（小样调参用，先于 LOOKS 查）
 * 演员 id：
 *   'stalker'        基础种：rig 原样 + 遮罩（有规格的才有）→ 只吃个体微差
 *   'stalker~night'  亚种外观：基础 rig + 装饰部件（deco0…，现画）+ 遮罩 + 外观参数（LOOKS['stalker~night']）
 * 遮罩：生图演员读离线生成的 assets/actors/<基础>/mask_body.png（tools/variant_masks.mjs）+ mask_meta.js 的区域统计；
 *       程序演员没有离线图，加载时对现画的身体纹理跑同一个 regionMask（一次，按基础 id 缓存）。
 * 同一个基础的身体纹理在各亚种之间共用（按"基础 / 文件"缓存同一个位图对象 → 同一张 GPU 纹理）。
 * variant(id, rig, tpl)：模板建好后由渲染器调一次，返回 tpl.var（compile.js 的模板级参数 + 规格）；帧里不调。
 */
import { SPECS, LOOKS, NO_LOOK, specOf } from './specs.js';
import { MASK_META } from './mask_meta.js';
import { regionMask } from './mask.js';
import { compileLook, resolveColor, hashSeed, amplifyLook } from './compile.js';
import { DECO_KINDS, decoRect, paintDeco } from './deco.js';

export const MASK_FILE = 'mask_body.png';
/** 演员 id → [基础, 外观名 | null, 强度档]：'stalker' / 'stalker~night'（档 1）/ 'stalker~night^2' / 'stalker^2'（本种的档 2）。 */
const splitId = (id) => {
  let t = String(id), tier = 0;
  const k = t.indexOf('^');
  if (k > 0) { tier = +t.slice(k + 1) || 0; t = t.slice(0, k); }
  const i = t.indexOf('~');
  return i < 0 ? [t, null, tier] : [t.slice(0, i), t.slice(i + 1), tier || 1];
};
export const tierOf = (id) => splitId(id)[2];
/** 这个演员 id 是不是亚种外观（带 '~'）。 */
export const isVariantId = (id) => String(id).indexOf('~') > 0;
/** 基础演员 id。 */
export const baseActorOf = (id) => splitId(id)[0];
/** 某个基础演员有没有变体规格（有才做遮罩 / 个体微差的区域换色；没有的只做体型与节奏微差）。 */
export const hasVariantSpec = (base) => !!(SPECS[base] || MASK_META[base]);

function mkCanvas(w, h, doc) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (!d) return null;
  const c = d.createElement('canvas'); c.width = w; c.height = h; return c;
}
/** 让出主线程（性能 2026-11-21）：现算遮罩 / 现画装饰各落在单独的宏任务里；node（没有 window）里直接往下走。 */
const yieldTask = () => (typeof window === 'undefined' ? undefined
  : globalThis.scheduler && typeof globalThis.scheduler.yield === 'function' ? globalThis.scheduler.yield() : new Promise((res) => setTimeout(res, 0)));
async function toBitmap(cv) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(cv, { premultiplyAlpha: 'premultiply' });
  return cv;
}

export function variantSource(inner, opts = {}) {
  const palette = opts.palette || null, raw = opts.raw && typeof opts.raw.blob === 'function' ? opts.raw : inner, doc = opts.doc || null;
  const shared = new Map();      // 基础 / 文件 → Promise<位图>（各亚种共用）
  const masks = new Map();       // 基础 → Promise<{ img, stats }>
  const decoPlan = new Map();    // 亚种 id → [{ name, d, w, h }]
  let paintOk = null;            // 能不能现画装饰（node 里没有画布：亚种照样有换色 / 体型，只是不加装饰部件）
  const canPaint = () => { if (paintOk === null) { try { const c = mkCanvas(2, 2, doc); paintOk = !!(c && c.getContext && c.getContext('2d')); } catch (e) { paintOk = false; } } return paintOk; };
  // 外观：opts.looks（小样的临时外观）→ LOOKS；带强度档（^2）的在档 1 外观（本种 = 空外观）上放大（amplifyLook）
  const lookOf = (id) => {
    const [base, look, tier] = splitId(id);
    const key = look ? base + '~' + look : null;
    const L1 = key ? (opts.looks && opts.looks[key]) || LOOKS[key] || null : NO_LOOK;
    if (!L1) return null;
    return tier >= 2 ? amplifyLook(L1, tier, specOf(base)) : L1;
  };

  const baseImage = (base, file) => {
    const k = base + '/' + file;
    if (!shared.has(k)) shared.set(k, Promise.resolve(inner.image(base, file)));
    return shared.get(k);
  };

  /** 基础的遮罩：离线图（不预乘解码）或对现画纹理现算。 */
  function maskOf(base) {
    if (!masks.has(base)) {
      masks.set(base, (async () => {
        if (MASK_META[base]) {   // 生图演员：离线遮罩（区域统计在 mask_meta.js，读不到图也照样有统计 → 换色仍按整张图算主色）
          let img = null;
          if (typeof raw.blob === 'function' && typeof createImageBitmap === 'function') {
            const b = await raw.blob(base, MASK_FILE);
            img = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
          }
          return { img, stats: MASK_META[base].stats };
        }
        // 程序演员：现画的身体纹理 → 像素 → regionMask
        const body = await baseImage(base, 'body.png');
        await yieldTask();
        const w = body.width, h = body.height, cv = mkCanvas(w, h, doc);
        const x = cv && cv.getContext('2d', { willReadFrequently: true });
        if (!x) throw new Error('[variant] 画不了 ' + base + ' 的遮罩');
        x.clearRect(0, 0, w, h); x.drawImage(body, 0, 0);
        const px = x.getImageData(0, 0, w, h).data;
        await yieldTask();
        const m = regionMask(px, w, h, specOf(base).mask);
        return { img: { width: m.w, height: m.h, data: m.data, kind: 'mask' }, stats: m.stats };
      })());
    }
    return masks.get(base);
  }

  async function rig(id) {
    const [base, look, tier] = splitId(id);
    const r0 = await inner.rig(base);
    if (!look && !tier && !hasVariantSpec(base)) return r0;
    const r = JSON.parse(JSON.stringify(r0));
    r.id = id;
    const spec = specOf(base), L = look || tier ? lookOf(id) : null;
    if ((look || tier) && !L) throw new Error('[variant] 没有外观 ' + id + '（src/actors/variant/specs.js LOOKS）');
    r.variant = { base, look: look || null, tier, files: hasVariantSpec(base) ? [MASK_FILE] : [] };
    // 装饰部件：挂在身体部件上（自动权重网格 → 跟身体一起变形）
    const body = r.parts.find((p) => p.name === 'body') || r.parts[0];
    const plan = [];
    if (L && L.deco && canPaint()) L.deco.forEach((d, i) => {
      if (!DECO_KINDS[d.kind]) throw new Error('[variant] ' + id + ' 的装饰种类 ' + d.kind + ' 不认识');
      const rc = decoRect(d, body, spec.sock, 1);
      const name = 'deco' + i;
      r.parts.push({ name, bone: body.bone, x: rc.x, y: rc.y, w: rc.w, h: rc.h, z: body.z + (d.z < 0 ? -0.5 : 0.5) + i * 0.01, mesh: { cols: 3, rows: 3, auto: true }, deco: true, keepLow: !!d.keepLow });
      plan.push({ name, d, w: Math.max(8, Math.round(rc.w * r.scale)), h: Math.max(8, Math.round(rc.h * r.scale)), i });
    });
    decoPlan.set(id, plan);
    return r;
  }

  async function image(id, file) {
    const [base] = splitId(id);
    if (file === MASK_FILE) { const m = await maskOf(base); if (!m.img) throw new Error('[variant] 读不了遮罩 ' + base + '（没有 createImageBitmap / blob）'); return m.img; }
    const plan = decoPlan.get(id);
    const dp = plan && plan.find((q) => q.name + '.png' === file);
    if (dp) {
      await yieldTask();
      const cv = mkCanvas(dp.w, dp.h, doc);
      if (!cv) throw new Error('[variant] 画不了装饰 ' + id + '/' + file);
      const c = resolveColor(dp.d.color, palette) || [0.8, 0.82, 0.86], c2 = resolveColor(dp.d.color2, palette) || null;
      paintDeco(cv, dp.d, { c, c2 }, hashSeed(id, dp.i));
      return toBitmap(cv);
    }
    return baseImage(base, file);
  }

  /** 模板级变体参数（渲染器建好模板后调一次）。 */
  async function variant(id, rigObj, tpl) {
    const [base, look, tier] = splitId(id);
    if (!look && !tier && !hasVariantSpec(base)) return null;
    const spec = specOf(base);
    let stats = null;
    if (hasVariantSpec(base)) { try { stats = (await maskOf(base)).stats; } catch (e) { stats = null; } }
    const body = rigObj.parts.find((p) => p.name === 'body') || rigObj.parts[0];
    const L = look || tier ? lookOf(id) || NO_LOOK : NO_LOOK;
    return { id, base, look: look || null, tier, spec, stats, look0: L, compiled: compileLook(L, { stats, palette, aspect: body.w / body.h, spec }) };
  }

  return {
    kind: 'variant+' + (inner.kind || 'base'),
    rig, image, variant,
    blob: raw.blob ? (id, f) => raw.blob(baseActorOf(id), f) : undefined,
    /** 小样调参用：按新外观重编（不重载纹理；装饰变了要重载模板）。 */
    recompile(id, look, stats, aspect) { return compileLook(look, { stats, palette, aspect, spec: specOf(baseActorOf(id)) }); },
    maskOf,
  };
}
