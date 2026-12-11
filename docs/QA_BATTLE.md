# 单场战斗重设计 v2「战场交战」独立验收报告（QA_BATTLE）

> 验收对象：`docs/BATTLE_REDESIGN.md` 规格 vs 当前工作树实现
> 验收角色：独立 QA（只读源码/数据/测试；本报告与临时脚本/截图是唯一写入）
> 工作目录：`F:\dl\gane project\muv-luv 1207版\webgame`
> 代码状态：工作树（`git HEAD aa5ff14` + 未提交改动）；验收时 `js/ui/battle.js` 已被 Lead 打上 `applyBusy` 修复（md5 `44dff8fa…`），引擎/数据/CSS 为 battle-dev 交付版
> 验收快照（本报告全部结论基于以下文件内容，改动后需重跑回归）：

| 文件 | md5 | mtime |
|---|---|---|
| `js/sim/battle.js` | `1a9bd45eb16e78e4eecf080a5bc2f4c0` | 2026-12-11 22:52 |
| `js/ui/battle.js` | `44dff8fa9122a22205c9a298905879b3` | 2026-12-11 23:10 |
| `css/battle.css` | `f5c6eb0371b04043ddcb7b0b4dc61c75` | 2026-12-11 22:52 |
| `js/data/cards.js` | `26dac6b851eeaf0bdcc0ab75c1d14490` | 2026-12-11 22:44 |
| `tests/battle.test.mjs` | `887fdfc1c8dc3801aba43a1c4de67e0a` | 2026-12-11 22:50 |

> 验收日期：2026-12-11 至 2026-12-12（本地时间）

---

## 0. 结论

**有条件通过（Conditional PASS）。**

- 规格 §1—§5 的**主体验收项全部落地且可用**：集结/对比先于选牌、8 张手牌 + 三来源徽章、双独立成功率、四结果、PWR 伤害、推进带→核心打击、战线态势图、自动交战到结算、0 棒球词（严格词表）。
- `node --test tests/*.test.mjs` **39/39 全绿**；真实浏览器（Chrome/CDP，1440 + 480）无 console error、无 404，手工点击与自动交战均能跑完。
- **但存在 3 个 P1 级缺陷 + 3 个 P2 级缺陷必须在对外发布前修**：
  1. **P1 引擎**：抽到「全空席位」时会出现**某方 0 单位参战**的空交火（5.7% 的交火、162/200 场受影响），引擎仍照常掷骰/计受挫，造成「激烈交火但零伤害」等无效回合。
  2. **P1 UI**：悬停 **tooltip 被战斗浮层遮住，玩家实际看不到**（`z-index` 40 < `.btv` 150，`elementFromPoint` 命中 `.btv` 内部元素）。对比面板数值叠加正常，但卡牌特殊效果文字不可见。
  3. **P1 引擎/文案**：**结算摘要理由错误**——`collapse`（战线崩溃）结束时一律显示「一方 12 单位全灭」，而实际常双方都有存活单位（实测 189/200 场都会出现该错误文案，玩家可见）。
- 结论口径：**重设计本身可验收（主体达成）；上述 P1 修复并回归后即可对外发布。**（另：线上部署与 README 旧版截图问题属 TERM_AUDIT/发布流程，不在本报告重复判定，见 §7。）

---

## 1. 逐条验收表

