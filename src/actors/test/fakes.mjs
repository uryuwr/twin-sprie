/* 演员系统单测用的假环境：假 WebGL2（记账）、假画布、假时钟（rAF 按 60Hz vsync、setTimeout 按时刻）、假 document / window、
 * 测试用的两份 rig（人形：腿网格 + 弹簧 + 表情；单图怪：auto 权重）和对应的测试动作模块。只给 src/actors/test/*.test.mjs 用。
 */
import { registerMotion } from '../motions/index.js';
import { applyKeys, makeKeys, smooth } from '../motions/kit.js';

/* ───────── 假 WebGL2 ───────── */
export function fakeGL() {
  const C = { creates: 0, deletes: 0, draws: 0, texImage: 0, bufferSub: 0, lost: false, lose: 0, textures: 0 };
  let id = 1;
  const mk = () => { C.creates++; return { id: id++ }; };
  const del = () => { C.deletes++; };
  const gl = {
    C,
    isContextLost: () => C.lost,
    createShader: mk, shaderSource() {}, compileShader() {}, getShaderParameter: () => true, getShaderInfoLog: () => '', deleteShader: del,
    createProgram: mk, attachShader() {}, linkProgram() {}, detachShader() {}, getProgramParameter: () => true, getProgramInfoLog: () => '', deleteProgram: del,
    getUniformLocation: () => ({}), useProgram() {}, uniform1i() {}, uniform1f() {}, uniform4f() {}, uniform4fv() {},   // uniform4fv：敌人变体的区域参数
    disable() {}, enable() {}, blendFunc() {}, clearColor() {},
    createTexture() { C.textures++; return mk(); }, deleteTexture() { C.textures--; del(); },
    activeTexture() {}, bindTexture() {}, pixelStorei() {}, texImage2D() { C.texImage++; }, generateMipmap() {}, texParameteri() {},
    createBuffer: mk, bindBuffer() {}, bufferData() {}, deleteBuffer: del, bufferSubData() { C.bufferSub++; },
    createVertexArray: mk, bindVertexArray() {}, deleteVertexArray: del, enableVertexAttribArray() {}, vertexAttribPointer() {},
    viewport() {}, scissor() {}, clear() {}, drawElements() { C.draws++; },
    getExtension: () => ({ loseContext() { C.lose++; } }),
  };
  let k = 0x8000;
  for (const n of ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'DEPTH_TEST', 'CULL_FACE', 'BLEND', 'ONE', 'ONE_MINUS_SRC_ALPHA',
    'SCISSOR_TEST', 'TEXTURE0', 'TEXTURE_2D', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL', 'RGBA', 'UNSIGNED_BYTE', 'TEXTURE_MIN_FILTER', 'LINEAR_MIPMAP_LINEAR',
    'TEXTURE_MAG_FILTER', 'LINEAR', 'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'CLAMP_TO_EDGE', 'ARRAY_BUFFER', 'ELEMENT_ARRAY_BUFFER', 'STATIC_DRAW',
    'DYNAMIC_DRAW', 'FLOAT', 'TRIANGLES', 'UNSIGNED_SHORT', 'COLOR_BUFFER_BIT']) gl[n] = k++;
  return gl;
}

/** 假画布：getContext('webgl2') 返回假 GL；能派发 webglcontextlost / restored。 */
export function fakeCanvas(gl) {
  const ls = new Map();
  return {
    width: 300, height: 150, style: {},
    getContext: (t) => (t === 'webgl2' ? gl : null),
    addEventListener(t, f) { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(f); },
    removeEventListener(t, f) { const a = ls.get(t); if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } },
    fire(t) { for (const f of (ls.get(t) || []).slice()) f({ type: t, preventDefault() {} }); },
    listeners: (t) => (ls.get(t) || []).length,
  };
}

