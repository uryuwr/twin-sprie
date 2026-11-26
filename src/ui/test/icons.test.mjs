// 图标体系单测（遗物 / 物资一件一图，UI 图标 2026-11-21）。纯 Node，< 1 秒：node --test src/ui/test/icons.test.mjs
// 守住的约定：①每件遗物（core RELICS）、每件开局物资（run SUPPLIES）都有独立的专属图标，新增遗物没配图标即 FAIL；
// ②图标键不重复、图形不重复（没有两件共用同一张图）；③统一语言：点色至多一处、无字面色值、无方框底（<rect>）；
// ④relicIcon 三档品级的托弧（普通无 / 罕见一道 / 稀有一道 + 两端星辉）与 16 / 24 / 32 / 48 四档线宽。
import test from "node:test";
import assert from "node:assert/strict";
import { ICONS, KEYS, relicIcon, relicIconKey, inner, svg } from "../icons.js";
import { RELICS } from "../../core/data/relics.js";
import { SUPPLIES as SUPPLIES_1, LEGACY_SUPPLIES } from "../../run/data/run_data.js";
import { ACT_SUPPLIES } from "../../run/acts.js";
const SUPPLIES = SUPPLIES_1.concat(ACT_SUPPLIES, LEGACY_SUPPLIES);   // 第一幕开局物资 + 第二幕起的着陆物资 + 兼容物资
import { RARITY_ORDER } from "../../core/rarity.js";

const relicIds = Object.keys(RELICS);
const supplyKeys = SUPPLIES.map((s) => s.key);
const allItems = [...new Set(relicIds.concat(supplyKeys))];

test("每件遗物都有专属图标（键 r-<id>）", () => {
  const miss = relicIds.filter((id) => !ICONS["r-" + id]);
  assert.deepEqual(miss, [], "这些遗物还没有专属图标（在 src/ui/icons.js 的「遗物」组补一个 r-<id>）：" + miss.join(", "));
});

test("每件开局物资都有专属图标（是遗物的用 r-，其余用 s-）", () => {
  const miss = SUPPLIES.filter((s) => !(RELICS[s.key] ? ICONS["r-" + s.key] : ICONS["s-" + s.key])).map((s) => s.key);
  assert.deepEqual(miss, [], "这些开局物资没有专属图标：" + miss.join(", "));
});

test("没有孤儿图标：r- / s- 键都对应现存的遗物 / 物资", () => {
  const orphan = KEYS.filter((k) => (k.startsWith("r-") && !RELICS[k.slice(2)]) || (k.startsWith("s-") && (!supplyKeys.includes(k.slice(2)) || RELICS[k.slice(2)])));
  assert.deepEqual(orphan, []);
});

test("一件一图：键不重复、图形不重复", () => {
  const keys = allItems.map((id) => relicIconKey(id));
  assert.equal(new Set(keys).size, keys.length, "有两件物品解析到同一个图标键");
  const seen = new Map();
  for (const k of keys) {
    const d = inner(k);
    assert.ok(!seen.has(d), `${k} 和 ${seen.get(d)} 的图形完全相同`);
    seen.set(d, k);
  }
  // 也不能直接借用旧的通用 / 关键词图标图形
  const old = KEYS.filter((k) => !k.startsWith("r-") && !k.startsWith("s-")).map((k) => inner(k));
  for (const k of keys) assert.ok(!old.includes(inner(k)), `${k} 照搬了现有非遗物图标的图形`);
});

test("统一语言：点色至多一处、无字面色值、无方框底、有中文名", () => {
  for (const id of allItems) {
    const k = relicIconKey(id), ic = ICONS[k], d = ic.d;
    const accents = (d.match(/class="a"/g) || []).length;
    assert.ok(accents <= 1, `${k} 点色 ${accents} 处（至多 1 处）`);
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d), `${k} 写了字面色值`);
    assert.ok(!/<rect\b/.test(d), `${k} 用了 <rect>（不用方框底）`);
    assert.ok(ic.n && /[一-龥]/.test(ic.n), `${k} 缺中文名`);
    assert.ok(ic.g === "relic" || ic.g === "supply", `${k} 分组应为 relic / supply`);
  }
});

test("名称与数据一致（图标名 = 遗物 / 物资名）", () => {
  for (const id of relicIds) assert.equal(ICONS["r-" + id].n, RELICS[id].name, id);
  for (const s of SUPPLIES) if (!RELICS[s.key]) assert.equal(ICONS["s-" + s.key].n, s.name, s.key);
});

test("relicIcon：认 id / 物资 key / 局内条目对象；带品级类与 data-k", () => {
  const a = relicIcon("starHairpin", { size: 32 });
  assert.match(a, /class="si si-item ts-r-common si-r-starHairpin"/);
  assert.match(a, /data-k="r-starHairpin"/);
  const b = relicIcon({ key: "crate", name: "补给箱", rarity: "common", supply: true }, { size: 56 });
  assert.match(b, /data-k="s-crate"/);
  assert.match(b, /data-s="48"/);
  const c = relicIcon({ id: "weaverPrism", rarity: "rare" });
  assert.match(c, /ts-r-rare/);
});

test("relicIcon：三档品级托弧（普通无 / 罕见一道 / 稀有一道 + 两端星辉）", () => {
  const cnt = (s, cls) => (s.match(new RegExp(`class="${cls}"`, "g")) || []).length;
  const by = Object.fromEntries(RARITY_ORDER.map((r) => [r, relicIcon("echoFork", { rarity: r })]));
  assert.equal(cnt(by.common, "rr") + cnt(by.common, "rd"), 0);
  assert.equal(cnt(by.uncommon, "rr"), 1);
  assert.equal(cnt(by.uncommon, "rd"), 0);
  assert.equal(cnt(by.rare, "rr"), 1);
  assert.equal(cnt(by.rare, "rd"), 2);
  assert.match(relicIcon("echoFork", { rarity: "legendary" }), /ts-r-common/, "未知品级退回 common，不另起档位");
});

test("relicIcon：四档光学线宽", () => {
  for (const [s, ds] of [[16, 16], [18, 16], [24, 24], [26, 24], [32, 32], [36, 32], [48, 48], [56, 48]]) assert.match(relicIcon("tideStone", { size: s }), new RegExp(`data-s="${ds}"`), String(s));
});

test("没有专属图标时退回通用 relic（并且只警告一次）", () => {
  const warn = console.warn; let n = 0; console.warn = () => n++;
  try {
    const s1 = relicIcon("noSuchRelic_xyz"), s2 = relicIcon("noSuchRelic_xyz");
    assert.match(s1, /data-k="relic"/);
    assert.equal(s1, s2);
    assert.equal(n, 1);
  } finally { console.warn = warn; }
  assert.equal(relicIconKey("noSuchRelic_xyz"), null);
});

test("旧接口不受影响：svg() / inner() 照常", () => {
  assert.match(svg("relic", { size: 24 }), /si-relic/);
  assert.ok(KEYS.includes("codex"));
});
