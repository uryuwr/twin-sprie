/* 战斗原型 v1 · 冒烟（测试岗 2026-11-20）
 * 运行：node tools/run.mjs battle_smoke            （1280×720）
 *       W=1600 H=900 node tools/run.mjs battle_smoke（1600×900）
 * 覆盖：
 *   ① E1–H4 各开一场（seed=1、speed=0）：__ready、__errors 为空、单位 / 意图 / 手牌数量、地址栏写回 enc 与 seed；
 *      打一轮（各出一张能出的牌 + 双方结束回合）后 replayCheck 一致；截初始画面。
 *   ② 布局体检（初始画面）：无整页滚动、舞台缩放取整、文字溢出、本机手牌说明区被遮挡、顶栏按钮与调试钮不相交。
 *   ③ 留黑与指针换算：把窗口改成非 16:9（上下留黑 / 左右留黑），悬停敌人 → vm.hover；拖一张攻击牌到敌人身上 → 打出；
 *      点伏星位盖牌；悬停带关键词的牌 → 关键词浮窗在舞台内、不压住这张牌。
 *   ④ 调试面板（仅开发服）：展开后不压顶栏按钮；在它的输入框里按 E / Tab 不触发游戏快捷键。
 *   ⑤（修复第 1 轮 #24）制作人决定的断言：静止时星光连线不可见且没有动画；凝视线采样点不落进别的敌人的意图牌（七个遭遇）；
 *      字号体检：可见文字 font-size × k ≥ 12px（全部），界面上的中文说明 ≥ 13px（卡面 / 伏星立牌里的只提示）。
 */
import {
  ENCS, check, warn, summary, watchConsole, checkErrors, open, idle, state, vmOf, send, rectOf, visible,
  hitPoint, hoverSel, clickSel, d2c, park, cardSel, hitSel, trapSel, uidOf, textOverflow, handDescCovered, overlap,
  gazeHits, linkIdle, fontAudit, worldPoint, worldRects, worldAudit,
} from './battle_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;