| # | 规格条目 | 结果 | 证据 |
|---|---|---|---|
| 1 | §0 术语：战斗可见文本 0 棒球词 | ✅ 通过 | 浏览器整页扫描 0 命中；源码/数据/README/SPEC 严格禁用词表 0 命中（仅 `js/data/README.md:31`「抽签」否定句、`js/sim/battle.js:145` 注释「守备」，见 P3-5） |
| 2 | §0 新术语落地：交火/回合/先手·后手阶段/受挫/推进带/突入单位/核心打击/战场调度/预备队 | ✅ 通过 | 战况板/集结面板/战报实测：`第 1 回合`、`先手阶段`、`受挫`、`交火`、`突入单位`、`进入战术选择（手牌 8 张）` |
| 3 | §1.1 集结阶段：双方各随机抽 3—5 出击席、中央高亮展示头像/席位/属性 | ⚠️ 部分通过 | 面板与展示 ✅（每侧抽 3—5 席、立绘/席位/ACC·MOB·PWR）；**但抽签按“席位”而非“单位”，可抽中空席，极端时某方 0 单位参战 → P1-1** |
| 4 | §1.2 对比阶段：A1/D1/A2/D2、CMD 差、进攻/防御成功率，且先于选牌 | ✅ 通过 | 浏览器：`#btv-briefing` 先出现（`cardsInDom=0`，共 9 个参战单位、6 个对比格、2 条成功率条），点「进入战术选择」后手牌才展开；每次交火结算后再次先弹集结面板（`briefingBack=true, cardsInDom=0`） |
| 5 | §1.2 公式一致（A1=0.6ACC+0.4MOB、D1=0.5RNG+0.5SNS、A2=PWR、D2=0.4RNG+0.35SNS+0.25MOB、0.006 斜率、clamp 10%—95%） | ✅ 通过 | 独立脚本按公式复算一致；`atkChance/defChance ∈ [0.10, 0.95]`；测试亦有覆盖 |
| 6 | §1.3 手牌 8 张（空席用通用卡补足、不缩手牌） | ✅ 通过 | 200 场 × 每次交火均为 8 张；浏览器手牌 8 张整；0 参战席状态下手牌仍是 8 张 |
| 7 | §1.3 每卡来源徽章 装备/职阶/通用（可带来源名） | ✅ 通过 | 实测 8/8 徽章，三种来源同手出现：`装备 · 长射程狙击炮`、`职阶 · 狙击机`、`通用 · 补给班`… |
| 8 | §1.3 悬停 tooltip：属性/成功率/伤害/特殊效果说明 | ⚠️ 部分通过 | 对比面板数值叠加 ✅（悬停「弹幕覆盖」→ `A2 +1.00`、`进攻成功率 35.7% -15.0%`；悬停「斩首行动」→ `A1 +0.6`、`-9.6%`、`×1.8`）；**浮层 tooltip 本体被遮挡不可见 → P1-2** |
| 9 | §1.4 结算：双方同时掷骰、动画、伤害数字、推进/受挫 | ✅ 通过 | 手动点牌实测：5 个伤害浮动数字（`-5/-5/-8/-7/-5`）、5 条防御光束、结果横幅「进攻受挫 受挫 +1」、30 次爆炸；HP 2040→2010；四种结果横幅均出现 |
| 10 | §1 阶段规则：3 次受挫交换阶段；双方各一阶段=1 回合；最多 10 回合 | ✅ 通过 | 日志/快照一致；`第 6 回合 先手阶段 … 受挫 2/3`；回合统计 3—10 |
| 11 | §2 四种结果：突破/进攻受挫/激烈交火/脱离接触，且与掷骰一致 | ✅ 通过 | 仿真 17,998 次交火四类齐全（受挫 4794 / 交火 6523 / 突破 3820 / 脱离 2861）；每次 `outcome` 与 `atkSuccess/defSuccess` 严格对应；浏览器结算面板四类计数齐全 |
| 12 | §2 双方独立掷骰，展示双方成功率 | ✅ 通过 | 战况板与对比面板均显示两条成功率；`last.atkRoll/defRoll` 与判定一致；异常仅「100.0%」显示舍入（P3-1） |
| 13 | §2 伤害由 PWR 决定：`round(10+PWR*2.0)*修正` / `round(8+PWR*1.4)*修正` | ✅ 通过 | 抽检 150 个伤害事件按公式（×0.30 全局修正 × 机动减伤）复算，**0 个不符**；每次交火 HP 变化与伤害事件之和**完全对账**（0 失败） |
| 14 | §2 推进：R1—R3 入推进带、满带/R4 核心打击并归零；界面显示「突入单位/据点 I—III/敌方核心」 | ✅ 通过 | 200 场仿真出现 1,276 次核心打击；浏览器自动交战观测到 `突入单位` 标记最多 3—4 个、核心节点闪红；推进文案无棒球词 |
| 15 | §3.1 每卡 `source`+`sourceDetail`，数据卡与引擎兜底都补 | ✅ 通过 | 56 张卡全部有合法 `source`（职阶 25 / 装备 17 / 通用 14）与 `sourceDetail`；手牌/预览/徽章三处一致 |
| 16 | §3.2 卡池 56+、新增特殊机制卡 ≥16、特殊类型 ≥10 | ✅ 通过 | 56 张卡；18 张特殊卡；16 种 special，全部在 `SPECIAL_META` 且可结算 |
| 17 | §3.3 特殊机制至少 10 种且真的生效 | ⚠️ 部分通过 | 16/16 都能执行并写入 `last`；逐条观测：交叉火网/电子干扰/伏击/斩首/钳形/弹幕覆盖/破甲弹/维修/数据链/超载/诱饵/定点清除/佯退/电磁脉冲/烟幕 均有可观测效果；**地形利用文案与实效不符（P2-2）、维修无人机会造成伤害（P2-1）、数据链 TL+1 未生效（P2-3）** |
| 18 | §3.4 `card.preview = { mods, specialText, source, sourceDetail }`，UI 悬停叠加 | ✅ 通过 | 8 张手牌全带 `preview.mods`（A1/A2/D1/D2/atkChance/defChance/dmgAtk/dmgDef/TL）、`specialText`、来源；数值与引擎结算路径一致（15/16 特殊机制逐条核对通过） |
| 19 | §4 中央战线态势图（非钻石）：背景美术 + 推进节点 + 突入单位标记 + 核心节点 + 三条翼线 | ✅ 通过 | `#btv-map` 430×394；背景 `assets/scenes/tactical.jpg`（1280×720 加载成功）；5 节点「我方防线/接触线/敌方前沿/敌方纵深/敌方核心」；北翼/中央/南翼；双方核心节点；突入标记（头像/机图）从两侧推进；无「钻石/本垒」等词 |
| 20 | §4 战况板：回合、阶段、受挫数、双方剩余 HP/兵力、进攻/防御成功率 | ✅ 通过 | 战况板：回合/阶段/受挫点/交火数/先手/突入单位 + 两条成功率；两翼侧栏「HP 2040/2040」「12/12 在队」 |
| 21 | §5 引擎接口：`pending.compare/atkCards/defCards/atkDraw/defDraw`、`last` 字段 | ⚠️ 部分通过 | 除 `last` **缺顶层 `R`** 外全部存在（UI 实际用 `last.advance.R`，功能不受影响 → P3-4） |
| 22 | §6 `node --test tests/*.test.mjs` 全绿 | ✅ 通过 | **39 tests / 39 pass / 0 fail**（~6.3s，含 200 场平衡测试） |
| 23 | §6 真实浏览器开战无 console 错误、自动交战可跑到结算 | ✅ 通过 | 最终一轮：`errors 0 / consoleErrors 0 / 4xx 0`；自动交战 91 次交火、7 回合、~37s 跑完并显示结算，返回战役清空 battle |
| 24 | 1440 与 480 宽度无溢出 | ✅ 通过 | 1440：`scrollWidth=clientWidth=1430`；480：`480=480`；`.btv` 内部 +14px 仅由装饰背景 `inset:-2%` 造成并被 `overflow:hidden` 裁剪（非可见溢出）；480 手牌按设计横向滚动（878 vs 464），页面无横向滚动 |

