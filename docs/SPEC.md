# 《Muv-Luv 前线部队》网页版 —— 开发规格（Lead 定稿，供所有开发智能体遵守）

> 目标：GitHub Pages 静态网页游戏，中文界面，无后端、无外部依赖、无构建步骤（ES Modules 直接跑）。
> 部署仓库：`HaiZhe-G/muv-luv-frontier`，地址 `https://haizhe-g.github.io/muv-luv-frontier/`
> 设计依据：`../讨论稿/05`（战斗 v17）、`../讨论稿/17`（体验校准）、`../讨论稿/07/08/09/11/12`（培养/特性/机体/数值/基地）。

## 0. 铁律

1. **纯静态**：只用 `index.html` + `css/*.css` + `js/*.js`；ES Modules；不使用 npm 包、不使用 CDN、不请求网络。
2. **中文 UI**；字体用系统字体；不引用任何图片/音频（用 CSS/SVG/emoji 表现）。
3. **可离线运行**；存档用 `localStorage`（key: `muvluv_frontier_save_v1`）。
4. **不写后端**；不做登录；不做联网。
5. **文件边界**：每个智能体只改自己负责的文件（见 §7），不得改他人文件；接口以本规格为准。
6. **可测试**：战斗/模拟核心必须是纯 JS（不碰 DOM），能被 `node --test tests/*.test.mjs` 调用。
7. 代码风格：ESM、`const/let`、2 空格、函数短小、中文注释可选；避免 `alert`/`prompt`。

## 1. 游戏循环（简化但完整）

- 时间：1974 年 W27 开始（F-4 服役），每周 1 回合，52 周/年，直到 2001 W52（樱花作战）。
- **每周**：资源结算（每月一次）→ 训练/恢复 → 随机事件（有概率）→ 固定战斗（按战线日程）→ 自动存档。
- **每年年初**：选择战线（8 选 1），不同烈度/拨款/生源/机体供给。
- **战斗**：进入战斗界面，12v12，逐交火自动结算；玩家可在每次交火从 3—5 张战术牌中选 1 张（默认自动）。
- **培养**：每名机师有训练倾向（最多 3 项属性），每周自动训练；可手动休整/模拟战；属性 0—20（G-…A+）。
- **机体**：科技树按年份自动推进；用 DATA 可提前解锁；新机体通过 UN 配给/购买/测试机获得；可改装槽位与武装。
- **基地**：9 类设施升级；影响训练、维修、医疗、收入、研发。
- **失败**：不存在失败；全灭则触发重建（新兵+基础机体，保留设施/科技），战役继续。

## 2. 数据模型（state，唯一事实源）

`js/core/state.js` 导出 `newGame(seed)`，返回：

```js
state = {
  version: 1, seed: 12345, rng: 12345,
  year: 1974, week: 27,           // 当前日期
  frontId: 'FR-01',
  resources: { CR: 12000, SUP: 400, GE: 5, FUEL: 300, PART: 120, DATA: 0, REP: 50, POL: 50 },
  base: { facilities: { hangar:1, repair:1, training:1, simulator:1, medical:1, rnd:1, barracks:1, command:1, supply:1 } },
  pilots: [Pilot],                 // 机师池（含在役/学员/伤员/退役/死亡）
  units: [Unit],                   // 单位 = 机师 + 机体；12 个主单位
  seats: { P1:unitId|null, ..., P9:unitId|null },
  reserves: [unitId, unitId, unitId],  // 3 预备
  tech: { nodes: { [nodeId]: { progress:0, unlocked:false } }, dataByNation: {US:0,SU:0,JP:0,EU:0,CN:0,IL:0,UN:0} },
  research: { points: 0 },         // 通用 DATA
  flags: {},                       // 剧情/事件标记
  log: [ { t:'1974-W27', type:'info', text:'...' } ],  // 最多 300 条
  stats: { battles:0, wins:0, losses:0, kills:0, deaths:0, rebuilt:0, weeks:0 },
  battle: null,                    // 战斗状态（进入战斗时填充）
  pendingEvents: [],               // 待弹出事件 id
  settings: { autoBattle:true, fast:false },
  tutorial: {},                    // 已看提示
}
```

### 2.1 机师 Pilot

