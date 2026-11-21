/* 对象池（纯逻辑）：跳字、斩光、火花、星芒等特效元素复用，不在每次演出时新建（UI设计/坑.md #65）。
 * - 句柄带 seq（性能工程/方法论.md §6"句柄不池化"）：take() 返回槽位，调用方记下当时的 slot.seq；
 *   归还时 give(slot, seq) 先比 seq，槽位已被别人复用（seq 变了）就什么都不做——迟到的"播完"回调不会误收别人的元素。
 * - 池满时复用最早取出的那一个，先调 onEvict(slot) 让旧演出停掉（例如 cancel 它的动画）。
 * - make(i) 只在池子还没长满时调用（冷路径），之后只复用。
 */
export function createPool(make, cap, onEvict) {
  const free = [];
  const used = [];      // 按取出顺序，[0] 最早
  let made = 0, seq = 0;

  function take() {
    let s;
    if (free.length) s = free.pop();
    else if (made < cap) { s = { item: make(made), seq: 0, live: false, anim: null }; made++; }
    else {
      s = used.shift();
      s.live = false;
      if (onEvict) onEvict(s);
    }
    s.seq = ++seq;
    s.live = true;
    used.push(s);
    return s;
  }

  function give(s, sq) {
    if (!s.live || s.seq !== sq) return false;
    s.live = false;
    s.anim = null;
    const i = used.indexOf(s);
    if (i >= 0) used.splice(i, 1);
    free.push(s);
    return true;
  }

  /** 遍历正在用的槽位（清场用）；回调里可以 give。 */
  function eachLive(fn) {
    for (let i = used.length - 1; i >= 0; i--) if (used[i]) fn(used[i]);
  }

  return {
    take, give, eachLive,
    made() { return made; },
    inUse() { return used.length; },
    cap,
  };
}
