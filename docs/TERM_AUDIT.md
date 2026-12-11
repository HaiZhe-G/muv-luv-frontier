# 全仓库棒球词终审报告（TERM AUDIT）

- 审计时间：2026-12-11
- 审计对象：`webgame/` 工作树全部文本源码（`js/` `css/` `html` `md` `mjs`），排除 `assets/` 二进制、`node_modules/`、`docs/BATTLE_REDESIGN.md`（术语表本身）、`tests/` 仅列档不算 bug。
- 审计依据：`docs/BATTLE_REDESIGN.md` §0 术语表（左列 = 禁用，右列 = 必须使用）。
- 审计方式：ripgrep 全量扫 + 逐命中人工分类 + 数据层运行时扫描（`DATA` 全字段）+ 真实战斗日志/结算摘要核验 + 线上部署抓取对照。
- 只读审计：除本文件外未修改任何源码。

---

## 0. 结论速览

| 维度 | 结果 |
|---|---|
| **本地源码 · 玩家可见棒球词** | **PASS · 0 命中** |
| 本地源码 · 非可见残留（注释/文档） | 2 行（P3，建议清理，不阻塞） |
| 本地源码 · `OUT` 印章 / `RUNNER` 大写 / 钻石 / 垒包 | **0 命中（PASS）** |
| 重写四文件（`js/sim/battle.js` `js/ui/battle.js` `css/battle.css` `js/data/cards.js`） | **PASS · 可见 0 命中** |
| 体育隐喻（非 §0 左列：固定赛事/赛程/主场/栄冠ナイン） | 11 行可见 + 注释若干（P2 待决） |
| **线上部署（玩家当前实际访问）** | **FAIL · 仍是旧版，77 行命中 → 阻塞** |
| **README 内嵌战斗截图** | **FAIL · 仍是旧版棒球 UI → 阻塞（文档）** |

> **一句话**：重写后的源码本身已达标（可见 0）；但**改动尚未提交/部署，线上游戏与 README 截图仍是被重写掉的旧版**，因此「对外可见 0 棒球词」这条验收目前 **FAIL 且阻塞**。

---

## 1. 总命中数

统计口径：按「命中行」计（同一行命中多个词只计 1 行）。

| 口径 | 命中行数 | 其中玩家可见 | 判定 |
|---|---:|---:|---|
| 本地源码 · §0 核心禁用词（31 词，§0 第 27 行列名） | **0** | 0 | PASS |
| 本地源码 · 术语表左列扩展词（守备/打者/抽签/上垒/清垒/直击中枢/比分板/钻石） | **2**（注释 1 + 文档 1） | 0 | PASS（建议清理） |
| 本地源码 · `OUT` 英文印章 / 大写 `RUNNER` | **0** | 0 | PASS |
| 本地源码 · 体育隐喻（赛事/赛程/主场/栄冠ナイン，**不在 §0 左列**） | 30 | 11（游戏内） | P2 待决 |
| 本地 `tests/`（旧断言与黑名单自引用） | 16 | 0 | 按任务只列档，**不算 bug** |
| **线上部署旧版** | **77**（战斗两文件 68） | 77 | **FAIL · 阻塞** |
| **README 内嵌截图**（`docs/screenshots/battle.png` `result.png`） | 2 张 | 2 张 | **FAIL · 阻塞（文档）** |
| 根目录旧抓取/旧截图（未部署） | `_remote_check.json` 2 行 + 3 张 png | 0 | P2/P3 清理 |

> 玩家可见文本命中数（本地源码）= **0**。线上旧版可见命中 = **77 行**（详见 §5）。

---

## 2. 重写四文件专项复核（用户重点）

