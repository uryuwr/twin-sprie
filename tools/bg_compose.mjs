// 战斗远景离线合成（世界美术主基调 v1.1 §6.2 入库）：生图 L0 + 程序穹顶 / 两侧壁贴回 + 战斗带统一处理 + 四幕统一调色；L1 碎片单切件、收边、调色、摆位。
// 只依赖 tools/png.mjs、tools/bg_lib.mjs、tools/bg_fold.mjs、tools/bg_tone_check.mjs（都是 node 内置模块之上的本工程脚本）；单进程，不开浏览器，原图不改。
// 规范：D:\workspace\html\doc\twin-spire\art\世界美术主基调_v1.md（§2.1 几何、§2.3 明度、§2.4 饱和、§4 色彩脚本、§6.2 入库）；色板 = tools/bg_palette.json；包络 = bg_tone_check 的 ENV；坐标 = src/battle/layout.js。
// 用法（在 D:\workspace\html\twin-spire 下运行）：
//   node tools/bg_compose.mjs [all|1|2|3|4 ...] [--src <原图目录>] [--out <输出目录>] [--debug]
//        → <out>/act<N>_L0.png（1920×1080 不透明）、act<N>_L1.png（1920×1080 透明，普通战：两个碎片区）、act<N>_L1_boss.png（首领房：只有左碎片区）、backgrounds.json（每幕接入参数）
//        每张 L0 跑 bg_tone_check 的单张 L0 包络 + 四幕跨幕两两比较；L1 跑合成图包络（L0 + L1 + 运行时层，无 L2 / L5，只作参考）。有 FAIL 退出码 1。
//   node tools/bg_compose.mjs sheet [--out <输出目录>]   → work/shots/bg_compose_before_after.png（原图 / 处理后 + 四幕并排 + 去色）、work/shots/bg_compose_actors_act1.png（第一幕叠角色与 HUD）
// 每幕参数在 ACTS 里（原图文件、地平线重映射、明度 / 色相目标）；改参数只改这里。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { readPng, resize, alphaBox } from "./png.mjs";
import { W as DW, H as DH, ROOT, lab8, rgbF, hexLab, hueOf, hueDist, sstep, r1, q, loadPalette, resolveAct, loadLayout, loadProtected, sensWindows, inSens, SENS_CMAX, composite, layer } from "./bg_lib.mjs";
import { drawTemplate, domeCompose } from "./bg_fold.mjs";
import { ENV, measure, check, report, crossCheck } from "./bg_tone_check.mjs";

const OW = 1920, OH = 1080, SC = OW / DW; // 输出 1920×1080；SC = 输出像素 / 设计像素
const SRC_DIR = "D:/workspace/html/doc/twin-spire/art/场景_v1";
const OUT_DIR = path.join(ROOT, "assets", "backgrounds");
const SHOTS = path.join(ROOT, "work", "shots");

// ================= 每幕参数 =================
// remap：设计坐标的纵向重映射，把原图地平线 hs 拉到规范的 y 330、原图景物顶 sTop 放到 tTop（地点带 230–330；只有塔 / 环能升到 230）。
//        t ≥ 330：s = hs + (t − 330)·(900 − hs)/570；t < 330：s = sTop + (t − tTop)·(hs − sTop)/(330 − tTop)。原图地平线量法：x 300–1300 行均值 L* 的雾带峰值（work/bg_compose/probe.mjs）。
// featherY：穹顶贴回羽化的下沿（规范 200–228；真图景物顶下移后放到 236–244，让地点雾自然升进穹顶，不切出一条横线）；
// chestT：头胸带（y 290–520，合成图口径，单张 L0 量 290–440）目标 L*；locT：地点带（y 250–330、x 170–1430）目标 L*；zoneHue / zoneC：战斗区（y 230–440、x 170–1430）均色的目标色相与色度（色相 = 包络里本幕战斗区色相窗中心）。
const ACTS = {
  1: { l0: "act1_L0_v2.png", l1: "act1_L1.png", remap: { sTop: 246, hs: 386, tTop: 242 }, featherY: 244, chestT: 62, locT: 60, zoneHue: 172, zoneC: 12, ice: false },
  2: { l0: "act2_L0.png", l1: "act2_L1_v2.png", remap: { sTop: 230, hs: 330, tTop: 230 }, featherY: 236, chestT: 63, locT: 61, zoneHue: 40, zoneC: 9, ice: false },
  3: { l0: "act3_L0_v2.png", l1: "act3_L1.png", remap: { sTop: 283, hs: 368, tTop: 248 }, featherY: 244, chestT: 61, locT: 59, zoneHue: 232, zoneC: 10, ice: true },
  4: { l0: "act4_L0.png", l1: "act4_L1.png", remap: { sTop: 288, hs: 422, tTop: 242 }, featherY: 244, chestT: 63, locT: 59, zoneHue: 298, zoneC: 11.5, ice: true },
};
// 全幕共用的处理参数（四幕同一套，保证统一）
const P = {
  wallPadR: 0,          // 右侧壁条带向内多盖的设计 px（原图右侧光环在 x 1394–1430 时用；0 = 按规范 x > 1430）
  blurR: 30,            // 低频（斑块）分离：三次盒式模糊半径（输出像素）≈ σ 30 px
  kLowBattle: 0.2,      // 战斗带（y ≥ 300）低频横向起伏保留比例（去斑块）
  kLowScene: 0.8,       // 地点带（y 236–300）低频横向起伏保留比例（保留景物明暗）
  detGain: 0.85,        // 战斗带中高频纹理增益
  detClip: 7,           // 战斗带中高频纹理软限幅（L*），压强边
  kneeK: 60, kneeM: 72, // 地点带以下高光软压：L > K 时压向 M（地平线雾带不发白）
  fogSigma: 30,         // 地平线雾带压暗的高斯半宽（设计 px，中心 y 330）
  backHeadT: 63,        // 后排头部区目标上限（≤ 66 目标、72 硬线，留 3 的余量）
  battleCp95: 21,       // 战斗带 C p95 目标（上限 24）
  rimDark: 0.22,        // 碎地边缘（x < 120 / x > 1480，y ≥ 330）向 innerTint 收的 α
  wallFeather: 44,      // 两侧壁内缘向场内的羽化宽度（设计 px；规范 24 px 是向外羽化，真图上会切出一道竖直硬边）
  wallCurve: 80,        // 壁内缘在 y 56 处比 y 330 处再向内弯多少（设计 px，二次曲线；y 200 处约 18），读成"卷到地平线"的弧壁而不是矩形；穹顶里的壁色也按这条弧线染
  footFog: 0.5,         // 壁脚（y 255–330）向本幕地平线雾色收的比例（真图的壁脚都有雾光；也让壁脚和地点带的明度接上）
  arcClip: 4,           // 原图光环压制：壁内缘两侧的细亮线 L 压到"大半径均值 + arcClip"
  handT: { 1: 45, 2: 38, 3: 33, 4: 30 },
  shadowPush: 0,        // （默认关：第一幕暗草推不到 h 290，反而让终幕更冷）地点带以下暗部（L* 56 → 40 渐强）再推一次深空靛（a +2.5、b −6，与母版调色同向）：影色统一为深空靛
  groundC: { 4: 0.82 }, // y ≥ 440 的色度倍率（终幕地面蓝紫偏饱和，合成图冷暖 b̄ 低于 −15）
  expoMax: 18,          // 头胸带曝光平移上限（L*）。三、终幕原图地面偏暗（290–520 均值 52），色彩脚本的地面是 L* 66，要抬 10 以上
  warmHi: 1,            // 地点带以下最亮 0.5% 的 b* 拉到 ≥ 1（主光是淡金白族，原图冰面 / 白瓷高光偏冷）
  kV: 0.3,              // y 340–676 纵向落差压掉的比例（地平线亮、近处暗的落差太大时合成图战斗带标准差超 10） // L0 在 y 676–900 的目标均值（合成后叠手牌带压暗仍 ≥ 包络下限；游戏里这片大部分被 L2 / L5 / 手牌盖住）
  battleCmean: 12.5,    // y 300–676 的平均 C 上限（合成图战斗带均值 ≤ 16、本幕全图平均 C 目标）
};

