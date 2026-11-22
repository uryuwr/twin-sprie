/* 临时：PNG → WebP（局内 UI 岗 2026-11-22，用完即删）。PAIRS="src.png=>dst.webp;..." node tools/run.mjs tmp_webp */
import fs from 'node:fs';
export default async function (page, c) {
  for (const pr of (process.env.PAIRS || '').split(';').filter(Boolean)) {
    const [src, dst] = pr.split('=>');
    const b64 = fs.readFileSync(src).toString('base64');
    const url = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      cv.getContext('2d').drawImage(im, 0, 0); return cv.toDataURL('image/webp', 0.84);
    }, b64);
    fs.writeFileSync(dst, Buffer.from(url.split(',')[1], 'base64'));
    c.log('wrote', dst, fs.statSync(dst).size);
  }
}