| 文件 | 玩家可见命中 | 说明 |
|---|---:|---|
| `js/sim/battle.js` | **0** | 全量术语已落地：`交火/回合/先手阶段/后手阶段/受挫/推进带/前沿·纵深·后方据点/敌方核心/突入单位/全面突破/核心打击/防御/战场调度/预备队投入`。唯一棒球味是 1 行注释 `:145 守备权重`（非可见，P3）。 |
| `js/ui/battle.js` | **0** | 战况板/战线态势图/对比/手牌/结算全部新词；`OUT` 印章已改为 `受挫` 结算横幅（`:938-945` 显示 `进攻受挫` 等中文）。内部死代码 `:911 last.batterCache` 建议删（P3）。 |
| `css/battle.css` | **0** | 无 `钻石/垒包/比分板/OUT`；内部类名 `.btv-outcome-banner` `.btv-oc-code` `.btv-unit.runner` 属内部命名，允许。`css/battle.css:3` 是「去体育隐喻」的目标说明注释，不是违规。 |
| `js/data/cards.js` | **0** | 56 张卡，`name/desc/sourceDetail/specialText` 全字段扫描 0 命中。 |

**结论：四个重写文件无可见棒球词，无 `OUT/钻石/垒包`，PASS，不阻塞。**

### 2.1 内部字段白名单（允许保留，已核对）

| 内部名 | 位置 | 玩家界面显示 | 依据 |
|---|---|---|---|
| `battle.pitch` | `js/sim/battle.js` / `js/ui/battle.js` | 「交火 N」「第 N 次交火」 | 内部字段允许；UI 已翻译 |
| `battle.innings` | `js/sim/battle.js:1388,1701,1747,1801,1894` | 不显示（`round` 代替） | 兼容旧接口（集成测试用），§0 允许内部保留 |
| `runners / runner / stage` | `js/sim/battle.js:1163-1258`；`js/ui/battle.js:160,176,270` | 「突入单位 / 据点 I—III / 敌方核心」 | §0 第 74 行明示允许 |
| `breaks / BREAKS_PER_PHASE` | `js/sim/battle.js:37,1629` | 「受挫」 | 术语表右列 |
| `out`（局部变量） | 多处 | 不显示 | 与 `OUT` 印章无关，**误报** |

---

## 3. 本地源码逐条命中表（禁用词 + OUT/RUNNER）

扫描集合：`*.js,*.css,*.html,*.md,*.mjs`，排除 `assets/`、`node_modules/`、`docs/BATTLE_REDESIGN.md`。

### 3.1 非测试文件（全部非可见）

| # | 文件:行 | 原文 | 类型 | 玩家可见 | 建议替换 | 优先级 |
|---|---|---|---|---|---|---|
| 1 | `js/sim/battle.js:145` | `// 防御方 9 席守备权重（RNG/SNS/MOB）` | 代码注释 | 否 | `// 防御方 9 席防御权重（RNG/SNS/MOB）` | P3 |
| 2 | `js/data/README.md:31` | `**不包含**抽签/空席/编制类效果（SPEC §5 明令禁止）。` | 数据层文档 | 否 | `**不包含**随机席位调度（战场调度）/空席/编制类效果` | P3 |

> §0 核心 31 词在非测试文件中 = **0 行**。上述 2 行均为「术语表左列扩展/注释/文档」命中，不影响 PASS。

### 3.2 测试文件（按任务：列档，不算 bug）

| 文件:行 | 原文/用途 | 说明 |
|---|---|---|
| `tests/battle.test.mjs:5,24,26-28,173,175,181,185,188,318` | 禁用词黑名单常量与断言文案 | **测试自带黑名单**，故意包含全部 31 词，属元文本，保留 |
| `tests/cdp-e2e.mjs:52` | `// 自动战斗逐打席播完，最多等 30s` | 旧注释，建议改「逐交火播完」P3 |
| `tests/integration.test.mjs:66,73,80,81` | `局数 3—11` / `平均局数` | 旧测试断言文案；引擎保留 `innings` 兼容字段故仍绿；建议改「回合数」P3 |

> `tests/battle.test.mjs:25-29` 的黑名单与 §0 第 27 行 31 词**逐词一致**；该测试只扫 3 个文件 + 战斗日志 + 卡牌，**不覆盖** `screens.js/traits.js/index.html/README/css`，故抓不到 §4 的体育隐喻（建议扩展扫描面，P2）。

