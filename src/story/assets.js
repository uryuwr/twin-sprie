/* 剧情演出 · 资源映射（唯一一处）：角色立绘（语义表情 → 烘焙图）、NPC（名字 + 立绘 / 程序剪影）、过场插画（插画键 → 图 / 程序舞台兜底）。
 * 美术到位后只改这张表：烘焙新立绘 → 把对应的 null 换成 u('文件名')；数据（data/act*.js）一行不动。
 * 立绘统一由 tools/story_bake.mjs 按"眼—下巴"取景烘成 400×480 设计像素 × 2 的 webp（UI 方法论 §14：换表情 / 换人时头一样大、眼睛同高）。 */
import { charName } from '../run/core_adapter.js';

const u = (f) => new URL(`../../assets/story/${f}.webp`, import.meta.url).href;
const ev = (f) => new URL(`../../assets/events/${f}.webp`, import.meta.url).href;
/** 过场插画（16:9）：assets/story/cut/<键>.webp（建议 1920×1080、webp q0.82）；到位后在 ART 里写 src: cut('键'), fit: 'cover'。 */
const cut = (f) => new URL(`../../assets/story/cut/${f}.webp`, import.meta.url).href;

/** 立绘框（设计像素）：烘焙尺寸 / 眼—下巴取景都按它（tools/story_bake.mjs 同值）。 */
export const FRAME = Object.freeze({ w: 400, h: 480, eyeX: 200, eyeY: 170, K: 90 });

/**
 * 主角的语义表情（数据里写的 e）→ 烘焙文件。缺图的表情先借相近的（标 '借'），到位后改这里。
 * 露缇亚：开心 / 坚定为 v2 定稿（制作人 2026-11-20），惊讶 / 吃痛为 v1，平静 / 担心为第一幕剧情美术（2026-11-21）。菲尔：开心 / 坚定 / 担心为第一幕剧情美术（2026-11-21）。
 * 露缇亚银白发：tools/story_bake.mjs 自动读源图同目录的 <原名>_silver.png（tools/hair_recolor.mjs 产物），烘焙键不变，这里不用改。
 * 诺瓦只有全身立绘：一律借 nova_calm（压暗剪影以外的正常态，从全身图裁出）。
 */
export const CHAR_FACES = Object.freeze({
  rin: Object.freeze({ calm: 'rin_calm', resolute: 'rin_resolute', happy: 'rin_happy', surprised: 'rin_surprised', hurt: 'rin_hurt', worried: 'rin_worried' }),
  lutia: Object.freeze({ calm: 'lutia_calm', resolute: 'lutia_resolute', happy: 'lutia_happy', surprised: 'lutia_surprised', hurt: 'lutia_hurt', worried: 'lutia_worried' }),
  gunner: Object.freeze({ calm: 'gunner_smug' /* 借 */, smug: 'gunner_smug', tsundere: 'gunner_tsundere', surprised: 'gunner_surprised', hurt: 'gunner_hurt', happy: 'gunner_happy', resolute: 'gunner_resolute', worried: 'gunner_worried' }),
  nova: Object.freeze({ calm: 'nova_calm', smile: 'nova_calm' /* 借 */, serious: 'nova_calm' /* 借 */, surprised: 'nova_calm' /* 借 */, worried: 'nova_calm' /* 借 */ }),
});
export const CHAR_DEFAULT_FACE = Object.freeze({ lutia: 'calm', gunner: 'calm', rin: 'calm', nova: 'calm' });
/** 烘焙出来的文件（tools/story_bake.mjs 的产物清单；单测核对文件都在）。 */
export const BAKED = Object.freeze(['rin_calm', 'rin_resolute', 'rin_happy', 'rin_surprised', 'rin_hurt', 'rin_worried', 'lutia_happy', 'lutia_resolute', 'lutia_surprised', 'lutia_hurt', 'gunner_smug', 'gunner_tsundere', 'gunner_surprised', 'gunner_hurt', 'nova_calm', 'chubi', 'npc_windChild',
  'npc_soren', 'npc_soren_happy', 'npc_soren_worried', 'npc_mahe', 'npc_merchant2', 'npc_lampbearer',   // 第二幕 NPC（第二幕技术美术 2026-11-21）
  'lutia_calm', 'lutia_worried', 'gunner_happy', 'gunner_resolute', 'gunner_worried', 'npc_windElder', 'npc_windTrader',   // 第一幕剧情美术（2026-11-21）
  'npc_lan', 'npc_lan_happy', 'npc_lan_surprised', 'npc_ige', 'npc_trader3', 'npc_vegaRec', 'npc_hawk', 'npc_frostHunter',   // 第三幕 NPC（第三幕技术美术接入 2026-11-22）
  'npc_vega', 'npc_vega_smile', 'npc_vega_surprised']);   // 终幕维迦（终幕技术美术接入 2026-11-22）
