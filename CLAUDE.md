# twin-spire（代号）· 双人合作爬塔肉鸽卡牌

游戏名：星途（2026-11-21 制作人定；代号 / 目录仍为 twin-spire）。玩家看得到的名字一律写「星途」（标签页标题、主菜单 Logo `src/menu/title_logo.js`、试玩包说明）；工程目录、仓库名、代码标识符、`ts_` 前缀、localStorage / 存档键都不改。

类《杀戮尖塔2》的双人合作爬塔卡牌，原神那一类二次元画风，男女玩家一起玩（不走少女风）。Web 2D：DOM / CSS / SVG 做卡牌和 UI，Canvas / WebGL 只做特效。Vite + 原生 JS（ES 模块）。

## 目录规则（用户 2026-11-20 定）
- 本工程**只放游戏相关内容**：src/（代码）、assets/（资源）、tools/（工具与测试场景）、work/（临时产物，不进仓库）。
- 需要用户确认的文档、草图、HTML，以及岗位知识库，一律放 `D:\workspace\html\doc\twin-spire\`：
  - `art/`：美术定稿（世界美术主基调_v1 = 折隙；角色、敌人、场景、地图素材与生图节点清单）
  - `ui/`：界面设计（战斗界面骨架、主流程灰盒、视觉风格_v1：选定 ② 织星白瓷）
  - `dev/`：开发契约、接入说明、审核报告
  - `design/`：玩法与系统设计
  - `knowledge/`：岗位知识库（专业子 agent 开工前先加载 skill role-knowledge）

## 继承自《墨途》（D:\workspace\html\xianxia）的硬规则
- 风格：原神那一类二次元，男女玩家都能接受；美术主基调「宇宙 · 虫洞 · 奇幻 · 科技」，战斗在「折隙」里；UI 视觉为「织星白瓷」。不用代码画人物 / 人脸：立绘、表情、人形敌人、罕见 / 稀有卡图走生图模型；UI、卡框、背景氛围、简单敌人、图标、特效走代码。划分见 doc/twin-spire/art/资产管线划分_v1.md。
- 用户对 CPU 占满非常敏感：待机不留常驻 rAF 循环；SVG filter 不做动画；浏览器测试一律走 `node tools/run.mjs <scenario>`（槽位锁，全机最多 2 个浏览器）；测试由主 agent 在实现收工后统一串行跑，子 agent 不启动测试。
- 所有审美评审由制作人本人做，子 agent 只做技术审核；UI 讨论先给可点 HTML 草图让用户选；不要小面板内部滚动条和浏览器默认滚动条。
- 品级只有一套定义（定稿后写进 src/core，禁止平行命名和硬编码颜色）。
- 数值 / 工程问题按专业岗位推荐直接定；只拿玩法、趣味、审美问用户。

## 运行
- `npm run dev`（端口 5299；已带局域网联机：中继挂在同端口的 `/lan-ws`，两台电脑打开 `http://主机IP:5299/` → 新的旅程 → 局域网 · 建房 / 加入）
- 局域网联机（生产）：`npm run lan`（= 构建 + `node tools/lan_server.mjs`，端口 5301，同时提供 dist 页面与联机中继，监听 0.0.0.0）；已构建过用 `npm run lan:serve`。只在局域网用。说明：`../doc/twin-spire/dev/局域网联机_落地_v1.md`。
- `node tools/run.mjs smoke`：冒烟测试，截图到 work/shots/
- 战斗规则与整合分别运行 `node tools/test_core.mjs`、`node tools/test_battle.mjs`。模拟受伤红线运行 `node tools/sim/run.mjs --check`。
- **总验收（每次合并后跑）：自动通关 `autoplay`**。机器人只用真鼠标 / 键盘从主菜单打到第一幕首领，查卡死、`__errors`、按钮被挡（elementFromPoint / 渲染器命中测试）、排版、战斗校验和（node 侧同一份 core 重放）、战后局内生命、联机两端校验和；输出每步日志与汇总（覆盖、事件 id、长任务、内存峰值、战斗待机 CPU），失败存 `work/autoplay/<种子>/`。推荐：`node tools/run.mjs autoplay`（缺省 SEED=1,2,17 ACTS=1：这组种子把 9 种节点与事件 4 种结构都走到；第 1 个种子按真实首局放剧情和新手提示；约 35 分钟）+ `MODE=lan SEED=1 node tools/run.mjs autoplay`（主机 + 客户端两个 context，约 20 分钟）。其他：`ACTS=2`（打到第二幕首领）、`SPEED=1`（原速演出）、`FIRST=0`（全程关剧情 / 提示）。开浏览器前可先跑决策空跑 `node tools/autoplay/dryrun.mjs`（几秒）。说明：`../doc/twin-spire/dev/自动通关测试_v1.md`。
- 由主 agent 依次运行 `node tools/run.mjs <场景名>`（通过环境变量 W、H 指定尺寸，默认 1280×720）：
  - 主流程：`run_flow`（主菜单 → 选角 → 地图 → 一场战斗 → 奖励 → 存读档；1280×720、1600×900 各一次）、`run_screens`（商店 / 营地 / 宝箱 / 分头行动 / 事件 / 精英与首领胜利 / 结算逐屏体检、1P 火枪少女、首领战顶边、刷新后继续旅程回到存档时的那一步；两种尺寸各一次）。
  - 星露（一次性道具）端到端：`node tools/run/test_items_e2e.mjs`（局内瓶位 → battleConfig → 战斗控制器 normalize → 战斗内使用 → 回放核对 → 战后写回）。
  - 存档与防 SL / 进度保护：`node tools/run/test_save.mjs`（node，几秒：每种步骤中途存读档逐位一致、随机流不前进、战斗按指令日志重放回到刷新前那一刻、重打本局 = 原局开局、局外进度不结算、旧档迁移）；浏览器 `sl_guard`（两种尺寸各一次，约 3 分钟：真鼠标进战斗打一回合 → 刷新 → 继续旅程回到同一刻、节点已锁定；胜负一出就结算、奖励页刷新不变；事件 / 商店刷新；设置 → 本局 → 重打本局；战斗中 / 地图上「回到主页」→ 继续旅程回到离开前那一刻、防误触解除；`?resume=1` 自动接着走；拦 F5 / Ctrl+R / Ctrl+W 与 beforeunload（`?guard=1`）；全屏游玩与"回到全屏"提示；页面隐藏只暂停）。自动化环境里 beforeunload 与自动接着走缺省关，`?guard=1` / `?resume=1` 打开。说明：`../doc/twin-spire/design/存档与防SL_v1.md`。
  - 伏星立牌（守护类立牌 / 进攻类准星，GPU 与低画质 DOM 两路）：浏览器 `trap_aim`（两种尺寸）；菲尔伏星实地核查 `gunner_trap_audit`。
  - 战斗：`battle_smoke`（两种尺寸各一次）、`battle_actors`（骨骼演员，两种尺寸各一次）、`battle_r2`、`battle_play`、`battle_soul`、`battle_idle_perf`（零动画帧检查带 `?powersave=1`；另量默认待机：主线程 ≤ 3%、全进程 ≤ 15% 单核）、`battle_build`（现场生产构建，经 `window.__run.quickBattle('H1')` 进战斗）。
  - node 单测：`node tools/run/test_flow.mjs`、`node tools/run/test_screens.mjs`、`node --test src/battle/stage/test/*.test.mjs`、`node src/actors/test/actors.test.mjs`（及 `assets.test.mjs`、`bundle.test.mjs`）。
  - 统一渲染（全局舞台）：`node src/render/test/render.test.mjs`（node）；浏览器 `battle_unified`（四张验收图 + 人物明度 / 饱和度 A vs D + 待机 / 帧耗；`IGPU=1 BENCH_ONLY=1` 只量集显帧耗）。调试开关 `?render=legacy` 回旧画面。说明：`../doc/twin-spire/dev/统一渲染_接入_v1.md`。
  - 世界层（血条 / 意图牌 / 伏星位 / 星痕 / 状态小标 / 跳字 / 刻环画在全局舞台上，DOM 版是不可见代理，画质 low / 无 WebGL 回退 DOM）：浏览器 `battle_wui`（前后对比截图 + 世界层断言 + 低画质回退；`IGPU=1 Q=mid W=1600 H=900` 量帧耗）、`wui_perf`（待机开 / 关拆账）；测试读 `__tsStage.world.debugList()`（`battle_lib.worldPoint / worldRect / worldItems / worldAudit`）。待机 CPU 拆账 `idle_split`，首场开战长任务 `first_battle`。说明：`../doc/twin-spire/dev/世界层迁移_落地_v1.md`。
  - 事件插画（第一幕到终幕全部事件 + 伏击 + 局外事件）：node `node tools/run/test_events.mjs`（全量覆盖、缺图报错、列出"待生图"清单：必须 / 可选）；浏览器 `event_art`（52 个事件逐个进事件页，约 1 分钟）；烘焙 `node tools/events_bake.mjs [键…]`。`src/run/ui/event_art.js`：专属生图 `EVENT_ART_KEY`、程序合成 `EVENT_ART_COMPOSED`（21 个，`assets/events/cmp_*.webp`）、借图兜底 `EVENT_ART_FALLBACK`（只剩 308，必须生图）、可选生图 `EVENT_ART_GEN_OPTIONAL`；专属图待生成清单在 `../doc/twin-spire/art/生图节点清单.md`「事件插画补缺」。**新事件缺图先试程序合成**：配置表 `tools/event_compose/config.mjs`（一句构图 + 图层：已验收生图抠件、游戏程序场景当地台、程序光效）→ `node tools/event_compose.mjs [id…] [--sheet|--sample|--assets]`；程序底图先 `W=1600 H=900 node tools/run.mjs event_compose_bg` 采一次。样本页 `../doc/twin-spire/art/事件插画合成_v1/index.html`，说明见知识库 `美术风格/工具_事件合成.md`。
  - 幕色板（进战斗按 run 的幕号切场景，不依赖地图跃迁；读档 / 局域网 / quickBattle 直进第二幕起）：node `node tools/run/test_act_palette.mjs`；浏览器 `act_palette`（v1 与 `STAGELOOK=v2` 各一遍）。战场精修 v2 挂在 `?stagelook=v2` 后（`src/render/stage_look2.js`，方法论 `../doc/twin-spire/knowledge/美术风格/方法论_战场精修.md`），缺省关闭。特效精修 v3 是战斗缺省（`src/battle/fx/vfx_look3.js`）：`LOOK3` 里的牌用精修母题，其余牌仍用原母题，绘制走 v3 着色；不再读 `?vfxlook`。显式 `vfx.look = 'v2'` 只留给对比和旧路径回归。
  - 卡面：浏览器 `cards_art`；node `node --test src/battle/cards/_test/*.test.mjs`；卡图烘焙 `node tools/cards_bake.mjs`。说明：`../doc/twin-spire/dev/卡面接入_v1.md`。
  - 星录（图鉴）：`node tools/run/test_codex.mjs`（node）；浏览器 `codex`（含文字不重叠 / 不溢出 / 不裁切 / 字号断言、敌人页三幕逐页与静止 CPU）；`?codex=all` 全解锁预览。敌人页立像是烘焙的静帧：换了演员资产 / 加了新敌人后跑 `W=1600 H=900 node tools/run.mjs codex_bake`（`ONLY_MISSING=1` 只补缺的）。说明：`../doc/twin-spire/dev/图鉴_落地_v1.md` §6。
  - 局域网联机：`node tools/net/test_net.mjs`（node，约 1 秒：协议、中继大厅、两个内存会话驱动第一幕压缩版且两端校验和全程一致、断线重连、快照重同步、真 WebSocket 冒烟）；浏览器 `lan_duo`（一个浏览器两个 context：建房 → 加入 → 选角 → 投票 → 一场战斗（同时出牌、预备可见）→ 奖励赠予 → 重打本局（一方发起、另一方确认）→ 回到主页（客户端退出房间再 ?join 回来；主机回主页、房间保留、"继续上一局"两端回到同一场））。
  - 音效 / 配乐：`node src/audio/test/audio.test.mjs`（node，170 项）；浏览器 `audio_smoke`（39 项；run.mjs 已加 `--mute-audio`）。拆账开关 `?audio=0` / `?music=0`。说明：`../doc/twin-spire/dev/音效接入_v2.md`。
  - 切入演出（双人卡 / 稀有卡 / 合体技 / 首领登场）：`node src/render/cutin/test/cutin.test.mjs`（node）；浏览器 `cutin`；立绘烘焙 `node tools/cutin_bake.mjs [key] [--rig-only]`；`?cutin=all|key|off`。说明：`../doc/twin-spire/art/切入演出方案_v1.md` §5。
  - 敌人变体 / 亚种（体型、分区换色、程序花纹、程序装饰、个体微差 + 24 个亚种）：`node src/actors/test/variant.test.mjs`、`node tools/test_subspecies.mjs`（node）；换了生图敌人的 body.png 后重算遮罩 `node tools/variant_masks.mjs`；浏览器 `enemy_variants`（两种尺寸；`IGPU=1 BENCH=1 Q=mid` 量集显帧耗）；调试 `?enc=H3&sub=1:stalker_night`；模拟对照 `--nosub`。亚种分布 / 星蚀强化亚种 / 异变遭遇（第一幕试点）：`node tools/test_sub_dist.mjs`（node）、浏览器 `anomaly`（两种尺寸：星蚀之夜节点预告 → 异变战 → 星匣 + 稀有卡；蚀光裂隙事件屏），设计 `../doc/twin-spire/design/亚种分布与强化_v1.md`。小样 `../doc/twin-spire/art/敌人变体_v1/index.html`，说明 `../doc/twin-spire/dev/敌人变体_落地_v1.md`。
  - 新手教学（啾比首次提示、首场引导、星魂现场教学）：`node tools/run/test_tutorial.mjs`（node）；浏览器 `tutorial`（两种尺寸）。自动化环境（navigator.webdriver）里提示缺省关，`?tips=1` 打开（其它场景不受影响）；星魂讲解期间 `__ts.idle()` 不会 resolve。说明：`../doc/twin-spire/dev/新手教学_落地_v1.md`。
  - 游戏名 / 主菜单 Logo「星途」：浏览器 `home_logo`（两种尺寸：标签页标题、Logo SVG、页面上无旧名、标题区不压菜单 / 全屏钮、静止零动画；三个方案 a / b / c 各截一张；`LOGO_SKETCH=<目录>` 时给草图页出实拍 jpg）。方案切换 `localStorage ts.home.logo = a|b|c`。说明：`../doc/twin-spire/ui/星途Logo_v1/方案说明.md`。
