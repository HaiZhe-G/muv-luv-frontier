// ============================================================
// js/sim/battle.js — 《Muv-Luv 前线部队》战斗引擎（纯逻辑，不碰 DOM）
// 依据：
//   docs/SPEC.md §4（核心，v17 常数）
//   ../讨论稿/05_单场战斗设计总纲_讨论稿.md v3.2 §2/§3/§4/§11
//   ../讨论稿/17_体验校准_长战斗_成长有感.md（R4 表、伤害、目标局数）
//   ../讨论稿/01_单场战斗流程设计.md v2（细节）
//   ../讨论稿/03_战术卡牌体系设计.md §6.2（7×7 克制矩阵）
//
// 结构：双方各 12 单位 = 9 出击席（P1—P9）+ 3 预备；半局制棒球；
//       每半局 3 出局；抽 3—5 席；空席 debuff；E/TL/克制/判定①/判定②；
//       R1—R4 战果；直击中枢 AOE 伤害；HP≤0 两段骰；全灭或 10 局软上限。
//
// 约定：
//   * createBattle / battleStep / autoBattle 都不修改 state 的持久字段；
//     战斗中的伤亡/HP 变化全部记在 battle 对象里，战斗后由 campaign.finishBattle 处理。
//   * battleStep 每调用一次结算一个打席；打席的抽签/配牌在结算前准备好（battle.pending），
//     UI 可在 battle.hand 里看到当前手牌并选牌。
//   * 随机数使用 battle 自带的 rng（种子来自 state，但只读不写 state）。
// ============================================================
import { clamp, avg, makeRng, seatLabel, SEATS } from '../core/util.js';

// ---------- 可选数据依赖：数据模块尚未生成时用内置兜底卡/敌人模板 ----------
let DATA = null;
try {
  const mod = await import('../data/index.js');
  DATA = (mod && mod.DATA) ? mod.DATA : null;
} catch (e) {
  DATA = null;
}

// ---------- v17 常数（唯一校准源：05 §11 / 17 附录 A） ----------
export const BATTLE_CONST = Object.freeze({
  // 判定①命中率
  HIT_BASE: 0.50,
  HIT_SLOPE: 0.006,
  HIT_MIN: 0.10,
  HIT_MAX: 0.95,
  // 直击中枢伤害
  DMG_BASE: 20,
  DMG_PWR_SLOPE: 0.005,
  DMG_G1_SLOPE: 0.12,
  DMG_VAR_LO: 0.75,
  DMG_VAR_HI: 1.25,
  // 击坠两段骰
  INJ_BASE: 0.65,
  INJ_SLOPE: 0.02,
  INJ_MIN: 0.20,
  INJ_MAX: 0.95,
  DEATH_BASE: 0.08,
  DEATH_SLOPE: 0.01,
  DEATH_MIN: 0.01,
  DEATH_MAX: 0.40,
  // 战术比拼
  A_FACTOR: 0.15,
  A_FACTOR_MIN: 0.55,
  A_FACTOR_MAX: 1.45,
  TL_MIN: 1,
  TL_MAX: 10,
  TL_SHIFT_MIN: -3,
  TL_SHIFT_MAX: 4,
  SUPPRESS_CMD_DIFF: 3,
  // 空席 debuff
  EMPTY_STAT_DEBUFF: 3,
  EMPTY_TL_DEBUFF: 2,
  // 每半局出局数 / 10 局软上限 / v17 最低局数保护
  OUTS_PER_HALF: 3,
  SOFT_INNINGS: 10,
  // 17 §1「任何 12v12 最低 ≥4 局」的体验目标；战斗层保证至少 3 局再结算全灭
  MIN_INNINGS: 3,
  // 战役层撤退：分段阈值（剩余单位数 ≤ 阈值 → 撤退），避免打到 12 台全灭
  RETREAT_LOSSES: 7,
  RETREAT_MIN_INNINGS: 4,
  RETREAT_EARLY_ALIVE: 3,   // 第 1—3 局：只剩 3 台（损失 9）即撤
  RETREAT_MID_ALIVE: 5,     // 第 4—5 局：只剩 5 台（损失 7）即撤
  RETREAT_LATE_ALIVE: 7,    // 第 6 局起：只剩 7 台（损失 5）即撤
  // 单场战术摆动累计上限（Δ）
  SWING_CAP: 2,
  // 网页版 HP 体验系数：拉长战斗、避免一个半局内被 AoE 清场（170→510）
  HP_SCALE: 1.0,
  // 抽 k 席概率：3 席 45% / 4 席 35% / 5 席 20%
  DRAW_WEIGHTS: [0.45, 0.35, 0.20],
  MAX_LOG: 2000,
});

// R4 概率表（v17，05 §11 / 17 附录 A）：Δ2 = A2 − D2
export const R4_TABLE = Object.freeze([
  { max: -6, p: [44, 30, 19, 7] },
  { max: -2, p: [43, 31, 19, 7] },
  { max: 2, p: [40, 38, 18, 4] },
  { max: 5, p: [36, 35, 23, 6] },
  { max: 8, p: [33, 34, 26, 7] },
  { max: 11, p: [30, 33, 29, 8] },
  { max: Infinity, p: [27, 32, 33, 8] },
]);

// 7 战术族（03 §6.1）
export const FAMILY_LABEL = Object.freeze({
  CHG: '突进', FIR: '火力压制', SNP: '狙击点杀', REC: '侦察索敌',
  GRD: '阵形拦截', C2: '指挥支援', SPC: '特殊',
});
const FAMILY_ORDER = ['CHG', 'FIR', 'SNP', 'REC', 'GRD', 'C2', 'SPC'];
// 数据侧（js/data/cards.js）用 ASSAULT/FIRE/SNIPE/GUARD/RECON/C2/MOB 命名，
// 引擎内部用 03 v2 的 CHG/FIR/SNP/REC/GRD/C2/SPC；此处做双向别名归一。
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

// 攻\守 克制矩阵（03 §6.2，输出 K ∈ {+2,+1,0,−1,−2}；未列出 = 0）
const COUNTER_K = Object.freeze({
  CHG: { FIR: -1, SNP: 2, GRD: 2, C2: 2, SPC: -2 },
  FIR: { CHG: 2, REC: -1, GRD: 2, C2: 2, SPC: -1 },
  SNP: { CHG: 2, FIR: -1, REC: 2, C2: 2 },
  REC: { CHG: -1, FIR: 2, SNP: 1, C2: 2, SPC: 2 },
  GRD: { CHG: 2, FIR: -2, SNP: 2, C2: 1, SPC: -1 },
  C2: { CHG: -1, FIR: 1, SNP: -1, REC: 2, GRD: 1 },
  SPC: { CHG: 2, FIR: -1, SNP: 2, REC: -1, GRD: 2, C2: -1 },
});

// 席位 → 进攻/防守战术族默认（03 §6.1 + 01 §2.2 职能）
const SEAT_ATK_FAMILY = Object.freeze({
  P1: 'C2', P2: 'C2', P3: 'GRD', P4: 'CHG', P5: 'FIR',
  P6: 'CHG', P7: 'SPC', P8: 'REC', P9: 'SNP',
});
const SEAT_DEF_FAMILY = Object.freeze({
  P1: 'C2', P2: 'C2', P3: 'GRD', P4: 'CHG', P5: 'FIR',
  P6: 'CHG', P7: 'GRD', P8: 'REC', P9: 'SNP',
});

// 战术族默认主/次判定属性（03 §6.1）
const FAMILY_PRIMARY = Object.freeze({
  CHG: 'MOB', FIR: 'PWR', SNP: 'RNG', REC: 'SNS', GRD: 'SNS', C2: 'EXE', SPC: 'ACC',
});
const FAMILY_SECOND = Object.freeze({
  CHG: 'ACC', FIR: 'ACC', SNP: 'ACC', REC: 'RNG', GRD: 'MOB', C2: 'CMD', SPC: 'MOB',
});

// 防守 9 席守备权重（01 §2.2 表；RNG / SNS / MOB）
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

