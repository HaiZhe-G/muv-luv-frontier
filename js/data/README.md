# js/data —— 游戏数据层（数据智能体维护）

本目录只放**纯数据**（ESM，无依赖、无副作用），供 core/sim/ui/战斗模块 import。
唯一入口：`import { DATA } from './js/data/index.js';`

## 文件与数量

| 文件 | 导出 | 内容 | 数量 |
|---|---|---|---|
| `fronts.js` | `fronts` | 8 条战线（烈度/拨款/补给/生源/机体国别/年战斗数） | 8 |
| `mecha.js` | `mecha` | 战术机底盘，字段 `id,name,nation,gen,year,hp,stats,slots,traits,desc` | 21 |
| `weapons.js` | `weapons` | 武装，字段 `id,name,size,type,stats,tags,desc` | 52 |
| `traits.js` | `traits` | 个人/机体特性，字段 `id,name,rarity,desc,effects,tag` | 90 |
| `cards.js` | `cards` | 战术卡，字段 `id,name,side,family,tl,primary,boost,counter,desc` | 40 |
| `events.js` | `events` | 事件，字段 `id,title,text,minYear,maxYear,front,once,weight,choices` | 60 |
| `names.js` | `names` | 7 国 `{first:[],last:[]}` 姓名池，各 ≥12 组 | 7 国 |
| `enemies.js` | `enemies` | 8 种 BETA 集群模板，字段 `id,name,role,hp,stats,desc` | 8 |
| `index.js` | `DATA` | 汇总对象 `DATA={fronts,mecha,weapons,traits,cards,events,names,enemies}` | — |

## 口径约定（与 docs/SPEC.md 对齐）

- **量纲**：机师属性 N=0—20；机体 `stats` 为 N 点加值（0—4），加到机师属性上。
- **HP 代际**：一代 170 / 二代（含 1.5、2.5）230 / 三代 320。
- **槽位**：`size` ∈ `S/M/L/XL`，`type` ∈ `BALLISTIC/ENERGY/MISSILE/MELEE/UTILITY/ARMOR/SPECIAL`，
  与 `weapons.type` 一一对应；`js/core/state.js` 按 `size+type` 自动配装。
- **武装 stats**：同样为属性加值（`{ACC:1,PWR:1,...}` 的稀疏对象），未出现的键视为 0。
- **战术卡**：`boost` 为 `{属性:值}`（单卡 ≤1 点 或 `{TL:1}`）；`counter` 为 `{克制族:加成}`（≤+2）。
  族 = `ASSAULT/FIRE/SNIPE/GUARD/RECON/C2/MOB`。
- **特性 effects** 只使用 SPEC §2.3 的效果原子：
  `stat`（属性加减）、`stress`、`fatigue`、`res`（资源）、`repair`、`injury`、`data`、`trait`、`flag`。
  **不包含**抽签/空席/编制类效果（SPEC §5 明令禁止）。
- **状态引用约束**：`mecha.traits` 引用的 MT 特性、事件 `{type:'trait'}` 引用的 T 特性，均在 `traits.js` 中存在。

## 自检命令

```bash
node -e "import('./js/data/index.js').then(m=>console.log(Object.keys(m.DATA), m.DATA.mecha.length))"
```
