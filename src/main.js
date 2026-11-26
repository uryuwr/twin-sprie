/* 入口 · 主流程（第一幕闭环）+ 战斗
 * 启动：样式 → 战斗控制器（stage → hud → cards → fx，挂载但不开战）→ 局内界面外壳（主菜单起）→ window.__ready = true。
 * 开发调试入口（只在 import.meta.env.DEV）：?enc=<遭遇 id> 直接进一场战斗（原战斗原型的口径，契约 §11）：
 *   &seed=<整数，缺省随机> &speed=<演出倍率，0 = 跳过演出> &deck=S0 &fx=0；开局 / 重开后把 enc、seed 写回地址栏。构建产物里没有这个入口。
 * 测试约定：window.__errors 在 index.html 的内联脚本里最先建好；启动失败置 window.__fatal；
 *   window.__ts = 战斗控制器的测试接口；window.__run = 局内测试接口（state / screen / app，见文末）。 */
import './battle/styles.js';
import './run/ui/run.css';
import './run/ui/starmap.css';
import './run/ui/pages.css';     // 选角与局内页（page 场景底、胸像、选角卡、头像徽章）
import './run/ui/codex.css';     // 星录（角色信息与卡牌图鉴）
import './run/ui/skins.css';     // 星绘卡面（局外收藏）：奖励页获得演出、星录卡面收藏、行囊开关（2026-11-22）
import './run/ui/meta.css';      // 归途星图四页签、选角页进阶选择、星盘配色（局外成长岗 2026-11-21）
import './run/ui/pages_v2.css';  // 页面重画 v2：模式 / 联机 / 宝箱 / 碎片 / 虫洞 / 结算 / 分头行动 / 选牌器 / 事件选项 / 设置·画质（UI 美术 2026-11-21）
import * as core from './core/index.js';
import { createController, createLocalChannel } from './battle/controller.js';
import { createMuxChannel } from './net/battle_channel.js';
import { createNet } from './net/app_net.js';
import './net/net.css';
import './story/story.css';   // 剧情演出（src/story：对话框、程序舞台、过场插画页、选择支、结局投票）
import { attachStory } from './story/screen.js';
import { createStage } from './battle/stage/index.js';
import { createHud } from './battle/hud/index.js';
import { createCards } from './battle/cards/index.js';
import { createFx } from './battle/fx/index.js';
import { createCutinView } from './render/cutin/index.js';   // 切入演出（双人卡 / 稀有卡 / 合体技 / 首领登场）
import { createConstView } from './battle/constellation/index.js';   // 首领星位盘 + 合体技按钮（星座与合体技岗 2026-11-21）
import { createItemView } from './battle/items/index.js';   // 星露（v1.8，局内 UI 岗 2026-11-22）：战斗里选目标 / 投给搭档的提示
import { createSheathView } from './battle/sheath/index.js';   // 凛 · 霜剑鞘视图
import { cutinUrl } from './render/cutin/assets.js';
import { createBattleBridge } from './run/battle_bridge.js';
import { createRunApp } from './run/ui/app.js';
import { SCREENS } from './run/ui/screens/index.js';
import * as flow from './run/flow.js';
import * as audio from './audio/index.js';
import { createAudioView } from './audio/battle_view.js';
import { createRunAudio } from './audio/run_audio.js';
import { createMusic } from './audio/music_director.js';   // 程序配乐（预渲染循环，按界面 / 战斗局势选曲）
import { applyCosmetic } from './menu/meta_screen.js';     // 局外外观（星盘配色）
import { loadFonts } from './ui/fonts/load.js';
import './tutorial/tutorial.css';
import { createTutorView } from './tutorial/battle_view.js';   // 新手教学：战斗里的首次提示 / 首场引导 / 星魂现场教学
import { attachRunTutor } from './tutorial/run_tutor.js';       // 新手教学：地图 / 奖励 / 商店的首次提示
import * as tutorStore from './tutorial/store.js';
import './ui/session_guard.css';
import { attachSessionGuard, LIVE_KEY } from './ui/session_guard.js';   // 进度保护：全屏游玩、防误触刷新 / 关闭（玩法系统 · 防 SL v1 同批 2026-11-21）

if (!Array.isArray(window.__errors)) window.__errors = [];