---

## 2. 执行记录（可复现）

### 2.1 单元/集成测试
```
node --test tests/*.test.mjs
→ tests 39 / pass 39 / fail 0（duration ~6.3s）
关键输出：1974 真实 newGame 200 场：胜率 59.0%；回合均值 6.25（3—10）；
5—8 回合占比 79.5%；双方伤害均值 1727 / 1700；击坠 7.8 / 6.5
```

### 2.2 独立引擎仿真（临时脚本，未写入仓库）
- 脚本：`%TEMP%\qa_battle\sim.mjs`、`quant.mjs`、`stats.mjs`、`zero_evidence.mjs`
- 规模：4 个真实 `newGame` 种子 × 各 50 场 = **200 场、18,020 次交火**
- 结果：
  - 每次交火手牌均 8 张、`source` 合法、`preview` 完整、抽席 3—5；
  - 四结果齐全；伤害/HP 逐次对账 0 失败；
  - 150 个伤害事件公式复算 0 不符（攻击 `round(10+PWR*2)*0.3*减伤`、防御 `round(8+PWR*1.4)*0.3*减伤`）；
  - 日志/摘要/卡牌文本棒球词 0 命中；
  - 结束类型：collapse 189 / decision 11 / annihilation 0（annihilation 实际不可达）；
  - 交火数：均值 **90.1**、中位 87、P90 109、最大 **203**（每回合约 13.4 次）；
  - **0 参战席**：1,024/18,020 次（5.68%），涉及 162/200 场；单场最多 108 次；其中 986/1,024 完全无伤害事件。按结果分布：交火 418、受挫 282、突破 178、脱离 146。