```js
{
  id:'p1', name:'...', nation:'US'|'SU'|'JP'|'EU'|'CN'|'IL'|'UN',
  gender:'M'|'F', age:18,
  stats:{ ACC:7,PWR:7,MOB:7,RNG:7,SNS:7,CMD:7,EXE:7 },   // N 0..20
  general:{ G1:7,G2:7,G3:7,G4:7,G5:7,G6:7,G7:0,G8:7,G9:7 },// G7 是 0/1 标签
  personal:[traitId],              // 个人特性 id 数组（无条数上限）
  stress:0, fatigue:0, injuryWeeks:0,
  status:'active'|'cadet'|'injured'|'retired'|'dead',
  exp:0, missions:0, kills:0,
  focus:['ACC','MOB'],             // 训练倾向（1—3 项）
  mechId:null, seat:null,          // 派生
  bornYear: 1956,
  note:''
}
```

### 2.2 机体/单位 Unit

```js
{
  id:'u1', chassisId:'F-4', name:'F-4 幽灵', nation:'US', gen:1,
  hp:170, maxHp:170,
  stats:{ ACC:2, PWR:2, MOB:1, RNG:1, SNS:1, ANT:1 }, // 机体加值（N 点，0..4）
  traits:[mechaTraitId],
  slots:[ { id:'s1', size:'M', type:'BALLISTIC', weaponId:'WS16B' }, ... ],
  status:'ready'|'repair'|'destroyed',
  pilotId:null, seat:null,
  repairWeeks:0
}
```

### 2.3 其他数据

- `DATA.fronts`: 8 条战线，见 §3。
- `DATA.mecha`: 机体底盘（约 20 台），`{id,name,nation,gen,year,hp,stats,slots,traits,desc}`。
- `DATA.weapons`: 约 30 件，`{id,name,size,type,stats,tags,desc}`。
- `DATA.traits`: 约 80 条个人/机体特性，`{id,name,rarity,desc,effects:[...],tag}`。
- `DATA.cards`: 约 40 张战术卡，`{id,name,side:'ATK'|'DEF'|'GEN',family,tl:[lo,hi],primary,boost:{stat:val},counter:{family:bonus},desc}`。
- `DATA.events`: 约 60 个事件，`{id,title,text,minYear,maxYear,front,once,weight,choices:[{text,desc,effects:[...]}]}`。
- `DATA.names`: 各国姓名池，`{US:{first:[],last:[]}, ...}`。
- `DATA.enemies`: BETA 集群模板（8 种），用于战斗。

**效果 effects 统一格式**（事件/特性/卡牌通用，尽量简化）：
```js
{ type:'res', key:'CR', value:+500 }       // 资源加减
{ type:'stat', stat:'ACC', value:+1 }      // 机师属性（目标由上下文决定）
{ type:'stress', value:-10 }
{ type:'fatigue', value:-20 }
{ type:'trait', id:'T-001' }               // 获得特性
{ type:'flag', key:'xxx', value:true }
{ type:'repair', value:20 }                // 全体/目标单位修复
{ type:'injury', value:2 }                 // 受伤周数
{ type:'data', nation:'US', value:30 }
```

## 3. 战线（8 条）

`FR-01` 欧洲、`FR-02` 中东、`FR-03` 亚洲大陆、`FR-04` 西太平洋—日本、`FR-05` 北美—阿拉斯加、`FR-06` 苏伊士—非洲、`FR-07` 东南亚—大洋洲、`FR-08` 联合国特别任务。
每条：`{id,name,desc,intensity:1..10,funding:0.8..1.4,supply:0.8..1.4,recruit:1..5,mechaNations:['US',...],battlesPerYear:4..8}`。
烈度驱动：战斗难度、奖励、伤亡、生源质量。

## 4. 战斗规格（核心，必须忠实 v17）