---

## 4. 体育隐喻残留（**不在 §0 左列**，但违背「去棒球/体育隐喻」目标）

扫描词：`赛事|赛程|主场|客场|体育|栄冠|荣冠|野球|球场|球棒|比赛`，共 30 行非元文本命中。

### 4.1 玩家可见（游戏内，11 行）— P2

| 文件:行 | 原文 | 建议替换 |
|---|---|---|
| `index.html:6` | `<title>Muv-Luv 前线部队 · 栄冠ナイン风</title>` | `<title>Muv-Luv 前线部队</title>`（或「· 日式养成风」） |
| `js/ui/screens.js:396` | `title="第 ${w} 周${mission ? ' · ' + esc(mission.name || '固定赛事') ...` | `'固定作战'` |
| `js/ui/screens.js:410` | `<i class="ei-dot ei-dot--battle"></i>固定赛事` | `固定作战` |
| `js/ui/screens.js:444` | `<div class="ei-nextbattle-k">下一场固定赛事</div>` | `下一场固定作战` |
| `js/ui/screens.js:447` | `本年度赛程已完结` | `本年度作战日程已完结` |
| `js/ui/screens.js:478` | `年間賽程` + `${schedule.length} 场固定赛事` | `年度作战日程` + `${schedule.length} 场固定作战`（顺带统一为简体） |
| `js/ui/screens.js:479` | `本年度赛程尚未生成` | `本年度作战日程尚未生成` |
| `js/ui/screens.js:510` | `固定赛事待出击` | `固定作战待出击` |
| `js/ui/screens.js:535` | `W${w} 固定赛事：` | `W${w} 固定作战：` |
| `js/data/traits.js:151` | `城市与巢穴的低空，是他的主场。` | `……是他的优势区。` |
| `js/data/traits.js:161` | `天空才是主场。` | `天空才是他的战场。` |

### 4.2 仓库文档（2 行）— P1/P2

| 文件:行 | 原文 | 建议替换 |
|---|---|---|
| `README.md:24` | `整体按《栄冠ナイン》式（日式体育养成 UI）的界面语言重做：` | `整体采用日式养成类 UI 语言重做：`（删除棒球游戏名） |
| `README.md:27` | `（月份/周格/固定赛事/事件/训练）` | `（月份/周格/固定作战/事件/训练）` |

### 4.3 注释（14 行，P3，不影响玩家）

- `js/sim/campaign.js:2,15,113,121,127,183,460,495,698`：注释中的 `赛事/赛程/比赛周` → 建议统一为 `作战/作战日程`。
- `js/ui/screens.js:1`、`css/style.css:2,7`、`css/screens.css:2`、`css/eikan.css:2`：注释中的 `栄冠ナイン` → 建议统一为 `日式养成风`。
- `tests/sim.test.mjs:15,68,80`：测试文案 `固定赛事`（测试文件，P3）。

> 说明性文字（非违规，勿改）：`js/sim/battle.js:3,15`、`js/ui/battle.js:6`、`css/battle.css:3` 均为「本设计去除体育隐喻」的说明注释。
> 内部文件名 `css/eikan.css` 与 CSS 前缀 `ei-` 来自 栄冠（Eikan）罗马字，仅内部命名、玩家不可见，可选 P3（改名成本较高）。

---

## 5. 阻塞项：线上部署与 README 截图仍是旧版（FAIL）

### 5.1 证据