### 2.3 真实浏览器（Chrome 158 / CDP 9333）
- 服务：`python -m http.server 8137`（独立端口，避免与其他 Agent 共用 8123 时被重启干扰；`Network.setCacheDisabled` + `ignoreCache` 防旧模块）
- 视口：1440×900、480×900
- 脚本：`%TEMP%\qa_battle\browser.mjs`、`extra_shots.mjs`、`zero_ui.mjs`、`tooltip_z.mjs`
- 44 项断言中 40 通过；4 项“失败”经逐一复核为 **2 项测试脚本自身误报 + 2 项真实缺陷**：
  - `manual_dice_shown`：骰子 chips 只在动画中短暂更新、结算后重绘清空 → 脚本采样过晚（非产品缺陷；见 P3 备注）；
  - `auto_visuals`/`auto_damage_numbers`：脚本把 `MutationObserver` 挂在 `.btv`，而 `paint()` 每次整块替换 `.btv` → observer 随后失效（非产品缺陷；手动结算采样已证明伤害数字/光束/横幅存在）；
  - `result_summary_reason_consistent`：**真实缺陷 P1-3**；
  - 另有 `no_overflow_1440_battle` 已修正为页面级判定（装饰背景裁剪，非可见溢出）。

---

## 3. 缺陷清单（按优先级）

### P1（对外发布前必须修）

#### P1-1【引擎】0 参战席空交火：规格 §1.1 要求双方各抽 3—5 个「出击席单位」，实际可抽到全空席位

- **现象**：某一方抽签结果全是「缺编」席位 → `participants=0`；引擎照常掷骰、照常记结果/受挫，但无任何伤害，甚至「突破」也不会推进；集结面板出现「防御方 · 我方 0 单位参战」「参战 3/0」，却仍显示「防御成功率 49.0%」。
- **触发根因**：
  - `js/sim/battle.js:534-552` `drawSeats()`：`pool.push(i)` 前只排除「突入/适配期」，**不排除空席/阵亡席**（空席是刻意保留的，用于 8 张手牌补位），于是抽签可能抽到全空；
  - `js/sim/battle.js:1401-1447` `prepareEngagement()`：未对 `participants===0` 做兜底；
  - `js/sim/battle.js:1561-1571` 过滤后 `atkParticipants/defParticipants` 可为空；`buildAtkDamage/buildDefDamage`（`:1043`、`:1087`）空参战直接返回空数组 → 空结果仍被计入 `outcomeCounts`/`breaks`。
