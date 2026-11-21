/* 敌人变体 · 各演员的变体规格（技术美术 · 敌人变体 v1，2026-11-21）。
 * 每个基础演员一条（演员 id = assets/actors 目录名或程序演员 id）：
 *   mask   区域遮罩的聚类规则（mask.js regionMask 的 spec）：rules 按顺序第一个命中的生效；eyes = 纹理 UV 里的眼睛椭圆
 *   sock   装饰挂点（部件 body 的纹理 UV）：back 背 / head 头顶 / tail 尾 / ……（装饰网格按自动权重跟身体一起变形，不会"飘"）
 *   shape  体型旋钮 → 骨骼：bulk 壮瘦（body：sx↑ sy↓）、head 头 / 前身（front 等比）、tail 尾 / 背件 / 角刺（back 沿 axis 伸长）
 *   pat    花纹的缺省方向 / 环纹中心（纹理 UV）
 * 坐标都在纹理 UV（0..1），换图只要重量这几个点。颜色一律写色板引用（'a1.shadow' = 第一幕 pal.shadow，'g.deep' = 全局 deep），
 * 由加载源用 src/render/palette_data.js 现解析（不硬编码色值；见 compile.js resolveColor）。
 */

/* ---------------- 基础演员 ---------------- */
export const SPECS = Object.freeze({
  // 草原掠食者（生图 709×495）：棕黄毛 / 奶白腹毛 / 深靛条纹 / 琥珀眼 / 品红尾尖光
  stalker: {
    mask: {
      k: 8,
      rules: [
        { region: 'none', L: [0, 30], h: [0, 70] },            // 深棕线稿、口鼻
        { region: 'accent', C: [30, 99], h: [300, 30] },        // 品红尾尖光
        { region: 'second', L: [80, 100], C: [0, 26] },         // 奶白腹毛
        { region: 'second', L: [58, 70], C: [0, 24], h: [40, 70] },
      ],
      eyes: [{ u: 0.233, v: 0.469, ru: 0.036, rv: 0.042 }, { u: 0.066, v: 0.434, ru: 0.017, rv: 0.032 }],
    },
    sock: { back: [0.54, 0.37], head: [0.27, 0.21], tail: [0.9, 0.5], tailTip: [0.9, 0.67], neck: [0.35, 0.6], shoulder: [0.46, 0.44], hip: [0.66, 0.46] },
    crown: { at: 'head', dv: -0.12 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'x' } },
    pat: { angle: 75, center: [0.5, 0.5] },
  },
  // 晶背甲兽（生图 587×496）：蓝灰甲壳 / 暖灰皮 / 青色晶簇
  crystal: {
    mask: {
      k: 8,
      rules: [
        { region: 'none', L: [0, 30] },
        { region: 'accent', C: [15, 99], h: [180, 240] },       // 晶簇
        { region: 'accent', L: [85, 100] },                     // 晶簇高光
        { region: 'second', h: [20, 120], C: [0, 15] },          // 皮
      ],
      eyes: [{ u: 0.249, v: 0.657, ru: 0.026, rv: 0.03, minL: 30 }],
    },
    sock: { crystal: [0.51, 0.14], shellFront: [0.34, 0.32], shellBack: [0.8, 0.38], head: [0.15, 0.47], tail: [0.95, 0.6], shell: [0.6, 0.3] },
    crown: { at: 'head', dv: -0.16 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'y' } },
    pat: { angle: 20, center: [0.55, 0.35] },
  },
  // 孢子菇（生图 323×288）：品红伞盖 / 白菌柄 / 青色荧光点
  spore: {
    mask: {
      k: 11,
      rules: [
        { region: 'accent', h: [160, 240], C: [15, 99] },       // 青色荧光
        { region: 'second', L: [45, 100], C: [0, 22] },         // 白菌柄与脸
        { region: 'none', L: [0, 45], C: [0, 22] },
      ],
      eyes: [{ u: 0.319, v: 0.545, ru: 0.03, rv: 0.026, minL: 40 }, { u: 0.489, v: 0.556, ru: 0.05, rv: 0.032, minL: 40 }],
    },
    sock: { capTop: [0.53, 0.07], capRight: [0.86, 0.38], capLeft: [0.12, 0.32], capMid: [0.6, 0.2], belly: [0.51, 0.8] },
    crown: { at: 'capTop', dv: -0.07 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'front', axis: 'y' } },
    pat: { angle: 0, center: [0.52, 0.2] },
  },
  // —— 程序演员（借 hawk 模板，纹理在加载时现画；遮罩对现画的纹理现算）——
  jelly: {
    mask: { k: 6, rules: [{ region: 'accent', h: [280, 350], C: [18, 99] }, { region: 'second', L: [88, 100], C: [0, 14] }] },
    sock: { bellTop: [0.5, 0.07], bellLeft: [0.14, 0.42], bellRight: [0.86, 0.42], core: [0.5, 0.38], tent: [0.5, 0.82] },
    crown: { at: 'bellTop', dv: -0.1 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'y' } },
    pat: { angle: 0, center: [0.5, 0.38] },
  },
  drone: {
    mask: { k: 6, rules: [{ region: 'accent', h: [55, 115], C: [14, 99] }, { region: 'accent', h: [190, 250], C: [15, 99], L: [70, 100] }, { region: 'second', L: [40, 76], C: [0, 15] }] },
    sock: { core: [0.5, 0.45], ringLeft: [0.2, 0.47], ringRight: [0.8, 0.42], top: [0.5, 0.17], probe: [0.5, 0.9] },
    crown: { at: 'top', dv: -0.14 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'x' } },
    pat: { angle: -15, center: [0.5, 0.45] },
  },
  // 第二幕程序演员
  emberMoth: {
    mask: { k: 6, rules: [{ region: 'none', L: [0, 30] }, { region: 'accent', L: [88, 100], C: [10, 99] }, { region: 'second', L: [30, 55] }] },
    sock: { wingL: [0.22, 0.3], wingR: [0.8, 0.26], body: [0.5, 0.56], head: [0.43, 0.36] },
    crown: { at: 'head', dv: -0.14 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'y' } },
    pat: { angle: 30, center: [0.5, 0.5] },
  },
  lanternSprite: {
    mask: { k: 6, rules: [{ region: 'eye', L: [0, 40], C: [0, 20] }, { region: 'second', L: [30, 55] }, { region: 'accent', L: [92, 100] }] },
    sock: { top: [0.5, 0.1], bottom: [0.5, 0.86], side: [0.84, 0.46], face: [0.47, 0.46] },
    crown: { at: 'top', dv: -0.1 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'y' } },
    pat: { angle: 0, center: [0.48, 0.46] },
  },
  // 持灯学徒（生图 a2_enemy_apprentice，部件 body 873×1455；第二幕技术美术 2026-11-21 按生图重量）：暖砂袍 = 主色 / 纸灯与白内衬 = 点缀 / 深色裤与发 = 线稿
  lampAcolyte: {
    mask: { k: 6, rules: [{ region: 'accent', L: [86, 100], C: [8, 99] }, { region: 'second', L: [70, 100], C: [0, 10] }, { region: 'none', L: [0, 22] }],
      eyes: [{ u: 0.546, v: 0.385, ru: 0.018, rv: 0.012, minL: 30 }, { u: 0.63, v: 0.385, ru: 0.018, rv: 0.012, minL: 30 }] },
    sock: { staffTop: [0.15, 0.247], hood: [0.624, 0.226], robe: [0.853, 0.7], hem: [0.647, 0.886], belt: [0.72, 0.64] },   // belt：腰带右侧垂带（变体岗 2026-11-21 复核加，挂小灯笼）
    crown: { at: 'hood', dv: -0.07 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'head', tail: { bone: 'staff', axis: 'y' } },
    pat: { angle: 90, center: [0.647, 0.735] },
  },
  sandRay: {
    mask: { k: 6, rules: [{ region: 'accent', L: [88, 100] }, { region: 'second', L: [0, 45] }] },
    sock: { spine: [0.5, 0.36], tail: [0.95, 0.4], wingTip: [0.85, 0.15], head: [0.12, 0.47] },
    crown: { at: 'head', dv: -0.16 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'x' } },
    pat: { angle: -10, center: [0.5, 0.4] },
  },
  // 砂阶蜥（生图 a2_enemy_lizard，部件 body 1473×969；同日按生图重量）：棕鳞 = 主色 / 背上砂岩板与腹 = 次色 / 尾灯 = 点缀 / 琥珀眼
  stepLizard: {
    mask: { k: 6, rules: [{ region: 'accent', L: [88, 100], C: [10, 99] }, { region: 'second', L: [70, 88] }, { region: 'none', L: [0, 25] }],
      eyes: [{ u: 0.198, v: 0.434, ru: 0.02, rv: 0.03, minL: 30 }] },
    sock: { back: [0.519, 0.125], tail: [0.96, 0.373], head: [0.179, 0.187], shoulder: [0.329, 0.434] },
    crown: { at: 'head', dv: -0.12 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'head', tail: { bone: 'tail1', axis: 'x' } },
    pat: { angle: 80, center: [0.485, 0.331] },
  },
  ballista: {
    mask: { k: 6, rules: [{ region: 'accent', h: [60, 110], C: [18, 99], L: [80, 100] }, { region: 'second', L: [70, 100], C: [0, 14] }, { region: 'none', L: [0, 30] }] },
    sock: { arm: [0.14, 0.24], bed: [0.5, 0.64], wheel: [0.32, 0.8], rear: [0.82, 0.5] },
    crown: { at: 'arm', dv: -0.1 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'x' } },
    pat: { angle: 0, center: [0.5, 0.65] },
  },
  // 巡卫偶（生图 a2_enemy_guard，部件 body 1301×1280；同日按生图重量）：灰蓝围巾 = 主色（"罩衣转暖砂"换的就是它）/ 白瓷甲与木件 = 次色 / 灯笼头 = 点缀；没有眼睛
  wardenPuppet: {
    mask: { k: 8, rest: 'second', rules: [{ region: 'accent', L: [86, 100], C: [16, 99] }, { region: 'none', L: [0, 20] }, { region: 'main', h: [200, 330], C: [4, 99], L: [25, 80] }] },   // 只有灰蓝围巾（按色相挑）= 主色，白瓷甲 / 深色关节 / 木件都归次色（亚种只换围巾）；变体岗复核：原 k6 把围巾和灰石甲并成一簇，换色看不出
    sock: { shield: [0.847, 0.604], head: [0.336, 0.178], chest: [0.447, 0.401], spear: [0.034, 0.026], shoulder: [0.63, 0.3] },   // shoulder：持盾侧白瓷肩甲（变体岗复核加，甲片挂这里，不再盖住胸前围巾）
    crown: { at: 'head', dv: -0.08 },   // 强化亚种（外观强度档 2）的头顶光环挂点
    shape: { bulk: 'body', head: 'head', tail: { bone: 'spear', axis: 'y' } },
    pat: { angle: 0, center: [0.45, 0.4] },
  },
  // —— 第三幕生图敌人（第三幕技术美术接入 2026-11-22；work/act3_art/build.mjs，入库前青 → 冷蓝）。挂点名沿用通用的 top / mid / low / side（第三幕 LOOKS 按这几个名字挂）。
  // 霜裔猎手（a3_enemy_hunter，部件 body 1241×1513）：灰蓝冰鳞斗篷与兜帽 = 主色 / 白毛皮与白布衣 = 次色 / 冷光贝与冰鳞亮光 = 点缀；皮肤和皮带不换色
  frostHarpooner: {
    mask: { k: 7, rules: [{ region: 'none', L: [0, 20] }, { region: 'accent', L: [72, 100], C: [18, 99], h: [215, 300] }, { region: 'none', h: [15, 95], C: [10, 99], L: [25, 92] },
      { region: 'second', L: [70, 100], C: [0, 10] }],
      eyes: [{ u: 0.491, v: 0.289, ru: 0.018, rv: 0.015, minL: 30 }, { u: 0.559, v: 0.289, ru: 0.018, rv: 0.015, minL: 30 }] },
    sock: { top: [0.5, 0.067], mid: [0.53, 0.45], low: [0.574, 0.836], side: [0.852, 0.62] },
    crown: { at: 'top', dv: -0.06 },
    shape: { bulk: 'body', head: 'head', tail: { bone: 'cape2', axis: 'y' } },
    pat: { angle: 90, center: [0.53, 0.45] },
  },
  // 渊鳗（a3_enemy_eel，部件 body 1492×809）：深靛鳞身 = 主色 / 半透明鳍 = 次色 / 背上冷蓝光孔 = 点缀
  abyssEel: {
    mask: { k: 9, rules: [{ region: 'none', L: [0, 16] }, { region: 'accent', L: [76, 100], C: [18, 99] }, { region: 'second', L: [58, 100] }],
      eyes: [{ u: 0.145, v: 0.545, ru: 0.012, rv: 0.02, minL: 30 }] },
    sock: { top: [0.42, 0.08], mid: [0.5, 0.51], low: [0.333, 0.676], side: [0.778, 0.614] },
    crown: { at: 'top', dv: -0.08 },
    shape: { bulk: 'body', head: 'head', tail: { bone: 'tail1', axis: 'x' } },
    pat: { angle: 0, center: [0.5, 0.51] },
  },
  // 渊灯鮟鱇（a3_enemy_angler，部件 body 1344×1130）：圆胖的身体 = 主色 / 透明的牙与鳍 = 次色 / 诱光灯 = 点缀
  lampAngler: {
    mask: { k: 6, rules: [{ region: 'none', L: [0, 18] }, { region: 'accent', L: [78, 100], C: [18, 99], h: [215, 300] }, { region: 'second', L: [80, 100], C: [0, 14] }],
      eyes: [{ u: 0.455, v: 0.39, ru: 0.017, rv: 0.02, minL: 30 }] },
    sock: { top: [0.367, 0.284], mid: [0.577, 0.595], low: [0.444, 0.925], side: [0.911, 0.581] },
    crown: { at: 'top', dv: -0.1 },
    shape: { bulk: 'body', head: 'stalk', tail: { bone: 'tail', axis: 'x' } },
    pat: { angle: 0, center: [0.577, 0.595] },
  },
  // 冰棱蛛蟹（a3_enemy_crab，部件 body 1410×1059）：灰蓝甲壳与腿 = 主色 / 背上冰晶簇 = 次色 / 晶簇里的冷蓝光 = 点缀
  spikeCrab: {
    mask: { k: 9, rules: [{ region: 'none', L: [0, 18] }, { region: 'accent', L: [86, 100], C: [14, 99], h: [215, 300] }, { region: 'second', L: [66, 100] }],
      eyes: [{ u: 0.258, v: 0.363, ru: 0.011, rv: 0.015, minL: 30 }, { u: 0.378, v: 0.393, ru: 0.011, rv: 0.015, minL: 30 }] },
    sock: { top: [0.523, 0.296], mid: [0.578, 0.444], low: [0.578, 0.74], side: [0.778, 0.488] },
    crown: { at: 'top', dv: -0.12 },
    shape: { bulk: 'body', head: 'crys', tail: { bone: 'clawU', axis: 'y' } },
    pat: { angle: 0, center: [0.578, 0.444] },
  },
});

