# 系统 v3 设计：数值 / 周训练盘 / 装备机体 / 特性评级

> 目标：让“战术+人物+机体+装备”的特化真正影响成功率；成长变慢；周成长改为《荣冠模式》式训练盘；机体/武器像远行星号那样有槽位差异；特性与评级可视化。

## 0. 文件分工（避免冲突）

| 负责人 | 独占文件 |
|---|---|
| number-dev | `js/core/state.js`、`js/sim/training.js`、`js/sim/battle.js`（概率/数值）、`tests/num.test.mjs` |
| board-dev | 新建 `js/sim/board.js`、`js/sim/training_cards.js`；`js/sim/campaign.js`、`js/sim/base.js`；`tests/board.test.mjs` |
| mecha-dev | `js/data/mecha.js`、`js/data/weapons.js`、`js/sim/mecha.js`；新建 `js/sim/loadout.js`、`js/ui/tech_tree.js`、`css/tech_tree.css`；`tests/mecha_system.test.mjs` |
| trait-dev | `js/data/traits.js`；新建 `js/sim/rating.js`、`js/ui/trait_tip.js`、`css/trait_tip.css`；`tests/trait_rating.test.mjs` |
| Lead | `js/app.js`、`index.html`、`js/ui/screens.js` 集成、跨模块接线、发布 |
| ui-dev（后续） | `js/ui/screens.js` 的新界面接线、base/mecha/pilot 页视觉改造 |

**不要**跨文件改；需要改别人文件时先在报告里提出，由 Lead 集成。所有玩家可见文本 0 棒球词（见 `docs/BATTLE_REDESIGN.md` §0）。

## 1. 数值模型（number-dev）

### 1.1 最终属性 = 机师 + 机体 + 装备
`unitStats(state, unit)` 目标：

```
final[k] = clamp(pilot.stats[k] + chassis.stats[k] * 2 + weaponStats[k], 0, 20)
```

- 机师初始：`3 + ri(0,3)`（3—6，平均 4.5），不再是 4—8。
- 机师成长软上限：主 12 / 副 11 / 其它 10（raw）；机师 raw 0—14。
- 机体 `stats` 保持 1—4（0—10 显示），乘 2 后贡献 2—8。
- 装备贡献 1—4（1—2 件主武器）。
- 目标成型：机师约 9—12 + 机体 6—8 + 装备 2—4 = 最终 17—22（钳 20）；机师/机体贡献接近 50/50。
- `teamGrade` 阈值按最终 N 保持现有 G—S（可微调）。

### 1.2 成长变慢
- `X0_WEEK: 4.0 → 1.4—1.8`；`AUTO_TRAIN_FACTOR: 0.8 → 0.5—0.6`；`XP_PER_POINT: 5 → 8—10`。
- 目标：初始 E/F；第一年训练 +2—3 点总量；第一次战斗后最多 D-，不能直接 D。
- 战斗经验只给少量（≤0.3 点/场），不给大跳。
- 训练盘（board）会额外给卡牌成长，但总量需与 `docs` 平衡报告一致。

### 1.3 概率放大
- `CHANCE_SLOPE: 0.006 → 0.014—0.018`。
- 属性对比不再是“双方都 50—55%”：`A1-D1`/`D2-A2` 的差要能拉开 25—80% 成功率。
- 卡片/特性/装备的百分比修正提高到 3—15pp；特殊机制 6—20pp。
- 保证同档 40—60%，但特化 build 对非特化能到 65—75%，被克制能到 25—35%。
- 更新 `tests/battle.test.mjs` 或新增 `tests/num.test.mjs`：概率跨度、成长速度、机师/机体贡献比、第一年不跳 D。

## 2. 周训练盘（board-dev）

> 注意：本节是 v3 初版误解（把训练卡做成持续 1—3 周的被动卡）。**正确荣冠机制以 docs/BOARD_EIKAN_SPEC.md 为准**：卡面数字 = 推进天数 1—5，选卡后棋子沿 7 天日程格前进并结算落点。

### 2.1 数据
`state.board`（每周生成；无则不显示）：
```js
{
  year, week,
  tiles: [{ id, type, title, desc, quality, icon, duration, effects, card? }],
  selected: null,
  cards: [{ id, name, desc, durationWeeks, remainingWeeks, focus:[], weekly:{stat:+, fatigue:...}, source:'设施/重点/事件' }],
  teamFocus: ['ACC','MOB'], // 队伍整体训练重点，1—3 项
  history: []
}
```
`state.trainingCards` 可放活动卡；每周末 `tickWeek` 减少 remaining 并应用成长。

### 2.2 流程
- 每周开始（advanceWeek 前/后）生成 6—8 个格子。
- 玩家在概况页/训练盘选择一个格子；效果立即应用（抽训练卡、资源、事件等）。
- 点“推进一周”时：若未选，自动选普通格；然后周结算：训练卡成长、疲劳/压力、设施/经济、事件。
- 训练卡持续 1—3 周，显示剩余周数；同时最多 2—3 张。
- 队伍训练重点影响卡池/格子权重；设施等级影响品质/类型。

