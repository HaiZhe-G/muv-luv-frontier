// ============================================================
// js/sim/battle.js — 《Muv-Luv 前线部队》单场战斗引擎 v2「战场交战」
// 设计依据：docs/BATTLE_REDESIGN.md（v2，去体育隐喻）
//
// 结构：
//   一回合 = 先手阶段 + 后手阶段；每阶段进攻方累计 3 次「受挫」后交换；
//   每次「交火」：双方各随机调度 3—5 个出击席 → 展示集结与对比
//   （A1/D1/A2/D2/CMD 差/进攻成功率/防御成功率）→ 双方各选 1 张战术卡
//   → 双方独立掷进攻/防御成功 → 四种结果（突破/进攻受挫/激烈交火/脱离接触）
//   → 双方 PWR 伤害 → HP≤0 两段骰（生还/重伤/死亡）→ 突破推进/核心打击。
//   最多 10 回合（软上限），一方 12 单位全灭即结束。
//
// 术语：交火/回合/先手阶段/后手阶段/受挫/推进带/前沿据点/纵深据点/后方据点/
//       敌方核心/我方核心/突入单位/全面突破/核心打击/防御/战场调度/预备队投入。
// 本文件不出现任何体育隐喻词汇。
//
// 导出接口保持：createBattle / battleStep / autoBattle / battleLog / snapshot /
//   currentHand；battle.pending.compare / atkCards/defCards / atkDraw/defDraw；
//   battle.last.outcome/atkSuccess/defSuccess/atkChance/defChance/R/advance/
//   damageEvents/breakerMoves/coreStrike。
// ============================================================
import { clamp, avg, makeRng, seatLabel, SEATS } from '../core/util.js';
import { unitStats } from '../core/state.js';

// ---------- 可选数据依赖（数据模块缺失时用内置兜底） ----------
let DATA = null;
try {
  const mod = await import('../data/index.js');
  DATA = (mod && mod.DATA) ? mod.DATA : null;
} catch (e) {
  DATA = null;
}
// 装备卡/装备属性：mecha-dev 的 loadout.js（只依赖 data 层，无循环）。缺失时本地兜底。
let LOADOUT = null;
try {
  const mod = await import('../sim/loadout.js');
  LOADOUT = mod || null;
} catch (e) {
  LOADOUT = null;
}
// 特性机制执行层（v4）：条件触发型特性（战斗/训练/后勤）统一由 trait_effects.js 计算。
import {
  initBattleTraits, collectTraitMods, onBattleEvent,
  applyTraitDamageReduction, traitTryReroll, traitCrashMods, traitCoreDamageMult,
  traitAuraChance, traitTlDebuff, traitBattleNotes
} from './trait_effects.js';

// ---------- 核心常数 ----------
export const BATTLE_CONST = Object.freeze({
  MAX_ROUNDS: 10,
  MIN_ROUNDS: 3,           // 体验保护：全灭若发生在前 3 回合，按扫荡结算（保证战斗不至于 1—2 回合草草收场）
  BREAKS_PER_PHASE: 3,     // 每阶段 3 次受挫后交换阶段
  HAND_SIZE: 8,            // 玩家每回合手牌 8 张
  // 成功率（v3 概率放大：斜率 0.011→0.015；同档 40—60%，特化 build 65—75%，被克 25—35%）
  CHANCE_BASE: 0.50,
  CHANCE_SLOPE: 0.015,
  CHANCE_MIN: 0.15,
  CHANCE_MAX: 0.90,
  // 伤害（BATTLE_REDESIGN §2）
  ATK_DMG_BASE: 10,
  ATK_DMG_PWR: 3.6,   // BALANCE_BATTLE R3 替代方案：提高火力系数（真实战役玩家 PWR≈9—12，
                      // 原 2.0 在 1995—2001 会大量打满 10 回合；与 dmgScale 0.36 组合后落在 5—8 回合）
  DEF_DMG_BASE: 8,
  DEF_DMG_PWR: 2.6,
  CORE_DMG_BASE: 20,
  CORE_DMG_PWR: 0.005,
  CORE_DMG_G1: 0.12,
  CORE_DMG_VAR: [0.75, 1.25],
  // 击坠两段骰（BALANCE_BATTLE R1：单台被击毁死亡率 22.75%→≈7.2%）
  INJ_BASE: 0.45, INJ_SLOPE: 0.02, INJ_MIN: 0.20, INJ_MAX: 0.95,
  DEATH_BASE: 0.16, DEATH_SLOPE: 0.02, DEATH_MIN: 0.03, DEATH_MAX: 0.85,
  // 战术等级（R4：TL 进入成功率/伤害，CMD/EXE→E→TL 不再死链）
  TL_MIN: 1, TL_MAX: 10, TL_SHIFT_MIN: -3, TL_SHIFT_MAX: 4,
  TL_CHANCE_SLOPE: 0.010,   // 每 1 级 TL 差 → ±1pp 成功率
  TL_CHANCE_CAP: 0.08,      // TL 成功率修正上限 ±8pp
  TL_DMG_SLOPE: 0.010,      // 每 1 级 TL 差 → 伤害 ±1%
  TL_DMG_CAP: 0.10,         // TL 伤害修正上限 ±10%
  SUPPRESS_CMD_DIFF: 3,
  // 克制（cards.js 的 counter：族 → 点数；1 点 = +3pp 命中 / +6% 伤害）
  COUNTER_CHANCE: 0.03,
  COUNTER_DMG: 0.06,
  // CMD / EXE 卡片属性直接折算（TL 之外的第二条活链）；v3：单点 3pp，落在 3—15pp 卡片区间
  CMD_CHANCE: 0.030,        // 卡牌 CMD +1 → 本方成功率 +3pp
  EXE_CHANCE: 0.030,        // 卡牌 EXE +1 → 本方成功率 +3pp
  EXE_DMG: 0.020,           // 卡牌 EXE +1 → 本方伤害 +2%
  // 缺编影响
  EMPTY_STAT_DEBUFF: 3,
  EMPTY_TL_DEBUFF: 2,
  // 节奏：同一阶段最多交火次数（防止无限重复交火；5—8 回合内 ≈50—80 次交火）
  MAX_ENGAGEMENTS_PER_PHASE: 6,
  // 战场调度：3/4/5 席概率
  DRAW_WEIGHTS: [0.45, 0.35, 0.20],
  // 每张卡的属性摆动累计上限（Δ）
  SWING_CAP: 2,
  MAX_LOG: 2500,
});

// 崩溃判定：一方战力被削弱到无法维持战线时结束（避免残局拖到回合计时）
export const BATTLE_TUNING = {
  dmgScale: 0.36,     // 全局伤害修正（BALANCE_BATTLE R3：0.30→0.36；配合 ATK/DEF_DMG_PWR 上调达到 5—8 回合）
  coreScale: 1.00,    // 核心打击修正
  collapseUnits: 2,   // 存活单位 ≤ 此值视为战线崩溃
  collapseHpRatio: 0.12, // 或剩余总 HP ≤ 12%
};

export const ENEMY_SCALING = {
  yearStart: 1974, yearEnd: 2001,
  hp1974: 1.00, hp2001: 1.25,     // R2：压缩后期血量涨幅（1.60→1.25）
  stat1974: 0.94, stat2001: 1.15, // R2：压缩后期属性涨幅（1.35→1.15）
  tierPenalty: 0.90,              // R2：越级敌人逐级缩放（0.86→0.90），替代年份硬过滤
  intensityStat: 0.024,           // R8：烈度感知翻倍
  intensityHp: 0.020,
  // BALANCE_BATTLE R2：任务等级难度带（C/B/A/S = -1/0/1/2）。
  // 高等级任务不只是换高级集群池：整支 BETA 集群的「总 HP / 我方总 HP」按等级带校准，
  // 这样玩家换装/成长后难度带不会断崖，同时机师属性成长仍然通过属性链路生效。
  // 比例为「二次曲线」：base + lin*t + quad*t²（t=1974→2001 进度），用于跟随玩家代际/换装节奏。
  gradeHpRatio: {
    '-1': { base: 1.02, lin: 0.00, quad: 0.10 },
    '0': { base: 1.00, lin: 0.00, quad: 0.12 },
    '1': { base: 0.88, lin: 0.00, quad: 0.10 },
    '2': { base: 0.84, lin: 0.00, quad: 0.10 },
  },
  gradeStat: { '-1': 1.08, '0': 1.05, '1': 1.10, '2': 1.12 },
  gradeStatGrowth: { '-1': 0.50, '0': 0.40, '1': 0.30, '2': 0.15 },
  // v3 同档校准：新最终属性模型（机体×2 + 装备）下 BETA 模板整体偏低；
  // 加值随年份按 t² 从 statOffset1974 升到 statOffset2001，让各年代同档胜率保持 40—70%。
  statOffset1974: 0.5,
  statOffset2001: 6.0,
};

// 突破阶段 I—IV 概率表（原 R4 表；内部仍用 R1—R4 表示 4 级突破）
export const ADVANCE_TABLE = Object.freeze([
  { max: -6, p: [44, 30, 19, 7] },
  { max: -2, p: [43, 31, 19, 7] },
  { max: 2, p: [40, 38, 18, 4] },
  { max: 5, p: [36, 35, 23, 6] },
  { max: 8, p: [33, 34, 26, 7] },
  { max: 11, p: [30, 33, 29, 8] },
  { max: Infinity, p: [27, 32, 33, 8] },
]);

// 4 种交战结果
export const OUTCOMES = Object.freeze({
  BREAKTHROUGH: 'breakthrough', // 突破
  COUNTERED: 'countered',       // 进攻受挫
  CLASH: 'clash',               // 激烈交火
  DISENGAGE: 'disengage',       // 脱离接触
});
export const OUTCOME_LABEL = Object.freeze({
  breakthrough: '突破',
  countered: '进攻受挫',
  clash: '激烈交火',
  disengage: '脱离接触',
});

// 战术族
export const FAMILY_LABEL = Object.freeze({
  CHG: '突进', FIR: '火力压制', SNP: '点杀', REC: '侦察索敌',
  GRD: '阵形拦截', C2: '指挥支援', SPC: '特殊',
  ASSAULT: '突进', FIRE: '火力压制', SNIPE: '点杀', GUARD: '阵形拦截',
  RECON: '侦察索敌', MOB: '机动',
});
const FAMILY_ALIAS = Object.freeze({
  ASSAULT: 'CHG', FIRE: 'FIR', SNIPE: 'SNP', GUARD: 'GRD', RECON: 'REC', C2: 'C2', MOB: 'CHG',
  CHG: 'CHG', FIR: 'FIR', SNP: 'SNP', REC: 'REC', GRD: 'GRD', SPC: 'SPC',
});
function canonFamily(f) {
  if (!f) return 'CHG';
  const key = String(f).toUpperCase();
  if (FAMILY_ALIAS[key]) return FAMILY_ALIAS[key];
  return FAMILY_LABEL[key] ? key : 'CHG';
}

// 席位 → 战术族（进攻/防御）
const SEAT_ATK_FAMILY = Object.freeze({
  P1: 'C2', P2: 'C2', P3: 'GRD', P4: 'CHG', P5: 'FIR',
  P6: 'CHG', P7: 'SPC', P8: 'REC', P9: 'SNP',
});
const SEAT_DEF_FAMILY = Object.freeze({
  P1: 'C2', P2: 'C2', P3: 'GRD', P4: 'CHG', P5: 'FIR',
  P6: 'CHG', P7: 'GRD', P8: 'REC', P9: 'SNP',
});
const FAMILY_PRIMARY = Object.freeze({
  CHG: 'MOB', FIR: 'PWR', SNP: 'RNG', REC: 'SNS', GRD: 'SNS', C2: 'CMD', SPC: 'ACC',
});
const FAMILY_SECOND = Object.freeze({
  CHG: 'ACC', FIR: 'ACC', SNP: 'ACC', REC: 'RNG', GRD: 'MOB', C2: 'CMD', SPC: 'MOB',
});

// 防御方 9 席守备权重（RNG/SNS/MOB）
const DEF_WEIGHTS = Object.freeze({
  P1: { RNG: 1.4, SNS: 1.2, MOB: 0.6 },
  P2: { RNG: 0.8, SNS: 1.4, MOB: 0.8 },
  P3: { RNG: 0.6, SNS: 0.8, MOB: 1.0 },
  P4: { RNG: 0.6, SNS: 0.6, MOB: 1.2 },
  P5: { RNG: 1.6, SNS: 0.7, MOB: 0.5 },
  P6: { RNG: 0.7, SNS: 0.8, MOB: 1.6 },
  P7: { RNG: 1.0, SNS: 1.2, MOB: 1.3 },
  P8: { RNG: 0.8, SNS: 2.0, MOB: 1.0 },
  P9: { RNG: 1.9, SNS: 1.3, MOB: 0.6 },
});

export const CLUSTER_NAMES = Object.freeze({
  P1: '照射管制集群', P2: '上位统御集群', P3: '障壁集群', P4: '突进集群',
  P5: '要击集群', P6: '战车集群', P7: '兵士集群', P8: '索敌集群', P9: '重激光集群',
});

// 特殊机制元数据（UI tooltip / 日志用）
// 数值按 v3 概率放大重标定：特殊机制成功率修正收进 6—20pp，单卡摆动 ≤1 档 / 小倍率，无「陷阱卡」。
export const SPECIAL_META = Object.freeze({
  CROSSFIRE: { name: '交叉火网', desc: '参战 ≥2 时，本方成功率 +8%、伤害 ×1.15' },
  JAM: { name: '电子干扰', desc: '敌方成功率 −8%、战术等级 −2' },
  SMOKE: { name: '烟幕规避', desc: '防御成功率 +10%，进攻方本回合无法推进' },
  AMBUSH: { name: '伏击', desc: '防御成功率 +10%，反击伤害 ×1.15' },
  DECAP: { name: '斩首行动', desc: '进攻成功率 −6%，伤害 ×1.35，优先打击敌方指挥/侦察单位' },
  PINCER: { name: '钳形攻势', desc: '参战 ≥3 时，进攻成功率 +10%，突破阶段额外 +1' },
  BARRAGE: { name: '弹幕覆盖', desc: '进攻成功率 −6%，对全部防御参战单位均摊 100% 伤害' },
  AP: { name: '破甲弹', desc: '伤害 ×1.10，无视目标机动减伤' },
  DRONE: { name: '维修无人机', desc: '治疗己方最低 HP 单位 45 点；本交火该方不造成伤害' },
  DATALINK: { name: '数据链', desc: '之后 2 回合己方成功率 +5%、战术等级 +1（可叠加，UI 显示层数）' },
  OVERLOAD: { name: '超载射击', desc: '伤害 ×1.20，每个进攻参战单位自损 4 HP' },
  DECOY: { name: '诱饵', desc: '本回合 70% 伤害转移到一名预备单位（无预备则无效）' },
  SNIPEX: { name: '定点清除', desc: '只打一个目标，进攻成功率 +8%，伤害 ×1.25' },
  FEIGN: { name: '佯退', desc: '防御成功率 +8%，下回合该方进攻成功率 +8%' },
  EMP: { name: '电磁脉冲', desc: '无效化敌方本回合特殊效果' },
  TERRAIN: { name: '地形利用', desc: '仅防御方可用：防御成功率 +10%，D1 +1' },
});

const HP_BY_GEN = { 1: 170, 2: 230, 3: 320 };
const SIDES = ['player', 'enemy'];
const SIDE_LABEL = { player: '我方', enemy: 'BETA' };
const SIDE_LABEL_LONG = { player: '我方部队', enemy: 'BETA 集群' };
const SIDE_OF_ATK = { atk: 'player', def: 'enemy' }; // 仅用于文案映射辅助，真实值在 pending 里
const STAT_KEYS_7 = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE'];
const judgeStats = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'];

// 内置兜底 BETA 模板
const FALLBACK_ENEMIES = [
  { id: 'BETA-SOLDIER', name: '兵士级集群', role: 'P7', gen: 1, hp: 120, stats: { ACC: 8, PWR: 7, MOB: 9, RNG: 4, SNS: 6, CMD: 4, EXE: 6 } },
  { id: 'BETA-TANK', name: '战车级集群', role: 'P6', gen: 1, hp: 170, stats: { ACC: 9, PWR: 10, MOB: 10, RNG: 5, SNS: 7, CMD: 5, EXE: 7 } },
  { id: 'BETA-DESTROYER', name: '突进级集群', role: 'P4', gen: 1, hp: 260, stats: { ACC: 10, PWR: 14, MOB: 11, RNG: 6, SNS: 7, CMD: 6, EXE: 8 } },
  { id: 'BETA-GRAPPLER', name: '要击级集群', role: 'P5', gen: 1, hp: 300, stats: { ACC: 11, PWR: 15, MOB: 9, RNG: 8, SNS: 8, CMD: 6, EXE: 8 } },
  { id: 'BETA-FORTRESS', name: '要塞级集群', role: 'P2', gen: 1, hp: 420, stats: { ACC: 8, PWR: 16, MOB: 5, RNG: 12, SNS: 10, CMD: 7, EXE: 6 } },
  { id: 'BETA-LASER', name: '激光级集群', role: 'P1', gen: 1, hp: 140, stats: { ACC: 12, PWR: 16, MOB: 4, RNG: 18, SNS: 16, CMD: 8, EXE: 9 } },
  { id: 'BETA-HEAVY-LASER', name: '重激光级集群', role: 'P9', gen: 1, hp: 200, stats: { ACC: 11, PWR: 18, MOB: 3, RNG: 20, SNS: 18, CMD: 7, EXE: 10 } },
  { id: 'BETA-BARRIER', name: '障壁级集群', role: 'P3', gen: 1, hp: 380, stats: { ACC: 7, PWR: 12, MOB: 6, RNG: 10, SNS: 12, CMD: 14, EXE: 11 } },
];

