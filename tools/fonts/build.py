# 随包字体子集化（UI 视觉系统 v2）：src/ui/fonts/charset.txt → src/ui/fonts/TS*.woff2
# 依赖：Python fontTools + brotli（pip install fonttools brotli）。运行：python -P tools/fonts/build.py（在 twin-spire 根目录）
#   先跑 node tools/fonts/charset.mjs --write 更新字表；本脚本会把原字体下载到 work/fonts_src/（不进仓库，jsDelivr 镜像，按长度续传）。
# 原字体全部 SIL OFL 1.1（见 src/ui/fonts/THIRD_PARTY.md）；子集属修改版，族名改为 TS Sans / TS Serif / TS Num。
import os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'work', 'fonts_src')
OUT = os.path.join(ROOT, 'src', 'ui', 'fonts')
CJK = 'https://cdn.jsdelivr.net/gh/notofonts/noto-cjk@main/'
BAR = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/barlowsemicondensed/'
FONTS = {
    'NotoSansSC-Regular.otf': CJK + 'Sans/SubsetOTF/SC/NotoSansSC-Regular.otf',
    'NotoSansSC-Medium.otf': CJK + 'Sans/SubsetOTF/SC/NotoSansSC-Medium.otf',
    'NotoSerifSC-SemiBold.otf': CJK + 'Serif/SubsetOTF/SC/NotoSerifSC-SemiBold.otf',
    'BarlowSemiCondensed-Medium.ttf': BAR + 'BarlowSemiCondensed-Medium.ttf',
    'BarlowSemiCondensed-SemiBold.ttf': BAR + 'BarlowSemiCondensed-SemiBold.ttf',
}
# 输出 → (原字体, 字表)；数字字体只要 ASCII 与几个运算 / 连接符号
NUM = ''.join(chr(c) for c in range(0x20, 0x7f)) + '×÷−–—·%'
JOBS = [('TSSans-400.woff2', 'NotoSansSC-Regular.otf', 'cjk'), ('TSSans-500.woff2', 'NotoSansSC-Medium.otf', 'cjk'),
        ('TSSerif-600.woff2', 'NotoSerifSC-SemiBold.otf', 'cjk'),
        ('TSNum-500.woff2', 'BarlowSemiCondensed-Medium.ttf', 'num'), ('TSNum-600.woff2', 'BarlowSemiCondensed-SemiBold.ttf', 'num')]

def ok_font(p):
    try:
        f = TTFont(p); f.getGlyphOrder(); f['cmap']; return True
    except Exception:
        return False

def fetch(name, url):
    """已有且能完整解析就不联网；否则用 curl 续传（本机 Python 的 TLS 会被重置，curl 正常；jsDelivr 大文件会截断，见 UI设计/坑.md VS5）。"""
    p = os.path.join(SRC, name)
    if os.path.exists(p) and ok_font(p): return p
    import subprocess
    for _ in range(8):
        subprocess.run(['curl', '-sL', '--max-time', '300', '-C', '-', '-o', p, url])
        if os.path.exists(p) and ok_font(p): return p
    raise SystemExit('下载不完整：' + name + '（手动放到 ' + SRC + '）')

def run(src, text, out):
    o = subset.Options(); o.flavor = 'woff2'; o.name_IDs = ['*']; o.notdef_outline = True; o.hinting = False; o.desubroutinize = True
    o.layout_features = ['kern', 'liga', 'calt', 'tnum', 'lnum', 'pnum', 'palt', 'vert', 'locl']
    f = TTFont(src); s = subset.Subsetter(o); s.populate(text=text); s.subset(f); f.flavor = 'woff2'; f.save(out)
    return os.path.getsize(out)

if __name__ == '__main__':
    os.makedirs(SRC, exist_ok=True)
    cs = open(os.path.join(OUT, 'charset.txt'), encoding='utf-8').read()
    for n, u in FONTS.items(): fetch(n, u)
    tot = 0
    for out, src, kind in JOBS:
        n = run(os.path.join(SRC, src), cs if kind == 'cjk' else NUM, os.path.join(OUT, out)); tot += n
        print('%-18s %7.1f KB' % (out, n / 1024))
    print('合计 %.1f KB · 字表 %d 字形' % (tot / 1024, len(cs)))
