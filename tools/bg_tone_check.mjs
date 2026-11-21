// 背景基调检查 + 可选统一调色（世界美术主基调 v1.1）。只依赖 tools/bg_lib.mjs、tools/png.mjs（node:zlib），单线程，不开浏览器。
// 规范：D:\workspace\html\doc\twin-spire\art\世界美术主基调_v1.md（§2 常量、§4 色彩脚本、§6 管线；包络全表 = 本工具 `envelope` 命令的输出，md 附录 A 原样粘贴）
// 坐标：src/battle/layout.js（头部区、预备牌、首领核心、UI 部件都由它现算；背景专用字段 PLANS.A.bg 缺失时用 tools/bg_palette.json 的兜底）。
// 保护色：每次从 src/ui/tokens.css 读；"敏感色相窗" = 冲突阈值 0.6·Cp < 24 的保护色 ±15°（现为 1P 青、伏星青绿、技能蓝、UI 金），窗内 C ≤ 16。
// 用法（在 D:\workspace\html\twin-spire 下运行）：
//   node tools/bg_tone_check.mjs <png[@幕]> ... [--act 1|2|2a|2b|3|4] [--layer L0|L2|L5] [--variant normal|boss] [--ref 选定参照.png] [--json]
//        L0 单层：只量 y < 440（y 440 以下在游戏里被 L2 台面盖住）；多张不同幕的 L0 一起量时做跨幕检查（两两全比：天空带 ΔL* ≥ 8、战斗区 y 230–440 均色 ΔE ≥ 10，不满足 FAIL）。
//   node tools/bg_tone_check.mjs composite --act N --l0 <L0.png> [--l1 a.png,b.png] [--l2 <L2.png>] [--l5 <L5.png>[,右.png]] [--variant boss|boss2] [--save 合成.png] [--json]
//        按 layout.js 把 L0 + L1 + L1.5 雾 + L2 + L5 + 左上光层 + 手牌带压暗（+ 首领门）叠成 1600×900 再量全部带；入库验收以这一份为准。
//   node tools/bg_tone_check.mjs <in.png> --act N --grade <out.png> [--no-band] [--no-auto]     离线统一调色（写新文件），调色后报告的结论决定退出码
//   node tools/bg_tone_check.mjs lut --act N <out.cube>      导出 33³ .cube（全局母版 + 本幕偏移）
//   node tools/bg_tone_check.mjs envelope                    以 Markdown 打印全部包络规则（md 附录 A）
//   node tools/bg_tone_check.mjs pal [--md] [--sync <色彩脚本 index.html>]   色板核对（hex → L*/C*/h、保护色冲突、敏感窗、主光色族、L* ≥ 12）；--md 打印 §4 色板表；--sync 核对草图里的副本
//   node tools/bg_tone_check.mjs head <Q版.png>               量 Q 版头部 / 身体的明度分布（核对后排头部区上限用）
// 退出码：有 FAIL 为 1；参数错误为 2。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPng, writePng, resize, alphaBox } from "./png.mjs";
import { lab8, labF, rgbF, hexOf, hueOf, hueDist, r1, q, sstep, lchOf, loadProtected, sensWindows, inSens, SENS_CMAX, loadPalette, resolveAct, loadLayout, composite, W as DW, H as DH } from "./bg_lib.mjs";