/** 没登记的演员：通用规则（极暗 = 线稿；高饱和 = 点缀；很亮且低饱和 = 次色；其余主色）。 */
export const GENERIC_SPEC = Object.freeze({
  mask: { k: 7, rules: [{ region: 'none', L: [0, 22] }, { region: 'accent', C: [42, 99] }, { region: 'second', L: [86, 100], C: [0, 12] }] },
  sock: { top: [0.5, 0.12], mid: [0.5, 0.5], low: [0.5, 0.85], side: [0.85, 0.45] },
  crown: { at: 'top', dv: -0.12 },
  shape: { bulk: 'body', head: 'front', tail: { bone: 'back', axis: 'y' } },
  pat: { angle: 0, center: [0.5, 0.5] },
});
export const specOf = (id) => SPECS[id] || GENERIC_SPEC;

/**
 * 外观强度档（制作人 2026-11-21："亚种要能体现强度升高，用更夸张的体型和装饰让玩家一眼看出这只更强"）：
 *   档 0 = 本种、档 1 = 亚种（LOOKS 原样）、档 2 = 强化亚种：在档 1 外观上放大——更大更壮、动作更沉、装饰更大更多、发光更强、
 *   加一圈头顶"星蚀环"（halo：暗色日冕环 + 白亮边，全部档 2 同一个符号、同一组颜色——深空靛 / 冷紫 / 白，避开 1P 青、2P 琥珀、警示红和品级色；
 *   低画质也保留，它是全游戏"这只是强化的"唯一统一信号——亚种分布岗 2026-11-21 定），没有花纹的补一层荧光纹。纯参数（compile.js amplifyLook），确定性。
 *   演员 id：'stalker~night^2'（亚种的档 2）、'stalker^2'（本种的档 2）；敌人数据写 vtier: 2 即可（cast.js 自动映射）。
 */
