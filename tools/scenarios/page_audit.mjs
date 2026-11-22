/* 页面巡检（UI 美术 + 前端 2026-11-21）：每一页都实际打开、截图，并逐页断言
 *   ① 背景 = 全局舞台的程序场景（page / home / astro），DOM 里没有生图背景（大面积 img / background-image、assets/maps、L0 远景）；
 *   ② 没有方框占位图标：旧版 rn-ic 线稿、空 SVG、拿文字符号当图标（◀ ▶ ✓ ✕ ✦ → …）、系统默认样式的表单控件（Win98 感）；
 *   ③ 文字不溢出 / 不重叠 / 不被裁切，正文字号 ≥ 15 设计像素；看得见的元素都在舞台内、按钮点得到；
 *   ④ 静止时 CPU 回到 0：入场动画播完后 2 秒内主线程 < 1%、rAF 0、计时器 0（联机等待页允许 5 秒心跳 1 次）。
 * 运行：node tools/run.mjs page_audit（W / H 指定尺寸，缺省 1280×720；再跑一次 W=1600 H=900）。截图 work/shots/page_audit_<尺寸>_<页>.png。
 * 页面：模式、选角（空 / 满 + 展开起始信息）、建房（未开 / 等待）、加入、归途星图、开局物资、地图（推进 / 总览 / 节点浮签 / 头像小卡）、
 *       牌组、行囊（两人 × 牌组 / 遗物 / 物资，逐页；遗物塞满到两页）、战斗里的行囊、设置（显示 / 声音 / 剧情 / 操作 / 本局）、确认框、商店、营地、宝箱、分头行动、事件、选牌器、星匣、奖励、碎片、虫洞、结算（胜 / 负 / 通关）、
 *       存档提示（保存并回主菜单 → 主菜单提示）。星录只截图、不断言（星录岗在改）。 */
import { check, warn, summary, watchConsole, checkErrors, hitPoint, battleBarAudit } from './battle_lib.mjs';
import { installProbe, cpuIdle, bgAudit, iconAudit, textAudit, layoutAudit } from './page_lib.mjs';

const VW = Number(process.env.W || 1280), VH = Number(process.env.H || 720);
const TAG = `${VW}x${VH}`;
const PROG = ['page', 'home', 'homestill', 'astro'];
const rows = [];   // 盘点表：页 → 指标