// ================= 包络（改数值只改这里，再用 `envelope` 打印回 md 附录 A） =================
// 规则：{ id, m: 指标路径, min, max, hue: [中心, 容差], lvl: "FAIL"|"WARN", fix, on: 适用模式（L0 = 单张 L0 只量 y<440；comp = 合成图） }
const R = (id, m, lim, lvl, fix = "", on = "L0 comp") => ({ id, m, ...lim, lvl, fix, on: on.split(" ") });
const ENV = {
  version: "主基调 v1.1 · 2026-11-20",
  global: {
    main: [
      R("头胸带中间调", "bands.chest.L", { min: 58, max: 72 }, "FAIL", "超出 ±6 重出；以内用 --grade 夹回"),
      R("头胸带无近白", "bands.chest.Lp95", { max: 85 }, "WARN", "地平线雾带别发白"),
      R("后排头部区·硬线", "backHead.L", { max: 72 }, "FAIL", "露缇亚金发 L*≈88，差 < 16 读不出；重出（地点带要连续、不露亮天）"),
      R("后排头部区·诺瓦暂定", "backHead.L", { max: 66 }, "WARN", "诺瓦银灰发未量（估 L*≈80），先按 ≤66"),
      R("后排头部区非暖米", "backHead.beige", { max: 0 }, "WARN", "金发后面不许是同色相的暖米色（h 55–100、C > 8）"),
      R("地点带不露亮天", "horizonBright", { max: 10 }, "WARN", "y 270–340 里 L*>74 的像素 ≤10%"),
      R("战斗带饱和 p95", "bands.battle.Cp95", { max: 24 }, "FAIL", "提示词'饱和度适中偏低'；--grade 夹回"),
      R("战斗带敏感窗超饱和", "bands.battle.sensOver", { max: 0.5 }, "FAIL", "敏感窗（1P 青 / 伏星青绿 / 技能蓝 / UI 金 ±15°）内 C>16 的像素占比；--grade 夹回，超多就改色相"),
      R("战斗带饱和均值", "bands.battle.C", { max: 16 }, "WARN"),
      R("战斗带明度标准差", "battle.std", { max: 10 }, "WARN", "含远浅近深的纵向渐变；超了先看 span（单张 L0 的 300–440 被地平线过渡占满，只在合成图上判）", "comp"),
      R("战斗带横向斑块", "battle.span", { max: 14 }, "WARN", "去光柱、雾斑；--grade 降对比"),
      R("战斗带横向斑块·硬线", "battle.span", { max: 18 }, "FAIL", "调色修不了（坑 #55），重出"),
      R("战斗带强边", "battle.strongPct", { max: 3 }, "FAIL", "提示词'大块柔和色面'"),
      R("战斗带笔触", "battle.grad", { max: 1.5 }, "WARN"),
      R("保护色冲突·战斗带", "prot.battleMax", { max: 0.5 }, "FAIL", "看上面“保护色冲突”一行是哪一色；降饱和或拉开明度"),
      R("保护色冲突·全图", "prot.allMax", { max: 2 }, "WARN"),
      R("无死黑", "Lp005", { min: 10 }, "WARN", "最暗 0.5% 不低于 10；大面积色块 ≥ 12"),
      R("无纯白", "Lp995", { max: 97 }, "WARN", "--grade 白场滚降到 97"),
      R("手牌带下限", "bands.hand.L", { min: 24 }, "FAIL", "低于 UI 玻璃面板的可读下限（含压暗层）", "comp"),
      R("HUD 小部件底", "hudBg.L", { min: 26 }, "WARN", "能量球 / 牌堆 / 结束回合背后的 L5 与压暗别太黑", "comp"),
      R("远景峰值不刺眼", "farPeakOver", { max: 40 }, "WARN", "隙口最亮处藏在顶栏后；可见峰值 ≤ 天空带均值 + 40"),
      R("远景亮团数", "farBlobs", { max: 3 }, "WARN", "隙口光 1 + 天象 1（两轮淡月算一个天象、两个小团）"),
      R("有暗部", "shadow.L", { max: 58 }, "WARN", "图里没有暗部（最暗 10% 的 L*>58，高调发白），--grade 的暗部推移只动 L* 12–50，推不动；按提示词'暗部是偏冷的深空靛'重出"),
      R("影色=深空靛", "shadow.hue", { hue: [290, 12], skipIf: ["shadow.L", ">", 50] }, "WARN", (m) => (m.shadow?.L > 40 ? "暗部偏浅（最暗 10% 的 L*>40），--grade 只推得动一部分；差得多就重出" : "--grade 把暗部推向 h≈293")),
      R("高光不偏冷", "highlight.b", { min: 0, skipIf: ["highlight.C", 3] }, "WARN", "主光是淡金白族：最亮 0.3% 的 b* 不许为负（冷白 / 青白）。色相 85–97 由 pal 查色板主光；图上的高光混着受光物固有色，色相窗会误报"),
      R("左上光·天空", "lightLR.sky", { min: -3 }, "WARN", "隙口在左上；右亮就翻转或重出"),
      R("左上光·地面", "lightLR.ground", { min: -3 }, "WARN"),
      R("穹顶贴回接缝", "seam", { max: 3 }, "WARN", "y 196–236 行均值跳变；贴回羽化不够", "L0"),
      R("生成区画法≈选定参照", "genGradRatio", { min: 0.6, max: 1.6 }, "WARN", "量 y 230–440（模型重画的区域），--ref 用 A/B 闸门选中的那张 L0；太低 = 喷绘 / 矢量感（坑 #49）", "L0"),
    ],
    L2: [
      R("台面中明度", "all.L", { min: 48, max: 62 }, "WARN", "台面中等明度，不要白台面，也不要深色台面"),
      R("台面饱和 p95", "all.Cp95", { max: 24 }, "FAIL", "与战斗带同一限值"),
      R("台面敏感窗超饱和", "all.sensOver", { max: 0.5 }, "FAIL", "敏感窗（1P 青 / 伏星青绿 / 技能蓝 / UI 金 ±15°）内 C ≤ 16"),
      R("白加金面积", "whiteGold", { max: 12 }, "WARN", "白瓷只在前沿细边，金只在刻线"),
      R("保护色冲突", "prot.allMax", { max: 0.5 }, "FAIL", "与战斗带同一限值"),
      R("影色=深空靛", "shadow.hue", { hue: [290, 12] }, "WARN"),
      R("高光不偏冷", "highlight.b", { min: 0, skipIf: ["highlight.C", 3] }, "WARN"),
    ],
    L5: [
      R("前景够暗不发黑", "all.L", { min: 26, max: 45 }, "WARN", "提示词'处在背光的阴影里'；下限 26（能量球、牌堆、结束回合在它前面）"),
      R("前景低饱和", "all.C", { max: 16 }, "WARN"),
      R("影色=深空靛", "shadow.hue", { hue: [290, 12] }, "WARN"),
    ],
  },
  // 各幕：天空带只量穹顶（y 56–230）；硬线区间互不重叠；第三幕 / 终幕目标 ±4
  acts: {
    1: { name: "翠澜星 · 晴昼", grade: { exposure: 0, hueRotate: 0, chromaScale: 1 }, rules: [
      R("天空带", "bands.sky.L", { min: 70, max: 82 }, "WARN"), R("天空带·硬线", "bands.sky.L", { min: 66, max: 90 }, "FAIL"),
      R("地点带中间调", "bands.horizon.L", { min: 56, max: 66 }, "WARN"),
      R("高光=淡金白·饱和", "highlight.C", { max: 12 }, "WARN"),
      R("手牌带", "bands.hand.L", { min: 42, max: 52 }, "WARN", "", "comp"),
      R("第一幕不发灰", "all.C", { min: 12, max: 20 }, "WARN", "最明亮的一幕，全图平均 C 有下限", "comp"),
      R("战斗区色相·蓝绿", "bands.zone.hue", { hue: [172, 15] }, "WARN", "不落 1P 青 199–229°；窗内 C ≤ 16"),
      R("冷暖", "all.warm", { min: -11, max: -3 }, "WARN", "", "comp") ] },
    "2a": { name: "城邦星 · 黄昏（A 暮杏灰玫）", grade: { exposure: 0, hueRotate: 0, chromaScale: 1 }, rules: [
      R("天空带", "bands.sky.L", { min: 50, max: 62 }, "WARN"), R("天空带·硬线", "bands.sky.L", { min: 46, max: 65 }, "FAIL"),
      R("地点带中间调", "bands.horizon.L", { min: 56, max: 66 }, "WARN"),
      R("高光=淡金白·饱和", "highlight.C", { max: 18 }, "WARN"),
      R("手牌带", "bands.hand.L", { min: 34, max: 44 }, "WARN", "", "comp"),
      R("平均饱和", "all.C", { min: 9, max: 18 }, "WARN", "", "comp"),
      R("战斗区色相·暮杏灰玫", "bands.zone.hue", { hue: [8, 14] }, "WARN", "纯灰紫（h 300–320）与终幕战斗区 ΔE 只有 6–8，A 案的地面要偏玫（h 340–355）"),
      R("冷暖", "all.warm", { min: -10, max: -2 }, "WARN", "", "comp") ] },
    "2b": { name: "城邦星 · 黄昏（B 暖砂岩）", grade: { exposure: 0, hueRotate: 0, chromaScale: 1 }, rules: [
      R("天空带", "bands.sky.L", { min: 50, max: 62 }, "WARN"), R("天空带·硬线", "bands.sky.L", { min: 46, max: 65 }, "FAIL"),
      R("地点带中间调", "bands.horizon.L", { min: 56, max: 66 }, "WARN"),
      R("高光=淡金白·饱和", "highlight.C", { max: 18 }, "WARN"),
      R("手牌带", "bands.hand.L", { min: 34, max: 44 }, "WARN", "", "comp"),
      R("平均饱和", "all.C", { min: 9, max: 18 }, "WARN", "", "comp"),
      R("战斗区色相·暖砂", "bands.zone.hue", { hue: [40, 16] }, "WARN", "砂岩 h 40–50、C ≤ 14（左侧地面中性，均色会偏红一点）；后排头部区避开暖米 55–100"),
      R("冷暖", "all.warm", { min: -8, max: 0 }, "WARN", "B 比 A 暖约 2", "comp") ] },
    3: { name: "冰洋星 · 极夜", grade: { exposure: 0, hueRotate: 0, chromaScale: 1 }, rules: [
      R("天空带", "bands.sky.L", { min: 30, max: 38 }, "WARN"), R("天空带·硬线", "bands.sky.L", { min: 28, max: 44 }, "FAIL"),
      R("地点带中间调", "bands.horizon.L", { min: 52, max: 66 }, "WARN", "地形比雾暗、雾比穹顶亮；下限放到 52，靠 1px 深空靛描边兜底"),
      R("高光=淡金白·饱和", "highlight.C", { max: 12 }, "WARN", "极夜的冷交给影色和 innerTint，主光仍是淡金白族"),
      R("手牌带", "bands.hand.L", { min: 26, max: 36 }, "WARN", "", "comp"),
      R("平均饱和", "all.C", { min: 9, max: 16 }, "WARN", "", "comp"),
      R("战斗区色相·冷灰蓝", "bands.zone.hue", { hue: [232, 10] }, "WARN", "1P 青窗 199–229 与技能蓝窗 247–277 之间；落进窗内时 C ≤ 16"),
      R("冷暖", "all.warm", { min: -14, max: -6 }, "WARN", "", "comp") ] },
    4: { name: "织星者核心 · 星界", grade: { exposure: 0, hueRotate: 0, chromaScale: 1 }, rules: [
      R("天空带", "bands.sky.L", { min: 18, max: 26 }, "WARN"), R("天空带·硬线", "bands.sky.L", { min: 14, max: 27 }, "FAIL"),
      R("地点带中间调", "bands.horizon.L", { min: 52, max: 66 }, "WARN", "地形比雾暗、雾比穹顶亮"),
      R("高光=淡金白·饱和", "highlight.C", { max: 12 }, "WARN"),
      R("手牌带", "bands.hand.L", { min: 24, max: 32 }, "WARN", "", "comp"),
      R("平均饱和", "all.C", { min: 10, max: 17 }, "WARN", "", "comp"),
      R("战斗区色相·星界蓝紫", "bands.zone.hue", { hue: [298, 10] }, "WARN", "与第三幕 222–242、第二幕 A 354–22 都不重叠"),
      R("冷暖", "all.warm", { min: -15, max: -7 }, "WARN", "", "comp") ] },
  },
  boss: [
    R("门内深靛", "boss.coreL", { min: 28, max: 32 }, "WARN", "门内由代码叠在 L0 之上（bg_palette 门内深靛 L*≈30）；只量合成图", "comp"),
    R("门内饱和", "boss.coreCp95", { max: 24 }, "FAIL", "与战斗带同一限值", "comp"),
    R("门内保护色冲突", "boss.coreProt", { max: 0.5 }, "FAIL", "", "comp"),
    R("首领清空区强边", "boss.strongPct", { max: 1.5 }, "WARN", "首领清空区的穹顶部分（y < 230）不放碎片、星点、天象（量 L0）", "L0"),
    R("首领清空区亮团", "boss.blobs", { max: 0 }, "WARN", "", "L0") ],
  boss2: [
    R("阶段二漩涡不过亮", "boss.coreL", { max: 45 }, "FAIL", "首领身后 L* ≤ 45；亮处只在环外缘和画框边", "comp"),
    R("门内饱和", "boss.coreCp95", { max: 24 }, "FAIL", "饱和峰值只留给幕间穿越", "comp"),
    R("门内保护色冲突", "boss.coreProt", { max: 0.5 }, "FAIL", "", "comp") ],
  cross: { skyDL: 8, zoneDE: 10 },
  // 全局母版调色（暗部推向 h≈293 的深空靛）；敏感窗与战斗带色度夹回见 grade()
  house: { black: 6, white: 97, chromaMax: 38, shadow: { a: 2.5, b: -6, from: 50, to: 12 }, light: { a: 0.5, b: 3, from: 80, to: 97, desat: 0.5 },
    band: { y0: 300 / 900, y1: 470 / 900, feather: 0.04, contrast: 0.75, radiusFrac: 0.025, blurPx: 1 }, exposureBand: [250 / 900, 470 / 900], exposureMax: 6, chromaBand: [260 / 900, 480 / 900] }, // 色度夹回带两端各留羽化，保证 y 300–440 全额生效
};
export { ENV };
export const envKeyOf = (act) => resolveAct(act).envKey;

