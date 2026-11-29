// 剧情演出纯 Node 自测（不开浏览器，约 1 秒）：剧本数据完整性 + 脚本状态机 + 剧情门 + 剧情指令（单人 / 局域网屏障、投票、星盘裁决、结局）。
// 运行：node tools/run/test_story.mjs；SELFCHECK=1 故意造一条失败（确认 FAIL 出得来，UI设计/坑.md #51）。
// 数据口径：每个 P(...) 三种组合都写了、引用的立绘 / 表情 / 插画 / 舞台键都存在、每位首领各有开场白、每段在三种组合 × 各首领 × 完整 / 精简下都能走完。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const { STORY } = await import('../../src/story/data/index.js');
const S = await import('../../src/story/script.js');
const G = await import('../../src/story/gate.js');
const A = await import('../../src/story/assets.js');
const { SETS, SIL } = await import('../../src/story/sets.js');
const flow = await import('../../src/run/flow.js');
const { applyRunCmd, pendingSplit } = await import('../../src/run/commands.js');
const { ACTS } = await import('../../src/run/acts.js');
const { eventById, EVENTS } = await import('../../src/run/events.js');
const { EVENTS_2 } = await import('../../src/run/events_act2.js');
const { runSum } = await import('../../src/net/protocol.js');
const core = await import('../../src/core/index.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let fails = 0, passes = 0;
const check = (name, ok, info) => { if (ok) passes++; else { fails++; console.log('FAIL ' + name, info === undefined ? '' : JSON.stringify(info).slice(0, 300)); } return !!ok; };
if (process.env.SELFCHECK) check('SELFCHECK：故意失败一条', false);

/* ================= 资源映射 ================= */
for (const k of A.BAKED) check(`烘焙立绘存在 assets/story/${k}.webp`, fs.existsSync(path.join(ROOT, 'assets', 'story', k + '.webp')));
for (const [ch, F] of Object.entries(A.CHAR_FACES)) {
  for (const [face, file] of Object.entries(F)) check(`表情映射 ${ch}.${face} → 已烘焙`, A.BAKED.includes(file), file);
  check(`${ch} 缺省表情有映射`, !!F[A.CHAR_DEFAULT_FACE[ch]]);
  check(`${ch} 是 core 的角色`, !!core.CHARACTERS[ch]);
}
for (const [k, n] of Object.entries(A.NPC)) {
  if (n.img) check(`NPC ${k} 立绘已烘焙`, A.BAKED.includes(n.img), n.img);
  if (n.faces) for (const [f, file] of Object.entries(n.faces)) check(`NPC ${k} 表情 ${f} 已烘焙`, A.BAKED.includes(file), file);
  if (n.sil && n.sil !== 'voice') check(`NPC ${k} 剪影形存在`, !!SIL[n.sil], n.sil);
  check(`NPC ${k} 有名字或是旁白`, !!n.name || k === 'narr' || k === 'boss');
}
for (const [k, a] of Object.entries(A.ART)) {
  check(`插画 ${k} 的程序舞台存在`, !!SETS[a.set], a.set);
  if (a.src) { const f = decodeURIComponent(new URL(a.src).pathname).replace(/^\/([A-Za-z]:)/, '$1'); check(`插画 ${k} 的图存在`, fs.existsSync(f), f); }
}
for (const k of Object.keys(SETS)) { const svg = SETS[k](); check(`舞台 ${k} 无 NaN / undefined`, !/NaN|undefined/.test(svg)); }
check('立绘框与烘焙工具一致', /ax: 200, ay: 170, K: 90/.test(fs.readFileSync(path.join(ROOT, 'tools', 'story_bake.mjs'), 'utf8')) && A.FRAME.eyeY === 170 && A.FRAME.K === 90);

/* ================= 剧本数据完整性 ================= */
const CHARS = Object.keys(A.CHAR_FACES);
const speakerOk = (s) => CHARS.includes(s) || !!A.NPC[s] || ['@1P', '@2P', '@stay', '@go'].includes(s);
const bossIdsOf = (act) => {
  if (ACTS[act]) return ACTS[act].pools.boss.slice();
  return Object.keys(core.ENCOUNTERS).filter((id) => (core.ENCOUNTERS[id].act || 1) === act && /^boss/.test(core.ENCOUNTERS[id].pool || ''));
};
const NEED = { 1: ['open', 'shop', 'chest', 'camp', 'bossPre', 'bossPost', 'worm'], 2: ['land', 'shop', 'chest', 'camp', 'bossPre', 'bossPost', 'worm'], 3: ['land', 'shop', 'chest', 'camp', 'bossPre', 'bossPost', 'worm'], 4: ['land', 'camp1', 'shop', 'guard', 'camp', 'bossPre', 'bossPost', 'end'] };
const KEY_BEATS = ['open', 'land', 'bossPre', 'bossPost', 'worm', 'end', 'chest', 'camp', 'guard'];
let lines = 0, pairSegs = 0, chars = 0;
const allBeats = [];
for (const act of [1, 2, 3, 4]) {
  const D = STORY[act];
  check(`第 ${act} 幕剧本存在`, !!(D && D.beats));
  for (const k of NEED[act]) check(`第 ${act} 幕有 ${k}`, !!D.beats[k]);
  for (const [k, b] of Object.entries(D.beats)) allBeats.push({ act, kind: k, id: `a${act}.${k}`, beat: b });
  for (const [name, b] of Object.entries(D.events || {})) allBeats.push({ act, kind: 'ev', id: 'ev:' + name, name, beat: b });
  // 首领：B(...) 覆盖本幕全部首领（含 default），每位首领开场有一句"首领说的话"
  const ids = bossIdsOf(act);
  if (act <= 3) {
    check(`第 ${act} 幕首领池非空`, ids.length >= 3, ids);
    for (const kind of ['bossPre', 'bossPost']) {
      const b = D.beats[kind];
      let map = null;
      S.walkSteps(b.steps, (it) => { if (it.boss && !map) map = it.boss; });
      check(`第 ${act} 幕 ${kind} 按首领分支`, !!map);
      if (map) for (const id of ids.concat(['default'])) check(`第 ${act} 幕 ${kind} 有首领 ${id} 的分支`, Array.isArray(map[id]) && map[id].length > 0, Object.keys(map));
      if (map && kind === 'bossPre') for (const id of ids) {
        const first = (map[id] || []).find((it) => it && it.s);
        const sp = first && first.s;
        check(`第 ${act} 幕首领 ${id} 有开场白（首领 / 守门人开口）`, !!sp && (sp === 'boss' || !!(A.NPC[sp] && (A.NPC[sp].boss || sp === 'hawk'))), first);
      }
    }
  }
}
// 事件名对得上（第一、二幕的事件已进 events.js；第三幕事件表还没落地时只提示）
const evNames = new Set(EVENTS.concat(EVENTS_2).map((e) => e.name));
for (const b of allBeats.filter((x) => x.kind === 'ev')) {
  if (b.act <= 2) check(`事件剧情「${b.name}」对得上事件表`, evNames.has(b.name), b.name);
  else if (!evNames.has(b.name)) console.log(`WARN 第 ${b.act} 幕事件「${b.name}」还不在事件表（多幕框架岗落地后自动生效）`);
}
for (const B of allBeats) {
  const tag = B.id;
  const choiceIds = new Set();
  S.walkSteps(B.beat.steps, (it, p) => {
    if (it.pair) {
      pairSegs++;
      for (const pk of S.PAIRS) check(`${tag} 组合分支 ${pk}（${p.join('.')}）`, Array.isArray(it.pair[pk]) && it.pair[pk].length > 0, Object.keys(it.pair));
      for (const k of Object.keys(it.pair)) check(`${tag} 组合键合法 ${k}`, S.PAIRS.includes(k) || k === 'any', k);
      // 组合分支里说话的主角必须是这一对里的人
      for (const pk of S.PAIRS) S.walkSteps(it.pair[pk], (x) => { if (x.s && CHARS.includes(x.s)) check(`${tag} ${pk} 分支里说话的 ${x.s} 在这一对里`, pk.split('+').includes(x.s), x.t); });
    }
    if (typeof it.t === 'string' && it.s) {
      lines++; chars += it.t.length;
      check(`${tag} 说话人合法 ${it.s}`, speakerOk(it.s), it.s);
      if (it.e) check(`${tag} 表情合法 ${it.s}.${it.e}`, CHARS.includes(it.s) ? !!A.CHAR_FACES[it.s][it.e] : ['@1P', '@2P', '@stay', '@go'].includes(it.s) || !!(A.NPC[it.s] && A.NPC[it.s].faces && A.NPC[it.s].faces[it.e]), it);
      check(`${tag} 台词不超过 64 字（对话框 2–3 行）`, it.t.length <= 64, it.t);
      check(`${tag} 台词非空`, it.t.trim().length > 0);
    }
    if (it.cut !== undefined) check(`${tag} 插画键存在 ${it.cut}`, !!A.ART[it.cut], it.cut);
    if (it.set !== undefined && typeof it.set === 'string') check(`${tag} 舞台键存在 ${it.set}`, !!SETS[it.set], it.set);
    if (it.in) check(`${tag} 进场的人合法`, speakerOk(it.in));
    if (it.choice) { check(`${tag} 选择支 id 不重复 ${it.choice}`, !choiceIds.has(it.choice)); choiceIds.add(it.choice); check(`${tag} 选择支至少 2 项、键不重复`, it.opts.length >= 2 && new Set(it.opts.map((o) => o.k)).size === it.opts.length); }
    if (it.when) check(`${tag} 条件类型合法`, ['pick', 'flag', 'ending', 'pair', 'has', 'met', 'ev', 'actBoss'].some((k) => it.when[k] != null), it.when);
  });
  check(`${tag} 有标题与地点`, !!B.beat.title && !!B.beat.where);
  check(`${tag} 缺省舞台存在`, !!SETS[B.beat.set], B.beat.set);
}
// pick 条件引用的选择支存在
const allChoices = new Set();
for (const B of allBeats) S.walkSteps(B.beat.steps, (it) => { if (it.choice) allChoices.add(B.id + '#' + it.choice); });
for (const B of allBeats) S.walkSteps(B.beat.steps, (it) => { if (it.when && it.when.pick) check(`${B.id} 引用的选择支存在 ${it.when.pick}`, allChoices.has(it.when.pick.includes('#') ? it.when.pick : B.id + '#' + it.when.pick), it.when.pick); });

/* 每段 × 三种组合 × 各首领 × 完整 / 精简 × 各结局：都能走完，文本里没有残留占位符 */
const NAME = { lutia: '露缇亚', gunner: '菲尔', nova: '诺瓦', rin: '凛' };
const SEATS = [['lutia', 'gunner'], ['gunner', 'lutia'], ['lutia', 'nova'], ['nova', 'gunner'], ['gunner', 'rin'], ['rin', 'gunner']];
let walks = 0;
for (const B of allBeats) {
  const bosses = B.kind === 'guard' ? ['loomGuard', 'tide', 'shuttle', 'X'] : bossIdsOf(B.act).concat(['X']);
  const ends = G.beatHasEnding(B.beat) ? [{ end: 'home', stay: null }, { end: 'stay', stay: null }, { end: 'pact', stay: 'p1' }, { end: 'pact', stay: 'p2' }] : [null];
  for (const [c1, c2] of SEATS) for (const boss of bosses) for (const mode of ['full', 'brief']) for (const ending of ends) {
    const ctx = { chars: { p1: c1, p2: c2 }, names: { p1: NAME[c1], p2: NAME[c2] }, boss, bossName: '守门者', picks: {}, flags: {}, met: ['soren'], evUsed: [], actBosses: { 3: 'B3c' }, ending, mode, beat: B.id };
    const sm = S.createScript(B.beat.steps, ctx);
    let n, shown = 0, bad = null, g = 0;
    for (; g < 500; g++) {
      n = sm.next();
      if (n.type === 'end') break;
      if (n.type === 'choice') { sm.choose(n.opts[g % n.opts.length].k, n); continue; }
      if (n.type === 'ending') { bad = bad || 'ending 等投票（上下文已给结局，不该停）'; break; }
      shown++;
      const txt = n.t || n.cap || '';
      if (/[{}]|undefined|NaN/.test(txt)) bad = bad || txt;
      if (n.type === 'line' && n.who !== 'narr' && n.who !== 'boss' && !A.speakerName(n.who, '守门者')) bad = bad || '说话人没有名字 ' + n.who;
      if (n.type === 'line' && CHARS.includes(n.who)) { if (n.who !== c1 && n.who !== c2) bad = bad || `不在这一对里的 ${n.who} 说话了`; if (n.e && !A.CHAR_FACES[n.who][n.e]) bad = bad || '表情 ' + n.e; }
    }
    walks++;
    if (bad || g >= 500 || n.type !== 'end') check(`${B.id} ${c1}+${c2} ${boss} ${mode}${ending ? ' ' + ending.end + (ending.stay || '') : ''} 走完`, false, bad || n);
    else passes++;
    if (mode === 'full') check(`${B.id} 完整档有内容`, shown > 0);
  }
  if (KEY_BEATS.includes(B.kind)) { let key = 0; S.walkSteps(B.beat.steps, (it) => { if (it.k || it.title !== undefined) key++; }); check(`${B.id} 精简档也有关键句`, key > 0); }
}

/* ================= 脚本状态机 ================= */
{
  const steps = [S.T('标题'), S.L('lutia', '甲'), S.K('gunner', '乙', 'smug'), S.C('c', '选', [{ k: 'a', t: 'A', then: [S.L('lutia', 'A 分支')] }, { k: 'b', t: 'B', then: [S.L('gunner', 'B 分支')] }]), S.W({ pick: 'c', is: 'b' }, [S.K('lutia', '记得选了 B')]), S.END(), S.W({ ending: 'pact' }, [S.K('@stay', '{stay}留下'), S.K('@go', '{go}回去')]), S.N('完')];
  const mk = (mode, picks, ending) => S.createScript(steps, { chars: { p1: 'lutia', p2: 'gunner' }, names: { p1: '露', p2: '菲' }, picks: picks || {}, mode, beat: 'x', ending: ending || null });
  let sm = mk('full');
  check('状态机：标题', sm.next().type === 'title');
  check('状态机：台词', sm.next().t === '甲');
  const n2 = sm.next();
  check('状态机：关键句带 key、表情', n2.key && n2.e === 'smug');
  const c = sm.next();
  check('状态机：选择支等待', c.type === 'choice' && c.key === 'x#c' && sm.next() === c);
  sm.choose('b');
  check('状态机：走 B 分支', sm.next().t === 'B 分支');
  check('状态机：条件读到本段刚定的选择', sm.next().t === '记得选了 B');
  const e = sm.next();
  check('状态机：结局投票等待', e.type === 'ending' && sm.next() === e);
  sm.resolveEnding({ end: 'pact', stay: 'p2' });
  const s1 = sm.next(), s2 = sm.next();
  check('状态机：约定结局 @stay / @go 按留下的人', s1.who === 'gunner' && s1.t === '菲留下' && s2.who === 'lutia' && s2.t === '露回去', [s1, s2]);
  check('状态机：旁白与结束', sm.next().who === 'narr' && sm.next().type === 'end' && sm.done);
  check('状态机：回看记录', sm.log.length >= 5 && sm.log[0].t === '甲');
  sm = mk('brief');
  check('精简档：先给标题', sm.next().type === 'title');
  check('精简档：跳过非关键句', sm.next().t === '乙');
  sm = mk('full', { 'x#c': 'a' });
  sm.next(); sm.next(); sm.next();
  check('已定的选择支直接走分支（读档 / 联机迟到）', sm.next().t === 'A 分支');
  sm = mk('full');
  const sk = sm.skipAll();
  check('整段跳过停在结局投票', sk.type === 'ending');
  sm = mk('full', {}, { end: 'home' });
  check('结局已定时跳过一路到底', sm.skipAll().type === 'end');
  check('精简档空段', S.beatEmpty([S.L('lutia', '非关键')], { chars: { p1: 'lutia', p2: 'gunner' }, mode: 'brief', beat: 'y' }) === true && S.beatEmpty([S.K('lutia', '关键')], { chars: { p1: 'lutia', p2: 'gunner' }, mode: 'brief', beat: 'y' }) === false);
  check('组合键与座位无关', S.pairKey('gunner', 'lutia') === 'lutia+gunner' && S.pairKey('nova', 'gunner') === 'gunner+nova' && S.pairKey('lutia', 'nova') === 'lutia+nova');
}

/* ================= 剧情门 ================= */
{
  const bare = flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single');
  check('测试钩子造的局没有剧情', !bare.story && G.storyAt(bare) === null);
  const run = G.initStory(flow.newRun(3, { p1: 'lutia', p2: 'gunner' }, 'single'));
  check('开局门 = a1.open（坠毁的星舟之前）', (G.storyAt(run) || {}).id === 'a1.open' && run.step.t === 'box');
  check('看过之前 box 指令照常可用（门只在界面层）', applyRunCmd(run, { t: 'boxGive', pid: 'p1', who: 'p1', i: 0 }).ok);
  check('storyDone 记看过', applyRunCmd(run, { t: 'storyDone', pid: 'p1', id: 'a1.open' }).ok && G.storyAt(run) === null && run.story.seen.includes('a1.open'));
  check('id 不对的 storyDone 被拒', !applyRunCmd(run, { t: 'storyDone', pid: 'p1', id: 'a1.open' }).ok);
  const at = (step, extra) => { const r = JSON.parse(JSON.stringify(run)); r.step = step; Object.assign(r, extra || {}); return G.gateId(r); };
  check('门：第一家店', at({ t: 'shop' }) === 'a1.shop');
  check('门：宝箱', at({ t: 'chest', locks: {} }) === 'a1.chest');
  check('门：门前营地（fire）', at({ t: 'camp', fire: true }) === 'a1.camp' && at({ t: 'camp', fire: false }) === null);
  check('门：首领战前', at({ t: 'battle', kind: 'boss', enc: 'B1' }) === 'a1.bossPre' && at({ t: 'battle', kind: 'fight', enc: 'E1' }) === null);
  check('门：首领战后（奖励后面还有碎片）', at({ t: 'reward', cols: {} }, { steps: [{ t: 'box' }, { t: 'frag' }, { t: 'worm' }] }) === 'a1.bossPost' && at({ t: 'reward', cols: {} }, { steps: [] }) === null);
  check('门：虫洞', at({ t: 'worm' }) === 'a1.worm');
  check('门：着陆', at({ t: 'box', landing: 2 }, { act: 2 }) === 'a2.land');
  check('门：终幕虫洞 = 结局', at({ t: 'worm' }, { act: 4 }) === 'a4.end');
  check('门：终幕通关结算 = 结局', at({ t: 'result' }, { act: 4, result: { win: true } }) === 'a4.end' && at({ t: 'result' }, { act: 4, result: { win: false } }) === null);
  check('门：终幕守关（不在 B 上）', at({ t: 'battle', kind: 'elite', enc: 'L1' }, { act: 4, pos: '3,0' }) === 'a4.guard' && at({ t: 'battle', kind: 'boss', enc: 'B1' }, { act: 4, pos: 'B' }) === 'a4.bossPre');
  check('门：事件', at({ t: 'event', ev: 10, phase: 'choose' }) === 'ev.10' && at({ t: 'event', ev: 10, phase: 'done' }) === null);
  const r2 = JSON.parse(JSON.stringify(run)); r2.step = flow.mkEvent(eventById(10));
  check('事件剧情：迷路的牧风人孩子', (G.storyAt(r2) || {}).id === 'ev.10');
  r2.step = flow.mkEvent(eventById(2));
  check('没有剧情的事件不开门', G.storyAt(r2) === null);
  // 着陆：真走 nextAct
  const r3 = JSON.parse(JSON.stringify(run)); flow.nextAct(r3);
  check('nextAct 后第二幕着陆有剧情', (G.storyAt(r3) || {}).id === 'a2.land', r3.step && r3.step.t);
  check('首领名 / 首领分支跟着本幕抽到的首领', G.bossOf(r3, 'a2.bossPre') === r3.bossId);
  check('终幕守关按名字认（id 未定时）', G.guardKey('不存在') === '不存在');
  check('结局判定', G.endingOf({ p1: 'home', p2: 'home' }).end === 'home' && G.endingOf({ p1: 'stay', p2: 'stay' }).end === 'stay' && G.endingOf({ p1: 'stay', p2: 'home' }).stay === 'p1' && G.endingOf({ p1: 'home', p2: null }) === null);
}

/* ================= 剧情指令：单人 ================= */
{
  const run = G.initStory(flow.newRun(4, { p1: 'lutia', p2: 'nova' }, 'single'));
  check('单人：选择支直接定', applyRunCmd(run, { t: 'storyVote', pid: 'p1', id: 'a1.open', c: 'first', k: 'disk' }).ok && run.story.picks['a1.open#first'] === 'disk');
  check('单人：不认识的选项被拒', !applyRunCmd(run, { t: 'storyVote', pid: 'p1', id: 'a1.open', c: 'first', k: 'zzz' }).ok);
  check('单人：不认识的选择支被拒', !applyRunCmd(run, { t: 'storyVote', pid: 'p1', id: 'a1.open', c: 'nope', k: 'disk' }).ok);
  check('单人：没有结局投票的段落不收 storyEnd', !applyRunCmd(run, { t: 'storyEnd', pid: 'p1', who: 'p1', k: 'home' }).ok);
  check('单人：不需要主机代跳', !applyRunCmd(run, { t: 'storyForce', pid: 'p1', id: 'a1.open' }).ok);
  applyRunCmd(run, { t: 'storyDone', pid: 'p1', id: 'a1.open' });
  // 结局段：先投票才能看完
  const e = JSON.parse(JSON.stringify(run)); e.act = 4; e.step = { t: 'worm' };
  check('结局门', (G.storyAt(e) || {}).id === 'a4.end');
  check('结局：没投票不能看完', !applyRunCmd(e, { t: 'storyDone', pid: 'p1', id: 'a4.end' }).ok);
  check('结局：1P 投留下', applyRunCmd(e, { t: 'storyEnd', pid: 'p1', who: 'p1', k: 'stay' }).ok && !e.story.ending);
  check('结局：2P 投回家 → 约定（1P 留下）', applyRunCmd(e, { t: 'storyEnd', pid: 'p1', who: 'p2', k: 'home' }).ok && e.story.ending && e.story.ending.end === 'pact' && e.story.ending.stay === 'p1');
  check('结局：定了就不能改', !applyRunCmd(e, { t: 'storyEnd', pid: 'p1', who: 'p2', k: 'stay' }).ok);
  check('结局：投完能看完', applyRunCmd(e, { t: 'storyDone', pid: 'p1', id: 'a4.end' }).ok && G.storyAt(e) === null);
  check('剧情状态 JSON 往返', JSON.stringify(JSON.parse(JSON.stringify(e))) === JSON.stringify(e));
}

/* ================= 剧情指令：局域网（主机按座位校验） ================= */
{
  const mk = () => G.initStory(flow.newRun(9, { p1: 'gunner', p2: 'nova' }, 'net'));
  const h = mk(), c = JSON.parse(JSON.stringify(h));
  const both = (cmd, by) => { const a = applyRunCmd(h, cmd, null, { by }); const b = applyRunCmd(c, cmd, null, {}); return a.ok === b.ok ? a : { ok: false, reason: '两端结果不同' }; };
  check('联机：开局门', (G.storyAt(h) || {}).id === 'a1.open');
  check('联机：1P 看完 → 还没算看过（等 2P）', both({ t: 'storyDone', pid: 'p1', id: 'a1.open' }, 'p1').ok && G.storyAt(h) !== null && h.story.bar.p1 === true);
  check('联机：不能替搭档点看完', !applyRunCmd(h, { t: 'storyDone', pid: 'p1', id: 'a1.open' }, null, { by: 'p2' }).ok);
  check('联机：2P 不能代跳', !applyRunCmd(h, { t: 'storyForce', pid: 'p2', id: 'a1.open' }, null, { by: 'p2' }).ok);
  check('联机：2P 已看完前 1P 投票（2P 没投）→ 搭档还在看，记为一票', both({ t: 'storyVote', pid: 'p2', id: 'a1.open', c: 'first', k: 'salvage' }, 'p2').ok);
  // 1P 已看完、没投；2P 投了 → 跟 2P
  check('联机：搭档已看完没投 = 跟投票的人', h.story.picks['a1.open#first'] === 'salvage', h.story);
  check('联机：2P 看完 → 两人都看完才算看过', both({ t: 'storyDone', pid: 'p2', id: 'a1.open' }, 'p2').ok && G.storyAt(h) === null && h.story.seen.includes('a1.open'));
  check('联机：两端校验和一致', runSum(h) === runSum(c));
  // 分歧 → 星盘
  const h2 = mk(), c2 = JSON.parse(JSON.stringify(h2));
  const both2 = (cmd, by) => { const a = applyRunCmd(h2, cmd, null, { by }); applyRunCmd(c2, cmd, null, {}); return a; };
  both2({ t: 'storyVote', pid: 'p1', id: 'a1.open', c: 'first', k: 'salvage' }, 'p1');
  both2({ t: 'storyVote', pid: 'p2', id: 'a1.open', c: 'first', k: 'disk' }, 'p2');
  check('联机：两票不同 → 分歧待裁决', pendingSplit(h2) === 'story' && h2.story.split === 'a1.open#first');
  check('联机：只有主机能发星盘裁决', !applyRunCmd(h2, { t: 'storyWheel', pid: 'p1' }, null, { by: 'p1' }).ok);
  check('联机：星盘裁决', both2({ t: 'storyWheel', pid: 'host' }, 'host').ok && ['salvage', 'disk'].includes(h2.story.picks['a1.open#first']) && pendingSplit(h2) === null);
  check('联机：裁决后两端一致', runSum(h2) === runSum(c2));
  check('联机：主机代跳', both2({ t: 'storyForce', pid: 'p1', id: 'a1.open' }, 'p1').ok && G.storyAt(h2) === null);
  // 两票一致
  const h3 = mk();
  applyRunCmd(h3, { t: 'storyVote', pid: 'p1', id: 'a1.open', c: 'first', k: 'disk' }, null, { by: 'p1' });
  applyRunCmd(h3, { t: 'storyVote', pid: 'p2', id: 'a1.open', c: 'first', k: 'disk' }, null, { by: 'p2' });
  check('联机：两票一致直接定', h3.story.picks['a1.open#first'] === 'disk' && !h3.story.split);
  // 结局：各投自己
  const h4 = mk(); h4.act = 4; h4.step = { t: 'worm' };
  check('联机：不能替搭档投结局', !applyRunCmd(h4, { t: 'storyEnd', pid: 'p1', who: 'p2', k: 'home' }, null, { by: 'p1' }).ok);
  check('联机：结局一人一票', applyRunCmd(h4, { t: 'storyEnd', pid: 'p1', who: 'p1', k: 'home' }, null, { by: 'p1' }).ok && applyRunCmd(h4, { t: 'storyEnd', pid: 'p1', who: 'p1', k: 'stay' }, null, { by: 'p1' }).ok && !h4.story.ending);
  check('联机：结局两票齐了才定（双股）', applyRunCmd(h4, { t: 'storyEnd', pid: 'p2', who: 'p2', k: 'stay' }, null, { by: 'p2' }).ok && h4.story.ending.end === 'stay');
  check('联机：结局不能代跳之前…已投完可以代跳', applyRunCmd(h4, { t: 'storyForce', pid: 'p1', id: 'a4.end' }, null, { by: 'p1' }).ok);
}

console.log(`剧本：${allBeats.length} 段，${lines} 句台词（约 ${chars} 字），组合分支 ${pairSegs} 处，走完 ${walks} 种组合 × 首领 × 档位 × 结局`);
console.log(`${fails ? 'FAIL' : 'PASS'} test_story：${passes} 项通过，${fails} 项失败`);
process.exit(fails ? 1 : 0);