/** 读 URL 参数并规范化（不认识的值退回默认，并在控制台说明）。 */
function readParams() {
  const q = new URLSearchParams(location.search);
  const out = {};
  const enc = q.get('enc');
  out.enc = enc && core.PROTO_ENCOUNTERS.includes(enc) ? enc : core.PROTO_ENCOUNTERS[0];
  if (enc && enc !== out.enc) console.warn('[main] ?enc=' + enc + ' 不在原型开放的遭遇里（' + core.PROTO_ENCOUNTERS.join(' ') + '），改用 ' + out.enc);
  const seed = q.get('seed');
  out.seed = seed != null && /^\d+$/.test(seed) ? Number(seed) >>> 0 : 1 + Math.floor(Math.random() * 99999);
  const sp = q.get('speed');
  out.speed = sp != null && Number.isFinite(Number(sp)) && Number(sp) >= 0 ? Number(sp) : 1;
  const deck = q.get('deck');
  if (deck && deck !== 'S0') console.warn('[main] ?deck=' + deck + '：游戏卡表里只有起始牌组 S0（S1 / S2 含模拟用的占位卡），改用 S0');
  out.decks = { p1: core.STARTER_DECK.p1.slice(), p2: core.STARTER_DECK.p2.slice() };
  // &sub=1:stalker_night,2:spore_violet：把遭遇的第 N 只换成同族亚种（敌人变体 v1；不是同族的忽略并提示）
  const sub = q.get('sub');
  if (sub) {
    const list = (core.ENCOUNTERS[out.enc] || {}).list || [], subs = {};
    for (const kv of sub.split(',')) {
      const [i, k] = kv.split(':');
      if (list[+i] && core.ENEMIES[k] && core.ENEMIES[k].base === list[+i][0]) subs[+i] = k;
      else console.warn('[main] ?sub=' + kv + '：不是 ' + out.enc + ' 第 ' + i + ' 只的亚种，忽略');
    }
    if (Object.keys(subs).length) out.subs = subs;
  }
  return out;
}

/** 当前一场写回地址栏（只改 enc / seed，其余参数原样保留）。 */
function syncUrl(cfg) {
  try {
    if (cfg && cfg.run) return;          // 局内战斗不改地址栏
    const q = new URLSearchParams(location.search);
    if (q.get('enc') === cfg.enc && q.get('seed') === String(cfg.seed)) return;
    q.set('enc', cfg.enc);
    q.set('seed', String(cfg.seed));
    history.replaceState(history.state, '', location.pathname + '?' + q.toString() + location.hash);
  } catch (e) { /* file:// 或沙箱里不能改地址栏：忽略（UI设计/坑.md #55） */ }
}

function fatal(e) {
  const msg = String((e && e.message) || e);
  window.__fatal = msg;
  window.__errors.push('启动失败: ' + msg);
  console.error(e);
  const app = document.getElementById('app');
  if (app) {
    const box = document.createElement('div');
    box.className = 'ts-fatal';
    box.textContent = '启动失败：' + msg;
    app.appendChild(box);
  }
}

/* 卡图：折隙背景给纹章兜底；程序卡面是 C v3（bake.js 主线程 / 空闲分片烘 webp）；人物卡图是离线 webp；凛是离线 C v3 webp。
 * 异步准备，好了才置 __ready（卡面在准备好之前显示靛色兜底，不阻塞界面）；最多等 4 秒。耗时见 window.__cardArt。 */
// 程序卡图首批（__ready 之前烘）：起始牌 + 当前存档里两人牌组用到的卡；其余空闲分片烘、用到时同步补（2026-11-24 起是 C v3，不再进 glyph Worker）
flow.loadMeta();   // 星绘卡面：启动时按局外进度同步卡面偏好（art/skins.js setSkinPrefs，在任何卡面建出来之前）
function artFirstIds() {
  // 2026-11-22：三人共有的起始牌按出牌人各有一张程序卡面——首批只烘存档里两人（没有存档时露缇亚 + 菲尔）的起始牌组与牌组，其余进 Worker
  let chars = ['lutia', 'gunner'];
  const s = new Set();
  try {
    const sv = flow.loadSave();
    if (sv && sv.chars) chars = [...new Set(Object.values(sv.chars).filter((k) => core.CHARACTERS[k]))];
    if (sv && sv.P) for (const p of Object.values(sv.P)) for (const c of (p && p.deck) || []) if (c && c.id) s.add(c.id);
  } catch (e) { /* 存档坏了就只烘起始牌 */ }
  for (const k of chars) for (const id of (core.CHARACTERS[k] && core.CHARACTERS[k].deck) || []) s.add(id);
  return { ids: [...s], chars };
}
const ARTF = artFirstIds();
const cardArt = Promise.all([import('./battle/cards/art/bake.js'), import('./battle/cards/art/assets.js')])
  .then(([b, a]) => b.prepareCardArt({ doc: document, RARITY: core.RARITY, CARDS: core.CARDS, figureUrl: a.figureUrl, priority: ARTF.ids, firstChars: ARTF.chars }))
  .catch((e) => { window.__errors.push('卡图准备失败: ' + ((e && e.message) || e)); });