// ================= 量 =================
// mode: "L0"（单张 L0：带只量 y < 440）| "comp"（1600×900 合成图）| "layer"（透明 L2 / L5）
export function measure(file, { mode = null, variant = "normal", ref = null, name = null, layout }) {
  let img = typeof file === "string" ? readPng(file) : file;
  const srcW = img.w, srcH = img.h;
  if (img.w > 960) img = resize(img, 960, Math.round(img.h * 960 / img.w));
  const { w, h, data } = img, n = w * h;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), ok = new Uint8Array(n);
  let opaque = 0;
  for (let i = 0; i < n; i++) { const o = i * 4; if (data[o + 3] < 200) continue; const v = lab8(data[o], data[o + 1], data[o + 2]); L[i] = v[0]; A[i] = v[1]; B[i] = v[2]; ok[i] = 1; opaque++; }
  const full = opaque > n * 0.98 && Math.abs(w / h - 16 / 9) < 0.05;
  mode = mode || (full ? "L0" : "layer");
  const Y = (yd) => Math.round(yd / DH * h), X = (xd) => Math.round(xd / DW * w);
  const prot = loadProtected(true), sens = sensWindows(prot);
  // 首领合成图：门（椭圆 +10px）从头胸 / 战斗 / 地点带里扣掉，单独量
  const g = layout.bg.gateRing, inGate = (x, y) => Math.hypot((x / w * DW - g.cx) / (g.rx + 10), (y / h * DH - g.cy) / (g.ry + 10)) < 1;
  const excl = mode === "comp" && variant !== "normal" ? inGate : null;
  const region = (x0, y0, x1, y1, ex = null) => {
    const Ls = [], Cs = []; let sa = 0, sb = 0, sc = 0, sbw = 0, sl = 0, sens0 = 0;
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
      const i = y * w + x; if (!ok[i] || (ex && ex(x, y))) continue; const c = Math.hypot(A[i], B[i]);
      Ls.push(L[i]); Cs.push(c); sbw += B[i]; sl += L[i]; if (c >= 4) { sa += A[i]; sb += B[i]; sc += c; if (c > SENS_CMAX && inSens(hueOf(A[i], B[i]), sens)) sens0++; }
    }
    if (!Ls.length) return null;
    const mean = sl / Ls.length, std = Math.sqrt(Ls.reduce((s, v) => s + (v - mean) ** 2, 0) / Ls.length);
    const Lsort = Float32Array.from(Ls).sort(), Csort = Float32Array.from(Cs).sort();
    let ma = 0, mb = 0; for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) { const i = y * w + x; if (ok[i] && !(ex && ex(x, y))) { ma += A[i]; mb += B[i]; } }
    return { L: r1(mean), Lstd: r1(std), Lp5: r1(q(Lsort, .05)), Lp95: r1(q(Lsort, .95)), C: r1(Cs.reduce((s, v) => s + v, 0) / Cs.length), Cp95: r1(q(Csort, .95)),
      hue: sc ? Math.round(hueOf(sa, sb)) : null, hueConc: sc ? r1(Math.hypot(sa, sb) / sc) : 0, warm: r1(sbw / Ls.length), sensOver: r1(sens0 / Ls.length * 100), lab: [mean, ma / Ls.length, mb / Ls.length], n: Ls.length };
  };
  const detail = (x0, y0, x1, y1, ex = null) => {
    let s = 0, strong = 0, c = 0;
    for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(w - 1, x1); x++) {
      const i = y * w + x; if (!ok[i] || !ok[i - 1] || !ok[i + 1] || !ok[i - w] || !ok[i + w] || (ex && ex(x, y))) continue;
      const gx = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
      const gy = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
      const gg = Math.hypot(gx, gy) / 8; s += gg; if (gg > 6) strong++; c++;
    }
    return { grad: c ? r1(s / c) : 0, strongPct: c ? r1(strong / c * 100) : 0 };
  };
  const blobs = (x0, y0, x1, y1) => { // 块（宽 1/48）均值 > 区域中位数 + 18 的连通块
    const bw = Math.max(4, Math.floor(w / 48)), cols = Math.floor((x1 - x0) / bw), rows = Math.floor((y1 - y0) / bw);
    if (cols < 1 || rows < 1) return { count: 0, maxW: 0 };
    const m = new Float32Array(cols * rows);
    for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) { let s = 0, c = 0; for (let y = y0 + by * bw; y < y0 + (by + 1) * bw; y++) for (let x = x0 + bx * bw; x < x0 + (bx + 1) * bw; x++) { const i = y * w + x; if (ok[i]) { s += L[i]; c++; } } m[by * cols + bx] = c ? s / c : 0; }
    const med = q(Float32Array.from(m).sort(), 0.5), th = med + 18, seen = new Uint8Array(m.length); let count = 0, maxW = 0;
    for (let s = 0; s < m.length; s++) {
      if (seen[s] || m[s] <= th) continue; count++; const st = [s]; seen[s] = 1; let xa = cols, xb = -1;
      while (st.length) { const c = st.pop(), cx = c % cols, cy = (c / cols) | 0; xa = Math.min(xa, cx); xb = Math.max(xb, cx);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = cx + dx, ny = cy + dy, j = ny * cols + nx; if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[j] && m[j] > th) { seen[j] = 1; st.push(j); } } }
      maxW = Math.max(maxW, (xb - xa + 1) * bw / w * 100);
    }
    return { count, maxW: r1(maxW) };
  };
  const yLimShadow = mode === "comp" ? Y(676) : mode === "L0" ? Y(440) : h, yTop = mode === "layer" ? 0 : Y(48);
  const idxS = [], idxH = []; for (let i = 0; i < n; i++) { if (!ok[i]) continue; const y = (i / w) | 0; if (y < yLimShadow) idxS.push(i); if (y >= yTop) idxH.push(i); }
  idxS.sort((a, b) => L[a] - L[b]); idxH.sort((a, b) => L[a] - L[b]);
  const tone = (idx, from, to) => { const s = idx.slice(Math.floor(from * idx.length), Math.max(Math.floor(from * idx.length) + 1, Math.floor(to * idx.length))); let sa = 0, sb = 0, sc = 0, sl = 0; for (const i of s) { const c = Math.hypot(A[i], B[i]); sl += L[i]; sc += c; sa += A[i]; sb += B[i]; } return { L: r1(sl / s.length), C: r1(sc / s.length), hue: Math.round(hueOf(sa, sb)), a: r1(sa / s.length), b: r1(sb / s.length) }; };
  const Lall = []; for (let i = 0; i < n; i++) if (ok[i]) Lall.push(L[i]); Lall.sort((a, b) => a - b);
  const protCount = (y0, y1, ex = null) => { const cnt = new Array(prot.length).fill(0); let tot = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!ok[i] || (ex && ex(x, y))) continue; tot++; const c = Math.hypot(A[i], B[i]); if (c < 8) continue; const hh = hueOf(A[i], B[i]);
      for (let k = 0; k < prot.length; k++) { const p = prot[k]; if (c > 0.6 * p.C && Math.abs(L[i] - p.L) < 15 && hueDist(hh, p.h) < 15) cnt[k]++; } }
    return cnt.map((c) => (tot ? c / tot * 100 : 0)); };
  const dominant = (() => { // Lab k-means（k=6，固定种子）
    const pts = []; for (let i = 0; i < n; i += 3) if (ok[i]) pts.push(i);
    let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const K = Math.min(6, pts.length), cen = [], d2 = (i, c) => (L[i] - c[0]) ** 2 + (A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2;
    const p0 = pts[Math.floor(rnd() * pts.length)]; cen.push([L[p0], A[p0], B[p0]]);
    const dist = new Float64Array(pts.length).fill(Infinity);
    while (cen.length < K) { let tot = 0; for (let j = 0; j < pts.length; j++) { dist[j] = Math.min(dist[j], d2(pts[j], cen[cen.length - 1])); tot += dist[j]; } let r = rnd() * tot, j = 0; for (; j < pts.length - 1 && (r -= dist[j]) > 0; j++); cen.push([L[pts[j]], A[pts[j]], B[pts[j]]]); }
    for (let it = 0; it < 12; it++) {
      const acc = cen.map(() => [0, 0, 0, 0]);
      for (let j = 0; j < pts.length; j++) { let best = 0, bd = Infinity; for (let k = 0; k < K; k++) { const d = d2(pts[j], cen[k]); if (d < bd) { bd = d; best = k; } } const a = acc[best], i = pts[j]; a[0] += L[i]; a[1] += A[i]; a[2] += B[i]; a[3]++; }
      for (let k = 0; k < K; k++) if (acc[k][3]) cen[k] = [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3], acc[k][3]];
    }
    return cen.filter((c) => c[3]).sort((a, b) => b[3] - a[3]).map((c) => { const rgb = rgbF(c[0], c[1], c[2]); return { hex: hexOf(rgb[0] * 255, rgb[1] * 255, rgb[2] * 255), pct: r1(c[3] / pts.length * 100), L: r1(c[0]), C: r1(Math.hypot(c[1], c[2])), hue: Math.round(hueOf(c[1], c[2])) }; });
  })();
  const all = region(0, 0, w, h, excl);
  const out = { file: name || (typeof file === "string" ? path.basename(file) : "(内存图)"), size: `${srcW}x${srcH}`, mode, layer: mode === "layer" ? "透明层" : mode, all,
    Lp005: r1(q(Lall, .005)), Lp995: r1(q(Lall, .995)), shadow: tone(idxS, 0, .1), highlight: tone(idxH, .997, 1), dominant }; // 高光 = y ≥ 48 里最亮的 0.3%（光源、亮边、星丝；不让大面积亮天空冒充高光）
  const pAll = protCount(0, h);
  out.prot = { allMax: r1(Math.max(0, ...pAll)), per: {} };
  if (mode === "layer") {
    let wg = 0, tot = 0; for (let i = 0; i < n; i++) { if (!ok[i]) continue; tot++; const c = Math.hypot(A[i], B[i]), hh = hueOf(A[i], B[i]); if ((L[i] > 85 && c < 10) || (c >= 10 && hh > 65 && hh < 105 && L[i] >= 65)) wg++; }
    out.whiteGold = r1(wg / tot * 100);
    prot.forEach((p, k) => { if (pAll[k] > 0.05) out.prot.per[p.name] = { all: r1(pAll[k]) }; });
    return out;
  }
  const yb = mode === "comp" ? 676 : 440, yc = mode === "comp" ? 520 : 440;
  // 战斗区 zone = y 230–440、x 170–1430（两侧壁条带除外，只看本星地点带与地面），跨幕 ΔE 与本幕色相窗都量它
  out.bands = { sky: region(0, Y(56), w, Y(230), excl), horizon: region(X(170), Y(250), X(1430), Y(330), excl), chest: region(0, Y(290), w, Y(yc), excl), battle: region(0, Y(300), w, Y(yb), excl),
    zone: region(X(170), Y(230), X(1430), Y(440), excl), hand: mode === "comp" ? region(0, Y(676), w, h) : null };
  // 战斗带：标准差、对比、横向斑块 span（先减每行块均值再取 p90−p10）、纵向落差
  const bw = Math.floor(w / 24), bl = [], rowMeans = [];
  for (let by = Y(300); by + bw <= Y(yb); by += bw) { const row = []; for (let bx = 0; bx + bw <= w; bx += bw) { let s = 0, c = 0; for (let y = by; y < by + bw; y++) for (let x = bx; x < bx + bw; x++) { const i = y * w + x; if (ok[i] && !(excl && excl(x, y))) { s += L[i]; c++; } } if (c > bw * bw * 0.6) row.push(s / c); } if (!row.length) continue; const rm = row.reduce((s, v) => s + v, 0) / row.length; rowMeans.push(rm); for (const v of row) bl.push(v - rm); }
  bl.sort((a, b) => a - b);
  const bd = detail(0, Y(300), w, Y(yb), excl), b = out.bands.battle;
  out.battle = { std: b.Lstd, contrast: r1(b.Lp95 - b.Lp5), span: r1(q(bl, .9) - q(bl, .1)), fall: r1(rowMeans[0] - rowMeans[rowMeans.length - 1]), grad: bd.grad, strongPct: bd.strongPct };
  const pB = protCount(Y(300), Y(yb), excl);
  out.prot.battleMax = r1(Math.max(0, ...pB));
  prot.forEach((p, k) => { if (pB[k] > 0.05 || pAll[k] > 0.05) out.prot.per[p.name] = { battle: r1(pB[k]), all: r1(pAll[k]) }; });
  const rr = (r, ex = null) => region(X(r.x), Y(r.y), X(r.x + r.w), Y(r.y + r.h), ex);
  const bh = rr(layout.backHead);
  out.backHead = { L: bh.L, C: bh.C, hue: bh.hue, beige: bh.C > 8 && bh.hue != null && bh.hue >= 55 && bh.hue <= 100 ? 1 : 0 };
  out.frontHead = { L: rr(layout.frontHead).L };
  if (mode === "comp") { const ws = layout.hudWidgets.map((r) => rr(r)).filter(Boolean); const tot = ws.reduce((s, r) => s + r.n, 0); out.hudBg = { L: r1(ws.reduce((s, r) => s + r.L * r.n, 0) / tot) }; }
  { let c = 0, t = 0; for (let y = Y(270); y < Y(340); y++) for (let x = X(170); x < X(1430); x++) { const i = y * w + x; if (!ok[i] || (excl && excl(x, y))) continue; t++; if (L[i] > 74) c++; } out.horizonBright = r1(c / t * 100); }
  { const s = []; for (let y = Y(56); y < Y(230); y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (ok[i]) s.push(L[i]); } s.sort((a, b) => a - b); out.farPeakOver = r1(q(s, .995) - out.bands.sky.L); }
  const fb = blobs(0, Y(56), w, Y(230)); out.farBlobs = fb.count; out.farBlobMaxW = fb.maxW;
  // 地平线（仅参考，不判）：y 250–420 里行均值上下差最大处。新色板地点带与地面同亮，交界没有台阶；配准见 md §6.2
  const rowL = new Float32Array(h); for (let y = 0; y < h; y++) { let s = 0, c = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (ok[i]) { s += L[i]; c++; } } rowL[y] = c ? s / c : 0; }
  { const k = Math.max(2, Y(8)); let best = 0, by = 0; for (let y = Y(250); y < Y(420); y++) { let u = 0, d = 0; for (let j = 1; j <= k; j++) { u += rowL[y - j]; d += rowL[y + j]; } const gg = Math.abs(u - d) / k; if (gg > best) { best = gg; by = y; } } out.horizonY = Math.round(by / h * DH); }
  { let m = 0; for (let y = Y(196); y < Y(236); y++) m = Math.max(m, Math.abs(rowL[y + 1] - rowL[y])); out.seam = r1(m); }
  out.genGrad = detail(0, Y(230), w, Y(440)).grad;
  const sl = region(0, Y(56), X(533), Y(230)), sr = region(X(1067), Y(56), w, Y(230)), gl = region(0, Y(330), X(533), Y(440)), gr = region(X(1067), Y(330), w, Y(440));
  out.lightLR = { sky: r1(sl.L - sr.L), ground: r1(gl.L - gr.L) };
  if (ref) out.genGradRatio = Math.round(out.genGrad / measure(ref, { mode: "L0", layout }).genGrad * 100) / 100;
  if (variant !== "normal") {
    const bc = layout.bg.bossClear, zd = detail(X(bc.x), Y(bc.y), X(bc.x + bc.w), Y(layout.bg.landTopY)), zb = blobs(X(bc.x), Y(bc.y), X(bc.x + bc.w), Y(layout.bg.landTopY)); // 亮团只量穹顶部分（碎片、星点、天象会出现的地方）
    const core = rr(layout.bossCore), cp = (() => { const r = layout.bossCore, cnt = new Array(prot.length).fill(0); let t = 0; for (let y = Y(r.y); y < Y(r.y + r.h); y++) for (let x = X(r.x); x < X(r.x + r.w); x++) { const i = y * w + x; if (!ok[i]) continue; t++; const c = Math.hypot(A[i], B[i]); if (c < 8) continue; const hh = hueOf(A[i], B[i]); prot.forEach((p, k) => { if (c > 0.6 * p.C && Math.abs(L[i] - p.L) < 15 && hueDist(hh, p.h) < 15) cnt[k]++; }); } return Math.max(0, ...cnt.map((c) => c / t * 100)); })();
    out.boss = { coreL: core.L, coreCp95: core.Cp95, coreProt: r1(cp), strongPct: zd.strongPct, blobs: zb.count };
  }
  return out;
}

