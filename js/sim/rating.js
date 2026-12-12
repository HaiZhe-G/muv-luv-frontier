// js/sim/rating.js —— 1—1000 星评级（人物 / 机体）
//
// v4 口径（2026-12 校准）：
//  - pilotRating 只看「机师自身」：pilot.stats（7 维）、9 项通用特性（天赋）、个人特性、实战/经验。
//    机体 stats×2 与武器加值不再计入机师评级 —— 那是战斗/机体强度口径，归 unitRating。
//  - 属性分用「机师成长尺度」归一，而不是 N_MAX(=20)：
//      progress = clamp((7 维均值 - 2) / 10, 0, 1)
//    机师软上限（主 12 / 副 11 / 其余 10，均值≈10.57）对应 progress≈0.86；
//    白板新兵 3—6（均值≈4.5）对应 progress≈0.25，正好落在 F/E 段。
//  - 个人特性是「乘数」而不是白送分：属性越成熟越能发挥特性，progress² 让白板特性几乎不抬分，
//    避免「白板 + 传说特性」被抬到 D 以上。
//  - 档位：E<300 / D<430 / C<560 / B<690 / A<820 / S≥820；新增 F<160（白板下沿）。
//    机师上限 1000 星（属性 20、天赋 20、满特性、老兵满 → 打满 1000）。
//  - unitRating 保留「机师 + 机体×2 + 装备」的合成口径（机体强度/装备加值体现在这里）。
//    注意：本模块不依赖 core/state.js 的 unitStats 实现（number-dev 可能并发改造），
//       直接用 pilot.stats + unit.stats×2 + 装备 stats 自行合成最终属性。
import { DATA } from '../data/index.js';
import { STAT_KEYS, N_MAX, clamp, avg } from '../core/util.js';
import { traitById } from '../data/traits.js';

// mecha-dev 的 loadout 模块落地后优先使用其 weaponStats（与 core/state.js 同源）。
// 未落地时用本地兜底（unit.slots → DATA.weapons.stats 求和）。
let LOADOUT = null;
try {
  const mod = await import('./loadout.js');
  LOADOUT = mod || null;
} catch (e) {
  LOADOUT = null;
}

const MECH_EXTRA = { CMD: 'ANT', EXE: 'ANT' };

/**
 * 机师评级权重：
 *  - stat: 属性分上限（progress × 600）
 *  - trait: 个人特性乘子系数（满 100 特性 = 属性分 +70%，再乘属性成熟度²）
 *  - general: 9 项通用特性均值 / 20 × 100
 *  - veteran: 出击 / 击坠 / 经验的小幅老兵修正（上限 60）
 */
export const RATING_WEIGHTS = Object.freeze({
  stat: 600,
  trait: 70,
  general: 100,
  veteran: 60
});

/** 机师属性分归一：progress = (7 维均值 - floor) / span，钳 0—1。
 *  均值 4.5（白板）→ 0.25；均值 10.57（软上限成型）→ 0.857；均值 ≥12 → 1。 */
export const PILOT_STAT_REF = Object.freeze({ floor: 2, span: 10, cap: N_MAX });

export const TRAIT_SCORE_CAP = 100;

/** E<300 / D<430 / C<560 / B<690 / A<820 / S≥820；新增 F<160（白板下沿）。 */
export const RATING_GRADE_BANDS = Object.freeze([
  { min: 820, grade: 'S' },
  { min: 690, grade: 'A' },
  { min: 560, grade: 'B' },
  { min: 430, grade: 'C' },
  { min: 300, grade: 'D' },
  { min: 160, grade: 'E' },
  { min: 1, grade: 'F' }
]);

/** 机体评级权重：保留旧的合成口径（最终属性均值 / 20 为主，机体特性加分）。 */
export const UNIT_RATING_WEIGHTS = Object.freeze({
  stat: 590,
  trait: 190,
  general: 120,
  veteran: 40
});

/** 机师属性分：progress × 1000。UI/测试可用它核对 statScore。 */
export function pilotStatScoreOf(pilotStats) {
  const stats = pilotStats || {};
  const vals = STAT_KEYS.map(k => clamp(Number(stats[k]) || 0, 0, N_MAX));
  const mean = avg(vals);
  return clamp(Math.round((mean - PILOT_STAT_REF.floor) / PILOT_STAT_REF.span * 1000), 0, 1000);
}

function round1(v) { return Math.round(v * 10) / 10; }
function round2(v) { return Math.round(v * 100) / 100; }