// ================= 小工具 =================
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
  for (let y = 0; y < h; y++) { const o = y * w; let s = 0; for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { tmp[o + x] = s / k; s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / k; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
const gauss = (src, w, h, r) => boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
// PNG 写出（RGB 或 RGBA，Paeth 滤波 + zlib 9，比 png.mjs 的无滤波版小一半左右；png.mjs 的 readPng 可读）
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (buf) => { let c = -1; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(type, "ascii"), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
export function writePngZ(file, { w, h, data }, alpha = true) {
  const ch = alpha ? 4 : 3, stride = w * ch, raw = Buffer.alloc((stride + 1) * h), prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) cur[x * ch + c] = data[(y * w + x) * 4 + c];
    const o = y * (stride + 1); raw[o] = 4;
    for (let i = 0; i < stride; i++) { const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); raw[o + 1 + i] = (cur[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
    prev.set(cur);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
}
// 全局母版调色（与 bg_tone_check 的 houseLook 同一组参数 ENV.house，直接在 Lab 里做）：黑白场、色度软压、暗部推深空靛、高光收淡金白
function houseLab(L, A, B, house = ENV.house) {
  const { black, white, chromaMax, shadow, light } = house;
  L = black + L * (white - black) / 100;
  const C = Math.hypot(A, B); if (C > 1e-6) { const C2 = chromaMax * Math.tanh(C / chromaMax); A *= C2 / C; B *= C2 / C; }
  const ws = sstep(shadow.from, shadow.to, L); A += ws * shadow.a; B += ws * shadow.b;
  const wl = sstep(light.from, light.to, L); A *= 1 - wl * light.desat; B *= 1 - wl * light.desat; A += wl * light.a; B += wl * light.b;
  return [L, A, B];
}
const SENS = sensWindows(loadProtected(true)), SENS_CAP = SENS_CMAX - 0.8; // 敏感色相窗（每次从 tokens.css 读）；夹到 15.2 留量化余量
const inSensWide = (h) => SENS.some((w) => hueDist(h, w.h) < 17); // 窗口两侧各多留 2°：缩放 / 8 位量化会让色相漂进窗里
function sensClamp(A, B) { const C = Math.hypot(A, B); if (C > SENS_CAP && inSensWide(hueOf(A, B))) { const k = SENS_CAP / C; return [A * k, B * k]; } return [A, B]; }
const toLabArrays = (img) => { const n = img.w * img.h, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n); for (let i = 0; i < n; i++) { const o = i * 4, v = lab8(img.data[o], img.data[o + 1], img.data[o + 2]); L[i] = v[0]; A[i] = v[1]; B[i] = v[2]; } return { L, A, B }; };
const yd = (y) => (y + 0.5) / SC, xd = (x) => (x + 0.5) / SC; // 输出像素 → 设计坐标

// ================= L0 =================
function makeRemap({ sTop, hs, tTop }) {
  const k1 = (hs - sTop) / (330 - tTop), k2 = (900 - hs) / (900 - 330);
  return (t) => (t >= 330 ? hs + (t - 330) * k2 : sTop + (t - tTop) * k1);
}
// 两侧壁内缘（设计坐标）：x = 170 / 1430 在 y 330，往上按二次曲线向内弯（y 56 处 wallCurve）；y 330 以下没有壁
const wallEdge = (t) => P.wallCurve * Math.max(0, Math.min(1.2, (330 - t) / 274)) ** 2;
function wallMaskSoft(bg, s, t) {
  const d = bg.domePaste, e = wallEdge(t), mL = 1 - sstep(d.wallX0 + e - 8, d.wallX0 + e + P.wallFeather - 8, s), mR = sstep(d.wallX1 - e - P.wallFeather + 8, d.wallX1 - e + 8, s);
  return Math.max(mL, mR) * (1 - sstep(d.wallY - 8, d.wallY, t));
}
function remapRows(src, remap) { // 只做纵向重映射（双线性），横向不动
  const out = new Uint8Array(OW * OH * 4), sw = src.w, ssc = src.h / DH;
  for (let y = 0; y < OH; y++) {
    const sy = clamp(remap(yd(y)) * ssc - 0.5, 0, src.h - 1), y0 = Math.floor(sy), y1 = Math.min(src.h - 1, y0 + 1), f = sy - y0;
    for (let x = 0; x < OW; x++) { const sx = Math.min(sw - 1, Math.round((x + 0.5) * sw / OW - 0.5)), o0 = (y0 * sw + sx) * 4, o1 = (y1 * sw + sx) * 4, o = (y * OW + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(src.data[o0 + c] * (1 - f) + src.data[o1 + c] * f); out[o + 3] = 255; }
  }
  return { w: OW, h: OH, data: out };
}
const regionMean = (arr, x0, y0, x1, y1) => { let s = 0, c = 0; for (let y = Math.round(y0 * SC); y < Math.round(y1 * SC); y++) for (let x = Math.round(x0 * SC); x < Math.round(x1 * SC); x++) { s += arr[y * OW + x]; c++; } return s / c; };

export async function composeL0(actNum, { srcDir = SRC_DIR, debug = false } = {}) {
  const cfg = ACTS[actNum], pal = loadPalette(), ra = resolveAct(String(actNum), pal), Apal = pal.acts[ra.palKey], layout = await loadLayout(), bg = layout.bg;
  const t0 = cfg.remap.tTop - 6; // 景物顶上方一点：曝光 / 地点带 / 去斑块都从这里往下才开始（再往上是穹顶羽化区，不能被曝光抬成一条亮带）
  const notes = [], n = OW * OH, rowsOf = (t0, t1, fn) => { for (let y = Math.max(0, Math.round(t0 * SC)); y < Math.min(OH, Math.round(t1 * SC)); y++) fn(y, yd(y)); };
  // 1) 纵向重映射：地平线 → y 330，景物顶 → tTop
  const src = readPng(path.join(srcDir, cfg.l0));
  const rm = remapRows(src, makeRemap(cfg.remap));
  // 2) Lab + 全局母版调色
  const { L, A, B } = toLabArrays(rm);
  for (let i = 0; i < n; i++) { const v = houseLab(L[i], A[i], B[i]); L[i] = v[0]; A[i] = v[1]; B[i] = v[2]; }
  let Lb = gauss(L, OW, OH, P.blurR), Ab = gauss(A, OW, OH, P.blurR), Bb = gauss(B, OW, OH, P.blurR);
  // 3) 原图光环压制：壁内缘 ±90 px 内，比大半径均值亮 arcClip 以上的细亮线压回去（色度一起收向均值）
  // 参考 = 这一行场内（x 320–1280）的中位数：光环是一整条宽亮带，大半径均值也被它抬亮，只能对场内中位数限幅
  rowsOf(150, 350, (y, t) => { const wy = sstep(150, 190, t) * (1 - sstep(335, 350, t)), row = []; for (let x = Math.round(320 * SC); x < Math.round(1280 * SC); x += 4) row.push(L[y * OW + x]); row.sort((a, b) => a - b); const cap = q(row, 0.5) + P.arcClip;
    let sa = 0, sb = 0; for (let x = Math.round(320 * SC); x < Math.round(1280 * SC); x += 4) { sa += A[y * OW + x]; sb += B[y * OW + x]; } sa /= row.length; sb /= row.length;
    for (let x = 0; x < OW; x++) { const s = xd(x), d = Math.min(Math.abs(s - 170 - wallEdge(t)), Math.abs(s - 1430 + wallEdge(t))), w = wy * (1 - sstep(70, 110, d)); if (!w) continue; const i = y * OW + x, over = L[i] - cap, k = w * (over > 0 ? Math.max(0.6, Math.min(1, over / 8)) : 0.6); if (over > 0) L[i] -= w * over; A[i] += k * (sa - A[i]); B[i] += k * (sb - B[i]); } });
  Lb = gauss(L, OW, OH, P.blurR);
  // 4) 战斗带去斑块：低频（σ≈30 px）的横向起伏按行均值压到 kLow，中高频纹理保留并软限幅；整行同一套参数（不分中间 / 边缘，免得出竖条）
  const xa = Math.round(170 * SC), xb = Math.round(1430 * SC);
  rowsOf(t0 - 8, 900, (y, t) => {
    const wD = sstep(t0 + 4, 300, t), kLow = P.kLowScene + (P.kLowBattle - P.kLowScene) * wD, gain = 1 + (P.detGain - 1) * wD, clip = 14 + (P.detClip - 14) * wD, kAB = 1 - 0.4 * wD;
    let sL = 0, sA = 0, sB = 0; for (let x = xa; x < xb; x++) { const i = y * OW + x; sL += Lb[i]; sA += Ab[i]; sB += Bb[i]; }
    const m = xb - xa, rL = sL / m, rA = sA / m, rB = sB / m, w = sstep(t0 - 8, t0 + 4, t);
    for (let x = 0; x < OW; x++) {
      const i = y * OW + x, det = L[i] - Lb[i], detN = clip * Math.tanh(det * gain / clip);
      const Ln = rL + (Lb[i] - rL) * kLow + detN, An = rA + (Ab[i] - rA) * kAB + (A[i] - Ab[i]), Bn = rB + (Bb[i] - rB) * kAB + (B[i] - Bb[i]);
      L[i] += w * (Ln - L[i]); A[i] += w * (An - A[i]); B[i] += w * (Bn - B[i]);
    }
  });
  // 5) 明度：地点带以下高光软压（雾带不发白）→ 交替做"头胸带曝光对到 chestT"和"后排头部区超出时压地平线雾带（高斯，中心 y 330）"，收敛到两者同时满足
  const K = P.kneeK, M = P.kneeM, knee = () => rowsOf(t0, 900, (y, t) => { const w = sstep(t0, t0 + 20, t); for (let x = 0; x < OW; x++) { const i = y * OW + x, l = L[i]; if (l > K) L[i] = l + w * (K + (M - K) * Math.tanh((l - K) / (M - K)) - l); } });
  knee();
  // 纵向落差：y 340–676 每行均值向带均值收 kV
  { const rm = []; let tot = 0, c = 0; rowsOf(340, 676, (y) => { let s2 = 0; for (let x = xa; x < xb; x++) s2 += L[y * OW + x]; rm[y] = s2 / (xb - xa); tot += rm[y]; c++; }); const mean = tot / c;
    rowsOf(330, 760, (y, t) => { const r = rm[clamp(y, Math.round(340 * SC), Math.round(676 * SC) - 1)], w = sstep(330, 350, t) * (1 - sstep(676, 760, t)) * P.kV, d = w * (mean - r); for (let x = 0; x < OW; x++) L[y * OW + x] += d; }); }
  const bh = layout.backHead, chest0 = regionMean(L, 0, 290, 1600, 520), bh0 = regionMean(L, bh.x, bh.y, bh.x + bh.w, bh.y + bh.h), loc0 = regionMean(L, 170, 250, 1430, 330);
  let expo = 0, fog = 0, loc = 0;
  const locW = (t) => sstep(t0, t0 + 16, t) * (1 - sstep(318, 342, t)), expW = (t) => sstep(t0, t0 + 24, t);
  const gW = (t) => Math.exp(-(((t - 330) / P.fogSigma) ** 2));
  const bhW = (() => { let s = 0, c = 0; for (let t = bh.y; t < bh.y + bh.h; t++) { s += gW(t); c++; } return s / c; })();
  for (let it = 0; it < 6; it++) {
    const dLoc = clamp(cfg.locT - regionMean(L, 170, 250, 1430, 330), -16 - loc, 6 - loc);
    if (Math.abs(dLoc) > 0.05) { loc += dLoc; rowsOf(t0, 345, (y, t) => { const g = dLoc * locW(t); for (let x = 0; x < OW; x++) L[y * OW + x] += g; }); }
    const dE = clamp(cfg.chestT - regionMean(L, 0, 290, 1600, 520), -P.expoMax - expo, P.expoMax - expo);
    if (Math.abs(dE) > 0.05) { expo += dE; rowsOf(t0, 900, (y, t) => { const w = expW(t) * dE; for (let x = 0; x < OW; x++) L[y * OW + x] += w; }); }
    const over = regionMean(L, bh.x, bh.y, bh.x + bh.w, bh.y + bh.h) - P.backHeadT;
    if (over > 0.05) { const f = over / bhW; fog += f; rowsOf(230, 430, (y, t) => { const g = f * gW(t); for (let x = 0; x < OW; x++) L[y * OW + x] -= g; }); }
    else if (Math.abs(dE) <= 0.05 && Math.abs(dLoc) <= 0.05) break;
  }
  // 手牌带（y 676–900）抬到 handT：游戏里叠了手牌带压暗后仍不低于包络下限
  { const hb = regionMean(L, 0, 676, 1600, 900), d = P.handT[actNum] - hb; if (Math.abs(d) > 0.5) rowsOf(560, 900, (y, t) => { const w = sstep(560, 700, t) * d, kc = 1 + Math.max(0, w) / hb * 0.6; for (let x = 0; x < OW; x++) { const i = y * OW + x; L[i] += w; A[i] *= kc; B[i] *= kc; } }); notes.push(`手牌带 ${r1(hb)} → ${P.handT[actNum]}`); }
  knee(); // 曝光之后再压一次高光（曝光会把雾带重新推过膝点）
  notes.push(`头胸带(290–520) ${r1(chest0)}，地点带 ${r1(loc0)}，后排头部 ${r1(bh0)} → 曝光 ${r1(expo)}，地点带 ${r1(loc)}，地平线雾带压暗峰值 ${r1(fog)}`);
  // 6) 色度：战斗带 p95 → battleCp95、y 300–676 均值 ≤ battleCmean；战斗区均色推向本幕色相窗中心（整片平移 a/b）；敏感窗最后统一夹
  { const Cs = []; let cs = 0, cn = 0; rowsOf(300, 676, (y, t) => { for (let x = 0; x < OW; x += 2) { const i = y * OW + x, c = Math.hypot(A[i], B[i]); if (t < 440) Cs.push(c); cs += c; cn++; } }); Cs.sort((a, b) => a - b);
    const p95 = q(Cs, 0.95), k = Math.min(1, P.battleCp95 / p95, P.battleCmean / (cs / cn));
    if (k < 1) rowsOf(t0, 900, (y, t) => { const w = sstep(t0, t0 + 30, t) * (1 - k); for (let x = 0; x < OW; x++) { const i = y * OW + x; A[i] *= 1 - w; B[i] *= 1 - w; } });
    let sa = 0, sb = 0, c = 0; rowsOf(230, 440, (y) => { for (let x = Math.round(170 * SC); x < Math.round(1430 * SC); x++) { const i = y * OW + x; sa += A[i]; sb += B[i]; c++; } });
    sa /= c; sb /= c; const hr = cfg.zoneHue * Math.PI / 180, ta = cfg.zoneC * Math.cos(hr), tb = cfg.zoneC * Math.sin(hr), da = ta - sa, db = tb - sb;
    rowsOf(t0, 900, (y, t) => { const w = sstep(t0, t0 + 22, t); for (let x = 0; x < OW; x++) { const i = y * OW + x; A[i] += w * da; B[i] += w * db; } });
    notes.push(`战斗带色度 p95 ${r1(p95)}、均值 ${r1(cs / cn)} → ×${r1(k * 100) / 100}；战斗区均色 a/b ${r1(sa)}/${r1(sb)} → ${r1(ta)}/${r1(tb)}（h${cfg.zoneHue} C${cfg.zoneC}）`); }
  // 高光加暖：主光淡金白族（包络量"最亮 0.3% 的 b* ≥ 0"）；只动地点带以下最亮的 0.5%（阈值 = 该区 L* 的 p99.5），不碰大面积雾色
  { const Ls = []; rowsOf(228, 900, (y) => { for (let x = 0; x < OW; x += 3) Ls.push(L[y * OW + x]); }); Ls.sort((a, b) => a - b); const thr = q(Ls, 0.995);
    rowsOf(228, 900, (y, t) => { const wy = sstep(228, 250, t); for (let x = 0; x < OW; x++) { const i = y * OW + x, k = wy * sstep(thr - 3, thr + 1, L[i]); if (k && B[i] < P.warmHi) { B[i] += k * (P.warmHi - B[i]); A[i] *= 1 - 0.3 * k; } } }); }
  // 暗部推深空靛 + 地面色度倍率
  { const sh = ENV.house.shadow, gc = P.groundC[actNum] ?? 1; rowsOf(t0, 900, (y, t) => { const wy = sstep(t0, t0 + 20, t), wg = 1 + (gc - 1) * sstep(420, 460, t); for (let x = 0; x < OW; x++) { const i = y * OW + x, ws = wy * P.shadowPush * sstep(56, 40, L[i]); A[i] = (A[i] + ws * sh.a) * wg; B[i] = (B[i] + ws * sh.b) * wg; } }); }
  // 7) 碎地边缘：x < 120 / x > 1480、y ≥ 330 向 innerTint 收（坡道放宽到 150 px，免得和去斑块叠出竖条）
  { const it = hexLab(Apal.fold.innerTint), gb = bg.groundBreak;
    rowsOf(330, 900, (y, t) => { const wy = P.rimDark * sstep(330, 345, t); for (let x = 0; x < OW; x++) { const s = xd(x), k = Math.max(1 - sstep(gb.x0 - 120, gb.x0 + 30, s), sstep(gb.x1 - 30, gb.x1 + 120, s)) * wy; if (k > 0) { const i = y * OW + x; L[i] += k * (it[0] - L[i]); A[i] += k * (it[1] - A[i]); B[i] += k * (it[2] - B[i]); } } }); }
  // 8) 程序穹顶：构图草稿（全游戏同一份结构）按本幕色彩脚本合成（§6.1 第 4 步）；壁脚（y 255–330）向本幕地平线雾色收 footFog
  const tpl = drawTemplate(pal, bg, SC), dome = domeCompose(tpl, Apal, bg, SC);
  { let s = [0, 0, 0], c = 0; rowsOf(300, 330, (y) => { for (let x = Math.round(200 * SC); x < Math.round(1400 * SC); x += 3) { const i = y * OW + x, v = rgbF(L[i], A[i], B[i]); s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; c++; } });
    const fc = s.map((v) => v / c);
    // 壁色按弧形内缘补染：domeCompose 只在规范的竖直条带（x < 170 / x > 1430）里向 innerTint 收 wallAlpha，这里把弧形内缘多出来的部分补上，壁内缘不再是一道竖直的矩形边
    const tint = rgbF(...hexLab(Apal.fold.innerTint)), wa = Apal.fold.wallAlpha, spec = (sx, t) => { const d = bg.domePaste, f = d.wallFeather, mx = Math.max(1 - sstep(d.wallX0 - f, d.wallX0, sx), sstep(d.wallX1, d.wallX1 + f, sx)); return mx * (1 - sstep(d.wallY - 8, d.wallY, t)); };
    rowsOf(0, 332, (y, t) => { for (let x = 0; x < OW; x++) { const sx = xd(x), ws = wallMaskSoft(bg, sx, t), k = wa * Math.max(0, ws - spec(sx, t)), kf = P.footFog * sstep(255, 330, t) * ws, o = (y * OW + x) * 4;
      if (k > 0) for (let ch = 0; ch < 3; ch++) dome.data[o + ch] += k * (tint[ch] - dome.data[o + ch]);
      if (kf > 0) for (let ch = 0; ch < 3; ch++) dome.data[o + ch] += kf * (fc[ch] - dome.data[o + ch]); } }); }
  // 9) 合成：M = max(穹顶贴回（y < 196 硬贴、196–featherY 羽化）, 两侧壁（弧形内缘、向场内羽化，到 y 330）)
  const out = { w: OW, h: OH, data: new Uint8Array(OW * OH * 4) }, mask = debug ? new Uint8Array(OW * OH * 4) : null;
  for (let y = 0; y < OH; y++) {
    const t = yd(y);
    for (let x = 0; x < OW; x++) {
      const i = y * OW + x, s = xd(x), m = Math.max(1 - sstep(bg.domePaste.hardY - 4, cfg.featherY, t), wallMaskSoft(bg, s, t));
      const [a2, b2] = sensClamp(A[i], B[i]), v = rgbF(L[i], a2, b2), o = i * 4;
      for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(255 * (v[c] * (1 - m) + dome.data[o + c] * m));
      out.data[o + 3] = 255;
      if (mask) { mask[o] = mask[o + 1] = mask[o + 2] = Math.round(m * 255); mask[o + 3] = 255; }
    }
  }
  // 10) 最后一道：全图敏感窗夹到 15.2（混合后可能冒出来的个别像素）
  for (let i = 0; i < n; i++) { const o = i * 4, v = lab8(out.data[o], out.data[o + 1], out.data[o + 2]), C = Math.hypot(v[1], v[2]); if (C > SENS_CAP && inSensWide(hueOf(v[1], v[2]))) { const k = SENS_CAP / C, c3 = rgbF(v[0], v[1] * k, v[2] * k); for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(c3[c] * 255); } }
  return { img: out, notes, mask: mask ? { w: OW, h: OH, data: mask } : null, palKey: ra.palKey, envKey: ra.envKey };
}

// ================= L1 =================
// 切件（§5.7）：α 先去掉半透明光晕（α < 45 的厚轮廓光）→ α > 8 膨胀 6 px 求连通域 → 面积 < 400 px² 的并入最近的件
function cutPieces(img) {
  const { w, h, data } = img, n = w * h, a = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const v = data[i * 4 + 3]; a[i] = Math.round(v * sstep(45, 95, v)); }
  const on = new Uint8Array(n); for (let i = 0; i < n; i++) on[i] = a[i] > 8 ? 1 : 0;
  const dil = new Uint8Array(n), tmp = new Uint8Array(n), R = 6;
  for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (on[y * w + x]) last = x; tmp[y * w + x] = x - last <= R ? 1 : 0; } last = 1e9; for (let x = w - 1; x >= 0; x--) { if (on[y * w + x]) last = x; if (last - x <= R) tmp[y * w + x] = 1; } }
  for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; dil[y * w + x] = y - last <= R ? 1 : 0; } last = 1e9; for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= R) dil[y * w + x] = 1; } }
  const lab = new Int32Array(n).fill(-1), comps = [], st = new Int32Array(n);
  for (let s = 0; s < n; s++) { if (!dil[s] || lab[s] >= 0) continue; const id = comps.length; let sp = 0; st[sp++] = s; lab[s] = id; let area = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    while (sp) { const c = st[--sp], cx = c % w, cy = (c / w) | 0; if (on[c]) { area++; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; }
      if (cx > 0 && dil[c - 1] && lab[c - 1] < 0) { lab[c - 1] = id; st[sp++] = c - 1; } if (cx < w - 1 && dil[c + 1] && lab[c + 1] < 0) { lab[c + 1] = id; st[sp++] = c + 1; }
      if (cy > 0 && dil[c - w] && lab[c - w] < 0) { lab[c - w] = id; st[sp++] = c - w; } if (cy < h - 1 && dil[c + w] && lab[c + w] < 0) { lab[c + w] = id; st[sp++] = c + w; } }
    comps.push({ id, area, x0, y0, x1, y1, merge: id }); }
  const big = comps.filter((c) => c.area >= 400 && c.x1 >= 0);
  for (const c of comps) if (c.area < 400 && big.length) { const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2; let best = big[0], bd = Infinity; for (const b of big) { const d = Math.hypot(cx - Math.max(b.x0, Math.min(b.x1, cx)), cy - Math.max(b.y0, Math.min(b.y1, cy))); if (d < bd) { bd = d; best = b; } } c.merge = best.id; if (c.x1 >= 0) { best.x0 = Math.min(best.x0, c.x0); best.y0 = Math.min(best.y0, c.y0); best.x1 = Math.max(best.x1, c.x1); best.y1 = Math.max(best.y1, c.y1); } }
  const owner = comps.map((c) => c.merge);
  return big.sort((p, q2) => q2.area - p.area).map((b) => {
    const pw = b.x1 - b.x0 + 1, ph = b.y1 - b.y0 + 1, d = new Uint8Array(pw * ph * 4);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const i = (b.y0 + y) * w + b.x0 + x, o = (y * pw + x) * 4; if (lab[i] < 0 || owner[lab[i]] !== b.id) continue; d[o] = data[i * 4]; d[o + 1] = data[i * 4 + 1]; d[o + 2] = data[i * 4 + 2]; d[o + 3] = a[i]; }
    return { area: b.area, box: { x: b.x0, y: b.y0, w: pw, h: ph }, img: { w: pw, h: ph, data: d } };
  });
}
const shrink = (img, tw, th) => { while (img.w / 2 >= tw && img.h / 2 >= th) img = resize(img, Math.round(img.w / 2), Math.round(img.h / 2)); return resize(img, tw, th); };
// 碎片调色：母版调色 → 冰类降饱和 → 背光（a/b 向本幕 innerTint 收 25%）→ 明度相对所在天空软限幅（亮侧 ≤ +15、暗侧 ≤ −24）→ 敏感窗夹 → 细轮廓光只在左上一侧 1 px
function gradePiece(pc, { skyL, ice, tint, rimA }) {
  const { w, h, data } = pc, n = w * h, out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const o = i * 4; out[o + 3] = data[o + 3]; if (!data[o + 3]) continue;
    let [L, A, B] = houseLab(...lab8(data[o], data[o + 1], data[o + 2]));
    const C = Math.hypot(A, B), hh = hueOf(A, B);
    if (ice && C > 4 && hh > 185 && hh < 290) { const k = Math.min(1, 7 / C) + (1 - Math.min(1, 7 / C)) * 0.35; A *= k; B *= k; } // 冰：C 压到 ≈ 7 + 余量的 35%
    A *= 0.85; B *= 0.85; A += 0.25 * (tint[1] - A); B += 0.25 * (tint[2] - B);
    const d = L - skyL; L = skyL + (d > 0 ? 15 * Math.tanh(d / 15) : 24 * Math.tanh(d / 24));
    [A, B] = sensClamp(A, B); const v = rgbF(L, A, B); out[o] = Math.round(v[0] * 255); out[o + 1] = Math.round(v[1] * 255); out[o + 2] = Math.round(v[2] * 255); }
  { const Ls = []; for (let i = 0; i < n; i++) if (out[i * 4 + 3] >= 200) Ls.push(lab8(out[i * 4], out[i * 4 + 1], out[i * 4 + 2])[0]); Ls.sort((a, b) => a - b); const thr = q(Ls, 0.99); // 最亮 1% 收向淡金白（b* ≥ 1）
    for (let i = 0; i < n; i++) { const o = i * 4; if (!out[o + 3]) continue; const v = lab8(out[o], out[o + 1], out[o + 2]), k = sstep(thr - 3, thr + 1, v[0]); if (k && v[2] < 1) { const c3 = rgbF(v[0], v[1] * (1 - 0.3 * k), v[2] + k * (1 - v[2])); for (let c = 0; c < 3; c++) out[o + c] = Math.round(c3[c] * 255); } } }
  const rim = [0xf8, 0xf0, 0xdc]; // 边缘光恒定 #f8f0dc，只在左上一侧
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!solid(x, y)) continue; const ul = (!solid(x - 1, y) ? 1 : 0) + (!solid(x, y - 1) ? 1 : 0) + (!solid(x - 1, y - 1) ? 0.5 : 0); if (!ul) continue; const o = (y * w + x) * 4, k = Math.min(1, ul / 2) * rimA; for (let c = 0; c < 3; c++) out[o + c] = Math.round(out[o + c] * (1 - k) + rim[c] * k); }
  return { w, h, data: out };
}
export async function composeL1(actNum, l0img, { srcDir = SRC_DIR } = {}) {
  const cfg = ACTS[actNum], pal = loadPalette(), ra = resolveAct(String(actNum), pal), Apal = pal.acts[ra.palKey], layout = await loadLayout(), bg = layout.bg;
  const pieces = cutPieces(readPng(path.join(srcDir, cfg.l1)));
  const zones = bg.l1Zones, zA = zones.find((z) => z.use === "all"), zB = zones.find((z) => z.use === "normal");
  // 分配：最大件 + 第三件 → 左区（首领房也有），第二件 + 第四件 → 右区（只普通战）；每侧 ≤ 2 件；单件宽 ≤ 5% 画宽（80 设计 px）
  const plan = [[pieces[0], zA, 0.35, 0.58, 1], [pieces[1], zB, 0.36, 0.56, 1], [pieces[2], zA, 0.8, 0.3, 0.68], [pieces[3], zB, 0.8, 0.3, 0.68]].filter((p) => p[0]);
  const tint = hexLab(Apal.fold.innerTint), rimA = actNum >= 3 ? 0.18 : 0.35, l0Lab = toLabArrays(l0img);
  const layers = { all: { w: OW, h: OH, data: new Uint8Array(OW * OH * 4) }, boss: { w: OW, h: OH, data: new Uint8Array(OW * OH * 4) } }, placed = [];
  for (const [pc, z, fx, fy, k] of plan) {
    const maxW = 80 * k, maxH = z.h * 0.72 * k, s = Math.min(maxW / pc.box.w, maxH / pc.box.h) * SC, tw = Math.max(4, Math.round(pc.box.w * s)), th = Math.max(4, Math.round(pc.box.h * s));
    const cx = (z.x + z.w * fx) * SC, cy = (z.y + z.h * fy) * SC, ox = Math.round(cx - tw / 2), oy = Math.round(cy - th / 2);
    const skyL = (() => { let sl = 0, c = 0; for (let y = oy; y < oy + th; y++) for (let x = ox; x < ox + tw; x++) { sl += l0Lab.L[y * OW + x]; c++; } return sl / c; })();
    const g = gradePiece(shrink(pc.img, tw, th), { skyL, ice: cfg.ice, tint, rimA });
    for (const key of z.use === "all" ? ["all", "boss"] : ["all"]) { const D = layers[key].data; for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const si = (y * tw + x) * 4, a = g.data[si + 3]; if (!a) continue; const di = ((oy + y) * OW + ox + x) * 4; for (let c = 0; c < 3; c++) D[di + c] = g.data[si + c]; D[di + 3] = a; } }
    placed.push({ zone: z.use === "all" ? "左（四幕、首领房通用）" : "右（只普通战）", x: r1(ox / SC), y: r1(oy / SC), w: r1(tw / SC), h: r1(th / SC), srcBox: pc.box, skyL: r1(skyL) });
  }
  return { all: layers.all, boss: layers.boss, placed, count: pieces.length };
}

