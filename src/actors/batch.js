// 千灯和灯芯使用各自的一张图集。每个实例保留原画序、四个蒙皮后的角和原图的整条 mip 链。
const ATLAS_WIDTH = 512;
const quad = [0, 1, 3, 0, 3, 2];

export function planBatches(tpl) {
  if (tpl.id !== 'qiandeng' && tpl.id !== 'qiandeng2') return null;
  const first = tpl.parts.findIndex(p => p.name === 'glow');
  if (first < 0) return null;
  const parts = tpl.parts.slice(first);
  const faceParts = new Set(tpl.faces.part);
  const eligible = parts.every((p, i) => /^(glow|lamp[CG]\d+)$/.test(p.name)
    && p.mesh.nb === 1 && p.mesh.nv === 4 && p.mesh.idx.length === 6
    && quad.every((v, k) => v === p.mesh.idx[k]) && !p.after && !p.deco
    && !faceParts.has(first + i) && p.alpha === parts[0].alpha && p.flash === parts[0].flash
    && p.img && p.img.width > 0 && p.img.width <= ATLAS_WIDTH && p.img.height > 0);
  if (!eligible || parts.length < 2) return null;

  const cells = new Float32Array(parts.length * 4);
  const sources = parts.map(p => p.img);
  const copies = [];
  let x = 0, y = 0, rowHeight = 0;
  for (const [i, image] of sources.entries()) {
    const { width, height } = image;
    if (x + width > ATLAS_WIDTH) { x = 0; y += rowHeight; rowHeight = 0; }
    cells.set([x, y, width, height], i * 4);
    // 每级放在上一级正下方。用 2 的幂定位，着色器可直接找到任意一级。
    const pitch = 2 ** Math.ceil(Math.log2(Math.max(width, height)));
    let top = y;
    for (let level = 0; level <= Math.floor(Math.log2(Math.max(width, height))); ++level) {
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level);
      copies.push({ image, level, x, y: top, w, h });
      rowHeight = Math.max(rowHeight, top + h - y);
      top += pitch >> level;
    }
    x += width;
  }
  const mesh = { cells, nv: 4 * parts.length, uv: parts[0].mesh.uv, idx: Uint16Array.from(quad), count: parts.length };
  const img = { width: ATLAS_WIDTH, height: y + rowHeight, mipCopies: copies };
  return [{ j0: first, j1: tpl.parts.length, mesh, img }];
}

// 原图和所有 mip 已由普通纹理上传路径生成。逐级复制 GPU 上的预乘像素，保留奇数边长缩图的采样网格。
export function uploadBatchAtlas(gl, target, atlas, texture) {
  const fb = gl.createFramebuffer();
  const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  try {
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, atlas.width, atlas.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    for (const copy of atlas.mipCopies) {
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture(copy.image), copy.level);
      if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('千灯原图 mip 无法读取');
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, copy.x, copy.y, 0, 0, copy.w, copy.h);
    }
  } finally {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
    gl.deleteFramebuffer(fb);
  }
}
