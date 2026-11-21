/* 敌人变体（技术美术 · 敌人变体 v1，2026-11-21）：纯程序的体型、分区换色、花纹、装饰与个体微差。
 * 说明：D:\workspace\html\doc\twin-spire\dev\敌人变体_落地_v1.md；设计：doc/twin-spire/design/敌人变体与亚种_v1.md。
 *   specs.js   每个基础演员的遮罩规则 / 装饰挂点 / 体型骨骼映射；亚种外观表 LOOKS；个体微差幅度 JITTER
 *   mask.js    区域遮罩（Lab k-means + 规则贴标签 + 软分配）；离线工具 tools/variant_masks.mjs 与程序演员的加载时现算共用
 *   pattern.js 花纹图集（启动时烘一次，全页共用）
 *   compile.js 外观 → 着色器参数；种子 → 个体微差（分层错开）；体型 → 骨骼缩放
 *   deco.js    程序装饰（Canvas 2D 现画的小部件）
 *   source.js  加载源包装（'stalker~night' 这类 id）
 */
export { SPECS, LOOKS, NO_LOOK, JITTER, TIERS, GENERIC_SPEC, specOf } from './specs.js';
export { regionMask, maskCoverage, REGIONS, REGION_NAMES, rgbToYiq, yiqToRgb } from './mask.js';
export { bakePatternTex, PATTERN_KINDS, PATTERN_NAMES } from './pattern.js';
export { compileLook, jitterOf, instanceUniforms, shapeScales, hashSeed, resolveColor, paletteSwatches, NO_JITTER, amplifyLook } from './compile.js';
export { DECO_KINDS, decoRect, paintDeco } from './deco.js';
export { variantSource, isVariantId, baseActorOf, hasVariantSpec, MASK_FILE, tierOf } from './source.js';
export { MASK_META } from './mask_meta.js';
