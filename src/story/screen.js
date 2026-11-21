/* 剧情演出 · 接进局内外壳（src/run/ui/app.js）：
 *   A.story = attachStory(A)：preRender()（单人：跳过 / 精简档自动看完）、sync(界面名)（建 / 拆播放器）、active()、info()
 *   STORY_SCREEN：界面名 'story'（app.screenName() 在有剧情门时返回它）；render 只画底（page 场景 + 兜底渐变），播放器是 #rn-stage 里的常驻层，
 *   不随整屏重写被冲掉；按钮走 app 的事件委托（act），键盘走 key / esc。
 * 测试钩子 window.__story = { active() → null | { id, kind, page, pages, waiting, done } }（只读，不推进）。 */
import { storyAt, storyCtx, beatHasEnding } from './gate.js';
import { beatEmpty } from './script.js';
import { createPlayer } from './player.js';
import { getStoryMode } from './settings.js';
import { applyRunCmd } from '../run/commands.js';
import * as flow from '../run/flow.js';

export function attachStory(A) {
  let player = null;
  const isNet = () => !!(A.net && A.net.active && A.net.active() && A.run && A.run.mode === 'net');
  const me = () => (isNet() ? A.net.pid : null);
  const names = () => ({ p1: flow.nameOf(A.run, 'p1'), p2: flow.nameOf(A.run, 'p2') });

  /** 这一段要不要自动算看完：跳过档；或精简档里没有关键句（结局投票除外：那是两人的决定）。 */
  function autoDone(g) {
    const mode = getStoryMode();
    if (beatHasEnding(g.beat) && !(A.run.story && A.run.story.ending)) return false;
    if (mode === 'skip') return true;
    if (mode === 'brief') return beatEmpty(g.beat.steps, storyCtx(A.run, g, 'brief', names()));
    return false;
  }
  const S = {
    get player() { return player; },
    gate() { return A.run ? storyAt(A.run) : null; },
    /** 有没有剧情门挡在当前步骤前面（app.screenName 用）。 */
    active() { return !!S.gate(); },
    /** 渲染前（单人）：跳过 / 精简档里可以直接看完的段落，当场执行 storyDone，不出剧情界面。
     *  局域网不在这里发（指令要走主机）：播放器以 skip 档开演，自己立刻 storyDone，然后显示"等搭档"。 */
    preRender() {
      if (isNet()) return;
      for (let g = 0; g < 8 && A.run; g++) {
        const gt = storyAt(A.run);
        if (!gt || !autoDone(gt)) return;
        const r = applyRunCmd(A.run, { t: 'storyDone', pid: 'p1', id: gt.id }, A);
        if (!r.ok) return;
      }
    },
    /** 每次重绘：界面是 story 就保证播放器在（同一段不重建），否则拆掉。 */
    sync(name) {
      const g = name === 'story' ? S.gate() : null;
      if (!g) { if (player) { player.destroy(); player = null; } return; }
      if (player && (player.id !== g.id || player.runRef !== A.run)) { player.destroy(); player = null; }   // 换了段落或换了一局（读档 / 新开局）都重建
      if (!player) {
        const mode = getStoryMode();
        player = createPlayer({
          doc: A.doc, host: A.stage, gate: g, ctx: storyCtx(A.run, g, mode, names()), names: names(),
          run: () => A.run, net: { on: isNet(), me: me(), host: isNet() && A.net.role === 'host' },
          cmd: (c) => A.cmd(c),
        });
        player.runRef = A.run;
        const B = A.run.story && A.run.story.bar, already = isNet() && B && B.id === g.id && B[me()];   // 局域网：刷新页面前已经看完了 → 直接回到"等搭档"
        player.start(mode === 'skip' || already || autoDone(g) ? 'skip' : mode);
      }
      player.sync(A.run);
    },
    /** 测试 / 调试：当前播放器的状态。 */
    info() { return player ? player.info() : null; },
  };
  const win = A.doc.defaultView;
  win.__story = { active: () => (player ? player.info() : null), mode: () => getStoryMode() };
  return S;
}

/** 界面模块 'story'（注册进 src/run/ui/screens/index.js）。 */
export const STORY_SCREEN = {
  scene: 'page',
  sceneParams: (A) => ({ act: (A.run && A.run.act) || 1 }),
  render() { return '<div class="rn-pagebg"></div><div class="st-veil"></div>'; },
  key(A, e) { const p = A.story && A.story.player; if (p) p.key(e); else if (e.key === 'Tab') e.preventDefault(); },
  esc(A, e) { const p = A.story && A.story.player; if (p) p.key(e); },
  act: {
    storyNext(A) { const p = A.story && A.story.player; if (p) p.act('storyNext'); },
    storySkip(A) { const p = A.story && A.story.player; if (p) p.act('storySkip'); },
    storyLog(A) { const p = A.story && A.story.player; if (p) p.act('storyLog'); },
    storyLogPg(A, arg) { const p = A.story && A.story.player; if (p) p.act('storyLogPg', arg); },
    storyFast(A) { const p = A.story && A.story.player; if (p) p.act('storyFast'); },
    storyOpt(A, arg) { const p = A.story && A.story.player; if (p) p.act('storyOpt', arg); },
    storyEnd(A, arg) { const p = A.story && A.story.player; if (p) p.act('storyEnd', arg); },
    storyForce(A) { const p = A.story && A.story.player; if (p) p.act('storyForce'); },
  },
};
