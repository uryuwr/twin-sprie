/* hud · 能力牌脚下小标（局内 UI 岗 2026-11-22，合体技引导 v2 · Q4，制作人定 A；对比页 doc/twin-spire/ui/合体技引导_v2）
 * 数据只读规则岗的 selectors.powerList(s, pid) → [{id, name, n, up, stack, vals, text, src}]（CORE_REV 20：同名合成一项、按首次打出排序；
 * n = 层数（生效张数），up = 其中几张升级，text = 合计后的效果富文本，含"不可叠加"项时 text 里自带说明）。
 * 画法 = 状态行里的一枚小标（图标 + 层数，1 层不写数字），图标外一圈金线表示"能力（整场有效）"；世界层（GPU）与 DOM 回落同一份数据。
 * 每人最多 POWER_MAX 枚，多了最后一枚换成"+N"，悬停列出全部。纯函数（node 可测），不碰 DOM。 */

export const POWER_MAX = 5;

/* 图标：按合计数值 vals 的主键取（icons.js 的关键词图标），对不上的用通用"增益"。顺序 = 优先级。 */
const ICON_BY = [
  ['onBigDet', 'str'], ['str', 'str'], ['capEnergy', 'energy'],
  ['turnLoad', 'load'], ['refill', 'load'], ['shellBonus', 'load'], ['loadSpill', 'load'], ['ammoCapPlus', 'ammo'],
  ['ember', 'burn'], ['hitBurnMarked', 'burn'], ['burnCapPlus', 'burn'], ['burnSpill', 'burn'], ['burnNoDecay', 'burn'],
  ['turnThorns', 'thorns'], ['thornsMark', 'thorns'], ['tauntDouble', 'thorns'], ['keepBlock', 'block'], ['interceptTurn', 'intercept'],
  ['detDraw', 'det'], ['bothDetDraw', 'det'], ['onEcho', 'echo'], ['onRedirect', 'taunt'],
  ['markCapPlus', 'mark'], ['markSpill', 'mark'], ['firstMarkPlus', 'mark'], ['markKeep', 'mark'], ['oath', 'mark'],
];
export function powerIcon(vals) {
  if (vals) for (const [k, ic] of ICON_BY) if (vals[k]) return ic;
  return 'buff';
}

/** 某人的能力列表（selectors 没有 powerList 时为空）。 */
export function powersOf(rules, s, pid) {
  const f = rules && rules.powerList;
  if (typeof f !== 'function') return [];
  try { return f(s, pid) || []; } catch (e) { return []; }
}
export const powerSig = (pl) => (pl && pl.length ? '|pw:' + pl.map((p) => p.id + '*' + p.n + '*' + (p.up | 0)).join(',') : '');

/** 状态行要画的能力小标：前 POWER_MAX 枚（多了最后一枚换成 +N）。 */
export function powerChips(pl) {
  if (!pl || !pl.length) return [];
  const over = pl.length > POWER_MAX;
  const show = over ? pl.slice(0, POWER_MAX - 1) : pl;
  const out = show.map((p) => ({ key: 'pw:' + p.id, id: p.id, icon: powerIcon(p.vals), value: p.n > 1 ? p.n : null }));
  if (over) out.push({ key: 'pw+', more: '+' + (pl.length - show.length) });
  return out;
}

/** 悬停浮签（overlay.tip 的 opts）：一枚 = 名字 ×层数 + 合计效果 + 升级张数；"+N" = 列出全部。 */
export function powerTip(pl, key) {
  if (!pl || !pl.length) return null;
  if (key === 'pw+') return { title: `能力 · ${pl.length} 种`, lines: pl.map((p) => ({ name: p.name + (p.n > 1 ? ' ×' + p.n : ''), text: p.text })) };
  const p = pl.find((x) => 'pw:' + x.id === key);
  if (!p) return null;
  const lines = [{ name: '', text: p.text }];
  const foot = [p.n > 1 ? `${p.n} 张合计` : '', p.up ? `其中 ${p.up} 张已升级` : '', '整场有效'].filter(Boolean).join(' · ');
  lines.push({ name: '', text: foot });
  return { title: `${p.name}${p.n > 1 ? ' ×' + p.n : ''} · 能力`, lines };
}
