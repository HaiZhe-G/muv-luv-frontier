# 整局流程与存档回归 · 集成 QA 报告

> 范围：首开 8 页签 → 推进 52 周（事件 / 固定战斗警报 / 新战斗 UI / 自动战斗 / 结算 / 返回）→ 存读档 / 导出导入 / 旧档兼容 → 战斗边界 → 新战斗 UI 1440 与 480 实际浏览器验收。
> 性质：**只读源码，未改动任何游戏代码**；本报告与 `tests/qa-int/` 下临时脚本、`docs/screenshots/qa/` 下截图为 QA 产物。

- 日期：2026-12-11（欧洲/柏林）
- 代码状态：`git HEAD aa5ff14` + 工作树未提交改动（验收时 `js/ui/battle.js` 已含 Lead 的 `applyBusy` 修复；引擎/数据/CSS 为当前工作树版本）。缓存禁用，每次测试 `localStorage.clear()` + `Date.now()` 新档（每次运行 random seed 不同，胜负不可跨轮直接对比）。
- 浏览器：Chrome 158.0.8127.109 headless（真实 Chromium），CDP 独立 user-data-dir；`Emulation.setDeviceMetricsOverride` 1440×900 / 480×900；`Network.setCacheDisabled(true)`。
- 服务：`python -m http.server 8123 --bind 127.0.0.1`，入口 `http://127.0.0.1:8123/index.html`。
- 记录：`tests/qa-int/results/*.json`（原始断言与数据）、`tests/qa-int/*.mjs`（可复跑脚本）。

---

## 0. 总览

| 编号 | 测试项 | 结果 | 关键证据 |
|---|---|---|---|
| T1 | 首开/无存档：8 页签、桌面 1440 + 480、console/404 | ✅ 通过 | 8/8 渲染，console=0，exception=0，404=0，无破图、无横向溢出 |
| T2 | 推进 52 周完整链路（事件 VN + 战斗警报 + 8 卡 + 自动 + 结算 + 返回） | ✅ 通过（1 项环境伪报已归类） | 52 周、6 场战斗、6 个事件、6 次「出击」 |
| T3 | 保存→刷新读档一致 / 导出导入 JSON / 旧存档兼容 | ✅ 通过 | 全字段一致；导出/导入/非法导入均符合预期；旧档可玩 |
| T3b | 战斗界面「收起」后恢复路径 | ❌ 失败（P1 软锁） | 收起后无入口、保存刷新后彻底卡死 |
| T4 | 空席 / 预备投入 / 全灭重建 / 10 回合上限 / 连续 3 战 | ✅ 通过 | 全部断言通过，0 报错 |
| T5 | 新战斗 UI 视觉与交互（1440 + 480） | ⚠️ 基本通过，1 项 P1 | 双方单位/对比/双成功率/8 徽章/战线图/伤害数字均通过；**hover tooltip 被浮层遮挡** |
| T5b | 双方伤害数字 / 光束 / 掷骰 / 结果牌 | ✅ 通过 | 浮字 -5—19、+30 HP、核心打击；atk/def/core 光束；掷骰文本齐全 |

**结论：除「战斗界面收起后软锁」（BUG-1）与「手牌悬停 tooltip 被遮挡」（BUG-2）两个 P1 外，主链路（推进/事件/战斗/结算/返回/存档）未被改坏；T4 全部边界通过；80% 的新战斗 UI 要素可用。**

---

## 1. T1 · 首开 / 无存档 / 8 页签

