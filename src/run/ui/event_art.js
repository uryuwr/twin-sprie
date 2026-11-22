/* 事件插画（第一幕 15 张 + 第二幕 6 张，制作人验收 2026-11-21；第三幕 6 张 2026-11-22；tools/events_bake.mjs 按显示尺寸 × 2 烘焙：环境染色 + 左上轮廓光 + 深靛影晕 + 接触阴影）。
 * 事件页左侧主视觉 520×440（设计像素）；开局"坠毁的星舟"页另有 380×200 横幅。没有专属生图的事件用程序合成插画（EVENT_ART_COMPOSED，2026-11-22），合成也不够的借图兜底（EVENT_ART_FALLBACK，待生图）；camp_event.js 的程序徽记只是最后一道保险。 */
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
  // 程序合成（内容 / 美术接入岗 2026-11-22，制作人"按推荐先落地"）：tools/event_compose.mjs --assets（配置 tools/event_compose/config.mjs；已验收生图抠件 + 程序场景地台 + 统一光）
  cmp_eclipseRift: new URL('../../../assets/events/cmp_eclipseRift.webp', import.meta.url).href,
  cmp_oldCampfire: new URL('../../../assets/events/cmp_oldCampfire.webp', import.meta.url).href,
  cmp_sorenPuppet: new URL('../../../assets/events/cmp_sorenPuppet.webp', import.meta.url).href,
  cmp_nightBarter: new URL('../../../assets/events/cmp_nightBarter.webp', import.meta.url).href,
  cmp_dryRiverWreck: new URL('../../../assets/events/cmp_dryRiverWreck.webp', import.meta.url).href,
  cmp_priestBlessing: new URL('../../../assets/events/cmp_priestBlessing.webp', import.meta.url).href,
  cmp_lostMaster: new URL('../../../assets/events/cmp_lostMaster.webp', import.meta.url).href,
  cmp_dawnAmbush: new URL('../../../assets/events/cmp_dawnAmbush.webp', import.meta.url).href,
  cmp_starChart: new URL('../../../assets/events/cmp_starChart.webp', import.meta.url).href,
  cmp_iceTrader: new URL('../../../assets/events/cmp_iceTrader.webp', import.meta.url).href,
  cmp_iceCrack: new URL('../../../assets/events/cmp_iceCrack.webp', import.meta.url).href,
  cmp_kidsDrawings: new URL('../../../assets/events/cmp_kidsDrawings.webp', import.meta.url).href,
  cmp_anchorPort: new URL('../../../assets/events/cmp_anchorPort.webp', import.meta.url).href,
  cmp_iceAmbush: new URL('../../../assets/events/cmp_iceAmbush.webp', import.meta.url).href,
  cmp_favStar: new URL('../../../assets/events/cmp_favStar.webp', import.meta.url).href,
  cmp_threadEnd: new URL('../../../assets/events/cmp_threadEnd.webp', import.meta.url).href,
  cmp_echoChime: new URL('../../../assets/events/cmp_echoChime.webp', import.meta.url).href,
  cmp_echoLamp: new URL('../../../assets/events/cmp_echoLamp.webp', import.meta.url).href,
  cmp_echoShell: new URL('../../../assets/events/cmp_echoShell.webp', import.meta.url).href,
  cmp_soulMemory: new URL('../../../assets/events/cmp_soulMemory.webp', import.meta.url).href,
  cmp_echoOath: new URL('../../../assets/events/cmp_echoOath.webp', import.meta.url).href,
};
/** 事件 id（src/run/events.js）→ 插画键。 */
export const EVENT_ART_KEY = Object.freeze({ 1: 'windBeast', 2: 'sporeRing', 3: 'brokenBridge', 5: 'skyEye', 6: 'behemothCore', 7: 'tokenExchange', 8: 'vendorBot', 9: 'twinMoonTide', 10: 'lostChild', 11: 'meteorCrater', 12: 'lifePod', 13: 'echoCave', 14: 'chubiGlitch', 20: 'ambush',
  // 第二幕（src/run/events_act2.js）：201 长暮祭的灯谜 / 203 铜衣客的传说（旧仓）/ 204 天秤法庭 / 206 拂晓会的招募 / 207 双塔滑索 / 210 灯烬雨
  201: 'lanternRiddle', 203: 'oldDepot', 204: 'balanceCourt', 206: 'dawnRecruit', 207: 'twinTowers', 210: 'emberRain',
  // 第三幕（src/run/events_act3.js）：301 冰下的光 / 302 冰封的星舟舱 / 304 灯窟的晚餐 / 305 暗海垂钓 / 307 维迦的录音 / 309 澜的潜冰
  301: 'iceLight', 302: 'frozenPod', 304: 'caveDinner', 305: 'darkFishing', 307: 'vegaRecording', 309: 'lanDive',
  // 终幕（src/run/events_act4.js）：401 维迦的信（信压在星径终点的物资上）/ 404 织星者的镜子 / 409 没送出的礼物（遗赠库）/ 410 最后的星辉（最后一夜）
  401: 'pathEnd', 404: 'mirror', 409: 'legacyVault', 410: 'lastNight' });