// 9 席 Beta 行为集群名（05 §7 / 01 §8）
export const CLUSTER_NAMES = Object.freeze({
  P1: '照射管制集群', P2: '上位统御集群', P3: '障壁集群', P4: '突进集群',
  P5: '要击集群', P6: '战车集群', P7: '兵士集群', P8: '索敌集群', P9: '重激光集群',
});

const HP_BY_GEN = { 1: 170, 2: 230, 3: 320 };
const SIDES = ['player', 'enemy'];
const SIDE_LABEL = { player: '我方', enemy: 'BETA' };
const SIDE_LABEL_LONG = { player: '我方部队', enemy: 'BETA 集群' };
const STAT_KEYS_7 = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE'];
const judgeStats = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'];

// 内置兜底 BETA 模板（数据模块缺失时使用；id/role 与 js/data/enemies.js 对齐，便于年份分级）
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
// 敌方按年份/战线强度分级与缩放（Lead 校准要求）
//  - 1974—79：兵士/战车（少量突进）
//  - 1980s：+ 突进/要击
//  - 1990s：+ 要塞/激光
//  - 1995+：+ 重激光/障壁
//  - 同一年代内，按 1974→2001 线性缩放 HP 与属性 Δ；战线烈度再给 ±5% 修正。
// 这些是战斗层「敌方强度预算」：战役层只传 mission.intensity / enemy.intensity。
// ============================================================
export const ENEMY_SCALING = {
  yearStart: 1974,
  yearEnd: 2001,
  hp1974: 1.15, hp2001: 1.70,
  stat1974: 1.00, stat2001: 1.40,
  tierPenalty: 0.86, // 超出当年档位的强敌按档位差逐级削弱
  intensityStat: 0.012,
  intensityHp: 0.010,
};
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