// ================= 检查 =================
const fmtRows = (rows) => rows.filter((r) => r.res === "FAIL" || r.res === "WARN").map((r) => `${r.res} ${r.id} ${r.v}`).join("；") || "全部 PASS";
async function checkAll(results, layout) {
  const items = [];
  for (const r of results) { const m = measure(r.l0File, { layout }), rows = check(m, r.envKey, "L0", "normal"); items.push({ ...r, m, rows, envKey: r.envKey, variant: "normal" }); }
  const cross = crossCheck(items);
  return { items, cross };
}

// ================= 对比图 =================
const GL = { A: "01110,10001,10001,11111,10001,10001,10001", B: "11110,10001,10001,11110,10001,10001,11110", C: "01110,10001,10000,10000,10000,10001,01110", D: "11110,10001,10001,10001,10001,10001,11110", E: "11111,10000,10000,11110,10000,10000,11111", F: "11111,10000,10000,11110,10000,10000,10000", G: "01110,10001,10000,10111,10001,10001,01111", H: "10001,10001,10001,11111,10001,10001,10001", I: "01110,00100,00100,00100,00100,00100,01110", K: "10001,10010,10100,11000,10100,10010,10001", L: "10000,10000,10000,10000,10000,10000,11111", "_": "00000,00000,00000,00000,00000,00000,11111", M: "10001,11011,10101,10101,10001,10001,10001", N: "10001,10001,11001,10101,10011,10001,10001", O: "01110,10001,10001,10001,10001,10001,01110", P: "11110,10001,10001,11110,10000,10000,10000", R: "11110,10001,10001,11110,10100,10010,10001", S: "01111,10000,10000,01110,00001,00001,11110", T: "11111,00100,00100,00100,00100,00100,00100", U: "10001,10001,10001,10001,10001,10001,01110", V: "10001,10001,10001,10001,10001,01010,00100", W: "10001,10001,10001,10101,10101,10101,01010", X: "10001,10001,01010,00100,01010,10001,10001", Y: "10001,10001,01010,00100,00100,00100,00100", 0: "01110,10001,10011,10101,11001,10001,01110", 1: "00100,01100,00100,00100,00100,00100,01110", 2: "01110,10001,00001,00010,00100,01000,11111", 3: "11111,00010,00100,00010,00001,10001,01110", 4: "00010,00110,01010,10010,11111,00010,00010", 5: "11111,10000,11110,00001,00001,10001,01110", 6: "00110,01000,10000,11110,10001,10001,01110", 7: "11111,00001,00010,00100,01000,01000,01000", 8: "01110,10001,10001,01110,10001,10001,01110", 9: "01110,10001,10001,01111,00001,00010,01100", " ": "00000,00000,00000,00000,00000,00000,00000", "/": "00001,00010,00010,00100,01000,01000,10000", "-": "00000,00000,00000,11111,00000,00000,00000", ".": "00000,00000,00000,00000,00000,01100,01100", "+": "00000,00100,00100,11111,00100,00100,00000", ":": "00000,01100,01100,00000,01100,01100,00000", "(": "00010,00100,01000,01000,01000,00100,00010", ")": "01000,00100,00010,00010,00010,00100,01000" };
function canvas(w, h, rgb = [32, 33, 38]) { const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { d[i * 4] = rgb[0]; d[i * 4 + 1] = rgb[1]; d[i * 4 + 2] = rgb[2]; d[i * 4 + 3] = 255; } return { w, h, data: d }; }
function blit(dst, src, ox, oy, alphaMul = 1) { for (let y = 0; y < src.h; y++) { const dy = oy + y; if (dy < 0 || dy >= dst.h) continue; for (let x = 0; x < src.w; x++) { const dx = ox + x; if (dx < 0 || dx >= dst.w) continue; const s = (y * src.w + x) * 4, d = (dy * dst.w + dx) * 4, a = src.data[s + 3] / 255 * alphaMul; if (a <= 0) continue; for (let c = 0; c < 3; c++) dst.data[d + c] = Math.round(dst.data[d + c] * (1 - a) + src.data[s + c] * a); } } }
function text(dst, s, x, y, sc, col) { for (const ch of String(s).toUpperCase()) { const g = (GL[ch] || GL[" "]).split(","); for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === "1") for (let dy = 0; dy < sc; dy++) for (let dx = 0; dx < sc; dx++) { const px = x + c * sc + dx, py = y + r * sc + dy; if (px < 0 || py < 0 || px >= dst.w || py >= dst.h) continue; const o = (py * dst.w + px) * 4; dst.data[o] = col[0]; dst.data[o + 1] = col[1]; dst.data[o + 2] = col[2]; } x += 6 * sc; } }
function rect(dst, x, y, w, h, rgb, a) { for (let yy = Math.max(0, Math.round(y)); yy < Math.min(dst.h, Math.round(y + h)); yy++) for (let xx = Math.max(0, Math.round(x)); xx < Math.min(dst.w, Math.round(x + w)); xx++) { const o = (yy * dst.w + xx) * 4; for (let c = 0; c < 3; c++) dst.data[o + c] = Math.round(dst.data[o + c] * (1 - a) + rgb[c] * a); } }
function frame(dst, x, y, w, h, rgb, a = 1, t = 1) { rect(dst, x, y, w, t, rgb, a); rect(dst, x, y + h - t, w, t, rgb, a); rect(dst, x, y, t, h, rgb, a); rect(dst, x + w - t, y, t, h, rgb, a); }
const gray = (img) => { const d = new Uint8Array(img.data); for (let i = 0; i < d.length; i += 4) { const v = Math.round(lab8(d[i], d[i + 1], d[i + 2])[0] / 100 * 255); d[i] = d[i + 1] = d[i + 2] = v; } return { w: img.w, h: img.h, data: d }; };
// 设计坐标 → 指定宽度的画布像素，画两侧壁条带 / 地平线 / 后排头部区的参考线
function guides(dst, ox, oy, s, layout) { const bh = layout.backHead; frame(dst, ox + bh.x * s, oy + bh.y * s, bh.w * s, bh.h * s, [255, 90, 90], 0.9); rect(dst, ox, oy + 330 * s, 1600 * s, 1, [255, 220, 90], 0.55); rect(dst, ox, oy + 440 * s, 1600 * s, 1, [255, 220, 90], 0.3); }

