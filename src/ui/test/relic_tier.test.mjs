// 遗物品级档位（relicMedal / relicFrame / tierStars，遗物品级 v1 2026-11-21）：档位 = RARITY order；结构逐档加；不写字面色值。
// 运行：node --test src/ui/test/relic_tier.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { relicMedal, relicFrame, tierStars, rarityTier } from '../icons.js';
import { RARITY, RARITY_ORDER } from '../../core/rarity.js';

const item = (rarity) => ({ id: 'windBell', rarity });
const NO_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i;

test('档位 = RARITY order（不按键名写死）', () => {
  for (const k of RARITY_ORDER) assert.equal(rarityTier(k), RARITY[k].order);
  assert.equal(rarityTier('nope'), 0);
});

test('章：三档结构逐档加（单圈 / 双线圈 + 四尖 / 宽带 + 四星芒 + 顶钮），档位与品级类写在根上', () => {
  const [c, u, r] = RARITY_ORDER.map((k) => relicMedal(item(k), { size: 56 }));
  assert.match(c, /class="si-medal si-on-dark ts-r-common" data-tier="0"/);
  assert.match(u, /ts-r-uncommon" data-tier="1"/);
  assert.match(r, /ts-r-rare" data-tier="2"/);
  assert.ok(c.includes('mf-r') && !c.includes('mf-p') && !c.includes('mf-s'));
  assert.ok(u.includes('mf-b') && u.includes('mf-c') && u.includes('mf-p') && !u.includes('mf-s'));
  assert.ok(r.includes('mf-b') && r.includes('mf-h') && (r.match(/class="mf-s"/g) || []).length === 4 && r.includes('mf-k'));
  assert.ok(!relicMedal(item('rare'), { size: 24 }).includes('mf-k'), '小于 30px 不画顶钮');
  for (const h of [c, u, r]) assert.doesNotMatch(h, NO_COLOR);
  assert.match(c, /width:56px;height:56px/);
  assert.match(c, /data-k="r-windBell"[^>]*width="30"/);   // 图标 = 章径 × 0.54
});

test('外框：自己挂品级类；普通无角花，罕见四角，稀有四角 + 顶钮；不写字面色值', () => {
  const f0 = relicFrame(0, 'common'), f1 = relicFrame(1, 'uncommon'), f2 = relicFrame(2, 'rare');
  assert.match(f0, /^<i class="rf ts-r-common" data-tier="0"/);
  assert.equal((f0.match(/rf-c\d/g) || []).length, 0);
  assert.equal((f1.match(/class="rf-c rf-c\d"/g) || []).length, 4);
  assert.ok(!f1.includes('rf-k'));
  assert.equal((f2.match(/class="rf-c rf-c\d"/g) || []).length, 4);
  assert.ok(f2.includes('class="rf-k"'));
  for (const h of [f0, f1, f2]) assert.doesNotMatch(h, NO_COLOR);
  assert.match(relicFrame(1), /^<i class="rf" data-tier="1"/, '不给品级键时不挂类（宿主负责）');
});

test('档位星：普通没有、罕见一颗、稀有两颗', () => {
  assert.equal(tierStars('common'), '');
  assert.equal((tierStars('uncommon').match(/class="ts"/g) || []).length, 1);
  assert.equal((tierStars('rare').match(/class="ts"/g) || []).length, 2);
});
