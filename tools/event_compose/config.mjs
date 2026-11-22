/* 程序合成事件插画 · 配置表（内容 / 美术接入岗 2026-11-22）。渲染：node tools/event_compose.mjs [id…] [--sample] [--assets]
 * 坐标一律是设计像素（事件页主视觉框 520×440，底边约 y 414 落地）。每条：
 *   id / act / key（输出 cmp_<key>.webp）/ title / comp（一句构图：谁在哪、在做什么、焦点）/ fallback（现兜底的 assets/events 键）/ fallbackLabel
 *   srcNote（用了哪些素材）/ others（样本页第三列：该事件其他已有的图）/ verdict（good | fair | poor，自评）/ note
 *   shadow：[x, y, rx, ry] 整体接触阴影；layers：按顺序画。
 * 图层：
 *   { t:'plate', tex, crop:[x,y,w,h], cx, cy, rx, ry, depth, side, side2, rough, facets, filter, top:[色, α, 混合], strata, draw(ctx,H,L) }
 *       地台：程序场景截图（BG 下 astro<幕>_<pan>.png = 地图 A 地表）贴在不规则椭圆台面上，前侧挤出 depth 厚；draw 在台面裁剪内加程序细节（裂缝 / 冰洞 / 迷宫）。
 *   { t:'img', src, crop, mask:[{poly}|{ell}], cc:[[x,y]], feather, x, y, h|w, anchor, rot, flip, filter, tint:{c,k}, bury:[y0,y1], fadeL, fadeR, shadow:[rx,ry,a], alpha }
 *       抠图：已验收生图原图（源图像素坐标裁切 / 多边形或椭圆遮罩 / 连通域种子），锚点放到 (x, y)。
 *   { t:'sky', tex, crop, cx, cy, rx, ry, solid, filter }：星空圆窗（pass back，不描边）。
 *   { t:'draw', fn(ctx, H, L), pass:'body'|'fx'|'back', blend }：程序笔刷（H.glow / spark / dust / mist / ring / line / curve / poly / ell / crack / crystals / gear …，见 lib.js）。
 * pass：back（不参与统一光）→ body（乘环境色 + 左上轮廓光 + 深靛影晕，缺省）→ fx（叠加发光，缺省 lighter）。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ART = path.resolve(ROOT, '..', 'doc', 'twin-spire', 'art');
export const BG = path.join(ROOT, 'work', 'event_compose', 'bg');
const bg = (n) => path.join(BG, n + '.png');
const a1 = (f) => path.join(ART, '事件_v1', f + '.png'), en1 = (f) => path.join(ART, '角色_v1', 'enemies', f + '.png');
const a2 = (f) => path.join(ART, '第二幕_v1', f + '.png'), a3 = (f) => path.join(ART, '第三幕_v1', f + '.png'), a4 = (f) => path.join(ART, '终幕_v1', f + '.png');
const EMBER = path.join(ROOT, 'work', 'act2_art', 'clean', 'a2_event_emberRain.png');   // 灯烬雨去掉夜空底的干净版（第二幕技术美术）
// 常用色（draw 函数里经 H.C.<名> 取：函数会被序列化进无头页，没有闭包）
export const C = { WARM: '#ffe6b8', LAMP: '#fff1d2', COLD: '#bcd4ff', ICE: '#9fb8e8', GOLD: '#f2d38c', SOUL: '#fff4d8', INK: '#232850' };

/* 地台预设：地图 A 地表截图做底材质 + 程序细节（draw 只用 L 上的参数，不用闭包） */
const PLATE = {
  // 第二幕 暖砂岩：砂色重着色 + 颗粒；bed = 中间一条干河床（下凹暗带 + 龟裂纹）
  sand: (o) => Object.assign({ t: 'plate', tex: bg('astro2_900'), crop: [470, 300, 660, 330], side: '#8a6a56', side2: '#4a3a4e', rough: 0.07, strata: '#3a2c3e',
    filter: 'brightness(1.25) contrast(1.35) saturate(1.2)', top: ['#d2a878', 0.75, 'color'],
    draw: (ctx, H, L) => {
      const x = L.cx - L.rx, y = L.cy - L.ry, w = L.rx * 2, h = L.ry * 2;
      if (L.bed) { H.ell(L.cx, L.cy + L.ry * 0.05, L.rx * 0.78, L.ry * 0.5, '#5a3e34', 0.32); H.mudCracks(L.seed + 1, L.cx - L.rx * 0.72, L.cy - L.ry * 0.42, L.rx * 1.44, L.ry * 0.9, 17, '#4a3028', 0.32, 0.8); }
      H.grain(L.seed + 2, Math.round(w * h / 18), x, y, w, h, ['#fff4e0', '#6a4c3c', '#b89070'], 0.35, 1.1);
    } }, o),
  // 第二幕 城中石台：砂岩铺石（透视压扁的石板缝）
  stone: (o) => Object.assign({ t: 'plate', tex: bg('astro2_0'), crop: [300, 250, 700, 360], side: '#7a6458', side2: '#3e3450', rough: 0.04, facets: 8, strata: '#3a2c3e',
    filter: 'brightness(1.3) contrast(1.25) saturate(1.1)', top: ['#c8a888', 0.7, 'color'],
    draw: (ctx, H, L) => {
      const x = L.cx - L.rx, y = L.cy - L.ry, w = L.rx * 2, h = L.ry * 2, R = H.rng(L.seed + 3);
      for (let j = 0; j < 7; j++) { const yy = y + (j + 0.5) * h / 7; H.line([[x, yy], [x + w, yy]], 0.8, '#5a4436', 0.35); for (let k = 0; k < 9; k++) { const xx = x + ((k + (j % 2) * 0.5 + (R() - 0.5) * 0.3) * w) / 8.5; H.line([[xx, yy], [xx + 2, yy + h / 7]], 0.8, '#5a4436', 0.3); } }
      H.grain(L.seed + 2, Math.round(w * h / 22), x, y, w, h, ['#fff4e0', '#6a4c3c'], 0.28, 1);
    } }, o),
  // 第一幕 浮岩：灰绿岩面 + 青苔斑 + 侧面岩层
  rock: (o) => Object.assign({ t: 'plate', tex: bg('astro1_1800'), crop: [900, 250, 600, 320], side: '#5e6460', side2: '#2c3046', rough: 0.09, strata: '#20243e',
    filter: 'brightness(1.55) contrast(1.25) saturate(1.0)', top: ['#8e9a86', 0.85, 'color'],
    draw: (ctx, H, L) => {
      const x = L.cx - L.rx, y = L.cy - L.ry, w = L.rx * 2, h = L.ry * 2;
      H.mist(L.seed + 4, 6, L.cx, L.cy, L.rx * 0.8, L.ry * 0.7, '#6f8f6a', 0.22, 26);
      H.grain(L.seed + 2, Math.round(w * h / 20), x, y, w, h, ['#e8eef2', '#3a4256'], 0.3, 1.1);
    } }, o),
  // 第三幕 冰面：灰蓝冰 + 切面 + 半透明侧面 + 雪粒
  ice: (o) => Object.assign({ t: 'plate', tex: bg('astro3_900'), crop: [950, 120, 560, 320], side: '#7e98c8', side2: '#33406e', rough: 0.05, facets: 9, strata: '#c8d8f4',
    filter: 'brightness(1.45) contrast(1.15) saturate(0.9)', top: ['#a8c0e8', 0.35, 'color'],
    draw: (ctx, H, L) => {
      const x = L.cx - L.rx, y = L.cy - L.ry, w = L.rx * 2, h = L.ry * 2, R = H.rng(L.seed + 5);
      for (let k = 0; k < 5; k++) { const x0 = x + R() * w, y0 = y + R() * h; H.line([[x0, y0], [x0 + (R() - 0.5) * 80, y0 + (R() - 0.3) * 20], [x0 + (R() - 0.5) * 140, y0 + R() * 24]], 0.9, '#f2f6ff', 0.35); }
      H.grain(L.seed + 2, Math.round(w * h / 16), x, y, w, h, ['#ffffff', '#c8d8f4'], 0.4, 1.1);
    } }, o),
  // 终幕 白瓷合金：织机地板（地图 A 终幕地表的面板）+ 淡金细线
  porc: (o) => Object.assign({ t: 'plate', tex: bg('astro4_900'), crop: [675, 235, 140, 340], side: '#8a90ac', side2: '#3e4468', rough: 0.02, facets: 8, strata: '#e8d6a8',
    filter: 'brightness(1.75) contrast(1.05) saturate(0.6)', top: ['#d8dce8', 0.3, 'color'],
    draw: (ctx, H, L) => {
      H.ring(L.cx, L.cy, L.rx * 0.78, L.ry * 0.74, 0.6, '#e8cf94', 0.55, 0.6);
      H.line([[L.cx - L.rx * 0.9, L.cy + L.ry * 0.1], [L.cx + L.rx * 0.9, L.cy - L.ry * 0.1]], 0.6, '#e8cf94', 0.35);
    } }, o),
};
// 抒情场景的星空圆窗（主页深空静帧的星云段）
const SKY = (o) => Object.assign({ t: 'sky', tex: bg('sky'), crop: [0, 40, 760, 520], cx: 260, cy: 200, rx: 250, ry: 200, solid: 0.45, filter: 'brightness(1.25) saturate(1.1)' }, o);
// 常用抠图（源图像素坐标）
const CUT = {
  journal: { src: a2('a2_event_oldDepot'), mask: [{ poly: [[991, 701], [1175, 659], [1283, 730], [1271, 768], [1152, 799], [998, 745]] }] },
  astrolabe: { src: a2('a2_event_oldDepot'), mask: [{ ell: [1367, 690, 118, 90] }, { ell: [1375, 590, 22, 24] }] },
  crate: { src: a2('a2_event_oldDepot'), mask: [{ poly: [[829, 445], [902, 390], [1075, 384], [1263, 426], [1267, 614], [1181, 649], [902, 643], [831, 576]] }] },
  lanternBig: { src: EMBER, mask: [{ poly: [[1200, 259], [1267, 230], [1386, 234], [1444, 278], [1450, 442], [1430, 503], [1507, 586], [1488, 599], [1421, 538], [1386, 518], [1306, 515], [1229, 480], [1190, 374]] }] },
  lanternSmall: { src: EMBER, mask: [{ ell: [1094, 262, 46, 56] }] },
  cupL: { src: a4('a4_event_lastNight'), mask: [{ poly: [[284, 634], [326, 599], [503, 599], [530, 634], [518, 714], [484, 764], [465, 787], [365, 787], [342, 760], [317, 714], [288, 672]] }] },
  cupR: { src: a4('a4_event_lastNight'), mask: [{ poly: [[937, 653], [970, 614], [1133, 614], [1156, 653], [1194, 676], [1200, 739], [1162, 764], [1137, 806], [1104, 835], [998, 835], [960, 797], [941, 739]] }] },
  shell: { src: a3('a3_event_lanDive'), mask: [{ poly: [[829, 829], [854, 778], [893, 749], [925, 741], [960, 749], [998, 778], [1021, 826], [1014, 864], [970, 887], [883, 887], [839, 868]] }] },
  bell: { src: a1('event_windBeast_alpha'), mask: [{ poly: [[1252, 918], [1302, 887], [1348, 918], [1356, 989], [1296, 1002], [1286, 1104], [1213, 1104], [1244, 998]] }] },
};
const cut = (k, o) => Object.assign({ t: 'img' }, CUT[k], o);

