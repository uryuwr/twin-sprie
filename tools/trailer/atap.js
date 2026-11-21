// 「星途」宣传片 · 音频截取（initScript，在 vt.js 之后注入；不改 src/ 下的任何代码）。
// 录制是虚拟时钟逐帧推进，AudioContext 的时间却是真实时间，游戏声音没法直接录。做法：
//   接管实时 AudioContext 上的 AudioBufferSourceNode.start / stop 与 AudioNode.connect（离线渲染上下文不碰），
//   每次起播记下 { 虚拟时刻, 缓冲编号, 起播偏移, 变速, 是否循环, 一路乘到扬声器的增益, 声像, 当时在放的曲目 }；
//   缓冲第一次出现时拷一份 PCM。录完由录制脚本 __atap.take() 取走日志、__atap.pcm(id) 取 PCM，后期按日志原样回放混音。
// 虚拟时刻 = performance.now()（已被 vt.js 接管）+ (when − ctx.currentTime)：音效引擎按"现在 + 提前量"排程，提前量照搬到虚拟时间轴上。
(() => {
  if (window.__atap || typeof AudioBufferSourceNode !== "function") return;
  const OAC = window.OfflineAudioContext;
  const live = (n) => !(OAC && n.context instanceof OAC);
  const ids = new WeakMap(), pcm = new Map();
  let nb = 0;
  const edges = new WeakMap();
  const oConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...a) {
    try {
      if (live(this) && dest instanceof AudioNode) {
        let s = edges.get(this);
        if (!s) edges.set(this, (s = new Set()));
        s.add(dest);
      }
    } catch {}
    return oConnect.call(this, dest, ...a);
  };
  const oDisc = AudioNode.prototype.disconnect;
  AudioNode.prototype.disconnect = function (dest, ...a) {
    try {
      if (live(this)) {
        if (dest instanceof AudioNode) edges.get(this)?.delete(dest);
        else if (dest === undefined) edges.delete(this);
      }
    } catch {}
    return oDisc.call(this, dest, ...a);
  };
  // 从源往下走到 destination：沿途 GainNode 增益相乘、StereoPanner 取声像；卷积（混响）支路不算（只要干声那一路）
  const route = (src) => {
    let best = null;
    const walk = (n, g, pan, depth, bus) => {
      if (depth > 12) return;
      if (n instanceof AudioDestinationNode) {
        if (!best || g > best.g) best = { g, pan, bus };
        return;
      }
      if (n instanceof ConvolverNode) return;
      let g2 = g, p2 = pan;
      if (n instanceof GainNode) g2 *= n.gain.value;
      if (typeof StereoPannerNode === "function" && n instanceof StereoPannerNode) p2 = n.pan.value;
      const s = edges.get(n);
      if (!s) return;
      for (const d of s) walk(d, g2, p2, depth + 1, bus || (n.__tapBus ? n.__tapBus : null));
    };
    walk(src, 1, 0, 0, null);
    return best;
  };
  const log = [];
  const mus = () => {
    try {
      const s = window.__music && window.__music.state();
      return s ? { cur: s.cur || null, sting: s.sting || null, intensity: s.intensity || 0 } : null;
    } catch {
      return null;
    }
  };
  const oStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, dur) {
    try {
      if (live(this) && this.buffer) {
        const b = this.buffer;
        let id = ids.get(b);
        if (id == null) {
          id = ++nb;
          ids.set(b, id);
          const ch = [];
          for (let c = 0; c < b.numberOfChannels; c++) ch.push(new Float32Array(b.getChannelData(c)));
          pcm.set(id, { sr: b.sampleRate, ch, len: b.length });
        }
        const ctx = this.context;
        const lead = Math.max(0, (when || 0) - ctx.currentTime);
        const r = route(this) || { g: 0, pan: 0 };
        const e = { i: log.length, t: +(performance.now() + lead * 1000).toFixed(2), buf: id, off: +(offset || 0), dur: dur == null ? null : +dur, rate: this.playbackRate.value, loop: !!this.loop, ls: this.loopStart, le: this.loopEnd, g: +r.g.toFixed(5), pan: +(r.pan || 0).toFixed(3), sec: +(b.length / b.sampleRate).toFixed(3), ctx: ctx.state, mus: mus() };
        this.__tapE = e;
        log.push(e);
      }
    } catch (err) {
      console.error("[atap]", err && err.stack);
    }
    return oStart.call(this, when, offset, dur);
  };
  const oStop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function (when = 0) {
    try {
      const e = this.__tapE;
      if (e && e.stop == null) e.stop = +(performance.now() + Math.max(0, (when || 0) - this.context.currentTime) * 1000).toFixed(2);
    } catch {}
    return oStop.call(this, when);
  };
  const b64 = (u8) => {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  window.__atap = {
    log: () => log.slice(),
    // 取走日志（清空，换下一段）
    take() {
      const out = log.slice();
      log.length = 0;
      return out;
    },
    ids: () => [...pcm.keys()],
    info: (id) => {
      const p = pcm.get(id);
      return p ? { sr: p.sr, n: p.ch.length, len: p.len } : null;
    },
    // PCM：16 位小端交错，base64（node 侧写成 wav）
    pcm(id) {
      const p = pcm.get(id);
      if (!p) return null;
      const n = p.ch.length, L = p.len, out = new Int16Array(L * n);
      for (let i = 0; i < L; i++) for (let c = 0; c < n; c++) out[i * n + c] = Math.max(-32768, Math.min(32767, Math.round(p.ch[c][i] * 32767)));
      return { sr: p.sr, n, len: L, data: b64(new Uint8Array(out.buffer)) };
    },
  };
})();
