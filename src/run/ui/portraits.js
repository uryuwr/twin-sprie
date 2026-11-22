/* 人物肖像资源（选角与局内页背景，美术策划 2026-11-21）：tools/select_bake.mjs 按"眼—下巴"统一取景烘焙的 webp（显示尺寸 × 2）。
 *   card：选角卡 320×470 全身取景；bust：圆形胸像 128×128（选中区 112、头像徽章 68 都用它等比缩）。
 *   诺瓦只有锁定态的压暗剪影；牧风人同伴没有图（选角卡用程序剪影 WIND_SIL）。 */
const u = (f) => new URL(`../../../assets/ui/select/${f}.webp`, import.meta.url).href;
export const PORTRAIT = Object.freeze({
  lutia: Object.freeze({ card: u('lutia_card'), bust: u('lutia_bust') }),
  gunner: Object.freeze({ card: u('gunner_card'), bust: u('gunner_bust') }),
  rin: Object.freeze({ card: u('rin_card'), bust: u('rin_bust') }),
  nova: Object.freeze({ card: u('nova_card'), bust: null }),
  wind: Object.freeze({ card: null, bust: null }),
});
/** 圆形胸像（没有胸像的角色用名字首字）。size = 显示直径（设计像素）。 */
export function bustHTML(ch, name, size, cls) {
  const P = PORTRAIT[ch], s = size || 68;
  const inner = P && P.bust ? `<img src="${P.bust}" alt="" draggable="false" width="${s}" height="${s}">` : `<b>${String(name || '?').slice(0, 1)}</b>`;
  return `<span class="rn-bust ${cls || ''}" style="width:${s}px;height:${s}px">${inner}</span>`;
}
/** 牧风人同伴的程序剪影（兜帽斗篷 + 牧杖 + 风带；320×470 卡面坐标）。 */
export const WIND_SIL = `<svg class="sl-sil" viewBox="0 0 320 470" aria-hidden="true">
<path class="w" d="M236 150C268 160 292 150 310 132M232 176C262 190 290 186 316 170M226 204C250 222 278 226 304 216"/>
<path class="b" d="M160 62C134 62 116 82 114 108C112 126 118 140 124 150C104 160 92 178 88 200L70 470H250L232 200C228 178 216 160 196 150C202 140 208 126 206 108C204 82 186 62 160 62Z"/>
<path class="h" d="M132 120C136 104 146 96 160 96C174 96 184 104 188 120C180 132 172 138 160 138C148 138 140 132 132 120Z"/>
<path class="s" d="M246 70L236 470"/><circle class="b" cx="247" cy="66" r="9"/></svg>`;
