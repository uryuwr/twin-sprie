/* 剧情演出 · 局内指令（并进 src/run/commands.js 的指令表 H；一处校验、一处执行，单人 / 局域网同一套）。
 * 只读 run 与剧情数据、只用 rngOf(run) 的分流随机（星盘裁决），不读本机设置（各端各看各的档，进度靠这些指令同步）。
 *
 *   storyDone  { pid, id }        看完 / 跳过了这一段（单人直接记看过；局域网是屏障：两人都点才记看过）
 *   storyForce { pid: 'p1', id }  局域网主机"替两人跳过"（主机 = 1P 座位）
 *   storyVote  { pid, id, c, k }  选择支投票（单人直接定；局域网两票一致即定，不一致 5 秒后主机发 storyWheel；搭档已看完没投 = 跟你）
 *   storyWheel { pid: 'host' }    分歧时星盘裁决（补偿与地图 / 事件共用 run.vb）
 *   storyEnd   { pid, who, k }    结局投票：k = 'home' | 'stay'，每人投自己（单人双控两栏都能点）；两票齐了定结局，之前可以改
 */
import { rngOf } from '../run/rng.js';
import { resolveVotes } from '../run/events.js';
import { storyAt, beatHasEnding, choiceKeys, endingOf } from './gate.js';

const ok = () => ({ ok: true, reason: '' });
const no = (reason) => ({ ok: false, reason });
const net = (run) => run.mode === 'net';
const isPid = (p) => p === 'p1' || p === 'p2';
const other = (p) => (p === 'p1' ? 'p2' : 'p1');

/** 这段剧情看完了：记看过；本段没定下来的选择支、分歧一并作废。 */
function finish(run, id) {
  const S = run.story;
  if (!S.seen.includes(id)) S.seen.push(id);
  S.bar = null;
  if (S.split && S.split.indexOf(id + '#') === 0) S.split = null;
  for (const k of Object.keys(S.votes)) if (k.indexOf(id + '#') === 0) delete S.votes[k];
}
function cur(run, c) {
  const g = storyAt(run);
  if (!g) return { err: no('这段剧情已经结束了') };
  if (c.id && c.id !== g.id) return { err: no('这段剧情已经结束了') };
  return { g };
}
/** 两票 → 定 / 分歧。 */
function settle(run, key) {
  const S = run.story, v = S.votes[key];
  if (!v) return;
  if (v.p1 && v.p2) {
    if (v.p1 === v.p2) { S.picks[key] = v.p1; delete S.votes[key]; if (S.split === key) S.split = null; }
    else S.split = key;
  }
}

export const STORY_CMDS = {
  storyDone: {
    step: '*', owner: (run, c) => c.pid,
    run(run, c) {
      if (!run.story) return no('这一局没有剧情');
      const { g, err } = cur(run, c);
      if (err) return err;
      if (beatHasEnding(g.beat) && !run.story.ending) return no('先决定：回家，还是留下');
      if (!net(run)) { finish(run, g.id); return ok(); }
      const S = run.story;
      if (!S.bar || S.bar.id !== g.id) S.bar = { id: g.id, p1: false, p2: false };
      S.bar[c.pid] = true;
      // 搭档还在看、而他投过的选择支我没投：跟他
      for (const k of Object.keys(S.votes)) {
        if (k.indexOf(g.id + '#') !== 0) continue;
        const v = S.votes[k], o = other(c.pid);
        if (v[o] && !v[c.pid]) { S.picks[k] = v[o]; delete S.votes[k]; if (S.split === k) S.split = null; }
      }
      if (S.bar.p1 && S.bar.p2) finish(run, g.id);
      return ok();
    },
  },
  storyForce: {
    step: '*', owner: () => 'p1',
    run(run, c) {
      if (!run.story) return no('这一局没有剧情');
      if (!net(run)) return no('单人不需要代跳');
      const { g, err } = cur(run, c);
      if (err) return err;
      if (beatHasEnding(g.beat) && !run.story.ending) return no('结局要两人各自决定，不能代跳');
      finish(run, g.id);
      return ok();
    },
  },
  storyVote: {
    step: '*', owner: (run, c) => c.pid,
    run(run, c) {
      if (!run.story) return no('这一局没有剧情');
      const { g, err } = cur(run, c);
      if (err) return err;
      const keys = choiceKeys(g.beat, c.c);
      if (!keys) return no('没有这个选择');
      if (!keys.includes(c.k)) return no('没有这个选项');
      const S = run.story, key = g.id + '#' + c.c;
      if (S.picks[key] != null) return no('已经定了');
      if (!net(run)) { S.picks[key] = c.k; return ok(); }
      const v = S.votes[key] || (S.votes[key] = { p1: null, p2: null });
      v[c.pid] = c.k;
      if (S.split === key) S.split = null;
      const o = other(c.pid);
      // 搭档已经看完（跳过）且没投：跟你
      if (S.bar && S.bar.id === g.id && S.bar[o] && !v[o]) { S.picks[key] = c.k; delete S.votes[key]; return ok(); }
      settle(run, key);
      return ok();
    },
  },
  storyWheel: {
    step: '*', owner: () => 'host',
    run(run) {
      const S = run.story, key = S && S.split, v = key && S.votes[key];
      if (!v || !v.p1 || !v.p2 || v.p1 === v.p2) return no('没有分歧');
      const r = resolveVotes(run, { p1: v.p1, p2: v.p2 }, rngOf(run));
      S.picks[key] = r.k; delete S.votes[key]; S.split = null;
      S.wheel = { key, winner: r.winner };
      return ok();
    },
  },
  storyEnd: {
    step: '*', owner: (run, c) => c.who,
    run(run, c) {
      if (!run.story) return no('这一局没有剧情');
      const { g, err } = cur(run, c);
      if (err) return err;
      if (!beatHasEnding(g.beat)) return no('现在不是做决定的时候');
      if (!isPid(c.who) || (c.k !== 'home' && c.k !== 'stay')) return no('没有这个选项');
      const S = run.story;
      if (S.ending) return no('已经决定了');
      S.end = S.end || { p1: null, p2: null };
      S.end[c.who] = c.k;
      const e = endingOf(S.end);
      if (e) S.ending = Object.assign({ votes: { p1: S.end.p1, p2: S.end.p2 } }, e);
      return ok();
    },
  },
};

/** 局域网：剧情选择支有没有待裁决的分歧（commands.pendingSplit 并进来）。 */
export const storySplit = (run) => !!(run && run.story && run.story.split && run.story.votes && run.story.votes[run.story.split]);