const URLS = Object.freeze(Object.fromEntries(BAKED.map((k) => [k, u(k)])));
export { cut as cutUrl };

/**
 * NPC：name 显示名；img = 烘焙立绘键（BAKED 里的；null = 没有图）；faces = { 语义表情: 烘焙键 }（可选，有表情差分的 NPC，如索伦 calm / happy / worried；数据里 L('soren', '…', 'happy')）；sil = 程序剪影形（sets.js SIL：hood 兜帽斗篷 / elder 长袍持杖 / youth 少年 /
 * girl 少女 / captain 制服 / merchant 背囊商人 / lantern 执灯长袍 / machine 机械 / voice 只有声音）；art = 将来的生图节点键（生图节点清单.md，到位后烘焙换 img）。
 * boss 类说话人不画立绘（名字牌用警示细线，见 story.css .st-name.is-boss）。
 */
export const NPC = Object.freeze({
  chubi: { name: '啾比', img: 'chubi', sil: 'machine' },
  narr: { name: '', sil: 'voice' },
  boss: { name: '', sil: 'voice', boss: true },
  disk: { name: '星盘', sil: 'voice' },
  // 第一幕
  windElder: { name: '牧风人长老', img: 'npc_windElder', sil: 'elder', art: 'a1_npc_elder' },
  windTrader: { name: '风铃商人', img: 'npc_windTrader', sil: 'merchant', art: 'a1_npc_chimeMerchant' },
  windChild: { name: '牧风人孩子', img: 'npc_windChild', sil: 'hood', art: 'event_lostChild' },
  ise: { name: '守门者·伊瑟', sil: 'voice', boss: true },
  skywing: { name: '天穹圣兽·苍翼', sil: 'voice', boss: true },
  sporeQueen: { name: '菌林之母·孢冠', sil: 'voice', boss: true },
  // 第二幕
  lampkeeper: { name: '驿站老灯匠', img: null, sil: 'elder', art: '（待建；可借 a2_npc_merchant）' },
  soren: { name: '索伦', img: 'npc_soren', faces: { calm: 'npc_soren', happy: 'npc_soren_happy', worried: 'npc_soren_worried' }, sil: 'youth', art: 'a2_npc_soren' },
  mahe: { name: '守阶祭司·玛赫', img: 'npc_mahe', sil: 'elder', art: 'a2_npc_mahe' },
  merchant2: { name: '阶城商队', img: 'npc_merchant2', sil: 'merchant', art: 'a2_npc_merchant' },
  lampbearer: { name: '拂晓会执灯使', img: 'npc_lampbearer', sil: 'lantern', art: 'a2_npc_lampbearer_bust' },
  storyteller: { name: '说书人', img: null, sil: 'merchant', art: '（待建：茶棚说书人半身）' },
  heng: { name: '守门者·衡', sil: 'voice', boss: true },
  huanmu: { name: '守门者·环暮', sil: 'voice', boss: true },
  qiandeng: { name: '守门者·千灯', sil: 'voice', boss: true },
  // 第三幕
  lan: { name: '澜', img: 'npc_lan', faces: { calm: 'npc_lan', happy: 'npc_lan_happy', surprised: 'npc_lan_surprised' }, sil: 'girl', art: 'a3_npc_lan' },
  ige: { name: '长老·伊格', img: 'npc_ige', sil: 'elder', art: 'a3_npc_ige' },
  vegaRec: { name: '维迦（录音）', img: 'npc_vegaRec', sil: 'captain', art: 'a3_npc_vega_holo', holo: true },
  trader3: { name: '拾冰人', img: 'npc_trader3', sil: 'merchant', art: 'a3_npc_trader' },
  frostHunter: { name: '霜裔猎手', img: 'npc_frostHunter', sil: 'hood', art: 'a3_enemy_hunter' },
  hawk: { name: '霍克', img: 'npc_hawk', sil: 'captain', art: 'a3_npc_hawk_bust' },
  jian: { name: '守门者·缄', sil: 'voice', boss: true },
  qianxu: { name: '守门者·千须', sil: 'voice', boss: true },
  // 终幕
  vega: { name: '维迦', img: 'npc_vega', faces: { calm: 'npc_vega', happy: 'npc_vega_smile', smile: 'npc_vega_smile', surprised: 'npc_vega_surprised' }, sil: 'captain', art: 'a4_npc_vega' },
  oldChubi: { name: '老啾', img: 'chubi', sil: 'machine', big: true },
  loom: { name: '织机', sil: 'voice' },
});

