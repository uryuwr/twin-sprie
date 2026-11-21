// 假的 Web Audio（node 单测用）：只记账、不出声。音色库的配方能在它上面完整跑一遍 → 查"配方会不会抛错"、节点数、原语用量。
// 用法：installFakeAudio()（给 globalThis 装 AudioBuffer）；const ctx = fakeContext(sr)；ctx.stats() → { nodes, sources, byType }。
class FakeParam {
  constructor(v = 0) { this.value = v; this.automationRate = 'a-rate'; this.events = 0; }
  setValueAtTime(v, t) { this.chk(v, t); this.events++; return this; }
  linearRampToValueAtTime(v, t) { this.chk(v, t); this.events++; return this; }
  exponentialRampToValueAtTime(v, t) { this.chk(v, t); if (!(v > 0) && !(v < 0)) throw new RangeError('exponentialRamp 的目标值不能是 0：' + v); this.events++; return this; }
  setTargetAtTime(v, t, tau) { this.chk(v, t); if (!(tau >= 0)) throw new RangeError('setTargetAtTime 时间常数非法：' + tau); this.events++; return this; }
  cancelScheduledValues() { return this; }
  chk(v, t) {
    if (!Number.isFinite(v)) throw new RangeError('AudioParam 值不是有限数：' + v);
    if (!Number.isFinite(t) || t < 0) throw new RangeError('AudioParam 时间点非法（负数或非有限）：' + t);
  }
}
class FakeNode {
  constructor(ctx, type) { this.context = ctx; this.type0 = type; this.outs = []; ctx._count(type); }
  connect(n) { if (!n) throw new Error('connect 到空节点'); this.outs.push(n); return n; }
  disconnect() { this.outs.length = 0; }
}
export class FakeAudioBuffer {
  constructor(o) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; this.duration = o.length / o.sampleRate; this._ch = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); }
  getChannelData(c) { return this._ch[c]; }
  copyToChannel(y, c) { this._ch[c].set(y); }
}
export function installFakeAudio() { if (!globalThis.AudioBuffer) globalThis.AudioBuffer = FakeAudioBuffer; }
export function fakeContext(sampleRate = 48000) {
  const byType = {};
  const ctx = {
    sampleRate, currentTime: 0, destination: null,
    _count(t) { byType[t] = (byType[t] || 0) + 1; },
    stats() { let n = 0; for (const k in byType) n += byType[k]; return { nodes: n, byType: Object.assign({}, byType) }; },
  };
  ctx.destination = new FakeNode(ctx, 'destination');
  const src = (type, extra) => () => {
    const n = new FakeNode(ctx, type);
    Object.assign(n, { start(t) { if (!(t >= 0)) throw new RangeError(type + '.start 时间非法：' + t); }, stop(t) { if (t != null && !(t >= 0)) throw new RangeError(type + '.stop 时间非法：' + t); } }, extra ? extra() : {});
    return n;
  };
  ctx.createGain = () => Object.assign(new FakeNode(ctx, 'gain'), { gain: new FakeParam(1) });
  ctx.createOscillator = src('osc', () => ({ type: 'sine', frequency: new FakeParam(440), detune: new FakeParam(0), setPeriodicWave() {} }));
  ctx.createBufferSource = src('buffer', () => ({ buffer: null, loop: false, playbackRate: new FakeParam(1) }));
  ctx.createBiquadFilter = () => Object.assign(new FakeNode(ctx, 'biquad'), { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1), detune: new FakeParam(0), gain: new FakeParam(0) });
  ctx.createStereoPanner = () => Object.assign(new FakeNode(ctx, 'panner'), { pan: new FakeParam(0) });
  ctx.createDelay = () => Object.assign(new FakeNode(ctx, 'delay'), { delayTime: new FakeParam(0) });
  ctx.createChannelMerger = () => new FakeNode(ctx, 'merger');
  ctx.createDynamicsCompressor = () => Object.assign(new FakeNode(ctx, 'comp'), { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam(), reduction: 0 });
  return ctx;
}