- 清空 `localStorage` 后刷新：`window.__GAME__` 正常，1974 W27，12 单位 / 12 机师 / 9 席 / 8 资源；顶栏日期/资源/等级正常，无「正在建立部队档案」残留。
- 8 个页签（概况/机师/机体/编成/基地/战线/科技/日志）逐一点击：全部渲染成功（`.ei-page`），无「渲染出错 / 未就绪 / 启动失败 / 页面渲染失败」。
- 图片：各页 `img` 全部 `complete && naturalWidth>0`（概况 15、机师 12、机体 45、编成 24、科技 21），0 破图。
- 网络：console error=0、未捕获异常=0、HTTP 404=0、资源加载失败=0。
- 1440 与 480：`documentElement.scrollWidth === clientWidth`（1440/480 均无横向溢出），480 顶栏换行正常。
- 截图：[t1_desktop_1440_viewport](screenshots/qa/t1_desktop_1440_viewport.png) · [t1_desktop_1440_overview](screenshots/qa/t1_desktop_1440_overview.png) · [t1_mobile_480_viewport](screenshots/qa/t1_mobile_480_viewport.png) · [t1_mobile_480_overview](screenshots/qa/t1_mobile_480_overview.png)

---

## 2. T2 · 推进 52 周（1974 W27 → 1975 W27）

> 正式运行（当前代码）：`tests/qa-int/results/t2-52weeks.json`。另有一轮早期代码复跑（5 场、2 胜 3 负），作为回归对照。

### 2.1 事件弹窗（视觉小说式）
- 52 周内触发 **6 个事件**：模拟器故障、F-4「幽灵」列装、专项加练 ×1、教官的特训 ×1、新兵入队、训练事故。
- 每个弹窗均校验：`.ei-vn-modal` 存在、`.ei-vn-stage` 背景图为 `assets/scenes/*.jpg`、`.ei-vn-char` 立绘已加载、`.ei-vn-text` 有正文、**3 个 `.ei-vn-choice` 选项**、点击后弹窗关闭且事件生效（日志/资源/属性变化）。全部通过。

### 2.2 固定战斗警报与战斗链路
- 遇到 **6 次「战斗警报」**：弹窗标题=战斗警报、按钮=`出击`，点击后进入新战斗界面。
- 每场均确认：`.btv-briefing` 先出现（双方参战 3—5 席、A1/D1/A2/D2、CMD 差、参战数、进攻/防御双成功率）→ `进入战术选择（手牌 8 张）` → `.btv-card` **8 张**、来源徽章全部合法（装备/职阶/通用）→ 自动交战 → `.btv-result` → `返回战后结算` → 主界面恢复（无 `.btv`、`state.battle=null`、`#screen` 正常渲染、战斗统计 +1）。
- 手牌 8 张：6/6 场均为 8 张。
- 战斗结果（当前运行）：6 场 6 胜 0 负，回合 5—8、交火 68—97 次、自动（快进）耗时 **30—42s/场**；早期代码复跑为 5 场 2 胜 3 负（随机种子不同，胜负不作为回归判据）。

### 2.3 52 周后的整体状态
- 日期达到 **1975 W27**（绝对周推进 = 52）；`stats.stats.weeks=52`。
- 资源：资金 12,000→29,502、物资 400→1,590、备件 120→358、数据 0→134、声望 50→58（均非负）。
- 单位 12→12（战后自动整备修复）；机师 active 8 / dead 3 / injured 1。
- 8 页签在 52 周后仍可渲染、无报错；`#foot-status` 正确显示「第 52 周 · 战斗 6 场 · 胜 6 · 阵亡 3」。

### 2.4 环境伪报（非游戏缺陷）
- 本轮运行时同时有第二个 headless Chrome 以禁用缓存并发加载数百个字体/图片，`python -m http.server` 监听队列被打满，产生 3 条 `net::ERR_CONNECTION_REFUSED` 的 Log error（页面仍正常启动并跑完 52 周）。
- 同代码单浏览器复测（T1/T3/T4/T5b）：console error=0、exception=0、404=0。详见 §8 ENV-1。

- 截图：[事件/战斗主截图](screenshots/qa/t2_battle_hand_1440.png) · [集结对比](screenshots/qa/t2_battle_briefing_1440.png) · [悬停](screenshots/qa/t2_battle_hover_tooltip.png) · [结算](screenshots/qa/t2_battle_result_1440.png) · [战后主界面](screenshots/qa/t2_after_battle_main.png) · [52 周后主界面](screenshots/qa/t2_main_after_52w.png)