/* ───────── 假时钟（rAF 落在 60Hz vsync 上；setTimeout 按时刻；按时间顺序推进）───────── */
export function fakeEnv(refreshHz = 60) {
  let now = 1000, nid = 1;
  const rafs = new Map(), timers = new Map();
  const N = { raf: 0, timeout: 0, caf: 0, ct: 0 };
  const VS = 1000 / refreshHz;
  const docLs = new Map();
  const doc = {
    hidden: false,
    addEventListener(t, f) { if (!docLs.has(t)) docLs.set(t, []); docLs.get(t).push(f); },
    removeEventListener(t, f) { const a = docLs.get(t); if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } },
    fire(t) { for (const f of (docLs.get(t) || []).slice()) f({ type: t }); },
    listeners: (t) => (docLs.get(t) || []).length,
  };
  const mqLs = [];
  const mq = { matches: false, addEventListener(t, f) { mqLs.push(f); }, removeEventListener(t, f) { const i = mqLs.indexOf(f); if (i >= 0) mqLs.splice(i, 1); } };
  const win = { devicePixelRatio: 1, matchMedia: () => mq };
  const env = {
    doc, win, mq, N,
    now: () => now,
    raf(f) { N.raf++; const h = nid++; rafs.set(h, f); return h; },
    caf(h) { N.caf++; rafs.delete(h); },
    setTimeout(f, ms) { N.timeout++; const h = nid++; timers.set(h, { at: now + Math.max(0, ms), f }); return h; },
    clearTimeout(h) { N.ct++; timers.delete(h); },
    pending: () => rafs.size + timers.size,
    pendingRaf: () => rafs.size, pendingTimers: () => timers.size,
    setReduced(on) { mq.matches = on; for (const f of mqLs.slice()) f({ matches: on }); },
    /** 推进 ms 毫秒：计时器按时刻触发；有挂着的 rAF 时在下一个 vsync 一起触发。 */
    run(ms) {
      const end = now + ms;
      for (let guard = 0; guard < 100000; guard++) {
        let tAt = Infinity, tH = 0;
        for (const [h, t] of timers) if (t.at < tAt) { tAt = t.at; tH = h; }
        const vs = rafs.size ? Math.ceil((now + 1e-9) / VS) * VS : Infinity;
        const next = Math.min(tAt, vs);
        if (next > end) { now = end; return; }
        now = next;
        if (tAt <= vs) { const t = timers.get(tH); timers.delete(tH); t.f(); }
        else { const list = Array.from(rafs.values()); rafs.clear(); for (const f of list) f(now); }
      }
      throw new Error('fakeEnv.run：事件过多');
    },
    /** 页面隐藏 / 显示。 */
    setHidden(on) { doc.hidden = on; doc.fire('visibilitychange'); },
  };
  return env;
}

/**
 * 零分配测量用的最小环境：rAF / setTimeout 各只占一个槽（不建 Map、不建对象），step() 手动推进一个时间槽。
 */
