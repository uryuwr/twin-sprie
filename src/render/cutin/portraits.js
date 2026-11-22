/* 切入演出 · 立绘表（技术美术 2026-11-21；方案 doc/twin-spire/art/切入演出方案_v1.md §4）
 * 纯数据，node / 浏览器 / 小样构建都读它。坐标一律是**源图像素**（file 的原尺寸）。
 *   file      源图（相对 doc/twin-spire/art），烘焙后 assets/cutin/<key>.webp（源图 × BAKE_K）
 *   eye/chin  两眼中点 + 下巴 y（取景只认"眼—下巴"，UI 方法论 §14）；boss 用 fitBox（alpha 包围盒）取景
 *   facing    源图朝向 'R' | 'L'；mirrorOk = 允许镜像（对冲 / 分屏时需要朝向中线）
 *   fx        程序特效种类：muzzle 枪口火（anchors.muzzle = [x, y, 角度°]）/ blade 剑光（anchors.blade = [柄端, 剑尖]）/ orb 星盘（anchors.orb）
 *   protect   程序遮罩里"不许摆"的区域：box [x, y, w, h]、seg [x0, y0, x1, y1, 半径]（脸、持武器的手、武器、光弧）
 *   fade      源图被画框切到的边做渐隐（占宽 / 高的比例 {l, r, t, b}），切入时不露出直线硬边
 *   sway      局部形变参数：amp 摆幅（源图像素）；near / far = 离头心几张脸高开始摆 / 摆满；edge = 离轮廓多少像素以内才摆（见 tools/cutin_bake.mjs）
 * 新角色：补一行 → node tools/cutin_bake.mjs <key>（出 webp + 重算 rigs_data.js）。 */

export const CUTIN_SRC_DIR = '../doc/twin-spire/art';   // 相对 twin-spire 根目录
export const BAKE_K = 0.8;                                // 烘焙缩放：显示最大约源图 × 0.85，DPR 1.25 下 ≈ 1:1

export const PORTRAITS = Object.freeze({
  gunner: Object.freeze({
    // v2（2026-11-21）：枪口火改成橙黄的 ub_02，人物 / 枪与 ub_01 逐像素同位（只有边缘重采样差），眼 / 下巴沿用；枪口锚点按橙黄火焰的走向重量。
    key: 'gunner', file: '角色_v1/gunner/gunner_ub_02.png', w: 1296, h: 1728,
    eye: [372, 662], chin: 795, facing: 'R', mirrorOk: true,
    fx: 'muzzle', anchors: Object.freeze({ muzzle: [[932, 378, -19], [1052, 846, 10]] }),
    protect: Object.freeze({
      box: [[160, 420, 450, 420], [270, 1290, 660, 438]],            // 脸 + 刘海、双腿
      seg: [[560, 640, 945, 362, 92], [690, 1000, 1060, 846, 92]],   // 两把枪（含握把的手）
    }),
    fade: Object.freeze({ l: 0.13, r: 0.04 }),                        // ub_02 右边只剩火焰尾碰边（46 px，ub_01 309 px）：右侧渐隐收窄到 4%
    sway: Object.freeze({ amp: 16, near: 1.2, far: 4.6, edge: 140 }),
  }),
  lutia: Object.freeze({
    key: 'lutia', file: '角色_v1/lutia/lutia_ub_01_silver.png', w: 1296, h: 1728,
    eye: [800, 472], chin: 630, facing: 'R', mirrorOk: true,        // 镜像后星形发饰 / 细辫会换边（待确认清单）
    fx: 'blade', anchors: Object.freeze({ blade: [[40, 985], [1296, 575]] }),
    protect: Object.freeze({
      box: [[540, 320, 540, 400], [60, 790, 520, 270], [40, 1560, 260, 168]],   // 脸、双手、腿
      seg: [[40, 985, 1296, 575, 56],                                 // 剑
        [1030, 0, 1235, 210, 34], [1235, 210, 1292, 560, 34], [1292, 560, 1150, 900, 34], [1150, 900, 700, 1210, 34]],   // 光弧
    }),
    fade: Object.freeze({ l: 0.1, r: 0.07, t: 0.04 }),
    sway: Object.freeze({ amp: 14, near: 1.4, far: 5, edge: 130 }),
  }),
  rin: Object.freeze({
    key: 'rin', file: '角色_凛_v1/rin_cutin.png', w: 1296, h: 1728,
    eye: [760, 308], chin: 390, facing: 'R', mirrorOk: false,
    fx: 'blade', anchors: Object.freeze({ blade: [[282, 319], [1252, 1520]] }),
    protect: Object.freeze({ box: [[578, 122, 322, 300]], seg: [[275, 317, 1256, 1525, 100]] }),
    sway: null,
  }),
  nova: Object.freeze({
    key: 'nova', file: '角色_v1/nova/nova_full_01.png', w: 1248, h: 1872,
    eye: [684, 158], chin: 245, facing: 'R', mirrorOk: true,        // 暂用设定立绘（没有大招图）
    fx: 'orb', anchors: Object.freeze({ orb: [[1036, 300]] }),
    protect: Object.freeze({ box: [[560, 60, 260, 260], [880, 180, 320, 300], [380, 900, 460, 972], [380, 300, 200, 700]], seg: [] }),   // 脸、星盘与托盘的手、腿、垂下的手
    sway: Object.freeze({ amp: 12, near: 2.4, far: 7, edge: 110 }),
  }),
  ise: Object.freeze({
    key: 'ise', file: '角色_v1/enemies/ise_v2_alpha.png', w: 1536, h: 1536, boss: true,
    fitBox: [23, 21, 1444, 1495], core: [528, 671], facing: 'F', mirrorOk: false,
    fx: 'core', anchors: Object.freeze({ core: [[528, 671]] }),
    protect: Object.freeze({ box: [], seg: [] }),
    sway: null,                                                     // 机械体：不做局部形变（只整体漂浮）
  }),
});

/** 角色键 → 切入立绘键（没有专属立绘的角色退回 null：切入只放名字卡，不画人）。 */
export function portraitKeyOf(charKey) { return PORTRAITS[charKey] && !PORTRAITS[charKey].boss ? charKey : null; }
/** 敌人 key → 首领立绘键。 */
export function bossPortraitOf(enemyKey) { return PORTRAITS[enemyKey] && PORTRAITS[enemyKey].boss ? enemyKey : null; }