- 双方各 **12 单位 = 9 席 + 3 预备**；席位 P1 火力管制机、P2 指挥机、P3 盾卫机、P4 突击手、P5 重火力手、P6 机动突击、P7 侧翼机、P8 侦察机、P9 狙击机。
- 一场战斗 = 若干回合；每回合分先手/后手阶段；每阶段 **3 次受挫**；受挫数用完换边。
- 每次交火：
  1. 从进攻方 **在席单位** 中随机调度 **3—5 个席位**（抽到空席：该方本次交火全属性 −3Δ、TL −2；已突入的席位跳过）。
  2. 从抽中席位生成 3—5 张战术卡（按席位/机体武装/特性/现场状态），玩家选 1 张（或自动）。
  3. `E = 0.5×CMD(指定者) + 0.5×avg(EXE 执行队员)`；指定者=攻方 P1 / 守方 P2（阵亡则按 CMD 最高代理）。
  4. `TL = clamp(randInt(窗口) + shift(E) − 空席2 − 压制, 1, 10)`；`shift = clamp(round(E/2), -3, +4)`。
  5. 攻防战术族克制 `K ∈ {+2,+1,0,-1,-2}`；`A = TL攻 − TL防 + K`；加成包实得系数 `clamp(1+0.15A, 0.55, 1.45)`。
  6. 判定①：`A1 = 0.6ACC+0.4MOB`（攻方参战单位均值，含机体加值），`D1=0.5RNG+0.5SNS`（防守方 9 席防御加权）；`P = clamp(0.50+0.006×(A1−D1), 0.10, 0.95)`；未命中 = 受挫（机会 −1）。
  7. 判定②：`A2 = PWR 均值`，`D2 = 0.4RNG+0.35SNS+0.25MOB`；查突破阶段概率表（内部 R4 表，见 §4.2）得突破阶段 I—IV（内部 R1—R4）。
  8. 战果：突破阶段 I/II/III 时突击位推进至前沿/纵深/后方据点，已有突入单位全体 +1 级；抵达敌方核心者发动核心打击；阶段 IV（内部 R4）= 突击位 + 推进带全体发动核心打击、突入梯队归零。
  9. 直击伤害：`20×(1+0.005×(δPWR+δMOB))×(1+0.12×N_G1/20)×rand(0.75,1.25)`，对敌方 **每个在席单位** 结算（AOE）；HP≤0 → 击坠。
  10. 击坠：HP≤0 → 先投抗伤病 `P伤=clamp(0.65−0.02ΔG8,0.20,0.95)`；未伤=生还；伤 → 投生存力 `P死=clamp(0.35−0.02ΔG9,0.05,0.85)` → 不死=重伤、死=死亡。
- 结束：一方 12 单位全毁 → 胜；或 10 回合软上限（战役层）→ 比较剩余单位/HP 判定"撤退/险胜"。
- 战斗必须输出逐条日志，供 UI 展示与调试。

### 4.2 突破阶段概率表（内部 R1—R4，v17）

> 玩家可见文案统一使用「突破阶段 I—IV」；引擎字段与本文旧表头沿用 R1—R4。

| Δ2 区间 | R1 | R2 | R3 | R4 |
|---|---|---|---|---|
| ≤−6 | 44 | 30 | 19 | 7 |
| (−6,−2] | 43 | 31 | 19 | 7 |
| (−2,+2] | 40 | 38 | 18 | 4 |
| (+2,+5] | 36 | 35 | 23 | 6 |
| (+5,+8] | 33 | 34 | 26 | 7 |
| (+8,+11] | 30 | 33 | 29 | 8 |
| >+11 | 27 | 32 | 33 | 8 |

## 5. 战术牌与特性

- 卡池按 `side`（ATK/DEF）与 `family`（ASSAULT/FIRE/SNIPE/GUARD/RECON/C2/MOB）分类；`counter` 给攻防克制。
- 单卡加成 ≤±1Δ 或 ±1TL 或 ±4pp；同方单场累计 ≤+2Δ/≤+8pp。
- 特性效果只走属性/伤害/击坠/资源等，不得改战场调度/空席/编制（简化实现：只做数值与条件加成）。
- 每名机师通用 G1—G9 + 0—N 条个人特性；机师详情里展示。

## 6. UI 结构

`index.html` 固定结构：
```
<header id="topbar"> 日期 / 资源 / 团队等级 / 按钮 </header>
<nav id="tabs"> 概况 机师 机体 编成 基地 战线 科技 日志 </nav>
<main id="screen"></main>
<div id="modal-root"></div>
<div id="toast-root"></div>
```
- 深色军事风：背景 #0d1117 / 面板 #161b22 / 钢铁蓝 #58a6ff / 警示橙 #f0883e / 成功绿 #3fb950。
- 响应式：桌面为主，窄屏可滚动。
- 每个屏幕由 `js/ui/screens.js` 的 `render<Name>(root, state, actions)` 渲染。
- 模态框由 `js/ui/modals.js` 的 `openModal(html, options)` 控制；事件/机师详情/机体详情/改装/招募/换装均用模态框。
- 战斗界面由 `js/ui/battle.js` 的 `renderBattle(root, state, battle, actions)` 渲染。

## 7. 文件所有权（严格）

| 文件/目录 | 负责人 | 内容 |
|---|---|---|
| `index.html`, `css/style.css`, `js/app.js`, `js/core/util.js`, `js/core/state.js`, `tests/integration.test.mjs`, `README.md`, `docs/SPEC.md` | Lead | 外壳、状态、路由、集成、部署 |
| `js/data/*.js` | 数据智能体 | fronts/mecha/weapons/traits/cards/events/names/enemies/index |
| `js/sim/battle.js`, `js/ui/battle.js`, `tests/battle.test.mjs` | 战斗智能体 | 战斗引擎 + 战斗界面 |
| `js/sim/campaign.js`, `js/sim/training.js`, `js/sim/base.js`, `js/sim/tech.js`, `js/sim/mecha.js`, `tests/sim.test.mjs` | 模拟智能体 | 周循环/训练/基地/科技/编成 |
| `js/ui/screens.js`, `js/ui/modals.js`, `css/screens.css` | UI 智能体 | 非战斗界面 |

