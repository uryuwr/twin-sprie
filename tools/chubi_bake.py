# 啾比（新手教学的向导小件）离线烘焙：doc/twin-spire/art/事件_v1/event_chubiGlitch_alpha.png → assets/ui/tutorial/chubi_{s,l}.webp
# 新手教学岗 2026-11-21。不开浏览器、不占槽位：只用 Pillow（webp 带 alpha）。
# 运行（工程根目录）：work/run_ui/.venv/Scripts/python.exe -P tools/chubi_bake.py
#   s：气泡头像，显示 56 设计像素 × 2 = 112²；l：星魂教学对话框，显示 120 × 2 = 240²。
# 做法：取 alpha 包围盒（阈值 24）→ 补成正方形（主体居中、四周留 4%）→ LANCZOS 缩放 → webp q86（method 6）。
import os
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '..', 'doc', 'twin-spire', 'art', '事件_v1', 'event_chubiGlitch_alpha.png')
OUT = os.path.join(ROOT, 'assets', 'ui', 'tutorial')
SIZES = {'s': 112, 'l': 240}


def main():
    if not os.path.exists(SRC):
        print('缺源图', SRC)
        sys.exit(1)
    os.makedirs(OUT, exist_ok=True)
    im = Image.open(SRC).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 255 if v > 24 else 0)
    box = a.getbbox()
    sub = im.crop(box)
    w, h = sub.size
    side = int(max(w, h) * 1.08)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(sub, ((side - w) // 2, (side - h) // 2), sub)
    for k, px in SIZES.items():
        out = sq.resize((px, px), Image.LANCZOS)
        p = os.path.join(OUT, 'chubi_%s.webp' % k)
        out.save(p, 'WEBP', quality=86, method=6)
        print(k, px, os.path.getsize(p), 'bytes', p)


if __name__ == '__main__':
    main()