### 2.3 格子类型（至少 14 种，结合主题）
普通训练、专项特训、模拟器特训、实机演习、恢复/疗养、医疗、事件、科研、数据分析、经济/拨款、补给、机库整备、改装工坊、情报、外交、战术研习、士气/宣传、危险高收益、BETA 残骸回收、联合演习。
每类给 1—3 种变体；品质 白/蓝/紫/金。

### 2.4 设施联动
- training：白板/特训品质；simulator：模拟器特训、战术研习；rnd：科研/数据分析；medical/barracks：回复/医疗；command：事件/外交/士气；supply：经济/补给；hangar/repair：机库整备/改装。
- 基地页需要显示“本周训练盘加成/解锁格子”；设施升级改变池子。

### 2.5 UI 模块（board-dev 只做新模块，不碰 screens.js）
`js/ui/board_view.js` 导出 `renderBoard(state, actions)` / `bindBoard(root,state,actions)`，供 Lead/ui-dev 接入概况页；样式 `css/board.css`。

## 3. 装备与机体（mecha-dev）

### 3.1 槽位
- 数量/大小按机体差异大（F-4 4—5 槽，重装/后期 6—8 槽；S/M/L/XL）。
- 类型：`BALLISTIC 实弹`、`ENERGY 能量`、`MISSILE 导弹`、`MELEE 近战`、`UTILITY 辅助`、`ARMOR 装甲`、`SPECIAL 特殊`；可加 `ANY`。
- 不同机体有不同槽位组合（参考远行星号）。

### 3.2 武器
每件武器：
```js
{ id,name,size,type, stats:{ACC,PWR,MOB,RNG,SNS}, effects:[...], cardFamilies:['FIRE'], special:'...', desc }
```
- 武器 stats 进入 `unitStats`（通过 `loadout.js` 的 `weaponStats(unit)`）。
- 武器生成战术卡：`weaponCards(unit)` 返回带 `source:'装备'` 的卡（每件主武器 1—2 张，按武器类型/特殊）。
- 悬浮窗显示：名称/槽位/属性加值/特殊效果/生成卡。
- 至少 8 类武器、每类 5—10 件；现有 52 件补字段/新增。

### 3.3 机体特化/改装
- 每台基础机体 2—4 个变体：`{id,name,baseId,variantOf, variantTag:'标准/特化/改装', stats, slots, year, techNode}`
- 例：F-4 标准、F-4J 海军型、F-4E 重火力、F-4EJ 改；F-15 标准/攻击型/侦察型等。
- 科技树按国家分列、世代分层，变体折叠在原版卡内（点击展开）；参考战雷陆战科技树的连线/折叠视觉，但用自己主题。
- `js/ui/tech_tree.js` 导出 `renderTechTree(state, actions)`；不要改 screens.js；Lead/ui-dev 接入。

### 3.4 测试
- 槽位兼容、变体解锁、武器 stats 进 `unitStats`、武器卡生成、tech tree 数据完整。

## 4. 特性与评级（trait-dev）

### 4.1 特性
- 每名新兵随机 0—3 条特性；普通/稀有/传说权重；2% 左右“大奖”（传说/双稀有）。
- 特性 `score` 1—100（按 rarity/effects）；显示在 tooltip。
- 机体特性也要 tooltip：`js/ui/trait_tip.js` 提供 `traitTooltipHtml(id)`，mecha 页面/战斗单位提示使用；把机体特性 ID 补全描述/评分。
- 人物特性 tooltip 同样。

### 4.2 1—1000 星评级
- `rating.js`：`pilotRating(pilot,state)` 返回 `{stars:1..1000, grade:'E'..'S', traitScore}`。
- 公式建议：`stars = clamp(round(avgFinalStats/20*650 + traitScore*2.5 + 天赋修正),1,1000)`；E<250 / D<400 / C<550 / B<700 / A<850 / S>=850。
- 机师卡/详情显示 `★ 732 / A` + 特性评分；招募/新兵也显示。
- 新兵特性在 `createPilot` 中接线；trait-dev 提供 `rollStartingTraits(state,pilot)`，由 number-dev 在 `createPilot` 调用（协调）。

## 5. 验收
- 数值：最终属性中机师/机体接近 50/50；第一年成长 +2—3 点；概率能拉到 25—80%。
- 周盘：至少 14 种格子；训练卡有持续时间/内容；设施影响池子；base 页显示联动。
- 装备：不同机体槽位数不同；武器属性/卡/悬浮窗生效；变体折叠在科技树。
- 特性：新兵随机 0—3 特性；1—1000 星 + E—S；人物/机体特性 hover tooltip。
- 全部旧测试 + 新测试通过；真实浏览器 1440/480 无 console 错误。