function battleYear(battle) {
  return (battle && battle.createdAt && Number(battle.createdAt.year)) || 1974;
}
function yearProgress(battle) {
  const S = ENEMY_SCALING;
  return clamp((battleYear(battle) - S.yearStart) / (S.yearEnd - S.yearStart), 0, 1);
}
function allowedEnemyTierIndex(battle) {
  const y = battleYear(battle);
  let idx = 0;
  for (let i = 0; i < ENEMY_TIER_YEARS.length; i++) if (y >= ENEMY_TIER_YEARS[i]) idx = i;
  return idx;
}
function enemyIntensityValue(battle) {
  return clamp(Number(battle && battle.enemyIntensity) || 5, 1, 10);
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
  return clamp(Math.round(7 + (n - 7) * scale * iF * tierFactor), 0, 20);
}
function enemyTierById(id) {
  return ENEMY_TIER_BY_ID[id] != null ? ENEMY_TIER_BY_ID[id] : 0;
}
function scaleEnemyTemplate(t, battle) {
  if (!t) return null;
  const tier = enemyTierById(t.id);
  // noScale：显式模板声明「已由调用方定好数值」（测试/剧情强敌/战役层自行缩放），跳过战斗层年度缩放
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

// ---------- 小工具 ----------
function otherSide(side) { return side === 'player' ? 'enemy' : 'player'; }
function sideLabel(side) { return SIDE_LABEL[side] || side; }
function defaultGeneral() {
  const g = {};
  for (let i = 1; i <= 9; i++) g['G' + i] = 7;
  return g;
}
function defaultStats(n = 7) {
  const s = {};
  for (const k of STAT_KEYS_7) s[k] = n;
  return s;
}

// 战斗内 RNG：与 js/core/util.js 的 mulberry32 同源，但只推进 battle.rng，不碰 state。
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

function log(battle, type, text, extra) {
  const entry = {
    i: battle.log.length + 1,
    inning: battle.innings,
    half: battle.half,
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
  // battle.summaryText 供 UI/战后简报使用的纯文本行
  battle.summaryText.push(text);
  if (battle.summaryText.length > 400) battle.summaryText.splice(0, battle.summaryText.length - 400);
}

// ---------- 单位构造 ----------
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
  const ms = rawUnit.stats || {};
  const ant = Number(ms.ANT) || 0;
  const stats = {};
  for (const k of ['ACC', 'PWR', 'MOB', 'RNG', 'SNS']) {
    stats[k] = clamp(Math.round((pilot && pilot.stats ? Number(pilot.stats[k]) || 0 : 0) + (Number(ms[k]) || 0)), 0, 20);
  }
  stats.CMD = clamp(Math.round(((pilot && pilot.stats ? Number(pilot.stats.CMD) || 0 : 0)) + ant), 0, 20);
  stats.EXE = clamp(Math.round(((pilot && pilot.stats ? Number(pilot.stats.EXE) || 0 : 0)) + ant), 0, 20);
  const general = defaultGeneral();
  if (pilot && pilot.general) for (let i = 1; i <= 9; i++) {
    if (pilot.general['G' + i] != null) general['G' + i] = clamp(Math.round(Number(pilot.general['G' + i]) || 0), 0, 20);
  }
  const isRes = isReserve;
  return {
    id: rawUnit.id,
    side: 'player',
    seat: seat || null,
    reserveIndex: isRes ? (reserveIndex ?? idx - 9) : -1,
    seatIndex: idx,
    empty: false, present: true, alive: true, destroyed: false, runner: false, adapt: 0,
    name: pilot ? pilot.name : (rawUnit.name || '卫士'),
    label: isRes ? `预备 ${idx - 8}` : seatLabel(seat),
    sub: rawUnit.name || rawUnit.chassisId || '',
    chassisId: rawUnit.chassisId || null,
    gen: rawUnit.gen || 1,
    hp, maxHp,
    stats, general,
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
    if (!Number.isFinite(v)) {
      v = (k === 'CMD' || k === 'EXE')
        ? Number(src.CMD ?? src.EXE ?? src.CMD ?? 7)
        : 7;
    }
    stats[k] = clamp(Math.round(Number.isFinite(v) ? v : 7), 0, 20);
  }
  const gen = clamp(Math.round(Number(t.gen) || 1), 1, 3);
  const hp = Math.max(1, Math.round(Number(t.hp) || HP_BY_GEN[gen] || 170));
  const general = defaultGeneral();
  if (t.general) for (let i = 1; i <= 9; i++) {
    if (t.general['G' + i] != null) general['G' + i] = clamp(Math.round(Number(t.general['G' + i]) || 0), 0, 20);
  }
  return {
    id: t.id || 'BETA',
    name: t.name || t.id || 'BETA 集群',
    role: t.role || null,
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
  // 只给了名字/难度、没有数值的模板 → 交给 DATA.enemies / 兜底
  if (flat && enemy.stats) return [flat];
  if (enemy.hp != null || enemy.gen != null) return [flat];
  return [];
}

// 数据侧敌人模板池（缺失时用内置同构模板）
function enemyTemplatePool() {
  let raw = null;
  if (DATA && Array.isArray(DATA.enemies) && DATA.enemies.length) raw = DATA.enemies;
  else raw = FALLBACK_ENEMIES;
  return raw.map(normalizeEnemyTemplate).filter(Boolean);
}

// 允许出现在当前年份的敌人模板（按档位累加；1974—79 允许少量突进）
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
  if (!list || !list.length) return null;
  if (!seat) return null;
  return list.find(t => t.role === seat) || null;
}

function makeEnemyUnit(template, seat, idx, isReserve, reserveIndex) {
  const t = template || normalizeEnemyTemplate(FALLBACK_ENEMIES[0]);
  const cluster = isReserve ? `增援集群 ${(reserveIndex ?? idx - 9) + 1}` : (CLUSTER_NAMES[seat] || 'BETA 集群');
  return {
    id: 'e_' + t.id + '_' + idx,
    side: 'enemy',
    seat: seat || null,
    reserveIndex: isReserve ? (reserveIndex ?? idx - 9) : -1,
    seatIndex: idx,
    empty: false, present: true, alive: true, destroyed: false, runner: false, adapt: 0,
    name: isReserve ? cluster : cluster,
    label: isReserve ? `预备 ${(reserveIndex ?? idx - 9) + 1}` : seatLabel(seat),
    sub: t.name || 'BETA',
    chassisId: t.id,
    gen: t.gen,
    hp: t.hp,
    maxHp: t.hp,
    tier: t.tier,
    stats: { ...t.stats },
    general: { ...t.general },
    traits: t.traits.slice(),
    personal: [],
    stress: 0,
    pilotId: null,
    pilotName: t.name || '集群指挥个体',
    pilot: null,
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

// 生成 12 个敌方集群：按年份分级抽模板 + 按年份/烈度缩放
function buildEnemyUnits(battle, state, enemy) {
  const allowedIdx = allowedEnemyTierIndex(battle);
  const { common, rare } = allowedEnemyPool(battle);
  const given = normalizeEnemyInput(enemy);
  const units = new Array(12);

  const chooseForSeat = (seat) => {
    // 显式模板：档位不超过当年时直接使用；超过当年档位则退回当年允许池（不把 1990s 强敌塞进 1974）
    let t = null;
    if (given.length === 1) {
      const g = given[0];
      const gTier = enemyTierById(g.id);
      if (gTier <= allowedIdx) t = g;
    } else if (given.length > 1) {
      const ok = given.filter(g => enemyTierById(g.id) <= allowedIdx);
      if (ok.length) t = bPick(battle, ok);
    }
    if (!t) t = pickByRole(common, seat) || (common.length ? bPick(battle, common) : null);
    // 少量高级集群（1974—79 的「少量突进」）：只在自动分级时加入；显式模板由调用方决定强度
    if (!given.length && rare.length && bChance(battle, ENEMY_RARE_CHANCE)) {
      const rt = pickByRole(rare, seat) || bPick(battle, rare);
      if (rt) t = rt;
    }
    return scaleEnemyTemplate(t, battle);
  };

  for (let i = 0; i < 9; i++) {
    units[i] = makeEnemyUnit(chooseForSeat(SEATS[i]), SEATS[i], i, false, -1);
  }
  for (let i = 0; i < 3; i++) {
    units[9 + i] = makeEnemyUnit(chooseForSeat(null), null, 9 + i, true, i);
  }
  return units;
}

// ---------- 战场查询 ----------
function fieldUnits(battle, side) {
  return battle.units[side].slice(0, 9).filter(u => u && u.present && u.alive);
}
function allAliveUnits(battle, side) {
  return battle.units[side].filter(u => u && u.present && u.alive);
}
function unitById(battle, side, id) {
  return battle.units[side].find(u => u && u.id === id) || null;
}
function countAlive(battle, side) {
  const units = battle.units[side];
  const field = units.slice(0, 9).filter(u => u && u.present && u.alive);
  const reserves = units.slice(9, 12).filter(u => u && u.present && u.alive);
  const alive = field.concat(reserves);
  return {
    field: field.length,
    reserves: reserves.length,
    total: alive.length,
    hp: alive.reduce((s, u) => s + Math.max(0, u.hp), 0),
    maxHp: alive.reduce((s, u) => s + Math.max(0, u.maxHp), 0),
  };
}

// 先攻判定（01 §3.4：遭遇战默认比双方 P8 侦察机 SNS 均值，高者先攻、平则随机）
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
// 上半局 = 先攻方进攻；下半局 = 后攻方进攻
function attackerSide(battle) {
  return battle.half === 'top' ? battle.firstSide : otherSide(battle.firstSide);
}

// ---------- 打席准备：抽签 / 配牌 ----------
function drawSeats(battle, side) {
  const units = battle.units[side];
  // 抽签池 = 9 席位（空席也在池中，抽中触发 debuff；RUNNER/适配期席位跳过）
  const pool = [];
  for (let i = 0; i < 9; i++) {
    const u = units[i];
    if (u && u.present && u.alive && u.runner) continue;
    if (u && u.present && u.alive && u.adapt > 0) continue;
    pool.push(i);
  }
  let k = 3 + weightedIndex(battle, BATTLE_CONST.DRAW_WEIGHTS);
  k = Math.min(k, pool.length);
  const picked = bShuffle(battle, pool).slice(0, k);
  const draws = picked.map(i => {
    const u = units[i];
    const present = !!(u && u.present && u.alive);
    return {
      seatIndex: i,
      seat: SEATS[i],
      seatLabel: seatLabel(SEATS[i]),
      unit: present ? u : null,
      empty: !present,
    };
  });
  return { draws, k, empty: draws.some(d => d.empty) };
}

// 生成一张战术卡（优先用 DATA.cards，缺数据时用内置兜底卡）
function makeDataCard(battle, side, c) {
  if (!c || typeof c !== 'object') return null;
  const fam = canonFamily(c.family);
  const tl = Array.isArray(c.tl) ? [clamp(Math.round(c.tl[0] || 3), 1, 10), clamp(Math.round(c.tl[1] || 6), 1, 10)] : [3, 6];
  tl[1] = Math.max(tl[0], tl[1]);
  const primary = Array.isArray(c.primary) ? c.primary[0] : (c.primary || FAMILY_PRIMARY[fam] || 'ACC');
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: c.id || ('DATA-' + fam),
    name: c.name || ('战术·' + (FAMILY_LABEL[fam] || fam)),
    side,
    family: fam,
    tl,
    primary,
    secondary: FAMILY_SECOND[fam] || 'ACC',
    // boost 支持 {属性:值} 或 {stat,val}；数据侧可能是 {TL:1}
    boost: c.boost || (c.effects && c.effects.boost) || null,
    // counter 为族→加成（原始族名），K 结算时做别名归一
    counter: (c.counter && typeof c.counter === 'object') ? c.counter : null,
    desc: c.desc || '',
    src: 'data',
  };
}

function makeFallbackCard(battle, side, seat, family) {
  const fam = family || (side === 'ATK' ? SEAT_ATK_FAMILY[seat] : SEAT_DEF_FAMILY[seat]) || 'CHG';
  const lo = bInt(battle, 3, 5);
  const tl = [lo, clamp(lo + bInt(battle, 2, 3), lo, 9)];
  const primary = FAMILY_PRIMARY[fam] || 'ACC';
  const secondary = FAMILY_SECOND[fam] || 'ACC';
  const names = {
    CHG: ['高速穿插', '侧翼包抄', '突击推进', '阵形突破'],
    FIR: ['火力压制', '弹幕覆盖', '压制射击', '面杀伤'],
    SNP: ['精准狙击', '远程点杀', '斩首射击', '火力引导'],
    REC: ['索敌侦测', '先期侦察', '情报共享', '反炮兵侦测'],
    GRD: ['固守阵线', '拦截弹幕', '盾线防御', '阵地反击'],
    C2: ['指挥调度', '战术再编', '通信压制', '联合作战'],
    SPC: ['自爆突袭', '诱饵陷阱', '奇袭爆破', '电子干扰'],
  };
  const list = names[fam] || names.CHG;
  const nm = list[bInt(battle, 0, list.length - 1)];
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: 'GEN-' + fam,
    name: nm,
    side,
    family: fam,
    tl,
    primary,
    secondary,
    boost: { stat: primary, val: 1 },
    counter: {},
    desc: `${FAMILY_LABEL[fam]}战术：主判定属性 ${primary} 加成`,
    src: 'fallback',
  };
}

function makeGenCard(battle, side) {
  // 数据侧有 GEN 卡（side:'GEN'）时优先使用，保持与数据卡池一致
  if (DATA && Array.isArray(DATA.cards) && DATA.cards.length) {
    const pool = DATA.cards.filter(c => c && c.side === 'GEN');
    if (pool.length) {
      const card = makeDataCard(battle, side, bPick(battle, pool));
      if (card) { card.gen = true; return card; }
    }
  }
  const fam = 'C2';
  return {
    uid: 'c' + (battle.cardSeq = (battle.cardSeq || 0) + 1),
    id: 'GEN-000',
    name: '通用战术·应急',
    side,
    family: fam,
    tl: [bInt(battle, 3, 5), 7],
    primary: 'SNS',
    secondary: 'EXE',
    boost: { stat: 'SNS', val: 1 },
    counter: {},
    desc: '空席补位用通用战术卡（GEN）',
    src: 'fallback',
    gen: true,
  };
}

function dataCardPool(cardSide) {
  if (!DATA || !Array.isArray(DATA.cards) || !DATA.cards.length) return null;
  const pool = DATA.cards.filter(c => c && (c.side === cardSide || !c.side));
  return pool.length ? pool : null;
}

function drawSeatCard(battle, cardSide, seat) {
  // 按席位战术族配牌：优先抽同族卡，其次整池随机（不缩手牌）
  const pool = dataCardPool(cardSide);
  if (!pool) return null;
  const seatFam = canonFamily(cardSide === 'ATK' ? SEAT_ATK_FAMILY[seat] : SEAT_DEF_FAMILY[seat]);
  const matched = pool.filter(c => canonFamily(c.family) === seatFam);
  const chosen = (matched.length && bRnd(battle) < 0.7) ? bPick(battle, matched) : bPick(battle, pool);
  return makeDataCard(battle, cardSide, chosen);
}

function buildHand(battle, side, draw, cardSide) {
  // 手牌 = k 张（k = 抽中席位数）；空席不供职位/武装牌 → GEN 卡补足，不缩手牌
  const cards = [];
  const hasData = !!dataCardPool(cardSide);
  draw.draws.forEach(d => {
    if (d.empty) { cards.push(makeGenCard(battle, cardSide)); return; }
    const card = hasData ? drawSeatCard(battle, cardSide, d.seat) : null;
    cards.push(card || makeFallbackCard(battle, cardSide, d.seat,
      cardSide === 'ATK' ? SEAT_ATK_FAMILY[d.seat] : SEAT_DEF_FAMILY[d.seat]));
  });
  if (!cards.length) cards.push(makeGenCard(battle, cardSide));
  return cards;
}

function preparePitch(state, battle) {
  if (battle.result) return false;
  // 适配期倒计时：常规补位后的第一个打席不参与抽签
  for (const side of SIDES) {
    for (const u of battle.units[side]) if (u && u.adapt > 0) u.adapt--;
  }
  const atkSide = attackerSide(battle);
  const defSide = otherSide(atkSide);
  battle.attackerSide = atkSide;
  const atkAlive = allAliveUnits(battle, atkSide).length;
  const defAlive = allAliveUnits(battle, defSide).length;
  if (atkAlive === 0 || defAlive === 0) {
    checkEnd(battle, 'annihilation');
    return false;
  }
  const atkDraw = drawSeats(battle, atkSide);
  const defDraw = drawSeats(battle, defSide);
  const atkCards = buildHand(battle, atkSide, atkDraw, 'ATK');
  const defCards = buildHand(battle, defSide, defDraw, 'DEF');
  const hand = atkSide === 'player' ? atkCards : defCards;
  battle.pending = {
    atkSide, defSide,
    atkDraw, defDraw,
    atkEmpty: atkDraw.empty,
    defEmpty: defDraw.empty,
    atkCards, defCards,
    atkParticipants: atkDraw.draws.filter(d => d.unit).map(d => d.unit),
  };
  battle.hand = hand;
  battle.handRole = atkSide === 'player' ? 'ATK' : 'DEF';
  battle.phase = 'select';
  battle.outs = battle.outs || 0;
  battle.chances = BATTLE_CONST.OUTS_PER_HALF - battle.outs;
  const atkNames = atkDraw.draws.map(d => d.unit ? `${d.seat} ${d.unit.name}` : `${d.seat} 空席`);
  log(battle, 'draw',
    `第 ${battle.innings} 局${battle.half === 'top' ? '上' : '下'}半局 · 打席 ${battle.pitch + 1}：` +
    `${sideLabel(atkSide)}进攻，抽中 ${atkDraw.draws.length} 席【${atkNames.join('、')}】` +
    `${atkDraw.empty ? '（抽中空席：全属性 −3Δ、TL −2）' : ''}；` +
    `${sideLabel(defSide)}守备抽中 ${defDraw.draws.length} 席${defDraw.empty ? '（含空席 debuff）' : ''}`);
  return true;
}

// ---------- 卡牌选择 ----------
function cardBoostStat(card) {
  const b = card && card.boost;
  if (!b) return { stat: card && card.primary ? card.primary : 'ACC', val: 1 };
  if (typeof b === 'object' && typeof b.stat === 'string') return { stat: b.stat, val: Number(b.val) || 1 };
  if (typeof b === 'object') {
    const keys = Object.keys(b);
    if (keys.length) return { stat: keys[0], val: Number(b[keys[0]]) || 1 };
  }
  return { stat: card.primary || 'ACC', val: 1 };
}

function autoPickCard(battle, cards) {
  if (!cards || !cards.length) return null;
  const weight = { PWR: 1.5, ACC: 1.2, MOB: 1.0, SNS: 0.7, RNG: 0.7, CMD: 0.8, EXE: 0.8, TL: 0.9 };
  let best = cards[0], bestScore = -Infinity;
  for (const c of cards) {
    const b = cardBoostStat(c);
    const lo = c.tl ? c.tl[0] : 3;
    const hi = c.tl ? c.tl[1] : 6;
    const score = (weight[b.stat] || 0.6) * Math.abs(b.val) + ((lo + hi) / 2) * 0.4;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function chooseCard(battle, cards, cardId) {
  if (cardId != null) {
    const found = (cards || []).find(c => c && (c.uid === cardId || c.id === cardId));
    if (found) return found;
  }
  return autoPickCard(battle, cards);
}

// ---------- 打席结算 ----------
function commandInfo(battle, side) {
  const units = battle.units[side];
  const isAtk = battle.pending.atkSide === side;
  const primary = isAtk ? 0 : 1; // 攻方 P1 火力管制机 / 守方 P2 指挥机
  const alt = isAtk ? 1 : 0;
  const p = units[primary];
  if (p && p.present && p.alive) return { unit: p, penalty: 0, proxy: false };
  const a = units[alt];
  if (a && a.present && a.alive) return { unit: a, penalty: 2, proxy: true };
  const cand = units.slice(0, 9).filter(u => u && u.present && u.alive)
    .sort((x, y) => y.stats.CMD - x.stats.CMD);
  if (cand.length) return { unit: cand[0], penalty: 4, proxy: true };
  return { unit: null, penalty: 0, proxy: true };
}

function stressPenalty(unit) {
  const stress = Number(unit && unit.stress) || 0;
  return clamp(Math.floor(stress / 25), 0, 3); // 压力只影响人物数值（02）
}

function computeE(battle, side, card, draw, cmdInfo) {
  const units = draw.draws.filter(d => d.unit).map(d => d.unit);
  const b = cardBoostStat(card);
  const cmdBoost = b.stat === 'CMD' ? clamp(b.val, -1, 1) : 0;
  const exeBoost = b.stat === 'EXE' ? clamp(b.val, -1, 1) : 0;
  const cmdN = cmdInfo.unit ? (cmdInfo.unit.stats.CMD - cmdInfo.penalty) : 7;
  const exeN = units.length ? avg(units.map(u => u.stats.EXE)) : 7;
  // E = 0.5×CMD(指定者) + 0.5×avg EXE(执行队员)，以 Δ 计
  const E = 0.5 * ((cmdN - 7) + cmdBoost) + 0.5 * ((exeN - 7) + exeBoost);
  return { E, cmdN: cmdN + cmdBoost, units };
}

function rollTL(battle, card, E, empty) {
  const lo = clamp(Math.round((card.tl && card.tl[0]) || 3), 1, 10);
  const hi = clamp(Math.round((card.tl && card.tl[1]) || (lo + 3)), lo, 10);
  const tl0 = bInt(battle, lo, hi);
  const shift = clamp(Math.round(E / 2), BATTLE_CONST.TL_SHIFT_MIN, BATTLE_CONST.TL_SHIFT_MAX);
  // 卡面直接给 TL 的加成（单卡 ±1TL，05 §11 战术摆动预算）
  const b = cardBoostStat(card);
  const tlBoost = b.stat === 'TL' ? clamp(b.val, -1, 1) : 0;
  const tl = clamp(tl0 + shift + tlBoost - (empty ? BATTLE_CONST.EMPTY_TL_DEBUFF : 0), 1, 10);
  return { tl0, shift, tl, tlBoost, window: [lo, hi] };
}

// 克制 K：数据卡自带 counter（族→加成）优先，其次 03 §6.2 的 7×7 矩阵
function counterKFor(atkCard, defCard) {
  const defFam = canonFamily(defCard && defCard.family);
  const c = atkCard && atkCard.counter;
  if (c && typeof c === 'object') {
    const keys = Object.keys(c);
    for (const k of keys) {
      if (canonFamily(k) === defFam && Number.isFinite(Number(c[k]))) {
        return clamp(Math.round(Number(c[k])), -2, 2);
      }
    }
  }
  const row = COUNTER_K[canonFamily(atkCard && atkCard.family)];
  return (row && Number.isFinite(Number(row[defFam]))) ? row[defFam] : 0;
}

function applySwing(battle, side, val) {
  if (!val) return 0;
  battle.swing = battle.swing || { player: 0, enemy: 0 };
  if (val > 0) {
    const used = battle.swing[side] || 0;
    const allow = Math.max(0, BATTLE_CONST.SWING_CAP - used);
    const v = Math.min(val, allow);
    battle.swing[side] = used + v;
    return v;
  }
  return val;
}

function computeCardBoost(battle, side, card, factor) {
  const b = cardBoostStat(card);
  // 只有判定属性（ACC/PWR/MOB/RNG/SNS）吃「属性加成包」；CMD/EXE 走 E 结算，
  // TL 走卡片 TL 加成，均不占 A1/A2 的摆动预算。
  if (!judgeStats.includes(b.stat)) return { stat: b.stat || null, val: 0, raw: b.val };
  let val = clamp(Math.round(b.val * factor), -1, 1); // 单卡实得 ≤±1Δ
  val = applySwing(battle, side, val);
  return { stat: b.stat, val, raw: b.val };
}

function attackerDelta(unit, stat, boost, empty) {
  let v = (unit.stats[stat] - 7);
  if (boost && boost.stat === stat) v += boost.val;
  if (empty) v -= BATTLE_CONST.EMPTY_STAT_DEBUFF;
  v -= stressPenalty(unit);
  return v;
}

function defenderWeighted(battle, side, stat, boost, empty) {
  const units = battle.units[side];
  let wsum = 0, vsum = 0;
  for (let i = 0; i < 9; i++) {
    const u = units[i];
    if (!u || !u.present || !u.alive) continue;
    const w = (DEF_WEIGHTS[SEATS[i]] && DEF_WEIGHTS[SEATS[i]][stat]) || 0.8;
    let v = (u.stats[stat] - 7) - stressPenalty(u);
    if (empty) v -= BATTLE_CONST.EMPTY_STAT_DEBUFF;
    wsum += w; vsum += w * v;
  }
  if (wsum <= 0) return 0;
  let v = vsum / wsum;
  if (boost && boost.stat === stat) v += boost.val;
  return v;
}

function rollResult(battle, delta2) {
  let row = R4_TABLE[R4_TABLE.length - 1];
  for (const r of R4_TABLE) { if (delta2 <= r.max) { row = r; break; } }
  const roll = bRnd(battle) * 100;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc += row.p[i];
    if (roll < acc) return { R: i + 1, p: row.p, roll };
  }
  return { R: 4, p: row.p, roll };
}

function placeRunner(battle, side, unit, level, scoring) {
  // 旧 RUNNER 已全部 +1 并结算离场者；这里把新打者放入对应垒位，冲突则连锁 +1
  const list = battle.runners[side];
  const L = clamp(level, 1, 3);
  let guard = 0;
  while (guard++ < 8) {
    const occ = list.find(r => r.level === L);
    if (!occ) break;
    for (const r of list) {
      if (r.level >= L) {
        r.level += 1;
        if (r.level > 3) {
          const u = unitById(battle, side, r.unitId);
          if (u) { u.runner = false; scoring.push(u); }
        }
      }
    }
    battle.runners[side] = list.filter(r => r.level <= 3);
  }
  if (!battle.runners[side].some(r => r.level === L)) {
    battle.runners[side].push({ unitId: unit.id, level: L, name: unit.name });
    unit.runner = L;
  } else {
    unit.runner = false;
  }
}

function advanceRunners(battle, side, scoring) {
  // R1—R3：旧 RUNNER 全体 +1 级；到本垒者直击中枢后归队
  const list = battle.runners[side];
  const remain = [];
  for (const r of list) {
    r.level += 1;
    if (r.level > 3) {
      const u = unitById(battle, side, r.unitId);
      if (u) { u.runner = false; scoring.push(u); }
    } else {
      remain.push(r);
    }
  }
  battle.runners[side] = remain;
}

function directHit(battle, atkSide, scorer, boost) {
  const defSide = otherSide(atkSide);
  const dPWR = (scorer.stats.PWR - 7) + (boost && boost.stat === 'PWR' ? boost.val : 0);
  const dMOB = (scorer.stats.MOB - 7) + (boost && boost.stat === 'MOB' ? boost.val : 0);
  const g1 = scorer.general && scorer.general.G1 != null ? scorer.general.G1 : 7;
  const dmg = Math.max(1, Math.round(
    BATTLE_CONST.DMG_BASE *
    (1 + BATTLE_CONST.DMG_PWR_SLOPE * (dPWR + dMOB)) *
    (1 + BATTLE_CONST.DMG_G1_SLOPE * (g1 / 20)) *
    (BATTLE_CONST.DMG_VAR_LO + (BATTLE_CONST.DMG_VAR_HI - BATTLE_CONST.DMG_VAR_LO) * bRnd(battle))
  ));
  let targets = 0, total = 0;
  for (let i = 0; i < 9; i++) {
    const t = battle.units[defSide][i];
    if (!t || !t.present || !t.alive || t.hp <= 0) continue;
    t.hp -= dmg;
    t.hitsTaken = (t.hitsTaken || 0) + 1;
    t.damage = (t.damage || 0) + dmg;
    targets++;
    total += dmg;
  }
  scorer.kills = scorer.kills || 0;
  battle.stats[atkSide].directHits = (battle.stats[atkSide].directHits || 0) + 1;
  battle.stats[atkSide].damage = (battle.stats[atkSide].damage || 0) + total;
  return { scorerId: scorer.id, scorerName: scorer.name, pwr: dPWR, mob: dMOB, g1, dmg, targets, total, defSide };
}

function crashCheck(battle, side, unit) {
  // HP≤0 → 两段骰：抗伤病（G8）→ 未伤=生还；伤 → 生存力（G9）→ 不死=重伤、死=死亡
  unit.alive = false;
  unit.destroyed = true;
  unit.hp = 0;
  unit.runner = false;
  if (unit.seat != null) {
    const idx = unit.seatIndex;
    if (idx >= 0 && idx < 9) battle.units[side][idx] = unit; // 保留对象（seat 空）
  }
  const g8 = unit.general && unit.general.G8 != null ? unit.general.G8 : 7;
  const g9 = unit.general && unit.general.G9 != null ? unit.general.G9 : 7;
  const pInj = clamp(BATTLE_CONST.INJ_BASE - BATTLE_CONST.INJ_SLOPE * (g8 - 7), BATTLE_CONST.INJ_MIN, BATTLE_CONST.INJ_MAX);
  const injured = bChance(battle, pInj);
  let outcome = '生还';
  if (injured) {
    const pDeath = clamp(BATTLE_CONST.DEATH_BASE - BATTLE_CONST.DEATH_SLOPE * (g9 - 7), BATTLE_CONST.DEATH_MIN, BATTLE_CONST.DEATH_MAX);
    outcome = bChance(battle, pDeath) ? '死亡' : '重伤';
  }
  unit.pilotOutcome = outcome;
  // 若该单位当时处于 RUNNER 状态：从垒包记录中移除（单位被击坠，垒位空出）
  for (const s of SIDES) battle.runners[s] = battle.runners[s].filter(r => r.unitId !== unit.id);
  const st = battle.stats[side];
  if (outcome === '死亡') { st.deaths += 1; unit.pilotOutcomeType = 'dead'; }
  else if (outcome === '重伤') { st.injured += 1; unit.pilotOutcomeType = 'injured'; }
  else { st.survived += 1; unit.pilotOutcomeType = 'survived'; }
  battle.stats[otherSide(side)].kills += 1;
  log(battle, 'crash',
    `${sideLabel(side)} ${unit.label}「${unit.name}」被击坠：抗伤病 ${(pInj * 100).toFixed(0)}% ` +
    `${injured ? '受伤' : '未受伤→生还'}${injured ? `；生存力 ${outcome === '死亡' ? '判定死亡' : '判定重伤'}` : ''}`,
    { unitId: unit.id, side, outcome });
  pushText(battle, `${sideLabel(side)} ${unit.label}「${unit.name}」被击坠（${outcome}）。`);
}

function resolveDestroyed(battle) {
  for (const side of SIDES) {
    for (const u of battle.units[side]) {
      if (u && u.present && u.alive && u.hp <= 0) crashCheck(battle, side, u);
    }
  }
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
  // 常规：每打席最多补 1 台（有 1 打席适配期）；出击席全空时整建制投入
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
    reserve.adapt = 2; // 下次 preparePitch 递减到 1 → 该打席跳过抽签；再之后正常
    reserve.reserveIndex = -1;
    units[slot] = reserve;
    units[rIdx] = emptyUnit(side, null, rIdx, rIdx - 9);
    count++;
    log(battle, 'deploy',
      `${sideLabel(side)} ${seatLabel(SEATS[slot])} 投入预备「${reserve.name}」（适配期 1 打席）`,
      { unitId: reserve.id, side, seat: SEATS[slot] });
    pushText(battle, `${sideLabel(side)} 预备「${reserve.name}」补入 ${seatLabel(SEATS[slot])}。`);
  }
  return count;
}

function resolvePitch(state, battle, cardId) {
  const p = battle.pending;
  if (!p) return;
  const atkSide = p.atkSide;
  const defSide = p.defSide;
  battle.phase = 'resolving';
  const atkCard = chooseCard(battle, p.atkCards, atkSide === 'player' ? cardId : null);
  const defCard = chooseCard(battle, p.defCards, defSide === 'player' ? cardId : null);
  const atkCmd = commandInfo(battle, atkSide);
  const defCmd = commandInfo(battle, defSide);
  const atkE = computeE(battle, atkSide, atkCard, p.atkDraw, atkCmd);
  const defE = computeE(battle, defSide, defCard, p.defDraw, defCmd);
  const atkTLr = rollTL(battle, atkCard, atkE.E, p.atkEmpty);
  const defTLr = rollTL(battle, defCard, defE.E, p.defEmpty);
  let atkTL = atkTLr.tl;
  let defTL = defTLr.tl;
  // 战术压制：|CMD 差| ≥ 3Δ → 低方 TL −1（下限 1）
  const cmdDiff = atkE.cmdN - defE.cmdN;
  if (Math.abs(cmdDiff) >= BATTLE_CONST.SUPPRESS_CMD_DIFF) {
    if (cmdDiff > 0) defTL = clamp(defTL - 1, 1, 10);
    else atkTL = clamp(atkTL - 1, 1, 10);
  }
  // 克制 K（数据卡 counter 优先；其余走 03 §6.2 的 7×7 矩阵）
  const K = counterKFor(atkCard, defCard);
  const A = atkTL - defTL + K;
  const factor = clamp(1 + BATTLE_CONST.A_FACTOR * A, BATTLE_CONST.A_FACTOR_MIN, BATTLE_CONST.A_FACTOR_MAX);
  const atkBoost = computeCardBoost(battle, atkSide, atkCard, factor);
  const defBoost = computeCardBoost(battle, defSide, defCard, factor);

  // 判定①：A1 = 0.6ACC + 0.4MOB（攻方参战单位均值） vs D1 = 0.5RNG + 0.5SNS（守方 9 席加权）
  const participants = p.atkDraw.draws.filter(d => d.unit).map(d => d.unit);
  let A1 = 0, A2 = 0;
  if (participants.length) {
    A1 = avg(participants.map(u =>
      0.6 * attackerDelta(u, 'ACC', atkBoost, p.atkEmpty) +
      0.4 * attackerDelta(u, 'MOB', atkBoost, p.atkEmpty)));
    A2 = avg(participants.map(u => attackerDelta(u, 'PWR', atkBoost, p.atkEmpty)));
  }
  const D1 = 0.5 * defenderWeighted(battle, defSide, 'RNG', defBoost, p.defEmpty) +
             0.5 * defenderWeighted(battle, defSide, 'SNS', defBoost, p.defEmpty);
  const D2 = 0.4 * defenderWeighted(battle, defSide, 'RNG', defBoost, p.defEmpty) +
             0.35 * defenderWeighted(battle, defSide, 'SNS', defBoost, p.defEmpty) +
             0.25 * defenderWeighted(battle, defSide, 'MOB', defBoost, p.defEmpty);
  const pHit = clamp(BATTLE_CONST.HIT_BASE + BATTLE_CONST.HIT_SLOPE * (A1 - D1), BATTLE_CONST.HIT_MIN, BATTLE_CONST.HIT_MAX);
  const hit = participants.length > 0 && bChance(battle, pHit);

  const last = {
    inning: battle.innings, half: battle.half, pitch: battle.pitch + 1,
    atkSide, defSide,
    atkCard: { id: atkCard.id, name: atkCard.name, family: atkCard.family, tl: atkCard.tl, side: atkCard.side },
    defCard: { id: defCard.id, name: defCard.name, family: defCard.family, tl: defCard.tl, side: defCard.side },
    atkE: Number(atkE.E.toFixed(2)), defE: Number(defE.E.toFixed(2)),
    atkTL, defTL, K, A: Number(A.toFixed(2)), factor: Number(factor.toFixed(2)),
    atkBoost, defBoost,
    A1: Number(A1.toFixed(2)), A2: Number(A2.toFixed(2)),
    D1: Number(D1.toFixed(2)), D2: Number(D2.toFixed(2)),
    pHit: Number(pHit.toFixed(3)), hit,
    empty: { atk: p.atkEmpty, def: p.defEmpty },
    participants: participants.map(u => ({ id: u.id, name: u.name, seat: u.label })),
    events: [], outsAfter: battle.outs, halfEnded: false, innings: battle.innings,
  };

  log(battle, 'cards',
    `战术：【攻】${atkCard.name}（${FAMILY_LABEL[atkCard.family]} TL${atkCard.tl[0]}—${atkCard.tl[1]}）` +
    ` vs 【守】${defCard.name}（${FAMILY_LABEL[defCard.family]} TL${defCard.tl[0]}—${defCard.tl[1]}）`);
  log(battle, 'calc',
    `E 攻 ${atkE.E.toFixed(2)} / 守 ${defE.E.toFixed(2)}；TL 攻 ${atkTL} / 守 ${defTL}；` +
    `克制 K ${K >= 0 ? '+' + K : K} → A ${A.toFixed(1)}，加成系数 ×${factor.toFixed(2)}` +
    `${cmdDiff >= BATTLE_CONST.SUPPRESS_CMD_DIFF ? '；攻方战术压制（守 TL−1）' : cmdDiff <= -BATTLE_CONST.SUPPRESS_CMD_DIFF ? '；守方战术压制（攻 TL−1）' : ''}`);
  log(battle, 'calc',
    `判定①：A1 ${A1.toFixed(2)} − D1 ${D1.toFixed(2)} → 命中率 ${(pHit * 100).toFixed(1)}%`);

  if (!hit) {
    battle.outs += 1;
    battle.chances = BATTLE_CONST.OUTS_PER_HALF - battle.outs;
    last.events.push({ type: 'miss', pHit });
    log(battle, 'out',
      `判定①未命中 → 出局（${battle.outs}/${BATTLE_CONST.OUTS_PER_HALF}，` +
      `${sideLabel(atkSide)}进攻机会 ${battle.chances}）`);
    pushText(battle, `${sideLabel(atkSide)} 进攻被守备拦下（出局 ${battle.outs}/${BATTLE_CONST.OUTS_PER_HALF}）。`);
    battle.last = last;
    return;
  }

  // 判定②：A2 = 纯 PWR 均值 vs D2 = 0.4RNG+0.35SNS+0.25MOB → R1—R4
  const delta2 = A2 - D2;
  const rr = rollResult(battle, delta2);
  const R = rr.R;
  log(battle, 'calc',
    `判定②：A2 ${A2.toFixed(2)} − D2 ${D2.toFixed(2)} = Δ2 ${delta2.toFixed(2)}；` +
    `掷 ${rr.roll.toFixed(1)} → R${R}（表 ${rr.p.join('/')}%）`);
  last.R = R; last.delta2 = Number(delta2.toFixed(2)); last.roll2 = Number(rr.roll.toFixed(1)); last.resultTable = rr.p;

  // 打者从本打席参战单位中均匀随机产生
  const batter = bPick(battle, participants);
  if (!batter) {
    battle.outs += 1;
    battle.chances = BATTLE_CONST.OUTS_PER_HALF - battle.outs;
    log(battle, 'out', '抽签全为空席，无人执行战术 → 记 1 出局');
    battle.last = last;
    return;
  }
  last.batter = { id: batter.id, name: batter.name, seat: batter.label };

  const scoring = [];
  const events = [];
  const shortName = u => `${u.label}「${u.name}」`;
  if (R === 4) {
    // R4 = 全垒打：打者 + 垒上所有 RUNNER 逐人直击中枢，然后清垒
    scoring.push(batter);
    batter.runner = false;
    for (const r of battle.runners[atkSide]) {
      const u = unitById(battle, atkSide, r.unitId);
      if (u) { u.runner = false; scoring.push(u); }
    }
    battle.runners[atkSide] = [];
    log(battle, 'result',
      `R4 直击中枢（全垒打）：${scoring.map(shortName).join('、')} 逐人突破防线！垒清空`);
  } else {
    // R1—R3：旧 RUNNER 全体 +1，到本垒者直击中枢离场；新打者上对应垒位
    advanceRunners(battle, atkSide, scoring);
    placeRunner(battle, atkSide, batter, R, scoring);
    const runnerText = battle.runners[atkSide].map(r => {
      const u = unitById(battle, atkSide, r.unitId);
      return `${u ? u.name : '?'}→R${r.level}`;
    }).join('、') || '垒上无人';
    log(battle, 'result',
      `R${R} ${['', '局部渗入', '中央突破', '斩首威胁', '直击中枢'][R]}：打者 ${shortName(batter)} 上 ${R} 垒；` +
      `旧 RUNNER +1 级${scoring.length ? `，${scoring.map(shortName).join('、')} 回到本垒直击中枢` : ''}；当前垒包：${runnerText}`);
  }

  // 直击中枢伤害：对敌方每个在席单位 AOE（每个 scorer 独立结算、伤害叠加）
  for (const scorer of scoring) {
    const boost = scorer.id === batter.id ? atkBoost : null;
    const ev = directHit(battle, atkSide, scorer, boost);
    ev.type = 'hit';
    events.push(ev);
    log(battle, 'damage',
      `直击中枢：${sideLabel(atkSide)} ${shortName(scorer)}（PWR ${ev.pwr >= 0 ? '+' : ''}${ev.pwr.toFixed(1)} / MOB ${ev.mob >= 0 ? '+' : ''}${ev.mob.toFixed(1)} / G1 ${ev.g1}）` +
      `→ 对 ${ev.targets} 个在席单位各造成 ${ev.dmg} 伤害（合计 ${ev.total}）`);
  }
  last.events = events;
  resolveDestroyed(battle);
  // 记录击坠后状态供日志/UI
  last.destroyed = SIDES.flatMap(side => battle.units[side]
    .filter(u => u && u.present && u.destroyed && u.pilotOutcome && u._loggedPitch !== battle.pitch)
    .map(u => { u._loggedPitch = battle.pitch; return { side, name: u.name, outcome: u.pilotOutcome }; }));
  // 全场 HP 概览
  const enemyHp = countAlive(battle, 'enemy').hp;
  const playerHp = countAlive(battle, 'player').hp;
  log(battle, 'hp', `剩余 HP：我方 ${playerHp} / BETA ${enemyHp}`);
  battle.last = last;
}

// ---------- 打席后处理：补位 / 全灭 / 换边 / 软上限 ----------
function decideByRemain(battle, reason) {
  const ps = countAlive(battle, 'player');
  const es = countAlive(battle, 'enemy');
  let winner = 'draw';
  if (ps.total !== es.total) winner = ps.total > es.total ? 'player' : 'enemy';
  else if (ps.hp !== es.hp) winner = ps.hp > es.hp ? 'player' : 'enemy';
  finalize(battle, winner, reason || 'decision');
}

function checkEnd(battle, reason) {
  if (battle.result) return true;
  const ps = countAlive(battle, 'player');
  const es = countAlive(battle, 'enemy');
  // 05 原设计：全灭或 10 局软上限结束
  if (ps.total === 0 || es.total === 0) {
    const winner = ps.total === 0 && es.total === 0 ? 'draw' : ps.total === 0 ? 'enemy' : 'player';
    // 最低局数保护（v17：单场 4—10 局、最低 ≥4；战斗层至少打满 3 局，避免极端全灭缩成 1—2 局）
    if (battle.innings < BATTLE_CONST.MIN_INNINGS) {
      log(battle, 'half',
        `一方全灭，但按 v17 最低局数保护，残敌清扫至第 ${BATTLE_CONST.MIN_INNINGS} 局后结算`);
      battle.innings = BATTLE_CONST.MIN_INNINGS;
      battle.half = 'bottom';
      battle.outs = BATTLE_CONST.OUTS_PER_HALF;
      battle.chances = 0;
    }
    finalize(battle, winner, reason || 'annihilation');
    return true;
  }
  return false;
}

function afterPitch(state, battle) {
  if (battle.result) return;
  // 换人窗口：每方每打席最多 1 台预备（出击席全空时整建制投入）
  for (const side of SIDES) deployReserves(battle, side);
  if (checkEnd(battle, 'annihilation')) return;
  // 3 出局换边
  if (battle.outs >= BATTLE_CONST.OUTS_PER_HALF) {
    if (battle.half === 'top') {
      battle.half = 'bottom';
      battle.outs = 0;
      battle.chances = BATTLE_CONST.OUTS_PER_HALF;
      log(battle, 'half', `第 ${battle.innings} 局上半结束 → 下半局（${sideLabel(otherSide(battle.firstSide))}进攻）`);
      pushText(battle, `第 ${battle.innings} 局上半结束，攻守交换。`);
    } else {
      if (battle.innings >= BATTLE_CONST.SOFT_INNINGS) {
        log(battle, 'half', `第 ${battle.innings} 局下半结束，达到 ${BATTLE_CONST.SOFT_INNINGS} 局软上限 → 按剩余战力判定`);
        pushText(battle, `达到 ${BATTLE_CONST.SOFT_INNINGS} 局软上限，按剩余战力判定胜负。`);
        decideByRemain(battle, 'decision');
        return;
      }
      battle.innings += 1;
      battle.half = 'top';
      battle.outs = 0;
      battle.chances = BATTLE_CONST.OUTS_PER_HALF;
      log(battle, 'half', `第 ${battle.innings - 1} 局结束 → 第 ${battle.innings} 局（${sideLabel(battle.firstSide)}进攻）`);
      pushText(battle, `第 ${battle.innings - 1} 局结束。`);
    }
  }
  if (checkEnd(battle, 'annihilation')) return;
  preparePitch(state, battle);
}

// ---------- 结果 ----------
function unitResult(u) {
  return {
    id: u.id,
    name: u.name,
    seat: u.seat,
    label: u.label,
    gen: u.gen,
    hp: Math.max(0, u.hp),
    maxHp: u.maxHp,
    destroyed: !!u.destroyed,
    present: !!u.present,
    pilotId: u.pilotId,
    pilotName: u.pilotName,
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
    alive: c.total,
    aliveField: c.field,
    aliveReserves: c.reserves,
    destroyed: 12 - c.total,
    total: 12,
    hp: c.hp,
    maxHp: c.maxHp,
    kills: st.kills,
    losses: 12 - c.total,
    deaths: st.deaths,
    injured: st.injured,
    survived: st.survived,
    directHits: st.directHits || 0,
    damage: st.damage || 0,
    units,
  };
}

function buildResult(battle, winner, type) {
  const player = sideResult(battle, 'player');
  const enemy = sideResult(battle, 'enemy');
  const result = {
    winner,
    type, // 'annihilation' | 'decision'
    innings: battle.innings,
    half: battle.half,
    outs: battle.outs,
    pitches: battle.pitch,
    player,
    enemy,
    kills: { player: player.kills, enemy: enemy.kills },
    deaths: { player: player.deaths, enemy: enemy.deaths },
    injured: { player: player.injured, enemy: enemy.injured },
    playerUnits: player.units,
    enemyUnits: enemy.units,
    pilotOutcomes: player.units
      .filter(u => u.outcome)
      .map(u => ({ pilotId: u.pilotId, unitId: u.id, name: u.name, outcome: u.outcome, type: u.outcomeType })),
    stats: battle.stats,
    seed: battle.seed,
    battleId: battle.id,
    summary: '',
  };
  const verdict = winner === 'player' ? '我方胜利' : winner === 'enemy' ? '我方败北' : '双方脱离';
  const reason = type === 'decision'
    ? `10 局软上限，按剩余战力判定（我方 ${player.alive}/12、BETA ${enemy.alive}/12）`
    : type === 'retreat'
      ? `损失达到 ${BATTLE_CONST.RETREAT_LOSSES} 单位，部队撤退（我方 ${player.alive}/12、BETA ${enemy.alive}/12）`
      : '一方 12 单位全灭';
  result.summary =
    `${verdict}（${reason}）：共 ${battle.innings} 局 / ${battle.pitch} 打席；` +
    `我方毁 ${player.destroyed} 台（阵亡 ${player.deaths}、重伤 ${player.injured}），` +
    `BETA 毁 ${enemy.destroyed} 组（阵亡 ${enemy.deaths}、重伤 ${enemy.injured}）。`;
  return result;
}

function finalize(battle, winner, type) {
  battle.result = buildResult(battle, winner, type);
  battle.phase = 'done';
  battle.pending = null;
  battle.hand = [];
  battle.pitching = false;
  log(battle, 'result',
    `战斗结束：${battle.result.summary}`, { winner, battleType: type });
  pushText(battle, battle.result.summary);
}

// ---------- 公开 API ----------
/**
 * 建立一场战斗。
 * @param {object} state 游戏状态（只读；仅推进随机流 state.rng，便于同一存档连战不重复）
 * @param {object|Array} enemy 敌方模板 / 模板数组 / {templates:[]}；缺省时用 DATA.enemies 按年份分级生成
 * @returns {object} battle 对象
 */
export function createBattle(state, enemy = {}) {
  state = state || {};
  // 战斗种子：读 state.rng 派生，并推进一次状态随机流（Lead 要求同一 state 连打结果不同）
  const seed = mixSeed(state, 0x5bd1e995);
  if (Number.isFinite(Number(state.rng))) {
    const step = makeRng(state.rng >>> 0)();
    state.rng = Math.floor(step * 4294967296) >>> 0;
  }
  const battle = {
    id: 'bt_' + ((state.stats && state.stats.battles) || 0) + '_' + (((state.year || 1974) * 100 + (state.week || 1))),
    seed,
    rng: 0,
    frontId: state.frontId || null,
    createdAt: { year: state.year || 1974, week: state.week || 1 },
    enemyIntensity: resolveEnemyIntensity(state, enemy),
    innings: 1,
    half: 'top', // 上半局 = 先攻方进攻（先攻由 P8 SNS 对比/随机决定，见 decideFirstSide）
    firstSide: 'player',
    attackerSide: 'player',
    outs: 0,
    chances: BATTLE_CONST.OUTS_PER_HALF,
    pitch: 0,
    phase: 'select',
    units: { player: [], enemy: [] },
    runners: { player: [], enemy: [] },
    hand: [],
    handRole: 'ATK',
    pending: null,
    last: null,
    log: [],
    summaryText: [],
    swing: { player: 0, enemy: 0 },
    stats: {
      player: { kills: 0, deaths: 0, injured: 0, survived: 0, directHits: 0, damage: 0 },
      enemy: { kills: 0, deaths: 0, injured: 0, survived: 0, directHits: 0, damage: 0 },
    },
    cardSeq: 0,
    draws: 0,
    result: null,
  };
  battle.rng = battle.seed;
  battle.units.player = buildPlayerUnits(state);
  battle.units.enemy = buildEnemyUnits(battle, state, enemy);
  // 网页版 HP 体验系数：双方同比放大，避免 AoE 在一个半局内清场
  const HP_SCALE = BATTLE_CONST.HP_SCALE || 1;
  if (HP_SCALE !== 1) {
    for (const side of SIDES) {
      for (const u of battle.units[side]) {
        if (!u || u.empty) continue;
        u.maxHp = Math.max(1, Math.round(u.maxHp * HP_SCALE));
        u.hp = Math.max(1, Math.round(u.hp * HP_SCALE));
      }
    }
  }
  // 顶层别名：app.js / 集成测试直接取 battle.playerUnits / battle.enemyUnits
  battle.playerUnits = battle.units.player;
  battle.enemyUnits = battle.units.enemy;
  // 先攻：比双方 P8 侦察机 SNS 均值，高者先攻；相同则随机（01 §3.4）
  battle.firstSide = decideFirstSide(battle);
  battle.attackerSide = battle.firstSide;
  log(battle, 'start',
    `战斗开始：${SIDE_LABEL_LONG.player}（12 单位） vs ${SIDE_LABEL_LONG.enemy}（12 集群）；` +
    `战线 ${battle.frontId || '—'}，${battle.createdAt.year} 年 W${battle.createdAt.week}；` +
    `${sideLabel(battle.firstSide)}先攻。`);
  pushText(battle, `战斗开始：我方 vs BETA（12v12）。`);
  if (checkEnd(battle, 'annihilation')) return battle;
  preparePitch(state, battle);
  return battle;
}

/**
 * 结算一个打席（或直接在当前打席之前补做准备）。
 * @param {object} state 游戏状态（只读，本函数不修改）
 * @param {object} battle createBattle 的返回值
 * @param {string|null} cardId 玩家选择的战术卡 uid；null = 自动选牌
 * @returns {{done:boolean, result?:object}}
 */
export function battleStep(state, battle, cardId = null) {
  if (!battle || !battle.units) return { done: true, result: battle ? battle.result : null };
  if (battle.result) return { done: true, result: battle.result };
  if (!battle.pending) preparePitch(state, battle);
  if (battle.result) return { done: true, result: battle.result };
  if (!battle.pending) return { done: true, result: battle.result };
  resolvePitch(state, battle, cardId);
  battle.pitch += 1;
  afterPitch(state, battle);
  if (battle.result) return { done: true, result: battle.result };
  return { done: false, result: null };
}

/**
 * 自动战斗：循环 battleStep 直到结束（最多 maxSteps 个打席，防死循环）。
 * @returns {{done:boolean, result:object|null}}
 */
export function autoBattle(state, battle, maxSteps = 400) {
  if (!battle || !battle.units) return { done: true, result: battle ? battle.result : null };
  let guard = 0;
  while (!battle.result && guard < maxSteps) {
    battleStep(state, battle, null);
    guard += 1;
  }
  if (!battle.result) {
    // 防御性收尾：极端情况下按剩余战力判定，避免死循环
    decideByRemain(battle, 'decision');
  }
  return { done: true, result: battle.result };
}

/** 取战斗日志（纯文本行数组，供战后简报/调试）。 */
export function battleLog(battle) {
  if (!battle) return [];
  return battle.log.map(e => `[${e.inning}局${e.half === 'top' ? '上' : '下'} #${e.pitch}] ${e.text}`);
}

/** 当前打席已经准备好的手牌（UI 用）。 */
export function currentHand(battle) {
  return (battle && battle.hand) ? battle.hand.slice() : [];
}

/** 供 UI/调试：双方剩余单位与垒包快照。 */
export function snapshot(battle) {
  if (!battle) return null;
  return {
    innings: battle.innings,
    half: battle.half,
    outs: battle.outs,
    chances: battle.chances,
    pitch: battle.pitch,
    phase: battle.phase,
    player: countAlive(battle, 'player'),
    enemy: countAlive(battle, 'enemy'),
    runners: { player: battle.runners.player.slice(), enemy: battle.runners.enemy.slice() },
    hand: battle.hand.slice(),
    result: battle.result,
  };
}

// 兼容导出（部分调用方可能只 import battleStep/autoBattle）
export { R4_TABLE as R4 };