- **影响面（实测 200 场）**：1,024/18,020 次交火（5.68%）、162/200 场受影响；单场最多 108 次空交火；96% 的空交火零伤害。玩家会看到「激烈交火」却无伤害、或对着「0 参战」面板选牌。
- **复现**：`newGame(2024)` 第 1 场第 66/69 次交火（见 `zero_evidence.mjs` 输出）；浏览器按 `zero_ui.mjs` 推进到第 8 回合第 89 次交火即可截图。
- **建议修法**：`prepareEngagement` 兜底：若一方 0 参战 → 改抽 1 个存活单位（放宽适配期）或自动投入预备队；仍无可用单位则标记「本交火无接触」，不计受挫/结果并跳过；UI 同步显示「本交火无接触/缺编」而非 0/0 成功率。
- **负责**：引擎（battle-dev）主修；UI（battle-ui）补文案。

#### P1-2【UI】悬停 tooltip 被战斗浮层完整遮挡，玩家看不到

- **现象**：悬停卡牌时对比面板数值会叠加，但卡片浮层 tooltip（卡名/来源/特殊效果说明）**视觉不可见**。
- **证据**：`.btv-card-tip` 追加到 `document.body`，`position:fixed; z-index:40`；`.btv` 为 `position:fixed; z-index:150` 的不透明全屏层 → tooltip 在其下方。`elementFromPoint(tooltip 中心)` 返回 `.btv-news-line`（`hitInsideTip:false, hitInsideBtv:true`）。截图 `1440_tooltip_hover.png` 中悬停「弹幕覆盖」只有对比面板变化、无浮层。
- **影响**：规格 §1.3「悬停显示特殊效果说明」无法达成；玩家无法在选牌前读到特殊机制说明。
- **复现**：任意战斗 → 进入战术选择 → 悬停任意卡（尤其特殊卡）。
- **建议修法**：`.btv-card-tip{ z-index: 200 }`（>150），或把 tip 挂到 `.btv` 内部并按图层定位；回归 480 下不越界。
- **负责**：UI（battle-ui）/CSS。`css/battle.css:505`。

#### P1-3【引擎/文案】结算摘要理由错误：collapse 一律写成「一方 12 单位全灭」

- **现象**：结算面板摘要「我方败北（**一方 12 单位全灭**）：……我方损毁 10 台（生还 4、重伤 4、阵亡 2）」自相矛盾；实际结束时双方常仍有存活单位。
- **根因**：`js/sim/battle.js:1760-1768` `buildResult()` 中 `reason` 仅区分 `decision`，其余（含 `collapse`）一律 `'一方 12 单位全灭'`；而 `checkCollapse()`（`:1357-1377`）按「存活 ≤2 或总 HP ≤12%」提前结束，并不等于全灭。
- **影响面**：200 场中 189 场以 collapse 结束 → **95% 的战斗结算文案都是错的**（玩家可见）。
- **复现**：任意一场打到差不多的战斗 → 结算面板；或 `stats.mjs` 输出的 `summarySamples`。
- **建议修法**：按 `type` 生成理由：`collapse → “一方战线崩溃（存活 N/12、剩余 HP …）”`，`annihilation → 全灭`，`decision → 回合上限`。
- **负责**：引擎文案（battle-dev）。

### P2（本迭代应修）

#### P2-1【引擎/数据】维修无人机（DRONE）治疗同时造成伤害，违反 §3.3-9「不造成伤害」

- **证据**：仿真中 DRONE 使用 322 次，其中 **161 次**在防御/进攻成功时仍产生本方伤害事件（医疗 30 HP + 反击/进攻伤害并存）。
- **根因**：`js/sim/battle.js:943-945` 只加 `ctx.heal`；`:1567-1571` 仍按 `defSuccess` 执行 `buildDefDamage`；`:1579-1585` 另做治疗。
- **建议**：选中 DRONE 的一方在本交火跳过其伤害（或明确数据/规格改为“附带正常反击”并同步文案）。负责：引擎/数据。

#### P2-2【数据/引擎】地形利用（TERRAIN）文案与实效不一致，且 D1 +1 未实现