export default async function (page, c) {
  const con = watchConsole(page);
  const descOver = {};

  /* ---------------- ① 七个遭遇各开一场 ---------------- */
  for (const enc of ENCS) {
    const ms = await open(page, `enc=${enc}&seed=1&speed=0`);
    const S = await state(page);
    const info = await page.evaluate(() => ({
      actors: document.querySelectorAll('[data-ts="actor"]').length,
      intents: [...document.querySelectorAll('[data-ts="intent"]')].filter((e) => getComputedStyle(e).display !== 'none').length,
      hand: document.querySelectorAll('[data-ts="card"][data-pid="p1"]').length,
      hand2: [...document.querySelectorAll('[data-ts="card"][data-pid="p2"]')].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden').length,
      search: location.search,
      cfg: window.__ts.config(),
      ver: window.__ts.version(),
    }));
    const enemies = S.enemies.filter((e) => !e.part);
    const withIntent = S.enemies.filter((e) => e.alive && e.intent).length;
    check(`${enc} 启动（${ms}ms）`, true);
    check(`${enc} 单位数 = 2 + 敌人数`, info.actors === 2 + S.enemies.length, { actors: info.actors, enemies: S.enemies.length });
    check(`${enc} 意图牌数 = 有意图的存活敌人数`, info.intents === withIntent, { dom: info.intents, state: withIntent });
    // 世界层（GPU）在画时：渲染器的清单里意图牌 / 血条数也要对（DOM 只剩不可见代理）
    const wI = await worldRects(page, 'intent'), wH = await worldRects(page, 'hp');
    if (wI) check(`${enc} 世界层：意图牌数 = 有意图的存活敌人数、血条数 = 2 + 存活敌人`, wI.length === withIntent && wH.length === 2 + S.enemies.filter((e) => e.alive).length, { intent: wI.length, hp: wH.length });
    check(`${enc} 本机（1P）手牌 5 张，搭档手牌不显示`, info.hand === 5 && info.hand2 === 0, { p1: info.hand, p2visible: info.hand2 });
    check(`${enc} 地址栏写回 enc / seed`, /enc=/.test(info.search) && info.search.includes('enc=' + enc) && info.search.includes('seed=1'), info.search);
    check(`${enc} config 与 URL 一致`, info.cfg && info.cfg.enc === enc && info.cfg.seed === 1, info.cfg);
    if (enc === 'E1') c.log('core 版本', info.ver, '敌人', enemies.map((e) => e.key).join(','));

    // 初始画面截图（speed=0 时开局演出全跳过，等同播完）
    await park(page);
    await c.shot(`${TAG}_${enc}`);
    // 凝视线不穿过别的敌人的意图牌（远处敌人的线以前沿着意图牌那一排横穿近处的牌）
    const gh = await gazeHits(page);
    check(`${enc} 凝视线不穿过别的敌人的意图牌`, gh.length === 0, gh.slice(0, 4));
    const li = await linkIdle(page);
    check(`${enc} 静止时星光连线不可见、没有动画`, li && li.opacity === '0' && li.anims === 0, li);
    // 手牌说明文字是否超出说明区（行内 span 超出 .ts-card-desc 边界）：按牌 id 汇总
    for (const o of await textOverflow(page)) {
      if (o.kind !== 'inline' && o.kind !== 'spill') continue;
      const h = S.players.p1.hand.find((x) => x.uid === o.card);
      const key = (h ? h.id : o.card || o.path);
      if (!descOver[key]) descOver[key] = { up: o.up, dn: o.dn, txt: o.txt, path: o.path, enc };
    }

    // 打一轮：两人各出一张能出的牌（攻击打第一个活着的敌人 / 伏星盖给自己 / 其余无目标），再双方准备
    for (const pid of ['p1', 'p2']) {
      const P = (await state(page)).players[pid];
      for (const h of P.hand) {
        const S2 = await state(page);
        const e = S2.enemies.find((x) => x.alive && !x.part);
        const cmd = h.id === 'guardStar' ? { type: 'setTrap', pid, uid: h.uid, owner: pid }
          : (h.id === 'defend' ? { type: 'playCard', pid, uid: h.uid, target: null } : { type: 'playCard', pid, uid: h.uid, target: e.id });
        const r = await send(page, cmd);
        if (r && r.ok) break;
      }
    }
    await send(page, { type: 'endTurn', pid: 'p1' });
    await send(page, { type: 'endTurn', pid: 'p2' });
    const rc = await page.evaluate(() => window.__ts.replayCheck());
    const S3 = await state(page);
    check(`${enc} 打一轮后 replayCheck 一致`, rc.ok && rc.cmds >= 3, rc);
    check(`${enc} 进入第 2 回合`, S3.turn === 2 && S3.phase === 'player', { turn: S3.turn, phase: S3.phase });
    await checkErrors(page, enc);
  }
  // 五种卡全覆盖：E1 seed 2 的两手牌合起来正好有 打击 / 防御 / 星落斩 / 定位射击 / 护星
  await open(page, 'enc=E1&seed=2&speed=0');
  for (const pid of ['p1', 'p2']) {
    if (pid === 'p2') { await page.keyboard.press('Tab'); await idle(page); }
    await park(page);
    const S5 = await state(page);
    for (const o of await textOverflow(page)) {
      if (o.kind !== 'inline' && o.kind !== 'spill') continue;
      const h = S5.players[pid].hand.find((x) => x.uid === o.card);
      const key = (h ? h.id : o.card || o.path);
      if (!descOver[key]) descOver[key] = { up: o.up, dn: o.dn, txt: o.txt, path: o.path, enc: 'E1 seed2 ' + pid };
    }
    if (pid === 'p2') await c.shot(`${TAG}_E1s2_p2hand`);
  }
  const ids5 = [...new Set([...(await state(page)).players.p1.hand, ...(await state(page)).players.p2.hand].map((h) => h.id))].sort().join(',');
  check(`${TAG} 卡面体检覆盖五种卡`, ids5 === 'defend,guardStar,pinShot,starMark,strike', ids5);
  check(`${TAG} 七场开局手牌 + 五种卡：卡面说明文字都在说明区内`, Object.keys(descOver).length === 0, descOver);

  /* ---------------- ② 布局体检（H3：三只敌人、前后两排） ---------------- */
  await open(page, 'enc=H3&seed=1&speed=1');
  await park(page);
  await idle(page);
  const lay = await page.evaluate(() => {
    const st = document.getElementById('ts-stage').getBoundingClientRect();
    const de = document.documentElement;
    return {
      stage: { x: st.x, y: st.y, w: st.width, h: st.height },
      tf: document.getElementById('ts-stage').style.transform,
      scroll: de.scrollHeight > innerHeight + 1 || de.scrollWidth > innerWidth + 1 || document.body.scrollHeight > innerHeight + 1,
      inner: [innerWidth, innerHeight],
    };
  });
  const k = Math.min(VW / 1600, VH / 900);
  check(`${TAG} 舞台缩放 k = ${k.toFixed(3)}，铺满且居中`, Math.abs(lay.stage.w - 1600 * k) < 1 && Math.abs(lay.stage.h - 900 * k) < 1
    && Math.abs(lay.stage.x - Math.round((VW - 1600 * k) / 2)) <= 1 && Math.abs(lay.stage.y - Math.round((VH - 900 * k) / 2)) <= 1, lay);
  check(`${TAG} 无整页滚动条`, !lay.scroll, lay.inner);

  const of = await textOverflow(page);
  // 行内文字超出容器（卡面说明压到名字行 / 出卡底）与被裁掉的块级文字判失败；块级 overflow:visible 的几像素行高溢出只提示
  const hard = of.filter((o) => o.kind === 'inline' || o.kind === 'spill' || (!o.ell && /hidden|clip/.test(o.ov)));
  if (of.length) warn(`${TAG} 文字溢出 ${of.length} 处`, of.slice(0, 12));
  check(`${TAG} 无文字溢出容器（行内超框 / 被裁且无省略号）`, hard.length === 0, hard.slice(0, 8));

  // 字号体检：font-size × k（UI设计/方法论 §2：1280×720 下数值 ≥ 12px、正文 ≥ 13px；条件值全部打印，UI设计/坑.md #51）
  const fa = await fontAudit(page);
  const tiny = fa.items.filter((o) => o.eff < 12);
  const bodyUi = fa.items.filter((o) => o.kind === 'body' && o.scope === 'ui' && o.eff < 13);
  const bodySoft = fa.items.filter((o) => o.kind === 'body' && o.scope !== 'ui' && o.eff < 13);
  const minOf = (l) => (l.length ? Math.min(...l.map((o) => o.eff)) : null);
  c.log(`字号体检 k=${fa.k.toFixed(3)}：可见文字 ${fa.items.length} 处，最小 ${minOf(fa.items)}px；界面中文最小 ${minOf(fa.items.filter((o) => o.kind === 'body' && o.scope === 'ui'))}px；卡面中文最小 ${minOf(fa.items.filter((o) => o.kind === 'body' && o.scope === 'card'))}px`);
  check(`${TAG} 可见文字 font-size × k ≥ 12px`, tiny.length === 0, tiny.slice(0, 8));
  check(`${TAG} 界面上的中文说明 font-size × k ≥ 13px`, bodyUi.length === 0, bodyUi.slice(0, 8));
  if (bodySoft.length) warn(`${TAG} 卡面 / 伏星立牌里的中文 < 13px（卡面说明区只放得下 3 行，原型接受；UI 岗定稿时复核）`, [...new Set(bodySoft.map((o) => o.cls + ' ' + o.eff + 'px'))].slice(0, 8));

  // 世界层（GPU）的文字体检：DOM 版的溢出 / 字号体检只看得到可见 DOM，世界层的字改由渲染器清单量（文字宽 ≤ 框宽、字号 × k 的下限同 DOM 口径）
  const wa = await worldAudit(page);
  if (wa) {
    c.log(`世界层字号体检 k=${wa.k.toFixed(3)}：${wa.fonts.length} 段文字，最小 ${wa.fonts.length ? Math.min(...wa.fonts.map((o) => o.eff)) : null}px`);
    check(`${TAG} 世界层：文字不超出自己的框（意图牌 / 血条 / 星痕牌）`, wa.over.length === 0, wa.over.slice(0, 6));
    check(`${TAG} 世界层：文字 字号 × k ≥ 12px`, wa.fonts.every((o) => o.eff >= 12), wa.fonts.filter((o) => o.eff < 12).slice(0, 6));
    const wBody = wa.fonts.filter((o) => o.kind === 'body' && o.type !== 'trap' && o.eff < 13);
    check(`${TAG} 世界层：界面中文（被动 / 浮签）字号 × k ≥ 13px`, wBody.length === 0, wBody.slice(0, 6));
  }

  const cov = await handDescCovered(page, 'p1');
  check(`${TAG} 本机 ${cov.n} 张手牌的说明区不被别的牌盖住`, cov.n > 0 && cov.covered.length === 0, cov.covered);

  // HUD 不挡战场：每个单位的血条都在舞台内、不与手牌区上沿以下的牌相交
  const hpBoxes = (await worldRects(page, 'hp')) || await page.evaluate(() => [...document.querySelectorAll('[data-ts="hp"]')].filter((e) => e.getBoundingClientRect().width > 0)
    .map((e) => { const r = e.getBoundingClientRect(); return { ref: e.getAttribute('data-ref'), x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const handBoxes = await page.evaluate(() => [...document.querySelectorAll('[data-ts="card"][data-pid="p1"]')]
    .map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const hpHit = hpBoxes.filter((h) => handBoxes.some((b) => overlap(h, b)));
  check(`${TAG} 静止时手牌不压单位血条`, hpBoxes.length >= 5 && hpHit.length === 0, { hp: hpBoxes.length, covered: hpHit.map((h) => h.ref) });

  // 意图牌互不重叠、都在舞台内
  const ints = (await worldRects(page, 'intent')) || await page.evaluate(() => [...document.querySelectorAll('[data-ts="intent"]')].filter((e) => getComputedStyle(e).display !== 'none')
    .map((e) => { const r = e.getBoundingClientRect(); return { ref: e.getAttribute('data-ref'), x: r.x, y: r.y, w: r.width, h: r.height }; }));
  let intOv = [];
  for (let i = 0; i < ints.length; i++) for (let j = i + 1; j < ints.length; j++) if (overlap(ints[i], ints[j])) intOv.push(ints[i].ref + '×' + ints[j].ref);
  check(`${TAG} 意图牌互不重叠`, intOv.length === 0, intOv);
  const offStage = [...ints, ...hpBoxes].filter((r) => r.x < lay.stage.x - 1 || r.y < lay.stage.y - 1 || r.x + r.w > lay.stage.x + lay.stage.w + 1 || r.y + r.h > lay.stage.y + lay.stage.h + 1);
  check(`${TAG} 意图牌 / 血条都在舞台内`, offStage.length === 0, offStage);

  // 意图牌内容是否被裁（scrollWidth > clientWidth）
  const intClip = await page.evaluate(() => [...document.querySelectorAll('[data-ts="intent"]')].filter((e) => getComputedStyle(e).display !== 'none')
    .map((e) => ({ ref: e.getAttribute('data-ref'), sw: e.scrollWidth, cw: e.clientWidth, txt: e.textContent.trim() })).filter((o) => o.sw > o.cw + 1));
  if (intClip.length) warn(`${TAG} 意图牌内容超出牌宽`, intClip);

  // 顶栏按钮 vs 调试钮
  const sysBtns = await page.evaluate(() => [...document.querySelectorAll('[data-ts="sysRestart"],[data-ts="sysNext"],[data-ts="debug"] .ts-dbg-chip')]
    .map((e) => { const r = e.getBoundingClientRect(); return { ts: e.getAttribute('data-ts') || e.className, x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const chip = sysBtns.find((b) => /ts-dbg-chip/.test(b.ts));
  const sys = sysBtns.filter((b) => b !== chip);
  check(`${TAG} 调试钮存在（开发服）且不压顶栏按钮`, !!chip && sys.length === 2 && !sys.some((b) => overlap(b, chip)), sysBtns);

  /* ---------------- ③ 留黑与指针换算 ---------------- */
  for (const [lw, lh, kind] of [[VW, Math.round(VH * 1.15), '上下留黑'], [Math.round(VW * 1.2), VH, '左右留黑']]) {
    await page.setViewportSize({ width: lw, height: lh });
    await page.waitForTimeout(150);
    await open(page, 'enc=H1&seed=2&speed=1');
    const st = await rectOf(page, '#ts-stage');
    const kk = Math.min(lw / 1600, lh / 900);
    check(`${lw}x${lh} ${kind}：舞台居中、等比`, Math.abs(st.w - 1600 * kk) < 1 && Math.abs(st.x - Math.round((lw - 1600 * kk) / 2)) <= 1 && Math.abs(st.y - Math.round((lh - 900 * kk) / 2)) <= 1, st);

    // 悬停敌人（按设计坐标算的屏幕点）→ vm.hover = 'e1'
    const S = await state(page);
    const e1 = S.enemies[0].id;
    await hoverSel(page, hitSel(e1));
    await page.waitForTimeout(80);
    let v = await vmOf(page);
    check(`${lw}x${lh} 悬停敌人 → vm.hover = ${e1}`, v.hover === e1, v.hover);

    // toDesign 换算：屏幕点 → 设计坐标，与按舞台矩形反算的一致
    const td = await page.evaluate(() => {
      const st = document.getElementById('ts-stage').getBoundingClientRect();
      const k = st.width / 1600;
      const sx = st.x + 400 * k, sy = st.y + 300 * k;
      // 控制器的 toDesign 不在 __ts 上：用 hud 浮窗无关的方式核对——elementFromPoint 落在 #ts-stage 里即可
      const t = document.elementFromPoint(sx, sy);
      return { inStage: !!(t && t.closest('#ts-stage')), k };
    });
    check(`${lw}x${lh} 舞台内的点 elementFromPoint 落在舞台里`, td.inStage, td);

    // 拖一张打击牌到敌人身上 → 打出（hp 下降）
    const uid = (await uidOf(page, 'p1', 'strike'));
    const hp0 = S.enemies.find((e) => e.id === e1).hp;
    const from = await hitPoint(page, cardSel('p1', uid));
    const to = await hitPoint(page, hitSel(e1));
    if (from && to) {
      await page.mouse.move(from.x, from.y, { steps: 3 });
      await page.mouse.down();
      await page.mouse.move(from.x + 20, from.y - 30, { steps: 4 });
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.waitForTimeout(60);
      v = await vmOf(page);
      const aimOk = v.aim && v.aim.target === e1;
      await page.mouse.up();
      await idle(page);
      const S2 = await state(page);
      const hp1 = S2.enemies.find((e) => e.id === e1).hp;
      check(`${lw}x${lh} 拖牌瞄准时 vm.aim.target = ${e1}`, aimOk, v.aim);
      check(`${lw}x${lh} 拖打击到 ${e1} → 打出（hp ${hp0}→${hp1}）`, hp1 < hp0 && !S2.players.p1.hand.some((h) => h.uid === uid), { hp0, hp1 });
    } else check(`${lw}x${lh} 找得到手牌与敌人的落点`, false, { from, to });

    // 点选伏星牌 → 点搭档（后排）身前的伏星位 → 盖下（小目标：34×46 设计像素，测指针换算精度）
    const g = await uidOf(page, 'p1', 'guardStar');
    if (g) {
      await park(page);
      const own = await worldPoint(page, 'trap', 'p1#t0');
      const mate = await worldPoint(page, 'trap', 'p2#t0');
      await clickSel(page, cardSel('p1', g));
      await page.waitForTimeout(120);
      // 自己（前排）的伏星位此时是否还点得到：放大的牌可能盖住它
      const ownHit = own && await page.evaluate(([x, y, dx, dy]) => { const t = document.elementFromPoint(x, y); const wd = window.__tsStage && window.__tsStage.world; if (wd && wd.active() && !(t && t.closest('#ts-ui'))) { const w = wd.hitTest(dx, dy); if (w) return w.type + ':' + w.ref; } const h = t && t.closest('[data-ts]'); return h ? h.getAttribute('data-ts') + (h.getAttribute('data-ref') ? ':' + h.getAttribute('data-ref') : '') + (h.getAttribute('data-uid') ? ':' + h.getAttribute('data-uid') : '') : (t && t.className); }, [own.x, own.y, own.dx, own.dy]);
      const chooser = await page.evaluate(() => [...document.querySelectorAll('.ts-card-cb')].filter((b) => b.getBoundingClientRect().width > 0 && getComputedStyle(b).visibility !== 'hidden').map((b) => b.textContent.trim()));
      if (!/^trap:p1#t0/.test(ownHit || '')) warn(`${lw}x${lh} 选中护星（手牌第 ${(await state(page)).players.p1.hand.findIndex((h) => h.uid === g) + 1} 张）后，自己的伏星位 p1#t0 被盖住，点不到`, { 该点最上层: ownHit, 二选一按钮: chooser });
      if (mate) {
        await page.mouse.move(mate.x, mate.y, { steps: 10 });
        await page.waitForTimeout(60);
        await page.mouse.down(); await page.mouse.up();
      }
      await idle(page);
      const S3 = await state(page);
      const t0 = S3.players.p2.traps[0];
      check(`${lw}x${lh} 点搭档的伏星位 p2#t0 → 护星盖在 2P 身前`, !!mate && t0 && t0.id === 'guardStar' && t0.by === 'p1', { mate, trap: t0 });
      const ta = await page.evaluate(() => { const e = document.querySelector('[data-ts="trap"][data-ref="p2#t0"]'); return e && { card: e.getAttribute('data-card'), by: e.getAttribute('data-by') }; });
      check(`${lw}x${lh} 伏星立牌显示 data-card / data-by`, ta && ta.card === 'guardStar' && ta.by === 'p1', ta);
    } else warn(`${lw}x${lh} 1P 手里没有护星，跳过伏星位点击`);

    // 关键词浮窗：悬停带关键词的牌（星落斩 / 定位射击），浮窗在舞台内、不压这张牌
    const kwUid = (await uidOf(page, 'p1', 'starMark')) || (await uidOf(page, 'p1', 'pinShot'));
    if (kwUid) {
      await park(page);
      await hoverSel(page, cardSel('p1', kwUid));
      await page.waitForTimeout(260);
      const tip = await page.evaluate(() => {
        const t = document.querySelector('.ts-hud-tip');
        if (!t || getComputedStyle(t).display === 'none' || getComputedStyle(t).visibility === 'hidden') return null;
        const r = t.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, txt: t.textContent.trim().slice(0, 40) };
      });
      const cr = await rectOf(page, cardSel('p1', kwUid));
      const stR = await rectOf(page, '#ts-stage');
      const inside = tip && tip.x >= stR.x - 1 && tip.y >= stR.y - 1 && tip.x + tip.w <= stR.x + stR.w + 1 && tip.y + tip.h <= stR.y + stR.h + 1;
      check(`${lw}x${lh} 悬停关键词牌 → 浮窗显示在舞台内`, !!inside, { tip, stage: stR });
      check(`${lw}x${lh} 关键词浮窗不压住被悬停的牌`, tip && !overlap(tip, cr), { tip, card: cr });
      await c.shot(`${TAG}_${kind}_tip`);
    }
    await checkErrors(page, `${lw}x${lh}`);
  }
  await page.setViewportSize({ width: VW, height: VH });
  await page.waitForTimeout(150);

  /* ---------------- ④ 调试面板 ---------------- */
  await open(page, 'enc=E1&seed=3&speed=1');
  const chipP = await clickSel(page, '.ts-dbg-chip');
  await page.waitForTimeout(100);
  const dbg = await page.evaluate(() => {
    const p = document.querySelector('.ts-dbg-panel');
    const r = p && p.getBoundingClientRect();
    const sys = [...document.querySelectorAll('[data-ts="sysRestart"],[data-ts="sysNext"],[data-ts="endTurn"],[data-ts="partner"]')].map((e) => { const q = e.getBoundingClientRect(); return { ts: e.getAttribute('data-ts'), x: q.x, y: q.y, w: q.width, h: q.height }; });
    return { open: !!p && getComputedStyle(p).display !== 'none', panel: r && { x: r.x, y: r.y, w: r.width, h: r.height }, sys };
  });
  const dbgHit = dbg.panel ? dbg.sys.filter((b) => overlap(b, dbg.panel)).map((b) => b.ts) : ['?'];
  check(`${TAG} 调试面板展开`, !!chipP && dbg.open, dbg.panel);
  check(`${TAG} 调试面板不压顶栏按钮 / 结束回合 / 搭档面板`, dbgHit.length === 0, dbgHit);
  await c.shot(`${TAG}_debug_open`);
  // 在种子输入框里按 E / Tab：不准备、不切换
  const before = await vmOf(page);
  await page.click('.ts-dbg-seed');
  await page.keyboard.press('e');
  await page.keyboard.press('E');
  await page.waitForTimeout(80);
  const S4 = await state(page);
  const v4 = await vmOf(page);
  check(`${TAG} 调试输入框里按 E 不触发结束回合`, !S4.players.p1.ready && !S4.players.p2.ready, { p1: S4.players.p1.ready, p2: S4.players.p2.ready });
  await page.keyboard.press('Tab');
  await page.waitForTimeout(80);
  const v5 = await vmOf(page);
  check(`${TAG} 调试输入框里按 Tab 不切换角色`, v5.local === before.local, { before: before.local, after: v5.local, focus: await page.evaluate(() => document.activeElement && document.activeElement.className) });
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await checkErrors(page, '调试面板');

  check(`${TAG} 全程没有节拍超时告警`, con.beat.length === 0, con.beat.slice(0, 3));
  if (con.warn.length) warn(`${TAG} 控制台警告 ${con.warn.length} 条`, con.warn.slice(0, 5));
  summary('battle_smoke ' + TAG);
}
