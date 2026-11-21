/* 事件插画（第一幕 15 张 + 第二幕 6 张，制作人验收 2026-11-21；第三幕 6 张 2026-11-22；tools/events_bake.mjs 按显示尺寸 × 2 烘焙：环境染色 + 左上轮廓光 + 深靛影晕 + 接触阴影）。
 * 事件页左侧主视觉 520×440（设计像素）；开局"坠毁的星舟"页另有 380×200 横幅。没有插画的事件回落到程序徽记（icons.js 图标）。 */
// 静态写全（Vite 只认字面量路径）
const URLS = {
  windBeast: new URL('../../../assets/events/windBeast.webp', import.meta.url).href,
  sporeRing: new URL('../../../assets/events/sporeRing.webp', import.meta.url).href,
  twinMoonTide: new URL('../../../assets/events/twinMoonTide.webp', import.meta.url).href,
  meteorCrater: new URL('../../../assets/events/meteorCrater.webp', import.meta.url).href,
  lifePod: new URL('../../../assets/events/lifePod.webp', import.meta.url).href,
  echoCave: new URL('../../../assets/events/echoCave.webp', import.meta.url).href,
  brokenBridge: new URL('../../../assets/events/brokenBridge.webp', import.meta.url).href,
  skyEye: new URL('../../../assets/events/skyEye.webp', import.meta.url).href,
  behemothCore: new URL('../../../assets/events/behemothCore.webp', import.meta.url).href,
  tokenExchange: new URL('../../../assets/events/tokenExchange.webp', import.meta.url).href,
  vendorBot: new URL('../../../assets/events/vendorBot.webp', import.meta.url).href,
  lostChild: new URL('../../../assets/events/lostChild.webp', import.meta.url).href,
  chubiGlitch: new URL('../../../assets/events/chubiGlitch.webp', import.meta.url).href,
  ambush: new URL('../../../assets/events/ambush.webp', import.meta.url).href,
  crashedShip: new URL('../../../assets/events/crashedShip.webp', import.meta.url).href,
  crashedShipBanner: new URL('../../../assets/events/crashedShip_banner.webp', import.meta.url).href,
  // 第二幕（第二幕技术美术 2026-11-21：art/第二幕_v1/a2_event_*.png，同一烘焙）
  lanternRiddle: new URL('../../../assets/events/lanternRiddle.webp', import.meta.url).href,
  oldDepot: new URL('../../../assets/events/oldDepot.webp', import.meta.url).href,
  balanceCourt: new URL('../../../assets/events/balanceCourt.webp', import.meta.url).href,
  twinTowers: new URL('../../../assets/events/twinTowers.webp', import.meta.url).href,
  dawnRecruit: new URL('../../../assets/events/dawnRecruit.webp', import.meta.url).href,
  emberRain: new URL('../../../assets/events/emberRain.webp', import.meta.url).href,
  // 第三幕（第三幕技术美术接入 2026-11-22：art/第三幕_v1/a3_event_*.png，同一烘焙）
  iceLight: new URL('../../../assets/events/iceLight.webp', import.meta.url).href,
  frozenPod: new URL('../../../assets/events/frozenPod.webp', import.meta.url).href,
  caveDinner: new URL('../../../assets/events/caveDinner.webp', import.meta.url).href,
  darkFishing: new URL('../../../assets/events/darkFishing.webp', import.meta.url).href,
  vegaRecording: new URL('../../../assets/events/vegaRecording.webp', import.meta.url).href,
  lanDive: new URL('../../../assets/events/lanDive.webp', import.meta.url).href,
  // 终幕（终幕技术美术接入 2026-11-22：art/终幕_v1/a4_event_*.png，同一烘焙；星径终点 / 遗赠库 / 最后一夜也当剧情插画）
  pathEnd: new URL('../../../assets/events/pathEnd.webp', import.meta.url).href,
  legacyVault: new URL('../../../assets/events/legacyVault.webp', import.meta.url).href,
  lastNight: new URL('../../../assets/events/lastNight.webp', import.meta.url).href,
  mirror: new URL('../../../assets/events/mirror.webp', import.meta.url).href,
};
/** 事件 id（src/run/events.js）→ 插画键。 */
export const EVENT_ART_KEY = Object.freeze({ 1: 'windBeast', 2: 'sporeRing', 3: 'brokenBridge', 5: 'skyEye', 6: 'behemothCore', 7: 'tokenExchange', 8: 'vendorBot', 9: 'twinMoonTide', 10: 'lostChild', 11: 'meteorCrater', 12: 'lifePod', 13: 'echoCave', 14: 'chubiGlitch', 20: 'ambush',
  // 第二幕（src/run/events_act2.js）：201 长暮祭的灯谜 / 203 铜衣客的传说（旧仓）/ 204 天秤法庭 / 206 拂晓会的招募 / 207 双塔滑索 / 210 灯烬雨
  201: 'lanternRiddle', 203: 'oldDepot', 204: 'balanceCourt', 206: 'dawnRecruit', 207: 'twinTowers', 210: 'emberRain',
  // 第三幕（src/run/events_act3.js）：301 冰下的光 / 302 冰封的星舟舱 / 304 灯窟的晚餐 / 305 暗海垂钓 / 307 维迦的录音 / 309 澜的潜冰
  301: 'iceLight', 302: 'frozenPod', 304: 'caveDinner', 305: 'darkFishing', 307: 'vegaRecording', 309: 'lanDive',
  // 终幕（src/run/events_act4.js）：401 维迦的信（信压在星径终点的物资上）/ 404 织星者的镜子 / 409 没送出的礼物（遗赠库）/ 410 最后的星辉（最后一夜）
  401: 'pathEnd', 404: 'mirror', 409: 'legacyVault', 410: 'lastNight' });
export function eventArt(id) { const k = EVENT_ART_KEY[id]; return k ? URLS[k] : null; }
export const CRASHED_SHIP_BANNER = URLS.crashedShipBanner;
