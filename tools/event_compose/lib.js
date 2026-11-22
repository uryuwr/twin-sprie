/* 程序合成事件插画 · 页内渲染库（内容 / 美术接入岗 2026-11-22）。由 tools/event_compose.mjs 注入无头页，暴露 window.EC。
 * 设计坐标 520×440（事件页主视觉框），内部 ×2 = 1040×880 出图，与 tools/events_bake.mjs 的成品同尺寸、同一套统一光：
 *   back（星空圆窗等，不参与描边）→ 接触阴影 → 深靛影晕 → body（地台 / 抠图主体，乘环境色 + 左上轮廓光）→ fx（光晕 / 粒子 / 雾，叠加）。
 * 图层类型见 tools/event_compose/config.mjs 文件头。 */
(() => {
  const DW = 520, DH = 440, S = 2, W = DW * S, H = DH * S;
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
  const hx = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (h, a) => { const c = hx(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
  const rng = (seed) => { let a = (seed | 0) + 0x9e3779b9; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const IMG = new Map();
  const load = (url) => { if (!IMG.has(url)) IMG.set(url, new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('载入失败 ' + url)); im.src = url; })); return IMG.get(url); };
  const F = (p) => '/f?p=' + encodeURIComponent(p);

  /* —— 抠图：裁切 → 形状遮罩（多边形 / 椭圆，羽化）→ 连通域（种子点）→ 收紧到 α 包围盒 —— */
  async function cutout(L) {
    const im = await load(F(L.src));
    const [x0, y0, cw, ch] = L.crop || [0, 0, im.naturalWidth, im.naturalHeight];
    let c = mk(cw, ch), g = c.getContext('2d');
    g.drawImage(im, x0, y0, cw, ch, 0, 0, cw, ch);
    if (L.mask) {
      const m = mk(cw, ch), mg = m.getContext('2d');
      mg.fillStyle = '#fff'; mg.filter = `blur(${L.feather != null ? L.feather : 1.5}px)`;
      for (const s of L.mask) {
        mg.beginPath();
        if (s.poly) { s.poly.forEach(([px, py], i) => (i ? mg.lineTo(px - x0, py - y0) : mg.moveTo(px - x0, py - y0))); mg.closePath(); }
        else if (s.ell) { const [ex, ey, rx, ry] = s.ell; mg.ellipse(ex - x0, ey - y0, rx, ry, 0, 0, Math.PI * 2); }
        mg.fill();
      }
      g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-over';
    }
    if (L.cc) {   // 只留包含种子点的连通域（α > 20）
      const d = g.getImageData(0, 0, cw, ch), a = d.data, keep = new Uint8Array(cw * ch), st = new Int32Array(cw * ch); let sp = 0;
      for (const [sx, sy] of L.cc) { const i = (sy - y0) * cw + (sx - x0); if (i >= 0 && i < cw * ch && a[i * 4 + 3] > 20 && !keep[i]) { keep[i] = 1; st[sp++] = i; } }
      while (sp) { const i = st[--sp], x = i % cw, y = (i / cw) | 0; for (const j of [x > 0 ? i - 1 : -1, x < cw - 1 ? i + 1 : -1, y > 0 ? i - cw : -1, y < ch - 1 ? i + cw : -1]) if (j >= 0 && !keep[j] && a[j * 4 + 3] > 20) { keep[j] = 1; st[sp++] = j; } }
      for (let i = 0; i < cw * ch; i++) if (!keep[i]) a[i * 4 + 3] = 0;
      g.putImageData(d, 0, 0);
    }
    // α 包围盒
    const d = g.getImageData(0, 0, cw, ch).data; let bx0 = cw, by0 = ch, bx1 = 0, by1 = 0;
    for (let y = 0; y < ch; y += 2) for (let x = 0; x < cw; x += 2) if (d[(y * cw + x) * 4 + 3] > 16) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 <= bx0) throw new Error('抠图为空 ' + L.src);
    const t = mk(bx1 - bx0 + 2, by1 - by0 + 2); t.getContext('2d').drawImage(c, -bx0, -by0);
    return t;
  }

  /* —— 放置一个抠图层：锚点（缺省底边中点）放到 (x, y)，高 h（或宽 w）设计像素；flip / rot；滤镜；掩埋；染色 —— */
  async function drawImg(ctx, L) {
    let c = await cutout(L);
    const k = L.h ? (L.h * S) / c.height : L.w ? (L.w * S) / c.width : S * (L.scale || 0.25);
    const w = c.width * k, h = c.height * k;
    // 局部处理在目标分辨率上做
    let t = mk(w, h), tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high';
    tg.filter = L.filter || 'none'; tg.drawImage(c, 0, 0, w, h); tg.filter = 'none';
    if (L.tint) {   // { c:'#hex', k:0..1 }：乘色（只在主体上）
      const u = mk(w, h), ug = u.getContext('2d'); ug.drawImage(t, 0, 0); ug.globalCompositeOperation = 'multiply'; ug.fillStyle = L.tint.c; ug.fillRect(0, 0, w, h); ug.globalCompositeOperation = 'destination-in'; ug.drawImage(t, 0, 0);
      tg.globalAlpha = L.tint.k; tg.drawImage(u, 0, 0); tg.globalAlpha = 1;
    }
    if (L.bury) {   // [y0, y1]（0..1，从上往下）：y0 以下渐隐到 y1 完全不见（半埋进砂 / 水）
      const gr = tg.createLinearGradient(0, h * L.bury[0], 0, h * L.bury[1]); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
      tg.globalCompositeOperation = 'destination-out'; tg.fillStyle = gr; tg.fillRect(0, h * L.bury[0], w, h); tg.globalCompositeOperation = 'source-over';
    }
    if (L.fadeL || L.fadeR) {   // 左右渐隐（裁断的边）
      for (const [side, f] of [['L', L.fadeL], ['R', L.fadeR]]) if (f) {
        const gr = side === 'L' ? tg.createLinearGradient(0, 0, w * f, 0) : tg.createLinearGradient(w, 0, w * (1 - f), 0);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); tg.globalCompositeOperation = 'destination-out'; tg.fillStyle = gr; tg.fillRect(0, 0, w, h); tg.globalCompositeOperation = 'source-over';
      }
    }
    const [ax, ay] = L.anchor || [0.5, 1];
    const real = ctx;
    if (L.cutY) { ctx = mk(W, H).getContext('2d'); ctx.imageSmoothingQuality = 'high'; }
    ctx.save();
    ctx.translate(L.x * S, L.y * S);
    if (L.shadow) { const [rx, ry, a] = L.shadow; const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * S); gr.addColorStop(0, `rgba(16,19,44,${a})`); gr.addColorStop(1, 'rgba(16,19,44,0)'); ctx.save(); ctx.scale(1, ry / rx); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, rx * S, 0, 7); ctx.fill(); ctx.restore(); }
    if (L.rot) ctx.rotate((L.rot * Math.PI) / 180);
    if (L.flip) ctx.scale(-1, 1);
    ctx.globalAlpha = L.alpha != null ? L.alpha : 1;
    if (L.blend) ctx.globalCompositeOperation = L.blend;
    ctx.drawImage(t, -w * ax, -h * ay);
    ctx.restore();
    if (L.cutY) {   // [y0, y1] 设计像素：y0 以下渐隐，y1 完全不见（半埋进砂 / 水 / 雪）
      const gr = ctx.createLinearGradient(0, L.cutY[0] * S, 0, L.cutY[1] * S); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = gr; ctx.fillRect(0, L.cutY[0] * S, W, H); ctx.globalCompositeOperation = 'source-over';
      real.drawImage(ctx.canvas, 0, 0);
    }
  }

  /* —— 地台：程序场景材质（地图 A 的地表截图）贴在不规则椭圆台面上，前侧挤出厚度 —— */
  async function drawPlate(ctx, L, H) {
    const tex = await load(F(L.tex));
    const R = rng(L.seed || 1), N = 64, ph = [R() * 6, R() * 6, R() * 6], rough = L.rough != null ? L.rough : 0.06;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, r = 1 + rough * (Math.sin(a * 3 + ph[0]) * 0.5 + Math.sin(a * 5 + ph[1]) * 0.3 + Math.sin(a * 9 + ph[2]) * 0.2);
      const fac = L.facets ? 1 - 0.035 * (1 - Math.cos(((a * L.facets) % (Math.PI * 2)))) : 1;   // 多边形切面感（冰 / 白瓷）
      pts.push([(L.cx + L.rx * Math.cos(a) * r * fac) * S, (L.cy + L.ry * Math.sin(a) * r * fac) * S]);
    }
    const dep = (L.depth || 0) * S, side = L.side || '#3a3f5c';
    const path = (g, dy = 0) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y + dy) : g.moveTo(x, y + dy))); g.closePath(); };
    // 侧面：前向边挤出
    if (dep > 0) {
      ctx.save();
      const sg = ctx.createLinearGradient(0, (L.cy) * S, 0, (L.cy + L.ry) * S + dep);
      sg.addColorStop(0, rgba(side, 1)); sg.addColorStop(1, rgba(L.side2 || side, 1));
      ctx.fillStyle = sg;
      path(ctx, dep); ctx.fill();
      for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; if ((q[0] - p[0]) < 0) continue; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.lineTo(q[0], q[1] + dep); ctx.lineTo(p[0], p[1] + dep); ctx.closePath(); ctx.fill(); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; ctx.stroke(); }
      if (L.strata) {   // 侧面分层细线
        ctx.strokeStyle = rgba(L.strata, 0.35); ctx.lineWidth = 1.2 * S;
        for (let k = 1; k <= 2; k++) { ctx.beginPath(); let st = false; for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; if (q[0] < p[0]) { st = false; continue; } const yy = dep * k / 3; if (!st) { ctx.moveTo(p[0], p[1] + yy); st = true; } ctx.lineTo(q[0], q[1] + yy); } ctx.stroke(); }
      }
      ctx.restore();
    }
    // 台面：材质
    ctx.save(); path(ctx); ctx.clip();
    const [tx, ty, tw, th] = L.crop || [400, 200, 800, 500];
    const bx = (L.cx - L.rx * 1.2) * S, by = (L.cy - L.ry * 1.2) * S, bw = L.rx * 2.4 * S, bh = L.ry * 2.4 * S;
    ctx.filter = L.filter || 'brightness(1.5) saturate(1.1)';
    ctx.drawImage(tex, tx, ty, tw, th, bx, by, bw, bh);
    ctx.filter = 'none';
    if (L.top) { ctx.globalAlpha = L.top[1]; ctx.fillStyle = L.top[0]; ctx.globalCompositeOperation = L.top[2] || 'soft-light'; ctx.fillRect(bx, by, bw, bh); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    // 受光：左上亮、右下暗
    const lg = ctx.createLinearGradient(bx, by, bx + bw, by + bh); lg.addColorStop(0, 'rgba(255,248,232,.22)'); lg.addColorStop(0.55, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(16,19,44,.30)');
    ctx.fillStyle = lg; ctx.fillRect(bx, by, bw, bh);
    if (L.draw) L.draw(ctx, H, L);
    ctx.restore();
    // 台沿：上沿亮线、下沿暗线
    ctx.save(); ctx.lineWidth = 1.6 * S;
    for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; const ny = -(q[0] - p[0]); ctx.strokeStyle = ny < 0 ? 'rgba(255,246,226,.55)' : 'rgba(20,22,48,.35)'; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    ctx.restore();
  }

  /* —— 星空圆窗：程序场景截图裁一块，椭圆径向渐隐（抒情场景的底，不参与描边） —— */
  async function drawSky(ctx, L) {
    const tex = await load(F(L.tex)); const [tx, ty, tw, th] = L.crop;
    const c = mk(W, H), g = c.getContext('2d');
    g.filter = L.filter || 'none';
    g.drawImage(tex, tx, ty, tw, th, (L.cx - L.rx) * S, (L.cy - L.ry) * S, L.rx * 2 * S, L.ry * 2 * S); g.filter = 'none';
    const m = mk(W, H), mg = m.getContext('2d'); mg.translate(L.cx * S, L.cy * S); mg.scale(1, L.ry / L.rx);
    const gr = mg.createRadialGradient(0, 0, 0, 0, 0, L.rx * S); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(L.solid || 0.55, 'rgba(0,0,0,.92)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    mg.fillStyle = gr; mg.beginPath(); mg.arc(0, 0, L.rx * S, 0, 7); mg.fill();
    g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0);
    ctx.globalAlpha = L.alpha != null ? L.alpha : 1; ctx.drawImage(c, 0, 0); ctx.globalAlpha = 1;
  }

  /* —— 程序笔刷（自定义 draw 用；坐标一律设计像素） —— */
  const Hx = (ctx) => ({
    S, rng, rgba, C: window.EC_C || {},
    glow(x, y, r, c, a = 0.6, sy = 1) { ctx.save(); ctx.translate(x * S, y * S); ctx.scale(1, sy); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * S); g.addColorStop(0, rgba(c, a)); g.addColorStop(0.35, rgba(c, a * 0.45)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * S, 0, 7); ctx.fill(); ctx.restore(); },
    spark(x, y, r, c, a = 0.9) {   // 四芒星闪点
      ctx.save(); ctx.translate(x * S, y * S); ctx.fillStyle = rgba(c, a);
      ctx.beginPath(); const R = r * S, q = R * 0.16; ctx.moveTo(0, -R); ctx.quadraticCurveTo(q, -q, R, 0); ctx.quadraticCurveTo(q, q, 0, R); ctx.quadraticCurveTo(-q, q, -R, 0); ctx.quadraticCurveTo(-q, -q, 0, -R); ctx.fill();
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.7); g.addColorStop(0, rgba('#ffffff', a * 0.8)); g.addColorStop(1, rgba(c, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.7, 0, 7); ctx.fill(); ctx.restore();
    },
    dust(seed, n, x, y, rx, ry, c, size = 1.6, a = 0.8) { const R = rng(seed); for (let i = 0; i < n; i++) { const t = R() * 6.283, d = Math.sqrt(R()); const px = x + Math.cos(t) * rx * d, py = y + Math.sin(t) * ry * d, s = size * (0.4 + R()), aa = a * (0.35 + 0.65 * R()); if (R() < 0.12) this.spark(px, py, s * 2.6, c, aa); else this.glow(px, py, s * 1.8, c, aa); } },
    mist(seed, n, x, y, rx, ry, c, a = 0.18, r = 40) { const R = rng(seed); for (let i = 0; i < n; i++) { const t = R() * 6.283, d = Math.sqrt(R()); this.glow(x + Math.cos(t) * rx * d, y + Math.sin(t) * ry * d, r * (0.6 + R() * 0.8), c, a * (0.5 + R() * 0.5), 0.55); } },
    ring(x, y, rx, ry, w, c, a = 0.8, blur = 2) { ctx.save(); ctx.filter = `blur(${blur * S}px)`; ctx.strokeStyle = rgba(c, a * 0.6); ctx.lineWidth = w * 3 * S; ctx.beginPath(); ctx.ellipse(x * S, y * S, rx * S, ry * S, 0, 0, 7); ctx.stroke(); ctx.filter = 'none'; ctx.strokeStyle = rgba(c, a); ctx.lineWidth = w * S; ctx.stroke(); ctx.restore(); },
    line(pts, w, c, a = 1, blur = 0) { ctx.save(); if (blur) ctx.filter = `blur(${blur * S}px)`; ctx.strokeStyle = rgba(c, a); ctx.lineWidth = w * S; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S))); ctx.stroke(); ctx.restore(); },
    curve(p0, p1, p2, w, c, a = 1, blur = 0) { ctx.save(); if (blur) ctx.filter = `blur(${blur * S}px)`; ctx.strokeStyle = rgba(c, a); ctx.lineWidth = w * S; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(p0[0] * S, p0[1] * S); ctx.quadraticCurveTo(p1[0] * S, p1[1] * S, p2[0] * S, p2[1] * S); ctx.stroke(); ctx.restore(); },
    poly(pts, fill, a = 1, stroke, sw = 1) { ctx.save(); ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S))); ctx.closePath(); if (fill) { ctx.fillStyle = typeof fill === 'string' && fill[0] === '#' ? rgba(fill, a) : fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = sw * S; ctx.stroke(); } ctx.restore(); },
    ell(x, y, rx, ry, fill, a = 1) { ctx.save(); ctx.fillStyle = typeof fill === 'string' && fill[0] === '#' ? rgba(fill, a) : fill; ctx.beginPath(); ctx.ellipse(x * S, y * S, rx * S, ry * S, 0, 0, 7); ctx.fill(); ctx.restore(); },
    grad(x0, y0, x1, y1, stops) { const g = ctx.createLinearGradient(x0 * S, y0 * S, x1 * S, y1 * S); for (const [o, c, a] of stops) g.addColorStop(o, rgba(c, a)); return g; },
    rgrad(x, y, r, stops) { const g = ctx.createRadialGradient(x * S, y * S, 0, x * S, y * S, r * S); for (const [o, c, a] of stops) g.addColorStop(o, rgba(c, a)); return g; },
    // 裂缝：一条锯齿折线，缝内暗、缝口亮边、缝心发光
    crack(seed, pts, w, inner, glow) {
      const R = rng(seed), P = [];
      for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]]; for (let k = 0; k < 6; k++) { const t = k / 6; P.push([a[0] + (b[0] - a[0]) * t + (R() - 0.5) * w * 1.6, a[1] + (b[1] - a[1]) * t + (R() - 0.5) * w * 0.8]); } }
      P.push(pts[pts.length - 1]);
      const half = (s) => P.map(([x, y], i) => [x + s * w * (0.5 + 0.5 * Math.sin(i * 1.7)) * 0.5, y + s * w * 0.35]);
      const top = half(-1), bot = half(1).reverse();
      if (glow) this.line(P, w * 2.6, glow, 0.35, 6);
      this.poly(top.concat(bot), inner, 1);
      this.line(top, 1.2, '#eef2ff', 0.55);
      if (glow) this.line(P, w * 0.35, glow, 0.95, 0.6);
    },
    // 晶簇：几块棱柱（深色体 + 亮边 + 发光核）
    crystals(seed, x, y, n, h, body, edge, core) {
      const R = rng(seed);
      for (let i = 0; i < n; i++) {
        const cx = x + (i - (n - 1) / 2) * h * 0.42 + (R() - 0.5) * 6, hh = h * (0.55 + R() * 0.6), ww = hh * (0.26 + R() * 0.08), tilt = (R() - 0.5) * 0.7;
        const tip = [cx + tilt * hh, y - hh], l = [cx - ww, y], r = [cx + ww, y], ml = [cx - ww * 0.9 + tilt * hh * 0.7, y - hh * 0.7], mr = [cx + ww * 0.9 + tilt * hh * 0.7, y - hh * 0.7];
        this.poly([l, ml, tip, mr, r], this.grad(cx, y - hh, cx, y, [[0, core || edge, 0.85], [0.45, body, 0.92], [1, body, 1]]), 1);
        this.poly([[cx + tilt * hh * 0.1, y], ml, tip, [cx + tilt * hh * 0.85, y - hh * 0.62]], '#ffffff', 0.10);
        this.line([ml, tip, mr], 1.1, edge, 0.85);
        if (core) this.glow(cx + tilt * hh * 0.5, y - hh * 0.45, hh * 0.35, core, 0.55);
      }
    },
    // 龟裂纹（干河床泥面）：抖动网格点，连右 / 下邻点成网，线略弯；只画在 (x,y,w,h) 内，透视压扁 sy
    mudCracks(seed, x, y, w, h, cell, c, a = 0.5, lw = 1.1, sy = 0.45) {
      const R = rng(seed), nx = Math.ceil(w / cell) + 1, ny = Math.ceil(h / (cell * sy)) + 1, P = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) P.push([x + (i + (R() - 0.5) * 0.7 + (j % 2) * 0.5) * cell, y + (j + (R() - 0.5) * 0.6) * cell * sy]);
      ctx.save(); ctx.strokeStyle = rgba(c, a); ctx.lineCap = 'round';
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const p = P[j * nx + i];
        for (const q of [i < nx - 1 ? P[j * nx + i + 1] : null, j < ny - 1 ? P[(j + 1) * nx + i] : null]) {
          if (!q || R() < 0.12) continue;
          ctx.lineWidth = lw * S * (0.6 + R() * 0.8); ctx.beginPath(); ctx.moveTo(p[0] * S, p[1] * S);
          ctx.quadraticCurveTo(((p[0] + q[0]) / 2 + (R() - 0.5) * cell * 0.25) * S, ((p[1] + q[1]) / 2 + (R() - 0.5) * cell * 0.12) * S, q[0] * S, q[1] * S); ctx.stroke();
        }
      }
      ctx.restore();
    },
    // 软堆（砂堆 / 雪堆）：几团羽化椭圆叠成，上亮下暗，带颗粒
    mound(seed, x, y, rx, ry, top, bot, grainC) {
      const R = rng(seed), c = mk(W, H), g = c.getContext('2d');
      const gr = g.createLinearGradient(0, (y - ry) * S, 0, (y + ry) * S); gr.addColorStop(0, rgba(top, 1)); gr.addColorStop(1, rgba(bot, 1)); g.fillStyle = gr; g.filter = `blur(${1.4 * S}px)`;
      for (let i = 0; i < 7; i++) { const t = (i / 6 - 0.5) * 2, cx = x + t * rx * 0.62 + (R() - 0.5) * rx * 0.1, rr = rx * (0.42 - 0.12 * Math.abs(t)) * (0.85 + R() * 0.3); g.beginPath(); g.ellipse(cx * S, (y + Math.abs(t) * ry * 0.35) * S, rr * S, ry * (1 - 0.4 * Math.abs(t)) * S, 0, 0, 7); g.fill(); }
      g.filter = 'none'; g.globalCompositeOperation = 'source-atop';
      if (grainC) { const RR = rng(seed + 9); for (let i = 0; i < rx * ry / 6; i++) { g.fillStyle = rgba(grainC[(RR() * grainC.length) | 0], 0.25 + RR() * 0.3); g.fillRect((x - rx + RR() * rx * 2) * S, (y - ry + RR() * ry * 2) * S, 1.6 * S, 1.1 * S); } }
      ctx.drawImage(c, 0, 0);
    },
    // 细颗粒（砂 / 雪 / 釉面斑）：小点，透视压扁
    grain(seed, n, x, y, w, h, colors, a = 0.35, size = 1) { const R = rng(seed); ctx.save(); for (let i = 0; i < n; i++) { ctx.fillStyle = rgba(colors[(R() * colors.length) | 0], a * (0.4 + R() * 0.6)); const s = size * (0.5 + R()) * S; ctx.fillRect((x + R() * w) * S, (y + R() * h) * S, s, s * 0.7); } ctx.restore(); },
    gear(x, y, r, teeth, c, a = 1, hole = 0.38) {      ctx.save(); ctx.translate(x * S, y * S); ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) { const a0 = (i / (teeth * 2)) * Math.PI * 2, rr = (i % 2 ? r * 0.82 : r) * S; ctx.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr); ctx.lineTo(Math.cos(a0 + Math.PI / teeth) * rr, Math.sin(a0 + Math.PI / teeth) * rr); }
      ctx.closePath(); ctx.moveTo(r * hole * S, 0); ctx.arc(0, 0, r * hole * S, 0, Math.PI * 2, true);
      ctx.fillStyle = rgba(c, a); ctx.fill('evenodd'); ctx.restore();
    },
    ctx,
  });

  async function renderLayer(ctx, L) {
    const H = Hx(ctx);
    if (L.t === 'img') return drawImg(ctx, L);
    if (L.t === 'plate') return drawPlate(ctx, L, H);
    if (L.t === 'sky') return drawSky(ctx, L);
    if (L.t === 'draw') { ctx.save(); if (L.blend) ctx.globalCompositeOperation = L.blend; L.fn(ctx, H, L); ctx.restore(); return; }
    throw new Error('未知图层 ' + L.t);
  }

  /** 渲染一张：cfg.layers（按顺序），每层 pass = back | body（缺省）| fx（缺省给 draw.fx=true）。返回 webp base64。 */
  async function render(cfg, COL) {
    const back = mk(W, H), body = mk(W, H), fx = mk(W, H);
    for (const L of cfg.layers) {
      const pass = L.pass || (L.t === 'sky' ? 'back' : 'body');
      const c = pass === 'back' ? back : pass === 'fx' ? fx : body;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      await renderLayer(g, L);
    }
    // 统一光（与 events_bake 同口径）：环境染色 + 左上轮廓光
    const p = hx(COL.porc), d = hx(COL.domeLow), amb = `rgb(${p.map((v, i) => Math.round(v + (d[i] - v) * 0.3)).join(',')})`;
    const t = mk(W, H), tc = t.getContext('2d');
    tc.drawImage(body, 0, 0); tc.globalCompositeOperation = 'multiply'; tc.fillStyle = amb; tc.fillRect(0, 0, W, H);
    tc.globalCompositeOperation = 'destination-in'; tc.drawImage(body, 0, 0);
    const RW = 4 * S, rim = mk(W, H), rc = rim.getContext('2d');
    rc.drawImage(body, 0, 0); rc.globalCompositeOperation = 'source-in'; rc.fillStyle = COL.rim; rc.fillRect(0, 0, W, H);
    rc.globalCompositeOperation = 'destination-out'; rc.drawImage(body, 0.6 * RW, 0.8 * RW);
    tc.globalCompositeOperation = 'source-atop'; tc.globalAlpha = 0.75; tc.filter = `blur(${1.2 * S}px)`; tc.drawImage(rim, 0, 0); tc.filter = 'none'; tc.globalAlpha = 1;
    // 合成：back → 接触阴影 → 深靛影晕 → body → fx
    const sil = mk(W, H), sc = sil.getContext('2d'); sc.drawImage(body, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = COL.ink; sc.fillRect(0, 0, W, H);
    const out = mk(W, H), o = out.getContext('2d');
    o.drawImage(back, 0, 0);
    if (cfg.shadow) { const [x, y, rx, ry] = cfg.shadow; o.save(); o.translate(x * S, y * S); o.scale(1, ry / rx); const g = o.createRadialGradient(0, 0, 0, 0, 0, rx * S); g.addColorStop(0, 'rgba(16,19,44,.55)'); g.addColorStop(0.6, 'rgba(16,19,44,.28)'); g.addColorStop(1, 'rgba(16,19,44,0)'); o.fillStyle = g; o.beginPath(); o.arc(0, 0, rx * S, 0, 7); o.fill(); o.restore(); }
    o.globalAlpha = 0.45; o.filter = `blur(${8 * S}px)`; o.drawImage(sil, 0, 3 * S); o.filter = 'none'; o.globalAlpha = 1;
    o.drawImage(t, 0, 0);
    o.globalCompositeOperation = cfg.fxBlend || 'lighter'; o.drawImage(fx, 0, 0); o.globalCompositeOperation = 'source-over';
    return toB64(out, 0.86);
  }
  async function toB64(c, q) {
    const blob = await new Promise((res) => c.toBlob(res, 'image/webp', q));
    const buf = new Uint8Array(await blob.arrayBuffer()); let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  /** 样本页缩略：等比缩进 w×h（fit = contain），可选裁切 crop；q 质量。 */
  async function thumb(p, w, h, crop, q = 0.82, fmt = 'image/webp') {
    const im = await load(F(p)); const [x, y, cw, ch] = crop || [0, 0, im.naturalWidth, im.naturalHeight];
    const k = Math.min(w / cw, h / ch), c = mk(Math.round(cw * k), Math.round(ch * k)), g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(im, x, y, cw, ch, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, fmt, q)); const buf = new Uint8Array(await blob.arrayBuffer()); let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  /** 自检预览：合成图铺在事件页真实底色上（jpg），给人看效果用。 */
  async function preview(b64, bgPath, crop) {
    const bgi = await load(F(bgPath)), im = await load('data:image/webp;base64,' + b64), c = mk(W, H), g = c.getContext('2d');
    g.drawImage(bgi, crop[0], crop[1], crop[2], crop[3], 0, 0, W, H); g.drawImage(im, 0, 0);
    return toB64Fmt(c, 'image/jpeg', 0.88);
  }
  async function toB64Fmt(c, fmt, q) { const blob = await new Promise((res) => c.toBlob(res, fmt, q)); const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); }
  /** 自检拼图：预览 jpg 排成 cols 列，每格 cw 宽，格下写标签。 */
  async function sheet(items, cols, cw) {
    const ch = Math.round(cw * DH / DW), lab = 22, rows = Math.ceil(items.length / cols), c = mk(cols * cw, rows * (ch + lab)), g = c.getContext('2d');
    g.fillStyle = '#10142c'; g.fillRect(0, 0, c.width, c.height); g.font = '15px "Microsoft YaHei", sans-serif'; g.fillStyle = '#e8ecff';
    for (const [i, it] of items.entries()) { const im = await load(F(it.p)), x = (i % cols) * cw, y = Math.floor(i / cols) * (ch + lab); g.drawImage(im, x, y, cw - 4, ch); g.fillText(it.label, x + 6, y + ch + 16); }
    return toB64Fmt(c, 'image/jpeg', 0.85);
  }
  window.EC = { render, thumb, preview, sheet, DW, DH, S };
})();