export const TIERS = Object.freeze({
  2: Object.freeze({ scale: 1.09, bulk: 0.3, head: 0.15, tail: 0.3, tempo: 0.93, sat: 1.1, glow: 1.25, pat: 1.35, decoS: 1.3, decoN: 2, halo: 0.22, haloColor: 'a2.skyTop', haloDark: 'g.deep' }),
});

/** 个体微差（同遭遇同种敌人自动错开；按 seed 确定，联机两端一致）。size / bulk = 比例，hue = 度，tempo = 比例。 */
export const JITTER = Object.freeze({ size: 0.06, bulk: 0.04, hue: 9, val: 0.05, sat: 0.07, tempo: 0.03, deco: 0.08 });

/* ---------------- 亚种外观（演员 id + '~' + look）----------------
 * region：main / second / accent / eye → { to: 色板引用（转到它的色相）, rot: 直接转多少度, sat, val, tint（给近灰区域加色度，0..0.4） }
 * shape：{ scale 整体, bulk −1..1, head −1..1, tail −1..1 }；tempo：动作 / 待机节奏倍率（重型 < 1）
 * pat：{ kind: spots|stripes|rings|cracks|runes|veins, density, angle（度，缺省用 SPECS.pat.angle）, width, strength, color, glow（发光：加法）, on: {main, second, accent, eye} }
 * deco：[{ kind, at: 挂点名, s（大小：部件高的比例）, rot（度）, z: 1 前 / −1 后, color, color2, n, du, dv }]
 */
