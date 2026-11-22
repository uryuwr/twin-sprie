/* 正式局内入口 → 首领阶段二 → 选择配方 → 双人合体。命令序列由同一版规则实时规划。 */
import { selectors } from '../../src/core/index.js';
import { planBoss } from '../integ/boss_plan.mjs';
import { check, summary, checkErrors, idle, state, hitPoint } from './battle_lib.mjs';

async function replay(page, commands) {
  await page.evaluate(async cmds => {
    for (const cmd of cmds) {
      const r = window.__ts.dispatch(cmd);
      if (r?.ok === false) throw new Error(JSON.stringify({ cmd, reason: r.reason }));
      await window.__ts.idle();
    }
  }, commands);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[data-ts="constPanel"]');
    const card = panel.querySelector('[data-ts="comboRecipe"]');
    const stage = document.getElementById('ts-stage').getBoundingClientRect();
    const r = panel.getBoundingClientRect(), scale = stage.width / 1600;
    const box = { x: (r.x - stage.x) / scale, y: (r.y - stage.y) / scale, w: r.width / scale, h: r.height / scale };
    const zones = window.__tsGuard().zones;
    const clear = zones.every(z => box.x + box.w <= z.x || box.x >= z.x + z.w || box.y + box.h <= z.y || box.y >= z.y + z.h);
    return { visible: card.getBoundingClientRect().width > 0, box, clear, text: panel.innerText,
      rows: [...card.querySelectorAll('[data-pid]')].map(row => row.innerText),
      selected: card.querySelector('[aria-pressed="true"]')?.dataset.kind,
      tabs: [...card.querySelectorAll('button[data-kind]')].map(btn => btn.dataset.kind),
      order: card.querySelector('.ts-recipe-order')?.textContent };
  });
}

export default async function(page, c) {
  await page.waitForFunction(() => window.__ready);
  await page.evaluate(() => window.__run.quickBattle('B1', { kind: 'boss', seed: 1 }));
  await page.waitForFunction(() => window.__ts?.state()?.enc === 'B1');
  await page.evaluate(() => window.__ts.speed(0));
  await idle(page);
  check('阶段一没有星盘，配方卡隐藏', !(await snapshot(page)).visible);
  const cfg = await page.evaluate(() => window.__ts.config());
  cfg.hp = { p1: 400, p2: 400 };
  let plan;
  for (let seed = 5; seed < 60; seed++) {
    cfg.seed = seed;
    plan = planBoss(cfg, { until: 'unlock' });
    if (plan.at.open > 0 && plan.at.unlock > plan.at.open) break;
  }
  if (!(plan.at.unlock > plan.at.open && plan.at.open > 0)) throw new Error('真实规则未规划到合体技解锁');
  await page.evaluate(config => window.__ts.restart(config), cfg);
  await idle(page);
  await replay(page, plan.cmds.slice(0, plan.at.open));
  const start = await state(page);
  const recipes = selectors.comboRecipes(start);
  const initial = await snapshot(page);
  check('开盘后配方卡、三招选择与规则一致', initial.visible && initial.tabs.length === recipes.kinds.length && initial.tabs.length >= 2, initial);
  check('配方卡在舞台内，并完整避开首领、意图与星位盘', initial.clear && initial.box.x >= 0 && initial.box.y >= 0 && initial.box.x + initial.box.w <= 1600 && initial.box.y + initial.box.h <= 650, initial.box);
  for (const goal of recipes.kinds) {
    await page.locator('.ts-recipe-tab[data-kind="' + goal.kind + '"]').click();
    const got = await snapshot(page);
    check(goal.name + '：页签和结算结果', got.selected === goal.kind && got.text.includes(goal.name + ' · 伤害 ' + goal.dmg));
    if (goal.shape && goal.reachable) {
      check(goal.name + '：两人对应牌类、数量、缺口', ['p1','p2'].every((pid, i) => {
        const row = got.rows[i] || '';
        return row.includes(start.players[pid].name) && goal.perPlayer[pid].every(item => row.includes('×' + item.n) &&
          row.includes(item.label === '?' ? '未显形' : item.label) &&
          (item.have == null || row.includes(item.have >= item.n ? '手中够' : '缺 ' + (item.n - item.have))));
      }), got.rows);
      check(goal.name + '：按规则显示先后', got.order === goal.order);
    }
  }
  await c.shot('locked');
  await replay(page, plan.cmds.slice(plan.at.open, plan.at.unlock));
  const ready = await snapshot(page);
  check('解锁后能看当前招式与保留回合', ready.text.includes('现在会放') && ready.text.includes('保留'), ready.text);
  await c.shot('ready');
  const button = await hitPoint(page, '[data-ts="comboBtn"]');
  if (!button) throw new Error('配方卡合体按钮无法命中');
  await page.mouse.click(button.x, button.y);
  await idle(page);
  const after = await snapshot(page);
  check('合体消耗后停止提示配牌', (await state(page)).const.used && after.text.includes('本场合体技已发动') && !after.rows.length, after.text);
  check('翻页未写入指令、合体后回放准确', (await page.evaluate(() => window.__ts.replayCheck())).ok);
  await checkErrors(page, '配方卡');
  summary('combo_recipe');
}