// ============================================================
// 敌方按年份分级与缩放（沿用 v17 校准，按新伤害模型重新标定）
// ============================================================
const ENEMY_TIER_YEARS = [1974, 1980, 1990, 1995];
const ENEMY_TIER_IDS = [
  ['BETA-SOLDIER', 'BETA-TANK'],
  ['BETA-DESTROYER', 'BETA-GRAPPLER'],
  ['BETA-FORTRESS', 'BETA-LASER'],
  ['BETA-HEAVY-LASER', 'BETA-BARRIER'],
];
const ENEMY_RARE_IDS = { 0: ['BETA-DESTROYER'] };
const ENEMY_TIER_BY_ID = {
  'BETA-SOLDIER': 0, 'BETA-TANK': 0,
  'BETA-DESTROYER': 1, 'BETA-GRAPPLER': 1,
  'BETA-FORTRESS': 2, 'BETA-LASER': 2,
  'BETA-HEAVY-LASER': 3, 'BETA-BARRIER': 3,
};
const ENEMY_RARE_CHANCE = 0.14;

function battleYear(battle) { return (battle && battle.createdAt && Number(battle.createdAt.year)) || 1974; }
function yearProgress(battle) {
  const S = ENEMY_SCALING;
  return clamp((battleYear(battle) - S.yearStart) / (S.yearEnd - S.yearStart), 0, 1);
}
// 任务等级（C=-1 / B=0 / A=1 / S=2+）；只影响难度带缩放，不影响 API
function battleEnemyGrade(battle) {
  const g = Number(battle && battle.enemyGrade);
  return Number.isFinite(g) ? clamp(Math.round(g), -1, 3) : 0;
}
function gradeFactor(battle, table) {
  const v = table ? table[String(battleEnemyGrade(battle))] : 1;
  return Number.isFinite(Number(v)) ? Number(v) : 1;
}
function resolveEnemyGrade(enemy) {
  if (!enemy || typeof enemy !== 'object') return 0;
  const raw = enemy.enemyGrade != null ? enemy.enemyGrade : enemy.grade;
  const n = Number(raw);
  if (Number.isFinite(n)) return clamp(Math.round(n), -1, 3);
  const s = String(raw || '').toUpperCase();
  if (s === 'S') return 2;
  if (s === 'A') return 1;
  if (s === 'B') return 0;
  if (s === 'C') return -1;
  return 0;
}
function allowedEnemyTierIndex(battle) {
  const y = battleYear(battle);
  let idx = 0;
  for (let i = 0; i < ENEMY_TIER_YEARS.length; i++) if (y >= ENEMY_TIER_YEARS[i]) idx = i;
  return idx;
}
function enemyIntensityValue(battle) { return clamp(Number(battle && battle.enemyIntensity) || 5, 1, 10); }
function gradeStatFactor(battle) {
  const key = String(battleEnemyGrade(battle));
  const S = ENEMY_SCALING;
  const base = Number(S.gradeStat && S.gradeStat[key]);
  const growth = Number(S.gradeStatGrowth && S.gradeStatGrowth[key]) || 0;
  if (!Number.isFinite(base)) return 1;
  return base + growth * yearProgress(battle);
}
function gradeHpRatio(battle) {
  const key = String(battleEnemyGrade(battle));
  const spec = ENEMY_SCALING.gradeHpRatio && ENEMY_SCALING.gradeHpRatio[key];
  if (!spec) return 1.2;
  if (typeof spec === 'number') return spec;
  const t = yearProgress(battle);
  return Number(spec.base || 0) + Number(spec.lin || 0) * t + Number(spec.quad || 0) * t * t;
}
function scaledHp(baseHp, battle, tierFactor = 1) {
  const S = ENEMY_SCALING;
  const t = yearProgress(battle);
  const scale = S.hp1974 + (S.hp2001 - S.hp1974) * t;
  const iF = 1 + S.intensityHp * (enemyIntensityValue(battle) - 5);
  return Math.max(30, Math.round(baseHp * scale * iF * tierFactor));
}
function scaledStat(n, battle, tierFactor = 1) {
  const S = ENEMY_SCALING;
  const t = yearProgress(battle);
  const scale = S.stat1974 + (S.stat2001 - S.stat1974) * t;
  const iF = 1 + S.intensityStat * (enemyIntensityValue(battle) - 5);
  const base = 7 + (n - 7) * scale * iF * tierFactor * gradeStatFactor(battle);
  const off = (S.statOffset1974 || 0) + ((S.statOffset2001 || 0) - (S.statOffset1974 || 0)) * t * t;
  return clamp(Math.round(base + off), 0, 20);
}
function enemyTierById(id) { return ENEMY_TIER_BY_ID[id] != null ? ENEMY_TIER_BY_ID[id] : 0; }
function scaleEnemyTemplate(t, battle) {
  if (!t) return null;
  const tier = enemyTierById(t.id);
  if (t.noScale) return { ...t, tier, scaled: false };
  const gap = Math.max(0, tier - allowedEnemyTierIndex(battle));
  const tierFactor = gap > 0 ? Math.pow(ENEMY_SCALING.tierPenalty, gap) : 1;
  const stats = {};
  for (const k of STAT_KEYS_7) stats[k] = scaledStat(t.stats[k], battle, tierFactor);
  return { ...t, hp: scaledHp(t.hp, battle, tierFactor), stats, tier, scaled: true };
}
function resolveEnemyIntensity(state, enemy) {
  if (enemy && Number.isFinite(Number(enemy.intensity))) return clamp(Number(enemy.intensity), 1, 10);
  if (DATA && Array.isArray(DATA.fronts) && state && state.frontId) {
    const f = DATA.fronts.find(x => x && x.id === state.frontId);
    if (f && Number.isFinite(Number(f.intensity))) return clamp(Number(f.intensity), 1, 10);
  }
  return 5;
}

// ---------- 基础工具 ----------
function otherSide(side) { return side === 'player' ? 'enemy' : 'player'; }
function sideLabel(side) { return SIDE_LABEL[side] || side; }
function defaultGeneral() { const g = {}; for (let i = 1; i <= 9; i++) g['G' + i] = 7; return g; }
function defaultStats(n = 7) { const s = {}; for (const k of STAT_KEYS_7) s[k] = n; return s; }
function otherRole(role) { return role === 'atk' ? 'def' : 'atk'; }

function mixSeed(state, salt = 0) {
  const base = ((state && (state.rng >>> 0)) || (state && (state.seed >>> 0)) || 1) >>> 0;
  let h = base;
  h = Math.imul(h ^ ((state && state.year) || 1974), 0x9e3779b1);
  h = Math.imul(h ^ ((state && state.week) || 1), 0x85ebca6b);
  h = Math.imul(h ^ (((state && state.stats && state.stats.battles) || 0) + 1), 0xc2b2ae35);
  h = (h ^ (salt >>> 0)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) || 1;
}