export default async function (page, c) {
  const con = watchConsole(page);
  await installProbe(page);
  await page.evaluate(() => { localStorage.removeItem('ts_run_save_v1'); localStorage.removeItem('ts.actors.powerSave'); localStorage.removeItem('ts.render.quality'); });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true || window.__fatal, null, { timeout: 90000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  // 声音模块的首轮预渲染会落进 CPU 窗口（坑 PL6）：先等它空闲
  await page.evaluate(() => Promise.race([window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(), new Promise((r) => setTimeout(r, 30000))]));

  const ev = (fn, arg) => page.evaluate(fn, arg);
  /** 体检一页。o.root = 文字体检的根（缺省 #rn-scr；覆盖层用 #rn-ovl）；o.lobby = 联机页（允许心跳计时器）；o.cx = 星录（只截图）。 */
  async function audit(key, label, o = {}) {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(o.wait || 1300);   // 星丝帘 t3 + 淡入 t4 + 场景淡入 0.5 s
    await page.waitForFunction(() => [...document.querySelectorAll('#rn-stage img')].every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
    const shot = await c.shot(`${TAG}_${key}`);
    if (o.cx) { rows.push({ key, label, cx: true }); return; }
    const root = o.root || '#rn-scr';
    const bg = await bgAudit(page);
    const ic = await iconAudit(page, o.iconRoot || '#rn-stage');
    const tx = await textAudit(page, root);
    const lo = await layoutAudit(page, o.layoutRoot || '#rn-stage');
    // 静止 CPU：先等声音模块把这一页触发的渲染排完（切幕会渲染下一幕配乐，坑 PL6 / 性能 约定"量待机前等音频队列清空"），
    // 再量 2 秒；超线时隔 2 秒复测一次取低值（界面操作之后几秒的渲染进程突发，性能坑 #90）
    await page.evaluate(() => Promise.race([window.__audio && window.__audio.idle ? window.__audio.idle() : Promise.resolve(), new Promise((r) => setTimeout(r, 20000))]));
    let cp = await cpuIdle(page, cdp, 2000);
    const lim = o.lobby ? 2 : 1;
    if (!(cp.cpu < lim && cp.raf === 0)) { await page.waitForTimeout(2000); const c2 = await cpuIdle(page, cdp, 2000); if (c2.cpu < cp.cpu) cp = Object.assign(c2, { first: cp.cpu }); }
    rows.push({ key, label, scene: bg.scene, bigBg: bg.big.length + bg.refs.length, legacy: ic.legacy.length, empty: ic.empty.length, glyph: ic.glyph.length, native: ic.native.length, inset: ic.nInset,
      overlap: tx.nOverlap, spill: tx.nSpill, clip: tx.nClip, small: tx.nSmall, out: lo.nOut, miss: lo.nMiss, cpu: cp.cpu, raf: cp.raf, timers: cp.timers });
    check(`${TAG} ${label}：背景是程序场景（${bg.scene}），没有生图背景`, PROG.includes(bg.scene) && !bg.big.length && !bg.refs.length, { scene: bg.scene, big: bg.big.slice(0, 3), refs: bg.refs.slice(0, 3) });
    check(`${TAG} ${label}：没有方框 / 空图标、没有文字符号充当图标`, !ic.legacy.length && !ic.empty.length && !ic.glyph.length, { legacy: ic.legacy.slice(0, 4), empty: ic.empty.slice(0, 3), glyph: ic.glyph.slice(0, 5) });
    check(`${TAG} ${label}：没有系统默认样式的表单控件`, !ic.native.length, ic.native.slice(0, 3));
    if (ic.nInset) warn(`${TAG} ${label}：inset 内圈 ${ic.nInset} 处（框中框）`, ic.inset.slice(0, 5));
    check(`${TAG} ${label}：文字两两不相交（${tx.n} 段）`, !tx.missing && tx.nOverlap === 0, tx.overlap);
    check(`${TAG} ${label}：文字不超出所属容器、不被裁切`, tx.nSpill === 0 && tx.nClip === 0, { spill: tx.spill, clip: tx.clip });
    check(`${TAG} ${label}：正文字号 ≥ 15 设计像素`, tx.nSmall === 0, tx.small);
    check(`${TAG} ${label}：看得见的元素都在舞台内、按钮点得到`, lo.nOut === 0 && lo.nMiss === 0, { out: lo.out, miss: lo.miss });
    const timersOk = o.lobby ? cp.timers <= 1 : cp.timers === 0;
    check(`${TAG} ${label}：静止 CPU 回到 0（主线程 < ${lim}%、rAF 0、计时器 0${o.lobby ? '（联机心跳 ≤ 1）' : ''}）`, cp.cpu < lim && cp.raf === 0 && timersOk, cp);
    await checkErrors(page, `${TAG} ${label}`);
    return shot;
  }

  /** 翻页条的字对比度（制作人 #24）：每颗按钮的字色对它自己的实底（按钮透明时取翻页条的底），WCAG ≥ 4.5。 */
  const pagerContrast = (sel) => ev((sel) => {
    const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const v = m[1].split(',').map((x) => parseFloat(x)); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
    const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const out = [];
    for (const pg of document.querySelectorAll(sel)) {
      const pbg = rgb(getComputedStyle(pg).backgroundColor);
      for (const b of pg.querySelectorAll('.pv-pg-b, .pv-pg-n')) {
        const cs = getComputedStyle(b), fg = rgb(cs.color), own = rgb(cs.backgroundColor), bg = own && own.a > 0.9 ? own : pbg;
        if (!fg || !bg || bg.a < 0.9) { out.push({ t: b.textContent, ratio: 0, why: '没有实底' }); continue; }
        const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        out.push({ t: b.textContent.trim(), ratio: Math.round(ratio * 10) / 10, op: +cs.opacity });
      }
    }
    return out;
  }, sel);
  /** 行囊（局内查看岗 2026-11-21，制作人 #3 / #22）：真鼠标点右上"行囊" → 三页签 × 两人逐页体检；遗物 / 物资塞满到两页，翻页（不滚动）。 */
  async function bagAudit() {
    await ev(() => { const A = window.__run.app; A.ov = null; A.renderOv(); });
    const bp = await hitPoint(page, '#rn-stage [data-ts="bagOpen"]');
    check(`${TAG} 行囊按钮在右上、点得到`, !!bp, bp);
    if (bp) await page.mouse.click(bp.x, bp.y);
    await page.waitForTimeout(400);
    const o0 = await ev(() => { const o = window.__run.app.ov; return o && { t: o.t, pid: o.pid, tab: o.tab }; });
    check(`${TAG} 行囊：点按钮打开（本机 = 1P，牌组页）`, o0 && o0.t === 'deck' && o0.pid === 'p1' && o0.tab === 'cards', o0);
    // 塞满：1P 14 件遗物（两页）+ 2 件着陆物资 + 2 个临时增益；2P 牌组 20 张（两页）
    await ev(async () => {
      const core = await import('/src/core/index.js');
      const A = window.__run.app, R = window.__run, run = A.run;
      const ids = Object.keys(core.RELICS).filter((k) => !run.P.p1.relics.some((r) => r.id === k)).slice(0, 14);
      for (const k of ids) run.P.p1.relics.push(R.flow.relicItem(k));
      for (const s of ['shieldCore', 'energyJar']) { const d = R.flow.supplyDef(s); run.P.p1.relics.push({ key: d.key, name: d.name, text: d.text, rarity: d.rarity, supply: true }); }
      run.P.p1.temp = [{ id: 'shieldCore', n: 1, name: '守夜的警觉' }, { id: 'energyJar', n: 2, name: '星辉储能瓶（借）' }];
      const cs = Object.keys(core.CARDS).filter((k) => !core.CARDS[k].token && core.CARDS[k].type !== 'status').slice(0, 10);
      for (const k of cs) run.P.p2.deck.push({ u: run.uid++, id: k, up: false });
      A.ov = { t: 'deck', pid: 'p1', tab: 'relic', page: 0, sort: 'get' }; A.renderOv();
    });
    const tabs = [['relic', '遗物'], ['sup', '物资'], ['cards', '牌组']];
    for (const pid of ['p1', 'p2']) {
      if (pid === 'p2') {
        const wp = await hitPoint(page, '#rn-ovl [data-ts="bagWho"][data-pid="p2"]');
        if (wp) await page.mouse.click(wp.x, wp.y);
        await page.waitForTimeout(200);
        const o = await ev(() => window.__run.app.ov.pid);
        check(`${TAG} 行囊：点"菲尔"切到 2P`, !!wp && o === 'p2', o);
      }
      for (const [tab, name] of tabs) {
        const tp = await hitPoint(page, `#rn-ovl [data-ts="bagTab"][data-tab="${tab}"]`);
        if (tp) await page.mouse.click(tp.x, tp.y);
        await page.waitForTimeout(200);
        const st = await ev(() => { const o = window.__run.app.ov, el = document.querySelector('#rn-ovl [data-ts="runDeck"]'); return { tab: o.tab, pid: o.pid, attr: el && el.dataset.tab, pager: !!document.querySelector('#rn-ovl [data-ts="bagPager"]'), rows: document.querySelectorAll('#rn-ovl [data-ts="bagRow"]').length, cards: document.querySelectorAll('#rn-ovl .pv-bag-cards .rn-cw').length }; });
        check(`${TAG} 行囊 ${pid} · ${name}：页签切换`, !!tp && st.tab === tab && st.pid === pid && st.attr === tab, st);
        let pages = 1;
        for (let k = 0; k < 4; k++) {
          await audit(`bag_${pid}_${tab}_${k + 1}`, `行囊 · ${pid === 'p1' ? '露缇亚' : '菲尔'} · ${name} 第 ${k + 1} 页`, { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 300 });
          const scroll = await ev(() => [...document.querySelectorAll('#rn-ovl *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length);
          check(`${TAG} 行囊 ${pid} · ${name} 第 ${k + 1} 页：没有内部滚动条`, scroll === 0, scroll);
          const np = await hitPoint(page, '#rn-ovl [data-ts="bagPager"] [data-act="ovPage"][data-arg="1"]:not([data-off])');
          if (!np) break;
          await page.mouse.click(np.x, np.y); await page.waitForTimeout(200); pages++;
        }
        if (pid === 'p1' && tab === 'relic') check(`${TAG} 行囊 · 遗物塞满 → 分页（≥ 2 页，翻得过去）`, pages >= 2, pages);
        if (pid === 'p2' && tab === 'cards') check(`${TAG} 行囊 · 2P 牌组 20 张 → 分页（2 页）`, pages === 2, pages);
        if (pid === 'p1' && tab === 'sup') {
          const s = await ev(() => ({ rows: [...document.querySelectorAll('#rn-ovl [data-ts="bagRow"]')].map((e) => e.textContent), stats: !!document.querySelector('#rn-ovl [data-ts="bagStats"]') }));
          check(`${TAG} 行囊 · 物资：生命 / 金币 / 牌组 + 着陆物资 + 临时增益（还剩几场）`, s.stats && s.rows.some((t) => /着陆物资/.test(t)) && s.rows.some((t) => /还剩 2 场/.test(t)), s);
        }
      }
    }
    const pc = await pagerContrast('#rn-ovl [data-ts="bagPager"]');
    check(`${TAG} 行囊翻页条：字对比度 ≥ 4.5、不靠整颗变淡`, pc.length > 0 && pc.every((x) => x.ratio >= 4.5 && x.op === 1), pc);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check(`${TAG} 行囊：Esc 关闭`, await ev(() => !window.__run.app.ov));
  }

  /** 顶栏遗物排（局内 UI 岗 2026-11-21）：两人两组、件数 = 遗物 + 临时增益；不压右上一组、页面标题、地图按钮；在舞台内；悬停第一枚出浮签（名字）。 */
  async function barCheck(label) {
    const r = await ev(() => {
      const st = document.getElementById('rn-stage'), sr = st.getBoundingClientRect(), k = sr.width / 1600;
      const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); if (!b.width) return null; return { l: (b.left - sr.left) / k, t: (b.top - sr.top) / k, r: (b.right - sr.left) / k, b: (b.bottom - sr.top) / k }; };
      const hit = (a, c) => !!(a && c && a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5);
      const run = window.__run.app.run, bar = document.querySelector('#rn-scr [data-ts="relicBars"]'), br = R(bar);
      const groups = [...document.querySelectorAll('#rn-scr [data-ts="relicBar"]')].map((g) => ({ pid: g.dataset.pid, n: +g.dataset.n, want: run.P[g.dataset.pid].relics.length + (run.P[g.dataset.pid].temp || []).length }));
      const others = ['.pg-top-r', '.sm-ovbtn', '.sm-bag', '.sm-set', '.rn-hdr h2', '.rn-rw-title b', '.rn-shelf', '.sm-chips'].map((s) => [s, R(document.querySelector('#rn-scr ' + s))]).filter(([, x]) => x);
      const hits = others.filter(([, x]) => hit(br, x)).map(([s]) => s);
      return { br, groups, hits, inStage: !!br && br.l >= 0 && br.t >= 0 && br.r <= 1600 && br.b <= 70 };
    });
    check(`${TAG} ${label}：顶栏遗物排（两人各一组、件数对、不压右上按钮 / 标题、在顶栏带内）`, r.groups.length === 2 && r.groups.every((g) => g.n === g.want) && !r.hits.length && r.inStage, r);
    const mp = await hitPoint(page, '#rn-scr [data-ts="relicBarItem"]');
    if (mp) { await page.mouse.move(mp.x, mp.y, { steps: 3 }); await page.waitForTimeout(250); }
    const tip = await ev(() => { const t = document.getElementById('rn-tip'); return { on: t.classList.contains('is-on'), text: t.textContent }; });
    check(`${TAG} ${label}：悬停遗物章 → 浮签（名字 · 品级 · 效果）`, !!mp && tip.on && /普通|罕见|稀有/.test(tip.text), tip);
    if (tip.on) { const tt = await textAudit(page, '#rn-tip'); check(`${TAG} ${label}：遗物浮签文字不溢出`, !tt.missing && tt.nSpill === 0 && tt.nClip === 0 && tt.nSmall === 0, tt); }
    await page.mouse.move(2, 2);
    await page.waitForTimeout(150);
  }

  /** 星露（v1.8，局内 UI 岗 2026-11-22）：规则还没落地时用 items.setItemDefs 塞一张假表看版式（core.ITEMS 一到就自动改读真表）。 */
  const MOCK_ITEMS = {
    lightDew: { id: 'lightDew', name: '回光星露', rarity: 'common', target: 'self', fx: { heal: 12 }, outOfBattle: true, text: '回复 12 生命', allyText: '回复 18 生命' },
    stoneDew: { id: 'stoneDew', name: '磐星露', rarity: 'common', target: 'self', fx: { block: 12 }, text: '获得 12 格挡', allyText: '获得 18 格挡' },
    markDew: { id: 'markDew', name: '刻星露', rarity: 'common', target: 'enemy', fx: { mark: 3 }, text: '目标刻你颜色的星痕 3 层' },
    coreShard: { id: 'coreShard', name: '星核碎片', rarity: 'rare', target: 'board', fx: { light: 1 }, text: '首领星位盘：点亮一颗空星位（你的颜色）' },
  };
  const mockItems = () => ev(async (M) => { const it = await import('/src/ui/items.js'); if (!it.itemsLive()) it.setItemDefs(M); return it.itemsLive(); }, MOCK_ITEMS);
  async function itemAudit() {
    const live = await mockItems();
    await ev(() => { const A = window.__run.app; A.ov = null; A.run.P.p1.items = ['lightDew', 'stoneDew']; A.run.P.p2.items = ['markDew', null]; A.render(); });
    await page.waitForTimeout(500);
    const s = await ev(() => [...document.querySelectorAll('#rn-scr [data-ts="itemSlots"]')].map((g) => ({ pid: g.dataset.pid, slots: g.querySelectorAll('[data-ts="itemSlot"]').length, full: g.querySelectorAll('[data-ts="itemSlot"][data-id]').length, empty: g.querySelectorAll('[data-ts="itemSlot"].is-empty').length })));
    check(`${TAG} 星露瓶位：两人各 2 格，有星露的显示瓶子、空的是虚框`, s.length === 2 && s.every((g) => g.slots === 2) && s[0].full === 2 && s[1].full === 1 && s[1].empty === 1, { s, live });
    await audit('items_bar', '地图 · 星露瓶位');
    await barCheck('地图（有星露）');
    const hp = await hitPoint(page, '#rn-scr [data-ts="itemSlot"][data-pid="p1"][data-slot="0"]');
    if (hp) { await page.mouse.move(hp.x, hp.y, { steps: 3 }); await page.waitForTimeout(250); }
    const tip = await ev(() => { const t = document.getElementById('rn-tip'); return { on: t.classList.contains('is-on'), text: t.textContent }; });
    check(`${TAG} 悬停星露：名字 · 品级 · 目标 · 效果全文 · 投给搭档 +50% 的数值`, tip.on && /回光星露/.test(tip.text) && /投给搭档/.test(tip.text) && /18/.test(tip.text), tip);
    if (tip.on) { const tt = await textAudit(page, '#rn-tip'); check(`${TAG} 星露浮签文字不溢出`, !tt.missing && tt.nSpill === 0 && tt.nClip === 0 && tt.nSmall === 0, tt); }
    if (hp) { await page.mouse.click(hp.x, hp.y); await page.waitForTimeout(300); }
    const op = await ev(() => { const o = window.__run.app.ov; return o && { t: o.t, pid: o.pid, slot: o.slot }; });
    check(`${TAG} 局内点星露 → 小浮层（看效果 / 战斗外喝 / 丢弃）`, !!op && op.t === 'item' && op.pid === 'p1' && op.slot === 0, op);
    await audit('items_panel', '星露小浮层', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 400 });
    const btns = await ev(() => [...document.querySelectorAll('#rn-ovl [data-ts="itemPanel"] [data-act]')].map((e) => e.dataset.act + ':' + (e.dataset.arg || '')));
    check(`${TAG} 星露小浮层：回光（战斗外能喝）= 自己用 / 投给搭档 / 丢弃`, btns.some((x) => x.startsWith('itemUseOut:p1:0:p1')) && btns.some((x) => x.startsWith('itemUseOut:p1:0:p2')) && btns.some((x) => x.startsWith('itemDrop:')), btns);
    const dp = await hitPoint(page, '#rn-ovl [data-act="itemDrop"]');
    if (dp) { await page.mouse.click(dp.x, dp.y); await page.waitForTimeout(250); }
    const cf = await ev(() => { const o = window.__run.app.ov; return o && { t: o.t, yes: o.yes, text: o.text }; });
    check(`${TAG} 丢弃星露要二次确认`, !!cf && cf.t === 'cf' && cf.yes === 'itemDropYes' && /丢弃/.test(cf.text), cf);
    await ev(() => { const A = window.__run.app; A.ov = { t: 'itemTake', pid: 'p1', id: 'coreShard' }; A.renderOv(); });
    await audit('items_take', '星露 · 瓶位满了（替换哪一瓶 / 放弃）', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 400 });
    const tk = await ev(() => ({ rep: document.querySelectorAll('#rn-ovl [data-ts="itemReplace"]').length, no: !!document.querySelector('#rn-ovl [data-act="itemTakeNo"]') }));
    check(`${TAG} 瓶位满了：两格"换掉第 N 瓶" + "放弃新的这瓶"`, tk.rep === 2 && tk.no, tk);
    await ev(() => { const A = window.__run.app; A.ov = { t: 'deck', pid: 'p1', tab: 'sup', page: 0, sort: 'get' }; A.renderOv(); });
    await page.waitForTimeout(300);
    const bag = await ev(() => [...document.querySelectorAll('#rn-ovl [data-ts="bagRow"][data-item]')].map((e) => e.dataset.item));
    check(`${TAG} 行囊 · 物资页列出星露（每瓶一行）`, bag.join() === 'lightDew,stoneDew', bag);
    await audit('items_bag', '行囊 · 物资页（星露）', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 300 });
    await ev(() => { const A = window.__run.app; A.ov = null; A.renderOv(); });
  }

  /* ---------- 局外 ---------- */
  await ev(() => window.__run.app.go('mode'));
  await audit('mode', '模式选择');
  await ev(() => window.__run.app.go('select', { chars: { p1: null, p2: null }, seat: 'p1' }));
  await audit('select_empty', '选角（空）');
  await ev(() => window.__run.app.go('select', { chars: { p1: 'lutia', p2: 'gunner' }, seat: 'p2', info: 'p1' }));
  await audit('select_full', '选角（两人选好 + 起始信息）');
  await ev(() => window.__run.app.go('lobbyHost'));
  await audit('lobby_host', '局域网 · 建房（未开房）');
  await ev(() => { const A = window.__run.app; A.net.host(); A.render(); });
  await page.waitForFunction(() => { const n = window.__run.net(); return n && n.code; }, null, { timeout: 8000 }).catch(() => {});
  await ev(() => window.__run.app.render());
  await audit('lobby_wait', '局域网 · 建房（等待搭档）', { lobby: true });
  await ev(() => { const A = window.__run.app; A.net.leave(); A.go('lobbyJoin', { addr: '' }); });
  await audit('lobby_join', '局域网 · 加入');
  await ev(() => window.__run.app.go('meta'));
  await audit('meta', '归途星图');
  await ev(() => window.__run.app.go('codex'));
  await audit('codex', '星录（只盘点）', { cx: true });

  /* ---------- 局内 ---------- */
  const jump = (o) => ev(({ type, seed, final, gold }) => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(seed, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = null;
    if (gold) { run.P.p1.gold = gold; run.P.p2.gold = gold; }
    if (!type) { flow.toMap(run); A.startRun(run); return { screen: A.screenName() }; }
    const ks = run.map.nodes.filter((n) => run.map.type[n] === type);
    if (!ks.length) { A.startRun(run); return { screen: A.screenName(), k: null }; }
    const colOf = (k) => +String(k).split(',')[0];
    const k = final ? ks.slice().sort((a, b) => colOf(b) - colOf(a))[0] : ks[0];
    A.startRun(run); flow.enterNode(run, k, A); A.render();
    return { screen: A.screenName(), k };
  }, Object.assign({ seed: 3, final: false, gold: 0, type: null }, o));

  await ev(() => window.__run.newRun({ p1: 'lutia', p2: 'gunner' }, 2));
  await audit('box_supply', '开局物资（坠毁的星舟）');

  // 地图 + 地图上的浮层
  await jump({});
  await audit('map_overview', '地图 · 星图总览');
  if (await page.evaluate(() => !!document.querySelector('.sm-map.is-plan'))) { const p = await hitPoint(page, '[data-ts="mapGo"]'); if (p) await page.mouse.click(p.x, p.y); await page.waitForTimeout(900); }
  await audit('map_advance', '地图 · 推进视图');
  await barCheck('地图');
  // 遗物多到放不下：1P 塞到 12 件 + 1 个临时增益 → 只留最近 6 枚 + "+7"；点"+N" = 行囊遗物页（不滚动）
  {
    await ev(async () => { const core = await import('/src/core/index.js'); const A = window.__run.app, R = window.__run, P = A.run.P.p1; for (const k of Object.keys(core.RELICS).filter((k) => !P.relics.some((r) => r.id === k)).slice(0, 11)) P.relics.push(R.flow.relicItem(k)); P.temp = [{ id: 'shieldCore', n: 2, name: '守夜的警觉' }]; A.render(); });
    await page.waitForTimeout(800);
    const m = await ev(() => { const g = document.querySelector('#rn-scr [data-ts="relicBar"][data-pid="p1"]'); return { n: +g.dataset.n, shown: g.querySelectorAll('[data-ts="relicBarItem"]').length, more: (g.querySelector('[data-ts="relicBarMore"]') || {}).textContent || '', badge: (g.querySelector('.pv-rb-n') || {}).textContent || '' }; });
    check(`${TAG} 遗物排太多时折叠："+N" + 最近 6 枚（临时增益章写还剩几场）`, m.n === 13 && m.shown === 6 && m.more.trim() === '+7' && m.badge === '2', m);
    await audit('map_bar_full', '地图 · 遗物排塞满');
    await barCheck('地图（塞满）');
    const mp = await hitPoint(page, '#rn-scr [data-ts="relicBarMore"]');
    if (mp) await page.mouse.click(mp.x, mp.y);
    await page.waitForTimeout(300);
    const o = await ev(() => { const o = window.__run.app.ov; return o && { t: o.t, pid: o.pid, tab: o.tab }; });
    check(`${TAG} 点"+N" → 行囊（1P 遗物页）`, !!o && o.t === 'deck' && o.pid === 'p1' && o.tab === 'relic', o);
    await ev(() => { const A = window.__run.app; A.ov = null; A.renderOv(); });
  }
  {
    const p = await hitPoint(page, '#rn-nodes .sn.is-reach .hit');
    if (p) { await page.mouse.move(p.x, p.y, { steps: 4 }); await page.waitForTimeout(500); }
    await c.shot(`${TAG}_map_tip`);
    const t = await textAudit(page, '#sm-tip');
    check(`${TAG} 地图 · 节点浮签：文字不相交 / 不溢出`, !t.missing && t.nOverlap === 0 && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    const ic = await iconAudit(page, '#sm-tip');
    check(`${TAG} 地图 · 节点浮签：没有方框 / 符号图标`, !ic.legacy.length && !ic.empty.length && !ic.glyph.length, ic);
    await page.mouse.move(2, 2);
  }
  {
    const p = await hitPoint(page, '.sm-badge[data-team="p1"]');
    if (p) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(500); }
    await c.shot(`${TAG}_map_team`);
    const t = await textAudit(page, '.sm-team.is-on');
    check(`${TAG} 地图 · 头像小卡：文字不相交 / 不溢出`, !t.missing && t.nOverlap === 0 && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    if (p) await page.mouse.click(p.x, p.y);
  }
  for (const [tab, label] of [['show', '显示'], ['gfx', '画质'], ['sound', '声音'], ['story', '剧情'], ['ctl', '操作'], ['run', '本局']]) {
    await ev((tab) => { const A = window.__run.app; A.ov = { t: 'set', tab }; A.renderOv(); }, tab);
    await audit('set_' + tab, '设置 · ' + label, { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  }
  /* 设置 → 画质：高 / 中 / 低三档，点了立即生效（全局舞台 quality）、存 localStorage；低档世界层停用（战场读数退回 DOM）；回到"高"再恢复 */
  {
    await ev(() => { const A = window.__run.app; A.ov = { t: 'set', tab: 'gfx' }; A.renderOv(); });
    const q = () => ev(() => ({ q: window.__tsStage.quality, ls: localStorage.getItem('ts.render.quality'), wui: window.__tsStage.world ? window.__tsStage.world.active() : null, on: [...document.querySelectorAll('#rn-ovl [data-arg^="quality:"].is-on')].map((b) => b.dataset.arg) }));
    for (const [lab, key] of [['低', 'low'], ['中', 'mid'], ['高', 'high']]) {
      const p = await hitPoint(page, `#rn-ovl [data-act="setVal"][data-arg="quality:${lab}"]`);
      if (p) await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(250);
      const r = await q();
      check(`${TAG} 设置 · 画质点「${lab}」：立即生效、存本机${key === 'low' ? '、世界层退回 DOM' : ''}`, !!p && r.q === key && r.ls === key && r.on.join() === `quality:${lab}` && (key !== 'low' || r.wui === false), r);
      if (key === 'low') await c.shot(`${TAG}_set_gfx_low`);
    }
    const r2 = await q();
    check(`${TAG} 设置 · 画质：回到"高"后世界层重新启用`, r2.wui === true || r2.wui === null, r2);
    await ev(() => localStorage.removeItem('ts.render.quality'));
  }
  await ev(() => { const A = window.__run.app; A.ov = { t: 'deck', pid: 'p1', tab: 'cards', page: 0, sort: 'get' }; A.renderOv(); });
  await audit('deck', '牌组查看', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  await bagAudit();
  await itemAudit();
  await ev(() => { const A = window.__run.app; A.ov = { t: 'cf', text: '放弃本局？这一局按已到达的层数结算成星图点，不能撤销。', yes: 'abandonYes', yesLabel: '放弃本局' }; A.renderOv(); });
  await audit('confirm', '确认框', { root: '#rn-ovl', layoutRoot: '#rn-ovl', wait: 600 });
  await ev(() => { const A = window.__run.app; A.ov = null; A.renderOv(); });

  let j = await jump({ type: 'S', gold: 400 });
  check(`${TAG} 进商店`, j.screen === 'shop', j);
  // 商店（局内查看岗 2026-11-21，制作人 #4 / #7）：1P 货架第 1 张在牌组里已有 2 张（一张升级版）→ 卡底"已有 ×2"；两人金币常驻；"离开商队"不再压 2P 的"刷新"
  const own0 = await ev(() => { const A = window.__run.app, run = A.run, id = run.step.shelf.p1[0].id; run.P.p1.deck.push({ u: run.uid++, id, up: false }, { u: run.uid++, id, up: true }); A.render(); return { id, n: run.P.p1.deck.filter((c) => c.id === id).length }; });
  // 星露上货架（v1.8；形状按方案页 st.items[pid]）：柜台里两人各两瓶 + 价签
  await mockItems();
  await ev(() => { const A = window.__run.app; A.run.step.items = { p1: [{ id: 'lightDew', price: 40 }, { id: 'markDew', price: 35 }], p2: [{ id: 'stoneDew', price: 40 }, { id: 'coreShard', price: 120, sold: true }] }; A.render(); });
  await audit('shop', '商店');
  check(`${TAG} 商店：柜台里的星露（两人各两瓶，售出的变淡）`, await ev(() => document.querySelectorAll('#rn-scr [data-ts="shopItems"] [data-ts="shopItem"]').length === 4 && document.querySelectorAll('#rn-scr [data-ts="shopItems"] .pv-shop-it.is-sold').length === 1));
  await barCheck('商店');
  {
    const r = await ev((id) => {
      const q = (s) => [...document.querySelectorAll(s)];
      const rect = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const hit = (a, c) => a && c && a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;
      const leave = document.querySelector('#rn-scr [data-act="leaveShop"]'), refresh = q('#rn-scr [data-act="shopRefresh"]');
      const run = window.__run.app.run;
      return {
        gold: q('#rn-scr [data-ts="shopGold"]').map((e) => ({ pid: e.dataset.pid, v: +e.textContent.replace(/\D/g, '') })), want: { p1: run.P.p1.gold, p2: run.P.p2.gold },
        pay: q('#rn-scr [data-ts="shopGoldPay"]').length,
        own: q('#rn-scr [data-ts="shopShelf"][data-pid="p1"] [data-ts="ownCount"]').map((e) => +e.dataset.n), ownTip: q(`#rn-scr [data-ts="shopShelf"][data-pid="p1"] .rn-cw[data-tipc^="${id}"] [data-ts="ownCount"]`).length,
        leaveHitsRefresh: refresh.some((x) => hit(rect(leave), rect(x))),
      };
    }, own0.id);
    check(`${TAG} 商店：两人金币常驻在货架栏头（数值 = 存档）、柜台标题旁是付钱的人的金币`, r.gold.length === 2 && r.gold.every((g) => g.v === r.want[g.pid]) && r.pay === 1, r);
    check(`${TAG} 商店：牌组里已有的卡标"已有 ×${own0.n}"`, r.ownTip === 1 && r.own.includes(own0.n), r);
    check(`${TAG} 商店："离开商队"不压货架的"刷新"`, !r.leaveHitsRefresh, r);
  }
  j = await jump({ type: 'C' });
  check(`${TAG} 进营地`, j.screen === 'camp', j);
  await audit('camp', '营地');
  await barCheck('营地');
  // 营地选锻星 → 结算 → 选牌器
  await ev(() => { const A = window.__run.app; A.cmd({ t: 'camp', pid: 'p1', who: 'p1', k: 'smith' }); A.cmd({ t: 'camp', pid: 'p2', who: 'p2', k: 'rest' }); A.cmd({ t: 'campGo', pid: 'p1' }); });
  if ((await ev(() => window.__run.screen())) === 'pick') {
    // 牌组塞到 14 张：选牌器分两页，翻页条在场景上（制作人 #24：字要看得清）
    await ev(async () => { const core = await import('/src/core/index.js'); const A = window.__run.app, run = A.run, st = run.step; for (const k of Object.keys(core.CARDS).filter((k) => core.CARDS[k].char === 'lutia').slice(0, 4)) run.P[st.pid].deck.push({ u: run.uid++, id: k, up: false }); A.render(); });
    await ev(() => { const A = window.__run.app, st = A.run.step; A.cmd({ t: 'pkSel', pid: st.by || st.pid, u: A.run.P[st.pid].deck[0].u }); });
    await audit('pick', '选牌器（锻星）');
    const countsMatch = await ev(() => {
      const run = window.__run.app.run;
      const deck = run.P[run.step.pid].deck;
      const cards = [...document.querySelectorAll('[data-ts="runPick"] [data-tipc]')];
      return cards.length > 0 && cards.every((card) => {
        const id = card.dataset.tipc.replace(/\+$/, '');
        return Number(card.querySelector('[data-ts="ownCount"]')?.dataset.n) === deck.filter((c) => c.id === id).length;
      });
    });
    check(`${TAG} 选牌器每张候选按当前牌组主人统计同名卡`, countsMatch);
    const pc = await pagerContrast('#rn-scr [data-ts="pickPager"]');
    check(`${TAG} 选牌器翻页条：字对比度 ≥ 4.5（场景上实底）、到头的不整颗变淡`, pc.length === 3 && pc.every((x) => x.ratio >= 4.5 && x.op === 1), pc);
  } else warn(`${TAG} 营地锻星没进选牌器`, await ev(() => window.__run.screen()));
  j = await jump({ type: 'T' });
  check(`${TAG} 进宝箱`, j.screen === 'chest', j);
  await audit('chest', '宝箱');
  j = await jump({ type: 'D' });
  for (let s = 4; s < 30 && !j.k; s++) j = await jump({ type: 'D', seed: s });
  check(`${TAG} 进分头行动`, j.screen === 'split', j);
  await audit('split', '分头行动');
  await ev(() => { const A = window.__run.app; A.cmd({ t: 'splitAssign', pid: 'p1', who: 'p1' }); });
  await audit('split_go', '分头行动（商店 + 营地）');
  const evSeen = new Set();
  for (let s = 1; s < 40 && evSeen.size < 2; s++) {
    j = await jump({ type: 'Q', seed: s });
    if (j.screen !== 'event') continue;
    const id = await ev(() => window.__run.app.run.step.ev);
    if (evSeen.has(id)) continue;
    evSeen.add(id);
    await audit('event_' + id, '事件 ' + id);
    await barCheck('事件 ' + id);
  }
  // 精英胜利：星匣 → 奖励
  await ev(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(5, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'elite', enc: 'L1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 60, p2: 70 }, down: { p1: false, p2: false }, passed: { p1: 75, p2: 75 }, turns: 5 }, A);
    A.startRun(run);
  });
  await audit('elite_box', '星匣（精英）');
  await ev(() => window.__run.app.next());
  // 奖励（制作人 #7）：1P 第 1 张选项在牌组里已有 1 张 → "已有 ×1"；没有的不标
  const own1 = await ev(() => { const A = window.__run.app, run = A.run, st = run.step; if (!st || st.t !== 'reward' || st.kind !== 'card') return null; const id = st.cols.p1.opts[0].id; run.P.p1.deck = run.P.p1.deck.filter((c) => c.id !== id).concat([{ u: run.uid++, id, up: false }]); A.render(); return { id, others: st.cols.p1.opts.slice(1).map((x) => x.id).filter((x) => !run.P.p1.deck.some((c) => c.id === x)) }; });
  await audit('reward', '奖励');
  await barCheck('奖励');
  if (own1) {
    const r = await ev((o) => ({ hit: document.querySelectorAll(`#rn-scr [data-ts="rewardCol"][data-pid="p1"] .rn-cw[data-tipc^="${o.id}"] [data-ts="ownCount"][data-n="1"]`).length, none: o.others.map((x) => document.querySelectorAll(`#rn-scr [data-ts="rewardCol"][data-pid="p1"] .rn-cw[data-tipc^="${x}"] [data-ts="ownCount"]`).length) }), own1);
    check(`${TAG} 奖励：已有的卡标"已有 ×1"，没有的不标`, r.hit === 1 && r.none.every((n) => n === 0), r);
  } else warn(`${TAG} 奖励不是选卡页，跳过"已有 ×N"`);
  // 星露奖励（v1.8；形状按方案页：kind 'item'、opts = [{id}]）：卡片显示，满了的替换在 itemTake 浮层
  {
    await mockItems();
    await ev(() => { const A = window.__run.app, st = A.run.step; if (!st || st.t !== 'reward') return; st.kind = 'item'; st.title = '战利品 · 星露'; for (const p of ['p1', 'p2']) { st.cols[p].opts = [{ id: 'lightDew' }, { id: 'stoneDew' }, { id: 'coreShard' }]; st.cols[p].pick = null; st.cols[p].done = false; st.cols[p].recv = null; } A.render(); });
    await audit('reward_items', '奖励 · 星露');
    check(`${TAG} 奖励 · 星露：显示成卡片（每栏 3 瓶）`, await ev(() => document.querySelectorAll('#rn-scr [data-ts="rewardCol"][data-pid="p1"] [data-ts="itemCard"]').length === 3));
  }
  // 首领胜利：奖励 → 首领遗物 → 碎片 → 虫洞
  await ev(() => {
    const R = window.__run, A = R.app, flow = R.flow;
    const run = flow.newRun(6, { p1: 'lutia', p2: 'gunner' }, 'single');
    run.steps = []; run.step = { t: 'battle', kind: 'boss', enc: 'B1', tag: '' };
    A.run = run;
    flow.battleWon(run, { won: true, hp: { p1: 40, p2: 50 }, down: { p1: false, p2: true }, passed: { p1: 75, p2: 75 }, turns: 9 }, A);
    A.startRun(run);
  });
  for (let i = 0; i < 4; i++) {
    const n = await ev(() => window.__run.screen());
    if (n === 'frag' || n === 'worm') await audit(n, n === 'frag' ? '归途星图碎片' : '幕间虫洞');
    await ev(() => window.__run.app.next());
  }
  // 结算：胜 / 负 / 通关
  for (const kind of ['win', 'lose', 'clear']) {
    await ev(async (kind) => {
      const R = window.__run, A = R.app, flow = R.flow;
      const run = flow.newRun(7, { p1: 'lutia', p2: 'gunner' }, 'single');
      run.path = ['S', ...run.map.nodes.slice(0, 6)];
      if (kind === 'clear') {
        const { RELICS } = await import('/src/core/index.js');
        run.act = 4;
        run.bossId = 'B4';
        run.acts = [{ floors: 12, boss: 'B1' }, { floors: 12, boss: 'B2' }, { floors: 12, boss: 'B3' }];
        run.P.p2.relics = Object.keys(RELICS).slice(0, 13).map(flow.relicItem);
      }
      A.startRun(run);
      flow.finishRun(run, kind !== 'lose');
      A.render();
    }, kind);
    await audit('result_' + kind, '结算（' + { win: '胜', lose: '负', clear: '通关' }[kind] + '）');
    if (kind === 'clear') {
      const open = await hitPoint(page, '[data-ts="runResult"] [data-act="deck"][data-arg="p2:relic"]');
      if (open) await page.mouse.click(open.x, open.y);
      const panel = page.locator('[data-ts="runDeck"][data-pid="p2"][data-tab="relic"]');
      check(`${TAG} 结算能打开 2P 的全部遗物`, !!open && await panel.locator('[data-ts="bagRow"]').count() === 10);
      const next = await hitPoint(page, '#rn-ovl [data-act="ovPage"][data-arg="1"]:not([data-off])');
      if (next) await page.mouse.click(next.x, next.y);
      const names = await panel.locator('.pv-bag-nm b').allTextContents();
      const expected = await ev(() => window.__run.app.run.P.p2.relics.slice(10).map((r) => r.name));
      check(`${TAG} 结算遗物第二页显示剩下三件`, !!next && names.length === 3 && names.every((name, i) => name === expected[i]), names);
      if (open) await page.keyboard.press('Escape');
      check(`${TAG} 关闭行囊回到结算`, await ev(() => !window.__run.app.ov && window.__run.screen() === 'result'));
    }
  }
  // 存档提示：地图上 设置 → 本局 → 保存并回主菜单 → 主菜单（"继续旅程"亮起 + 提示条）
  await jump({});
  await ev(() => { const A = window.__run.app; A.ov = { t: 'set', tab: 'run' }; A.renderOv(); });
  { const p = await hitPoint(page, '[data-act="saveQuit"]'); if (p) await page.mouse.click(p.x, p.y); }
  await page.waitForTimeout(500);
  await c.shot(`${TAG}_save_toast`);
  const sv = await ev(() => ({ screen: window.__run.screen(), toast: document.getElementById('rn-toast').textContent, on: document.getElementById('rn-toast').classList.contains('is-on'), save: !!localStorage.getItem('ts_run_save_v1') }));
  check(`${TAG} 存档提示：回到主菜单、提示条说明"继续旅程"`, sv.screen === 'title' && sv.on && /继续旅程/.test(sv.toast) && sv.save, sv);
  {
    const t = await textAudit(page, '#rn-toast');
    check(`${TAG} 存档提示条：文字不溢出`, !t.missing && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    const ic = await iconAudit(page, '#rn-toast');
    check(`${TAG} 存档提示条：没有符号图标`, !ic.glyph.length && !ic.legacy.length, ic.glyph);
  }

  /* ---------- 战斗里的行囊（制作人 #3：战斗中也要能看两人的牌组 / 遗物 / 物资）---------- */
  {
    await ev(() => window.__run.quickBattle('E1', { seed: 3 }));
    await page.waitForFunction(() => window.__ts && window.__ts.vm && window.__ts.vm() && window.__ts.vm().state, null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => (window.__ts.idle ? window.__ts.idle() : null));
    await page.waitForTimeout(800);
    const bp = await hitPoint(page, '[data-ts="runBattleBag"]');
    const geo = await ev(() => { const a = document.querySelector('[data-ts="runBattleBag"]'), m = document.querySelector('[data-ts="runBattleMenu"]'); if (!a || !m) return null; const r1 = a.getBoundingClientRect(), r2 = m.getBoundingClientRect(); return { apart: r1.right <= r2.left, top: r1.top }; });
    check(`${TAG} 战斗：右上"行囊"在"设置"左边、点得到`, !!bp && geo && geo.apart, { bp, geo });
    const ba = await battleBarAudit(page);
    check(`${TAG} 战斗：左上遭遇眉题去掉 → 幕 · 层小签 + 两人遗物排，不压搭档面板 / 回合数 / 星位盘 / 右上按钮`, ba.ok, ba);
    // 星露瓶位（战斗）：两人各 2 格（战斗状态没有 items 时读局内存档）；点一瓶 = 交给星露视图（规则没落地时贴"还没接入"，落地后进选目标）
    {
      await mockItems();
      // 带着星露重开这一场（BattleConfig.items → 战斗状态 players[pid].items，规则 CORE_REV 19）
      await ev(() => window.__ts.restart({ items: { p1: ['stoneDew', null], p2: ['markDew', 'lightDew'] } }));
      await page.waitForFunction(() => { const s = window.__ts.state(); return s && s.phase === 'player' && Array.isArray(s.players.p1.items) && s.players.p1.items[0] === 'stoneDew'; }, null, { timeout: 20000 }).catch(() => {});
      await ev(() => window.__ts.idle());
      await page.waitForTimeout(500);
      const sl = await ev(() => [...document.querySelectorAll('[data-ts="runBattleBar"] [data-ts="itemSlots"]')].map((g) => g.querySelectorAll('[data-ts="itemSlot"]').length + '/' + g.querySelectorAll('[data-ts="itemSlot"][data-id]').length));
      check(`${TAG} 战斗：星露瓶位两人各 2 格（有星露的显示瓶子）`, sl.join() === '2/1,2/2', sl);
      const ba2 = await battleBarAudit(page);
      check(`${TAG} 战斗：加了瓶位后遗物排仍不压回合数 / 搭档面板 / 右上按钮`, ba2.ok, ba2);
      const ip = await hitPoint(page, '[data-ts="runBattleBar"] [data-ts="itemSlot"][data-pid="p1"][data-slot="0"]');
      if (ip) { await page.mouse.click(ip.x, ip.y); await page.waitForTimeout(300); }
      const r = await ev(() => { const p = document.querySelector('[data-ts="itemPicker"]'), s = document.querySelector('[data-ts="itemSay"]'); return { picker: !!p && getComputedStyle(p).display !== 'none', chips: [...document.querySelectorAll('[data-ts="itemTarget"]')].map((e) => e.dataset.ref + (e.hasAttribute('data-off') ? '!' : '') + (e.classList.contains('is-ally') ? '+' : '')), say: s && getComputedStyle(s).display !== 'none' ? s.textContent : '' }; });
      check(`${TAG} 战斗：点星露 → 选目标（自己 / 搭档标 +50%）或说明原因`, !!ip && ((r.picker && r.chips.includes('p1') && r.chips.includes('p2+')) || /还没接入/.test(r.say)), r);
      await c.shot(`${TAG}_battle_item`);
      if (r.picker) {
        await page.keyboard.press('Escape'); await page.waitForTimeout(200);
        check(`${TAG} 战斗：选星露目标时 Esc 取消`, await ev(() => getComputedStyle(document.querySelector('[data-ts="itemPicker"]')).display === 'none'));
        // 再开一次，投给搭档：发 useItem（规则落地前被拒 → 瓶位下面贴原因；落地后这一瓶用掉、搭档头顶出"投来 · +50%"）
        if (ip) { await page.mouse.click(ip.x, ip.y); await page.waitForTimeout(300); }
        const cp = await hitPoint(page, '[data-ts="itemTarget"][data-ref="p2"]');
        if (cp) { await page.mouse.click(cp.x, cp.y); await page.waitForTimeout(700); }
        const after = await ev(() => { const s = document.querySelector('[data-ts="itemSay"]'), n = document.querySelector('[data-ts="itemNote"]'), p = document.querySelector('[data-ts="itemPicker"]'), st = window.__ts.state();
          return { closed: getComputedStyle(p).display === 'none', say: s && getComputedStyle(s).display !== 'none' ? s.textContent : '', note: n ? n.textContent : '', used: !!(st.players.p1.items && !st.players.p1.items[0]) }; });
        check(`${TAG} 战斗：投给搭档 → 这一瓶用掉、搭档头顶出"投来 · +50%"`, !!cp && after.closed && after.used && /投来/.test(after.note), after);
      }
    }
    if (bp) await page.mouse.click(bp.x, bp.y);
    await page.waitForTimeout(500);
    const o = await ev(() => { const A = window.__run.app; const ovl = document.getElementById('rn-ovl'); return { ov: A.ov && A.ov.t, pid: A.ov && A.ov.pid, vis: getComputedStyle(ovl).visibility, local: window.__ts.vm().local }; });
    check(`${TAG} 战斗：点行囊 → 行囊浮层盖在战斗上（先看当前操作的角色）`, o.ov === 'deck' && o.pid === o.local && o.vis === 'visible', o);
    await c.shot(`${TAG}_battle_bag`);
    // 战斗里局内舞台整体 visibility:hidden、只亮出浮层层：体检按祖先可见性过滤，量之前把舞台临时设可见（页面层本来就是空的）
    await ev(() => { document.getElementById('rn-stage').style.visibility = 'visible'; document.getElementById('rn-scr').style.visibility = 'hidden'; });
    const t = await textAudit(page, '#rn-ovl');
    await ev(() => { document.getElementById('rn-stage').style.visibility = 'hidden'; document.getElementById('rn-scr').style.visibility = ''; });
    check(`${TAG} 战斗 · 行囊：文字不相交 / 不溢出 / 不裁切（${t.n} 段）`, !t.missing && t.n > 20 && t.nOverlap === 0 && t.nSpill === 0 && t.nClip === 0 && t.nSmall === 0, t);
    const sp = await hitPoint(page, '#rn-ovl [data-ts="bagTab"][data-tab="sup"]');
    if (sp) await page.mouse.click(sp.x, sp.y);
    await page.waitForTimeout(200);
    check(`${TAG} 战斗 · 行囊：能切到物资页`, await ev(() => window.__run.app.ov && window.__run.app.ov.tab === 'sup'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const back = await ev(() => ({ ov: !!window.__run.app.ov, vis: getComputedStyle(document.getElementById('rn-ovl')).visibility }));
    check(`${TAG} 战斗 · 行囊：Esc 关掉、回到战斗`, !back.ov && back.vis !== 'visible', back);
    await checkErrors(page, `${TAG} 战斗 · 行囊`);
  }

  /* ---------- 盘点表 ---------- */
  c.log(`[page_audit ${TAG}] 盘点：页 | 场景 | 生图底 | 旧图标 | 空图标 | 符号图标 | 系统控件 | inset 内圈 | 重叠 | 出框 | 裁切 | 小字 | 越界 | 点不到 | CPU% | rAF | 计时器`);
  for (const r of rows) {
    if (r.cx) { c.log(`  ${r.label} | （只截图）`); continue; }
    c.log(`  ${r.label} | ${r.scene} | ${r.bigBg} | ${r.legacy} | ${r.empty} | ${r.glyph} | ${r.native} | ${r.inset} | ${r.overlap} | ${r.spill} | ${r.clip} | ${r.small} | ${r.out} | ${r.miss} | ${r.cpu} | ${r.raf} | ${r.timers}`);
  }
  check(`${TAG} 控制台没有 error`, con.error.length === 0, con.error.slice(0, 5));
  summary('page_audit ' + TAG);
}
