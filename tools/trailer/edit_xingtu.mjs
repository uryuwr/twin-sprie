// 「星途」第一幕宣传片 v1 · 剪辑表（分镜：doc/twin-spire/宣传片/分镜_v1.md）。
//   segs:  { key, clip, at: 标记 | 0, from, to | toAt + toOff, crop?: [x,y,w,h]（1080p 坐标）, zoom?: [起, 止], flashOut?, fadeIn?, mute?, sfxGain?, note }
//   subs:  { seg, off, text }  字幕（"/" 换行）；停留按规则自动算
//   cards: { seg, off, dur, kind: 'card' | 'title', html | text, side }
//   music: { clip, id, from: 段 | [段, 标记, 偏移] | 秒, to: 段 | '@total' …, gain, fadeIn, fadeOut }   游戏配乐（录制时截下的循环缓冲）
//   end:   落版 { freeze, title, slogan, tag, demo }
export const SUB_RULE = { base: 1.0, perChar: 0.25, min: 2.5, gap: 0.3, maxLine: 16, maxLines: 2, cardMin: 1.8 };

export const FULL = {
  name: "星途_第一幕宣传片_v1",
  out: "D:/workspace/html/doc/twin-spire/宣传片/星途_第一幕宣传片_v1.mp4",
  fadeIn: 0.3,
  segs: [
    // —— 冷开场：展示战里的双人卡切入（露缇亚 / 菲尔左右对切）
    { key: "cold", clip: "c02_fight", at: "duo", from: 1.05, to: 2.45, flashOut: 0.15, note: "双人卡切入：露缇亚 / 菲尔左右对切" },
    // —— 标题：主菜单星盘仪 + 新 Logo B「途中双星」（游戏内实拍，不另叠标题字）
    { key: "title", clip: "c01_menu", at: "title", from: -1.2, to: 3.4, zoom: [1.0, 1.05], note: "主菜单「星途」，悬停菜单、星盘指针转动" },
    { key: "select", clip: "c01_menu", at: "select", from: 0.3, toAt: "depart", toOff: -0.3, crop: [10, 300, 960, 540], note: "选角：只取露缇亚 / 菲尔两张角色卡（右侧锁定的诺瓦卡不入画）" },
    { key: "map", clip: "c01_menu", at: "chip", from: -0.2, to: 1.8, note: "第一幕星图：点推荐路线" },
    { key: "warp", clip: "c01_menu", at: "go", from: -0.1, toAt: "battle", toOff: 0.1, note: "开始推进 → 第一个节点 → 跃迁" },
    // —— 展示战
    { key: "fight", clip: "c02_fight", at: "start", from: 0.1, to: 1.6, note: "折隙战场：发牌" },
    { key: "mark", clip: "c02_fight", at: "mark", from: 0.0, toAt: "det", toOff: -0.05, note: "露缇亚 星落斩：星痕" },
    { key: "det", clip: "c02_fight", at: "det", from: 0.0, toAt: "trap", toOff: -0.05, note: "Tab 切菲尔：引燃弹引爆星痕 + 灼烧" },
    { key: "trap", clip: "c02_fight", at: "trap", from: 0.0, toAt: "duo", toOff: -0.05, note: "菲尔把火力掩护盖在露缇亚身前（准星）" },
    { key: "duo", clip: "c02_fight", at: "duo", from: 0.0, to: 4.1, note: "双人卡 双星交错：切入 → 出手 → 准星翻开补枪" },
    { key: "rare", clip: "c02_fight", at: "rare", from: 0.8, toAt: "kill", toOff: 0.6, note: "稀有 满月斩：快切 → 连斩 → 收尾满月，慢放 + 定格" },
    { key: "reward", clip: "c02_fight", at: "reward", from: 0.1, to: 1.7, note: "战斗胜利 · 奖励三选一" },
    // —— 旅途快切
    { key: "trip", clip: "c03_event", at: "node", from: -0.6, to: 1.0, note: "星图推进到「？」" },
    { key: "event", clip: "c03_event", at: "event", from: 0.15, to: 2.55, note: "事件：回声洞窟" },
    { key: "shop", clip: "c03_shop", at: "shop", from: 0.0, to: 2.4, note: "商店" },
    // —— 首领
    { key: "bossin", clip: "c04_bossin", at: "node", from: -0.9, toAt: "ready", toOff: -0.35, note: "首领节点 → 跃迁 → 守门者·伊瑟登场切入" },
    { key: "open", clip: "c04_boss", at: "open", from: -0.3, to: 3.7, note: "阶段二：星位盘张开，出牌点亮星位" },
    { key: "form", clip: "c04_boss", at: "combo", from: -2.8, to: -0.1, note: "连星成形，合体按钮解锁" },
    { key: "combo", clip: "c04_boss", at: "combo", from: -0.1, to: 4.5, note: "合体技 · 双星启门：两人切入 → 一击" },
    { key: "kill", clip: "c04_boss", at: "rare", from: 0.75, toAt: "kill", toOff: 0.55, note: "菲尔 焰心爆破 收尾：稀有切入 → 首领倒下（慢放 + 定格）" },
    { key: "win", clip: "c04_boss", at: "reward", from: 0.05, to: 1.6, note: "首领胜利 · 稀有卡三选一" },
    { key: "worm", clip: "c04_boss", at: "worm", from: -1.2, to: 2.0, note: "虫洞：穿越到第二幕之前" },
  ],
  keyCuts: ["rare", "bossin", "combo", "kill"],
  cards: [
    { seg: "map", off: 0.75, dur: 2.0, html: "双人合作<i>·</i>爬塔卡牌" },
    { seg: "trip", off: 0.15, dur: 2.2, html: "每局都不同的星途" },
    { seg: "combo", off: 2.3, dur: 1.9, html: "连星合体技" },
  ],
  subs: [
    { seg: "select", off: 0.15, text: "两个人，一起走这条星途。" },
    { seg: "mark", off: 0.1, text: "露缇亚刻下星痕，菲尔一枪引爆。" },
    { seg: "trap", off: 0.2, text: "伏星盖在她身前：她出手，我开火。" },
    { seg: "open", off: 0.2, text: "打出的牌点亮星位，连星成形。" },
    { seg: "kill", off: 1.6, text: "第一幕，通关。" },
  ],
  sfxGain: 0.55,
  music: [
    { clip: "c01_menu", id: "menu", from: "title", to: "map", gain: 0.55, fadeIn: 0.6, fadeOut: 0.8 },
    { clip: "c01_menu", id: "map1", from: "map", to: "fight", gain: 0.55, fadeIn: 0.5, fadeOut: 0.4 },
    { clip: "c02_fight", id: "battle", from: "fight", to: ["reward", null, 0.4], gain: 0.55, fadeIn: 0.3, fadeOut: 0.8 },
    { clip: "c03_event", id: "map1", from: "trip", to: "bossin", gain: 0.5, fadeIn: 0.4, fadeOut: 0.5 },
    { clip: "c04_boss", id: "boss1", from: "bossin", to: ["win", null, 0.3], gain: 0.6, fadeIn: 0.3, fadeOut: 0.8 },
    { clip: "c01_menu", id: "menu", from: "worm", to: "@total", gain: 0.5, fadeIn: 1.0, fadeOut: 1.5 },
  ],
  end: { freeze: 5.0, title: "星途", slogan: "双人合作 · 爬塔卡牌", tag: "两个人 · 一条星途 · 每局都不同", demo: "实机画面 · 开发中" },
};
