// 卡面 / 遗物文案校验（v1.4.1 卡牌与数值岗；规范见 doc/twin-spire/design/卡面文案规范_v1.md）。纯 Node，< 1 秒，不开浏览器。
// 运行（在 D:\workspace\html\twin-spire 下）：node tools/check_card_text.mjs [--list]
// 检查：
//   ① 数字可推：文案里出现的每个数字都必须能从该卡（含升级版、伏星、兜底）/ 该遗物的数据字段推出（遗物的小数按 ×100 算百分比）；
//      防止"文案写一个数、结算用另一个数"。
//   ② 归属：每处"星痕"前面必须写明归属（你的 / 搭档 / 任意 / 两人 / 被引爆 …），不许出现裸的"有星痕"。
//   ③ 量词：多段相关写法必须带量词（"× N 段""总共多 N 段""每段""每层""每发"），引爆必须写明"搭档星痕"或"两人星痕"。
//   ④ 估宽 ≤ TEXT_MAX（完整版放不下才用紧凑版，紧凑版同样过 ②③）。
// 输出逐条 FAIL，最后一行 PASS / FAIL 汇总；--list 另打印全部文案（审校用）。
import * as core from '../src/core/index.js';
import { textUnits, TEXT_MAX } from '../src/core/selectors.js';

const STUB = { rules: core.RULES, players: {}, enemies: [], cardDefs: null };
const strip = (s) => String(s || '').replace(/<[^>]+>/g, '');
const LIST = process.argv.includes('--list');
let pass = 0, fail = 0;
const ok = (c, name, info) => { if (c) pass++; else { fail++; console.log('FAIL ' + name + (info !== undefined ? '  ' + info : '')); } };

/** 数据里所有数字（递归），小数另加 ×100（百分比）。 */
function numbersOf(o, out = new Set()) {
  if (typeof o === 'number') { out.add(String(o)); if (o > 0 && o < 1) out.add(String(Math.round(o * 100))); }
  else if (o && typeof o === 'object') for (const k in o) numbersOf(o[k], out);
  return out;
}
const OWNER = ['你的', '搭档', '任意', '两人', '被引爆', '引爆者', '你和搭档的'];
function checkText(tag, t, allowed) {
  // ① 数字可推
  for (const m of t.matchAll(/\d+/g)) ok(allowed.has(m[0]), `${tag} 数字 ${m[0]} 在数据里找不到`, t);
  // ② 星痕归属
  let i = -1;
  while ((i = t.indexOf('星痕', i + 1)) >= 0) {
    const before = t.slice(Math.max(0, i - 5), i);
    ok(OWNER.some((w) => before.includes(w)), `${tag} 第 ${i} 字的"星痕"没写归属`, t);
  }
  ok(!/有星痕/.test(t), `${tag} 出现裸的"有星痕"`, t);
  // ③ 量词
  ok(!/多\s*\d+\s*段/.test(t.replace(/总共多\s*\d+\s*段|连携：多\s*\d+\s*段/g, '')), `${tag} "多 N 段"要写"总共"或挂在"连携"下`, t);
  ok(!/伤害\s*\d+\s*次/.test(t) && !/\d+\s*次。/.test(t.replace(/至多\s*\d+\s*次/g, '').replace(/前\s*\d+\s*次/g, '')), `${tag} 段数写"× N 段"，不写"N 次"`, t);
  if (/引爆：/.test(t)) ok(/引爆：[^。]*(搭档星痕|搭档的星痕|两人星痕|你和搭档的星痕)/.test(t), `${tag} 引爆没写星痕归属`, t);
}

for (const [id, c] of Object.entries(core.CARDS)) {
  const allowed = numbersOf(c);
  for (const up of [0, 1]) {
    if (up && !c.up) continue;
    const t = strip(core.selectors.cardView(STUB, 'p1', up ? { id, up: 1 } : id).text);
    const tag = `卡 ${id}${up ? '+' : ''}（${c.name}）`;
    if (LIST) console.log(`${tag}\t${textUnits(t).toFixed(1)}\t${t}`);
    checkText(tag, t, allowed);
    ok(textUnits(t) <= TEXT_MAX, `${tag} 估宽 ${textUnits(t).toFixed(1)} > ${TEXT_MAX}`, t);
  }
}
for (const id of Object.keys(core.RELICS)) {
  const r = core.RELICS[id];
  const allowed = numbersOf(r);
  if (r.startCharm) numbersOf(core.CARDS[r.startCharm], allowed);   // 虫洞罗盘的文案引用衍生伏星的数值
  if (r.battleCard) numbersOf(core.CARDS[r.battleCard], allowed);   // 老啾的齿轮（终幕）：文案引用衍生牌「啾比的助攻」的费用 / 抽牌
  if (r.drawMinus) allowed.add(String(core.RULES.drawFloor));   // 少抽下限写自 RULES.drawFloor
  if (r.evenTurnEcho || r.evenTurnDraw) for (const n of ['2', '4', '6']) allowed.add(n);   // 星尘沙漏"第 2、4、6……个回合"：偶数回合，规则写在字段名里
  const t = core.selectors.relicView(id).text;
  if (LIST) console.log(`遗物 ${id}（${r.name}）\t${t}`);
  checkText(`遗物 ${id}（${r.name}）`, t, allowed);
}
console.log(`${fail ? 'FAIL' : 'PASS'} 文案校验：通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