// ================= 比对 =================
const get = (o, p) => p.split(".").reduce((v, k) => (v == null ? v : v[k]), o);
export function rulesFor(envKey, mode, variant) {
  if (mode === "L2" || mode === "L5") return ENV.global[mode];
  return [...ENV.global.main, ...(ENV.acts[envKey]?.rules || []), ...(variant === "boss" ? ENV.boss : variant === "boss2" ? ENV.boss2 : [])].filter((r) => r.on.includes(mode));
}
export function check(m, envKey, mode, variant) {
  return rulesFor(envKey, mode, variant).map((r) => {
    const v = get(m, r.m), fix = typeof r.fix === "function" ? r.fix(m) : r.fix;
    if (v == null || Number.isNaN(v)) return { ...r, fix, v: "—", res: "SKIP" };
    if (r.skipIf) { const sv = get(m, r.skipIf[0]), op = r.skipIf.length === 3 ? r.skipIf[1] : "<", lim = r.skipIf[r.skipIf.length - 1]; if (op === "<" ? sv < lim : sv > lim) return { ...r, fix, v, res: "SKIP" }; }
    const bad = r.hue ? hueDist(v, r.hue[0]) > r.hue[1] : (r.min != null && v < r.min) || (r.max != null && v > r.max);
    return { ...r, fix, v, res: bad ? r.lvl : "PASS" };
  });
}
const limStr = (r) => (r.hue ? `色相 ${r.hue[0]}±${r.hue[1]}${r.skipIf ? `（${r.skipIf[0]} ${r.skipIf.length === 3 ? r.skipIf[1] : "<"} ${r.skipIf[r.skipIf.length - 1]} 不判）` : ""}` : r.min != null && r.max != null ? `${r.min}–${r.max}` : r.min != null ? `≥ ${r.min}` : `≤ ${r.max}`);
const tempWord = (warm) => (warm > 4 ? "偏暖" : warm < -4 ? "偏冷" : "中性");
// 按显示宽度补齐（全角 2、半角 1）
const dw = (s) => [...String(s)].reduce((n, ch) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u3000-\u303f\u2190-\u21ff\u2200-\u22ff\u2460-\u24ff\u2500-\u257f\u25a0-\u25ff\u2600-\u26ff]/.test(ch) ? 2 : 1), 0);
const padW = (s, n) => String(s) + " ".repeat(Math.max(0, n - dw(s)));
const worstOf = (rows) => (rows.some((r) => r.res === "FAIL") ? "FAIL" : rows.some((r) => r.res === "WARN") ? "WARN" : "PASS");