/** 星级 → F—S 等级 */
export function gradeOfStars(stars) {
  const s = clamp(Math.round(Number(stars) || 0), 1, 1000);
  for (const band of RATING_GRADE_BANDS) if (s >= band.min) return band.grade;
  return 'F';
}

/** 单位（机体）的装备属性总和；优先 loadout.weaponStats，兼容 unit.weaponStats 缓存 */
export function weaponStatsForUnit(unit) {
  const out = {};
  if (!unit) return out;
  if (LOADOUT && typeof LOADOUT.weaponStats === 'function') {
    try {
      const r = LOADOUT.weaponStats(unit);
      if (r && typeof r === 'object') {
        for (const k of Object.keys(r)) {
          const v = Number(r[k]);
          if (Number.isFinite(v) && v !== 0) out[k] = (out[k] || 0) + v;
        }
        return out;
      }
    } catch (e) { /* 落到本地兜底 */ }
  }
  if (unit.weaponStats && typeof unit.weaponStats === 'object') {
    for (const k of Object.keys(unit.weaponStats)) {
      const v = Number(unit.weaponStats[k]);
      if (Number.isFinite(v)) out[k] = (out[k] || 0) + v;
    }
    return out;
  }
  const weapons = (DATA && Array.isArray(DATA.weapons)) ? DATA.weapons : [];
  const slots = Array.isArray(unit.slots) ? unit.slots : [];
  for (const slot of slots) {
    if (!slot || !slot.weaponId) continue;
    const w = weapons.find(x => x && x.id === slot.weaponId);
    if (!w || !w.stats || typeof w.stats !== 'object') continue;
    for (const k of Object.keys(w.stats)) {
      const v = Number(w.stats[k]);
      if (Number.isFinite(v)) out[k] = (out[k] || 0) + v;
    }
  }
  return out;
}

function findUnitForPilot(state, pilot) {
  if (!state || !pilot || !Array.isArray(state.units)) return null;
  if (pilot.mechId) {
    const byId = state.units.find(u => u && u.id === pilot.mechId);
    if (byId) return byId;
  }
  return state.units.find(u => u && u.pilotId === pilot.id) || null;
}

/** 机师自身 7 维（不含机体/装备），钳 0—20。pilotRating 只用这一份。 */
export function pilotStatsForRating(pilot) {
  const pstats = (pilot && pilot.stats) || {};
  const out = {};
  for (const k of STAT_KEYS) out[k] = clamp(round1(Number(pstats[k]) || 0), 0, N_MAX);
  return out;
}

/** 最终属性（机师 + 机体×2 + 装备，钳 0—20）。CMD/EXE 使用机体 ANT 天线加值。
 *  注意：这是「战斗/机体」合成口径，供 unitRating 与测试使用；pilotRating 不再使用。 */
export function finalStatsForPilot(state, pilot, unitOverride) {
  const pilotObj = pilot || {};
  const unit = unitOverride !== undefined ? unitOverride : findUnitForPilot(state, pilotObj);
  const pstats = pilotObj.stats || {};
  const ustats = (unit && unit.stats) || {};
  const wstats = weaponStatsForUnit(unit);
  const out = {};
  for (const k of STAT_KEYS) {
    const mechKey = MECH_EXTRA[k] || k;
    const mech = (Number(ustats[mechKey]) || 0) * 2;
    const gear = Number(wstats[k]) || Number(wstats[mechKey]) || 0;
    out[k] = clamp(round1((Number(pstats[k]) || 0) + mech + gear), 0, N_MAX);
  }
  return out;
}

/** 特性评分：正面特性加分、负面特性减分，合计钳 -100—100。
 *  多条特性会按条数做递减（1 条 ×1、2 条 ×0.82、3 条 ×0.69…），
 *  避免“三条普通”与“双稀有/传说”拿到同样的上限分。 */
export function traitScoreOf(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(id => traitById(id)).filter(Boolean);
  if (!list.length) return 0;
  let sum = 0;
  for (const t of list) {
    const s = clamp(Number(t.score) || 0, 0, 100);
    sum += t.rarity === '负面' ? -s : s;
  }
  const factor = 1 / (1 + 0.22 * (list.length - 1));
  return clamp(Math.round(sum * factor), -TRAIT_SCORE_CAP, TRAIT_SCORE_CAP);
}

/** 9 项通用特性的天赋均值（G7 是近战/远程二选一，不计入） */
export function talentScoreOf(pilot) {
  const g = (pilot && pilot.general) || {};
  let sum = 0, n = 0;
  for (let i = 1; i <= 9; i++) {
    if (i === 7) continue;
    const v = Number(g['G' + i]);
    if (Number.isFinite(v)) { sum += clamp(v, 0, N_MAX); n++; }
  }
  return { avg: n ? sum / n : 0, score: n ? Math.round(sum / n / N_MAX * 1000) : 0 };
}

