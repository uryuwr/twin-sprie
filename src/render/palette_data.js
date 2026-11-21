/* 生成文件，勿手改：node tools/sync_render_palette.mjs（来源 tools/bg_palette.json + assets/backgrounds/backgrounds.json）。
 * 一致性由 src/render/test/render.test.mjs 核对（改了 JSON 忘了重跑生成就会失败）。 */
export const PALETTE = Object.freeze({
 "version": "主基调 v1.1 · 2026-11-20",
 "global": {
  "deep": "#2c3160",
  "core": "#fff6e4",
  "main": "#fff3de",
  "rim": "#f8f0dc",
  "thread": "#efe9d6",
  "gold": "#d6ccaa",
  "porc": "#eceef3",
  "edge": "#4f566f"
 },
 "acts": {
  "1": {
   "name": "第一幕 · 翠澜星",
   "palKey": "1",
   "pal": {
    "skyTop": "#7cb9d6",
    "skyLow": "#d8d1c3",
    "locFog": "#849a9a",
    "loc": "#7c9991",
    "ground": "#85a89a",
    "groundDark": "#728395",
    "hand": "#5f8192",
    "fog": "#9ba8a9",
    "main": "#f7f0e1",
    "shadow": "#4b5687",
    "plat": "#829b9b",
    "platWrap": "#7e8a79",
    "accent": "#a28c7f"
   },
   "fold": {
    "bleed": 0.7,
    "innerTint": "#4b5687",
    "wallAlpha": 0.25,
    "threadAlpha": 0.35
   },
   "runtime": {
    "lightAlpha": 0.1,
    "handDark": 0.28,
    "fogAlpha": 0.2
   },
   "fogColor": "#82968f"
  },
  "2": {
   "name": "第二幕 · 城邦星（B 暖砂岩）",
   "palKey": "2b",
   "pal": {
    "skyTop": "#696b89",
    "skyLow": "#b1958a",
    "locFog": "#a1938f",
    "loc": "#a8918a",
    "ground": "#b29c93",
    "groundDark": "#7e7a89",
    "hand": "#57586e",
    "fog": "#aa9e9b",
    "main": "#f8edd7",
    "shadow": "#374067",
    "plat": "#9c918c",
    "platWrap": "#9b8178",
    "accent": "#f3e7d1"
   },
   "fold": {
    "bleed": 0.5,
    "innerTint": "#374067",
    "wallAlpha": 0.4,
    "threadAlpha": 0.32
   },
   "runtime": {
    "lightAlpha": 0.12,
    "handDark": 0.22,
    "fogAlpha": 0.2
   },
   "fogColor": "#a3908d"
  },
  "3": {
   "name": "第三幕 · 冰洋星（B 点状生物荧光）",
   "palKey": "3b",
   "pal": {
    "skyTop": "#36425d",
    "skyLow": "#536672",
    "locFog": "#859399",
    "loc": "#7b8f95",
    "ground": "#8aa5ac",
    "groundDark": "#667482",
    "hand": "#40495e",
    "fog": "#8d9ba1",
    "main": "#eeebe3",
    "shadow": "#2a2f49",
    "plat": "#8499a2",
    "platWrap": "#99a2a6",
    "accent": "#8ab1c3"
   },
   "fold": {
    "bleed": 0.25,
    "innerTint": "#2a2f49",
    "wallAlpha": 0.55,
    "threadAlpha": 0.28
   },
   "runtime": {
    "lightAlpha": 0.14,
    "handDark": 0.12,
    "fogAlpha": 0.18
   },
   "fogColor": "#7a8e93"
  },
  "4": {
   "name": "终幕 · 织星者核心",
   "palKey": "4",
   "pal": {
    "skyTop": "#23263f",
    "skyLow": "#3f425e",
    "locFog": "#9d99a7",
    "loc": "#908c9f",
    "ground": "#a39eb1",
    "groundDark": "#75758a",
    "hand": "#393a4f",
    "fog": "#a19fab",
    "main": "#f7f0e1",
    "shadow": "#202340",
    "plat": "#96959f",
    "platWrap": "#9fa0a6",
    "accent": "#d6ccaa"
   },
   "fold": {
    "bleed": 0,
    "innerTint": "#202340",
    "wallAlpha": 0.5,
    "threadAlpha": 0.22
   },
   "runtime": {
    "lightAlpha": 0.14,
    "handDark": 0.1,
    "fogAlpha": 0.18
   },
   "fogColor": "#8b8798"
  }
 }
});
