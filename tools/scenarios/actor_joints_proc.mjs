// node tools/run.mjs actor_joints_proc。浏览器只绘制程序纹理，逐帧动作检查与磁盘演员共用。
import { fileURLToPath } from 'node:url';
import { ENEMY_ACTORS, ENEMY_ACTORS_P2 } from '../../src/battle/stage/cast.js';
import { isProcActor, PROC_ACTORS } from '../../src/actors/proc/index.js';
import { scanJoints } from '../actor_joints.mjs';
import { check, summary } from './battle_lib.mjs';

export default async function (page) {
  await page.evaluate(async () => {
    const { procSource } = await import('/src/actors/proc/index.js');
    const { variantSource } = await import('/src/actors/variant/index.js');
    const { PALETTE } = await import('/src/render/palette_data.js');
    const raw = {
      async rig(id) {
        const res = await fetch('/assets/actors/' + id + '/rig.json');
        if (!res.ok) throw new Error(id + ' HTTP ' + res.status);
        return res.json();
      },
      async blob(id, file) {
        const res = await fetch('/assets/actors/' + id + '/' + file);
        if (!res.ok) throw new Error(id + '/' + file + ' HTTP ' + res.status);
        return res.blob();
      },
    };
    window.jointsProcSource = variantSource(procSource(raw, document), { palette: PALETTE, raw, doc: document });
  });
  const source = {
    rig: id => page.evaluate(id => window.jointsProcSource.rig(id), id),
    variant: (id, rig) => page.evaluate(async ([id, rig]) => {
      const value = await window.jointsProcSource.variant(id, rig);
      if (value) for (const [key, v] of Object.entries(value.compiled)) {
        if (ArrayBuffer.isView(v)) value.compiled[key] = Array.from(v);
      }
      return value;
    }, [id, rig]),
    async image(id, file) {
      const image = await page.evaluate(async ([id, file]) => {
        const img = await window.jointsProcSource.image(id, file);
        const { width, height } = img;
        let pixels = img.data;
        if (!pixels) {
          const ctx = new OffscreenCanvas(width, height).getContext('2d');
          ctx.drawImage(img, 0, 0);
          pixels = ctx.getImageData(0, 0, width, height).data;
        }
        return { width, height, rgba: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength).toBase64() };
      }, [id, file]);
      return { width: image.width, height: image.height, data: Buffer.from(image.rgba, 'base64') };
    },
  };
  const report = fileURLToPath(new URL('../../work/joints/report_proc.json', import.meta.url));
  const { scanned, fails, warns } = await scanJoints(Object.keys(PROC_ACTORS), source, ['--json', report]);
  const expected = [...Object.values(ENEMY_ACTORS), ...Object.values(ENEMY_ACTORS_P2)]
    .filter(id => id && isProcActor(id.split(/[~^]/)[0]));
  const missing = [...new Set(expected)].filter(id => !scanned.includes(id));
  check('所有上场的程序演员与亚种均有动作读数', missing.length === 0, missing);
  check('程序演员的固定间距与动作接缝均在阈值内', !fails.length && !warns.length, { fails, warns });
  summary('actor_joints_proc');
}
