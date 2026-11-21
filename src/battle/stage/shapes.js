/* 灰盒形状（静态 SVG 片段）：一律画成朝右、坐标 = 未缩放的标准框（w × h），脚底在 (w/2, h)。
 * 只是占位剪影（头 + 身体 + 识别色竖条），刻意不带画风、不画脸（CLAUDE.md：代码不画人物 / 人脸）；
 * 之后换 Q 版骨骼小人 / 代码敌人只换 actor 实现，不改这里的调用方。
 * 类名（颜色全部在 stage.css 里走令牌）：
 *   b  身体（灰盒主体）   hd 头 / 亮面   st 识别色竖条（--pc）   ln 细线（触须、环）   lb 粗肢体线   ac 小亮点
 * 同一段标记会再画一份放进受击闪白层（.ts-stg-a-fl），所以这里只写形状，不写颜色。
 */

/** 玩家灰盒（CHIBI 160×220，身高 210：头顶 y 10，头径 72）。朝向楔形只是"朝哪边"的提示，不是脸。 */
const PLAYER =
  '<path class="b" d="M64 166 L61 213 Q69 219 77 213 L79 168 Z M81 168 L83 213 Q91 219 99 213 L96 166 Z"/>' +
  '<path class="b" d="M57 90 Q43 118 49 148 L58 146 Q55 121 66 98 Z M103 90 Q117 118 111 148 L102 146 Q105 121 94 98 Z"/>' +
  '<path class="b" d="M60 86 Q80 77 100 86 L113 170 Q80 181 47 170 Z"/>' +
  '<rect class="st" x="75" y="90" width="10" height="80" rx="4"/>' +
  '<circle class="hd" cx="80" cy="46" r="36"/>' +
  '<path class="ac" d="M107 39 L121 46 L107 53 Z"/>';

/** 浮游水母（S 120×130）：伞 + 触须，悬浮。 */
const JELLY =
  '<path class="ln" d="M32 68 q-7 14 0 28 t0 24 M47 70 q6 14 0 28 t0 20 M60 70 q-6 16 0 30 t0 22 M73 70 q6 14 0 28 t0 20 M88 68 q-7 14 0 28 t0 24"/>' +
  '<path class="b" d="M18 64 C16 30 38 12 60 12 C82 12 104 30 102 64 Q91 72 81 64 Q71 72 60 64 Q49 72 39 64 Q29 72 18 64 Z"/>' +
  '<ellipse class="ac" cx="60" cy="40" rx="17" ry="10"/>';

/** 孢子菇（S）：菌盖 + 菌柄 + 斑点。 */
const SPORE =
  '<path class="b" d="M48 64 Q44 100 40 127 Q60 132 80 127 Q76 100 72 64 Z"/>' +
  '<path class="hd" d="M12 64 C12 30 36 14 60 14 C84 14 108 30 108 64 Q60 77 12 64 Z"/>' +
  '<circle class="ac" cx="38" cy="42" r="6"/><circle class="ac" cx="62" cy="30" r="7"/><circle class="ac" cx="86" cy="46" r="5"/><circle class="ac" cx="54" cy="55" r="4"/>';

/** 织星者维护机（S）：上下两枚菱形 + 核心 + 斜环，悬浮。 */
const DRONE =
  '<ellipse class="ln" cx="60" cy="66" rx="48" ry="12" transform="rotate(-10 60 66)"/>' +
  '<path class="b" d="M40 60 L12 52 L19 72 L40 72 Z M80 60 L108 52 L101 72 L80 72 Z"/>' +
  '<path class="b" d="M60 12 L78 46 L60 57 L42 46 Z"/>' +
  '<path class="b" d="M60 120 L72 88 L60 78 L48 88 Z"/>' +
  '<circle class="hd" cx="60" cy="66" r="13"/>';

/** 晶背甲兽（M 180×220，身高 200）：拱背 + 背上晶刺 + 头在右前。 */
const CRYSTAL =
  '<path class="lb" d="M46 186 L42 214 M74 192 L72 216 M124 192 L127 216 M150 184 L156 214"/>' +
  '<path class="b" d="M18 196 Q10 132 62 106 Q112 84 150 116 Q176 140 170 196 Q94 210 18 196 Z"/>' +
  '<path class="hd" d="M52 112 L62 42 L82 102 Z M84 100 L102 22 L118 100 Z M118 110 L140 52 L146 126 Z"/>' +
  '<path class="b" d="M148 150 Q178 144 178 168 Q176 188 152 188 Z"/>';

/** 草原掠食者（M）：低伏的四足 + 尾巴，头朝右。 */
const STALKER =
  '<path class="ln" d="M30 140 Q6 122 14 92"/>' +
  '<path class="lb" d="M50 160 L44 214 M70 166 L68 216 M112 166 L116 216 M132 160 L140 214"/>' +
  '<ellipse class="b" cx="88" cy="146" rx="62" ry="28"/>' +
  '<path class="hd" d="M140 126 L146 104 L154 130 Z"/>' +
  '<path class="b" d="M128 126 L178 140 L170 160 L132 166 Z"/>';

/** 通用灰盒（未登记的敌人、精英 / 首领占位）：按框尺寸现算的圆角身体 + 头。 */
function blob(w, h) {
  const bw = w * 0.6, bh = h * 0.55;
  return '<rect class="b" x="' + (w - bw) / 2 + '" y="' + (h - bh) + '" width="' + bw + '" height="' + bh + '" rx="' + Math.min(bw, bh) * 0.25 + '"/>' +
    '<circle class="hd" cx="' + w / 2 + '" cy="' + (h - bh - w * 0.12) + '" r="' + w * 0.16 + '"/>' +
    '<path class="ac" d="M' + (w / 2 + w * 0.14) + ' ' + (h - bh - w * 0.16) + ' l' + w * 0.08 + ' ' + w * 0.04 + ' l' + -w * 0.08 + ' ' + w * 0.04 + ' Z"/>';
}

const TABLE = { player: PLAYER, jelly: JELLY, spore: SPORE, drone: DRONE, crystal: CRYSTAL, stalker: STALKER };

/** 某个形状的 SVG 片段（字符串，只在建 Actor 时用一次，不在热路径里拼）。w / h = 标准框尺寸（未缩放）。 */
export function shapeMarkup(shape, w, h) {
  return TABLE[shape] || blob(w, h);
}

/** 伏星立牌上的四角星纹章（静态路径，20×20 视框）。 */
export const TRAP_GLYPH = 'M10 1 Q11.6 8.4 19 10 Q11.6 11.6 10 19 Q8.4 11.6 1 10 Q8.4 8.4 10 1 Z';