- **证据**：卡牌 tooltip 固定写「防御成功率 +18%，D1 +1」，但 `GEN-004/GEN-012` 是 `side:'GEN'`，进攻方手牌也能抽到；进攻方使用时 `applySpecial`（`:969-972`）实际给「进攻成功率 +9%」，且**任何情况都没有 D1 +1**（`boostToMods` 无 D1 项）。同屏 tooltip 会出现「A1 +0.2、进攻成功率 +9.1%」与「防御成功率 +18%，D1 +1」并存。
- **建议**：数据侧把地形利用改为 DEF 专属（或新增 ATK 版本文案）；引擎补 D1 +1 并按攻/防区分显示。负责：数据 + 引擎 + UI tooltip。

#### P2-3【引擎/UI】数据链「战术等级 +1」未生效，层数不显示

- **证据**：`computeCompare` 产出 `compare.tlBonus`（`js/sim/battle.js:640`）与 `persistentNotes`（`:641`），但 `resolveEngagement` 的 TL 计算（`:1493-1496`）只来自 `rollTL + ctx.tlAtkMod/defMod`，**从未读取 `tlBonus`/`persistentNotes`**；成功率 +5%/层生效 ✅，TL+1 ❌，且玩家界面看不到层数。
- **建议**：TL 计算加入 `p.compare.tlBonus`；战况板/芯片显示「数据链 ×N」；同时把 `persistentNotes` 写入战报。负责：引擎 + UI。

### P3（清理/体验，不阻塞）

| # | 缺陷 | 证据/位置 | 负责 |
|---|---|---|---|
| P3-1 | 掷骰显示舍入成 100.0%：`roll=0.9996` → `toFixed(3)` 显示 `1.000`（18,020 次中 16 次） | `js/sim/battle.js:1536`；UI `showDice` | UI/引擎 |
| P3-2 | 超载射击自损仅在进攻成功时发生；规格 §3.3-11 未限定 | `js/sim/battle.js:1573` | 引擎 |
| P3-3 | 死代码/旧命名：`mapNodeOf`（`js/ui/battle.js:324-327`）未使用、`MAP_NODE_KEYS`（`:43`）未使用、`last.batterCache`（`:923`）是遗留棒球内部命名且永远 undefined | 同上 | UI |
| P3-4 | `battle.last` 缺规格 §5 列出的顶层 `R` 字段（只有 `last.advance.R`） | `js/sim/battle.js:1523-1547`；测试/UI 未依赖 | 引擎 |
| P3-5 | 文档/注释残留：`js/data/README.md:31`「抽签」、`js/sim/battle.js:145` 注释「守备」；`index.html` 标题与 `README.md:24` 仍含《栄冠ナイン》（棒球游戏名，非 §0 禁用词表，但属体育隐喻） | 扫描结果 | 文本/文档 |
| P3-6 | 手动节奏偏重：平均 90.1 次交火/场，每次交火都需「进入战术选择→选牌」约 2 次点击（一场≈180 次点击）；自动快进约 37s | 浏览器 + 仿真 | UI/设计 |
| P3-7 | tooltip 位置在卡牌上方（底部），不在对比面板上；对比面板数值叠加已生效，但“悬停于对比面板”的规格表述未字面满足 | `js/ui/battle.js:680-702` | UI/设计确认 |
| P3-8 | 结算后骰子 chips 被重绘清空，掷骰结果只在动画中短暂可见 | `showDice` 后 `paint()` 整块重绘 | UI |
| P3-9 | README 战斗截图仍引用旧版棒球 UI（`docs/screenshots/battle.png`，21:07），公开仓库可见旧画面；线上站点亦未部署新版 | `README.md:31,35` | 发布/文档（与 TERM_AUDIT 重叠） |
| P3-10 | `annihilation` 类型在 200 场中 0 次出现（collapse 总是先触发），相关分支基本不可达 | `stats.mjs` | 引擎（设计确认） |

---

## 4. 关键复现步骤

