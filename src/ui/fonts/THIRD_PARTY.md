# 随包字体 · 第三方授权登记（UI 视觉系统 v2，2026-11-21；游戏内位置 src/ui/fonts/）

重建：`node tools/fonts/charset.mjs --write && python -P tools/fonts/build.py`；缺字检查：`node tools/fonts/check.mjs`（`npm run build` 前自动跑）。
子集字表 = 游戏 src 全部文案（`charset.txt`），不再并入草图文案。

| 文件 | 原字体 | 版本 | 授权 | 来源 | 改动 |
|---|---|---|---|---|---|
| TSSans-400.woff2 | Noto Sans SC Regular（思源黑体同源） | 2.004 | SIL OFL 1.1（OFL_NotoCJK.txt） | github.com/notofonts/noto-cjk `Sans/SubsetOTF/SC/`（经 cdn.jsdelivr.net/gh 镜像下载） | 按文案子集化、转 woff2、改族名 TS Sans |
| TSSans-500.woff2 | Noto Sans SC Medium | 2.004 | 同上 | 同上 | 同上 |
| TSSerif-600.woff2 | Noto Serif SC SemiBold（思源宋体同源） | 2.003 | 同上 | github.com/notofonts/noto-cjk `Serif/SubsetOTF/SC/` | 子集化、woff2、族名 TS Serif |
| TSNum-500.woff2 / TSNum-600.woff2 | Barlow Semi Condensed Medium / SemiBold | 1.408 | SIL OFL 1.1（OFL_Barlow.txt，Copyright 2017 The Barlow Project Authors） | github.com/google/fonts `ofl/barlowsemicondensed/`（jsDelivr 镜像） | 只留 ASCII 与 × ÷ − – — · %，woff2，族名 TS Num |

OFL 1.1 要点（逐条对过许可证原文）：
- 可以免费商用、随软件（游戏）打包分发、嵌入网页；可以子集化与转格式（属“修改版”）。
- 修改版不能使用“保留字体名”。三款字体都**没有**声明保留字体名（Noto CJK 的 name 表版权行为 “© Adobe”，无 Reserved Font Name；Barlow 的 OFL.txt 首行无 RFN），仍按惯例改族名，避免与玩家本机安装的完整版混淆。
- 不能单独出售字体文件本身；分发时必须附带许可证文本（本目录两份 OFL_*.txt，落地时随 `src/ui/fonts/` 一起进包）。
- 不需要在游戏内署名，建议在“设置 → 关于 / 制作名单”列出字体名与 OFL。