// UI 视觉系统 v2：随包字体也在 __ready 之前到位（最多 3 秒，耗时见 window.__fonts），测试截图不拍到回退字体
const fontsReady = loadFonts(document);
/** 要不要自动接着上一局（刷新 / 被回收）：本标签页刚才在一局里（sessionStorage 在刷新和标签页回收后都还在；document.wasDiscarded 只用来区分来源，不单独作数）。 */
function autoResume(q) {
  const r = q.get('resume');
  const want = r === '1' ? true : r === '0' ? false : !navigator.webdriver;
  if (!want) return false;
  let live = false;
  try { live = sessionStorage.getItem(LIVE_KEY) === '1'; } catch (e) { live = false; }
  return live;
}
const whenCardArt = (fn) => { let done = false; const go = () => { if (!done) { done = true; fn(); } }; Promise.all([cardArt, fontsReady]).then(go, go); setTimeout(go, 4000); };

try {
  const q = new URLSearchParams(location.search);
  const P = readParams();
  // 声音（音频岗 2026-11-21）：首次用户交互时建 AudioContext + 分片预渲染；页面隐藏 / 省电时环境淡出、上下文挂起
  audio.arm(window);
  window.__audio = audio.testApi();
  createMusic(audio);   // window.__music；只订阅 audio 的 scene / battle / 状态事件
  applyCosmetic(document);
  let ctrlRef = null;
  const audioView = createAudioView({ audio, cards: core.CARDS, config: () => (ctrlRef ? ctrlRef.config() : null) });
  // 指令通道可切换（输入源可替换）：单人 = 热座 LocalChannel；局域网每场换成主机 / 客户端通道（src/net/battle_channel.js）
  const localCh = createLocalChannel(core);
  const mux = createMuxChannel(localCh);
  const cutinView = createCutinView({ urlOf: cutinUrl });   // 切入演出（视图模块；测试钩子 window.__cutin）
  const tutorView = createTutorView();                       // 新手教学（只读呈现状态；热座第一次倒下时经 services.hold 暂停讲星魂）
  const ctrl = createController({
    core,
    channel: mux,
    root: document.getElementById('app'),
    views: [createStage(), createHud(), createCards(), createFx(), createConstView(), createItemView(), createSheathView(), cutinView, tutorView, audioView],   // 契约 §6 / §8：stage → hud → cards → fx → cutin（切入演出，doc/twin-spire/art/切入演出方案_v1.md）→ tutor（新手提示）→ audio（只出声，不写 DOM）
    mode: 'hotseat',
    speed: P.speed,
  });
  ctrlRef = ctrl;
  ctrl.onStart(syncUrl);
  window.__ts = ctrl.testApi();
  // 新手教学测试钩子：battle() / run() = 当前气泡与已弹过的提示；store = 开关 / 记录 / 重置
  window.__tutor = { battle: () => tutorView.test(), run: () => null, store: tutorStore };
  // 保护区 / 首领演出开关测试钩子（合体技引导 v2 · Q3）：zones = 保护区（设计坐标），perf = 是否在首领演出中
  window.__tsGuard = () => { const g = ctrl.ctx && ctrl.ctx.services ? ctrl.ctx.services.guard : null; return g ? { zones: g.list() || [], perf: g.perfOn() } : null; };
  // 切入演出测试钩子：play(合成事件) 走与真实事件同一条路径（决定 → 拼 spec → 播放器）；stats / busy / skip / seek 供截图脚本用
  window.__cutin = { play: (ev) => cutinView.play(ev, ctrl.vm()), stats: () => JSON.parse(JSON.stringify(Object.assign({}, cutinView.stats, { player: cutinView.player ? cutinView.player.stats : null }))), busy: () => !!(cutinView.player && cutinView.player.busy()), skip: () => cutinView.player && cutinView.player.skip(), seek: (ms) => !!(cutinView.player && cutinView.player.seek(ms)) };

  if (import.meta.env.DEV && q.has('enc')) {   // 直接写在条件里：构建时整段（含调试面板的动态 import）被去掉
    // —— 开发调试：直接进一场战斗（原战斗原型）——
    // 调试模式：开发钮（换种子重开 / 下一场 / 切换遭遇）只在这里出现（UI 动效统一 §2.2 D；hud.css .ts-hud-devmode）
    document.getElementById('app').classList.add('ts-hud-devmode');
    // 2P 的名字从 CHARACTERS 取（与演员一致：1P 露缇亚、2P 菲尔 = 火枪少女），不再落到 core 的占位名"诺瓦"
    const DBG_CHARS = { p1: 'lutia', p2: 'gunner' };
    { const E = core.ENCOUNTERS[q.get('enc')]; audio.ambience('fold' + (E && E.act > 1 ? E.act : '')); }   // 本幕的折隙环境（音效补完 2026-11-21）
    ctrl.start({ enc: P.enc, seed: P.seed, decks: P.decks, chars: DBG_CHARS, names: { p1: core.CHARACTERS[DBG_CHARS.p1].name, p2: core.CHARACTERS[DBG_CHARS.p2].name }, subs: P.subs });
    whenCardArt(() => { window.__ready = true; audio.preload(); });   // 音效：页面就绪后空闲期预渲染（首次交互只 resume）   // 首个 update 已完成、卡图已准备（开局演出可能还在播：测试先 await __ts.idle()）
    import('./battle/debug.js')
      .then((m) => m.mountDebug(ctrl, core))
      .catch((e) => window.__errors.push('调试面板加载失败: ' + ((e && e.message) || e)));
  } else {
    // —— 正式入口：主菜单 → 选角 → 第一幕 ——
    ctrl.mount();
    const bridge = createBattleBridge(ctrl);
    bridge.park();
    const runAudio = createRunAudio();
    const A = createRunApp({ root: document.getElementById('app'), screens: SCREENS, battle: bridge, onEvent: runAudio });
    runAudio.attach(A);
    A.story = attachStory(A);   // 剧情演出：剧情门 / 播放器（测试钩子 window.__story）
    // 局域网联机（src/net）：A.net = 建房 / 加入 / 指令转发 / 联机进出战斗；?join=房间码 打开即进加入页并自动连接
    A.net = createNet({ A, bridge, ctrl, mux, local: localCh });
    A.tutor = attachRunTutor(A);
    window.__tutor.run = () => A.tutor.test();
    A.guard = attachSessionGuard({ A, win: window, q });   // window.__session
    const joinCode = q.get('join');
    // 刷新 / 标签页被浏览器回收后重新打开：这个标签页刚才在一局里（sessionStorage ts.runLive，app.js persist 维护）→ 按存档直接接着走（防 SL v1）。
    // 自动化环境（navigator.webdriver）缺省不接（老场景按"刷新回主菜单 → 继续旅程"写），?resume=1 打开、?resume=0 关。
    const resumeSv = !joinCode && autoResume(q) ? flow.loadSave() : null;
    if (joinCode) A.go('lobbyJoin', { addr: '', code: joinCode.toUpperCase().slice(0, 4), auto: true });
    else if (!resumeSv) A.render();
    window.__run = {
      app: A, flow,
      state: () => (A.run ? JSON.parse(JSON.stringify(A.run)) : null),
      screen: () => A.screenName(),
      /** 测试用：不经点击直接开一局（chars = {p1, p2} 角色键），停在开局物资。 */
      newRun: (chars, seed) => { A.startRun(flow.newRun(seed || 1, chars || { p1: 'lutia', p2: 'gunner' }, 'single')); return A.screenName(); },
      /** 测试用（开发 / 构建产物都可用）：开一局并直接进一场战斗（enc = core 遭遇 id，o.kind = fight / elite / boss，o.act = 第几幕 1–4）。 */
      quickBattle: (enc, o) => {
        o = o || {};
        const run = flow.newRun(o.seed || 1, o.chars || { p1: 'lutia', p2: 'gunner' }, 'single');
        if (o.act >= 1 && o.act <= 4) run.act = o.act | 0;   // 第几幕（色板 / 红线 / 遗物池按幕）：缺省第一幕
        run.steps = []; run.step = { t: 'battle', kind: o.kind || 'fight', enc: enc || 'E1', tag: '' };
        A.startRun(run);
        return A.screenName();
      },
      writes: () => A.writes,
      /** 局域网测试接口：会话状态（角色、座位、房间码、seq、对账失败次数）。 */
      net: () => (A.net && A.net.session ? { role: A.net.role, pid: A.net.pid, code: A.net.info.code, peer: A.net.peer, seq: A.net.session.S.seq, desyncs: A.net.desyncs, link: A.net.linkState, battle: !!A.net.battle, err: A.net.err, sum: A.net.sum() } : null),
    };
    whenCardArt(() => { if (resumeSv) A.startRun(resumeSv); window.__ready = true; audio.preload(); });   // 读档接着走放在卡图 / 字体就绪之后（战斗手牌直接用烘好的卡图）；音效：页面就绪后空闲期预渲染（首次交互只 resume）
  }
} catch (e) {
  fatal(e);
}