export const LOOKS = Object.freeze({
  // ===== 第一幕 =====
  'stalker~night': {   // 夜纹掠食者：深色毛 + 深靛条纹 + 天青荧光眼与尾尖
    region: { main: { to: 'a1.shadow', sat: 0.55, val: 0.62 }, second: { to: 'a1.groundDark', sat: 0.5, val: 0.72 }, accent: { to: 'a1.skyTop', sat: 1.25, val: 1.15 }, eye: { to: 'a1.skyTop', sat: 1.7, val: 1.35, tint: 0.3 } },
    shape: { scale: 1.0, bulk: -0.35, head: 0.1, tail: 0.25 },
    tempo: 1.08,
    pat: { kind: 'stripes', density: 3.2, width: 0.24, strength: 0.7, color: 'g.deep', on: { main: 1, second: 0.5 } },
    deco: [],
  },
  'stalker~moss': {   // 苔背掠食者：草绿灰毛、背上一溜苔藓草叶、更壮更慢
    region: { main: { to: 'a1.ground', sat: 0.8, val: 0.92 }, second: { val: 0.96 } },
    shape: { scale: 1.06, bulk: 0.6, head: 0.15, tail: -0.2 },
    tempo: 0.9,
    pat: { kind: 'spots', density: 5, width: 0.32, strength: 0.35, color: 'a1.groundDark', on: { main: 1 } },
    deco: [{ kind: 'moss', at: 'back', s: 0.3, z: 1, color: 'a1.ground', color2: 'a1.loc', n: 5 }, { kind: 'moss', at: 'hip', s: 0.2, z: 1, color: 'a1.ground', color2: 'a1.loc', n: 3 }, { kind: 'moss', at: 'head', s: 0.16, rot: -10, z: 1, color: 'a1.ground', color2: 'a1.loc', n: 3 }],
  },
  'crystal~thorn': {   // 晶刺甲兽：晶簇更高更尖、头尾也长出晶刺
    region: { accent: { to: 'a1.skyTop', sat: 1.15, val: 1.08 }, main: { val: 0.9 } },
    shape: { scale: 1.02, bulk: 0.1, head: 0, tail: 0.75 },
    tempo: 0.96,
    pat: { kind: 'cracks', density: 3.2, width: 0.07, strength: 0.4, color: 'a1.skyTop', glow: true, on: { accent: 1 } },
    deco: [{ kind: 'crystal', at: 'head', s: 0.24, rot: -25, z: 1, color: 'a1.skyTop', n: 3 }, { kind: 'crystal', at: 'tail', s: 0.2, rot: 30, z: 1, color: 'a1.skyTop', n: 3 }, { kind: 'crystal', at: 'shellFront', s: 0.22, rot: -10, z: 1, color: 'a1.skyTop', n: 2 }],
  },
  'crystal~moss': {   // 苔壳甲兽：甲壳转草绿、苔藓与甲片、晶簇变小
    region: { main: { to: 'a1.ground', sat: 1.1, val: 0.95, tint: 0.16 }, accent: { to: 'a1.ground', sat: 0.6, val: 0.9 } },
    shape: { scale: 1.04, bulk: 0.35, head: 0.1, tail: -0.45 },
    tempo: 0.9,
    pat: { kind: 'spots', density: 6, width: 0.28, strength: 0.3, color: 'a1.loc', on: { main: 1 } },
    deco: [{ kind: 'moss', at: 'shell', s: 0.3, z: 1, color: 'a1.ground', color2: 'a1.loc', n: 6 }, { kind: 'plate', at: 'shellBack', s: 0.22, z: 1, color: 'a1.groundDark', n: 3 }, { kind: 'moss', at: 'head', s: 0.14, z: 1, color: 'a1.ground', color2: 'a1.loc', n: 3 }],
  },
  'spore~violet': {   // 紫荧孢子菇：深紫伞盖 + 发光斑点
    region: { main: { to: 'a1.shadow', sat: 1.05, val: 0.8 }, accent: { to: 'a1.shadow', sat: 1.4, val: 1.2 }, eye: { to: 'a1.shadow', sat: 1.4, val: 1.15, tint: 0.25 } },
    shape: { scale: 1.0, bulk: 0, head: 0.08, tail: 0 },
    tempo: 1.0,
    pat: { kind: 'spots', density: 6.5, width: 0.22, strength: 0.85, color: 'a1.skyTop', glow: true, on: { main: 1 } },
    deco: [],
  },
  'spore~ring': {   // 伞盾孢子菇：伞盖转青绿、更大，同心环纹，伞顶一圈符文环（不用橙褐：贴近 2P 琥珀，保护色）
    region: { main: { to: 'a1.ground', sat: 0.9, val: 0.95 } },
    shape: { scale: 1.06, bulk: 0.2, head: 0.35, tail: -0.1 },
    tempo: 0.94,
    pat: { kind: 'rings', density: 9, width: 0.26, strength: 0.55, color: 'g.porc', on: { main: 1 } },
    deco: [{ kind: 'runeRing', at: 'capTop', s: 0.22, z: 1, color: 'g.gold' }],
  },
  'jelly~deep': {   // 深潮水母：深靛伞盖、更大更慢、伞上环纹
    region: { main: { to: 'a1.shadow', sat: 1.1, val: 0.74 }, accent: { to: 'a1.skyTop', sat: 1.2, val: 1.1 } },
    shape: { scale: 1.1, bulk: 0.2, head: 0.1, tail: 0.3 },
    tempo: 0.85,
    pat: { kind: 'rings', density: 10, width: 0.2, strength: 0.4, color: 'a1.skyTop', glow: true, on: { main: 1 } },
    deco: [],
  },
  'jelly~spark': {   // 荧环水母：伞上荧光纹 + 一圈符文环
    region: { main: { to: 'a1.skyTop', sat: 0.9, val: 1.0 }, accent: { to: 'a1.ground', sat: 1.3, val: 1.15 } },
    shape: { scale: 0.96, bulk: -0.2, head: 0, tail: 0.1 },
    tempo: 1.1,
    pat: { kind: 'veins', density: 3, width: 0.18, strength: 0.8, color: 'a1.skyTop', glow: true, on: { main: 1, second: 1 } },
    deco: [{ kind: 'runeRing', at: 'core', s: 0.5, z: 1, color: 'a1.skyTop' }],
  },
  'drone~mend': {   // 协防维护机：机身染淡草绿、核心外一圈符文环
    region: { main: { to: 'a1.ground', tint: 0.12, val: 0.98 }, accent: { to: 'a1.ground', sat: 1.2, val: 1.05 } },
    shape: { scale: 1.0, bulk: 0.15, head: 0, tail: 0 },
    tempo: 0.95,
    pat: { kind: 'runes', density: 3, width: 0.5, strength: 0.55, color: 'a1.ground', glow: true, on: { main: 1 } },
    deco: [{ kind: 'runeRing', at: 'core', s: 0.62, z: -1, color: 'a1.ground' }],
  },
  'drone~over': {   // 过载维护机：机身满是发光裂纹、核心上一簇小火苗
    region: { main: { val: 0.86, tint: 0.08, to: 'a1.accent' }, accent: { to: 'g.gold', sat: 1.3, val: 1.2 } },
    shape: { scale: 1.0, bulk: -0.1, head: 0.1, tail: 0.15 },
    tempo: 1.12,
    pat: { kind: 'cracks', density: 3.6, width: 0.08, strength: 0.85, color: 'g.core', glow: true, on: { main: 1, second: 1 } },
    deco: [{ kind: 'flame', at: 'top', s: 0.34, z: 1, color: 'g.core', color2: 'g.gold' }],
  },
  // ===== 第二幕 =====
  'emberMoth~ash': {   // 灰翅灯烬蛾：翅膀压暗 + 眼斑
    region: { main: { to: 'a2.groundDark', sat: 0.8, val: 0.78 }, accent: { val: 1.1 } },
    shape: { scale: 1.02, bulk: 0, head: 0, tail: 0.2 },
    tempo: 1.0,
    pat: { kind: 'spots', density: 3, width: 0.3, strength: 0.7, color: 'a2.shadow', on: { main: 1 } },
    deco: [],
  },
  'lanternSprite~bell': {   // 风铃灯笼精：灯底挂一串风铃
    region: { main: { to: 'a2.ground', sat: 0.9, val: 1.0 } },
    shape: { scale: 1.0, bulk: 0.1, head: 0, tail: 0 },
    tempo: 1.0,
    pat: { kind: 'rings', density: 7, width: 0.18, strength: 0.3, color: 'a2.groundDark', on: { main: 1 } },
    deco: [{ kind: 'bell', at: 'bottom', s: 0.3, z: 1, color: 'a2.accent', color2: 'g.gold', n: 2 }],
  },
  'lampAcolyte~veil': {   // 纱灯学徒：长袍上一列发光符文、身侧多挂一盏小灯笼
    region: { main: { to: 'a2.groundDark', sat: 0.55, val: 0.9 } },   // 生图袍子饱和度高，0.9 会染成艳紫；0.55 = 灰紫纱（变体岗复核）
    shape: { scale: 1.0, bulk: -0.2, head: 0, tail: 0 },
    tempo: 1.05,
    pat: { kind: 'runes', density: 3.4, width: 0.5, strength: 0.6, color: 'a2.accent', glow: true, on: { main: 1 } },
    deco: [{ kind: 'lantern', at: 'belt', s: 0.22, z: 1, color: 'g.gold', color2: 'a2.shadow' }],   // a2.accent 是米白，画出来像白球；改暖金纸灯配灰紫袍
  },
  'sandRay~glass': {   // 琉璃沙脊鳐：翼膜里一道道发光脉络
    region: { main: { to: 'a2.skyLow', sat: 0.8, val: 1.05 }, accent: { val: 1.15 } },
    shape: { scale: 1.04, bulk: -0.15, head: 0, tail: 0.4 },
    tempo: 1.06,
    pat: { kind: 'veins', density: 2.6, width: 0.16, strength: 0.75, color: 'a2.accent', glow: true, on: { main: 1 } },
    deco: [],
  },
  'stepLizard~scale': {   // 石鳞砂阶蜥：背上加一排石甲片，更壮更慢
    region: { main: { to: 'a2.groundDark', sat: 0.3, val: 0.88 } },   // 生图棕鳞饱和度高，0.7 会染成艳紫；0.3 = 灰石色（变体岗复核）
    shape: { scale: 1.06, bulk: 0.5, head: 0.12, tail: -0.1 },
    tempo: 0.88,
    pat: { kind: 'cracks', density: 4, width: 0.1, strength: 0.4, color: 'a2.shadow', on: { main: 1 } },
    deco: [{ kind: 'plate', at: 'back', s: 0.3, z: 1, color: 'a2.ground', n: 4 }],
  },
  'ballista~rune': {   // 符文弩车：车身刻满发光符文
    region: { main: { val: 0.9 }, accent: { to: 'a2.accent', sat: 1.2, val: 1.15 } },
    shape: { scale: 1.0, bulk: 0.1, head: 0.1, tail: 0 },
    tempo: 0.96,
    pat: { kind: 'runes', density: 3, width: 0.5, strength: 0.7, color: 'a2.accent', glow: true, on: { main: 1, second: 0.6 } },
    deco: [{ kind: 'runeRing', at: 'bed', s: 0.24, z: 1, color: 'a2.accent' }],
  },
  'wardenPuppet~tower': {   // 塔盾巡卫偶：罩衣转暖砂、肩上加甲片、挂一只铃
    region: { main: { to: 'a2.ground', sat: 0.35, val: 1.05, tint: 0.55 } },   // 生图围巾灰蓝、平均色度 0.049 < 0.06 → 按近灰处理（不转色相只补色度）：先压掉原蓝，再补足暖砂（变体岗复核）
    shape: { scale: 1.04, bulk: 0.3, head: 0, tail: 0 },
    tempo: 0.92,
    pat: { kind: 'stripes', density: 3, angle: 0, width: 0.25, strength: 0.35, color: 'a2.groundDark', on: { main: 1 } },
    deco: [{ kind: 'plate', at: 'shoulder', s: 0.15, z: 1, color: 'a2.groundDark', n: 2 }, { kind: 'bell', at: 'shield', s: 0.16, z: 1, color: 'a2.accent', color2: 'g.gold', n: 1 }],
  },
  // ===== 第三幕（演员 id = 敌人 key；挂点用通用规格 top / mid / low / side，美术到位后在 SPECS 里补专属挂点）=====
  // 第三幕荧光只用冷蓝（a3.accent），不用青 / 青绿；不画白色几何（美术主基调 §3）
  'iceWisp~deep': {
    region: { main: { to: 'a3.shadow', sat: 0.9, val: 0.78 }, accent: { to: 'a3.accent', sat: 1.2, val: 1.3 } },
    shape: { scale: 1.05, bulk: 0.2, head: 0, tail: 0.2 },
    tempo: 0.92,
    pat: { kind: 'veins', density: 3, width: 0.16, strength: 0.6, color: 'a3.accent', glow: true, on: { main: 1, second: 1 } },
    deco: [{ kind: 'icicle', at: 'low', s: 0.22, z: 1, color: 'a3.accent', n: 4 }],
  },
  'glintFish~dark': {
    region: { main: { to: 'a3.skyTop', sat: 0.9, val: 0.72 }, accent: { to: 'a3.accent', sat: 1.25, val: 1.25 } },
    shape: { scale: 1.0, bulk: 0.1, head: 0, tail: 0 },
    tempo: 1.0,
    pat: { kind: 'rings', density: 8, width: 0.18, strength: 0.4, color: 'a3.accent', glow: true, on: { main: 1 } },
    deco: [],
  },
  'frostHarpooner~white': {
    region: { main: { to: 'a3.main', sat: 0.5, val: 1.12, tint: 0.1 } },
    shape: { scale: 1.0, bulk: 0.15, head: 0, tail: 0 },
    tempo: 1.0,
    pat: { kind: 'rings', density: 6, width: 0.16, strength: 0.3, color: 'a3.accent', on: { main: 1 } },
    deco: [{ kind: 'frost', at: 'top', s: 0.16, z: 1, color: 'a3.main' }],
  },
  'colonyBot~rust': {
    region: { main: { to: 'a3.groundDark', sat: 0.8, val: 0.82 } },
    shape: { scale: 1.0, bulk: 0.1, head: 0, tail: 0 },
    tempo: 0.94,
    pat: { kind: 'cracks', density: 3.5, width: 0.08, strength: 0.7, color: 'a3.accent', glow: true, on: { main: 1, second: 1 } },
    deco: [],
  },
  'abyssEel~glow': {
    region: { main: { val: 0.85 }, accent: { to: 'a3.accent', sat: 1.3, val: 1.3 } },
    shape: { scale: 1.02, bulk: -0.15, head: 0, tail: 0.3 },
    tempo: 1.06,
    pat: { kind: 'veins', density: 2.8, width: 0.18, strength: 0.75, color: 'a3.accent', glow: true, on: { main: 1 } },
    deco: [],
  },
  'lampAngler~twin': {
    region: { accent: { to: 'a3.accent', sat: 1.2, val: 1.2 } },
    shape: { scale: 1.04, bulk: 0.15, head: 0.1, tail: 0 },
    tempo: 0.95,
    pat: { kind: 'rings', density: 7, width: 0.2, strength: 0.35, color: 'a3.accent', on: { main: 1 } },
    deco: [{ kind: 'lantern', at: 'top', s: 0.22, du: 0.12, z: 1, color: 'a3.accent', color2: 'a3.groundDark' }],
  },
  'spikeCrab~frost': {
    region: { main: { to: 'a3.main', sat: 0.7, val: 1.1, tint: 0.08 } },
    shape: { scale: 1.04, bulk: 0.3, head: 0, tail: 0 },
    tempo: 0.9,
    pat: { kind: 'cracks', density: 4, width: 0.08, strength: 0.35, color: 'a3.accent', on: { main: 1 } },
    deco: [{ kind: 'frost', at: 'top', s: 0.2, z: 1, color: 'a3.main' }, { kind: 'icicle', at: 'low', s: 0.18, z: 1, color: 'a3.accent', n: 5 }],
  },
});

/** 小样 / 单测用：一个空外观（只吃个体微差）。 */
export const NO_LOOK = Object.freeze({ region: {}, shape: {}, tempo: 1, pat: null, deco: [] });