/** 立绘 url（没有图返回 null → 用程序剪影）。who = 角色键 / NPC 键；face = 语义表情（角色才有）。 */
export function portraitOf(who, face) {
  const F = CHAR_FACES[who];
  if (F) { const k = F[face] || F[CHAR_DEFAULT_FACE[who]]; return URLS[k] || null; }
  const n = NPC[who];
  if (!n) return null;
  const k = (n.faces && face && n.faces[face]) || n.img;
  return k ? URLS[k] || null : null;
}
/** 说话人显示名（角色从 core 的角色表；NPC 从表；'boss' 用 bossName）。 */
export function speakerName(who, bossName) {
  if (CHAR_FACES[who]) return charName(who) || who;
  if (who === 'boss') return bossName || '守门者';
  return (NPC[who] && NPC[who].name) || '';
}
export const isChar = (who) => !!CHAR_FACES[who];

/**
 * 过场插画键 → { src（null = 还没有图）, set（没有图时的程序舞台）, fit: 'cover' 16:9 满屏 | 'subject' 透明底主体放在舞台上 }。
 * 已有：第一幕坠落 / 天眼睁开两张 16:9 过场（tools/cut_bake.mjs）；双月潮汐借事件插画（透明底主体）；第二幕起的过场 / 结局插画节点已建（生图节点清单.md），出图后烘到 assets/story/cut/ 再填 src。
 */
export const ART = Object.freeze({
  a1_crash: { src: cut('a1_cut_pathCrash'), set: 'crash', fit: 'cover', node: 'node_bt5bxck8af' },   // tools/cut_bake.mjs（星径撕裂、星舟坠向草原；旧：ev('crashedShip') subject）
  a1_skyEye: { src: cut('a1_cut_skyEyeOpen'), set: 'gate1', fit: 'cover', node: 'node_m6xmkgkbge' },   // tools/cut_bake.mjs（牧风人举风铃、天眼门亮起；旧：ev('skyEye') subject）
  a1_twinMoon: { src: ev('twinMoonTide'), set: 'meadow', fit: 'subject' },
  a1_wreck: { src: null, set: 'wreck' },
  a1_path: { src: null, set: 'path' },
  a1_gateOpen: { src: null, set: 'gate1' },
  a2_cut_landing: { src: cut('a2_cut_landing'), set: 'city2', fit: 'cover', node: 'node_cvaqebv4h8' },   // tools/cut_bake.mjs
  a2_cut_gateOpen: { src: cut('a2_cut_gateOpen'), set: 'gate2', fit: 'cover', node: 'node_6k7nbz96h4' },   // tools/cut_bake.mjs
  a2_vault: { src: null, set: 'vault2' },
  a3_cut_landing: { src: cut('a3_cut_landing'), set: 'ice3', fit: 'cover', node: 'node_ybq4spttkk' },   // tools/cut_bake.mjs（第三幕技术美术接入 2026-11-22）
  a3_cut_breakIce: { src: cut('a3_cut_breakIce'), set: 'gate3', fit: 'cover', node: 'node_xb404e2284' },   // tools/cut_bake.mjs
  a3_vegaRecording: { src: ev('vegaRecording'), set: 'tower3', fit: 'subject', node: 'node_z8qgxpbm6t' },   // 事件插画（tools/events_bake.mjs）当剧情插画
  a4_event_pathEnd: { src: ev('pathEnd'), set: 'void4', fit: 'subject', node: 'node_f59bx9a4kd' },   // 终幕技术美术接入 2026-11-22：事件插画烘焙图，subject 取景
  a4_event_legacyVault: { src: ev('legacyVault'), set: 'vault4', fit: 'subject', node: 'node_gqwsjqnsp2' },
  a4_event_lastNight: { src: ev('lastNight'), set: 'camp4', fit: 'subject', node: 'node_hdmzp1bajx' },
  a4_loom: { src: null, set: 'loom4' },
  a4_end_homeward: { src: cut('a4_end_homeward'), set: 'home', fit: 'cover', node: 'node_ate7y5s5d0' },   // tools/cut_bake.mjs（生图天空透明，垫了程序晨空；建议重出）
  a4_end_twinThread: { src: cut('a4_end_twinThread'), set: 'loom4', fit: 'cover', node: 'node_d8szcdrb8w' },
  a4_end_promise: { src: cut('a4_end_promise'), set: 'promise', fit: 'cover', node: 'node_99dpv0yzgp' },
  a4_end_ensemble: { src: cut('a4_end_ensemble'), set: 'ensemble', fit: 'cover', node: 'node_5tz0t80c7p' },   // tools/cut_bake.mjs（片尾群像 v2，终幕技术美术 2026-11-22）
});
export const artOf = (k) => ART[k] || null;