---

## 3. T3 · 存档回归

| 项目 | 结果 | 证据 |
|---|---|---|
| 保存→localStorage | ✅ | `muvluv_frontier_save_v1` 写入成功（16,089 字节，version=1，含 `savedAt`），与内存 state 的 year/week/resources/units/pilots/stats/log/schedule 一致 |
| 刷新→读档 | ✅ | 刷新后 `pick(state)` 深比较：year/week/资源/12 单位（hp、status、seat）/12 机师（状态、上机）/9 席/3 预备/stats/logLen/赛程 done 标记 **完全一致** |
| 导出 JSON | ✅ | 菜单导出：blob type=`application/json`，文件名 `muvluv-frontier-save-1974W37.json`，pretty-print（30,198 字节），解析后与 state 深等 |
| 导入 JSON | ✅ | 构造 `year=1990, week=12, CR=123456, REP=77` 的 JSON 经 FileReader 导入：顶栏显示「1990 年 W12」、`app.state` 与 localStorage 均为 1990/123456/77，toast「存档已导入」 |
| 非法 JSON | ✅ | 导入 `{ not valid json` → toast「导入失败：…」，状态与 localStorage 保持导入前的 1990/123456，不崩 |
| 旧存档兼容 | ✅ | 构造旧档（删除 12 名机师的 `portrait` 字段、无 `savedAt`，依据 `bec709d→aa5ff14` 的 state 差异）：1976 W20 正常读入，8 页签渲染、无破图、无报错；旧档下起真实战斗 → 8 手牌/集结对比/结算/返回全部正常 |
| 战斗中途存档序列化 | ✅ | 战斗中的 state（含 `battle.pending`、8 张手牌、`preview`）可 JSON 序列化并写回 localStorage（79,070 字节，远低于配额），读回后字段完整 |

### 3.1 旧存档构造依据
`git diff bec709d aa5ff14 -- js/core/state.js` 显示 UI/美术改版对存档结构只新增了 `pilot.portrait` 字段（`createPilot` 内）；旧档无该字段时 `pilotPortrait()` 会按 gender/id 兜底选图，因此兼容。实测 8 页签与战斗均正常。

- 截图：[刷新读档后](screenshots/qa/t3_after_reload_1440.png) · [旧存档读入后](screenshots/qa/t3_legacy_save_1440.png)

---

## 4. T3b · 战斗界面「收起」→ 软锁（❌ P1）

复现步骤（真实浏览器，已稳定复现）：
1. 新档后进入任意战斗（`actions.startBattle({})` 或战斗警报出击）。
2. 点战斗界面右上角 `×`（`#btv-close`，title「收起界面（战斗保留）」）。
3. 界面回到主界面，但 `state.battle` 仍存在；**没有任何“继续战斗/重开战斗”入口**（截图中无 `#btv-open` 之类元素）。
4. 点「推进一周」→ toast「战斗进行中，请先结束战斗」，日期不变。
5. 此时顶栏「保存」可点（浮层已收起），保存后 localStorage 内含 `battle`（76,104 字节）。
6. 刷新页面：`state.battle` 随存档恢复，但 boot 不重开战斗界面；再点推进仍被拦截 → **游戏卡死**，只能「菜单 → 重新开始（覆盖存档）」恢复。

- 归属：**UI/流程**（`js/ui/battle.js#closeBattleModal` 只收界面不结束战斗；`js/app.js` 启动/推进没有“恢复到进行中战斗”的路径；`State.saveGame` 会序列化 battle）。
- 建议：① 收起改为可恢复（主界面显示“继续战斗”按钮，或 boot 时检测 `state.battle` 自动重开战斗界面）；或 ② 收起=等同撤退并结算（并禁用保存中的 battle）；③ 若保留「收起」，至少禁止推进/保存并提示。
- 截图：[收起+刷新后的软锁画面](screenshots/qa/t3b_stuck_after_reload_1440.png)（主界面正常但顶部显示原日期，点击推进只弹「战斗进行中」）
- 数据：`tests/qa-int/results/t3b-close.json`（`verdict.softLockAfterClose=true`、`verdict.softLockAfterReload=true`）。