### 4.1 P1-1 0 参战席（引擎，30 秒）
```js
// 临时脚本 node --input-type=module，路径按本机调整
import { newGame } from 'FILE:///.../js/core/state.js';
import { createBattle, battleStep } from 'FILE:///.../js/sim/battle.js';
const s = newGame(2024);
const b = createBattle(s, {});
for (let i = 0; i < 70 && !b.result; i++) {
  const p = b.pending;
  const atkP = p.atkParticipants.filter(u => u.present && u.alive).length;
  const defP = p.defParticipants.filter(u => u.present && u.alive).length;
  if (atkP === 0 || defP === 0) console.log('0 参战席!', b.round, b.phase, { atkP, defP, draws: p.atkDraw.draws.length });
  battleStep(s, b, b.hand[i % b.hand.length].uid);
}
// 预期：第 66 次交火起出现 atkP=0 或 defP=0
```
浏览器复现：起本地服务 → 开战 → 按 `%TEMP%\qa_battle\zero_ui.mjs` 用 `actions.pickCard` 快速推进 → 命中后截图 `1440_zero_participants.png`（第 8 回合第 89 次交火，「防御方 · 我方 0 单位参战」）。

### 4.2 P1-2 tooltip 被遮挡（浏览器，10 秒）
1. 开战 → 点「进入战术选择（手牌 8 张）」；
2. 悬停任意卡（推荐特殊卡「弹幕覆盖/斩首行动」）；
3. 对比面板出现 `+15.2%` 等增量，但卡牌上方**没有浮层**；控制台执行：
```js
const tip=document.querySelector('.btv-card-tip');
document.elementFromPoint(tip.getBoundingClientRect().x+10, tip.getBoundingClientRect().y+10)
// 返回 .btv 内元素（如 .btv-news-line），而非 .btv-card-tip
```

### 4.3 P1-3 结算理由错误（浏览器，打一场即可）
任意打到结束 → 结算摘要「（一方 12 单位全灭）」+「我方损毁 10 台」并存（截图 `1440_result.png`）。引擎侧：任意 `result.type==='collapse'` 且 `player.destroyed<12 && enemy.destroyed<12` 即复现（200 场中 189 场）。

### 4.4 P2 特殊机制
- 维修无人机：作为防御方选 DRONE，强制防御成功 → `last.heal` 有值且 `last.damageEvents` 仍有 `fromRole:'def'`。
- 地形利用：进攻方手牌抽到 GEN-004/GEN-012 → tooltip 同时出现「进攻成功率 +9.1%」与「防御成功率 +18%，D1 +1」。
- 数据链：使用后 `battle.effects[side].datalink=1`，下一交火 `pending.compare.tlBonus=1`，但 `last.atkTL/defTL` 计算不使用它。

---

## 5. 截图与临时产物路径

> 以下均为本机临时目录（可随时删除），报告只引用不移动仓库文件。

| 文件 | 内容 |
|---|---|
| `%TEMP%\qa_battle\1440_briefing.png` | 1440：集结/对比面板先于选牌（无手牌 DOM） |
| `%TEMP%\qa_battle\1440_hand.png` | 1440：8 张手牌 + 三来源徽章 + 对比面板 + 中央战线图 |
| `%TEMP%\qa_battle\1440_tooltip.png` | 1440：悬停后对比面板叠加（tooltip 已移出） |
| `%TEMP%\qa_battle\1440_tooltip_hover.png` | **1440：悬停中（对比面板已叠加 +15.2%，但浮层 tooltip 不可见 → P1-2 证据）** |
| `%TEMP%\qa_battle\1440_tooltip_zorder.png` | P1-2 的 z-index/命中元素截图 |
| `%TEMP%\qa_battle\1440_manual_step.png` | 手动点一张牌后的下一回合集结面板（先对比后选牌循环） |
| `%TEMP%\qa_battle\1440_mid_damage.png` | 自动交战中：突入标记、战况板受挫点、核心节点 |
| `%TEMP%\qa_battle\1440_map_markers.png` | 中央战线图上的突入单位标记（I/II/III） |
| `%TEMP%\qa_battle\1440_zero_participants.png` | **P1-1：防御方 0 单位参战 + 防御成功率 49.0% 的集结面板** |
| `%TEMP%\qa_battle\1440_result.png` | **P1-3：结算摘要「一方 12 单位全灭」+ 损毁 10 台并存** |
| `%TEMP%\qa_battle\480_briefing.png` / `480_hand.png` | 480：集结面板 / 8 张手牌横向滚动，页面无溢出 |
| `%TEMP%\qa_battle\sim_out.json` / `stats.mjs 输出` | 200 场仿真统计与缺陷计数 |
| `%TEMP%\qa_battle\node_test_after_fix.log` | Lead 修复后测试 39/39 全绿日志 |