/** 没有专属生图、用程序合成插画的事件 → cmp_ 键（2026-11-22 制作人确认先落地 21 张；构图与素材见 tools/event_compose/config.mjs）。专属图接入后把 id 移进 EVENT_ART_KEY、删掉这里那条和 cmp_ 文件。 */
export const EVENT_ART_COMPOSED = Object.freeze({
  15: 'cmp_eclipseRift',      // 蚀光裂隙
  31: 'cmp_oldCampfire',      // 前人的营火
  202: 'cmp_sorenPuppet',     // 索伦的机关偶
  205: 'cmp_nightBarter',     // 夜市以物易物
  208: 'cmp_dryRiverWreck',   // 干河床的机关残骸
  209: 'cmp_priestBlessing',  // 祭司的祝福
  211: 'cmp_lostMaster',      // 失踪的灯匠师傅
  220: 'cmp_dawnAmbush',      // 拂晓会伏击
  231: 'cmp_starChart',       // 铜衣客的星图残页
  303: 'cmp_iceTrader',       // 拾冰人的交换
  306: 'cmp_iceCrack',        // 冰裂
  310: 'cmp_kidsDrawings',    // 孩子们的画
  311: 'cmp_anchorPort',      // 锚-7 的维修口
  320: 'cmp_iceAmbush',       // 冰下伏击
  402: 'cmp_favStar',         // 你们最喜欢哪颗星
  403: 'cmp_threadEnd',       // 线的另一头
  405: 'cmp_echoChime',       // 回响·风铃
  406: 'cmp_echoLamp',        // 回响·灯火
  407: 'cmp_echoShell',       // 回响·贝灯
  408: 'cmp_soulMemory',      // 星魂的记忆
  411: 'cmp_echoOath',        // 回响·誓约
});
/** 既没有专属图、合成效果也不够的事件 → 借风格相近的现有插画兜底；这些事件必须生图（生图节点清单「事件插画补缺」排第一）。 */
export const EVENT_ART_FALLBACK = Object.freeze({
  212: 'emberRain',        // 灯库失火，暮阶星灯火
  213: 'emberRain',        // 灯库失火（其他搭档 + 凛，一人出面）
  511: 'behemothCore', 512: 'caveDinner', 513: 'tokenExchange', 514: 'caveDinner',
  308: 'darkFishing',      // 冰魄的低语 ← 暗海垂钓（冰洞微光）；合成版冰魄只有程序光雾，效果差
});
/** 已用合成图、但生图效果会更好的事件（可选生图，制作人 2026-11-22 定）。 */
export const EVENT_ART_GEN_OPTIONAL = Object.freeze([31, 211, 310, 403]);
export const eventArtKey = (id) => EVENT_ART_KEY[id] || EVENT_ART_COMPOSED[id] || EVENT_ART_FALLBACK[id] || null;
/** 插画来源：art 专属生图 / composed 程序合成 / fallback 借图兜底（待生图）/ null 无图。 */
export const eventArtSource = (id) => (EVENT_ART_KEY[id] ? 'art' : EVENT_ART_COMPOSED[id] ? 'composed' : EVENT_ART_FALLBACK[id] ? 'fallback' : null);
export const eventArtIsFallback = (id) => eventArtSource(id) === 'fallback';
export const EVENT_ART_URLS = URLS;
export function eventArt(id) { const k = eventArtKey(id); return k ? URLS[k] || null : null; }
export const CRASHED_SHIP_BANNER = URLS.crashedShipBanner;