---

## 5. T4 · 战斗边界

| 场景 | 结果 | 实测数据 |
|---|---|---|
| 空席（P1/P2/P9 单位不可出战） | ✅ | 进攻方抽出 3 席含 1 空席（`atkDraw.empty=true`、TL 惩罚 −2），**双方手牌仍各 8 张**、来源/预览字段完整；缺编面板与属性惩罚生效；自动战斗可结算（4 回合 / 50 交火） |
| 预备队投入 | ✅ | 先制造 3 个空席，战斗内触发 **3 次「预备队投入」** 日志（含「适配期 1 次交火」），场上单位 6→9、预备队 3→0 |
| 10 回合软上限 | ✅ | 双方全员 HP=100000 强制持久战：`autoBattle` 以 `type=decision` 结束，**rounds=10**，141 次交火，日志/摘要均含「10 回合上限，按剩余战力判定」 |
| 全灭重建 | ✅ | 构造我方 12 台全毁 → `actions.finishBattle()` 走 Campaign：`stats.rebuilt=1`、`flags.rebuild=true`、新 12 台基础机、9 席 + 3 预备已编成、15 名新兵 active、12 名旧员退役、`state.battle=null`；重建后「推进一周」可继续游戏 |
| 连续 3 场战斗（真实 UI 全链路） | ✅ | 3 场均：集结/对比（9 参战单位、6 对比格）→ 8 卡 → 自动 → 结算 → 返回；stats.battles 逐场 +1（0→1→2→3），无 console/exception/404；快进耗时 34.9s / 29.8s / 33.9s，交火 86/72/82 |

- 截图：[重建后](screenshots/qa/t4_after_rebuild_1440.png) · [连续三战后](screenshots/qa/t4_after_three_battles_1440.png)
- 数据：`tests/qa-int/results/t4-boundaries.json`（overall=true）。

---

## 6. T5 · 新战斗 UI（1440 / 480 真实截图验收）

| 验收点 | 结果 | 实测 |
|---|---|---|
| 双方参战单位 | ✅ | 集结面板双方各 3—5 席、立绘/机体图 100% 加载；左右侧栏各 9 单位 + 3 预备 |
| 属性对比 | ✅ | A1 进攻 / D1 防御 / A2 火力 / D2 防御 / CMD 差 / 参战 6 格齐全 |
| 进攻/防御双成功率 | ✅ | 集结面板标签「进攻成功率（我方掷骰）/ 防御成功率（对方掷骰）」+ 数值条；战况板 chips 同步 |
| 来源徽章 | ✅ | 8 张手牌均带 `.btv-src-badge`，装备/职阶/通用三类均出现（如「装备 · 破甲弹链」「职阶 · 盾卫机」「通用 · 情报组」）；特殊卡带「特殊：xxx」 |
| 悬停 tooltip | ❌ **可见性失败（P1）** | DOM 中存在 `.btv-card-tip`、内容含「A1 +0.6 / 进攻成功率 +0.4%」、对比面板出现 `+0.60`/`+0.4%` delta、tooltip 定位在视口内——**但截图中完全看不到**：`.btv` 浮层 `z-index:150`（battle.css:27），tooltip `z-index:40`（battle.css:506）且挂在 `document.body` → 被完全遮挡 |
| 中央战线态势图 | ✅ | `scene=tactical.jpg` 背景加载成功；5 节点（我方防线/接触线/敌方前沿/敌方纵深/敌方核心）、北翼/中央/南翼、我方/敌方核心、2 条车道、标题「战线态势图」；突破后有「推进至敌方前沿」浮字 |
| 双方伤害数字 | ✅ | 手动 8 次交火实测：伤害浮字 `-5/-6/-7/-8/-9/-10/-11/-12/-13/-15/-16/-18/-19`、`+30 HP` 治疗、`推进至 敌方前沿`、`核心打击`；进攻/防御/核心三种光束（`.btv-beam`、`.btv-beam.def`、`.btv-beam.core`）均出现；掷骰 chip「掷 24.4 ≤ 50.7% → 成功」；结果牌「突破/激烈交火/脱离接触」 |
| 结算页 | ✅ | 胜/败标题、回合/交火、我方损毁/阵亡、BETA 损毁/阵亡、重伤/生还、突破/受挫/交火/脱离计数齐全；「返回战后结算」回主界面 |
| 480 宽可读性/溢出 | ⚠️ 通过（含 P3 建议） | **页面级无横向溢出**（scrollWidth=clientWidth=480）；对比格/双成功率/战线图可见；8 张手牌均在（容器 `overflow-x:auto`，8 张总宽 878px，一屏约 4 张需横滑）；`.btv-bg` 为装饰背景超宽 15px 被父级裁切；字号：成功率标签 9.5px、卡名 11px、卡面信息 8.5—11px（偏小） |