async function sheet(outDir) {
  const layout = await loadLayout(), cw = 640, chh = 360, pad = 12, lab = 30;
  const W = pad * 3 + cw * 2, rowH = chh + lab, strip = 320, sh = 180;
  const H = pad + 4 * rowH + pad + (sh + lab) * 2 + pad + lab;
  const out = canvas(W, H);
  text(out, "ORIGINAL (DOC/ART/SCENE_V1)", pad, 8, 2, [230, 230, 230]); text(out, "COMPOSED (ASSETS/BACKGROUNDS)", pad * 2 + cw, 8, 2, [230, 230, 230]);
  const done = [];
  for (const n of [1, 2, 3, 4]) {
    const y0 = pad + lab + (n - 1) * rowH - 10;
    const a = shrink(readPng(path.join(SRC_DIR, ACTS[n].l0)), cw, chh), bFile = path.join(outDir, `act${n}_L0.png`), b0 = readPng(bFile), l1 = readPng(path.join(outDir, `act${n}_L1.png`));
    const b1 = { w: b0.w, h: b0.h, data: new Uint8Array(b0.data) }; blit(b1, l1, 0, 0); const b = shrink(b1, cw, chh); done.push(b);
    blit(out, a, pad, y0); blit(out, b, pad * 2 + cw, y0);
    guides(out, pad, y0, cw / 1600, layout); guides(out, pad * 2 + cw, y0, cw / 1600, layout);
    text(out, `ACT ${n}  ${ACTS[n].l0.replace(".PNG", "")}`, pad + 6, y0 + 6, 2, [255, 255, 255]); text(out, `ACT ${n}  L0 + L1`, pad * 2 + cw + 6, y0 + 6, 2, [255, 255, 255]);
  }
  let y = pad + lab + 4 * rowH; text(out, "COMPOSED x4 (LEFT TO RIGHT ACT 1-4)  /  LUMINANCE ONLY", pad, y - 4, 2, [230, 230, 230]); y += 18;
  done.forEach((b, i) => { const s = shrink(b, strip, sh); blit(out, s, pad + i * (strip + 2), y); blit(out, gray(s), pad + i * (strip + 2), y + sh + 4); });
  const f = path.join(SHOTS, "bg_compose_before_after.png"); writePngZ(f, out, false); console.log(`对比图 → ${f}（${W}×${H}）`);
  await actorsMock(outDir, layout);
}
// "放上角色与 HUD"：第一幕 L0 + L1 + 运行时层（雾 / 光 / 手牌带压暗，bg_lib.composite），按 layout.js 站位叠 Q 版露缇亚（后排，最难读的位置）+ 火枪少女（前排）+ HUD 底板
async function actorsMock(outDir, layout) {
  const comp = await composite({ l0: path.join(outDir, "act1_L0.png"), l1: [path.join(outDir, "act1_L1.png")], act: resolveAct("1").palKey });
  const C = layout.L.CHIBI, P2 = layout.P, HUD = layout.HUD, U = layout.L.UNIT;
  const actor = (file, slot, flip) => { let im = readPng(file); const b = alphaBox(im, 40); const crop = { w: b.w, h: b.h, data: new Uint8Array(b.w * b.h * 4) };
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) { const sx = flip ? b.x + b.w - 1 - x : b.x + x, s = ((b.y + y) * im.w + sx) * 4, d = (y * b.w + x) * 4; for (let c = 0; c < 4; c++) crop.data[d + c] = im.data[s + c]; }
    const th = Math.round(C.figH * slot.s), tw = Math.round(b.w * th / b.h), sm = shrink(crop, tw, th);
    blit(comp, sm, Math.round(slot.x - tw / 2), Math.round(slot.y - th)); return { tw, th, img: sm }; };
  const CH = "D:/workspace/html/doc/twin-spire/art/角色_v1";
  const lut = actor(`${CH}/lutia/lutia_sd_v2.png`, P2.pslots.back, false), gun = actor(`${CH}/gunner/gunner_sd_idle_v2.png`, P2.pslots.front, false);
  // HUD 底板（织星白瓷的深色玻璃 L*≈10，α .78）与血条
  const glass = [22, 26, 40];
  for (const r of [HUD.topbar, HUD.partnerL, HUD.draw, HUD.discard, HUD.endTurn, HUD.ready, HUD.exhaust, HUD.reveal, HUD.switch]) { rect(comp, r.x, r.y, r.w, r.h, glass, 0.78); frame(comp, r.x, r.y, r.w, r.h, [214, 204, 170], 0.6); }
  { const e = HUD.energy; for (let y = -e.r; y <= e.r; y++) for (let x = -e.r; x <= e.r; x++) if (x * x + y * y <= e.r * e.r) rect(comp, e.cx + x, e.cy + y, 1, 1, glass, 0.8); }
  for (let i = 0; i < 5; i++) { const x = 300 + i * 200, y0 = 700; rect(comp, x, y0, HUD.card.w, HUD.card.h, [236, 238, 243], 0.95); frame(comp, x, y0, HUD.card.w, HUD.card.h, [79, 86, 111], 1, 2); }
  for (const s of [P2.pslots.back, P2.pslots.front]) { const w = C.hpW * s.s; rect(comp, s.x - w / 2, s.y + U.hpDy, w, U.hpH, [20, 22, 30], 0.85); rect(comp, s.x - w / 2 + 2, s.y + U.hpDy + 2, (w - 4) * 0.7, U.hpH - 4, [224, 98, 111], 1); }
  { const b = layout.prep; rect(comp, b.x, b.y, b.w, b.h, [236, 238, 243], 0.9); frame(comp, b.x, b.y, b.w, b.h, [214, 204, 170], 1, 2); }
  // 可读性数值：头部（上 30%）中位 L* vs 背后背景（同一框，叠角色前）
  const bgOnly = await composite({ l0: path.join(outDir, "act1_L0.png"), l1: [path.join(outDir, "act1_L1.png")], act: resolveAct("1").palKey });
  const headStat = (a, slot) => { const top = Math.round(slot.y - a.th), left = Math.round(slot.x - a.tw / 2), Ls = [], Bs = []; for (let y = 0; y < Math.round(a.th * 0.3); y++) for (let x = 0; x < a.tw; x++) { const s = (y * a.tw + x) * 4; if (a.img.data[s + 3] < 200) continue; Ls.push(lab8(a.img.data[s], a.img.data[s + 1], a.img.data[s + 2])[0]); const o = ((top + y) * 1600 + left + x) * 4; Bs.push(lab8(bgOnly.data[o], bgOnly.data[o + 1], bgOnly.data[o + 2])[0]); } Ls.sort((p, q2) => p - q2); Bs.sort((p, q2) => p - q2); return { head: r1(q(Ls, .5)), headP10: r1(q(Ls, .1)), bg: r1(Bs.reduce((s, v) => s + v, 0) / Bs.length) }; };
  const hl = headStat(lut, P2.pslots.back), hg = headStat(gun, P2.pslots.front);
  text(comp, `ACT1 + LUTIA (BACK) + GUNNER (FRONT) + HUD MOCK`, 330, 60, 2, [255, 255, 255]);
  text(comp, `BACK HEAD L ${hl.head} (P10 ${hl.headP10}) VS BG ${hl.bg}   FRONT HEAD L ${hg.head} (P10 ${hg.headP10}) VS BG ${hg.bg}`, 330, 80, 2, [255, 255, 255]);
  const f = path.join(SHOTS, "bg_compose_actors_act1.png"); writePngZ(f, comp, false);
  console.log(`角色 + HUD 示意 → ${f}\n  后排露缇亚头部 L* 中位 ${hl.head}（p10 ${hl.headP10}）对背景 ${hl.bg}：差 ${r1(hl.head - hl.bg)}；前排火枪少女头部 ${hg.head}（p10 ${hg.headP10}）对背景 ${hg.bg}：差 ${r1(hg.head - hg.bg)}`);
}