export function report(m, rows, envKey, mode, variant) {
  const lines = [`\n■ ${m.file}  ${m.size}  ${mode === "comp" ? "合成图" : mode}${variant !== "normal" ? " · " + (variant === "boss2" ? "首领阶段二" : "首领") : ""}  → ${ENV.acts[envKey] ? `第${envKey}幕 ${ENV.acts[envKey].name}` : ""}`];
  const a = m.all;
  lines.push(`  平均明度 L* ${a.L}（标准差 ${a.Lstd}，p0.5/p99.5 ${m.Lp005}/${m.Lp995}）  平均饱和 C* ${a.C}（p95 ${a.Cp95}）  冷暖 b̄ ${a.warm} → ${tempWord(a.warm)}；整体色相 ${a.hue ?? "—"}°，高光色相 ${m.highlight.hue}°（C ${m.highlight.C}，b* ${m.highlight.b}），影色 ${m.shadow.hue}°（L ${m.shadow.L}）`);
  if (m.bands) {
    const Bd = m.bands;
    lines.push(`  分带 L*：天空(56–230) ${Bd.sky.L}｜地点带 ${Bd.horizon.L}｜头胸 ${Bd.chest.L}（p95 ${Bd.chest.Lp95}）｜战斗 ${Bd.battle.L}｜战斗区(230–440) ${Bd.zone.L}${Bd.hand ? `｜手牌 ${Bd.hand.L}` : ""}；后排头部 ${m.backHead.L}（色相 ${m.backHead.hue ?? "—"}，C ${m.backHead.C}），前排头部 ${m.frontHead.L}${m.hudBg ? `；HUD 小部件底 ${m.hudBg.L}` : ""}`);
    lines.push(`  战斗带：标准差 ${m.battle.std}，对比 p95−p5 ${m.battle.contrast}，横向斑块 ${m.battle.span}，纵向落差 ${m.battle.fall}，C ${Bd.battle.C}/p95 ${Bd.battle.Cp95}，敏感窗 C>16 ${Bd.battle.sensOver}%，色相 ${Bd.battle.hue ?? "—"}°`);
    lines.push(`  远景：峰值高出天空 ${m.farPeakOver}，亮团 ${m.farBlobs} 个（最宽 ${m.farBlobMaxW}% 画宽）；地平线 y≈${m.horizonY}（仅参考）；光向 天空 ${m.lightLR.sky} / 地面 ${m.lightLR.ground}（正 = 左亮）${m.boss ? `；首领核心 L ${m.boss.coreL} / C p95 ${m.boss.coreCp95}` : ""}`);
  } else lines.push(`  白加金面积 ${m.whiteGold}%，敏感窗 C>16 ${m.all.sensOver}%`);
  const per = Object.entries(m.prot.per).map(([k, v]) => `${k} ${v.battle != null ? v.battle + "% / " : ""}${v.all}%`).join("，");
  lines.push(`  保护色冲突（${m.bands ? "战斗带 / 全图" : "全层"}）：${per || "无"}`);
  lines.push(`  主色：${m.dominant.map((d) => `${d.hex} ${d.pct}% (L${d.L} C${d.C} h${d.hue})`).join("  ")}`);
  for (const r of rows) lines.push(`  ${r.res.padEnd(4)}  ${String(r.v).padStart(6)}  ${padW(r.id, 22)} ${limStr(r)}${r.res !== "PASS" && r.res !== "SKIP" && r.fix ? "  → " + r.fix : ""}`);
  const worst = worstOf(rows);
  lines.push(`  结论：${worst}${worst === "FAIL" ? "（FAIL 项超过调色能夹回的范围 → 重出；只差一点的先试 --grade）" : ""}`);
  return { text: lines.join("\n"), worst };
}

// 跨幕：每幕取均值，两两全比（不同幕号才比）；天空带 ΔL* < 8 或战斗区 ΔE < 10 判 FAIL
export function crossCheck(items) {
  const by = new Map();
  for (const it of items) { if (!it.m.bands || it.variant !== "normal") continue; const k = it.envKey; if (!by.has(k)) by.set(k, []); by.get(k).push(it.m); }
  const acts = [...by.entries()].map(([k, ms]) => ({ k, num: Number(String(k)[0]), sky: ms.reduce((s, m) => s + m.bands.sky.L, 0) / ms.length, zone: [0, 1, 2].map((j) => ms.reduce((s, m) => s + m.bands.zone.lab[j], 0) / ms.length) }));
  const out = [];
  for (let i = 0; i < acts.length; i++) for (let j = i + 1; j < acts.length; j++) {
    const a = acts[i], b = acts[j]; if (a.num === b.num) continue;
    const dSky = r1(Math.abs(a.sky - b.sky)), dE = r1(Math.hypot(a.zone[0] - b.zone[0], a.zone[1] - b.zone[1], a.zone[2] - b.zone[2]));
    out.push({ pair: `${a.k}↔${b.k}`, dSky, dE, res: dSky >= ENV.cross.skyDL && dE >= ENV.cross.zoneDE ? "PASS" : "FAIL" });
  }
  return out;
}
const crossText = (cross) => ["\n■ 跨幕辨识度（每幕取均值、两两全比：天空带 ΔL* ≥ 8 且战斗区 y 230–440 均色 ΔE ≥ 10）", ...cross.map((c) => `  ${c.res.padEnd(4)}  ${padW("第 " + c.pair + " 幕", 14)} 天空 ΔL* ${String(c.dSky).padStart(5)}   战斗区 ΔE ${String(c.dE).padStart(5)}`)].join("\n");

