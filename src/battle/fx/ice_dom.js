/* 凛的冰系状态 · DOM 回退（特效美术 2026-11-23；规范 v2 §7）。
 * 世界层在画时（GPU，画质 mid / high）冻伤 / 冻结 / 霜铠由全局舞台的 vfx.setUnit 画（src/render/vfx.js frostSprites / frozenSprites / armorSprites）；
 * 世界层不在画（画质 low / 无 WebGL / 上下文丢失 / ?render=legacy / node 单测）时走这里：每个单位一枚静态 SVG（原点在胸口；冻伤 / 冻结用 --ice-*，霜铠冰片用 --plate-*，样式在 fx.css），
 *   冻伤 = 身上几处霜斑（六角雪晶）、冻结 = 脚下一圈半透明冰棱（最高到腰，不罩脸）、霜铠 = 身前几片冰片。
 * 性能：没有动画、没有 rAF；只在"层数 → 斑数 / 片数"或站位变化时写 DOM（写入计入 stats.writes），静止时零写入。 */

/** 霜斑落点（外侧轻点，避开胸口中央星痕小标与脸部）：[x, y, 尺寸]。 */
const SPOTS = [[46, -12, 0.72], [-48, -16, 0.68], [-42, 18, 0.64], [48, 20, 0.62], [32, -32, 0.56]];
/** 冻结冰壳：脚下一组高低错落的切面冰晶 + 居中半透明棱面罩（底部严格贴齐 y=0，不探进血条）。 */
const SHELL = [[-54, 78, 12], [-34, 108, 15], [2, 118, 16], [38, 102, 14], [56, 74, 12], [-22, 46, 10], [24, 48, 10]];
/** 霜铠冰片（胸口为原点，身前朝右为正面）：[x, y, 高, 倾角°]。 */
const PLATES = [[70, 30, 32, 0], [54, 40, 26, -22], [86, 42, 26, 22]];

const r1 = (v) => Math.round(v * 10) / 10;
function flake(x, y, k) {
  // 六角雪晶：三根主臂 + 每根臂梢一对小枝（双描边：外深内亮，亮底 / 暗底都读得出）
  const d = 'M0 -10V10M-8.66 -5L8.66 5M-8.66 5L8.66 -5M0 -10l-3 -3M0 -10l3 -3M0 10l-3 3M0 10l3 3M-8.66 -5l-1.2 -4M-8.66 -5l-4.1 0.8M8.66 5l1.2 4M8.66 5l4.1 -0.8M-8.66 5l-1.2 4M-8.66 5l-4.1 -0.8M8.66 -5l1.2 -4M8.66 -5l4.1 0.8';
  return `<g transform="translate(${x} ${y}) scale(${r1(k * 0.82)})"><path class="fk-o" d="${d}"/><path class="fk-i" d="${d}"/></g>`;
}
function spike(x, h, w, base) {
  const y0 = base || 0;
  return `<path class="ic" d="M${x - w} ${y0}L${r1(x - w * 0.72)} ${r1(y0 - h * 0.62)}L${x} ${y0 - h}L${r1(x + w * 0.66)} ${r1(y0 - h * 0.56)}L${x + w} ${y0}Z"/>` +
    `<path class="ic-hi" d="M${r1(x - w * 0.16)} ${r1(y0 - 4)}L${x} ${r1(y0 - h * 0.86)}"/>`;
}
const PRISM = '<path class="ic" opacity="0.52" d="M-44 0L-56 -48L-28 -86L6 -94L42 -78L54 -40L44 0Z"/><path class="ic-hi" d="M-26 -72L18 -14M-8 -80L30 -28"/>';
const SVG = '<svg viewBox="-120 -140 240 320" width="240" height="320" aria-hidden="true">' +
  '<g class="z">' + SHELL.map(([x, h, w]) => spike(x, h, w)).join('') + PRISM + '</g>' +
  '<g class="f">' + SPOTS.map(([x, y, k]) => flake(x, y, k)).join('') + '</g>' +
  '<g class="a">' + PLATES.map(([x, y, h, deg]) => `<g transform="translate(${x} ${y}) rotate(${deg})">${spike(0, h, 7, h * 0.5)}</g>`).join('') + '</g>' +
  '</svg>';

/** 层数 → 霜斑数（同 GPU 版：1 / 2–3 / 4–5 / 6–7 / 8+ → 1–5）、霜铠层数 → 冰片数（1–2 / 3–4 / 5+ → 1–3）。 */
export const frostSpots = (n) => (n > 0 ? Math.min(5, 1 + (n >> 1)) : 0);
export const armorPlates = (n) => (n > 0 ? Math.min(3, (n + 1) >> 1) : 0);

/**
 * @param {HTMLElement} layer  fx 层（#ts-world 里的 .ts-fx，设计坐标 1600×900）
 * @param {Document} doc
 * @param {{writes: number}} stats  fx 的写入计数
 */
export function createIceDom(layer, doc, stats) {
  const els = new Map();   // ref → { el, k: 上次写入的键 }
  function get(ref) {
    let it = els.get(ref);
    if (it) return it;
    const el = doc.createElement('div');
    el.className = 'ts-fx-ice';
    el.setAttribute('data-ref', ref);
    el.innerHTML = SVG;
    layer.appendChild(el);
    stats.writes += 3;
    it = { el, k: '', on: false };
    els.set(ref, it);
    return it;
  }
  function hide(it) { if (it.on) { it.on = false; it.k = ''; it.el.style.display = 'none'; stats.writes++; } }
  return {
    /**
     * list = [{ ref, frost, frozen, armor }]（只列有冰系状态的单位）；null = 世界层在画（GPU 版负责），全部收起。
     * place(ref) → { x, y, s, foot }：胸口（设计坐标）、缩放（站位缩放 × 体型）、胸口到脚底（按缩放还原的设计 px）。
     */
    sync(list, place) {
      const seen = list ? new Set() : null;
      if (list) for (const u of list) {
        const f = frostSpots(u.frost | 0), z = u.frozen ? 1 : 0, a = armorPlates(u.armor | 0);
        if (!f && !z && !a) continue;
        const p = place(u.ref);
        if (!p) continue;
        seen.add(u.ref);
        const it = get(u.ref), k = f + '|' + z + '|' + a + '|' + r1(p.x) + '|' + r1(p.y) + '|' + r1(p.s) + '|' + r1(p.foot);
        if (it.k === k) continue;
        it.k = k; it.f = f; it.z = z; it.a = a;
        const el = it.el;
        el.setAttribute('data-frost', String(f)); el.setAttribute('data-frozen', String(z)); el.setAttribute('data-armor', String(a));
        el.style.translate = r1(p.x) + 'px ' + r1(p.y) + 'px';
        el.style.scale = String(r1(p.s * 100) / 100);
        if (el.style.setProperty) el.style.setProperty('--foot', r1(p.foot) + 'px');
        if (!it.on) { el.style.display = 'block'; it.on = true; }
        stats.writes += 6;
      }
      for (const [ref, it] of els) if (!seen || !seen.has(ref)) hide(it);
    },
    /** 测试 / 自检：正在显示的回退元素。 */
    shown() { const out = []; for (const [ref, it] of els) if (it.on) out.push({ ref, spots: it.f, frozen: it.z, plates: it.a }); return out; },
    destroy() { for (const it of els.values()) if (it.el.parentNode) it.el.parentNode.removeChild(it.el); els.clear(); },
  };
}