- 截图：[1440 集结对比](screenshots/qa/t5_battle_briefing_1440.png) · [1440 8 张手牌](screenshots/qa/t5_battle_hand_1440.png) · [1440 悬停（图中无 tooltip）](screenshots/qa/t5_battle_hover_tooltip.png) · [伤害动画](screenshots/qa/t5_battle_damage_fx.png) · [结算](screenshots/qa/t5_battle_result_1440.png) · [480 集结](screenshots/qa/t5_battle_480_briefing.png) · [480 手牌](screenshots/qa/t5_battle_480_hand.png) · [480 悬停](screenshots/qa/t5_battle_480_tooltip.png) · [480 结算](screenshots/qa/t5_battle_480_result.png) · [T5b 伤害](screenshots/qa/t5b_damage_fx_1440.png) · [T5b 结算](screenshots/qa/t5b_result_1440.png)
- 数据：`tests/qa-int/results/t5-battle-ui.json`、`tests/qa-int/results/t5b-damage.json`。
- 说明：T5 首轮脚本用 DOM 断言把 tooltip 误判为通过；人工查看截图后发现遮挡，已改为“可见性失败”，并以 `docs/QA_BATTLE.md` P1-2 交叉确认。

---

## 7. 缺陷清单（按优先级）

| ID | 优先级 | 归属 | 现象 | 复现/证据 | 建议 |
|---|---|---|---|---|---|
| BUG-1 | **P1** | UI / 流程（`js/ui/battle.js` + `js/app.js`） | 战斗界面「收起」后 `state.battle` 保留但无恢复入口；此时可保存，刷新后仍不重开，推进被「战斗进行中」拦截 → 软锁（仅“重新开始”可救） | §4 / t3b-close.json / [截图](screenshots/qa/t3b_stuck_after_reload_1440.png) | 增加「继续战斗」入口或 boot 自动重开；或收起即结算 |
| BUG-2 | **P1** | UI（`css/battle.css`） | 手牌悬停 tooltip 被 `.btv`（z-index:150）遮挡，玩家看不到属性/成功率/特殊效果预览（DOM 与对比面板叠加逻辑本身是对的） | §6 / [1440 截图](screenshots/qa/t5_battle_hover_tooltip.png) / [480 截图](screenshots/qa/t5_battle_480_tooltip.png) / `docs/QA_BATTLE.md` P1-2 | `.btv-card-tip{z-index:200}` 或挂到 `.btv` 内并按层定位 |
| BUG-3 | P2 | 引擎（`js/sim/battle.js#buildResult`） | `collapse`（战线崩溃，存活≤2 或总 HP≤12%）结束也写成「一方 12 单位全灭」，与实际损毁数自相矛盾（如“我方损毁 10 台…一方 12 单位全灭”） | T2/T4/T5 多场结算；`docs/QA_BATTLE.md` P1-3 同源 | 按 `type` 生成理由：collapse→“战线崩溃（存活 N/12）”、annihilation→全灭、decision→回合上限 |
| BUG-4 | P2 | UI 动画节奏 + 引擎交火密度 | 自动战斗过慢：默认动画速度 78 次交火/6 回合/场耗时 **181s**；「动画：关」仍需 **30—42s/场**；单次手动交火约 **2.9s**。SPEC 目标自动战斗 5—20s；单场交火数 68—141（多于「4—10 回合」体感预期） | T5 pacing / T4 autoMs / T2 autoMs | 默认快进或大幅压缩动画等待；评估受挫/交换阶段节奏与单场交火数上限 |
| BUG-5 | P3 | 集成层（`js/app.js`） | `importSave()`（以及 `confirmNewGame()`）后 `window.__GAME__.state` 仍指向旧对象；`app.state`、UI、localStorage 均正确，属调试/自动化句柄不一致 | T3：导入 1990 后 DOM/localStorage 正确而 `__GAME__.state` 仍 1974；`t3-save.json` `importResult.handleStale=true` | 改为 `window.__GAME__.state = app.state` 或提供 getter |
| BUG-6 | P3 | UI 响应式（`css/battle.css`） | 480 宽下成功率标签 9.5px、卡面 8.5—11px 偏小；8 张手牌总宽 878px 需横向滑动（一屏约 4 张）。**无页面级横向溢出** | T5 mobile 字段 / [480 手牌](screenshots/qa/t5_battle_480_hand.png) | 可提高关键数字/标签最小字号；手牌可考虑 2 行或更明显滚动提示 |
| ENV-1 | — | 测试环境 | 两个 headless Chrome 并行 + 禁用缓存时，本地 `http.server` 队列被打满，个别字体/图片 `ERR_CONNECTION_REFUSED`（页面仍正常）；单浏览器复测 0 | T2 §2.4 / T1/T3/T4/T5b 均为 0 | 测试环境问题，不修游戏；建议串行/单独起服务 |