1. **工作树改动未提交**：`git HEAD = aa5ff14`（2026-12-11 21:09，提交信息含 "visual battle screen"，即旧棒球版）；`git status` 显示 `js/sim/battle.js`、`js/ui/battle.js`、`css/battle.css`、`js/data/cards.js`、`js/ui/screens.js`、`js/data/traits.js`、`js/data/mecha.js`、`README.md`、`docs/SPEC.md`、`tests/battle.test.mjs` 均为 `M`，`docs/BATTLE_REDESIGN.md` 为 `??` → **重写成果尚未进入任何提交**。
2. **线上仍是旧版**：抓取 <https://haizhe-g.github.io/muv-luv-frontier/> 的 `js/ui/battle.js`（34284 字节，本地新版 51799 字节）：`上半局`×2、`打席`×13、`出局`×1、`交火`×0、`受挫`×0。
3. **旧版命中行 77 行**（按线上文件抓取实测）：

| 线上文件 | 命中行 | 代表行（旧版行号） |
|---|---:|---|
| `js/sim/battle.js` | 44 | `:10 半局制棒球`、`:11 每半局 3 出局`、`:595 上半局 = 先攻方进攻`、`:778 第 N 局上半局 · 打席 N`、`:1167 判定①未命中 → 出局`、`:1198 R4 = 全垒打`、`:1207 R4 直击中枢（全垒打）`、`:1383 共 N 局 / N 打席` |
| `js/ui/battle.js` | 24 | `:27 const HALF_CN = { top: '上半局', bottom: '下半局' }`、`:284-287 本垒/一垒 R1/二垒 R2/三垒 R3`、`:305 第 N 打席`、`:350 出局`、`:351 打席`、`:459 局数 / 打席`、`:5 未命中 OUT 印章` |
| `js/ui/screens.js` | 1 | `:47 desc: '突破防线后直击中枢时提高伤害'` |
| `js/data/traits.js` | 2 | `:198 早一个打席`、`:362 一个打席` |
| `css/battle.css` | 3 | `:4 棒球钻石垒包`、`:68 比分板`、`:404 中央钻石` |
| `README.md` | 3 | `:16 棒球式攻防`、`:24 実況力量棒球`、`:33 中央垒包与跑者头像、OUT 印章` |

> 线上 `index.html` 标题同样为「Muv-Luv 前线部队 · 栄冠ナイン风」。
> 旧版 `js/data/cards.js` 命中 0（卡牌旧版即无棒球词）。

### 5.2 README 内嵌截图（仓库公开可见）

- `docs/screenshots/battle.png`（已 tracked，1440×900）：画面标题「第 1 局 上半局 · 我方进攻」，含「出局 ○○○」「打席 1」、中央钻石垒包「本垒/一垒 R1/二垒 R2/三垒 R3」、「点击卡牌结算本打席」。
- `docs/screenshots/result.png`（已 tracked）：结算摘要「共 4 局 / 46 打席」「局数 / 打席」。
- 这两张图被 `README.md:31,35` 引用 → 公开仓库首页即可看到棒球词。
- 根目录另有旧版截图 `_shot_battle.png`、`_shot_battle_result.png`（`.gitignore` 已忽略，未部署）与旧抓取 `_remote_check.json`（untracked，`:75`「第 1 局上半局 · … 出局 打席 1」、`:79`「共 8 局 / 72 打席」）。

### 5.3 阻塞判定与修复

| 阻塞项 | 判定 | 修复动作 |
|---|---|---|
| 线上游戏仍为旧版 | **阻塞玩家可见验收** | `git add -A && git commit` 重写成果 → push → 等 GitHub Pages 部署 → 重新跑线上抓取（`交火/受挫` 出现、`上半局/打席/出局` 归零）后再验收 |
| README 战斗截图仍为旧版 | **阻塞文档验收** | 用新版重新截 `docs/screenshots/battle.png` 与 `result.png`（新 UI 应有「第 N 回合/先手阶段/受挫/战线态势图/交火」）；顺带替换 `_shot_*` 并删除/忽略 `_remote_check.json` |

> 本地源码已就绪，**阻塞点只在「提交 + 部署 + 重截」这三步发布流程**，不是代码残留。

---

## 6. 复现命令（可复核）

