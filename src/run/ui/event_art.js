/* 事件插画（第一幕 15 张 + 第二幕 6 张，制作人验收 2026-11-21；第三幕 6 张 2026-11-22；tools/events_bake.mjs 按显示尺寸 × 2 烘焙：环境染色 + 左上轮廓光 + 深靛影晕 + 接触阴影）。
 * 事件页左侧主视觉 520×440（设计像素）；开局"坠毁的星舟"页另有 380×200 横幅。还没生专属插画的事件走 EVENT_ART_FALLBACK 借风格相近的现成主体（2026-11-22 起每个事件都有图）；camp_event.js 的程序徽记只是最后一道保险。 */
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
  // 兜底（内容 / 美术接入岗 2026-11-22）：借同幕已验收的敌人 / NPC 生图主体，tools/events_bake.mjs 同一烘焙（FB 表）；专属图待生成，见 doc/twin-spire/art/生图节点清单.md「事件插画补缺」
  fb_wardenPuppet: new URL('../../../assets/events/fb_wardenPuppet.webp', import.meta.url).href,
  fb_soren: new URL('../../../assets/events/fb_soren.webp', import.meta.url).href,
  fb_merchant2: new URL('../../../assets/events/fb_merchant2.webp', import.meta.url).href,
  fb_mahe: new URL('../../../assets/events/fb_mahe.webp', import.meta.url).href,
  fb_hauler: new URL('../../../assets/events/fb_hauler.webp', import.meta.url).href,
  fb_apprentice: new URL('../../../assets/events/fb_apprentice.webp', import.meta.url).href,
  fb_trader3: new URL('../../../assets/events/fb_trader3.webp', import.meta.url).href,
  fb_anchor7: new URL('../../../assets/events/fb_anchor7.webp', import.meta.url).href,
  fb_eel: new URL('../../../assets/events/fb_eel.webp', import.meta.url).href,
};
/** 事件 id（src/run/events.js）→ 插画键。 */
export const EVENT_ART_KEY = Object.freeze({ 1: 'windBeast', 2: 'sporeRing', 3: 'brokenBridge', 5: 'skyEye', 6: 'behemothCore', 7: 'tokenExchange', 8: 'vendorBot', 9: 'twinMoonTide', 10: 'lostChild', 11: 'meteorCrater', 12: 'lifePod', 13: 'echoCave', 14: 'chubiGlitch', 20: 'ambush',
  // 第二幕（src/run/events_act2.js）：201 长暮祭的灯谜 / 203 铜衣客的传说（旧仓）/ 204 天秤法庭 / 206 拂晓会的招募 / 207 双塔滑索 / 210 灯烬雨
  201: 'lanternRiddle', 203: 'oldDepot', 204: 'balanceCourt', 206: 'dawnRecruit', 207: 'twinTowers', 210: 'emberRain',
  // 第三幕（src/run/events_act3.js）：301 冰下的光 / 302 冰封的星舟舱 / 304 灯窟的晚餐 / 305 暗海垂钓 / 307 维迦的录音 / 309 澜的潜冰
  301: 'iceLight', 302: 'frozenPod', 304: 'caveDinner', 305: 'darkFishing', 307: 'vegaRecording', 309: 'lanDive',
  // 终幕（src/run/events_act4.js）：401 维迦的信（信压在星径终点的物资上）/ 404 织星者的镜子 / 409 没送出的礼物（遗赠库）/ 410 最后的星辉（最后一夜）
  401: 'pathEnd', 404: 'mirror', 409: 'legacyVault', 410: 'lastNight' });
/** 还没有专属插画的事件 → 兜底插画键（风格相近的现成主体，不让事件页出现"？"空纹章）。专属图接入后把 id 移进 EVENT_ART_KEY、删掉这里那条。
 * 每条都在 生图节点清单.md「事件插画补缺」登记了专属图；tools/run/test_events.mjs 会把这张表列成"待生图"清单，任何事件既无专属图也无兜底就报错。 */
export const EVENT_ART_FALLBACK = Object.freeze({
  15: 'ambush',            // 蚀光裂隙：星蚀掠食者 ← 草丛伏击的掠食者
  31: 'lastNight',         // 前人的营火 ← 最后一夜的篝火
  202: 'fb_soren',         // 索伦的机关偶 ← 索伦（带机关小鸟）
  205: 'fb_merchant2',     // 夜市以物易物 ← 阶城商队商人
  208: 'fb_wardenPuppet',  // 干河床的机关残骸 ← 巡卫偶（同一种旧机关偶）
  209: 'fb_mahe',          // 祭司的祝福 ← 守阶祭司玛赫捧灯
  211: 'fb_hauler',        // 失踪的灯匠师傅（机关迷宫）← 拽阶巨偶
  220: 'fb_apprentice',    // 拂晓会伏击 ← 持灯学徒
  231: 'oldDepot',         // 铜衣客的星图残页 ← 铜衣客的旧仓（箱上的星盘）
  303: 'fb_trader3',       // 拾冰人的交换 ← 拾冰人
  306: 'iceLight',         // 冰裂 ← 冰下的光（冰面 + 冰镐）
  308: 'darkFishing',      // 冰魄的低语 ← 暗海垂钓（冰洞微光）
  310: 'frozenPod',        // 孩子们的画（冰封殖民地）← 冰封的星舟舱
  311: 'fb_anchor7',       // 锚-7 的维修口 ← 锚-7
  320: 'fb_eel',           // 冰下伏击 ← 渊鳗
  402: 'lastNight',        // 你们最喜欢哪颗星 ← 最后一夜（星图 + 两只杯子）
  403: 'mirror',           // 线的另一头（织机外环）← 织星者的镜子
  405: 'windBeast',        // 回响·风铃 ← 风铃兽幼崽
  406: 'lanternRiddle',    // 回响·灯火 ← 长暮祭的灯
  407: 'lanDive',          // 回响·贝灯 ← 澜的潜冰（冰洞里的贝灯）
  408: 'pathEnd',          // 星魂的记忆 ← 星径终点（光环）
  411: 'legacyVault' });   // 回响·誓约 ← 遗赠库
export const eventArtKey = (id) => EVENT_ART_KEY[id] || EVENT_ART_FALLBACK[id] || null;
export const eventArtIsFallback = (id) => !EVENT_ART_KEY[id] && !!EVENT_ART_FALLBACK[id];
export const EVENT_ART_URLS = URLS;
export function eventArt(id) { const k = eventArtKey(id); return k ? URLS[k] || null : null; }
export const CRASHED_SHIP_BANNER = URLS.crashedShipBanner;