/** 实战/经验老兵修正：出击 ×0.3 + 击坠 ×0.2 + 经验 ×0.01，上限 cap。 */
function veteranScoreOf(pilot, cap) {
  const p = pilot || {};
  const missions = Number(p.missions) || 0;
  const kills = Number(p.kills) || 0;
  const exp = Number(p.exp) || 0;
  return clamp(Math.round(missions * 0.3 + kills * 0.2 + exp * 0.01), 0, cap);
}

/**
 * 人物评级核心：只看机师自身。
 * 属性分（600）+ 特性乘子（最多 +70% 属性分）+ 通用特性（100）+ 老兵（60）。
 */
function computePilotRating(pilot) {
  const p = pilot || {};
  const finalStats = pilotStatsForRating(p);
  const finalAvg = avg(STAT_KEYS.map(k => finalStats[k]));
  const statScore = pilotStatScoreOf(finalStats);
  const progress = statScore / 1000;

  const statPart = progress * RATING_WEIGHTS.stat;
  const personal = Array.isArray(p.personal) ? p.personal : [];
  const traitScore = traitScoreOf(personal);
  // 特性是乘数：白板阶段（progress 低）几乎不生效，成型后放大。
  const traitFactor = (traitScore / TRAIT_SCORE_CAP) * (RATING_WEIGHTS.trait / 100) * progress * progress;
  const traitPart = statPart * traitFactor;

  const talent = talentScoreOf(p);
  const generalPart = talent.avg / N_MAX * RATING_WEIGHTS.general;
  const veteranScore = veteranScoreOf(p, RATING_WEIGHTS.veteran);

  const stars = clamp(Math.round(statPart + traitPart + generalPart + veteranScore), 1, 1000);

  return {
    stars,
    grade: gradeOfStars(stars),
    traitScore,
    statScore,
    traitPart: Math.round(traitPart),
    statPart: Math.round(statPart),
    talentScore: talent.score,
    veteranScore,
    finalStats,
    finalAvg: round2(finalAvg),
    kind: 'pilot'
  };
}

/**
 * 人物评级（只算机师自身，不含机体/装备）。
 * @param {object} pilot 机师（读 stats/general/personal/exp/missions/kills）
 * @param {object} state 游戏状态（保留兼容签名；机师自身评级不读取 state）
 * @returns {{stars:number,grade:string,traitScore:number,statScore:number,
 *   traitPart:number,statPart:number,talentScore:number,veteranScore:number,
 *   finalStats:object,finalAvg:number,kind:string}}
 */
export function pilotRating(pilot, state) { // eslint-disable-line no-unused-vars
  return computePilotRating(pilot);
}

/**
 * 机体评级：机体属性×2 + 装备 + 机师属性；特性分取机体特性。
 * 与 pilotRating 分离：机体/装备的加值只影响这里，不影响机师评级。
 * @param {object} unit 机体
 * @param {object} state 游戏状态（用于找 unit.pilotId 对应机师）
 */
export function unitRating(unit, state) {
  const pilot = (unit && state && Array.isArray(state.pilots))
    ? state.pilots.find(p => p && p.id === unit.pilotId) || null
    : null;
  const finalStats = finalStatsForPilot(state, pilot, unit || null);
  const finalAvg = avg(STAT_KEYS.map(k => finalStats[k]));
  const statScore = clamp(Math.round(finalAvg / N_MAX * 1000), 0, 1000);
  const traitScore = traitScoreOf(unit && Array.isArray(unit.traits) ? unit.traits : []);
  const talent = talentScoreOf(pilot);
  const veteranScore = veteranScoreOf(pilot, UNIT_RATING_WEIGHTS.veteran);

  const statPart = finalAvg / N_MAX * UNIT_RATING_WEIGHTS.stat;
  const traitPart = traitScore / TRAIT_SCORE_CAP * UNIT_RATING_WEIGHTS.trait;
  const generalPart = talent.avg / N_MAX * UNIT_RATING_WEIGHTS.general;
  const stars = clamp(Math.round(statPart + traitPart + generalPart + veteranScore), 1, 1000);

  return {
    stars,
    grade: gradeOfStars(stars),
    traitScore,
    statScore,
    traitPart: Math.round(traitPart),
    statPart: Math.round(statPart),
    talentScore: talent.score,
    veteranScore,
    finalStats,
    finalAvg: round2(finalAvg),
    kind: 'unit'
  };
}