// ================= 统一调色（离线，写新文件） =================
function houseLook(house, act = {}) {
  const { black, white, chromaMax, shadow, light } = house, { exposure = 0, hueRotate = 0, chromaScale = 1, strength = 1 } = act;
  const cr = Math.cos(hueRotate * Math.PI / 180), sr = Math.sin(hueRotate * Math.PI / 180);
  return (r, g, b) => {
    let [L, A, B] = labF(r, g, b);
    L = Math.min(100, Math.max(0, L + exposure)); [A, B] = [(A * cr - B * sr) * chromaScale, (A * sr + B * cr) * chromaScale];
    L = black + L * (white - black) / 100;
    const C = Math.hypot(A, B); if (C > 1e-6) { const C2 = chromaMax * Math.tanh(C / chromaMax); A *= C2 / C; B *= C2 / C; }
    const ws = sstep(shadow.from, shadow.to, L) * strength; A += ws * shadow.a; B += ws * shadow.b;
    const wl = sstep(light.from, light.to, L) * strength; A *= 1 - wl * light.desat; B *= 1 - wl * light.desat; A += wl * light.a; B += wl * light.b;
    return rgbF(L, A, B);
  };
}
function bakeLut(fn, N = 33) { const lut = new Float32Array(N * N * N * 3); for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) { const o = ((bi * N + gi) * N + ri) * 3, v = fn(ri / (N - 1), gi / (N - 1), bi / (N - 1)); lut[o] = v[0]; lut[o + 1] = v[1]; lut[o + 2] = v[2]; } return { N, lut }; }
function applyLut(img, { N, lut }) {
  const { data } = img, s = N - 1;
  for (let i = 0; i < data.length; i += 4) {
    const x = data[i] / 255 * s, y = data[i + 1] / 255 * s, z = data[i + 2] / 255 * s;
    const x0 = Math.min(s - 1, x | 0), y0 = Math.min(s - 1, y | 0), z0 = Math.min(s - 1, z | 0), fx = x - x0, fy = y - y0, fz = z - z0;
    for (let c = 0; c < 3; c++) {
      const at = (xi, yi, zi) => lut[((zi * N + yi) * N + xi) * 3 + c];
      const c00 = at(x0, y0, z0) * (1 - fx) + at(x0 + 1, y0, z0) * fx, c10 = at(x0, y0 + 1, z0) * (1 - fx) + at(x0 + 1, y0 + 1, z0) * fx;
      const c01 = at(x0, y0, z0 + 1) * (1 - fx) + at(x0 + 1, y0, z0 + 1) * fx, c11 = at(x0, y0 + 1, z0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1, z0 + 1) * fx;
      data[i + c] = Math.round(((c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz) * 255);
    }
  }
}
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / k; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / k; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
function softenBand(img, { y0, y1, feather, contrast, radiusFrac, blurPx }) {
  const { w, h, data } = img, Rr = Math.max(2, Math.round(w * radiusFrac)), br = Math.max(1, Math.round(blurPx * w / 1920));
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(w * h); for (let i = 0; i < w * h; i++) ch[i] = data[i * 4 + c];
    const big = boxBlur(ch, w, h, Rr), small = boxBlur(ch, w, h, br);
    for (let y = 0; y < h; y++) { const t = y / h, m = sstep(y0 - feather, y0 + feather, t) * (1 - sstep(y1 - feather, y1 + feather, t)); if (!m) continue;
      for (let x = 0; x < w; x++) { const i = y * w + x, v = big[i] + contrast * (small[i] - big[i]); data[i * 4 + c] = Math.round(ch[i] + m * (v - ch[i])); } }
  }
}
// 位置相关的 Lab 夹回：头胸带附近曝光平移（羽化）+ 战斗带色度缩放 + 敏感色相窗内 C ≤ 16
function labBandFix(img, { dL, y0, y1, chromaK, by0, by1, feather, sens }) {
  const { w, h, data } = img;
  for (let y = 0; y < h; y++) {
    const t = y / h, we = dL ? sstep(y0 - feather, y0 + feather, t) * (1 - sstep(y1 - feather, y1 + feather, t)) : 0;
    const wb = sstep(by0 - feather, by0 + feather, t) * (1 - sstep(by1 - feather, by1 + feather, t));
    if (!we && !wb) continue;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4; let [L, A, B] = lab8(data[o], data[o + 1], data[o + 2]); L += we * dL;
      let k = 1 - wb * (1 - chromaK); const C = Math.hypot(A, B) * k;
      const cap = SENS_CMAX - 0.8; // 留量化余量
      if (wb && C > cap && inSens(hueOf(A, B), sens)) k *= 1 - wb * (1 - cap / C);
      A *= k; B *= k; const v = rgbF(L, A, B); data[o] = Math.round(v[0] * 255); data[o + 1] = Math.round(v[1] * 255); data[o + 2] = Math.round(v[2] * 255);
    }
  }
}
function grade(inp, out, envKey, layout, { band = true, auto = true } = {}) {
  if (path.resolve(inp) === path.resolve(out)) throw new Error("--grade 的输出不能覆盖原图");
  const t0 = Date.now(), Hs = ENV.house, before = measure(inp, { layout });
  const img = readPng(inp);
  applyLut(img, bakeLut(houseLook(Hs, ENV.acts[envKey]?.grade)));
  const notes = [];
  if (before.bands && band) softenBand(img, Hs.band); // 先降对比再做 Lab 夹回：模糊会把带外的高饱和像素拉回带内
  if (before.bands && auto) {
    const mid = measure(img, { layout, mode: "L0" });
    const cL = mid.bands.chest.L; let dL = cL > 71 ? 71 - cL : cL < 59 ? 59 - cL : 0;
    if (Math.abs(dL) > Hs.exposureMax) { notes.push(`头胸带需要 ${r1(dL)}，超出夹回上限 ±${Hs.exposureMax}，只夹 ${Math.sign(dL) * Hs.exposureMax} → 应重出`); dL = Math.sign(dL) * Hs.exposureMax; }
    const cp = mid.bands.battle.Cp95, chromaK = cp > 23 ? Math.max(0.7, 23 / cp) : 1;
    labBandFix(img, { dL, y0: Hs.exposureBand[0], y1: Hs.exposureBand[1], chromaK, by0: Hs.chromaBand[0], by1: Hs.chromaBand[1], feather: 0.04, sens: sensWindows(loadProtected(true)) });
    notes.push(`头胸带曝光 ${dL ? r1(dL) : 0}，战斗带色度 ×${r1(chromaK * 100) / 100}，敏感窗 C 夹到 ${SENS_CMAX}`);
  }
  writePng(out, img);
  const after = measure(out, { layout });
  return { before, after, notes, ms: Date.now() - t0 };
}