export function slotEnv() {
  let now = 1000, rf = null, tf = null, tAt = 0;
  return {
    doc: { hidden: false, addEventListener() {}, removeEventListener() {} },
    win: { devicePixelRatio: 1, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
    now: () => now,
    raf(f) { rf = f; return 1; }, caf() { rf = null; },
    setTimeout(f, ms) { tf = f; tAt = now + ms; return 2; }, clearTimeout() { tf = null; },
    step() {
      if (tf) { now = Math.max(now, tAt); const f = tf; tf = null; f(); }
      if (rf) { now += 1; const f = rf; rf = null; f(now); return true; }
      return false;
    },
  };
}

/* ───────── 测试 rig ───────── */
const A7 = (o) => Object.assign({
  idle: { dur: 0 },
  attack: { dur: 0.6, hit: 0.3, stop: 0.06, face: [[0, 'attack'], [0.5, 'blink'], [0.55, null]] },
  hit: { dur: 0.4, face: [[0, 'hurt'], [0.45, null]] },
  cast: { dur: 0.5, hit: 0.2 },
  down: { dur: 0.5, end: 'down' },
  revive: { dur: 0.5 },
  death: { dur: 0.6, end: 'dead' },
}, o || {});

/** 人形测试 rig（ref 1000²，朝右，脚底 (500, 950)，头顶 50 → 身高 900）。 */
export function heroRig(over) {
  return Object.assign({
    v: 1, id: 'thero', name: '测试人', kind: 'hero', cls: 'hero', ref: 't.png', refSize: [1000, 1000], scale: 0.5, faceDrawn: 1,
    fit: { foot: [500, 950], top: 50, k: 1 }, range: 'melee', motion: 'tmotion',
    bones: [
      { name: 'root', parent: null, x: 500, y: 950, tx: 500, ty: 600 },
      { name: 'hip', parent: 'root', x: 500, y: 600, tx: 500, ty: 560 },
      { name: 'chest', parent: 'hip', x: 500, y: 560, tx: 500, ty: 330 },
      { name: 'head', parent: 'chest', x: 500, y: 330, tx: 500, ty: 60 },
      { name: 'hair', parent: 'head', x: 480, y: 200, tx: 300, ty: 500, spring: [120, 8, 0.5, 0.3] },
      { name: 'legR', parent: 'root', x: 450, y: 620, tx: 440, ty: 780 },
      { name: 'shinR', parent: 'legR', x: 440, y: 780, tx: 430, ty: 920 },
      { name: 'footR', parent: 'shinR', x: 430, y: 920, tx: 440, ty: 950, contact: [[410, 945], [440, 950], [470, 945]] },
      { name: 'legL', parent: 'root', x: 550, y: 620, tx: 560, ty: 780 },
      { name: 'shinL', parent: 'legL', x: 560, y: 780, tx: 570, ty: 920 },
      { name: 'footL', parent: 'shinL', x: 570, y: 920, tx: 580, ty: 950, contact: [[550, 945], [580, 950], [610, 945]] },
      { name: 'gun', parent: 'chest', x: 560, y: 450, tx: 760, ty: 420 },
    ],
    parts: [
      { name: 'hair_back', x: 280, y: 100, w: 440, h: 450, z: 10, bone: 'hair' },
      { name: 'leg_r', x: 390, y: 600, w: 120, h: 360, z: 40, bone: 'legR', mesh: { cols: 3, rows: 12, chain: ['legR', 'shinR', 'footR'], band: [40, 14], spread: [1, 0.7], limb: 'leg' } },
      { name: 'leg_l', x: 500, y: 600, w: 130, h: 360, z: 42, bone: 'legL', mesh: { cols: 3, rows: 12, chain: ['legL', 'shinL', 'footL'], band: [40, 14], spread: [1, 0.7], limb: 'leg' } },
      { name: 'torso', x: 400, y: 300, w: 200, h: 320, z: 60, bone: 'chest' },
      { name: 'head', x: 350, y: 50, w: 300, h: 300, z: 70, bone: 'head' },
      { name: 'gun', x: 540, y: 400, w: 240, h: 80, z: 80, bone: 'gun', afterimage: false },
    ],
    anchors: {
      foot: { bone: 'root', x: 500, y: 950 }, chest: { bone: 'chest', x: 500, y: 450 }, head: { bone: 'head', x: 500, y: -30 },
      hit: { bone: 'chest', x: 500, y: 440 }, muzzle: { bone: 'gun', x: 770, y: 420 },
    },
    faces: {
      part: 'head', blink: { min: 3, range: 2, dur: 0.1, fps: 30, frames: [['blink_half', 1], ['blink', 2], ['blink_half', 1]], double: 0.2, gap: 0.25 },
      items: {
        attack: { file: 'head_attack.png', part: 'head', dx: 0, dy: 0, s: 1 },
        hurt: { file: 'head_hurt.png', part: 'head', dx: 0, dy: 0, s: 1 },
        blink: { file: 'head_blink.png', part: 'head', dx: 0, dy: 0, s: 1 },
        blink_half: { file: 'head_blink_half.png', part: 'head', dx: 0, dy: 0, s: 1 },
        shout: { file: 'head_shout.png', part: 'head', dx: 4, dy: -2, s: 0.9 },   // 测试：图缺失时回常态 + 缩放框
      },
    },
    shadow: { w: 300, a: 1 },
    actions: A7({ move: { dur: 0.4 }, longcast: { dur: 100 } }),
  }, over || {});
}

/** 单图怪测试 rig（朝左，root + body + front）。 */
export function beastRig(over) {
  return Object.assign({
    v: 1, id: 'tbeast', name: '测试怪', kind: 'enemy', cls: 'S', ref: 'b.png', refSize: [600, 600], scale: 0.5, faceDrawn: -1,
    fit: { foot: [300, 560], top: 80, k: 1 }, range: 'melee', motion: 'tbeast',
    bones: [
      { name: 'root', parent: null, x: 300, y: 560, tx: 300, ty: 400 },
      { name: 'body', parent: 'root', x: 300, y: 480, tx: 300, ty: 260 },
      { name: 'front', parent: 'body', x: 220, y: 260, tx: 120, ty: 160 },
    ],
    parts: [{ name: 'body', x: 60, y: 60, w: 480, h: 510, z: 10, bone: 'body', mesh: { cols: 6, rows: 6, auto: true } }],
    anchors: { foot: { bone: 'root', x: 300, y: 560 }, chest: { bone: 'body', x: 300, y: 330 }, head: { bone: 'front', x: 200, y: 60 }, hit: { bone: 'body', x: 300, y: 330 } },
    faces: { part: 'body', blink: null, items: {} },
    shadow: { w: 380, a: 1 },
    actions: A7({ hit: { dur: 0.35 }, attack: { dur: 0.7, hit: 0.35, stop: 0.05 } }),
  }, over || {});
}

/* ───────── 测试动作模块 ───────── */
let registered = false;
export function registerTestMotions() {
  if (registered) return;
  registered = true;
  registerMotion({
    id: 'tmotion',
    setup(rig, B) {
      const nb = rig.bones.length;
      return { atk: makeKeys(B, nb, [0, 0.15, 0.3, 0.45, 0.6], [{}, { root: [0, -30, 10, 0, 0], chest: [-0.2] }, { root: [0, 120, 20, 0, 0], chest: [0.3] }, { root: [0, 100, 10, 0, 0] }, {}], ['inOutSine', 'inOutSine', 'outQuart', 'inOutSine']) };
    },
    idle(P, t, c) {
      const B = c.B;
      P[B.hip * 5 + 2] += -6 * Math.sin(t * 2.4);
      P[B.chest * 5] += 0.01 * Math.sin(t * 2.4 - 0.4);
      if (c.state === 'down') { P[B.hip * 5 + 2] -= 60; c.out.alpha *= 0.6; }
    },
    actions: {
      attack(P, t, c) {
        applyKeys(P, c.K.atk, t);
        c.out.ghost0 = t > 0.15 && t < 0.35 ? 0.26 : 0;
        c.out.ghost1 = t > 0.18 && t < 0.35 ? 0.12 : 0;
        if (t > 0.45 && t < 0.6) c.out.air = 30 * Math.sin(Math.PI * (t - 0.45) / 0.15);
      },
      hit(P, t, c) { P[c.B.chest * 5] -= 0.2 * Math.exp(-t / 0.1); c.out.flash = c.blocked ? 0 : 0.75 * Math.max(0, 1 - t / 0.1); },
      cast(P, t, c) { P[c.B.chest * 5] += 0.1 * Math.sin(Math.PI * t / 0.5); if (!Number.isNaN(c.aimX)) P[c.B.gun * 5] += 0.001 * c.aimX; },
      longcast(P, t, c) { P[c.B.chest * 5] += 0.05 * Math.sin(t * 3); c.out.ghost0 = 0.2; c.out.ghost1 = 0.1; c.out.flash = 0.2; },
      down(P, t, c) { P[c.B.hip * 5 + 2] -= 60 * smooth(0, 0.5, t); c.out.alpha = 1 - 0.4 * smooth(0, 0.5, t); },
      revive(P, t, c) { P[c.B.hip * 5 + 2] -= 60 * (1 - smooth(0, 0.5, t)); },
      death(P, t, c) { c.out.alpha = 1 - smooth(0.2, 0.6, t); c.out.flash = t < 0.1 ? 0.8 : 0; },
      move(P, t, c) { c.out.air = 20 * Math.sin(Math.PI * t / 0.4); },
    },
  });
  registerMotion({
    id: 'tbeast',
    idle(P, t, c) { P[c.B.body * 5 + 4] += 0.03 * Math.sin(t * 2.2); },
    actions: {
      attack(P, t, c) { P[c.B.root * 5 + 1] += c.rig.faceDrawn * 40 * smooth(0.2, 0.35, t) * (1 - smooth(0.5, 0.7, t)); },
      hit(P, t, c) { c.out.flash = 0.75 * Math.max(0, 1 - t / 0.1); },
      death(P, t, c) { P[c.B.root * 5 + 4] += -0.5 * smooth(0, 0.6, t); c.out.alpha = 1 - smooth(0.1, 0.6, t); },
    },
  });
  registerMotion({ id: 'tbad', idle() { throw new Error('测试：动作模块故意抛错'); }, actions: {} });
}

/** 假加载源：rig 按 id 取上面的工厂；图片按 rig 尺寸给假位图（{ width, height }）；missing 里的文件读失败。 */
export function fakeSource(rigs, missing = []) {
  return {
    async rig(id) {
      const f = rigs[id];
      if (!f) throw new Error('fakeSource：没有 ' + id);
      return JSON.parse(JSON.stringify(f()));
    },
    async image(id, file) {
      if (missing.includes(file)) throw new Error('fakeSource：缺图 ' + file);
      const r = rigs[id](), p = r.parts.find((q) => q.name + '.png' === file);
      const fp = p || r.parts.find((q) => q.name === ((Object.values(r.faces.items).find((it) => it.file === file) || {}).part || r.faces.part));
      return { width: Math.round(fp.w * r.scale), height: Math.round(fp.h * r.scale), file };
    },
  };
}