```powershell
# 1) 本地禁用词全量扫描（零依赖）
Get-ChildItem -Recurse -File -Include *.js,*.css,*.html,*.md,*.mjs |
  Where-Object { $_.FullName -notmatch '\\assets\\|\\node_modules\\|\\.git\\' -and $_.Name -ne 'BATTLE_REDESIGN.md' } |
  Select-String -Pattern '棒球|打席|上半局|下半局|出局|本垒|一垒|二垒|三垒|垒包|跑者|全垒打|短打|打带跑|投手|捕手|内野|外野|安打|打击率|比分|球员|打线|局数|三振|保送|盗垒|牺牲打|双杀|触击|满垒|守备|打者|抽签|上垒|清垒|直击中枢|比分板|钻石'

# 2) 引擎内置术语测试（已执行：1 pass / 0 fail）
node --test --test-name-pattern "术语检查" tests/battle.test.mjs

# 3) 数据层可见字段扫描（已执行：全部 0 禁用词）
node --input-type=module -e "import {DATA} from './js/data/index.js'; ..."

# 4) 线上版本核验
$r = Invoke-WebRequest 'https://haizhe-g.github.io/muv-luv-frontier/js/ui/battle.js' -UseBasicParsing
@('上半局','打席','出局','交火','受挫') | % { '{0}: {1}' -f $_, ([regex]::Matches($r.Content,[regex]::Escape($_)).Count) }

# 5) 确认部署落后于工作树
git status --porcelain; git log -1 --format="%h %ad %s" --date=iso
```

---

## 7. 需要修的文件与优先级汇总

| 优先级 | 文件 | 事项 |
|---|---|---|
| **P0 阻塞** | 发布流程 | 提交工作树并部署新版；否则线上玩家仍看到 77 行棒球词 |
| **P1 阻塞（文档）** | `docs/screenshots/battle.png`、`docs/screenshots/result.png`（+README 引用） | 用新版 UI 重截 |
| **P1 可见** | `index.html:6` | 标题去掉「栄冠ナイン」（棒球游戏名） |
| **P2 可见隐喻** | `js/ui/screens.js:396,410,444,447,478,479,510,535`；`js/data/traits.js:151,161`；`README.md:24,27` | `固定赛事→固定作战`、`赛程→作战日程`、`主场→优势区/战场`、删除《栄冠ナイン》 |
| **P2 防回归** | `tests/battle.test.mjs` | 把扫描面扩到 `screens.js / traits.js / index.html / README / css`，并加 `守备/抽签/栄冠ナイン/赛事/主场` |
| **P3 注释/文档** | `js/sim/battle.js:145`；`js/data/README.md:31`；`js/sim/campaign.js` 注释；`css/style.css/screens.css/eikan.css` + `js/ui/screens.js:1` 注释 | 按上表替换 |
| **P3 测试旧词** | `tests/cdp-e2e.mjs:52`；`tests/integration.test.mjs:66,73,80,81` | 打席→交火、局数→回合数 |
| **P3 内部命名** | `js/ui/battle.js:911` `last.batterCache`（全仓库唯一出现处，无写入方 = 死代码）；`css/eikan.css` 文件名/`ei-` 前缀 | 删除死代码；文件名可选 |
| **P3 杂项** | `_remote_check.json`（untracked 旧抓取）、`_shot_battle*.png` | 删除或重新生成；`.gitignore` 建议补 `_*.json` |

---

## 8. 附：数据层运行时扫描结果

```
cards=56 events=60 traits=90 mecha=21 weapons=52 enemies=8 fronts=8
DATA.cards   | banned: 0 | sports: 0
DATA.events  | banned: 0 | sports: 0
DATA.traits  | banned: 0 | sports: 主场(×2，P2 已列)
DATA.mecha   | banned: 0 | sports: 0
DATA.weapons | banned: 0 | sports: 0
DATA.enemies | banned: 0 | sports: 0
DATA.fronts  | banned: 0 | sports: 0
```

`docs/SPEC.md` 全文件禁用词 **0 命中**（已是新术语：受挫/交火/突入单位/核心打击/突破阶段 I—IV）。