// ================= 色板核对（原 work/art_direction_v1/pal_check.mjs） =================
export function palCheck(pal = loadPalette()) {
  const prot = loadProtected(true), sens = sensWindows(prot), rows = [];
  const battleKeys = ["地点带", "地面", "地面暗部", "雾", "地点雾", "台面", "台面包裹"];
  for (const key of ["1", "2a", "2b", "3", "3b", "4"].filter((k) => pal.acts[k])) for (const [name, hex] of Object.entries(pal.acts[key].pal)) {
    const v = lchOf(hex), issues = [];
    for (const p of prot) if (hueDist(v.h, p.h) < 15 && Math.abs(v.L - p.L) < 15 && v.C > 0.6 * p.C) issues.push(`撞${p.name}`);
    if (battleKeys.includes(name)) { if (v.C > 24) issues.push("战斗带 C>24"); if (v.C > SENS_CMAX && inSens(v.h, sens)) issues.push("敏感窗 C>16"); }
    if (v.L < 12) issues.push("L*<12");
    if (name === "主光") { const cap = key.startsWith("2") ? 18 : 12; if (v.C >= 4 && hueDist(v.h, 91) > 6) issues.push("主光色相出 85–97"); if (v.C > cap) issues.push(`主光 C>${cap}`); }
    rows.push({ act: key, name, hex, L: v.L, C: v.C, h: v.h, issues });
  }
  for (const [name, hex] of Object.entries(pal.global)) { const v = lchOf(hex), issues = []; if (v.L < 12) issues.push("L*<12"); rows.push({ act: "global", name, hex, L: v.L, C: v.C, h: v.h, issues }); }
  return { prot, sens, rows };
}
function palMd(pal = loadPalette()) {
  const keys = ["1", "2a", "2b", "3", "3b", "4"].filter((k) => pal.acts[k]), names = [...new Set(keys.flatMap((k) => Object.keys(pal.acts[k].pal)))];
  const cell = (hex) => { if (!hex) return "—"; const v = lchOf(hex); return `${hex}（${Math.round(v.L)}/${Math.round(v.C)}/h${Math.round(v.h)}）`; };
  const lines = [`| 项（hex（L*/C*/h），由 \`bg_tone_check pal --md\` 打印） | ${keys.map((k) => pal.acts[k].name.replace(/^第.幕 · |^终幕 · /, "")).join(" | ")} |`, `|---|${keys.map(() => "---").join("|")}|`];
  for (const n of names) lines.push(`| ${n} | ${keys.map((k) => cell(pal.acts[k].pal[n])).join(" | ")} |`);
  for (const f of ["bleed", "innerTint", "wallAlpha", "threadAlpha"]) lines.push(`| fold.${f} | ${keys.map((k) => (f === "innerTint" ? cell(pal.acts[k].fold[f]) : pal.acts[k].fold[f])).join(" | ")} |`);
  for (const f of ["lightAlpha", "handDark", "fogAlpha"]) lines.push(`| runtime.${f} | ${keys.map((k) => pal.acts[k].runtime[f]).join(" | ")} |`);
  return lines.join("\n");
}
function palSync(file, pal = loadPalette()) { // 草图里 ACTS[*].pal 与 bg_palette.json 逐项比对
  const html = fs.readFileSync(file, "utf8"), m = html.match(/\/\*PAL-SYNC-BEGIN\*\/([\s\S]*?)\/\*PAL-SYNC-END\*\//);
  if (!m) return [`草图里没有 /*PAL-SYNC-BEGIN*/ … /*PAL-SYNC-END*/ 块`];
  const copy = JSON.parse(m[1]), diffs = [];
  for (const [k, A] of Object.entries(pal.acts)) for (const [n, hex] of Object.entries(A.pal)) if (copy.acts?.[k]?.[n]?.toLowerCase() !== hex.toLowerCase()) diffs.push(`acts.${k}.${n}：json ${hex} / 草图 ${copy.acts?.[k]?.[n] ?? "缺"}`);
  for (const [n, hex] of Object.entries(pal.global)) if (copy.global?.[n] && copy.global[n].toLowerCase() !== hex.toLowerCase()) diffs.push(`global.${n}：json ${hex} / 草图 ${copy.global[n]}`);
  return diffs;
}

// ================= 回验：四幕（含备选）色板合成图（bg_fold verify 调用） =================
export async function verifyAll({ outDir, json = false, mockAct }) {
  const layout = await loadLayout(), pal = loadPalette(), items = [];
  const plan = [["1", "normal"], ["2a", "normal"], ["2b", "normal"], ["3", "normal"], ["3b", "normal"], ["4", "normal"], ["1", "boss"], [pal.choice["2"], "boss"], [pal.choice["3"], "boss"], ["4", "boss"], ["4", "boss2"]];
  for (const [key, variant] of plan) {
    const r = await mockAct(key, { variant, pal }), envKey = r.act.envKey, tag = `act${key}${variant === "normal" ? "" : "_" + variant}`;
    if (outDir) { writePng(path.join(outDir, `mock_${tag}_L0.png`), r.L0); writePng(path.join(outDir, `mock_${tag}_comp.png`), r.comp); }
    for (const [mode, img] of [["L0", r.L0], ["comp", r.comp]]) { const m = measure(img, { mode, variant, layout, name: `mock_${tag}_${mode}` }); items.push({ key, envKey, variant, mode, m, rows: check(m, envKey, mode, variant) }); }
    for (const [ly, img] of [["L2", r.L2], ["L5", r.L5]]) if (variant === "normal") { const m = measure(img, { mode: "layer", layout, name: `mock_${tag}_${ly}` }); items.push({ key, envKey, variant, mode: ly, m, rows: check(m, envKey, ly, variant) }); }
  }
  const comps = items.filter((i) => i.mode === "comp");
  const cross = crossCheck(comps.map((c) => ({ ...c, envKey: c.key === "3b" ? "3b" : c.envKey })));
  let worst = "PASS"; for (const it of items) { const wv = worstOf(it.rows); if (wv === "FAIL" || (wv === "WARN" && worst === "PASS")) worst = wv; }
  if (cross.some((c) => c.res === "FAIL")) worst = "FAIL";
  if (json) { console.log(JSON.stringify({ envelope: ENV.version, items: items.map((i) => ({ key: i.key, variant: i.variant, mode: i.mode, metrics: i.m, rules: i.rows.map(({ id, v, res }) => ({ id, v, res })) })), cross, worst }, null, 1)); return { worst }; }
  console.log(`色板合成图回验（${ENV.version}；背景几何来源：${layout.bgSource}）`);
  console.log(`  ${padW("图", 26)} 天空  地点  头胸  后头  战斗C/p95/敏感  手牌  HUD底  全图C  冷暖   战斗色相 高光(h/C)  影色  结论`);
  for (const it of items) {
    const m = it.m, B = m.bands, bad = it.rows.filter((r) => r.res === "FAIL" || r.res === "WARN").map((r) => `${r.res === "FAIL" ? "✗" : "△"}${r.id} ${r.v}`);
    const s = B ? `${String(B.sky.L).padStart(5)} ${String(B.horizon.L).padStart(5)} ${String(B.chest.L).padStart(5)} ${String(m.backHead.L).padStart(5)}  ${B.battle.C}/${B.battle.Cp95}/${B.battle.sensOver}`.padEnd(46) + ` ${String(B.hand?.L ?? "—").padStart(5)} ${String(m.hudBg?.L ?? "—").padStart(5)}  ${String(m.all.C).padStart(5)} ${String(m.all.warm).padStart(5)}  ${String(B.zone.hue).padStart(5)}  ${m.highlight.hue}/${m.highlight.C}/b${m.highlight.b}`.padEnd(30) + `${m.shadow.hue}`
      : `L ${m.all.L}  C ${m.all.C}/p95 ${m.all.Cp95}  敏感 ${m.all.sensOver}%  白金 ${m.whiteGold ?? "—"}%  影 ${m.shadow.hue}`;
    console.log(`  ${padW(`${it.key}${it.variant === "normal" ? "" : "·" + it.variant} ${it.mode}`, 26)} ${s}  ${worstOf(it.rows)}${bad.length ? "  " + bad.join("；") : ""}`);
  }
  console.log("\n  战斗区（y 230–440、x 170–1430）均色 L/a/b：" + comps.filter((c) => c.variant === "normal").map((c) => `${c.key} ${c.m.bands.zone.lab.map((v) => r1(v)).join("/")}`).join("｜"));
  console.log(crossText(cross));
  console.log(`\n总结论：${worst}`);
  return { worst, items, cross };
}

// ================= CLI =================
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const VALUED = new Set(["--act", "--layer", "--variant", "--ref", "--grade", "--l0", "--l1", "--l2", "--l5", "--save", "--sync"]);
  const pos = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && VALUED.has(argv[i - 1])));
  const pal = loadPalette();
  const actOf = (a) => { if (a == null) return null; const ra = resolveAct(a, pal); if (!ENV.acts[ra.envKey]) { console.error(`幕号 "${a}" 不存在；可用：1、2（= ${pal.choice["2"]}）、2a、2b、3、3b、4`); process.exit(2); } return ra; };
  const variant = opt("--variant", "normal"); if (!["normal", "boss", "boss2"].includes(variant)) { console.error(`--variant 只能是 normal / boss / boss2`); process.exit(2); }
  const layout = await loadLayout();
  if (pos[0] === "envelope") {
    const row = (scope, r) => `| ${scope} | ${r.id} | \`${r.m}\` | ${limStr(r)} | ${r.lvl} | ${r.on.join(" / ")} |`;
    const out = [`包络 ${ENV.version}（tools/bg_tone_check.mjs 的 ENV；适用：L0 = 单张 L0 只量 y<440，comp = 合成图）`, "", "| 范围 | 规则 | 指标 | 限值 | 级别 | 适用 |", "|---|---|---|---|---|---|"];
    for (const r of ENV.global.main) out.push(row("全局", r));
    for (const ly of ["L2", "L5"]) for (const r of ENV.global[ly]) out.push(row(`全局 ${ly}`, { ...r, on: [ly] }));
    for (const k of ["1", "2a", "2b", "3", "4"]) for (const r of ENV.acts[k].rules) out.push(row(`第${k}幕`, r)); // 对象里数字键会被排到前面，按幕序打印
    for (const r of ENV.boss) out.push(row("首领房", r)); for (const r of ENV.boss2) out.push(row("首领阶段二", r));
    out.push(`| 跨幕 | 天空带两两 | \`bands.sky.L\` | ΔL* ≥ ${ENV.cross.skyDL} | FAIL | comp / L0 |`, `| 跨幕 | 战斗区两两 | \`bands.zone.lab\` | ΔE ≥ ${ENV.cross.zoneDE} | FAIL | comp / L0 |`);
    console.log(out.join("\n"));
  } else if (pos[0] === "pal") {
    if (opt("--sync")) { const d = palSync(opt("--sync"), pal); console.log(d.length ? `草图色板与 bg_palette.json 不一致 ${d.length} 处：\n  ${d.join("\n  ")}` : "草图色板与 bg_palette.json 一致"); process.exitCode = d.length ? 1 : 0; }
    else if (argv.includes("--md")) console.log(palMd(pal));
    else {
      const { prot, sens, rows } = palCheck(pal);
      console.log("保护色（tokens.css）："); for (const p of prot) console.log(`  ${padW(p.name, 10)} ${p.hex}  L${r1(p.L)} C${r1(p.C)} h${Math.round(p.h)}  冲突区 h${Math.round((p.h + 345) % 360)}–${Math.round((p.h + 15) % 360)} L${Math.round(p.L - 15)}–${Math.round(p.L + 15)} C>${r1(0.6 * p.C)}${p.sens ? "  ← 敏感窗（C ≤ 16）" : ""}`);
      let cur = "", bad = 0;
      for (const r of rows) { if (r.act !== cur) { cur = r.act; console.log(`\n${cur === "global" ? "全局" : pal.acts[cur].name}`); } if (r.issues.length) bad++; console.log(`  ${padW(r.name, 10)} ${r.hex}  L${String(r1(r.L)).padStart(5)} C${String(r1(r.C)).padStart(5)} h${String(Math.round(r.h)).padStart(4)}${r.issues.length ? "  ✗ " + r.issues.join("，") : ""}`); }
      console.log(`\n${bad ? `有 ${bad} 个色值不过` : "色板全部通过"}（敏感窗：${sens.map((s) => `${s.name} h${Math.round(s.h)}±15`).join("、")}）`); process.exitCode = bad ? 1 : 0;
    }
  } else if (pos[0] === "head") {
    const img = readPng(pos[1]), box = alphaBox(img, 200);
    for (const [nm, y0, y1] of [["头部(上30%)", 0, 0.3], ["身体(30–80%)", 0.3, 0.8]]) {
      const Ls = []; for (let y = box.y + Math.floor(box.h * y0); y < box.y + Math.floor(box.h * y1); y += 2) for (let x = box.x; x < box.x + box.w; x += 2) { const o = (y * img.w + x) * 4; if (img.data[o + 3] < 200) continue; Ls.push(lab8(img.data[o], img.data[o + 1], img.data[o + 2])[0]); }
      Ls.sort((a, b) => a - b); const qq = (p) => r1(q(Ls, p)), lt = Ls.filter((v) => v > 70), dk = Ls.filter((v) => v < 40);
      console.log(`${nm}: n=${Ls.length} L p10/p50/p90 ${qq(.1)}/${qq(.5)}/${qq(.9)}；L>70 占 ${Math.round(lt.length / Ls.length * 100)}%（均 ${r1(lt.reduce((s, v) => s + v, 0) / (lt.length || 1))}）；L<40 占 ${Math.round(dk.length / Ls.length * 100)}%（均 ${r1(dk.reduce((s, v) => s + v, 0) / (dk.length || 1))}）`);
    }
  } else if (pos[0] === "lut") {
    const ra = actOf(opt("--act", null) ?? (() => { console.error("lut 需要 --act"); process.exit(2); })()), file = pos[1]; if (!file) { console.error("用法：lut --act N <out.cube>"); process.exit(2); }
    const { N, lut } = bakeLut(houseLook(ENV.house, ENV.acts[ra.envKey]?.grade));
    const lines = [`TITLE "twin-spire house look act${ra.envKey}"`, `LUT_3D_SIZE ${N}`, "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 1 1 1"];
    for (let i = 0; i < N * N * N; i++) lines.push(`${lut[i * 3].toFixed(6)} ${lut[i * 3 + 1].toFixed(6)} ${lut[i * 3 + 2].toFixed(6)}`);
    fs.writeFileSync(file, lines.join("\n") + "\n"); console.log(`wrote ${file}`);
  } else if (pos[0] === "composite") {
    const ra = actOf(opt("--act", null)); if (!ra || !opt("--l0")) { console.error("用法：composite --act N --l0 L0.png [--l1 a,b] [--l2 L2.png] [--l5 L5.png[,右.png]] [--variant boss|boss2] [--save 合成.png]"); process.exit(2); }
    const split = (k) => (opt(k) ? opt(k).split(",") : []);
    const img = await composite({ l0: opt("--l0"), l1: split("--l1"), l2: opt("--l2", null), l5: split("--l5"), act: ra.palKey, boss: variant === "normal" ? null : variant, pal });
    if (opt("--save")) writePng(opt("--save"), img);
    const m = measure(img, { mode: "comp", variant, layout, name: `合成(${path.basename(opt("--l0"))})` }), rows = check(m, ra.envKey, "comp", variant), rep = report(m, rows, ra.envKey, "comp", variant);
    if (argv.includes("--json")) console.log(JSON.stringify({ envelope: ENV.version, metrics: m, rules: rows.map(({ id, v, res }) => ({ id, v, res })), worst: rep.worst }, null, 1)); else console.log(rep.text + `\n\n总结论：${rep.worst}`);
    process.exitCode = rep.worst === "FAIL" ? 1 : 0;
  } else if (opt("--grade")) {
    const ra = actOf(opt("--act", null)); if (!ra) { console.error("--grade 需要 --act"); process.exit(2); }
    const r = grade(pos[0], opt("--grade"), ra.envKey, layout, { band: !argv.includes("--no-band"), auto: !argv.includes("--no-auto") });
    const mode = r.before.bands ? "L0" : opt("--layer", "L2");
    console.log(`调色：${pos[0]} → ${opt("--grade")}（${r.ms} ms；原图未改）\n  ${r.notes.join("；")}`);
    let after = "PASS";
    for (const [tag, m] of [["调色前", r.before], ["调色后", r.after]]) { const rep = report(m, check(m, ra.envKey, mode, variant), ra.envKey, mode, variant); console.log(`\n—— ${tag} ——${rep.text}`); if (tag === "调色后") after = rep.worst; }
    console.log(`\n总结论（调色后）：${after}${after === "FAIL" ? " → 调色救不回来，按 FAIL 项重出" : ""}`);
    process.exitCode = after === "FAIL" ? 1 : 0;
  } else if (pos.length) {
    const ref = opt("--ref", null), json = argv.includes("--json"), results = [];
    const lay = opt("--layer", null); if (lay && !["L0", "L2", "L5"].includes(lay)) { console.error("--layer 只能是 L0 / L2 / L5"); process.exit(2); }
    let worst = "PASS";
    for (const p of pos) {
      const at = p.lastIndexOf("@"), file = at > 2 ? p.slice(0, at) : p, actIn = at > 2 ? p.slice(at + 1) : opt("--act", null);
      const m0 = measure(file, { variant, ref, layout }), mode = m0.mode === "L0" ? "L0" : (lay && lay !== "L0" ? lay : "L2");
      if (mode === "L0" && actIn == null) { console.error(`${file} 是 L0，但没给 --act 也没写 @幕（例：${path.basename(file)}@2）。不同幕的包络差一半规则，不猜。`); process.exit(2); }
      const ra = actIn != null ? actOf(actIn) : { envKey: null }, rows = check(m0, ra.envKey, mode, variant);
      results.push({ envKey: ra.envKey, variant, m: m0, rows });
      const rep = report(m0, rows, ra.envKey, mode, variant);
      if (!json) console.log(rep.text);
      if (rep.worst === "FAIL" || (rep.worst === "WARN" && worst === "PASS")) worst = rep.worst;
    }
    const cross = crossCheck(results);
    if (cross.length && !json) console.log(crossText(cross));
    if (cross.some((c) => c.res === "FAIL")) worst = "FAIL";
    if (json) console.log(JSON.stringify({ envelope: ENV.version, results: results.map((r) => ({ act: r.envKey, metrics: r.m, rules: r.rows.map(({ id, m, v, res }) => ({ id, m, v, res })) })), cross, worst }, null, 1));
    else console.log(`\n总结论：${worst}`);
    process.exitCode = worst === "FAIL" ? 1 : 0;
  } else {
    console.log("用法：<png[@幕]>... --act N [--layer L0|L2|L5] [--variant boss] [--ref 参照.png] [--json] | composite --act N --l0 … | <png> --act N --grade <out.png> | lut --act N <out.cube> | envelope | pal [--md|--sync index.html] | head <Q版.png>");
    process.exitCode = 2;
  }
}