// ================= CLI =================
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const outDir = path.resolve(opt("--out", OUT_DIR)), srcDir = path.resolve(opt("--src", SRC_DIR)), debug = argv.includes("--debug");
  const pos = argv.filter((a, i) => !a.startsWith("--") && !["--out", "--src"].includes(argv[i - 1]));
  if (pos[0] === "sheet") { await sheet(outDir); process.exit(0); }
  const acts = !pos.length || pos[0] === "all" ? [1, 2, 3, 4] : pos.map(Number).filter((v) => ACTS[v]);
  if (!acts.length) { console.error("用法：node tools/bg_compose.mjs [all|1|2|3|4 ...] [--src 目录] [--out 目录] [--debug] | sheet"); process.exit(2); }
  fs.mkdirSync(outDir, { recursive: true });
  const layout = await loadLayout(), pal = loadPalette(), results = [], manifest = fs.existsSync(path.join(outDir, "backgrounds.json")) ? JSON.parse(fs.readFileSync(path.join(outDir, "backgrounds.json"), "utf8")) : { acts: {} };
  for (const n of acts) {
    const t0 = Date.now(), r = await composeL0(n, { srcDir, debug }), l0File = path.join(outDir, `act${n}_L0.png`);
    writePngZ(l0File, r.img, false); if (r.mask) writePngZ(path.join(ROOT, "work", "bg_compose", `act${n}_mask.png`), r.mask, false);
    const l1 = await composeL1(n, r.img, { srcDir });
    writePngZ(path.join(outDir, `act${n}_L1.png`), l1.all, true); writePngZ(path.join(outDir, `act${n}_L1_boss.png`), l1.boss, true);
    const A = pal.acts[r.palKey], fogC = (() => { let s = [0, 0, 0], c = 0; for (let y = Math.round(300 * SC); y < Math.round(330 * SC); y++) for (let x = Math.round(170 * SC); x < Math.round(1430 * SC); x += 3) { const o = (y * OW + x) * 4; for (let k = 0; k < 3; k++) s[k] += r.img.data[o + k]; c++; } return "#" + s.map((v) => Math.round(v / c).toString(16).padStart(2, "0")).join(""); })();
    manifest.acts[n] = { palKey: r.palKey, src: { l0: ACTS[n].l0, l1: ACTS[n].l1 }, l0: `assets/backgrounds/act${n}_L0.png`, l1: `assets/backgrounds/act${n}_L1.png`, l1Boss: `assets/backgrounds/act${n}_L1_boss.png`,
      size: [OW, OH], fit: "整张铺满 1600×900 舞台（object-fit: cover 等比，16:9 不裁）", horizonY: 330, remap: ACTS[n].remap, fold: { ...A.fold, veilTop: A.pal["天空顶"], veilHorizon: A.pal["天空近地"], mouth: layout.bg.mouth }, runtime: A.runtime, fog: { color: fogC, band: layout.bg.fogBand }, l1Pieces: l1.placed };
    console.log(`第 ${n} 幕（${r.palKey}）${ACTS[n].l0} → ${l0File}（${Date.now() - t0} ms）\n  ${r.notes.join("\n  ")}\n  L1：${ACTS[n].l1} 切出 ${l1.count} 件，摆 ${l1.placed.length} 件：${l1.placed.map((p) => `${p.zone} ${p.w}×${p.h} @${p.x},${p.y}（天空 L ${p.skyL}）`).join("；")}`);
    results.push({ n, envKey: r.envKey, palKey: r.palKey, l0File });
  }
  manifest.note = "由 tools/bg_compose.mjs 生成；L0 不透明 1920×1080，L1 透明 1920×1080（与 L0 同尺寸整张叠），首领房用 L1_boss。fold / runtime 摘自 tools/bg_palette.json。";
  fs.writeFileSync(path.join(outDir, "backgrounds.json"), JSON.stringify(manifest, null, 1));
  // 检查：单张 L0 包络 + 跨幕；L1 合成图（无 L2 / L5，只作参考）
  const { items, cross } = await checkAll(results, layout);
  let worst = "PASS";
  console.log("\n===== bg_tone_check（单张 L0，只量 y < 440） =====");
  for (const it of items) { const rep = report(it.m, it.rows, it.envKey, "L0", "normal"); const B = it.m.bands;
    console.log(`第 ${it.n} 幕：天空 ${B.sky.L}｜地点带 ${B.horizon.L}｜头胸 ${B.chest.L}（p95 ${B.chest.Lp95}）｜后排头部 ${it.m.backHead.L}｜斑块 ${it.m.battle.span}｜强边 ${it.m.battle.strongPct}%｜C ${B.battle.C}/p95 ${B.battle.Cp95}｜敏感窗 ${B.battle.sensOver}%｜战斗区色相 ${B.zone.hue}｜影色 ${it.m.shadow.hue}（L ${it.m.shadow.L}）→ ${rep.worst}\n   ${fmtRows(it.rows)}`);
    if (rep.worst === "FAIL" || (rep.worst === "WARN" && worst === "PASS")) worst = rep.worst; }
  if (cross.length) { console.log("跨幕：" + cross.map((c) => `${c.pair} 天空ΔL ${c.dSky} 战斗区ΔE ${c.dE} ${c.res}`).join("｜")); if (cross.some((c) => c.res === "FAIL")) worst = "FAIL"; }
  console.log("\n===== 合成图（L0 + L1 + 运行时层；无 L2 / L5，手牌带等只作参考） =====");
  for (const r of results) { const img = await composite({ l0: r.l0File, l1: [path.join(outDir, `act${r.n}_L1.png`)], act: r.palKey }); const m = measure(img, { mode: "comp", layout, name: `act${r.n}_comp` }), rows = check(m, r.envKey, "comp", "normal");
    console.log(`第 ${r.n} 幕合成：远景亮团 ${m.farBlobs}、峰值高出天空 ${m.farPeakOver}；${fmtRows(rows)}`); }
  console.log(`\n总结论（单张 L0 + 跨幕）：${worst}`);
  process.exitCode = worst === "FAIL" ? 1 : 0;
}