---

## 6. 测试盲区（为什么 39/39 全绿仍有上述缺陷）

1. 测试只断言「结构存在」，不断言**每次交火至少 1 个参战单位**、双方伤害/HP 守恒（本次仿真独立验证守恒，0 失败，但应入测试）。
2. 测试用 `autoBattle`（`autoPickCard`）跑平衡，未覆盖 `participants=0` 的极端对局与手动点牌路径（`applyBusy` 曾缺失导致手动点击必然报错，但测试仍是绿的——Lead 已修，建议补手动点击回归）。
3. 测试对结算摘要只检查包含「回合/交火」与无棒球词，未校验 `summary` 与 `type/destroyed` 一致 → P1-3 漏网。
4. 测试并未逐条核对「preview 预览值 vs 引擎实际结算」（本次独立脚本 15/16 通过，暴露 STAT 的 TERRAIN/DATALINK/DRONE 偏差）。
5. 术语扫描测试只覆盖 `sim/battle.js`、`ui/battle.js`、`data/cards.js`、卡牌文本与战斗日志；未覆盖 `README/SPEC/index.html/traits.js/screens.js`（本次全仓扫描确认严格禁用词 0 命中，但 栄冠/抽签 等非表内残留未被防回归）。
6. 建议新增回归：`participants>=1`、`sum(damageEvents)+coreStrike == HP delta`、`summary` 理由与 `type` 一致性、16 种 special「使用后必有可观测效果」、manual click 链路冒烟。

---

## 7. 需要谁修（汇总）

| 优先级 | 缺陷 | 负责 |
|---|---|---|
| P1 | 0 参战席空交火 | 引擎（battle-dev）+ UI 文案 |
| P1 | tooltip 被 `.btv` 遮挡 | UI/CSS（battle-ui） |
| P1 | 结算理由「12 单位全灭」错误 | 引擎文案（battle-dev） |
| P2 | 维修无人机会造成伤害 | 引擎/数据 |
| P2 | 地形利用文案/实效不一致、D1+1 缺失 | 数据 + 引擎 + UI |
| P2 | 数据链 TL+1 未生效、层数不显示 | 引擎 + UI |
| P3 | 命中/显示/清理/节奏/文档（P3-1～P3-10） | UI / 引擎 / 文本 / 发布 |
| — | 线上部署、README 旧截图 | 发布/文档（与 `docs/TERM_AUDIT.md` 重叠，由其负责跟进） |

**修复后建议回归清单**：`node --test tests/*.test.mjs` 全绿；新增上述 6 类断言；再跑一次本报告浏览器脚本（1440/480、cache disabled）；重拍结果面板确认摘要文案；复拍 tooltip 确认浮层可见。

---

## 8. 限制与说明

- 全程只读源码/数据/测试；唯一仓库写入为本报告。临时脚本与截图都在 `%TEMP%\qa_battle\`。
- 共用 Chrome（CDP 9333）与其他 QA 会话并存；曾遇到一轮因本地 8123 服务被重启导致 `ERR_CONNECTION_REFUSED` 的无效数据，已改用独立端口 8137 + 禁缓存重跑，本报告数据均来自最终有效轮次。
- 交火数/回合数统计受选牌策略影响；报告中的 90.1 次/场来自“轮换选牌 + 特殊卡覆盖”仿真，浏览器自动交战实测 91 次 / 7 回合，与之一致。
- 平衡性（胜率 59.0% / 回合均值 6.25）沿用测试结果；手动策略差异会显著改变胜率，未在本次范围内重做平衡校准。