// 战斗内 RNG：只推进 battle.rng
function bRnd(battle) {
  const f = makeRng(battle.rng >>> 0);
  const v = f();
  battle.rng = Math.floor(v * 4294967296) >>> 0;
  battle.draws = (battle.draws || 0) + 1;
  return v;
}
function bInt(battle, a, b) { return a + Math.floor(bRnd(battle) * (b - a + 1)); }
function bPick(battle, arr) { return arr && arr.length ? arr[Math.floor(bRnd(battle) * arr.length)] : null; }
function bShuffle(battle, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(bRnd(battle) * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function bChance(battle, p) { return bRnd(battle) < p; }
function weightedIndex(battle, weights) {
  let r = bRnd(battle);
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}

function log(battle, type, text, extra) {
  const entry = {
    i: battle.log.length + 1,
    round: battle.round,
    phase: battle.phase,
    pitch: battle.pitch + 1,
    type,
    text,
  };
  if (extra) Object.assign(entry, extra);
  battle.log.push(entry);
  if (battle.log.length > BATTLE_CONST.MAX_LOG) battle.log.splice(0, battle.log.length - BATTLE_CONST.MAX_LOG);
  return entry;
}
function pushText(battle, text) {
  battle.summaryText.push(text);
  if (battle.summaryText.length > 500) battle.summaryText.splice(0, battle.summaryText.length - 500);
}

// ============================================================
// 单位构造
// ============================================================
function emptyUnit(side, seat, idx, reserveIndex) {
  const isReserve = idx >= 9;
  const label = isReserve ? `预备 ${idx - 8}` : (seat ? seatLabel(seat) : '—');
  return {
    id: null, side, seat: seat || null, reserveIndex: isReserve ? (reserveIndex ?? (idx - 9)) : -1,
    seatIndex: idx,
    empty: true, present: false, alive: false, destroyed: false, runner: false, adapt: 0,
    name: '空席', label, sub: '',
    hp: 0, maxHp: 0,
    stats: defaultStats(7), general: defaultGeneral(), traits: [], personal: [],
    pilotId: null, pilotName: '—', pilot: null, gen: 0, chassisId: null,
    kills: 0, hitsTaken: 0, damage: 0,
  };
}

function derivePlayerUnit(state, rawUnit, seat, idx, isReserve, reserveIndex) {
  if (!rawUnit) return emptyUnit('player', seat, idx, reserveIndex);
  const destroyed = rawUnit.status === 'destroyed' || rawUnit.status === 'repair';
  const pilot = (state.pilots || []).find(p => p.id === rawUnit.pilotId) || null;
  if (destroyed) return emptyUnit('player', seat, idx, reserveIndex);
  const hpRaw = Number(rawUnit.hp);
  const maxHp = Math.max(1, Number(rawUnit.maxHp) || Number(rawUnit.hp) || HP_BY_GEN[rawUnit.gen || 1] || 170);
  const hp = clamp(Number.isFinite(hpRaw) ? hpRaw : maxHp, 0, maxHp);
  if (hp <= 0) return emptyUnit('player', seat, idx, reserveIndex);
  // v3 最终属性 = 机师 + 机体×2 + 装备（与 core/state.unitStats 共用同一口径；
  // 机体/装备的 ANT 由 unitStats 折算进 CMD/EXE）
  const final = unitStats(state, rawUnit);
  const stats = {};
  for (const k of ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE']) {
    stats[k] = clamp(Math.round(Number(final[k]) || 0), 0, 20);
  }
  const general = defaultGeneral();
  if (pilot && pilot.general) for (let i = 1; i <= 9; i++) {
    if (pilot.general['G' + i] != null) general['G' + i] = clamp(Math.round(Number(pilot.general['G' + i]) || 0), 0, 20);
  }
  return {
    id: rawUnit.id, side: 'player', seat: seat || null,
    reserveIndex: isReserve ? (reserveIndex ?? idx - 9) : -1,
    seatIndex: idx,
    empty: false, present: true, alive: true, destroyed: false, runner: false, adapt: 0,
    name: pilot ? pilot.name : (rawUnit.name || '卫士'),
    label: isReserve ? `预备 ${idx - 8}` : seatLabel(seat),
    sub: rawUnit.name || rawUnit.chassisId || '',
    chassisId: rawUnit.chassisId || null,
    gen: rawUnit.gen || 1,
    hp, maxHp, stats, general,
    // 装备卡/换装判定要读实际挂载：保留槽位快照（只读副本，不改 state）
    slots: Array.isArray(rawUnit.slots)
      ? rawUnit.slots.map(s => ({ id: s && s.id, size: s && s.size, type: s && s.type, weaponId: s && s.weaponId }))
      : [],
    traits: (rawUnit.traits || []).slice(),
    personal: (pilot && pilot.personal) ? pilot.personal.slice(0, 8) : [],
    stress: pilot ? Number(pilot.stress) || 0 : 0,
    pilotId: rawUnit.pilotId || null,
    pilotName: pilot ? pilot.name : '—',
    pilot,
    kills: 0, hitsTaken: 0, damage: 0,
  };
}

function normalizeEnemyTemplate(t) {
  if (!t || typeof t !== 'object') return null;
  const src = t.stats || t.attrs || {};
  const stats = {};
  for (const k of STAT_KEYS_7) {
    let v = Number(src[k]);
    if (!Number.isFinite(v)) v = (k === 'CMD' || k === 'EXE') ? Number(src.CMD ?? src.EXE ?? 7) : 7;
    stats[k] = clamp(Math.round(Number.isFinite(v) ? v : 7), 0, 20);
  }
  const gen = clamp(Math.round(Number(t.gen) || 1), 1, 3);
  const hp = Math.max(1, Math.round(Number(t.hp) || HP_BY_GEN[gen] || 170));
  const general = defaultGeneral();
  if (t.general) for (let i = 1; i <= 9; i++) {
    if (t.general['G' + i] != null) general['G' + i] = clamp(Math.round(Number(t.general['G' + i]) || 0), 0, 20);
  }
  return {
    id: t.id || 'BETA', name: t.name || t.id || 'BETA 集群', role: t.role || null,
    gen, hp, stats, general,
    noScale: !!t.noScale,
    traits: Array.isArray(t.traits) ? t.traits.slice() : [],
    desc: t.desc || '',
  };
}

function normalizeEnemyInput(enemy) {
  if (!enemy) return [];
  if (Array.isArray(enemy)) return enemy.map(normalizeEnemyTemplate).filter(Boolean);
  if (Array.isArray(enemy.templates)) return enemy.templates.map(normalizeEnemyTemplate).filter(Boolean);
  if (Array.isArray(enemy.clusters)) return enemy.clusters.map(normalizeEnemyTemplate).filter(Boolean);
  if (Array.isArray(enemy.units)) return enemy.units.map(normalizeEnemyTemplate).filter(Boolean);
  const flat = normalizeEnemyTemplate(enemy);
  if (flat && enemy.stats) return [flat];
  if (enemy.hp != null || enemy.gen != null) return [flat];
  return [];
}

function enemyTemplatePool() {
  let raw = null;
  if (DATA && Array.isArray(DATA.enemies) && DATA.enemies.length) raw = DATA.enemies;
  else raw = FALLBACK_ENEMIES;
  return raw.map(normalizeEnemyTemplate).filter(Boolean);
}

function allowedEnemyPool(battle) {
  const idx = allowedEnemyTierIndex(battle);
  const all = enemyTemplatePool();
  const byId = new Map(all.map(t => [t.id, t]));
  const common = [];
  for (let i = 0; i <= idx; i++) {
    for (const id of ENEMY_TIER_IDS[i]) if (byId.has(id)) common.push(byId.get(id));
  }
  const rare = (ENEMY_RARE_IDS[idx] || []).map(id => byId.get(id)).filter(Boolean);
  if (!common.length) common.push(...all);
  return { common, rare, all };
}

function pickByRole(list, seat) {
  if (!list || !list.length || !seat) return null;
  return list.find(t => t.role === seat) || null;
}

function makeEnemyUnit(template, seat, idx, isReserve, reserveIndex) {
  const t = template || normalizeEnemyTemplate(FALLBACK_ENEMIES[0]);
  const cluster = isReserve ? `增援集群 ${(reserveIndex ?? idx - 9) + 1}` : (CLUSTER_NAMES[seat] || 'BETA 集群');
  return {
    id: 'e_' + t.id + '_' + idx, side: 'enemy', seat: seat || null,
    reserveIndex: isReserve ? (reserveIndex ?? idx - 9) : -1,
    seatIndex: idx,
    empty: false, present: true, alive: true, destroyed: false, runner: false, adapt: 0,
    name: cluster, label: isReserve ? `预备 ${(reserveIndex ?? idx - 9) + 1}` : seatLabel(seat),
    sub: t.name || 'BETA', chassisId: t.id, gen: t.gen,
    hp: t.hp, maxHp: t.hp, tier: t.tier,
    stats: { ...t.stats }, general: { ...t.general },
    traits: t.traits.slice(), personal: [], stress: 0,
    pilotId: null, pilotName: t.name || '集群指挥个体', pilot: null,
    templateName: t.name,
    kills: 0, hitsTaken: 0, damage: 0,
  };
}

function buildPlayerUnits(state) {
  const units = new Array(12);
  const findUnit = id => (state.units || []).find(u => u.id === id) || null;
  SEATS.forEach((seat, i) => {
    const rawId = state.seats ? state.seats[seat] : null;
    units[i] = derivePlayerUnit(state, findUnit(rawId), seat, i, false, -1);
  });
  const reserves = Array.isArray(state.reserves) ? state.reserves : [];
  for (let i = 0; i < 3; i++) {
    const raw = findUnit(reserves[i]);
    units[9 + i] = derivePlayerUnit(state, raw, null, 9 + i, true, i);
  }
  return units;
}

function buildEnemyUnits(battle, state, enemy) {
  const { common, rare } = allowedEnemyPool(battle);
  const given = normalizeEnemyInput(enemy);
  const units = new Array(12);
  const chooseForSeat = (seat) => {
    let t = null;
    if (given.length) {
      // BALANCE_BATTLE R2：不再按年份硬过滤高 tier 模板；
      // 越级敌人由 scaleEnemyTemplate 的 tierPenalty 逐级缩放，形成中间难度档。
      const roleMatched = seat ? given.filter(g => g.role === seat) : [];
      const pool = roleMatched.length ? roleMatched : given;
      t = (seat ? pickByRole(pool, seat) : null) || bPick(battle, pool);
    } else {
      t = pickByRole(common, seat) || (common.length ? bPick(battle, common) : null);
      if (rare.length && bChance(battle, ENEMY_RARE_CHANCE)) {
        const rt = pickByRole(rare, seat) || bPick(battle, rare);
        if (rt) t = rt;
      }
    }
    return scaleEnemyTemplate(t, battle);
  };
  for (let i = 0; i < 9; i++) units[i] = makeEnemyUnit(chooseForSeat(SEATS[i]), SEATS[i], i, false, -1);
  for (let i = 0; i < 3; i++) units[9 + i] = makeEnemyUnit(chooseForSeat(null), null, 9 + i, true, i);
  // BALANCE_BATTLE R2：任务等级难度带 —— 把整支 BETA 集群总 HP 校准到「我方总 HP × 等级比例」。
  // 这样玩家换装/成长后各等级带胜率不会断崖（属性由 scaledStat 缩放，机师成长仍然有效）。
  const noScaleGiven = given.length > 0 && given.every(t => t.noScale);
  if (!noScaleGiven) {
    const playerHp = (battle.units.player || []).reduce((s, u) => s + (u && u.present ? Math.max(0, Number(u.maxHp) || 0) : 0), 0);
    const enemyHp = units.reduce((s, u) => s + (u && u.maxHp ? u.maxHp : 0), 0);
    const ratio = gradeHpRatio(battle);
    if (playerHp > 0 && enemyHp > 0 && ratio > 0) {
      const scale = clamp((playerHp * ratio) / enemyHp, 0.65, 2.8);
      for (const u of units) {
        if (!u || !u.maxHp) continue;
        u.maxHp = Math.max(20, Math.round(u.maxHp * scale));
        u.hp = u.maxHp;
      }
    }
  }
  return units;
}

// ============================================================
// 战场查询
// ============================================================
function fieldUnits(battle, side) { return battle.units[side].slice(0, 9).filter(u => u && u.present && u.alive); }
function allAliveUnits(battle, side) { return battle.units[side].filter(u => u && u.present && u.alive); }
function unitById(battle, side, id) { return battle.units[side].find(u => u && u.id === id) || null; }
function countAlive(battle, side) {
  const units = battle.units[side];
  const field = units.slice(0, 9).filter(u => u && u.present && u.alive);
  const reserves = units.slice(9, 12).filter(u => u && u.present && u.alive);
  const alive = field.concat(reserves);
  return {
    field: field.length, reserves: reserves.length, total: alive.length,
    hp: alive.reduce((s, u) => s + Math.max(0, u.hp), 0),
    maxHp: alive.reduce((s, u) => s + Math.max(0, u.maxHp), 0),
  };
}

// ============================================================
// 战场调度 / 集结 / 对比
// ============================================================
function drawSeats(battle, side) {
  const units = battle.units[side];
  const pool = [];
  const presentAt = i => { const u = units[i]; return !!(u && u.present && u.alive); };
  for (let i = 0; i < 9; i++) {
    const u = units[i];
    if (presentAt(i) && u.runner) continue; // 突入单位不参与调度
    if (presentAt(i) && u.adapt > 0) continue; // 适配期
    // 缺编空席也要进池：抽中即在本交火吃 EMPTY_STAT/TL debuff（BALANCE_BATTLE R6）
    pool.push(i);
  }
  let k = 3 + weightedIndex(battle, BATTLE_CONST.DRAW_WEIGHTS);
  k = Math.min(k, pool.length);
  const picked = bShuffle(battle, pool).slice(0, k);
  // 兜底（QA_BATTLE P1-1）：抽签结果不能一个存活单位都没有，否则会出现 0 参战席空交火。
  if (picked.length && !picked.some(presentAt)) {
    const candidates = [];
    for (let i = 0; i < 9; i++) if (presentAt(i) && !picked.includes(i)) candidates.push(i);
    if (candidates.length) picked[picked.length - 1] = bPick(battle, candidates);
  }
  if (!picked.some(presentAt)) {
    const all = [];
    for (let i = 0; i < 9; i++) if (presentAt(i)) all.push(i);
    if (all.length) picked[0] = bPick(battle, all);
  }
  const draws = picked.map(i => {
    const u = units[i];
    const present = presentAt(i);
    return { seatIndex: i, seat: SEATS[i], seatLabel: seatLabel(SEATS[i]), unit: present ? u : null, empty: !present };
  });
  const emptyCount = draws.filter(d => d.empty).length;
  return { draws, k, empty: emptyCount > 0, emptyCount };
}

function stressPenalty(unit) {
  const stress = Number(unit && unit.stress) || 0;
  return clamp(Math.floor(stress / 25), 0, 3);
}
function effStat(unit, stat, opts) {
  let v = Number(unit.stats[stat]) || 0;
  if (opts && opts.empty) v -= BATTLE_CONST.EMPTY_STAT_DEBUFF;
  v -= stressPenalty(unit);
  return clamp(v, 0, 20);
}
function defenderWeighted(battle, side, stat) {
  const units = battle.units[side];
  let wsum = 0, vsum = 0;
  for (let i = 0; i < 9; i++) {
    const u = units[i];
    if (!u || !u.present || !u.alive) continue;
    const w = (DEF_WEIGHTS[SEATS[i]] && DEF_WEIGHTS[SEATS[i]][stat]) || 0.8;
    wsum += w; vsum += w * (Number(u.stats[stat]) || 0);
  }
  if (wsum <= 0) return 0;
  return vsum / wsum;
}
function commandInfo(battle, side, atkSide) {
  const units = battle.units[side];
  const isAtk = atkSide === side;
  const primary = isAtk ? 0 : 1; // 攻方 P1 火力管制 / 守方 P2 指挥
  const alt = isAtk ? 1 : 0;
  const p = units[primary];
  if (p && p.present && p.alive) return { unit: p, penalty: 0 };
  const a = units[alt];
  if (a && a.present && a.alive) return { unit: a, penalty: 2 };
  const cand = units.slice(0, 9).filter(u => u && u.present && u.alive).sort((x, y) => y.stats.CMD - x.stats.CMD);
  if (cand.length) return { unit: cand[0], penalty: 4 };
  return { unit: null, penalty: 0 };
}

// 持久战果（数据链 / 佯退）：返回当前生效的加成（按阵营分别计算，BALANCE_BATTLE R5）
function persistentBonuses(battle, atkSide, defSide) {
  if (!battle.effects) battle.effects = {};
  const out = {
    atkChance: 0, defChance: 0, atkTl: 0, defTl: 0,
    layers: { atk: 0, def: 0 }, notes: [],
  };
  const layerOf = side => {
    const e = battle.effects[side];
    return e && e.datalink > 0 ? e.datalink : 0;
  };
  const atkLayers = layerOf(atkSide);
  const defLayers = layerOf(defSide);
  if (atkLayers > 0) {
    out.atkChance += 0.05 * atkLayers;
    out.atkTl += atkLayers;
    out.layers.atk = atkLayers;
    out.notes.push(`数据链 ×${atkLayers}（${sideLabel(atkSide)}）：成功率 +${5 * atkLayers}%、战术等级 +${atkLayers}`);
  }
  if (defLayers > 0) {
    out.defChance += 0.05 * defLayers;
    out.defTl += defLayers;
    out.layers.def = defLayers;
    out.notes.push(`数据链 ×${defLayers}（${sideLabel(defSide)}）：成功率 +${5 * defLayers}%、战术等级 +${defLayers}`);
  }
  // 佯退：该方下一次作为进攻方时 +6%（记录在己方 effects 上，进攻时消费）
  const atkEff = battle.effects[atkSide];
  if (atkEff && atkEff.feign > 0) {
    out.atkChance += 0.08;
    out.notes.push('佯退战果：本阶段进攻成功率 +8%');
  }
  return out;
}

function computeCompare(battle, atkSide, defSide, atkDraw, defDraw) {
  const atkParticipants = atkDraw.draws.filter(d => d.unit).map(d => d.unit);
  const defParticipants = defDraw.draws.filter(d => d.unit).map(d => d.unit);
  const atkCmd = commandInfo(battle, atkSide, atkSide);
  const defCmd = commandInfo(battle, defSide, atkSide);
  const atkEmpty = atkDraw.empty;
  const defEmpty = defDraw.empty;
  let A1 = 0, A2 = 0;
  if (atkParticipants.length) {
    A1 = avg(atkParticipants.map(u => 0.6 * effStat(u, 'ACC', { empty: atkEmpty }) + 0.4 * effStat(u, 'MOB', { empty: atkEmpty })));
    A2 = avg(atkParticipants.map(u => effStat(u, 'PWR', { empty: atkEmpty })));
  }
  let D1 = 0.5 * defenderWeighted(battle, defSide, 'RNG') + 0.5 * defenderWeighted(battle, defSide, 'SNS');
  let D2 = 0.4 * defenderWeighted(battle, defSide, 'RNG') + 0.35 * defenderWeighted(battle, defSide, 'SNS') + 0.25 * defenderWeighted(battle, defSide, 'MOB');
  if (defEmpty) { D1 -= BATTLE_CONST.EMPTY_STAT_DEBUFF; D2 -= BATTLE_CONST.EMPTY_STAT_DEBUFF; }
  const cmdN = (u, pen) => (u ? (Number(u.stats.CMD) - pen) : 7);
  const cmdDiff = cmdN(atkCmd.unit, atkCmd.penalty) - cmdN(defCmd.unit, defCmd.penalty);
  const persist = persistentBonuses(battle, atkSide, defSide);
  const atkChance = clamp(BATTLE_CONST.CHANCE_BASE + BATTLE_CONST.CHANCE_SLOPE * (A1 - D1) + persist.atkChance, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  const defChance = clamp(BATTLE_CONST.CHANCE_BASE + BATTLE_CONST.CHANCE_SLOPE * (D2 - A2) + persist.defChance, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  return {
    A1, D1, A2, D2, atkChance, defChance, cmdDiff,
    atkCount: atkParticipants.length,
    defCount: defParticipants.length,
    atkEmpty, defEmpty,
    atkEmptyCount: atkDraw.emptyCount || 0,
    defEmptyCount: defDraw.emptyCount || 0,
    tlAtkPenalty: (atkEmpty ? BATTLE_CONST.EMPTY_TL_DEBUFF : 0),
    tlDefPenalty: (defEmpty ? BATTLE_CONST.EMPTY_TL_DEBUFF : 0),
    // 数据链 / 佯退：成功率与 TL 分别作用于各自阵营（不再双方同加）
    tlAtkBonus: persist.atkTl,
    tlDefBonus: persist.defTl,
    tlBonus: Math.max(persist.atkTl, persist.defTl), // 兼容旧 UI/测试字段
    datalinkLayers: persist.layers,
    persistentNotes: persist.notes,
  };
}

// ============================================================
// 战术卡：来源 / 特殊机制 / 预览
// ============================================================
function normalizeCardBoost(card) {
  const b = card && card.boost;
  if (!b) return { stat: card && card.primary ? card.primary : 'ACC', val: 1 };
  if (typeof b === 'object' && typeof b.stat === 'string') return { stat: b.stat, val: Number(b.val) || 1 };
  if (typeof b === 'object') {
    const keys = Object.keys(b);
    if (keys.length) return { stat: keys[0], val: Number(b[keys[0]]) || 1 };
  }
  return { stat: card && card.primary ? card.primary : 'ACC', val: 1 };
}

// 数据卡 → 引擎卡实例
function makeDataCard(battle, role, c) {
  if (!c || typeof c !== 'object') return null;
  const fam = canonFamily(c.family);
  const tl = Array.isArray(c.tl) ? [clamp(Math.round(c.tl[0] || 3), 1, 10), clamp(Math.round(c.tl[1] || 6), 1, 10)] : [3, 6];
  tl[1] = Math.max(tl[0], tl[1]);
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: c.id || ('DATA-' + fam),
    name: c.name || ('战术·' + (FAMILY_LABEL[fam] || fam)),
    role,                       // 'atk' | 'def'
    side: role === 'atk' ? 'ATK' : 'DEF',
    family: fam,
    tl, primary: c.primary || FAMILY_PRIMARY[fam] || 'ACC',
    secondary: FAMILY_SECOND[fam] || 'ACC',
    boost: c.boost || null,
    counter: c.counter || null,
    source: c.source || '通用',
    sourceDetail: c.sourceDetail || '',
    special: c.special || null,
    desc: c.desc || '',
    src: 'data',
    preview: null,
  };
}

const SPECIAL_KEYS = Object.keys(SPECIAL_META);
const FALLBACK_SPECIALS = [
  { special: 'CROSSFIRE', name: '交叉火网', family: 'GUARD', primary: 'SNS', side: 'DEF', source: '通用', sourceDetail: '火力协同' },
  { special: 'JAM', name: '电子干扰', family: 'C2', primary: 'CMD', side: 'ATK', source: '装备', sourceDetail: '电子战吊舱' },
  { special: 'SMOKE', name: '烟幕规避', family: 'GUARD', primary: 'SNS', side: 'DEF', source: '装备', sourceDetail: '烟幕发射器' },
  { special: 'AMBUSH', name: '伏击', family: 'ASSAULT', primary: 'MOB', side: 'DEF', source: '职阶', sourceDetail: '突击手' },
  { special: 'DECAP', name: '斩首行动', family: 'SNIPE', primary: 'ACC', side: 'ATK', source: '职阶', sourceDetail: '狙击机' },
  { special: 'PINCER', name: '钳形攻势', family: 'ASSAULT', primary: 'MOB', side: 'ATK', source: '职阶', sourceDetail: '机动突击' },
  { special: 'BARRAGE', name: '弹幕覆盖', family: 'FIRE', primary: 'PWR', side: 'ATK', source: '装备', sourceDetail: '多联装火箭巢' },
  { special: 'AP', name: '破甲弹', family: 'FIRE', primary: 'PWR', side: 'ATK', source: '装备', sourceDetail: '穿甲弹' },
  { special: 'DRONE', name: '维修无人机', family: 'C2', primary: 'EXE', side: 'DEF', source: '装备', sourceDetail: '维修无人机' },
  { special: 'DATALINK', name: '数据链', family: 'C2', primary: 'CMD', side: 'ATK', source: '通用', sourceDetail: '数据链网络' },
  { special: 'OVERLOAD', name: '超载射击', family: 'FIRE', primary: 'PWR', side: 'ATK', source: '装备', sourceDetail: '过载电容' },
  { special: 'DECOY', name: '诱饵', family: 'C2', primary: 'CMD', side: 'DEF', source: '通用', sourceDetail: '假目标' },
  { special: 'SNIPEX', name: '定点清除', family: 'SNIPE', primary: 'ACC', side: 'ATK', source: '职阶', sourceDetail: '狙击机' },
  { special: 'FEIGN', name: '佯退', family: 'MOB', primary: 'MOB', side: 'DEF', source: '职阶', sourceDetail: '侧翼机' },
  { special: 'EMP', name: '电磁脉冲', family: 'C2', primary: 'CMD', side: 'ATK', source: '装备', sourceDetail: 'EMP 战斗部' },
  { special: 'TERRAIN', name: '地形利用', family: 'RECON', primary: 'SNS', side: 'DEF', source: '通用', sourceDetail: '地形组' },
];

function makeFallbackCard(battle, role, seat, family, specialDef) {
  const fam = specialDef ? canonFamily(specialDef.family) : (family || (role === 'atk' ? SEAT_ATK_FAMILY[seat] : SEAT_DEF_FAMILY[seat]) || 'CHG');
  const lo = bInt(battle, 3, 5);
  const tl = [lo, clamp(lo + bInt(battle, 2, 3), lo, 9)];
  const primary = specialDef ? specialDef.primary : (FAMILY_PRIMARY[fam] || 'ACC');
  const sp = specialDef ? specialDef.special : null;
  const names = {
    CHG: ['高速穿插', '侧翼包抄', '突击推进', '阵形突破'],
    FIR: ['火力压制', '弹幕覆盖', '压制射击', '面杀伤'],
    SNP: ['精准点杀', '远程打击', '斩首射击', '火力引导'],
    REC: ['索敌侦测', '先期侦察', '情报共享', '反炮兵侦测'],
    GRD: ['固守阵线', '拦截弹幕', '盾线防御', '阵地反击'],
    C2: ['指挥调度', '战术再编', '通信压制', '联合作战'],
    SPC: ['奇袭爆破', '诱饵陷阱', '电子干扰', '突击路线'],
  };
  const list = names[fam] || names.CHG;
  const nm = specialDef ? specialDef.name : list[bInt(battle, 0, list.length - 1)];
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: sp ? ('SP-' + sp) : ('GEN-' + fam),
    name: nm, role, side: role === 'atk' ? 'ATK' : 'DEF',
    family: fam, tl, primary, secondary: FAMILY_SECOND[fam] || 'ACC',
    boost: { stat: primary, val: 1 },
    counter: {},
    source: specialDef ? specialDef.source : (role === 'atk' ? '职阶' : '职阶'),
    sourceDetail: specialDef ? specialDef.sourceDetail : (seatLabel(seat) || '通用战术'),
    special: sp,
    desc: sp && SPECIAL_META[sp] ? SPECIAL_META[sp].desc : `${FAMILY_LABEL[fam]}战术`,
    src: 'fallback', preview: null,
  };
}

function makeEmergencyCard(battle, role) {
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: 'GEN-000', name: '应急战术', role,
    side: role === 'atk' ? 'ATK' : 'DEF',
    family: 'C2', tl: [bInt(battle, 3, 5), 7], primary: 'SNS', secondary: 'EXE',
    boost: { stat: 'SNS', val: 1 }, counter: {},
    source: '通用', sourceDetail: '应急方案',
    special: null, desc: '缺编/无可用卡时的通用应急战术。',
    src: 'fallback', preview: null,
  };
}

function dataCardPool(role) {
  if (!DATA || !Array.isArray(DATA.cards) || !DATA.cards.length) return null;
  const want = role === 'atk' ? 'ATK' : 'DEF';
  const pool = DATA.cards.filter(c => c && (c.side === want || c.side === 'GEN'));
  return pool.length ? pool : null;
}

// ============================================================
// 装备来源卡：来自单位实际挂载武器（mecha-dev 的 loadout.weaponCards 优先，本地兜底）
// ============================================================
const WEAPON_MAIN_TYPES = ['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE', 'SPECIAL'];
const WEAPON_TYPE_FAMILY = {
  BALLISTIC: 'FIRE', ENERGY: 'FIRE', MISSILE: 'FIRE', MELEE: 'ASSAULT', SPECIAL: 'C2',
  UTILITY: 'C2', ARMOR: 'GUARD'
};

// 本地兜底：每件主武器生成 1 张装备卡（loadout 缺失时才使用）
function fallbackWeaponCards(unit) {
  const out = [];
  const list = (DATA && Array.isArray(DATA.weapons)) ? DATA.weapons : [];
  const slots = (unit && Array.isArray(unit.slots)) ? unit.slots : [];
  for (const slot of slots) {
    if (!slot || !slot.weaponId) continue;
    const w = list.find(x => x && x.id === slot.weaponId);
    if (!w) continue;
    const type = String(w.type || '').toUpperCase();
    if (!WEAPON_MAIN_TYPES.includes(type)) continue;
    const s = w.stats || {};
    let primary = 'PWR', best = -Infinity;
    for (const k of ['PWR', 'ACC', 'MOB', 'RNG', 'SNS']) {
      const v = Number(s[k]) || 0;
      if (v > best) { best = v; primary = k; }
    }
    const val = clamp(best > 0 ? Math.min(2, Math.ceil(best)) : 1, 1, 2);
    const special = (w.special && SPECIAL_META[w.special]) ? w.special : null;
    out.push({
      id: 'EQ-' + w.id + '-' + (slot.id || 's'),
      name: w.name || w.id,
      family: WEAPON_TYPE_FAMILY[type] || 'FIRE',
      tl: [3, 6],
      primary,
      secondary: 'ACC',
      boost: { stat: primary, val },
      counter: {},
      special,
      source: '装备',
      sourceDetail: w.name || w.id,
      desc: w.desc || '',
    });
  }
  return out;
}

// 单位可用装备卡（loadout.weaponCards(unit) 优先；无模块/异常时兜底）
export function weaponCardsOf(unit) {
  if (!unit) return [];
  if (LOADOUT && typeof LOADOUT.weaponCards === 'function') {
    try {
      const r = LOADOUT.weaponCards(unit);
      if (Array.isArray(r)) return r;
    } catch (e) { /* 落到本地兜底 */ }
  }
  return fallbackWeaponCards(unit);
}

function buildHand(battle, side, draw, role) {
  const cards = [];
  const pool = dataCardPool(role);
  const specPool = pool ? pool.filter(c => c.special) : [];
  // 1) 按抽中的出击席配卡（职阶来源）；有实际挂载武器的单位替换为「装备」来源卡，
  //    让手牌里的装备卡真的来自该出击席的武器（带 SPECIAL_META 的特殊卡计入 1—3 张特殊预算）。
  draw.draws.forEach(d => {
    if (d.empty) { cards.push(makeEmergencyCard(battle, role)); return; }
    const seatFam = role === 'atk' ? SEAT_ATK_FAMILY[d.seat] : SEAT_DEF_FAMILY[d.seat];
    const fam = canonFamily(seatFam);
    let raw = null;
    if (pool) {
      const normal = pool.filter(c => !c.special);
      const matched = normal.filter(c => canonFamily(c.family) === fam);
      const anyMatched = matched.length ? matched : normal.filter(c => canonFamily(c.family) === fam);
      if (anyMatched.length) raw = bPick(battle, anyMatched);
      else if (normal.length) raw = bPick(battle, normal);
      else raw = bPick(battle, pool);
    }
    let card = raw ? makeDataCard(battle, role, raw) : makeFallbackCard(battle, role, d.seat, fam);
    if (d.unit) {
      const wcards = weaponCardsOf(d.unit);
      if (wcards.length) {
        const wc = bPick(battle, wcards);
        const specialsNow = cards.filter(c => c && c.special).length;
        if (wc && (!wc.special || specialsNow < 3)) {
          const equipped = makeDataCard(battle, role, {
            ...wc,
            source: '装备',
            sourceDetail: wc.sourceDetail || wc.name || '装备',
          });
          if (equipped) card = equipped;
        }
      }
    }
    if (card) cards.push(card);
  });
  // 2) 特殊机制卡：手牌特殊卡总量保持 1—3 张（装备卡可能已带特殊，先补到目标张数）
  const targetSpecial = clamp(1 + bInt(battle, 0, 2), 1, 3);
  const totalSpecial = () => cards.filter(c => c && c.special).length;
  if (specPool.length) {
    const shuffled = bShuffle(battle, specPool);
    for (const raw of shuffled) {
      if (cards.length >= BATTLE_CONST.HAND_SIZE) break;
      if (totalSpecial() >= targetSpecial) break;
      if (cards.some(c => c.id === raw.id)) continue;
      const card = makeDataCard(battle, role, raw);
      if (card) cards.push(card);
    }
  } else {
    const fallbackSide = role === 'atk' ? 'ATK' : 'DEF';
    const shuffled = bShuffle(battle, FALLBACK_SPECIALS.filter(sp => sp.side === fallbackSide));
    for (const sp of shuffled) {
      if (cards.length >= BATTLE_CONST.HAND_SIZE) break;
      if (totalSpecial() >= targetSpecial) break;
      const card = makeFallbackCard(battle, role, null, null, sp);
      cards.push(card);
    }
  }
  // 3) 补足到 8 张（普通卡随机）
  const normalPool = pool ? pool.filter(c => !c.special) : null;
  let guard = 0;
  while (cards.length < BATTLE_CONST.HAND_SIZE && guard++ < 60) {
    let card = null;
    if (normalPool && normalPool.length) {
      const raw = bPick(battle, normalPool);
      card = makeDataCard(battle, role, raw);
    } else if (pool && pool.length) {
      card = makeDataCard(battle, role, bPick(battle, pool));
    } else {
      card = makeFallbackCard(battle, role, SEATS[bInt(battle, 0, 8)], null);
    }
    if (card) cards.push(card);
  }
  while (cards.length < 6) cards.push(makeEmergencyCard(battle, role)); // 安全兜底
  return cards;
}

// 计算一张卡对「对比面板」的预览
// 返回：A1/D1/A2/D2（属性折算）+ TL/CMD/EXE + chance（直接成功率）+ dmgMult（伤害倍率）
// TL/CMD/EXE 不再是死属性：TL 影响 rollTL 与命中/伤害，CMD/EXE 直接折算本方成功率。
function boostToMods(card, role) {
  const out = { A1: 0, D1: 0, A2: 0, D2: 0, TL: 0, CMD: 0, EXE: 0, chance: 0, dmgMult: 1 };
  const b = normalizeCardBoost(card);
  const v = Number(b.val) || 0;
  const stat = String(b.stat || '').toUpperCase();
  if (stat === 'TL') { out.TL += v; return out; }
  if (stat === 'CMD') { out.CMD += v; out.chance += BATTLE_CONST.CMD_CHANCE * v; return out; }
  if (stat === 'EXE') { out.EXE += v; out.chance += BATTLE_CONST.EXE_CHANCE * v; out.dmgMult *= 1 + BATTLE_CONST.EXE_DMG * v; return out; }
  if (role === 'atk') {
    if (stat === 'ACC') out.A1 += 0.6 * v;
    else if (stat === 'MOB') out.A1 += 0.4 * v;
    else if (stat === 'PWR') out.A2 += v;
    else if (stat === 'SNS' || stat === 'RNG') out.A1 += 0.2 * v; // 索敌/射程对进攻有微弱引导
  } else {
    if (stat === 'RNG') { out.D1 += 0.5 * v; out.D2 += 0.4 * v; }
    else if (stat === 'SNS') { out.D1 += 0.5 * v; out.D2 += 0.35 * v; }
    else if (stat === 'MOB') { out.D2 += 0.25 * v; out.D1 += 0.0 * v; }
    else if (stat === 'PWR') { out.D2 += 0.1 * v; }
  }
  return out;
}

// 克制：如果对方本交火使用的战术族正好被本方卡克制，命中 +3pp×点数、伤害 +6%×点数
function cardCounterMods(card, oppCard) {
  if (!card || !oppCard || !card.counter || typeof card.counter !== 'object') return { chance: 0, dmgMult: 1, family: null, val: 0 };
  const oppFam = canonFamily(oppCard.family);
  for (const key of Object.keys(card.counter)) {
    if (canonFamily(key) !== oppFam) continue;
    const val = clamp(Number(card.counter[key]) || 0, 0, 3);
    if (val <= 0) continue;
    return {
      chance: BATTLE_CONST.COUNTER_CHANCE * val,
      dmgMult: 1 + BATTLE_CONST.COUNTER_DMG * val,
      family: oppFam, val,
    };
  }
  return { chance: 0, dmgMult: 1, family: null, val: 0 };
}
// 期望克制（autoPick / 预览用）：对敌方 8 张手牌的族分布取均值
function expectedCounter(card, foeCards) {
  const list = (foeCards || []).filter(Boolean);
  if (!list.length || !card || !card.counter) return { chance: 0, dmgMult: 1, hits: [] };
  let chance = 0, mult = 0;
  const hits = [];
  for (const fc of list) {
    const m = cardCounterMods(card, fc);
    chance += m.chance; mult += m.dmgMult;
    if (m.family) hits.push(m.family);
  }
  return { chance: chance / list.length, dmgMult: mult / list.length, hits: [...new Set(hits)] };
}

// 预览：给定卡的初始对比（不含卡）→ 叠加后的卡片预览
function previewForCard(battle, pending, card, role, foeCards) {
  const compare = pending.compare;
  const ctx = freshContext();
  if (card.special) applySpecial(card.special, role, ctx, pending, battle, card);
  const bm = boostToMods(card, role);
  const tlChance = (bm.TL || 0) * BATTLE_CONST.TL_CHANCE_SLOPE;
  const counter = expectedCounter(card, foeCards);
  let atkChance = compare.atkChance + ctx.atkChance;
  let defChance = compare.defChance + ctx.defChance;
  if (role === 'atk') {
    atkChance += BATTLE_CONST.CHANCE_SLOPE * bm.A1 + bm.chance + tlChance + counter.chance;
    defChance += BATTLE_CONST.CHANCE_SLOPE * (contextDefStatDelta(ctx, 'D1'));
  } else {
    defChance += BATTLE_CONST.CHANCE_SLOPE * bm.D2 + bm.chance + tlChance + counter.chance;
    atkChance -= BATTLE_CONST.CHANCE_SLOPE * bm.D1;
  }
  const atkChanceDelta = clamp(atkChance, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX) - compare.atkChance;
  const defChanceDelta = clamp(defChance, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX) - compare.defChance;
  const specialText = card.special && SPECIAL_META[card.special]
    ? `${SPECIAL_META[card.special].name}：${SPECIAL_META[card.special].desc}`
    : (card.desc || '');
  const counterText = counter.hits.length
    ? `克制 ${counter.hits.map(f => FAMILY_LABEL[f] || f).join('/')}：命中 +${(counter.chance * 100).toFixed(0)}pp、伤害 ×${counter.dmgMult.toFixed(2)}`
    : '';
  return {
    mods: {
      A1: +(role === 'atk' ? bm.A1 : 0).toFixed(2),
      D1: +(role === 'def' ? bm.D1 + contextDefStatDelta(ctx, 'D1') : 0).toFixed(2),
      A2: +(role === 'atk' ? bm.A2 : 0).toFixed(2),
      D2: +(role === 'def' ? bm.D2 : 0).toFixed(2),
      TL: bm.TL,
      CMD: bm.CMD,
      EXE: bm.EXE,
      chance: +bm.chance.toFixed(3),
      atkChance: +atkChanceDelta.toFixed(3),
      defChance: +defChanceDelta.toFixed(3),
      dmgAtk: +((role === 'atk' ? ctx.atkDmgMult * bm.dmgMult * counter.dmgMult : 1)).toFixed(2),
      dmgDef: +((role === 'def' ? ctx.defDmgMult * bm.dmgMult * counter.dmgMult : 1)).toFixed(2),
      counterChance: +counter.chance.toFixed(3),
      counterDmg: +counter.dmgMult.toFixed(2),
    },
    specialText,
    counterText,
    source: card.source,
    sourceDetail: card.sourceDetail,
    notes: ctx.notes.slice(),
  };
}

function contextDefStatDelta(ctx, key) {
  if (!ctx) return 0;
  if (key === 'D1') return Number(ctx.d1Bonus) || 0;
  return 0;
}

function attachPreviews(battle, pending) {
  const atkSide = pending.atkSide;
  const defSide = pending.defSide;
  const playerRole = atkSide === 'player' ? 'atk' : 'def';
  pending.atkCards.forEach(c => { c.preview = previewForCard(battle, pending, c, 'atk', pending.defCards); });
  pending.defCards.forEach(c => { c.preview = previewForCard(battle, pending, c, 'def', pending.atkCards); });
  battle.hand = playerRole === 'atk' ? pending.atkCards : pending.defCards;
  battle.handRole = playerRole === 'atk' ? 'ATK' : 'DEF';
  return { playerRole };
}

// ============================================================
// 特殊机制结算
// ============================================================
function freshContext() {
  return {
    atkChance: 0, defChance: 0,
    atkDmgMult: 1, defDmgMult: 1,
    tlAtkMod: 0, tlDefMod: 0,
    d1Bonus: 0,            // TERRAIN（防御方）：D1 +1
    atkTarget: 'random',   // random | priority | single | barrage
    defTarget: 'random',
    noAdvance: false,
    extraAdvance: 0,
    ignoreMitigation: false,
    transferHalf: false,
    transferRatio: 0.7,
    selfDamage: 0,
    selfDamageSide: null,
    heal: 0,
    disableAtkSpecial: false,
    disableDefSpecial: false,
    noAtkDamage: false,    // DRONE：该方只治疗、不造成伤害
    noDefDamage: false,
    notes: [],
  };
}

function applySpecial(special, owner, ctx, pending, battle, card) {
  const foe = otherRole(owner);
  const ownerCount = owner === 'atk' ? pending.atkParticipants.length : pending.defParticipants.length;
  const addChance = (r, v) => { if (r === 'atk') ctx.atkChance += v; else ctx.defChance += v; };
  const mulDmg = (r, v) => { if (r === 'atk') ctx.atkDmgMult *= v; else ctx.defDmgMult *= v; };
  const ownerLabel = owner === 'atk' ? '进攻' : '防御';
  const meta = SPECIAL_META[special];
  const note = meta ? `${meta.name}：${meta.desc}` : special;
  switch (special) {
    case 'CROSSFIRE':
      if (ownerCount >= 2) { addChance(owner, 0.08); mulDmg(owner, 1.15); ctx.notes.push(`交叉火网：${ownerLabel}成功率 +8%、伤害 ×1.15`); }
      else ctx.notes.push('交叉火网：参战不足 2，未生效');
      break;
    case 'JAM':
      addChance(foe, -0.08);
      if (foe === 'atk') ctx.tlAtkMod -= 2; else ctx.tlDefMod -= 2;
      ctx.notes.push('电子干扰：敌方成功率 −8%、战术等级 −2');
      break;
    case 'SMOKE':
      addChance(owner, 0.10);
      if (owner === 'def') ctx.noAdvance = true;
      ctx.notes.push('烟幕规避：防御成功率 +10%，进攻方本回合无法推进');
      break;
    case 'AMBUSH':
      addChance(owner, 0.10); mulDmg(owner, 1.15);
      ctx.notes.push('伏击：防御成功率 +10%、反击伤害 ×1.15');
      break;
    case 'DECAP':
      addChance(owner, -0.06); mulDmg(owner, 1.35);
      ctx.atkTarget = 'priority';
      ctx.notes.push('斩首行动：成功率 −6%、伤害 ×1.35、优先打击指挥/侦察单位');
      break;
    case 'PINCER':
      if (ownerCount >= 3) { addChance(owner, 0.10); ctx.extraAdvance += 1; ctx.notes.push('钳形攻势：成功率 +10%、突破阶段 +1'); }
      else ctx.notes.push('钳形攻势：参战不足 3，未生效');
      break;
    case 'BARRAGE':
      addChance(owner, -0.06); ctx.atkTarget = 'barrage';
      ctx.notes.push('弹幕覆盖：成功率 −6%、对全部防御参战单位均摊伤害');
      break;
    case 'AP':
      mulDmg(owner, 1.10); ctx.ignoreMitigation = true;
      ctx.notes.push('破甲弹：伤害 ×1.10、无视机动减伤');
      break;
    case 'DRONE':
      ctx.heal += 45;
      if (owner === 'atk') ctx.noAtkDamage = true; else ctx.noDefDamage = true;
      ctx.notes.push('维修无人机：治疗己方最低 HP 单位 45；本交火该方不造成伤害');
      break;
    case 'DATALINK':
      ctx.notes.push('数据链：之后 2 回合己方成功率 +5%、战术等级 +1（可叠加）');
      break;
    case 'OVERLOAD':
      mulDmg(owner, 1.20);
      ctx.selfDamage = Math.max(ctx.selfDamage, 4);
      ctx.selfDamageSide = owner;
      ctx.notes.push('超载射击：伤害 ×1.20、该方参战单位自损 4 HP');
      break;
    case 'DECOY':
      ctx.transferHalf = true;
      ctx.transferRatio = 0.7;
      ctx.notes.push('诱饵：70% 伤害转移到预备单位（无预备则无效）');
      break;
    case 'SNIPEX':
      addChance(owner, 0.08); mulDmg(owner, 1.25); ctx.atkTarget = 'single';
      ctx.notes.push('定点清除：成功率 +8%、伤害 ×1.25、只打一个目标');
      break;
    case 'FEIGN':
      addChance(owner, 0.08);
      ctx.notes.push('佯退：防御成功率 +8%、下回合该方进攻成功率 +8%');
      break;
    case 'EMP':
      ctx.notes.push('电磁脉冲：无效化敌方本回合特殊效果');
      break;
    case 'TERRAIN':
      if (owner === 'def') {
        addChance(owner, 0.10);
        ctx.d1Bonus += 1;
        ctx.notes.push('地形利用：防御成功率 +10%、D1 +1');
      } else {
        addChance(owner, 0.05);
        ctx.notes.push('地形利用（非防御方）：进攻成功率 +5%（防御方使用时更强）');
      }
      break;
    default:
      ctx.notes.push(note);
      break;
  }
}

// 计算本交火实际生效的特殊（含 EMP 压制、数据链等持久效果）
function collectContext(battle, pending, atkCard, defCard) {
  const ctx = freshContext();
  const atkSpecial = atkCard && atkCard.special;
  const defSpecial = defCard && defCard.special;
  let atkSuppressed = false, defSuppressed = false;
  if (atkSpecial === 'EMP') defSuppressed = true;
  if (defSpecial === 'EMP') atkSuppressed = true;
  if (atkSpecial && !atkSuppressed) applySpecial(atkSpecial, 'atk', ctx, pending, battle, atkCard);
  if (defSpecial && !defSuppressed) applySpecial(defSpecial, 'def', ctx, pending, battle, defCard);
  // 卡片属性加成（升到 A1/D1/A2/D2）
  const atkBoost = boostToMods(atkCard, 'atk');
  const defBoost = boostToMods(defCard, 'def');
  ctx.atkBoost = atkBoost;
  ctx.defBoost = defBoost;
  return { ctx, atkSuppressed, defSuppressed };
}

// ============================================================
// 掷骰 / 伤害 / 推进
// ============================================================
function rollTL(battle, card, E, tlPenalty) {
  const lo = clamp(Math.round((card.tl && card.tl[0]) || 3), 1, 10);
  const hi = clamp(Math.round((card.tl && card.tl[1]) || (lo + 3)), lo, 10);
  const tl0 = bInt(battle, lo, hi);
  const shift = clamp(Math.round(E / 2), BATTLE_CONST.TL_SHIFT_MIN, BATTLE_CONST.TL_SHIFT_MAX);
  const tl = clamp(tl0 + shift - (tlPenalty || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  return { tl0, shift, tl, window: [lo, hi] };
}

function computeE(battle, side, card, draw, cmdInfo) {
  const units = draw.draws.filter(d => d.unit).map(d => d.unit);
  const b = normalizeCardBoost(card);
  const cmdBoost = String(b.stat).toUpperCase() === 'CMD' ? clamp(Number(b.val) || 0, -1, 1) : 0;
  const exeBoost = String(b.stat).toUpperCase() === 'EXE' ? clamp(Number(b.val) || 0, -1, 1) : 0;
  const cmdN = cmdInfo.unit ? (cmdInfo.unit.stats.CMD - cmdInfo.penalty) : 7;
  const exeN = units.length ? avg(units.map(u => u.stats.EXE)) : 7;
  const E = 0.5 * ((cmdN - 7) + cmdBoost) + 0.5 * ((exeN - 7) + exeBoost);
  return { E, cmdN: cmdN + cmdBoost, units };
}

function rollAdvance(battle, delta2) {
  let row = ADVANCE_TABLE[ADVANCE_TABLE.length - 1];
  for (const r of ADVANCE_TABLE) { if (delta2 <= r.max) { row = r; break; } }
  const roll = bRnd(battle) * 100;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc += row.p[i];
    if (roll < acc) return { R: i + 1, p: row.p, roll };
  }
  return { R: 4, p: row.p, roll };
}

function pickRandom(battle, arr) { return arr && arr.length ? bPick(battle, arr) : null; }

function mitigationFactor(target, ignore) {
  if (ignore) return 1;
  const mob = Number(target && target.stats ? target.stats.MOB : 7) || 7;
  // BALANCE_BATTLE R5：0.008 → 0.03（MOB 20 时减伤约 39%），破甲弹的「无视机动减伤」才有意义
  const f = 1 - 0.03 * clamp(mob - 7, 0, 13);
  return clamp(f, 0.55, 1);
}

function buildAtkDamage(battle, pending, ctx, atkParticipants, defParticipants, counterMult = 1) {
  const events = [];
  if (!atkParticipants.length || !defParticipants.length) return events;
  const mult = ctx.atkDmgMult * counterMult * BATTLE_TUNING.dmgScale;
  const baseOf = u => Math.round(BATTLE_CONST.ATK_DMG_BASE + (u.stats.PWR || 7) * BATTLE_CONST.ATK_DMG_PWR);
  let targets = defParticipants.slice();
  if (ctx.atkTarget === 'single') {
    const t = bPick(battle, targets);
    targets = t ? [t] : [];
  }
  if (ctx.atkTarget === 'barrage') {
    // 弹幕覆盖：总伤害 = 全部进攻参战单位的正常伤害之和，均摊到全部防御参战单位（不打折、不命中判定）
    const total = atkParticipants.reduce((s, u) => s + baseOf(u), 0) * mult;
    const per = Math.max(1, Math.round(total / Math.max(1, defParticipants.length)));
    const from = bPick(battle, atkParticipants);
    for (const t of defParticipants) {
      events.push(makeDamageEvent(battle, 'atk', from, t, per, true, ctx));
    }
    return events;
  }
  const priorityPool = () => {
    const order = ['P2', 'P1', 'P8', 'P9'];
    for (const seat of order) {
      const hit = defParticipants.find(u => u.seat === seat);
      if (hit) return [hit];
    }
    return targets;
  };
  for (const from of atkParticipants) {
    const pool = ctx.atkTarget === 'priority' ? priorityPool() : targets;
    const t = bPick(battle, pool);
    if (!t) continue;
    const dmg = Math.max(1, Math.round(baseOf(from) * mult * mitigationFactor(t, ctx.ignoreMitigation)));
    events.push(makeDamageEvent(battle, 'atk', from, t, dmg, false, ctx));
  }
  // 诱饵：按比例把伤害转移到防御方预备单位
  if (ctx.transferHalf) {
    const defSide = pending.defSide;
    const reserve = battle.units[defSide].slice(9, 12).find(u => u && u.present && u.alive);
    if (reserve) {
      const ratio = clamp(Number(ctx.transferRatio) || 0.5, 0, 0.9);
      for (const ev of events) {
        const toRes = Math.max(1, Math.round(ev.dmg * ratio));
        ev.dmg = Math.max(1, ev.dmg - toRes);
        ev.transfer = { toId: reserve.id, toName: reserve.name, dmg: toRes };
      }
    }
  }
  return events;
}

function buildDefDamage(battle, pending, ctx, atkParticipants, defParticipants, counterMult = 1) {
  const events = [];
  if (!atkParticipants.length || !defParticipants.length) return events;
  const mult = ctx.defDmgMult * counterMult * BATTLE_TUNING.dmgScale;
  const baseOf = u => Math.round(BATTLE_CONST.DEF_DMG_BASE + (u.stats.PWR || 7) * BATTLE_CONST.DEF_DMG_PWR);
  for (const from of defParticipants) {
    const t = bPick(battle, atkParticipants);
    if (!t) continue;
    const dmg = Math.max(1, Math.round(baseOf(from) * mult * mitigationFactor(t, false)));
    events.push(makeDamageEvent(battle, 'def', from, t, dmg, false, ctx));
  }
  return events;
}

function makeDamageEvent(battle, fromRole, from, to, dmg, barrage, ctx) {
  return {
    fromRole,
    fromId: from.id,
    fromName: from.name,
    fromSeat: from.seat,
    toId: to.id,
    toName: to.name,
    toSeat: to.seat,
    fromSide: from.side || (fromRole === 'atk' ? battle.pending.atkSide : battle.pending.defSide),
    toSide: to.side || (fromRole === 'atk' ? battle.pending.defSide : battle.pending.atkSide),
    dmg,
    barrage: !!barrage,
    transfer: null,
  };
}

function applyDamageEvents(battle, events) {
  for (const ev of events) {
    const to = findUnitAnySide(battle, ev.toId);
    if (to && to.present && to.alive) {
      to.hp -= ev.dmg;
      to.hitsTaken = (to.hitsTaken || 0) + 1;
      to.damage = (to.damage || 0) + ev.dmg;
      const fromSide = ev.fromSide || (ev.fromRole === 'atk' ? battle.pending.atkSide : battle.pending.defSide);
      if (fromSide && battle.stats[fromSide]) battle.stats[fromSide].damage = (battle.stats[fromSide].damage || 0) + ev.dmg;
    }
    if (ev.transfer) {
      const res = findUnitAnySide(battle, ev.transfer.toId);
      if (res && res.present && res.alive) {
        res.hp -= ev.transfer.dmg;
        res.hitsTaken = (res.hitsTaken || 0) + 1;
        res.damage = (res.damage || 0) + ev.transfer.dmg;
        const fromSide = ev.fromSide || (ev.fromRole === 'atk' ? battle.pending.atkSide : battle.pending.defSide);
        if (fromSide && battle.stats[fromSide]) battle.stats[fromSide].damage = (battle.stats[fromSide].damage || 0) + ev.transfer.dmg;
      }
    }
  }
}

function findUnitAnySide(battle, id) {
  for (const side of SIDES) {
    const u = battle.units[side].find(x => x && x.id === id);
    if (u) return u;
  }
  return null;
}

function baseCoreDamage(battle, scorer) {
  const pwr = (Number(scorer.stats.PWR) || 7) - 7;
  const mob = (Number(scorer.stats.MOB) || 7) - 7;
  const g1 = scorer.general && scorer.general.G1 != null ? scorer.general.G1 : 7;
  const rand = BATTLE_CONST.CORE_DMG_VAR[0] + (BATTLE_CONST.CORE_DMG_VAR[1] - BATTLE_CONST.CORE_DMG_VAR[0]) * bRnd(battle);
  return Math.max(1, Math.round(
    BATTLE_CONST.CORE_DMG_BASE * BATTLE_TUNING.coreScale *
    (1 + BATTLE_CONST.CORE_DMG_PWR * (pwr + mob)) *
    (1 + BATTLE_CONST.CORE_DMG_G1 * (g1 / 20)) * rand *
    traitCoreDamageMult(battle, scorer) // 特性机制 v4：突击队长核心打击增伤
  ));
}

// 突破推进：突入单位进入推进带，满带/IV 触发核心打击
function resolveAdvance(battle, pending, ctx, atkParticipants) {
  const atkSide = pending.atkSide;
  if (!atkParticipants.length) return { R: 0, moves: [], coreStrike: [], strikeEvents: [], striker: null };
  const band = battle.runners[atkSide] || (battle.runners[atkSide] = []);
  const A2 = pending.compare.A2 + (ctx.atkBoost ? ctx.atkBoost.A2 : 0);
  const A2eff = pending.compare.A2;
  const D2eff = pending.compare.D2;
  const rr = rollAdvance(battle, (A2eff + (ctx.atkBoost ? ctx.atkBoost.A2 : 0)) - D2eff);
  let R = clamp(rr.R + (ctx.extraAdvance || 0), 1, 4);
  const striker = bPick(battle, atkParticipants);
  const moves = [];
  const coreUnits = [];
  if (ctx.noAdvance) {
    return { R: 0, moves: [{ type: 'blocked', text: '烟幕遮蔽，无法推进' }], coreStrike: [], strikeEvents: [], striker: { id: striker.id, name: striker.name } };
  }
  if (R >= 4) {
    // 全面突破/核心打击：突击位直接打击核心，梯队归零
    coreUnits.push(striker);
    moves.push({ type: 'full', unitId: striker.id, unitName: striker.name, text: `${striker.name} 达成全面突破，直击敌方核心` });
  } else {
    // 已有突入单位统一推进
    const remain = [];
    for (const r of band) {
      r.stage += 1;
      if (r.stage >= 4) {
        const u = unitById(battle, atkSide, r.unitId);
        if (u) coreUnits.push(u);
        moves.push({ type: 'core', unitId: r.unitId, unitName: r.name, text: `${r.name} 突破至敌方核心` });
      } else {
        remain.push(r);
        moves.push({ type: 'advance', unitId: r.unitId, unitName: r.name, stage: r.stage, text: `${r.name} 推进至${bandStageName(r.stage)}` });
      }
    }
    battle.runners[atkSide] = remain;
    // 新突击位放入对应据点，占位则顺延
    let stage = clamp(R, 1, 3);
    let guard = 0;
    while (guard++ < 8) {
      const occ = battle.runners[atkSide].find(r => r.stage === stage);
      if (!occ) break;
      for (const r of battle.runners[atkSide]) {
        if (r.stage >= stage) {
          r.stage += 1;
          if (r.stage >= 4) {
            const u = unitById(battle, atkSide, r.unitId);
            if (u) coreUnits.push(u);
            moves.push({ type: 'core', unitId: r.unitId, unitName: r.name, text: `${r.name} 突破至敌方核心` });
          }
        }
      }
      battle.runners[atkSide] = battle.runners[atkSide].filter(r => r.stage <= 3);
    }
    if (!battle.runners[atkSide].some(r => r.stage === stage)) {
      battle.runners[atkSide].push({ unitId: striker.id, stage, name: striker.name });
      striker.runner = stage;
      moves.push({ type: 'place', unitId: striker.id, unitName: striker.name, stage, text: `${striker.name} 突入至${bandStageName(stage)}` });
    }
  }
  // 核心打击：每个触发单位对防御参战单位造成大伤害，然后推进带归零
  const strikeEvents = [];
  if (coreUnits.length) {
    for (const scorer of coreUnits.slice(0, 4)) {
      const base = baseCoreDamage(battle, scorer);
      for (const t of pending.defParticipants) {
        if (!t || !t.present || !t.alive || t.hp <= 0) continue;
        strikeEvents.push({
          fromRole: 'atk', fromSide: atkSide, fromId: scorer.id, fromName: scorer.name, fromSeat: scorer.seat,
          toId: t.id, toName: t.name, toSeat: t.seat, toSide: pending.defSide,
          dmg: base, core: true, transfer: null,
        });
      }
      moves.push({ type: 'strike', unitId: scorer.id, unitName: scorer.name, text: `核心打击：${scorer.name} 对敌方核心造成 ${base} 点范围伤害` });
    }
    battle.runners[atkSide] = [];
    for (const r of band) { const u = unitById(battle, atkSide, r.unitId); if (u) u.runner = false; }
    for (const u of allAliveUnits(battle, atkSide)) u.runner = false;
  }
  return {
    R,
    moves,
    coreStrike: coreUnits.map(u => ({ id: u.id, name: u.name })),
    strikeEvents,
    striker: { id: striker.id, name: striker.name },
  };
}

function bandStageName(stage) {
  return ({ 1: '前沿据点 I', 2: '纵深据点 II', 3: '后方据点 III', 4: '敌方核心' })[stage] || `据点 ${stage}`;
}

// ============================================================
// 击坠 / 预备队 / 结束
// ============================================================
function crashCheck(battle, side, unit) {
  unit.alive = false;
  unit.destroyed = true;
  unit.hp = 0;
  unit.runner = false;
  for (const s of SIDES) battle.runners[s] = battle.runners[s].filter(r => r.unitId !== unit.id);
  const g8 = unit.general && unit.general.G8 != null ? unit.general.G8 : 7;
  const g9 = unit.general && unit.general.G9 != null ? unit.general.G9 : 7;
  // 特性机制 v4：被击坠时的生还判定修正（八分钟余烬等）
  const crashFx = traitCrashMods(battle, unit);
  const pInj = clamp(BATTLE_CONST.INJ_BASE - BATTLE_CONST.INJ_SLOPE * (g8 - 7), BATTLE_CONST.INJ_MIN, BATTLE_CONST.INJ_MAX);
  const injured = bChance(battle, pInj);
  let outcome = '生还';
  if (injured) {
    const pDeathBase = clamp(BATTLE_CONST.DEATH_BASE - BATTLE_CONST.DEATH_SLOPE * (g9 - 7), BATTLE_CONST.DEATH_MIN, BATTLE_CONST.DEATH_MAX);
    const pDeath = clamp(pDeathBase * (crashFx.deathMult || 1), 0, 1);
    outcome = bChance(battle, pDeath) ? '死亡' : '重伤';
  }
  for (const n of crashFx.notes) log(battle, 'trait', n);
  unit.pilotOutcome = outcome;
  const st = battle.stats[side];
  if (outcome === '死亡') { st.deaths += 1; unit.pilotOutcomeType = 'dead'; }
  else if (outcome === '重伤') { st.injured += 1; unit.pilotOutcomeType = 'injured'; }
  else { st.survived += 1; unit.pilotOutcomeType = 'survived'; }
  battle.stats[otherSide(side)].kills += 1;
  log(battle, 'crash',
    `${sideLabel(side)} ${unit.label}「${unit.name}」单位损毁：${injured ? `抗伤病失败 → ${outcome}` : '抗伤病成功 → 生还'}`,
    { unitId: unit.id, side, outcome });
  pushText(battle, `${sideLabel(side)} ${unit.label}「${unit.name}」损毁（${outcome}）。`);
  // 特性机制 v4：队友被击毁事件（复仇 / 恐慌），本场持续生效
  const destroyedEvt = onBattleEvent(battle, 'unit_destroyed', { unit, side });
  for (const n of destroyedEvt.notes) log(battle, 'trait', n);
}

function resolveDestroyed(battle) {
  for (const side of SIDES) {
    for (const u of battle.units[side]) {
      if (u && u.present && u.alive && u.hp <= 0) crashCheck(battle, side, u);
    }
  }
}

function healLowest(battle, side, amount) {
  const list = allAliveUnits(battle, side).filter(u => u.hp < u.maxHp);
  if (!list.length) return null;
  list.sort((a, b) => a.hp - b.hp);
  const u = list[0];
  const heal = Math.min(amount, u.maxHp - u.hp);
  u.hp += heal;
  return { unitId: u.id, name: u.name, heal };
}

function deployReserves(battle, side) {
  const units = battle.units[side];
  const fieldAlive = units.slice(0, 9).filter(u => u && u.present && u.alive).length;
  const emptySlots = [];
  for (let i = 0; i < 9; i++) {
    const u = units[i];
    if (!u || !u.present || !u.alive) emptySlots.push(i);
  }
  const readyReserves = [];
  for (let i = 9; i < 12; i++) {
    const u = units[i];
    if (u && u.present && u.alive) readyReserves.push(i);
  }
  if (!emptySlots.length || !readyReserves.length) return 0;
  const max = fieldAlive === 0 ? 3 : 1;
  let count = 0;
  for (const slot of emptySlots) {
    if (count >= max) break;
    const rIdx = readyReserves.shift();
    if (rIdx == null) break;
    const reserve = units[rIdx];
    reserve.seat = SEATS[slot];
    reserve.seatIndex = slot;
    reserve.label = seatLabel(SEATS[slot]);
    reserve.adapt = 2;
    reserve.reserveIndex = -1;
    units[slot] = reserve;
    units[rIdx] = emptyUnit(side, null, rIdx, rIdx - 9);
    count++;
    log(battle, 'deploy',
      `${sideLabel(side)} 预备队投入：${seatLabel(SEATS[slot])} 补入「${reserve.name}」（适配期 1 次交火）`,
      { unitId: reserve.id, side, seat: SEATS[slot] });
    pushText(battle, `${sideLabel(side)} 预备队「${reserve.name}」投入 ${seatLabel(SEATS[slot])}。`);
  }
  return count;
}

function tickEffectsAtRound(battle) {
  if (!battle.effects) return;
  for (const side of SIDES) {
    const e = battle.effects[side];
    if (!e) continue;
    if (e.datalink > 0) {
      e.datalinkRounds = (e.datalinkRounds || 0) - 1;
      if (e.datalinkRounds <= 0) { e.datalink = 0; e.datalinkRounds = 0; }
    }
  }
}

function decideByRemain(battle, reason) {
  const ps = countAlive(battle, 'player');
  const es = countAlive(battle, 'enemy');
  let winner = 'draw';
  if (ps.total !== es.total) winner = ps.total > es.total ? 'player' : 'enemy';
  else if (ps.hp !== es.hp) winner = ps.hp > es.hp ? 'player' : 'enemy';
  finalize(battle, winner, reason || 'decision');
}

// 战线崩溃：一方战力不足以继续组织交火时结束（防止残局拖满 10 回合）
function checkCollapse(battle) {
  if (battle.result) return true;
  const ps = countAlive(battle, 'player');
  const es = countAlive(battle, 'enemy');
  const crippled = c => c.total <= BATTLE_TUNING.collapseUnits || (c.maxHp > 0 && c.hp / c.maxHp <= BATTLE_TUNING.collapseHpRatio);
  const pC = crippled(ps);
  const eC = crippled(es);
  if (!pC && !eC) return false;
  let winner;
  if (pC && eC) {
    if (ps.total !== es.total) winner = ps.total > es.total ? 'player' : 'enemy';
    else winner = ps.hp >= es.hp ? 'player' : 'enemy';
  } else {
    winner = pC ? 'enemy' : 'player';
  }
  log(battle, 'collapse',
    `${winner === 'player' ? 'BETA' : '我方'}战线崩溃（存活 ${winner === 'player' ? es.total : ps.total}/12、` +
    `剩余 HP ${Math.round(winner === 'player' ? es.hp : ps.hp)}）→ 战斗结束`);
  // 体验保护：崩溃也不早于 MIN_ROUNDS 结算（只校正展示回合，与全灭路径口径一致）
  if (battle.round < BATTLE_CONST.MIN_ROUNDS) {
    log(battle, 'round', `战线崩溃发生在前 ${BATTLE_CONST.MIN_ROUNDS} 回合内，按战斗体验保护扫荡至第 ${BATTLE_CONST.MIN_ROUNDS} 回合后结算`);
    battle.round = BATTLE_CONST.MIN_ROUNDS;
    battle.innings = battle.round;
    battle.phase = 'second';
    battle.breaks = BATTLE_CONST.BREAKS_PER_PHASE;
  }
  finalize(battle, winner, 'collapse');
  return true;
}

function checkEnd(battle, reason) {
  if (battle.result) return true;
  const ps = countAlive(battle, 'player');
  const es = countAlive(battle, 'enemy');
  if (ps.total === 0 || es.total === 0) {
    const winner = ps.total === 0 && es.total === 0 ? 'draw' : ps.total === 0 ? 'enemy' : 'player';
    if (battle.round < BATTLE_CONST.MIN_ROUNDS) {
      log(battle, 'round', `一方全灭，但按战斗体验保护扫荡至第 ${BATTLE_CONST.MIN_ROUNDS} 回合后结算`);
      battle.round = BATTLE_CONST.MIN_ROUNDS;
      battle.innings = battle.round;
      battle.phase = 'second';
      battle.breaks = BATTLE_CONST.BREAKS_PER_PHASE;
    }
    finalize(battle, winner, reason || 'annihilation');
    return true;
  }
  return false;
}

// ============================================================
// 交火准备 / 结算
// ============================================================
function prepareEngagement(state, battle) {
  if (battle.result) return false;
  // 适配期倒计时
  for (const side of SIDES) {
    for (const u of battle.units[side]) if (u && u.adapt > 0) u.adapt--;
  }
  const atkSide = battle.phase === 'first' ? battle.firstSide : otherSide(battle.firstSide);
  const defSide = otherSide(atkSide);
  battle.attackerSide = atkSide;
  // 在场 9 席全空但预备队还有存活单位 → 先投入预备队再抽签（BALANCE_BATTLE R6；也避免 0 参战席）
  for (const side of SIDES) {
    const fieldAlive = battle.units[side].slice(0, 9).filter(u => u && u.present && u.alive).length;
    if (fieldAlive === 0) deployReserves(battle, side);
  }
  const atkAlive = allAliveUnits(battle, atkSide).length;
  const defAlive = allAliveUnits(battle, defSide).length;
  if (atkAlive === 0 || defAlive === 0) { checkEnd(battle, 'annihilation'); return false; }

  const atkDraw = drawSeats(battle, atkSide);
  const defDraw = drawSeats(battle, defSide);
  const atkParticipants = atkDraw.draws.filter(d => d.unit).map(d => d.unit);
  const defParticipants = defDraw.draws.filter(d => d.unit).map(d => d.unit);
  if (!atkParticipants.length || !defParticipants.length) {
    // 极端兜底（QA_BATTLE P1-1）：任何情况下都不允许 0 参战席进入掷骰，直接按剩余战力判定
    log(battle, 'draw', '接触中断：一方抽签后无可用参战单位，按剩余战力判定');
    decideByRemain(battle, 'decision');
    return false;
  }
  const compare = computeCompare(battle, atkSide, defSide, atkDraw, defDraw);
  battle.phaseEngagements = battle.phaseEngagements || 0;

  const atkCards = buildHand(battle, atkSide, atkDraw, 'atk');
  const defCards = buildHand(battle, defSide, defDraw, 'def');
  const pending = {
    roundNo: battle.round, phase: battle.phase,
    atkSide, defSide,
    atkDraw, defDraw, atkParticipants, defParticipants,
    compare, atkCards, defCards,
  };
  battle.pending = pending;
  attachPreviews(battle, pending);
  battle.phaseState = 'briefing';
  battle.chances = BATTLE_CONST.BREAKS_PER_PHASE - battle.breaks;

  const atkNames = atkDraw.draws.map(d => d.unit ? `${d.seat} ${d.unit.name}` : `${d.seat} 缺编`);
  const defNames = defDraw.draws.map(d => d.unit ? `${d.seat} ${d.unit.name}` : `${d.seat} 缺编`);
  log(battle, 'draw',
    `第 ${battle.round} 回合 · ${battle.phase === 'first' ? '先手阶段' : '后手阶段'} · 第 ${battle.pitch + 1} 次交火：` +
    `${sideLabel(atkSide)}发起进攻。战场调度：进攻方抽出 ${atkDraw.draws.length} 席【${atkNames.join('、')}】，` +
    `防御方抽出 ${defDraw.draws.length} 席【${defNames.join('、')}】` +
    `${atkDraw.empty ? '（进攻方缺编：判定属性 −3、战术等级 −2）' : ''}${defDraw.empty ? '（防御方缺编：防御属性 −3、战术等级 −2）' : ''}`,
    { atkSeats: atkDraw.draws.map(d => d.seat), defSeats: defDraw.draws.map(d => d.seat) });
  log(battle, 'compare',
    `集结与对比：进攻方 A1 ${compare.A1.toFixed(2)} / A2 ${compare.A2.toFixed(2)}（${compare.atkCount} 单位）` +
    ` vs 防御方 D1 ${compare.D1.toFixed(2)} / D2 ${compare.D2.toFixed(2)}（9 席加权）；` +
    `CMD 差 ${compare.cmdDiff >= 0 ? '+' : ''}${compare.cmdDiff}；` +
    `进攻成功率 ${(compare.atkChance * 100).toFixed(1)}% / 防御成功率 ${(compare.defChance * 100).toFixed(1)}%`);
  pushText(battle, `交火 #${battle.pitch + 1}：${sideLabel(atkSide)}进攻（进攻 ${(compare.atkChance * 100).toFixed(0)}% / 防御 ${(compare.defChance * 100).toFixed(0)}%）。`);
  return true;
}

function chooseCard(battle, cards, cardId, foeCards) {
  if (cardId != null) {
    const found = (cards || []).find(c => c && (c.uid === cardId || c.id === cardId));
    if (found) return found;
  }
  return autoPickCard(battle, cards, foeCards);
}

// autoPick：不再“特殊卡 +2.4 必选”；普通卡按属性/情境/克制参与竞争（BALANCE_BATTLE R5）
function autoPickCard(battle, cards, foeCards) {
  if (!cards || !cards.length) return null;
  const role = (cards[0] && cards[0].side === 'DEF') ? 'def' : 'atk';
  const p = battle && battle.pending;
  const ownerCount = p ? (role === 'atk' ? (p.atkParticipants || []).length : (p.defParticipants || []).length) : 4;
  const ownerSide = p ? (role === 'atk' ? p.atkSide : p.defSide) : 'player';
  const ownAlive = battle && battle.units ? (battle.units[ownerSide] || []).filter(u => u && u.present && u.alive) : [];
  const damaged = ownAlive.some(u => u.hp < u.maxHp - 5);
  const reservesAlive = ownAlive.some(u => u.reserveIndex >= 0);
  const foeHasSpecial = (foeCards || []).some(c => c && c.special);
  // 情境判定：特殊卡的条件不满足时大幅降权，给普通卡让位
  const situational = (c) => {
    if (!c.special) return 0;
    switch (c.special) {
      case 'DRONE': return damaged ? 0.6 : -2.2;
      case 'DECOY': return reservesAlive ? 0.4 : -2.0;
      case 'PINCER': return ownerCount >= 3 ? 0.5 : -1.8;
      case 'CROSSFIRE': return ownerCount >= 2 ? 0.4 : -1.8;
      case 'EMP': return foeHasSpecial ? 0.6 : -2.0;
      case 'BARRAGE': return ownerCount >= 3 ? 0.3 : -0.8;
      default: return 0;
    }
  };
  const weight = role === 'atk'
    ? { PWR: 1.5, ACC: 1.2, MOB: 1.0, SNS: 0.55, RNG: 0.55, CMD: 0.7, EXE: 0.6, TL: 0.8 }
    : { PWR: 0.7, ACC: 0.8, MOB: 1.0, SNS: 1.4, RNG: 1.3, CMD: 0.7, EXE: 0.6, TL: 0.8 };
  let best = cards[0], bestScore = -Infinity;
  for (const c of cards) {
    const b = normalizeCardBoost(c);
    const lo = c.tl ? c.tl[0] : 3;
    const hi = c.tl ? c.tl[1] : 6;
    const pv = c.preview && c.preview.mods ? c.preview.mods : null;
    let score = (weight[String(b.stat).toUpperCase()] || 0.6) * Math.abs(Number(b.val) || 1) * 1.8;
    score += ((lo + hi) / 2) * 0.15;
    if (pv) {
      if (role === 'atk') {
        score += (pv.atkChance || 0) * 18;
        score += ((pv.dmgAtk || 1) - 1) * 14;
      } else {
        score += (pv.defChance || 0) * 18;
        score += ((pv.dmgDef || 1) - 1) * 14;
      }
      score += (pv.counterChance || 0) * 26 + ((pv.counterDmg || 1) - 1) * 16;
    }
    // 特殊卡的固定权重从 +2.4 降到 +0.4；条件不满足时再降权
    if (c.special) score += 0.4 + situational(c);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function resolveEngagement(state, battle, cardId) {
  const p = battle.pending;
  if (!p) return;
  battle.phaseState = 'resolving';
  const atkSide = p.atkSide;
  const defSide = p.defSide;
  const playerIsAtk = atkSide === 'player';
  const atkCard = chooseCard(battle, p.atkCards, playerIsAtk ? cardId : null, p.defCards);
  const defCard = chooseCard(battle, p.defCards, playerIsAtk ? null : cardId, p.atkCards);
  const { ctx, atkSuppressed, defSuppressed } = collectContext(battle, p, atkCard, defCard);
  // 特性机制 v4：交火前聚合双方参战单位的条件型机制
  // （残血 / 首次交火 / 防守方 / 无预备 / 敌方激光 / 夜战 / 连续战斗 / 参战≥3 …）
  const atkUnitTrait = collectTraitMods(p.atkParticipants, 'engage', {
    battle, role: 'atk', side: atkSide, foeSide: defSide, pending: p,
    participantCount: (p.atkParticipants || []).length
  });
  const defUnitTrait = collectTraitMods(p.defParticipants, 'engage', {
    battle, role: 'def', side: defSide, foeSide: atkSide, pending: p,
    participantCount: (p.defParticipants || []).length
  });
  const traitNotes = atkUnitTrait.notes.concat(defUnitTrait.notes);

  const atkCmd = commandInfo(battle, atkSide, atkSide);
  const defCmd = commandInfo(battle, defSide, atkSide);
  const atkE = computeE(battle, atkSide, atkCard, p.atkDraw, atkCmd);
  const defE = computeE(battle, defSide, defCard, p.defDraw, defCmd);
  let atkTL = rollTL(battle, atkCard, atkE.E, p.compare.tlAtkPenalty).tl;
  let defTL = rollTL(battle, defCard, defE.E, p.compare.tlDefPenalty).tl;
  atkTL = clamp(atkTL + ctx.tlAtkMod, BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  defTL = clamp(defTL + ctx.tlDefMod, BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  // 数据链 / 佯退的持久 TL 战果（此前 compare.tlBonus 从未被消费 → QA P2-3）
  atkTL = clamp(atkTL + (p.compare.tlAtkBonus || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  defTL = clamp(defTL + (p.compare.tlDefBonus || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  // 卡牌 TL 加成（ATK-011 / DEF-012 / GEN-002 / GEN-006 / ATK-025 等，TL 不再是死属性）
  const atkBoost = ctx.atkBoost || { A1: 0, A2: 0, D1: 0, D2: 0, TL: 0, CMD: 0, EXE: 0, chance: 0, dmgMult: 1 };
  const defBoost = ctx.defBoost || { A1: 0, A2: 0, D1: 0, D2: 0, TL: 0, CMD: 0, EXE: 0, chance: 0, dmgMult: 1 };
  atkTL = clamp(atkTL + (atkBoost.TL || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  defTL = clamp(defTL + (defBoost.TL || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  // CMD 压制
  if (Math.abs(p.compare.cmdDiff) >= BATTLE_CONST.SUPPRESS_CMD_DIFF) {
    if (p.compare.cmdDiff > 0) defTL = clamp(defTL - 1, 1, 10);
    else atkTL = clamp(atkTL - 1, 1, 10);
  }
  // 特性机制 v4：电子干扰（整场 TL 压制）+ 条件型 TL 修正
  atkTL = clamp(atkTL - traitTlDebuff(battle, atkSide) + (atkUnitTrait.tlMod || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  defTL = clamp(defTL - traitTlDebuff(battle, defSide) + (defUnitTrait.tlMod || 0), BATTLE_CONST.TL_MIN, BATTLE_CONST.TL_MAX);
  // TL 直接进入成功率与伤害（BALANCE_BATTLE R4）
  const tlDiff = clamp(atkTL - defTL, -8, 8);
  const tlChance = clamp(BATTLE_CONST.TL_CHANCE_SLOPE * tlDiff, -BATTLE_CONST.TL_CHANCE_CAP, BATTLE_CONST.TL_CHANCE_CAP);
  const tlAtkDmg = clamp(1 + BATTLE_CONST.TL_DMG_SLOPE * tlDiff, 1 - BATTLE_CONST.TL_DMG_CAP, 1 + BATTLE_CONST.TL_DMG_CAP);
  const tlDefDmg = clamp(1 - BATTLE_CONST.TL_DMG_SLOPE * tlDiff, 1 - BATTLE_CONST.TL_DMG_CAP, 1 + BATTLE_CONST.TL_DMG_CAP);
  // 克制：本卡战术族克制对方本交火战术族 → 命中/伤害加成（counter 字段此前从未被读取）
  const atkCounter = cardCounterMods(atkCard, defCard);
  const defCounter = cardCounterMods(defCard, atkCard);

  // 最终成功率（基础 + 卡属性 + TL + 克制 + 特殊机制）
  const A1 = p.compare.A1 + atkBoost.A1;
  const A2 = p.compare.A2 + atkBoost.A2;
  const D1 = p.compare.D1 + defBoost.D1 + (ctx.d1Bonus || 0);
  const D2 = p.compare.D2 + defBoost.D2;
  // 以「对比面板」为基线（已含数据链/佯退等持久战果），叠加卡片与特殊机制的增量
  let atkChance = clamp(
    p.compare.atkChance
    + BATTLE_CONST.CHANCE_SLOPE * ((A1 - p.compare.A1) - (D1 - p.compare.D1))
    + ctx.atkChance + (atkBoost.chance || 0) + tlChance + atkCounter.chance,
    BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  let defChance = clamp(
    p.compare.defChance
    + BATTLE_CONST.CHANCE_SLOPE * ((D2 - p.compare.D2) - (A2 - p.compare.A2))
    + ctx.defChance + (defBoost.chance || 0) - tlChance + defCounter.chance,
    BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);

  // 特性机制 v4：条件型成功率修正 + 整场光环（夜战专家 / 联军协调）
  atkChance = clamp(atkChance + atkUnitTrait.chance + traitAuraChance(battle, atkSide), BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);
  defChance = clamp(defChance + defUnitTrait.chance + traitAuraChance(battle, defSide), BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX);

  let atkRoll = bRnd(battle), defRoll = bRnd(battle);
  let atkSuccess = atkRoll < atkChance;
  let defSuccess = defRoll < defChance;
  // 幸运：每场一次失败重掷（仅当参战单位携带「幸运」时才消耗额外随机数，旧对局随机流不受影响）
  if (!atkSuccess) {
    const re = traitTryReroll(battle, atkSide, p.atkParticipants);
    if (re) {
      atkRoll = bRnd(battle); atkSuccess = atkRoll < atkChance;
      traitNotes.push(`幸运：${re.name} 重掷${sideLabel(atkSide)}进攻判定 → ${atkSuccess ? '成功' : '仍失败'}`);
    }
  }
  if (!defSuccess) {
    const re = traitTryReroll(battle, defSide, p.defParticipants);
    if (re) {
      defRoll = bRnd(battle); defSuccess = defRoll < defChance;
      traitNotes.push(`幸运：${re.name} 重掷${sideLabel(defSide)}防御判定 → ${defSuccess ? '成功' : '仍失败'}`);
    }
  }
  let outcome;
  if (atkSuccess && !defSuccess) outcome = OUTCOMES.BREAKTHROUGH;
  else if (!atkSuccess && defSuccess) outcome = OUTCOMES.COUNTERED;
  else if (atkSuccess && defSuccess) outcome = OUTCOMES.CLASH;
  else outcome = OUTCOMES.DISENGAGE;

  // 特性机制 v4：判定成功后才结算的机制（伏击专家等）
  const atkPostTrait = collectTraitMods(p.atkParticipants, 'attack_success', {
    battle, role: 'atk', side: atkSide, foeSide: defSide, success: atkSuccess, pending: p
  });
  const defPostTrait = collectTraitMods(p.defParticipants, 'defense_success', {
    battle, role: 'def', side: defSide, foeSide: atkSide, success: defSuccess, pending: p
  });
  traitNotes.push(...atkPostTrait.notes, ...defPostTrait.notes);

  const last = {
    round: battle.round, phase: battle.phase, pitch: battle.pitch + 1,
    atkSide, defSide,
    atkCard: summarizeCard(atkCard), defCard: summarizeCard(defCard),
    atkSpecial: atkCard && atkCard.special ? atkCard.special : null,
    defSpecial: defCard && defCard.special ? defCard.special : null,
    atkSpecialSuppressed: atkSuppressed, defSpecialSuppressed: defSuppressed,
    specialNotes: ctx.notes.slice(),
    persistentNotes: (p.compare.persistentNotes || []).slice(),
    A1: +A1.toFixed(2), A2: +A2.toFixed(2),
    D1: +D1.toFixed(2), D2: +D2.toFixed(2),
    cmdDiff: p.compare.cmdDiff,
    atkTL, defTL, tlDiff,
    tlChance: +tlChance.toFixed(3),
    tlBonus: { atk: p.compare.tlAtkBonus || 0, def: p.compare.tlDefBonus || 0 },
    counter: {
      atk: { chance: +atkCounter.chance.toFixed(3), dmgMult: +atkCounter.dmgMult.toFixed(2), family: atkCounter.family, val: atkCounter.val },
      def: { chance: +defCounter.chance.toFixed(3), dmgMult: +defCounter.dmgMult.toFixed(2), family: defCounter.family, val: defCounter.val },
    },
    cardBoost: {
      atk: { TL: atkBoost.TL || 0, CMD: atkBoost.CMD || 0, EXE: atkBoost.EXE || 0, chance: +(atkBoost.chance || 0).toFixed(3) },
      def: { TL: defBoost.TL || 0, CMD: defBoost.CMD || 0, EXE: defBoost.EXE || 0, chance: +(defBoost.chance || 0).toFixed(3) },
    },
    empty: { atk: !!p.compare.atkEmpty, def: !!p.compare.defEmpty },
    // 特性机制 v4：本交火实际触发的机制 / 数值修正（战报与测试可读）
    trait: {
      atkChance: +atkUnitTrait.chance.toFixed(3),
      defChance: +defUnitTrait.chance.toFixed(3),
      atkTl: -traitTlDebuff(battle, atkSide) + (atkUnitTrait.tlMod || 0),
      defTl: -traitTlDebuff(battle, defSide) + (defUnitTrait.tlMod || 0),
      aura: { atk: +traitAuraChance(battle, atkSide).toFixed(3), def: +traitAuraChance(battle, defSide).toFixed(3) },
      atkDmgMult: +((atkUnitTrait.dmgMult || 1) * (atkSuccess ? (atkPostTrait.dmgMult || 1) : 1)).toFixed(2),
      defDmgMult: +((defUnitTrait.dmgMult || 1) * (defSuccess ? (defPostTrait.dmgMult || 1) : 1)).toFixed(2),
      triggered: [...new Set([...atkUnitTrait.triggered, ...defUnitTrait.triggered, ...atkPostTrait.triggered, ...defPostTrait.triggered])],
      notes: traitNotes,
      damageReduction: []
    },
    atkChance: +atkChance.toFixed(3), defChance: +defChance.toFixed(3),
    atkRoll: +atkRoll.toFixed(3), defRoll: +defRoll.toFixed(3),
    atkSuccess, defSuccess, outcome: outcome,
    outcomeLabel: OUTCOME_LABEL[outcome],
    damageEvents: [], coreStrikeEvents: [],
    advance: null, R: 0,
    breakerMoves: [], coreStrike: [],
    noDamage: { atk: !!ctx.noAtkDamage, def: !!ctx.noDefDamage },
    participants: {
      atk: p.atkParticipants.map(u => ({ id: u.id, name: u.name, seat: u.seat, label: u.label })),
      def: p.defParticipants.map(u => ({ id: u.id, name: u.name, seat: u.seat, label: u.label })),
    },
    destroyed: [], heal: null,
  };

  log(battle, 'cards',
    `战术：【进攻】${atkCard ? atkCard.name : '—'}（${cardSourceText(atkCard)}） vs 【防御】${defCard ? defCard.name : '—'}（${cardSourceText(defCard)}）` +
    `${atkCard && atkCard.special ? `；进攻特殊：${SPECIAL_META[atkCard.special] ? SPECIAL_META[atkCard.special].name : atkCard.special}` : ''}` +
    `${defCard && defCard.special ? `；防御特殊：${SPECIAL_META[defCard.special] ? SPECIAL_META[defCard.special].name : defCard.special}` : ''}`);
  log(battle, 'calc',
    `战术等级：进攻 ${atkTL} / 防御 ${defTL}（TL 差 ${tlDiff >= 0 ? '+' : ''}${tlDiff} → 命中 ${(tlChance * 100).toFixed(1)}pp）` +
    `；CMD 差 ${p.compare.cmdDiff >= 0 ? '+' : ''}${p.compare.cmdDiff}` +
    `${p.compare.atkEmpty || p.compare.defEmpty ? `；缺编：进攻 ${p.compare.atkEmptyCount || 0} 席 / 防御 ${p.compare.defEmptyCount || 0} 席` : ''}` +
    `${(p.compare.persistentNotes || []).length ? `；${p.compare.persistentNotes.join('；')}` : ''}` +
    `${ctx.notes.length ? `；${ctx.notes.join('；')}` : ''}`);
  log(battle, 'roll',
    `双方独立掷骰：进攻 ${(atkChance * 100).toFixed(1)}% → ${(atkRoll * 100).toFixed(1)} ${atkSuccess ? '成功' : '失败'}；` +
    `防御 ${(defChance * 100).toFixed(1)}% → ${(defRoll * 100).toFixed(1)} ${defSuccess ? '成功' : '失败'} → ${OUTCOME_LABEL[outcome]}`);
  if (traitNotes.length) log(battle, 'trait', `特性机制：${[...new Set(traitNotes)].join('；')}`);

  // ── 伤害：进攻成功 → 进攻参战单位按 PWR 打击防御参战单位 ──
  const atkParticipants = p.atkParticipants.filter(u => u.present && u.alive);
  const defParticipants = p.defParticipants.filter(u => u.present && u.alive);
  if (!atkParticipants.length || !defParticipants.length) {
    // 防御性兜底（QA_BATTLE P1-1）：不应出现 0 参战席；若出现则本交火不计伤害/不计受挫
    last.noContact = true;
    log(battle, 'draw', '本交火接触中断：一方 0 参战单位，重新调度');
  } else {
    // 特性机制 v4：条件型伤害倍率（逆境反击 / 破釜沉舟 / 伏击专家 …）
    const atkTraitDmg = (atkUnitTrait.dmgMult || 1) * (atkSuccess ? (atkPostTrait.dmgMult || 1) : 1);
    const defTraitDmg = (defUnitTrait.dmgMult || 1) * (defSuccess ? (defPostTrait.dmgMult || 1) : 1);
    if (atkSuccess && !ctx.noAtkDamage) {
      const events = buildAtkDamage(battle, p, ctx, atkParticipants, defParticipants, atkCounter.dmgMult * tlAtkDmg * atkTraitDmg);
      last.damageEvents.push(...events);
    }
    // ── 伤害：防御成功 → 防御参战单位按 PWR 反击进攻参战单位 ──
    if (defSuccess && !ctx.noDefDamage) {
      const events = buildDefDamage(battle, p, ctx, atkParticipants, defParticipants, defCounter.dmgMult * tlDefDmg * defTraitDmg);
      last.damageEvents.push(...events);
    }
  }
  // 超载自损（QA_BATTLE P3-2：不限定进攻成功，卡牌使用即生效）
  if (ctx.selfDamage > 0) {
    const selfSide = ctx.selfDamageSide || 'atk';
    const selfParticipants = selfSide === 'atk' ? atkParticipants : defParticipants;
    for (const u of selfParticipants) {
      last.damageEvents.push({ fromRole: 'self', fromId: u.id, fromName: u.name, toId: u.id, toName: u.name, toSeat: u.seat, fromSide: selfSide === 'atk' ? atkSide : defSide, toSide: selfSide === 'atk' ? atkSide : defSide, dmg: ctx.selfDamage, self: true, transfer: null });
    }
  }
  // 维修无人机（只治疗，不造成伤害）
  if (ctx.heal > 0) {
    const healSide = (defCard && defCard.special === 'DRONE') ? defSide : atkSide;
    last.heal = healLowest(battle, healSide, ctx.heal);
    if (last.heal) log(battle, 'heal', `维修无人机：${last.heal.name} 修复 ${last.heal.heal} 点结构性损伤`);
  }
  // 特性机制 v4：受伤改写（铁壁首次减伤 / 诱饵大师转移伤害）
  const traitGuardNotes = applyTraitDamageReduction(battle, last.damageEvents);
  if (traitGuardNotes.length) {
    traitNotes.push(...traitGuardNotes);
    last.trait.damageReduction = traitGuardNotes.slice();
    for (const n of traitGuardNotes) log(battle, 'trait', n);
  }
  applyDamageEvents(battle, last.damageEvents);

  // 伤害日志
  if (last.damageEvents.length) {
    const atkEv = last.damageEvents.filter(e => e.fromRole === 'atk');
    const defEv = last.damageEvents.filter(e => e.fromRole === 'def');
    const sum = arr => arr.reduce((s, e) => s + (e.dmg || 0) + (e.transfer ? e.transfer.dmg : 0), 0);
    if (atkEv.length) log(battle, 'damage', `进攻火力：${atkEv.length} 次命中，合计 ${sum(atkEv)} 伤害`);
    if (defEv.length) log(battle, 'damage', `防御反击：${defEv.length} 次命中，合计 ${sum(defEv)} 伤害`);
    for (const ev of last.damageEvents.slice(0, 8)) {
      if (ev.self) continue;
      log(battle, 'hit', `${sideLabel(ev.fromSide)} ${ev.fromName} → ${sideLabel(ev.toSide)} ${ev.toName}：${ev.dmg} 伤害${ev.transfer ? `（诱饵转移 ${ev.transfer.dmg}）` : ''}`);
    }
  }

  // ── 突破推进 ──
  if (outcome === OUTCOMES.BREAKTHROUGH && !last.noContact) {
    const adv = resolveAdvance(battle, p, ctx, atkParticipants);
    last.advance = { R: adv.R, striker: adv.striker, blocked: !!ctx.noAdvance };
    last.R = adv.R; // spec §5 顶层 R 字段（QA_BATTLE P3-4）
    last.breakerMoves = adv.moves;
    last.coreStrike = adv.coreStrike;
    last.coreStrikeEvents = adv.strikeEvents || [];
    if (adv.strikeEvents && adv.strikeEvents.length) {
      // 核心打击同样吃「铁壁 / 诱饵」等受伤机制
      const coreGuard = applyTraitDamageReduction(battle, adv.strikeEvents);
      for (const n of coreGuard) log(battle, 'trait', n);
      applyDamageEvents(battle, adv.strikeEvents);
      const total = adv.strikeEvents.reduce((s, e) => s + e.dmg, 0);
      log(battle, 'core', `核心打击：${adv.coreStrike.map(u => u.name).join('、')} 对敌方核心区域造成 ${total} 点范围伤害`);
      const coreEvt = onBattleEvent(battle, 'core_strike', { side: atkSide, R: adv.R });
      for (const n of coreEvt.notes) log(battle, 'trait', n);
    }
    for (const m of adv.moves) log(battle, 'advance', m.text);
    if (adv.R > 0) {
      log(battle, 'breakthrough', `突破阶段 ${roman(adv.R)}：${adv.coreStrike.length ? '突破梯队归零' : '突入单位进入推进带'}`);
      const btEvt = onBattleEvent(battle, 'breakthrough', { side: atkSide, R: adv.R });
      for (const n of btEvt.notes) log(battle, 'trait', n);
    }
  }

  // 重新统计伤害（核心打击后可能有新的损毁）
  const beforeDestroyed = new Set();
  for (const side of SIDES) for (const u of battle.units[side]) if (u && u.destroyed) beforeDestroyed.add(u.id);
  resolveDestroyed(battle);
  for (const side of SIDES) for (const u of battle.units[side]) {
    if (u && u.destroyed && !beforeDestroyed.has(u.id)) last.destroyed.push({ side, id: u.id, name: u.name, outcome: u.pilotOutcome });
  }

  // ── 受挫 / 战果统计（接触中断的空交火不计受挫，QA_BATTLE P1-1）──
  if (!last.noContact) {
    battle.outcomeCounts[outcome] = (battle.outcomeCounts[outcome] || 0) + 1;
    if (outcome === OUTCOMES.COUNTERED || outcome === OUTCOMES.DISENGAGE) {
      battle.breaks += 1;
      log(battle, 'setback', `进攻受挫（${battle.breaks}/${BATTLE_CONST.BREAKS_PER_PHASE}）`);
    } else if (outcome === OUTCOMES.BREAKTHROUGH) {
      battle.stats[atkSide].breakthroughs = (battle.stats[atkSide].breakthroughs || 0) + 1;
    } else if (outcome === OUTCOMES.CLASH) {
      battle.stats[atkSide].clashes = (battle.stats[atkSide].clashes || 0) + 1;
      battle.stats[defSide].clashes = (battle.stats[defSide].clashes || 0) + 1;
    }
  }
  // 数据链记录（本交火执行，效果从下回合开始；层数由 compare.datalinkLayers 暴露给 UI）
  if (atkCard && atkCard.special === 'DATALINK' && !atkSuppressed) {
    battle.effects[atkSide] = battle.effects[atkSide] || {};
    const e = battle.effects[atkSide];
    e.datalink = (e.datalink || 0) + 1;
    e.datalinkRounds = 2;
  }
  if (defCard && defCard.special === 'DATALINK' && !defSuppressed) {
    battle.effects[defSide] = battle.effects[defSide] || {};
    const e = battle.effects[defSide];
    e.datalink = (e.datalink || 0) + 1;
    e.datalinkRounds = 2;
  }
  // 佯退：下回合该方进攻 +6%（记录在防御方；该方转为进攻时生效并消耗）
  if (defCard && defCard.special === 'FEIGN' && !defSuppressed) {
    battle.effects[defSide] = battle.effects[defSide] || {};
    battle.effects[defSide].feign = 1;
  }
  // 本交火已消耗进攻方的佯退战果
  if (battle.effects[atkSide] && battle.effects[atkSide].feign > 0) battle.effects[atkSide].feign = 0;

  const hpP = countAlive(battle, 'player').hp;
  const hpE = countAlive(battle, 'enemy').hp;
  log(battle, 'hp', `剩余战力：我方 HP ${hpP} / BETA HP ${hpE}`);
  battle.last = last;
  battle.phaseState = 'resolved';
  return last;
}

function roman(n) { return ({ 1: 'I', 2: 'II', 3: 'III', 4: 'IV' })[n] || String(n); }
function summarizeCard(card) {
  if (!card) return null;
  return {
    id: card.id, uid: card.uid, name: card.name, family: card.family, tl: card.tl,
    primary: card.primary, source: card.source, sourceDetail: card.sourceDetail,
    special: card.special || null, side: card.side,
  };
}
function cardSourceText(card) {
  if (!card) return '—';
  return `${card.source || '通用'}${card.sourceDetail ? ' · ' + card.sourceDetail : ''}`;
}

// ============================================================
// 阶段 / 回合推进
// ============================================================
function afterEngagement(state, battle) {
  if (battle.result) return;
  battle.phaseEngagements = (battle.phaseEngagements || 0) + 1;
  for (const side of SIDES) deployReserves(battle, side);
  if (checkEnd(battle, 'annihilation')) return;
  if (checkCollapse(battle)) return;
  const byBreaks = battle.breaks >= BATTLE_CONST.BREAKS_PER_PHASE;
  const byCap = !byBreaks && (battle.phaseEngagements || 0) >= BATTLE_CONST.MAX_ENGAGEMENTS_PER_PHASE;
  if (byBreaks || byCap) {
    const why = byBreaks
      ? `进攻方累计 ${BATTLE_CONST.BREAKS_PER_PHASE} 次受挫`
      : `本阶段交火达 ${BATTLE_CONST.MAX_ENGAGEMENTS_PER_PHASE} 次仍未决出，久战换阵`;
    if (battle.phase === 'first') {
      battle.phase = 'second';
      battle.breaks = 0;
      battle.phaseEngagements = 0;
      log(battle, 'phase', `${why}，交换阶段 → 第 ${battle.round} 回合后手阶段（${sideLabel(otherSide(battle.firstSide))}进攻）`);
      pushText(battle, `先手阶段结束，交换阶段。`);
    } else {
      if (battle.round >= BATTLE_CONST.MAX_ROUNDS) {
        log(battle, 'round', `第 ${battle.round} 回合后手阶段结束，达到 ${BATTLE_CONST.MAX_ROUNDS} 回合上限 → 按剩余战力判定`);
        pushText(battle, `达到 ${BATTLE_CONST.MAX_ROUNDS} 回合上限，按剩余战力判定。`);
        decideByRemain(battle, 'decision');
        return;
      }
      battle.round += 1;
      battle.innings = battle.round;
      battle.phase = 'first';
      battle.breaks = 0;
      battle.phaseEngagements = 0;
      tickEffectsAtRound(battle);
      log(battle, 'round', `第 ${battle.round - 1} 回合结束 → 第 ${battle.round} 回合先手阶段（${sideLabel(battle.firstSide)}进攻）`);
      pushText(battle, `第 ${battle.round - 1} 回合结束。`);
    }
  }
  if (checkEnd(battle, 'annihilation')) return;
  prepareEngagement(state, battle);
}

// ============================================================
// 结果
// ============================================================
function unitResult(u) {
  return {
    id: u.id, name: u.name, seat: u.seat, label: u.label, gen: u.gen,
    hp: Math.max(0, u.hp), maxHp: u.maxHp,
    destroyed: !!u.destroyed, present: !!u.present,
    pilotId: u.pilotId, pilotName: u.pilotName,
    outcome: u.pilotOutcome || null,
    outcomeType: u.pilotOutcomeType || null,
    hitsTaken: u.hitsTaken || 0,
  };
}
function sideResult(battle, side) {
  const c = countAlive(battle, side);
  const units = battle.units[side].map(unitResult);
  const st = battle.stats[side];
  return {
    alive: c.total, aliveField: c.field, aliveReserves: c.reserves,
    destroyed: 12 - c.total, total: 12,
    hp: c.hp, maxHp: c.maxHp,
    kills: st.kills, losses: 12 - c.total,
    deaths: st.deaths, injured: st.injured, survived: st.survived,
    breakthroughs: st.breakthroughs || 0, clashes: st.clashes || 0,
    damage: st.damage || 0,
    units,
  };
}
function buildResult(battle, winner, type) {
  const player = sideResult(battle, 'player');
  const enemy = sideResult(battle, 'enemy');
  const result = {
    winner, type,
    rounds: battle.round, innings: battle.round, // innings 为兼容字段（集成测试）
    phase: battle.phase, breaks: battle.breaks,
    pitches: battle.pitch,
    player, enemy,
    kills: { player: player.kills, enemy: enemy.kills },
    deaths: { player: player.deaths, enemy: enemy.deaths },
    injured: { player: player.injured, enemy: enemy.injured },
    playerUnits: player.units, enemyUnits: enemy.units,
    pilotOutcomes: player.units.filter(u => u.outcome).map(u => ({ pilotId: u.pilotId, unitId: u.id, name: u.name, outcome: u.outcome, type: u.outcomeType })),
    stats: { ...battle.stats, outcomes: { ...battle.outcomeCounts } },
    seed: battle.seed, battleId: battle.id,
    summary: '',
  };
  const verdict = winner === 'player' ? '我方胜利' : winner === 'enemy' ? '我方败北' : '双方脱离';
  // 结算理由必须与结束类型一致（QA_BATTLE P1-3：collapse 不再误写成“12 单位全灭”）
  let reason;
  if (type === 'decision') {
    reason = `${BATTLE_CONST.MAX_ROUNDS} 回合上限，按剩余战力判定（我方 ${player.alive}/12、BETA ${enemy.alive}/12）`;
  } else if (type === 'collapse') {
    const loserName = winner === 'player' ? 'BETA' : winner === 'enemy' ? '我方' : null;
    if (loserName) {
      const loser = winner === 'player' ? enemy : player;
      reason = `一方战线崩溃（${loserName}存活 ${loser.alive}/12、剩余 HP ${Math.round(loser.hp)}，低于崩溃阈值）`;
    } else {
      reason = '双方战线同时崩溃';
    }
  } else if (type === 'annihilation') {
    reason = '一方 12 单位全灭';
  } else {
    reason = type || '战斗结束';
  }
  result.reason = reason;
  result.summary =
    `${verdict}（${reason}）：共 ${battle.round} 回合 / ${battle.pitch} 次交火；` +
    `我方损毁 ${player.destroyed} 台（生还 ${player.survived}、重伤 ${player.injured}、阵亡 ${player.deaths}），` +
    `BETA 损毁 ${enemy.destroyed} 组（阵亡 ${enemy.deaths}）；` +
    `我方突破 ${player.breakthroughs} 次 / BETA 突破 ${enemy.breakthroughs} 次。`;
  return result;
}
function finalize(battle, winner, type) {
  battle.result = buildResult(battle, winner, type);
  battle.phaseState = 'done';
  battle.pending = null;
  battle.hand = [];
  log(battle, 'result', `战斗结束：${battle.result.summary}`, { winner, battleType: type });
  pushText(battle, battle.result.summary);
}

// ============================================================
// 公开 API
// ============================================================
/**
 * 建立一场战斗。
 * @param {object} state 游戏状态（只读；仅推进随机流 state.rng）
 * @param {object|Array} enemy 敌方模板；缺省按年份分级
 */
export function createBattle(state, enemy = {}) {
  state = state || {};
  const seed = mixSeed(state, 0x5bd1e995);
  if (Number.isFinite(Number(state.rng))) {
    const step = makeRng(state.rng >>> 0)();
    state.rng = Math.floor(step * 4294967296) >>> 0;
  }
  const battle = {
    id: 'bt_' + ((state.stats && state.stats.battles) || 0) + '_' + (((state.year || 1974) * 100 + (state.week || 1))),
    seed, rng: 0,
    frontId: state.frontId || null,
    createdAt: { year: state.year || 1974, week: state.week || 1 },
    enemyIntensity: resolveEnemyIntensity(state, enemy),
    enemyGrade: resolveEnemyGrade(enemy), // 任务等级难度带（C=-1/B=0/A=1/S=2）
    round: 1, innings: 1,       // innings 兼容旧接口（集成测试）
    phase: 'first',             // first=先手阶段 second=后手阶段
    firstSide: 'player', attackerSide: 'player',
    breaks: 0, chances: BATTLE_CONST.BREAKS_PER_PHASE,
    pitch: 0,                   // 交火数
    phaseState: 'briefing',
    units: { player: [], enemy: [] },
    runners: { player: [], enemy: [] },
    hand: [], handRole: 'ATK',
    pending: null, last: null,
    log: [], summaryText: [],
    effects: { player: {}, enemy: {} },
    outcomeCounts: { breakthrough: 0, countered: 0, clash: 0, disengage: 0 },
    stats: {
      player: { kills: 0, deaths: 0, injured: 0, survived: 0, breakthroughs: 0, clashes: 0, damage: 0 },
      enemy: { kills: 0, deaths: 0, injured: 0, survived: 0, breakthroughs: 0, clashes: 0, damage: 0 },
    },
    cardSeq: 0, draws: 0, result: null,
  };
  battle.rng = battle.seed;
  battle.units.player = buildPlayerUnits(state);
  battle.units.enemy = buildEnemyUnits(battle, state, enemy);
  battle.playerUnits = battle.units.player;
  battle.enemyUnits = battle.units.enemy;
  // 特性机制 v4：战斗开始光环（队长 CMD / 电子战 TL / 夜战 / 多国联军）。不消耗随机数。
  battle.traitStartNotes = initBattleTraits(battle, state);
  battle.firstSide = decideFirstSide(battle);
  battle.attackerSide = battle.firstSide;
  log(battle, 'start',
    `战斗开始：${SIDE_LABEL_LONG.player}（12 单位） vs ${SIDE_LABEL_LONG.enemy}（12 集群）；` +
    `战线 ${battle.frontId || '—'}，${battle.createdAt.year} 年 W${battle.createdAt.week}；${sideLabel(battle.firstSide)}先手。`);
  for (const note of (battle.traitStartNotes || [])) log(battle, 'trait', `特性机制 · ${note}`);
  pushText(battle, `战斗开始：我方 vs BETA（12 对 12）。`);
  if (checkEnd(battle, 'annihilation')) return battle;
  prepareEngagement(state, battle);
  return battle;
}

// 先攻：比双方 P8 侦察机 SNS，高者先手，平则随机
function avgSns(units) {
  const arr = units.slice(0, 9).filter(u => u && u.present && u.alive);
  return arr.length ? avg(arr.map(u => u.stats.SNS)) : 0;
}
function decideFirstSide(battle) {
  const p8 = battle.units.player[7];
  const e8 = battle.units.enemy[7];
  const pSns = p8 && p8.present && p8.alive ? p8.stats.SNS : avgSns(battle.units.player);
  const eSns = e8 && e8.present && e8.alive ? e8.stats.SNS : avgSns(battle.units.enemy);
  if (pSns !== eSns) return pSns > eSns ? 'player' : 'enemy';
  return bChance(battle, 0.5) ? 'player' : 'enemy';
}

/**
 * 结算一次交火（或补做准备）。
 * @param {object} state 只读
 * @param {object} battle
 * @param {string|null} cardId 玩家选择的战术卡 uid；null = 自动选牌
 * @returns {{done:boolean, result?:object}}
 */
export function battleStep(state, battle, cardId = null) {
  if (!battle || !battle.units) return { done: true, result: battle ? battle.result : null };
  if (battle.result) return { done: true, result: battle.result };
  if (!battle.pending) prepareEngagement(state, battle);
  if (battle.result) return { done: true, result: battle.result };
  if (!battle.pending) return { done: true, result: battle.result };
  resolveEngagement(state, battle, cardId);
  battle.pitch += 1;
  afterEngagement(state, battle);
  if (battle.result) return { done: true, result: battle.result };
  return { done: false, result: null };
}

/**
 * 自动战斗：循环 battleStep 直到结束（最多 maxSteps 次交火）。
 */
export function autoBattle(state, battle, maxSteps = 500) {
  if (!battle || !battle.units) return { done: true, result: battle ? battle.result : null };
  let guard = 0;
  while (!battle.result && guard < maxSteps) { battleStep(state, battle, null); guard += 1; }
  if (!battle.result) decideByRemain(battle, 'decision');
  return { done: true, result: battle.result };
}

/** 战斗日志（纯文本行）。 */
export function battleLog(battle) {
  if (!battle) return [];
  return battle.log.map(e => `[${e.round}回合 · ${e.phase === 'first' ? '先手' : '后手'} #${e.pitch}] ${e.text}`);
}

/** 当前手牌。 */
export function currentHand(battle) { return (battle && battle.hand) ? battle.hand.slice() : []; }

/** 局势快照（UI/调试）。 */
export function snapshot(battle) {
  if (!battle) return null;
  return {
    round: battle.round, innings: battle.round, phase: battle.phase, breaks: battle.breaks,
    chances: battle.chances, pitch: battle.pitch, phaseState: battle.phaseState,
    player: countAlive(battle, 'player'), enemy: countAlive(battle, 'enemy'),
    advance: { player: battle.runners.player.slice(), enemy: battle.runners.enemy.slice() },
    hand: battle.hand.slice(), compare: battle.pending ? battle.pending.compare : null,
    last: battle.last, result: battle.result,
  };
}

export { ADVANCE_TABLE as R4 };
export { autoPickCard };