- 试玩 zip 包（拷到别的电脑解压即玩，自带 node.exe，双击「启动游戏.bat」，端口 5800，含局域网中继）：`bash tools/pack_zip.sh [后缀]` → `work/pack/twin-spire_<后缀>_<时间>.zip`。脚本会先核对字体子集，再跑 `node tools/dist_assets_check.mjs <dist>`（构建产物里资源是否齐全），最后试启动一次。
  - 资源路径规则：`new URL(..., import.meta.url)` 里不要用 `'a/' + f + '.webp'` 这种字符串拼接（Vite 分析不了，开发服能显示、打包后丢图），要用模板字符串 `` `a/${f}.webp` `` 或 `import.meta.glob`。
- 试玩说明：`../doc/twin-spire/dev/第一幕闭环_试玩说明.md`（正式入口）；调试战斗（开发模式 `/?enc=H1`）见 `../doc/twin-spire/dev/战斗原型_v1_说明.md`。
- 页面约定：启动完成置 `window.__ready = true`，运行错误收集到 `window.__errors`。


  1. 仅解锁到最高进阶（进阶 13，保留现有局外进度）

    (() => { const m = __run.flow.loadMeta(); m.ascMax = 13; m.ascLast = 13; __run.flow.saveMeta(m);
    __run.app.render(); })()