## 8. 核心模块接口（必须实现这些导出）

```js
// js/core/util.js
export const clamp=(x,a,b)=>...
export const ri=(rng,a,b)=>...          // 整数
export const pick=(rng,arr)=>...
export const shuffle=(rng,arr)=>...
export function makeRng(seed){ return ()=>{...} } // mulberry32
export function grade(n){ return {label:'G-',color:'#...'} } // N 0..20
export const N_MAX=20;
export function fmt(n){...}

// js/core/state.js
import { DATA } from '../data/index.js';
export function newGame(seed=Date.now()){...} // 建 12 名机师 + 12 台一代机 + 初始资源/设施
export function saveGame(state){...}
export function loadGame(){...} // 无存档返回 null
export function teamGrade(state){...} // 9 席平均 N → G..S
export function unitStats(state, unit){...} // 机师7属性+机体加值 → {ACC..EXE, maxHp, hp}
export function log(state,text,type='info'){...}
export function addRes(state,key,value){...}

// js/sim/campaign.js
export function advanceWeek(state){...} // 推进一周：资源月结、训练、事件、战斗日程；返回 {battle:null|battleState, events:[], log:[]}
export function chooseFront(state,frontId){...}
export function finishBattle(state,result){...} // 战斗后结算（伤亡/经验/数据/资源/日程）
export function nextBattleWeek(state){...}

// js/sim/training.js
export function trainWeek(state){...}
export function setFocus(state,pilotId,stats){...}
export function restPilot(state,pilotId){...}

// js/sim/base.js
export function upgradeFacility(state,key){...}
export function resourceTick(state){...}
export function repairTick(state){...}

// js/sim/tech.js
export function techTick(state){...}
export function accelerate(state,nodeId,data){...}
export function unlockMecha(state,nodeId){...}

// js/sim/mecha.js
export function createUnit(state,chassisId,nation){...}
export function equipWeapon(state,unitId,slotId,weaponId){...}
export function assignSeat(state,unitId,seat){...}
export function autoAssign(state){...}
export function unitPower(state,unit){...}

// js/sim/battle.js
export function createBattle(state, enemy={}){...}
export function battleStep(state,battle,cardId){...} // 结算一次交火
export function autoBattle(state,battle){...} // 跑完整场
export function battleLog(battle){...}

// js/ui/screens.js
export function renderScreen(root, state, actions, tab){...}

// js/ui/modals.js
export function openModal(html, opts){...}
export function closeModal(){...}

// js/ui/battle.js
export function renderBattle(root, state, battle, actions){...}
export function openBattleModal(state, battle, actions){...}
```

`actions`（app.js 提供）：
```
advanceWeek(), advanceToEventOrBattle(), setTab(tab), save(), newGame(),
setPilotFocus(id,stats), restPilot(id), recruitPilot(), dismissPilot(id),
selectFront(id), upgradeFacility(key), buyMecha(id), equipWeapon(...), assignSeat(...),
accelerateTech(nodeId), chooseEvent(eventId, choiceIndex), startBattle(), pickCard(cardId), autoBattle(), finishBattle()
```

## 9. 验收（必须全过）

1. `node --test tests/*.test.mjs` 全部通过（至少：newGame 合法、12 单位、teamGrade、battle 4—10 回合、无崩溃、存档 round-trip、campaign 推进 52 周不崩）。
2. 打开 `index.html`（或本地静态服务器）可完整玩：新游戏 → 推进 → 事件 → 战斗 → 战后 → 培养 → 科技 → 换装 → 年末选战线 → 存档/读档。
3. 无浏览器控制台报错（至少本地用 Node 逻辑测试 + 手工检查）。
4. `git push` 后 GitHub Pages 可访问，页面能加载所有 JS/CSS。
5. 中文 UI，无图片依赖。

## 10. 时间与节奏

- 单场战斗 4—10 回合，自动战斗 5—20 秒，手动选牌约 2—5 分钟。
- 一年 52 周：约 6—10 场固定战斗 + 2—4 个事件；其余周自动训练。
- 全战役可在一晚试玩中推进到 1980 年代；提供"快速推进"按钮。