export const EVENTS = [
  {
    id: 208, act: 2, key: 'dryRiverWreck', title: '干河床的机关残骸', fallback: 'fb_wardenPuppet', fallbackLabel: '巡卫偶（整只站立）',
    comp: '干涸的河床中央，一具旧机关偶歪倒着半埋在砂里，只露出灯罩头、上半身、长矛和盾；灯罩与胸口的光一明一暗，是画面焦点；河床底是龟裂的泥面，四周散着碎石和木片。',
    srcNote: '机关偶 = 第二幕敌人「巡卫偶」生图原图（倾斜 + 半埋）；河床地台 = 第二幕地图 A 地表的干河床段（游戏全局舞台截图）重着色；砂堆、龟裂纹、碎石、胸口光、浮尘 = 程序。',
    others: [{ p: a2('a2_enemy_guard'), label: '巡卫偶（第二幕敌人原图）' }],
    verdict: 'good', note: '机关偶本来就是同一种，半埋 + 龟裂河床读得出"残骸"；比生图少了"破损感"（灯罩没裂、披风不破）。',
    shadow: [262, 352, 210, 40],
    layers: [
      PLATE.sand({ cx: 262, cy: 356, rx: 238, ry: 60, depth: 16, seed: 3, bed: true }),
      { t: 'img', src: a2('a2_enemy_guard'), x: 252, y: 330, anchor: [0.5, 0.52], h: 410, rot: -12, cutY: [312, 330], filter: 'saturate(0.72) brightness(0.88) sepia(0.12)' },
      { t: 'draw', fn: (ctx, H) => H.mound(8, 254, 326, 200, 18, '#e0bc90', '#8a6450', ['#fff4e0', '#6a4c3c']) },
      { t: 'draw', fn: (ctx, H) => {   // 碎石与掉落的木片
        const R = H.rng(5);
        for (let i = 0; i < 12; i++) { const x = 60 + R() * 400, y = 336 + R() * 56, s = 2.5 + R() * 4.5; if (Math.abs(x - 254) < 170 && y < 350) continue; H.poly([[x - s, y], [x - s * 0.5, y - s * 0.7], [x + s * 0.6, y - s * 0.75], [x + s, y - s * 0.1], [x + s * 0.3, y + s * 0.4]], i % 3 ? '#8c7462' : '#6a5040', 1); }
        H.poly([[378, 366], [406, 359], [409, 363], [381, 370]], '#7a5a40', 1); H.poly([[112, 376], [130, 366], [134, 369], [116, 380]], '#6a5040', 1);
      } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.glow(196, 268, 30, H.C.WARM, 0.5); H.glow(196, 268, 8, '#ffffff', 0.5);
        H.dust(11, 22, 262, 300, 210, 80, '#ffe9c4', 1.1, 0.4);
      } },
    ],
  },

  /* —— 第一幕 —— */
  {
    id: 15, act: 1, key: 'eclipseRift', title: '蚀光裂隙', fallback: 'ambush', fallbackLabel: '草丛伏击（两只普通掠食者）',
    comp: '浮岩峡谷的岩台裂开一道发暗光的缝，一只被星蚀浸透、比同类大一圈的掠食者趴在缝口，头顶悬着暗色光环，身下压着几块暗色蚀晶；焦点是暗环和缝里的光。',
    srcNote: '掠食者 = 第一幕敌人「草原掠食者」生图原图（压暗、偏靛重着色）；岩台 = 第一幕地图 A 地表（浮岩峡谷段）；裂缝、暗环、蚀晶、暗光 = 程序。',
    others: [{ p: en1('act1_grass_stalker_v2'), label: '草原掠食者（第一幕敌人原图）' }],
    verdict: 'fair', note: '掠食者是同一只、换色后像"被浸透"；蚀晶和暗环是程序画的，比生图干净但细节少。',
    shadow: [262, 350, 200, 36],
    layers: [
      PLATE.rock({ cx: 262, cy: 352, rx: 232, ry: 62, depth: 22, seed: 4, draw2: true }),
      { t: 'draw', fn: (ctx, H) => H.crack(21, [[60, 372], [170, 360], [262, 378], [360, 362], [462, 376]], 13, '#141634', '#7a6cff') },
      { t: 'img', src: en1('act1_grass_stalker_v2'), x: 262, y: 346, h: 218, filter: 'brightness(0.78) saturate(0.5) contrast(1.1)', tint: { c: '#6a6cc8', k: 0.6 } },
      { t: 'draw', fn: (ctx, H) => { H.crystals(31, 140, 384, 3, 50, '#2a2850', '#c4b8ff', '#7a6cff'); H.crystals(37, 392, 382, 2, 42, '#2a2850', '#c4b8ff', '#7a6cff'); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.ring(238, 132, 52, 12, 2.2, '#8a7cff', 0.7, 3); H.ring(238, 132, 52, 12, 0.9, '#e4e0ff', 0.6, 0);
        H.glow(262, 356, 120, '#6a5cff', 0.22, 0.25); H.glow(140, 366, 22, '#8a7cff', 0.5); H.glow(392, 364, 18, '#8a7cff', 0.45);
        H.dust(19, 20, 262, 250, 200, 110, '#b8b0ff', 1.1, 0.4);
      } },
    ],
  },
  {
    id: 31, act: 1, key: 'oldCampfire', title: '前人的营火', fallback: 'lastNight', fallbackLabel: '最后一夜（终幕的篝火）',
    comp: '浮岩峡谷的一块平岩上，一圈熄了很久的营火：石头围成圈、灰烬冷透，一块石头刻着星标；火堆旁压着烟熏黄的旧日志，另一侧是一只补给箱；焦点是石圈和日志。',
    srcNote: '旧日志 = 第二幕事件「铜衣客的旧仓」里的皮面日志（抠出）；补给箱 = 同图的木箱（抠出、压暗）；岩台 = 第一幕地图 A 地表；石圈、灰烬、星标、余烟 = 程序。',
    others: [],
    verdict: 'fair', note: '石圈是程序画的卵石，近看偏"图标化"；日志和箱子是生图，质感统一。',
    shadow: [262, 352, 200, 36],
    layers: [
      PLATE.rock({ cx: 262, cy: 352, rx: 214, ry: 62, depth: 24, seed: 7 }),
      { t: 'draw', fn: (ctx, H) => {   // 灰烬 + 石圈（后半圈先画）
        H.ell(262, 340, 82, 26, '#55504c', 0.95); H.ell(262, 338, 52, 15, '#3a3632', 0.8); H.grain(41, 260, 196, 324, 132, 30, ['#8a8480', '#2a2624', '#6a5a50'], 0.6, 1.3);
        for (const [x, y, r] of [[240, 336, -0.4], [270, 340, 0.3], [256, 332, 1.2]]) { ctx.save(); ctx.translate(x * H.S, y * H.S); ctx.rotate(r); H.poly([[-16, -2], [16, -2], [16, 2], [-16, 2]], '#2a2420', 1); ctx.restore(); }
        const R = H.rng(43), N = 11;
        for (const front of [false, true]) for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2 + 0.2, x = 262 + Math.cos(a) * 96, y = 340 + Math.sin(a) * 32; if ((Math.sin(a) > 0) !== front) continue;
          const rx = 16 + R() * 7, ry = 11 + R() * 4; H.ell(x, y + 3, rx, ry * 0.6, '#1e2032', 0.5); H.ell(x, y, rx, ry, '#7c8294', 1); H.ell(x - rx * 0.25, y - ry * 0.35, rx * 0.6, ry * 0.45, '#c8ccd6', 0.55);
          if (i === 2) { const sx = x, sy = y - 1; H.line([[sx - 5, sy], [sx + 5, sy]], 1.1, '#2a2c3e', 0.8); H.line([[sx, sy - 4], [sx, sy + 4]], 1.1, '#2a2c3e', 0.8); H.line([[sx - 3, sy - 3], [sx + 3, sy + 3]], 0.9, '#2a2c3e', 0.7); H.line([[sx - 3, sy + 3], [sx + 3, sy - 3]], 0.9, '#2a2c3e', 0.7); }
        }
      } },
      cut('journal', { x: 160, y: 394, w: 104, rot: -6, filter: 'sepia(0.25) brightness(0.95)' }),
      cut('crate', { x: 392, y: 334, h: 96, filter: 'brightness(0.8) saturate(0.85)' }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.curve([262, 326], [236, 250], [276, 170], 10, '#c8ccd8', 0.14, 6); H.curve([270, 326], [300, 240], [256, 150], 6, '#c8ccd8', 0.12, 5);
        H.dust(13, 14, 262, 240, 190, 100, '#fff0d0', 1, 0.3);
      } },
    ],
  },

  /* —— 第二幕 —— */
  {
    id: 202, act: 2, key: 'sorenPuppet', title: '索伦的机关偶', fallback: 'fb_soren', fallbackLabel: '索伦立绘',
    comp: '灯市街区的木吊架上，一具机关偶卡在半空、身子歪斜，背后的齿轮咬死；年轻灯匠索伦站在架下仰头看它；吊架上挂着两盏纸灯；焦点是半空中的机关偶和咬死的齿轮。',
    srcNote: '索伦 = 第二幕 NPC 立绘；机关偶 = 第二幕敌人「巡卫偶」（缩小、倾斜悬吊）；纸灯 = 第二幕事件「灯烬雨」里的单盏纸灯（抠出）；石台、吊架、绳、齿轮 = 程序。',
    others: [{ p: a2('a2_npc_soren'), label: '索伦（第二幕 NPC 立绘）' }],
    verdict: 'fair', note: '人物和机关偶都是生图，读得懂"卡在半空"；木吊架是程序几何，比较朴素。',
    shadow: [262, 356, 200, 36],
    layers: [
      PLATE.stone({ cx: 262, cy: 360, rx: 232, ry: 56, depth: 18, seed: 11 }),
      { t: 'draw', fn: (ctx, H) => {   // 木吊架：两根立柱 + 横梁
        const wood = '#7a5a42', lit = '#b08a62';
        for (const x of [196, 470]) { H.poly([[x - 6, 352], [x - 6, 70], [x + 6, 66], [x + 6, 350]], wood, 1); H.poly([[x - 6, 352], [x - 6, 70], [x - 2, 69], [x - 2, 351]], lit, 0.8); }
        H.poly([[180, 74], [488, 64], [488, 78], [180, 88]], wood, 1); H.poly([[180, 74], [488, 64], [488, 68], [180, 78]], lit, 0.9);
        H.line([[352, 74], [356, 120]], 1.6, '#d8c8a8', 0.9); H.line([[352, 74], [338, 118]], 1.4, '#d8c8a8', 0.8);
        H.line([[230, 84], [232, 104]], 1.2, '#d8c8a8', 0.9); H.line([[440, 72], [442, 96]], 1.2, '#d8c8a8', 0.9);
      } },
      { t: 'img', src: a2('a2_enemy_guard'), x: 350, y: 112, anchor: [0.5, 0.04], h: 196, rot: 14, filter: 'saturate(0.85)' },
      { t: 'draw', fn: (ctx, H) => { H.gear(398, 182, 20, 10, '#8a6a4c', 1); H.gear(414, 206, 13, 8, '#6a5040', 1); H.line([[398, 182], [420, 196], [426, 214]], 1.6, '#d8c8a8', 0.85); } },
      cut('lanternSmall', { x: 232, y: 104, anchor: [0.5, 0], h: 40 }),
      cut('lanternSmall', { x: 442, y: 96, anchor: [0.5, 0], h: 36, flip: true }),
      { t: 'img', src: a2('a2_npc_soren'), x: 128, y: 400, h: 282 },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(232, 124, 34, H.C.LAMP, 0.5); H.glow(442, 114, 30, H.C.LAMP, 0.45); H.dust(23, 16, 300, 200, 200, 120, '#ffe9c4', 1, 0.35); } },
    ],
  },
  {
    id: 205, act: 2, key: 'nightBarter', title: '夜市以物易物', fallback: 'fb_merchant2', fallbackLabel: '阶城商队商人',
    comp: '夜市尽头的小摊：商人站在铺着深靛粗布的矮桌后，摊开手示意；桌上摆着磨亮的小铃、旧星盘和三张背面朝上的牌；桌角挂一盏纸灯；焦点是桌上"带着故事的东西"。',
    srcNote: '商人 = 第二幕 NPC「阶城商队商人」半身（下半身藏在桌后）；小铃 = 第一幕事件「风铃兽幼崽」尾巴上的铃（抠出）；星盘 = 「铜衣客的旧仓」的黄铜星盘（抠出）；纸灯 = 灯烬雨单盏；矮桌、粗布、牌背 = 程序。',
    others: [{ p: a2('a2_npc_merchant'), label: '阶城商队商人（第二幕 NPC）' }],
    verdict: 'fair', note: '人和物件都是生图；桌子是程序画的平面几何，和生图的手绘感有落差。',
    shadow: [262, 384, 200, 30],
    layers: [
      PLATE.stone({ cx: 262, cy: 372, rx: 226, ry: 46, depth: 14, seed: 13 }),
      { t: 'img', src: a2('a2_npc_merchant'), x: 262, y: 330, h: 300, cutY: [318, 330] },
      { t: 'draw', fn: (ctx, H) => {   // 矮桌 + 深靛粗布
        H.poly([[96, 304], [428, 304], [446, 324], [78, 324]], '#8a6a4e', 1); H.poly([[78, 324], [446, 324], [446, 386], [78, 386]], '#5e4636', 1);
        H.poly([[110, 300], [414, 300], [430, 322], [94, 322]], '#2e3462', 1); H.poly([[94, 322], [430, 322], [424, 362], [100, 362]], '#262b56', 1);
        H.line([[110, 300], [414, 300]], 1, '#8890c8', 0.6); for (const x of [120, 404]) H.poly([[x - 5, 362], [x + 5, 362], [x + 5, 392], [x - 5, 392]], '#4a3628', 1);
        for (const [x, r] of [[188, -0.08], [214, 0.04], [240, 0.12]]) { ctx.save(); ctx.translate(x * H.S, 308 * H.S); ctx.rotate(r); ctx.translate(-x * H.S, -308 * H.S); H.poly([[x - 11, 302], [x + 11, 302], [x + 13, 314], [x - 13, 314]], '#1c2048', 1, 'rgba(232,207,148,.9)', 0.8); H.spark(x, 308, 3.2, '#e8cf94', 0.9); ctx.restore(); }
      } },
      cut('astrolabe', { x: 300, y: 318, h: 26 }),
      cut('bell', { x: 352, y: 318, h: 30 }),
      { t: 'draw', fn: (ctx, H) => { H.line([[428, 300], [428, 150]], 2.4, '#7a5a42', 1); H.line([[428, 152], [404, 152]], 2, '#7a5a42', 1); } },
      cut('lanternSmall', { x: 404, y: 154, anchor: [0.5, 0], h: 44 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(404, 178, 44, H.C.LAMP, 0.55); H.glow(300, 308, 16, H.C.GOLD, 0.35); H.dust(29, 14, 262, 250, 200, 90, '#ffe9c4', 1, 0.3); } },
    ],
  },
  {
    id: 209, act: 2, key: 'priestBlessing', title: '祭司的祝福', fallback: 'fb_mahe', fallbackLabel: '守阶祭司玛赫（半身）',
    comp: '守阶祭司营外的石台上，玛赫站在一方石祭台后，双手捧着刚点亮的纸灯；祭台上两盏小纸灯，身旁立着一座小天秤；灯光化成细小的光点往两边飘；焦点是她手里的灯。',
    srcNote: '玛赫 = 第二幕 NPC 半身（下半身藏在祭台后）；天秤 = 第二幕事件「天秤法庭」整座天秤（缩小）；小纸灯 = 灯烬雨单盏；石台、祭台、祝福光点 = 程序。',
    others: [{ p: a2('a2_npc_mahe'), label: '守阶祭司玛赫（第二幕 NPC）' }, { p: a2('a2_event_balanceCourt'), label: '天秤法庭（第二幕事件图）' }],
    verdict: 'good', note: '人物、天秤、灯全是生图，祭台挡住半身的裁断，拼接痕迹小。',
    shadow: [262, 380, 210, 32],
    layers: [
      PLATE.stone({ cx: 262, cy: 372, rx: 232, ry: 48, depth: 16, seed: 17 }),
      { t: 'img', src: a2('a2_event_balanceCourt'), x: 416, y: 380, h: 170, filter: 'brightness(0.92)' },
      { t: 'img', src: a2('a2_npc_mahe'), x: 222, y: 318, h: 300, cutY: [306, 318] },
      PLATE.stone({ cx: 214, cy: 312, rx: 112, ry: 18, depth: 44, seed: 19, crop: [500, 300, 300, 120], rough: 0.01, facets: 4 }),
      cut('lanternSmall', { x: 150, y: 312, h: 30 }),
      cut('lanternSmall', { x: 278, y: 312, h: 30, flip: true }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.glow(150, 298, 24, H.C.LAMP, 0.45); H.glow(278, 298, 24, H.C.LAMP, 0.45);
        H.dust(31, 30, 222, 170, 170, 90, '#fff1d2', 1.2, 0.5);
      } },
    ],
  },
  {
    id: 211, act: 2, key: 'lostMaster', title: '失踪的灯匠师傅', fallback: 'fb_hauler', fallbackLabel: '拽阶巨偶',
    comp: '改建遗迹里一座石砌机关迷宫（俯看半张），深处一点暖白的灯光是被困的师傅；索伦站在迷宫入口外，提着灯往里看；焦点是迷宫深处的那点灯光。',
    srcNote: '索伦 = 第二幕 NPC 立绘；迷宫台 = 第二幕地图 A 地表材质 + 程序画的石墙迷宫；灯光 = 程序。',
    others: [{ p: a2('a2_npc_soren'), label: '索伦（第二幕 NPC 立绘）' }],
    verdict: 'fair', note: '迷宫是程序画的格子墙，"机关"感弱（没有齿轮滑板）；构图能读懂。',
    shadow: [262, 360, 220, 36],
    layers: [
      PLATE.stone({ cx: 280, cy: 340, rx: 232, ry: 78, depth: 26, seed: 23,
        draw: (ctx, H, L) => {   // 迷宫：透视压扁的格网，按种子挖通道；墙 = 亮顶 + 暗前脸
          const R = H.rng(77), nx = 7, ny = 5, x0 = L.cx - L.rx * 0.78, y0 = L.cy - L.ry * 0.72, cw = (L.rx * 1.56) / nx, ch = (L.ry * 1.44) / ny;
          H.ell(L.cx, L.cy, L.rx, L.ry, '#8a6a52', 0.5);
          const wall = (xa, ya, xb, yb) => { H.poly([[xa - 2, ya - 9], [xb + 2, yb - 9], [xb + 2, yb + 2], [xa - 2, ya + 2]], '#6a4c40', 1); H.poly([[xa - 2, ya - 12], [xb + 2, yb - 12], [xb + 2, yb - 8], [xa - 2, ya - 8]], '#f0d8b0', 1); };
          for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) if (j === 0 || j === ny || R() < 0.42) wall(x0 + i * cw, y0 + j * ch, x0 + (i + 1) * cw, y0 + j * ch);
          for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) if ((i === 0 && j !== ny - 1) || i === nx || R() < 0.4) wall(x0 + i * cw, y0 + j * ch, x0 + i * cw, y0 + (j + 1) * ch);
          H.grain(L.seed + 2, 900, L.cx - L.rx, L.cy - L.ry, L.rx * 2, L.ry * 2, ['#fff4e0', '#5a4038'], 0.25, 1);
        } }),
      { t: 'img', src: a2('a2_npc_soren'), x: 80, y: 412, h: 230 },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(356, 316, 40, H.C.LAMP, 0.6); H.glow(356, 316, 10, '#ffffff', 0.8); H.dust(37, 14, 300, 300, 160, 50, '#ffe9c4', 1, 0.35); } },
    ],
  },
  {
    id: 220, act: 2, key: 'dawnAmbush', title: '拂晓会伏击', fallback: 'fb_apprentice', fallbackLabel: '持灯学徒（一个）',
    comp: '上城暗巷的一段石阶上，两个持灯学徒从左右两头逼近，灯杖顶端的纸灯把巷子照亮，中间的路被堵死；焦点是两盏逼近的灯。',
    srcNote: '学徒 = 第二幕敌人「持灯学徒」生图原图（一正一镜像、一大一小）；石阶 = 第二幕地图 A 地表材质 + 程序石板缝；灯光、低雾 = 程序。',
    others: [{ p: a2('a2_enemy_apprentice'), label: '持灯学徒（第二幕敌人原图）' }],
    verdict: 'good', note: '和第一幕「草丛伏击」同一种做法（同一敌人两只），读得懂。',
    shadow: [262, 370, 210, 34],
    layers: [
      PLATE.stone({ cx: 262, cy: 364, rx: 238, ry: 52, depth: 18, seed: 29 }),
      { t: 'img', src: a2('a2_enemy_apprentice'), x: 150, y: 398, h: 300 },
      { t: 'img', src: a2('a2_enemy_apprentice'), x: 380, y: 372, h: 262, flip: true, filter: 'brightness(0.9)' },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.mist(41, 8, 262, 372, 220, 26, '#c8b8e0', 0.16, 46); H.glow(262, 300, 150, '#ffe0b0', 0.10, 0.5); } },
    ],
  },
  {
    id: 231, act: 2, key: 'starChart', title: '铜衣客的星图残页', fallback: 'oldDepot', fallbackLabel: '铜衣客的旧仓',
    comp: '古董摊的木箱上压着半张撕开的铜箔星图，星点和连线隐隐发光；旁边是一枚黄铜星盘和一本旧日志；焦点是那半张星图。',
    srcNote: '木箱、星盘、日志 = 第二幕事件「铜衣客的旧仓」里抠出的单件；石台 = 第二幕地图 A 地表材质；铜箔星图 = 程序（撕边、刻度环、星点连线）。',
    others: [{ p: a2('a2_event_oldDepot'), label: '铜衣客的旧仓（第二幕事件图）' }],
    verdict: 'fair', note: '箱子和星盘是生图，星图残页是程序画的，铜箔质感偏平。',
    shadow: [262, 380, 200, 30],
    layers: [
      PLATE.stone({ cx: 262, cy: 372, rx: 228, ry: 46, depth: 14, seed: 31 }),
      cut('crate', { x: 262, y: 392, h: 172, filter: 'brightness(0.95)' }),
      { t: 'draw', fn: (ctx, H) => {   // 半张铜箔星图（透视平放在箱顶）
        const P = [[176, 236], [298, 222], [330, 252], [300, 262], [312, 270], [206, 286], [190, 270], [196, 262]];
        H.poly(P, H.grad(176, 222, 330, 286, [[0, '#e8b888', 1], [0.5, '#b8784e', 1], [1, '#8a5a3e', 1]]), 1, 'rgba(255,230,190,.8)', 0.8);
        H.ring(252, 252, 46, 16, 0.7, '#fff0d0', 0.6, 0);
        const st = [[214, 258], [236, 246], [258, 254], [272, 240], [290, 250], [244, 266]];
        H.line(st, 0.8, '#fff0d0', 0.75); for (const [x, y] of st) H.ell(x, y, 2, 1.4, '#fff8e8', 1);
        H.poly([[190, 290], [204, 296], [196, 300]], '#c8885a', 1);
      } },
      cut('astrolabe', { x: 354, y: 262, h: 46 }),
      cut('journal', { x: 158, y: 262, w: 74, rot: 4 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(252, 252, 60, H.C.GOLD, 0.25, 0.4); for (const [x, y] of [[214, 258], [236, 246], [258, 254], [272, 240], [290, 250]]) H.spark(x, y, 4, '#fff4d8', 0.8); H.dust(43, 12, 262, 230, 170, 70, '#ffe9c4', 1, 0.3); } },
    ],
  },

  /* —— 第三幕 —— */
  {
    id: 303, act: 3, key: 'iceTrader', title: '拾冰人的交换', fallback: 'fb_trader3', fallbackLabel: '拾冰人（半身）',
    comp: '冰棱山脊的一块冰台后，拾冰人背着冰筐，伸出手做交换的手势；冰台上摊着几块透冷蓝微光的冰晶；焦点是她伸出的手和冰晶。',
    srcNote: '拾冰人 = 第三幕 NPC 半身（下半身藏在冰台后）；冰面、冰台 = 第三幕地图 A 地表材质；冰晶、微光、雪粒 = 程序。',
    others: [{ p: a3('a3_npc_trader'), label: '拾冰人（第三幕 NPC）' }],
    verdict: 'good', note: '人物是生图本体，冰台挡住裁断；冰晶是程序几何，体积小不抢戏。',
    shadow: [262, 386, 210, 30],
    layers: [
      PLATE.ice({ cx: 262, cy: 376, rx: 232, ry: 46, depth: 16, seed: 37 }),
      { t: 'img', src: a3('a3_npc_trader'), x: 250, y: 324, h: 272, cutY: [312, 324] },
      PLATE.ice({ cx: 262, cy: 318, rx: 150, ry: 20, depth: 46, seed: 41, rough: 0.03 }),
      { t: 'draw', fn: (ctx, H) => { H.crystals(51, 214, 318, 3, 26, '#8ea8d8', '#f4f8ff', null); H.crystals(57, 318, 318, 2, 22, '#8ea8d8', '#f4f8ff', null); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(214, 306, 26, '#9cc0ff', 0.5); H.glow(318, 308, 20, '#9cc0ff', 0.45); H.dust(47, 24, 262, 240, 210, 120, '#e4eeff', 1, 0.45); } },
    ],
  },
  {
    id: 306, act: 3, key: 'iceCrack', title: '冰裂', fallback: 'iceLight', fallbackLabel: '冰下的光（冰面 + 冰洞）',
    comp: '一块冰面正中"咔"地裂开一道曲折深缝，缝里透出深冰蓝的暗光；裂缝对岸放着一只蒙霜的前人货箱，这一侧留着两串脚印；焦点是裂缝。',
    srcNote: '货箱 = 第二幕事件「铜衣客的旧仓」的木箱（抠出、冷色重着色 + 蒙霜）；冰面 = 第三幕地图 A 地表材质；裂缝、脚印、冷光 = 程序。',
    others: [],
    verdict: 'fair', note: '裂缝是程序画的，形态干净但不够"碎"；货箱借自第二幕，蒙霜后能用。',
    shadow: [262, 356, 210, 36],
    layers: [
      PLATE.ice({ cx: 262, cy: 352, rx: 240, ry: 70, depth: 24, seed: 43 }),
      { t: 'draw', fn: (ctx, H) => {
        H.crack(61, [[40, 372], [150, 346], [236, 360], [300, 334], [390, 350], [486, 330]], 14, '#0e1430', '#4a7cff');
        const R = H.rng(63); for (let i = 0; i < 7; i++) { const x = 120 + i * 20 + R() * 6, y = 392 - i * 5; H.ell(x, y, 3.6, 1.8, '#5a70a0', 0.55); H.ell(x + 9, y + 6, 3.6, 1.8, '#5a70a0', 0.55); }
      } },
      cut('crate', { x: 372, y: 330, h: 92, filter: 'saturate(0.45) brightness(1.2)', tint: { c: '#c8d8f0', k: 0.35 } }),
      { t: 'draw', fn: (ctx, H) => H.mound(5, 372, 330, 60, 6, '#f4f8ff', '#a8bce0', ['#ffffff']) },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(262, 350, 160, '#4a7cff', 0.18, 0.2); H.dust(53, 26, 262, 250, 220, 130, '#e4eeff', 1, 0.45); } },
    ],
  },
  {
    id: 308, act: 3, key: 'iceWhisper', title: '冰魄的低语', fallback: 'darkFishing', fallbackLabel: '暗海垂钓（冰洞）',
    comp: '深海冰窟里的一块冰台上空，一团半透明的冰魄像冷白的雾聚成一团，绕着细细的尾巴打旋；冰台上一枚褪色的黄铜名牌；焦点是冰魄。',
    srcNote: '冰台 = 第三幕地图 A 地表材质；冰魄、名牌、冷光 = 全程序（没有可用的生图主体）。',
    others: [],
    verdict: 'poor', note: '冰魄全靠程序光雾，像一团"特效"，缺少生图的形体与细节；建议生图。',
    shadow: [262, 370, 170, 30],
    layers: [
      PLATE.ice({ cx: 262, cy: 368, rx: 190, ry: 50, depth: 22, seed: 47 }),
      { t: 'draw', fn: (ctx, H) => { H.poly([[300, 372], [330, 366], [334, 376], [304, 382]], '#9a8a62', 1, 'rgba(240,240,255,.7)', 0.8); H.line([[306, 374], [326, 370]], 0.8, '#5a5040', 0.6); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.glow(262, 196, 110, '#c8dcff', 0.45); H.glow(262, 196, 52, '#ffffff', 0.5);
        for (const [w, a, b] of [[18, 0.3, 8], [6, 0.6, 2]]) { H.curve([262, 160], [340, 170], [300, 236], w, '#e8f0ff', a, b); H.curve([300, 236], [240, 280], [206, 220], w, '#e8f0ff', a, b); H.curve([206, 220], [190, 160], [262, 160], w * 0.8, '#e8f0ff', a, b); H.curve([206, 220], [236, 300], [252, 350], w * 0.5, '#e8f0ff', a, b); }
        H.dust(59, 40, 262, 210, 110, 90, '#9cc0ff', 1.2, 0.7); H.glow(262, 360, 90, '#9cc0ff', 0.18, 0.3);
      } },
    ],
  },
  {
    id: 310, act: 3, key: 'kidsDrawings', title: '孩子们的画', fallback: 'frozenPod', fallbackLabel: '冰封的星舟舱',
    comp: '冰封殖民地学校的一段矮墙，灰白金属墙面上冻着四张孩子的蜡笔画（太阳、房子、手拉手的小人、星星），表面盖着薄冰，其中一张的冰化开一角、纸角翘起；墙脚堆着积雪；焦点是翘起的那张。',
    srcNote: '全程序：墙、纸、蜡笔涂鸦（故意稚拙）、薄冰反光、积雪；雪地台 = 第三幕地图 A 地表材质。',
    others: [],
    verdict: 'fair', note: '孩子的画本来就该稚拙，程序画反而合适；金属墙偏平，没有生图的旧损细节。',
    shadow: [262, 382, 220, 28],
    layers: [
      PLATE.ice({ cx: 262, cy: 376, rx: 236, ry: 40, depth: 14, seed: 53 }),
      { t: 'draw', fn: (ctx, H) => {
        H.poly([[52, 152], [468, 140], [468, 360], [52, 372]], H.grad(52, 140, 468, 372, [[0, '#b8c0d4', 1], [1, '#7a849e', 1]]), 1);
        H.poly([[52, 152], [468, 140], [476, 132], [60, 144]], '#e4e8f2', 1);
        for (const x of [190, 330]) H.line([[x, 148 - (x - 52) * 0.029], [x, 368 - (x - 52) * 0.029]], 1, '#5a6480', 0.5);
        const paper = (x, y, w, h, r, fn) => { ctx.save(); ctx.translate(x * H.S, y * H.S); ctx.rotate(r); H.poly([[0, 0], [w, 0], [w, h], [0, h]], '#f4efe2', 1); fn(); ctx.restore(); };
        paper(74, 178, 92, 72, -0.04, () => { H.ell(30, 30, 14, 14, '#f2c040', 1); for (let i = 0; i < 8; i++) { const a = i * 0.785; H.line([[30 + Math.cos(a) * 18, 30 + Math.sin(a) * 18], [30 + Math.cos(a) * 25, 30 + Math.sin(a) * 25]], 2, '#f2a030', 1); } H.line([[52, 60], [88, 60]], 3, '#6ab060', 1); });
        paper(196, 172, 96, 76, 0.03, () => { H.poly([[22, 40], [62, 40], [62, 68], [22, 68]], '#e07850', 1); H.poly([[16, 42], [42, 18], [68, 42]], '#4a6ab8', 1); H.poly([[36, 52], [46, 52], [46, 68], [36, 68]], '#7a4a30', 1); H.line([[72, 66], [90, 66]], 3, '#6ab060', 1); });
        paper(318, 176, 104, 72, -0.02, () => { for (const [x, c] of [[28, '#e05a5a'], [52, '#4a7ad8'], [76, '#e0a030']]) { H.ell(x, 20, 7, 7, c, 1); H.line([[x, 27], [x, 48]], 2.4, c, 1); H.line([[x - 9, 58], [x, 48], [x + 9, 58]], 2.4, c, 1); } H.line([[14, 36], [90, 36]], 2.4, '#6a6a7a', 1); });
        paper(128, 268, 90, 68, 0.05, () => { H.spark(30, 30, 16, '#f2c040', 1); H.spark(64, 22, 9, '#f2c040', 1); H.spark(70, 50, 6, '#f2c040', 1); });
        H.poly([[218, 268], [218, 290], [198, 272]], '#fffaf0', 1); H.poly([[198, 272], [218, 290], [210, 274]], '#c8c0b0', 0.7);
        H.poly([[52, 152], [468, 140], [468, 360], [52, 372]], H.grad(52, 140, 300, 372, [[0, '#ffffff', 0.32], [0.45, '#dce8ff', 0.10], [1, '#ffffff', 0.22]]), 1);
        for (const [a, b] of [[[90, 160], [160, 330]], [[260, 152], [300, 260]], [[380, 150], [430, 330]]]) H.line([a, b], 2, '#ffffff', 0.25);
        H.mound(9, 262, 366, 240, 14, '#f4f8ff', '#a8bce0', ['#ffffff']);
      } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.dust(61, 22, 262, 230, 230, 140, '#e4eeff', 1, 0.4); } },
    ],
  },
  {
    id: 311, act: 3, key: 'anchorPort', title: '锚-7 的维修口', fallback: 'fb_anchor7', fallbackLabel: '锚-7（第三幕精英）',
    comp: '冰封殖民地的雪地上立着一台蒙霜的维修终端，屏幕亮着冷白的光，下面是投币口和半开的备件抽屉；旁边蹲着一台熄了灯的锚-7 同型机；焦点是终端屏幕。',
    srcNote: '锚-7 = 第三幕精英生图原图（压暗、熄灯、半埋雪中）；雪地 = 第三幕地图 A 地表材质；终端、屏幕、投币口、抽屉、零件 = 程序。',
    others: [{ p: a3('a3_elite_anchor7'), label: '锚-7（第三幕精英原图）' }],
    verdict: 'fair', note: '终端是程序几何（像 UI 元件），和旁边生图的锚-7 质感对不齐；锚-7 本体效果好。',
    shadow: [262, 370, 220, 34],
    layers: [
      PLATE.ice({ cx: 262, cy: 368, rx: 236, ry: 50, depth: 18, seed: 59 }),
      { t: 'img', src: a3('a3_elite_anchor7'), x: 360, y: 384, h: 210, filter: 'brightness(0.72) saturate(0.6)', tint: { c: '#9fb4e0', k: 0.35 }, cutY: [370, 384] },
      { t: 'draw', fn: (ctx, H) => {   // 终端：正面 + 侧面 + 顶
        H.poly([[112, 150], [212, 146], [228, 156], [128, 160]], '#d8e0f0', 1);
        H.poly([[212, 146], [228, 156], [228, 352], [212, 362]], '#4a5478', 1);
        H.poly([[112, 150], [212, 146], [212, 362], [112, 366]], H.grad(112, 150, 212, 366, [[0, '#8a96b4', 1], [1, '#4e5878', 1]]), 1);
        H.poly([[124, 170], [200, 167], [200, 226], [124, 229]], '#1a2246', 1); H.poly([[128, 174], [196, 171], [196, 222], [128, 225]], H.grad(128, 171, 196, 225, [[0, '#cfe0ff', 0.9], [1, '#7a9ad8', 0.7]]), 1);
        H.gear(162, 196, 12, 8, '#2a3460', 0.85); H.poly([[150, 246], [174, 245], [174, 250], [150, 251]], '#141a34', 1);
        H.poly([[124, 290], [200, 287], [214, 300], [138, 304]], '#6a7698', 1); H.poly([[138, 304], [214, 300], [214, 316], [138, 320]], '#3a4466', 1);
        H.gear(160, 296, 6, 6, '#c8b078', 1); H.gear(186, 294, 5, 6, '#a8a8b8', 1);
        H.mound(7, 168, 360, 80, 10, '#f4f8ff', '#a8bce0', ['#ffffff']);
      } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(162, 198, 60, '#cfe0ff', 0.45); H.glow(162, 248, 10, '#9cc0ff', 0.4); H.dust(67, 22, 262, 240, 220, 130, '#e4eeff', 1, 0.4); } },
    ],
  },
  {
    id: 320, act: 3, key: 'iceAmbush', title: '冰下伏击', fallback: 'fb_eel', fallbackLabel: '渊鳗（一条）',
    comp: '冰面破开一个洞，一条渊鳗张着嘴从洞里窜出、扑向画面左侧，另一条刚从水里探出头；洞口碎冰飞溅；焦点是扑出来的那条。',
    srcNote: '渊鳗 = 第三幕敌人生图原图（一大一小、斜出水面、下半身没入水中）；冰面 = 第三幕地图 A 地表材质；冰洞、碎冰、水花 = 程序。',
    others: [{ p: a3('a3_enemy_eel'), label: '渊鳗（第三幕敌人原图）' }],
    verdict: 'good', note: '敌人本体是生图，冰洞和碎冰是程序；读起来就是"从冰下窜出来"。',
    shadow: [262, 366, 220, 34],
    layers: [
      PLATE.ice({ cx: 262, cy: 362, rx: 240, ry: 60, depth: 20, seed: 61,
        draw: (ctx, H, L) => { H.ell(280, 352, 112, 30, '#0c1430', 1); H.ell(280, 356, 96, 22, H.rgrad(280, 356, 96, [[0, '#2a4a90', 0.9], [1, '#0c1430', 0]]), 1); H.ring(280, 352, 112, 30, 2, '#e8f0ff', 0.6, 0.5); H.grain(L.seed + 2, 700, L.cx - L.rx, L.cy - L.ry, L.rx * 2, L.ry * 2, ['#ffffff'], 0.35, 1); } }),
      { t: 'img', src: a3('a3_enemy_eel'), x: 330, y: 352, anchor: [0.7, 0.62], h: 150, flip: true, rot: -38, cutY: [338, 352], filter: 'brightness(0.85)' },
      { t: 'img', src: a3('a3_enemy_eel'), x: 290, y: 358, anchor: [0.72, 0.6], h: 240, rot: 34, cutY: [342, 358] },
      { t: 'draw', fn: (ctx, H) => { H.crystals(71, 196, 356, 3, 18, '#a8c0f0', '#ffffff', null); H.crystals(73, 382, 358, 2, 16, '#a8c0f0', '#ffffff', null); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { const R = H.rng(79); for (let i = 0; i < 16; i++) H.glow(200 + R() * 170, 250 + R() * 100, 2 + R() * 2.5, '#e8f0ff', 0.8); H.glow(280, 350, 110, '#4a7cff', 0.16, 0.3); } },
    ],
  },

  /* —— 终幕 —— */
  {
    id: 402, act: 4, key: 'favStar', title: '你们最喜欢哪颗星', fallback: 'lastNight', fallbackLabel: '最后一夜（篝火 + 两只杯子）',
    comp: '星界宽台的一小块白瓷台上，两只杯子并排朝着星空；台面嵌着淡金星图；头顶两颗星比别的都亮，一根细光线把它们连起来；焦点是那两颗亮星。',
    srcNote: '两只杯子 = 终幕事件「最后一夜」里的白瓷杯（抠出）；白瓷台 = 终幕地图 A 地表（织机地板）材质；星空圆窗 = 主页深空（游戏全局舞台截图）；亮星、连线、星图 = 程序。',
    others: [{ p: a4('a4_event_lastNight'), label: '最后一夜（终幕事件图，杯子来源）' }],
    verdict: 'good', note: '抒情场景不需要人物，星空 + 两只杯子 + 两颗亮星的构图干净。',
    shadow: [262, 384, 160, 26],
    layers: [
      SKY({ cy: 190 }),
      PLATE.porc({ cx: 262, cy: 372, rx: 170, ry: 40, depth: 16, seed: 67 }),
      cut('cupL', { x: 214, y: 376, h: 58 }),
      cut('cupR', { x: 306, y: 380, h: 62 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.line([[176, 108], [338, 74]], 1, '#fff4d8', 0.45, 0.3);
        H.spark(176, 108, 14, '#fff4d8', 1); H.glow(176, 108, 34, '#fff1d2', 0.5); H.spark(338, 74, 12, '#e6eeff', 1); H.glow(338, 74, 30, '#dce8ff', 0.5);
        H.dust(83, 46, 262, 170, 230, 150, '#e8ecff', 0.9, 0.55);
      } },
    ],
  },
  {
    id: 403, act: 4, key: 'threadEnd', title: '线的另一头', fallback: 'mirror', fallbackLabel: '织星者的镜子',
    comp: '织机外环的平台边缘上空，一根发光的经线从左上垂下、另一头从右边飘来，两个断口之间隔着一小段空隙，断口迸着火星；焦点是那段空隙。',
    srcNote: '白瓷台 = 终幕地图 A 地表材质；星空圆窗 = 主页深空；经线、断口火星、线轴座 = 全程序。',
    others: [],
    verdict: 'fair', note: '没有可借的生图主体，全靠程序光线；意境对，但画面偏"特效图"。',
    shadow: [262, 388, 170, 24],
    layers: [
      SKY({ cy: 200 }),
      PLATE.porc({ cx: 262, cy: 380, rx: 180, ry: 34, depth: 16, seed: 71 }),
      { t: 'draw', fn: (ctx, H) => { H.poly([[96, 372], [118, 370], [120, 336], [98, 338]], '#c8ccd8', 1); H.ell(108, 336, 14, 5, '#e8eaf2', 1); H.ell(108, 352, 16, 6, '#a8afc4', 1); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.curve([60, 40], [150, 120], [236, 210], 7, '#f2d38c', 0.35, 5); H.curve([60, 40], [150, 120], [236, 210], 2.4, '#fff4d8', 1);
        H.curve([480, 160], [380, 236], [292, 222], 7, '#f2d38c', 0.35, 5); H.curve([480, 160], [380, 236], [292, 222], 2.4, '#fff4d8', 1);
        H.curve([108, 336], [80, 200], [70, 60], 1, '#f2d38c', 0.4);
        const R = H.rng(89); for (const [x, y] of [[236, 210], [292, 222]]) { H.glow(x, y, 26, '#ffe6b0', 0.7); H.spark(x, y, 8, '#ffffff', 1); for (let i = 0; i < 8; i++) H.glow(x + (R() - 0.5) * 34, y + (R() - 0.5) * 30, 1.6, '#fff0c8', 0.9); }
        H.dust(91, 30, 262, 200, 220, 150, '#e8ecff', 0.9, 0.45);
      } },
    ],
  },
  {
    id: 405, act: 4, key: 'echoChime', title: '回响·风铃', fallback: 'windBeast', fallbackLabel: '缠住的风铃兽幼崽',
    comp: '星界宽台上空，一枚风铃兽的小铃铛系着布条悬着，刚刚轻响过一声，几圈淡金的声波往外荡开；焦点是铃铛。',
    srcNote: '铃铛 = 第一幕事件「风铃兽幼崽」尾巴上的铃（抠出）；白瓷台 = 终幕地图 A 地表；星空圆窗 = 主页深空；布条、声波、光点 = 程序。',
    others: [{ p: a1('event_windBeast_alpha'), label: '缠住的风铃兽幼崽（第一幕事件图，铃铛来源）' }],
    verdict: 'good', note: '铃铛是生图细节，周围全是光，抒情感足；铃铛在原图里偏小，放大后略软。',
    shadow: [262, 386, 150, 22],
    layers: [
      SKY({ cy: 196 }),
      PLATE.porc({ cx: 262, cy: 378, rx: 160, ry: 32, depth: 14, seed: 73 }),
      { t: 'draw', fn: (ctx, H) => { H.curve([262, 30], [252, 80], [262, 124], 3, '#e8dcc4', 1); H.curve([262, 30], [276, 70], [270, 110], 2, '#d8c8a8', 0.8); } },
      cut('bell', { x: 262, y: 120, anchor: [0.5, 0.02], h: 150 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        for (const [r, a] of [[70, 0.45], [104, 0.3], [140, 0.18]]) H.ring(262, 196, r, r * 0.42, 1, '#f2d38c', a, 1);
        H.glow(262, 196, 60, '#fff1d2', 0.3); H.dust(97, 34, 262, 190, 200, 140, '#fff4d8', 1, 0.55);
      } },
    ],
  },
  {
    id: 406, act: 4, key: 'echoLamp', title: '回响·灯火', fallback: 'lanternRiddle', fallbackLabel: '长暮祭的灯谜（灯摊）',
    comp: '遗赠库的白瓷台上方，一盏环阶城的纸灯从星径那头漂来，拖着一根细线，在台面上投下一圈暖光；焦点是那盏灯。',
    srcNote: '纸灯 = 第二幕事件「灯烬雨」里最大的一盏（抠出）；白瓷台 = 终幕地图 A 地表；星空圆窗 = 主页深空；细线、暖光、灯烬 = 程序。',
    others: [{ p: EMBER, label: '灯烬雨（第二幕事件图，纸灯来源）' }],
    verdict: 'good', note: '纸灯是生图，暖光落在白瓷台上，和第二幕的灯呼应。',
    shadow: [262, 386, 160, 24],
    layers: [
      SKY({ cy: 196 }),
      PLATE.porc({ cx: 262, cy: 378, rx: 168, ry: 34, depth: 14, seed: 79 }),
      cut('lanternBig', { x: 262, y: 236, h: 190 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.curve([262, 236], [300, 300], [270, 360], 1.2, '#f2d38c', 0.55); H.glow(262, 150, 110, '#ffe2a8', 0.32); H.glow(262, 376, 90, '#ffe2a8', 0.35, 0.3);
        H.dust(101, 30, 262, 200, 200, 150, '#ffe9c4', 1.1, 0.5);
      } },
    ],
  },
  {
    id: 407, act: 4, key: 'echoShell', title: '回响·贝灯', fallback: 'lanDive', fallbackLabel: '澜的潜冰（冰洞里的贝灯）',
    comp: '星界深处的一小块白瓷台上，放着一盏暗海的贝灯，半张的贝壳托着一团冷蓝的光，光往上漫成一圈淡淡的光环；焦点是贝灯。',
    srcNote: '贝壳 = 第三幕事件「澜的潜冰」冰洞里的贝壳（抠出）；白瓷台 = 终幕地图 A 地表；星空圆窗 = 主页深空；光环、冷光 = 程序。',
    others: [{ p: a3('a3_event_lanDive'), label: '澜的潜冰（第三幕事件图，贝壳来源）' }],
    verdict: 'good', note: '贝壳在原图里很小，放大后边缘偏软；光环效果好。',
    shadow: [262, 384, 140, 22],
    layers: [
      SKY({ cy: 196, filter: 'brightness(1.15) saturate(1.1) hue-rotate(-8deg)' }),
      PLATE.porc({ cx: 262, cy: 376, rx: 150, ry: 32, depth: 14, seed: 83 }),
      cut('shell', { x: 262, y: 370, h: 96 }),
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.glow(262, 330, 40, '#9cc0ff', 0.6); H.ring(262, 230, 76, 22, 1.4, '#9cc0ff', 0.55, 3); H.ring(262, 170, 50, 14, 1, '#bcd4ff', 0.35, 2);
        H.glow(262, 250, 120, '#7aa0ff', 0.18); H.dust(107, 30, 262, 230, 180, 140, '#bcd4ff', 1, 0.55);
      } },
    ],
  },
  {
    id: 408, act: 4, key: 'soulMemory', title: '星魂的记忆', fallback: 'pathEnd', fallbackLabel: '星径终点（物资 + 光环）',
    comp: '织机外环的平台上空浮着一缕星魂的微光：一团柔和的淡金白光，中心一颗小四芒星，光带绕着它慢慢转；平台上一枚小小的星形徽记；焦点是那团星光。',
    srcNote: '白瓷台 = 终幕地图 A 地表；星空圆窗 = 主页深空；星魂光、光带、徽记 = 全程序（星魂在游戏里本来就是程序光效）。',
    others: [],
    verdict: 'good', note: '星魂在战斗里就是程序光，这里用同一种语言画，反而比生图更贴合。',
    shadow: [262, 386, 150, 22],
    layers: [
      SKY({ cy: 196 }),
      PLATE.porc({ cx: 262, cy: 378, rx: 160, ry: 32, depth: 14, seed: 89, draw2: 1 }),
      { t: 'draw', fn: (ctx, H) => { H.spark(262, 372, 9, '#e8cf94', 1); } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => {
        H.glow(262, 196, 120, '#fff1d2', 0.28); H.glow(262, 196, 50, '#fff4d8', 0.55); H.spark(262, 196, 26, '#ffffff', 1);
        H.curve([170, 230], [262, 120], [354, 172], 2, '#f2d38c', 0.6, 1.5); H.curve([190, 160], [262, 280], [346, 220], 1.6, '#fff4d8', 0.45, 1.5);
        H.dust(113, 46, 262, 200, 170, 140, '#fff4d8', 1.1, 0.6);
      } },
    ],
  },
  {
    id: 411, act: 4, key: 'echoOath', title: '回响·誓约', fallback: 'legacyVault', fallbackLabel: '遗赠库（架子）',
    comp: '最后一夜的白瓷台边缘立着一座前人的信标，细高的旧黄铜塔架顶上一盏冷白信号灯一明一灭；信号光里浮出霍克的半透明影像；塔脚放着系布条的信筒；焦点是信号灯和霍克的影像。',
    srcNote: '霍克 = 第三幕 NPC「霍克」剧情半身（冷色半透明化当投影）；白瓷台 = 终幕地图 A 地表；星空圆窗 = 主页深空；信标塔架、信号光、信筒 = 程序。',
    others: [{ p: a3('a3_npc_hawk_bust'), label: '霍克（第三幕剧情半身）' }],
    verdict: 'fair', note: '霍克投影效果好；信标塔架是程序细线，偏简单。',
    shadow: [262, 386, 170, 24],
    layers: [
      SKY({ cy: 196 }),
      PLATE.porc({ cx: 262, cy: 378, rx: 176, ry: 34, depth: 14, seed: 97 }),
      { t: 'img', src: a3('a3_npc_hawk_bust'), x: 300, y: 340, h: 250, alpha: 0.5, filter: 'grayscale(0.6) brightness(1.2)', tint: { c: '#8ab4ff', k: 0.8 }, cutY: [290, 340], pass: 'back' },
      { t: 'draw', fn: (ctx, H) => {   // 信标塔架：两条立杆 + 横撑
        const c = '#a89a72';
        H.line([[160, 376], [176, 92]], 2.6, c, 1); H.line([[200, 376], [184, 92]], 2.6, c, 1);
        for (let i = 0; i < 7; i++) { const y = 360 - i * 40, k = (376 - y) / 284, xl = 160 + 16 * k, xr = 200 - 16 * k; H.line([[xl, y], [xr, y - 20]], 1.2, c, 0.9); H.line([[xr, y], [xl, y - 20]], 1.2, c, 0.9); }
        H.poly([[170, 92], [190, 92], [194, 78], [166, 78]], '#7a7058', 1); H.ell(180, 72, 9, 8, '#e8f0ff', 1);
        H.poly([[214, 378], [246, 372], [248, 380], [216, 386]], '#8a8a98', 1); H.line([[230, 376], [236, 392]], 1.6, '#c8b8e0', 0.9);
      } },
      { t: 'draw', pass: 'fx', fn: (ctx, H) => { H.glow(180, 72, 70, '#cfe0ff', 0.55); H.spark(180, 72, 16, '#ffffff', 1); H.ring(180, 72, 40, 40, 1, '#cfe0ff', 0.35, 2); H.ring(180, 72, 72, 72, 0.8, '#cfe0ff', 0.18, 2); H.dust(117, 30, 262, 200, 200, 150, '#e8ecff', 0.9, 0.45); } },
    ],
  },
];
