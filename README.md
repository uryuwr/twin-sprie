<div align="center">

# 星途 · Twin Spire

**双人合作爬塔肉鸽策略卡牌 · A Dual-Hero Co-op Roguelike Deckbuilder**

[简体中文](#-简体中文) · [English](#-english)

![Platform](https://img.shields.io/badge/Platform-Web%20(Vite%20%2B%20ES%20Modules)-4e6ef2)
![Mode](https://img.shields.io/badge/Mode-Hotseat%20%7C%20LAN%20Co--op-62ccf0)
![Acts](https://img.shields.io/badge/Acts-4%20Complete%20Acts%20%2B%2013%20Ascensions-e0a958)
![Audio](https://img.shields.io/badge/Audio-100%25%20Procedural%20Web%20Audio-9b7bf5)

</div>

---

## 🇨🇳 简体中文

### 一、项目简介

**《星途》（代号 `twin-spire`）** 是一款面向双人协作设计的 Web 2D 爬塔肉鸽策略卡牌游戏，融合「宇宙 · 虫洞 · 奇幻 · 科技」世界观与「织星白瓷」视觉美学。  
游戏支持**单人双控（热座模式）**与**局域网双人联机（LAN Co-op）**，基于零后端依赖的纯前端架构（DOM / CSS / SVG 承载卡牌与界面，WebGL2 全局舞台承载场景、骨骼动画与 V3 程序化技能特效，Web Audio API 离线合成全套原创程序配乐）。

---

### 二、故事背景与四幕征途

艾瑟拉观星庭的一次例行星径勘探中，两名星行者与导航星盘「啾比」在第 37 次跃迁时遭遇未知力量撕裂星径，星舟坠落进一片在星图上毫无记录的异星海域。想要找到回家的路，两人必须穿越四颗风格迥异的星球，击败守门者、拼齐四段**归途星图**，直面万门之源——**织星者核心**：

| 幕数 | 星球 / 场景 | 风貌与特色机制 | 守门者首领池 |
|---|---|---|---|
| **第一幕** | **翠澜星** | 坠落草原、荧光菌林与浮岩峡谷；同心天球星盘、星蚀之夜异变战 | 守门者·伊瑟 / 天穹圣兽·苍翼 / 菌林之母·孢冠 |
| **第二幕** | **暮阶星** | 永驻黄昏的环阶城邦与灯市街区；昼夜沿星盘、双面秤倾与鸣钟机制 | 守门者·衡 / 守门者·环暮 / 守门者·千灯 |
| **第三幕** | **渊冰星** | 极夜冻海与霜港殖民遗迹；暗域迷雾、声呐探测与七十年前的求救信标 | 守门者·缄 / 守门者·千须 / 守门者·霜冠 |
| **终幕** | **织星者核心** | 无昼夜的星界巨环与织机之心；单线回响、守关试炼与三大分支结局（归途 / 双股 / 约定） | 守关首领三选一 → 最终首领「经纬 / 纬·维迦」 |

#### 专属角色羁绊线 · 菲尔 × 凛
若队伍由 **凛** 与 **菲尔** 共同出征，将触发贯穿全四幕的专属剧情与拌嘴互动：从第一幕坠落草原的欢喜冤家拌嘴、营地揭开三年前「第七训练厅」冰墙护人真相的旧日心结，到第三幕渊冰星极夜中凛为菲尔披上外套、终幕最后一夜篝火旁重新系好褪色缎带。两人冰释前嫌后，不仅会在局内解锁专属共鸣遗物（`同心炉霜`、`融雪之约`），更可在首领战中发动和解专属合体技——**「冰火交织」**。

---

### 三、核心玩法与协作机制

1. **双人同台 · 单人双控 / 局域网联机**
   - 每场战斗同时操控 **1P（青）** 与 **2P（琥珀）** 两名星行者，各自拥有独立牌组、手牌、能量与站位；单人模式随时按 `Tab` 切换前后排，局域网模式支持同一 Wi-Fi 下通过房间码直连，采用**主机权威 + 确定性核心逐帧校验**，断线可无缝重连重同步。
2. **星痕对拍 · 刻印 / 引爆 / 回响**
   - 两人的部分技能会在敌人身上留下专属颜色的「星痕」；当搭档引爆你留下的星痕时，不仅触发高额爆发与破限收益，还会返还「回响」星痕形成连环节奏。
3. **同心天球星盘（星环拨转）**
   - 打破传统静态分支路线：地图呈现为多层同心天球星盘，玩家可**直接拖动前方未走星环**，将远方心仪节点旋入金色跃迁弧中，并主动博弈天象扇区归属：
     - **星辉盛区**：战斗与宝箱金币 `+30%`，星际行商全场 `85 折`。
     - **星蚀暗区**：敌人生命 `×1.6`，但金币 `+15%` 且战后**保底 1 张稀有卡**。
     - 第三幕更引入**暗域迷雾**，支持消耗金币启动**声呐探测**永久照亮内环星位。
4. **首领星位盘与双人合体技**
   - 首领战展开专属星位盘，两人通过打出匹配条件的卡牌交替点亮星位、连成星座以削弱首领星障与压制大招；累计连星解锁**双人合体技**，并依据本场两人的配色贡献触发不同招式（双星合鸣 / 偏色绝技 / 菲尔×凛和解专属「冰火交织」冰火融爆）。
5. **伏星 · 星露 · 星魂与深度局内协作**
   - **伏星（Trap）**：预埋在自己或搭档身前的触发牌，分守护反击与火力掩护两路，未触发时可在下回合黎明兑现兜底或升级「兼得」。
   - **星露（一次性道具）**：战斗内零费使用，投赠给搭档效果 `+50%`；局外丢弃回血星露时也可即时选择给自己或搭档饮用。
   - **星魂机制**：一名角色倒下后化为星魂，仍可每回合施放「星魂之助」（护盾 / 过牌 / 刻印），存活搭档可消耗能量将其唤醒。
   - **全流程双人互动**：战后三选一支持将手牌**赠予搭档**（精英/首领支持「刷新单张」与「跳过锻星」二选一）；空间补给站提供休憩、锻星、**守夜**（替搭档换取双行动）与**共修**（互升联动牌）；星际行商支持替搭档买单与合购共鸣遗物；另有双锁星匣与「分头行动（商店∥营地）」。

---

### 四、角色介绍与构筑流派

| 角色 | 定位与武器 | 起始遗物 | 核心流派与代表卡牌 |
|---|---|---|---|
| **凛 (Rin)** | 星行者 · 冰晶巨剑<br>专属机制：**霜剑鞘**（0 费将攻击牌入鞘蓄霜，拔鞘减费并附加冻伤） | `封星环`<br>开战霜铠 2、全体冻伤 1 | **① 霜蚀 · 冻结与碎冰流**：叠满 6 层冻结顺延敌人行动，破限后触发满溢与碎冰爆发（`凛冬将至`、`凝冰锁`、`寒潮`、`冰原坠雪`、`千霜葬`、`雪国无声`）<br>**② 凝锋 · 蓄力重斩流**：积攒凝锋层数配合不耗层连斩一击破敌（`屏息`、`映月`、`断岳`、`蓄力斩·霜月`、`雪际一线`、`凛冬一断`）<br>**③ 霜铠 · 防守反击流**：逐段减伤且每回合仅衰 1 层，反冻与碎铠全体引爆（`凝甲`、`冰壳反照`、`霜镜之壁`、`碎铠·冰華`） |
| **菲尔 (Phil)** | 双枪手 · 曳光转轮<br>专属机制：**装填 / 射出转轮** + **灼烧** + **迎击** | `曳光转轮`<br>开战装填 2、首次射出刻印 2 | **① 转轮满膛爆发流**：高频装填并突破弹巢上限，满膛倾斜弹幕（`速装`、`弹链`、`连环弹巢`、`星引焰弹`、`全弹发射`、`玫瑰绽放`）<br>**② 持续灼烧满溢流**：叠高全屏灼烧、不减半与超限满溢直伤（`焚天炉心`、`永燃星核`、`火花散射`、`旋焰双枪`、`烈阳焚风`）<br>**③ 引爆支援与迎击流**：配合搭档连锁引爆回响，或以攻代守触发迎击（`连锁引信`、`焰心爆破`、`星火回响`、`交锋射击`、`枪林`） |
| **露缇亚 (Lutia)** | 见习星行者 · 星辉剑<br>专属机制：**挺身援护** + **反击** + **高额刻印引爆** | `星形发饰`<br>开战全体刻印 2 | **① 流星连斩 · 多段刻印**：高频叠满星痕并破限回能（`星落斩`、`星刻之刃`、`星律`、`星图满天`）<br>**② 星盾守誓 · 挺身反击**：吸收指向搭档的单体攻击并以盾化剑（`星盘守护`、`星垣`、`万星守誓`、`盾爆`、`星盾裁决`）<br>**③ 破晓终结 · 重引爆**：单发重爆高额回响与引爆返能（`破星斩`、`星陨连斩`、`回天星陨`） |
| **诺瓦 (Nova)** | 观星庭星图师 · 悬浮星盘<br>*（通关四幕解锁，卡池持续开发中）* | `黄铜星盘`<br>首次引爆 +1 能量 | 主打**星轨高频引爆**、**伏星阵**与**跨人能量/抽牌资源调度**（`星辉转赠`、`晨星预兆`、`星潮涌动`） |

---

### 五、快速开始

#### 环境要求
- **Node.js** `>= 18`（推荐 `v20 / v22`）

#### 安装与运行
```bash
# 1. 克隆仓库
git clone https://github.com/uryuwr/twin-sprie.git
cd twin-sprie

# 2. 安装依赖
npm install

# 3. 启动本地开发服（默认端口 5299，已内置局域网 WebSocket 中继）
npm run dev
```

打开浏览器访问 `http://localhost:5299/` 即可开始游玩！

#### 局域网双人联机（LAN Co-op）
```bash
# 构建生产包并启动局域网联机服务（监听 0.0.0.0:5301）
npm run lan
```
- 房主访问 `http://<主机局域网IP>:5301/` → **新的旅程 → 局域网 · 建房**。
- 搭档在同一局域网下打开同一地址 → **局域网 · 加入**，输入 4 位房间码即可开黑。

#### 常用构建与自动化验证命令
```bash
# 生产构建（自动校验字体子集与资源）
npm run build

# 规则核心与角色自动化单测
node tools/test_core.mjs
node tools/test_rin.mjs
node tools/test_battle.mjs
node tools/net/test_net.mjs

# 数值平衡与整幕模拟校验
node tools/sim/run.mjs --check
```

---

### 六、技术架构亮点

- **零框架极速前端**：纯原生 ES Modules + Vite，待机零 `requestAnimationFrame` 空转，省电低占用。
- **确定性核心与事件驱动视图**：`src/core` 完全脱离 DOM，同种子 + 同指令序列保证 100% 一致的事件流与校验和，同时支撑联机对账、防 SL 战中重放与上万局无头数值模拟。
- **WebGL2 全局折隙舞台 & V3 特效**：统一渲染管线、21 节骨骼角色动画、程序化冰晶/焰花/星轨 V3 特效与稀有/合体全屏 Cut-in 演出。
- **100% 程序化原创配乐与音效**：基于 D 大调五声体系离线合成各幕地图曲、双层动态战斗/首领曲与结局配乐，实现零音频素材体积的无缝循环。

---

### 七、开源与贡献说明

- 本仓库公开开源，欢迎所有人 `git clone` 体验游玩、学习架构设计与二次研究。
- **`main` 主分支受保护，不允许直接向 `main` 提交代码**；如有 Bug 修复或改进建议，请 Fork 仓库后在独立分支开发，并通过 **Pull Request** 或 **Issue** 提交审核。

---
---

## 🇬🇧 English

### 1. Overview

**Twin Spire (《星途》)** is a dual-hero cooperative roguelike deckbuilder built for the modern web, blending a **"Cosmic · Wormhole · Fantasy · Magitech"** aesthetic with a porcelain-and-gilt UI design system.  
Play solo by commanding both heroes (**Hotseat Mode**) or team up over Wi-Fi (**LAN Co-op**) with zero backend setup—powered by pure ES Modules + Vite, DOM/SVG cards & UI, a unified WebGL2 stage with skeletal animation & V3 procedural VFX, and a 100% procedurally synthesized Web Audio soundtrack.

---

### 2. Story & Four-Act Journey

During the 37th routine Starpath expedition of the **Aethera Observatory**, two Starwalkers and their talkative navigation astrolabe **Chubi** have their warp corridor torn open by an unknown force, crash-landing in an uncharted star system. To find their way home, the duo must traverse four distinct worlds, defeat each Gatekeeper, reassemble the four fragments of the **Homeward Starchart**, and face the origin of all gates—the **Starweaver Core**:

| Act | Planet / Realm | Atmosphere & Signature Twist | Gatekeeper Boss Pool |
|---|---|---|---|
| **Act I** | **Caelum Verde (翠澜星)** | Crash-landed emerald plains, luminous spore forests & floating canyons; Concentric Star Dial & Eclipse Anomaly fights | Gatekeeper Ise / Skywing / Spore Queen |
| **Act II** | **Duskstep (暮阶星)** | Perpetual twilight terraced citadel & lantern markets; Day/Night dial sectors, Twin-Scale balance & Bell Tower trials | Gatekeeper Heng / Huanmu / Qiandeng |
| **Act III** | **Abyssal Ice (渊冰星)** | Polar-night frozen ocean & sunken colonial ruins; Dark Fog map, Sonar Scan & 70-year-old distress beacons | Gatekeeper Jian / Qianxu / Frostcrown |
| **Act IV** | **Starweaver Core (织星者核心)** | Timeless astral rings & the Loom Heart; Echo events, Guardian trial & 3 endings (*Homeward*, *Twin Threads*, *The Pact*) | 1 of 3 Guardians → Final Boss **Warp & Weft (Vega)** |

#### Signature Character Arc · Phil × Rin
Pairing **Rin** and **Phil** unlocks a dedicated four-act narrative arc—evolving from prickly crash-landing banter and the buried truth of the **Seventh Training Hall** incident three years prior, to Rin draping her coat over Phil on the frozen abyss and Phil re-tying Rin's faded ribbon by the final campfire. Reconciling unlocks exclusive shared relics and their unique Boss Combo Finisher: **Ice & Fire Intertwined (「冰火交织」)**.

---

### 3. Core Gameplay & Co-op Mechanics

1. **Dual-Hero Hotseat & LAN Co-op**
   - Command **1P (Cyan)** and **2P (Amber)** simultaneously, each with independent decks, hands, energy, relics, and board positioning. Press `Tab` to switch active perspective in solo play, or host a LAN room over local Wi-Fi with host-authoritative deterministic state sync and seamless reconnect.
2. **Star Marks · Detonation & Echo**
   - Heroes imprint color-coded **Star Marks** on enemies; detonating your partner's marks unleashes amplified damage/effects and reflects **Echo** marks back for alternating co-op rhythm.
3. **Concentric Star Dial Map (`星环拨转`)**
   - No rigid node rails: **drag outer star rings live** to rotate target nodes into your golden hop arc while steering between celestial zones:
     - **Radiant Sector**: `+30%` combat & chest gold, `15%` off at the Star Merchant.
     - **Eclipse Sector**: `1.6×` enemy HP, `+15%` gold, and a **guaranteed Rare card** in post-combat rewards.
     - Act III adds **Dark Fog**, where spending gold activates **Sonar Scan** to permanently reveal hidden inner rings.
4. **Boss Constellation Board & Dual Combos**
   - Boss battles open interactive **Constellation Boards**; alternating card plays light star slots to complete shapes, weaken boss wards, and unlock **Dual Combo Finishers** whose form shifts based on each hero's constellation balance (including Phil × Rin's **Ice & Fire Intertwined** melt explosion).
5. **Traps (`伏星`), Potions (`星露`), Star Soul & Deep Run Co-op**
   - **Traps**: Place defensive counters or offensive cover-fire ahead of either hero, with dawn fallback or upgraded dual-trigger payoffs.
   - **Star Dew Potions**: Free in-combat consumables—throwing a potion to your partner boosts its effect by `+50%`; discarding a healing potion out of combat lets either hero drink it immediately.
   - **Star Soul**: A downed hero lingers as a Star Soul providing once-per-turn **Soul Aid** (Block / Draw / Mark) until revived by their partner.
   - **Co-op Run Flow**: Gift reward cards to your partner, choose between card reroll or skip-to-forge after elites/bosses, pair up at Supply Stations (**Rest / Forge / Night Watch / Co-Train**), pay for your partner or split Resonant Relics at shops, unlock Dual-Lock Chests, and Split Paths (Shop ∥ Camp).

---

### 4. Playable Heroes & Archetype Builds

| Hero | Role & Weapon | Starter Relic | Core Archetypes & Signature Cards |
|---|---|---|---|
| **Rin (凛)** | Starwalker · Crystalline Greatsword<br>Unique: **Frost Sheath** (0-cost sheath attacks to charge frost, unsheath at reduced cost with bonus Frostbite) | `Seal Ring`<br>Start with 2 Frost Armor & 1 Frostbite to all | **① Frostbite & Freeze Control**: Stack to 6 Frostbite to Freeze enemies and delay intents, then shatter (`Winter Coming`, `Ice Lock`, `Rime Tide`, `Glacier Fall`, `Thousand Frost`, `White Silence`)<br>**② Honed Edge Heavy Slash**: Bank Edge stacks and unleash free/amplified heavy strikes (`Still Breath`, `Moon Reservoir`, `Sunder Peak`, `Snow Horizon`, `Winter Sever`)<br>**③ Frost Armor Counter**: Per-hit damage reduction decaying by only 1/turn with reflective chill & AoE shatter (`Frost Plate`, `Rime Shell`, `Mirror Wall`, `Armor Bloom`) |
| **Phil (菲尔)** | Dual Gunner · Tracer Cylinder<br>Unique: **Load / Fire Cylinder** + **Burn** + **Intercept** | `Tracer Wheel`<br>Start with 2 Ammo; first Fire marks 2 | **① Full-Chamber Burst**: Load rounds, expand chamber cap, and unload rapid volleys (`Quick Load`, `Ammo Belt`, `Ammo Nest`, `Star Shells`, `Full Barrage`, `Rose Bloom`)<br>**② Burn Cap & Spill**: Raise global burn caps with non-decaying flames & overflow damage (`Furnace Heart`, `Eternal Flame`, `Spark Spray`, `Whirl Flame`, `Sun Wind`)<br>**③ Chain Detonation & Intercept**: Partner-assisted chain blasts & offensive parry-shots (`Chain Fuse`, `Heart Blast`, `Flare Echo`, `Counter Shot`, `Gun Forest`) |
| **Lutia (露缇亚)** | Apprentice Starwalker · Starlight Blade<br>Unique: **Taunt** + **Thorns** + **Heavy Detonation** | `Star Hairpin`<br>Start with 2 Marks on all enemies | **① Meteor Multi-Mark**: Rapid multi-hit mark stacking & cap energy loops (`Star Mark`, `Star Edge`, `Star Rule`, `Star Sky`)<br>**② Oath Shield & Taunt**: Redirect single-target hits from your partner and strike with block (`Astro Guard`, `Star Bastion`, `Oath Crown`, `Shield Burst`, `Shield Verdict`)<br>**③ Dawn Heavy Detonation**: High-multiplier detonation & refund finishers (`Break Star`, `Meteor Fall`, `Heaven Fall`) |
| **Nova (诺瓦)** | Astromancer · Floating Astrolabe<br>*(Unlocked after clearing Act IV; full pool WIP)* | `Brass Astrolabe`<br>First Detonation +1 Energy | Built around **High-Frequency Detonation**, **Trap Circuits**, and **Cross-Hero Energy/Draw Transfer** (`Star Gift`, `Dawn Omen`, `Star Tide`) |

---

### 5. Quick Start

#### Prerequisites
- **Node.js** `>= 18` (recommended `v20 / v22`)

#### Run Locally
```bash
# 1. Clone the repository
git clone https://github.com/uryuwr/twin-sprie.git
cd twin-sprie

# 2. Install dependencies
npm install

# 3. Start dev server (default port 5299, includes built-in LAN WebSocket relay)
npm run dev
```

Open `http://localhost:5299/` in your browser to play.

#### LAN Co-op Server (Production Build)
```bash
npm run lan
```
Host opens `http://<HOST_LAN_IP>:5301/` → **New Journey → LAN · Host**; partner joins from the same Wi-Fi using the 4-character room code.

#### Build & Automated Tests
```bash
npm run build
node tools/test_core.mjs
node tools/test_rin.mjs
node tools/test_battle.mjs
node tools/net/test_net.mjs
node tools/sim/run.mjs --check
```

---

### 6. Technical Highlights

- **Zero-Framework Web 2D Engine**: Vanilla ES Modules + Vite with zero idle `requestAnimationFrame` loops for minimal CPU footprint.
- **Deterministic Core & Event-Driven Views**: `src/core` is completely DOM-free—identical seeds and JSON command logs reproduce byte-identical event streams and checksums for LAN sync, anti-SL battle replay, and automated balance simulations.
- **Unified WebGL2 Stage & V3 VFX**: 21-bone skeletal hero/enemy rigs, procedural V3 shader VFX, and full-screen signature/combo cut-ins.
- **100% Procedural Web Audio OST**: D-major pentatonic offline-synthesized seamless loops across all acts, dynamic layered combat/boss themes, and ending music with zero external audio assets.

---

### 7. Open Source & Contribution Policy

- This repository is open for everyone to **clone, play, and study**.
- **Direct pushes to the `main` branch are restricted.** To contribute bug fixes or improvements, please fork the repository, work on a separate feature branch, and submit a **Pull Request** for review.