> 另外：战斗专属 QA（[`docs/QA_BATTLE.md`](QA_BATTLE.md)）已独立发现 **P1 引擎：抽到全空席位时出现某方 0 单位参战的空交火（5.68% 交火）**，本次集成测试未随机命中该态（未发现因此崩溃），修复时以其报告为准。

---

## 8. 覆盖范围与限制

- 已覆盖：首开/8 页签/响应式、52 周主循环、事件、固定战斗警报、新战斗全链路、自动与手动交火、结算返回、保存/刷新/导出/导入/非法导入/旧档、战斗中存档序列化、空席/预备/全灭重建/回合上限/连续 3 战、战斗 UI 1440+480、双方伤害表现、存档后 8 页签。
- 未覆盖：1976—2001 的多年长程（本次只推进 52 周）；每场战斗逐卡手动打满（手动只打 8 次交火后自动收尾）；非 Chromium 浏览器与真机触控（480 为 Chromium 设备模拟）；战斗数值平衡统计（两次运行 2 胜 3 负 vs 6 胜 0 负，受随机 seed 影响，仅作参考）；旧档仅构造“无 `portrait`/无 `savedAt`”一种形态。

## 9. 复现

```bash
# 0) 本地服务（若未启动）
cd webgame && python -m http.server 8123 --bind 127.0.0.1
# 1) 启动独立 headless Chrome（CDP）
chrome --headless=new --remote-debugging-port=9445 --user-data-dir=C:\Temp\chrome-qa-int2 \
  --window-size=1440,900 --hide-scrollbars --disable-gpu --no-sandbox about:blank
# 2) 依次执行（缓存已在脚本内 Network.setCacheDisabled 禁用）
node tests/qa-int/t1-boot.mjs
node tests/qa-int/t2-52weeks.mjs
node tests/qa-int/t3-save.mjs
node tests/qa-int/t3b-close.mjs
node tests/qa-int/t4-boundaries.mjs
node tests/qa-int/t5-battle-ui.mjs
node tests/qa-int/t5b-damage.mjs
# 结果 JSON：tests/qa-int/results/；截图：docs/screenshots/qa/；可用 QA_URL/QA_CDP 覆盖地址
```
