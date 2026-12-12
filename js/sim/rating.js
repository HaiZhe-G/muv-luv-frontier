// js/sim/rating.js —— 1—1000 星评级（人物 / 机体）
// 口径：最终属性 = 机师 + 机体加值×2 + 装备加值（钳 0—20），与 SYSTEMS_V3 §1.1 一致。
// 白板新兵 ~100—300 星，成型机师 ~600—900 星；E<250 / D<400 / C<550 / B<700 / A<850 / S≥850。
// 注意：本模块不依赖 core/state.js 的 unitStats 实现（number-dev 可能并发改造），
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

/** 星级=各分项权重（合计上限 940，S 线 850 需要接近满配） */
export const RATING_WEIGHTS = Object.freeze({
  stat: 590,     // 最终属性均值 / 20 * 590
  trait: 190,    // 特性评分（-100—100）/ 100 * 190
  general: 120,  // 9 项通用特性均值 / 20 * 120
  veteran: 40    // 出击 / 击坠 / 经验的小幅老兵修正
});

export const TRAIT_SCORE_CAP = 100;

/** E<250 / D<400 / C<550 / B<700 / A<850 / S≥850 */
export const RATING_GRADE_BANDS = Object.freeze([
  { min: 850, grade: 'S' },
  { min: 700, grade: 'A' },
  { min: 550, grade: 'B' },
  { min: 400, grade: 'C' },
  { min: 250, grade: 'D' },
  { min: 1, grade: 'E' }
]);

function round1(v) { return Math.round(v * 10) / 10; }
function round2(v) { return Math.round(v * 100) / 100; }

/** 星级 → E—S 等级 */
export function gradeOfStars(stars) {
  const s = clamp(Math.round(Number(stars) || 0), 1, 1000);
  for (const band of RATING_GRADE_BANDS) if (s >= band.min) return band.grade;
  return 'E';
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

/** 最终属性（机师 + 机体×2 + 装备，钳 0—20）。CMD/EXE 使用机体 ANT 天线加值。 */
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

function computeRating(pilot, state, opts = {}) {
  const p = pilot || {};
  const unit = opts.unit !== undefined ? opts.unit : findUnitForPilot(state, p);
  const finalStats = finalStatsForPilot(state, p, unit);
  const finalAvg = avg(STAT_KEYS.map(k => finalStats[k]));
  const statScore = clamp(Math.round(finalAvg / N_MAX * 1000), 0, 1000);
  const personal = Array.isArray(opts.personal) ? opts.personal : (Array.isArray(p.personal) ? p.personal : []);
  const traitScore = traitScoreOf(personal);
  const talent = talentScoreOf(p);
  const missions = Number(p.missions) || 0;
  const kills = Number(p.kills) || 0;
  const exp = Number(p.exp) || 0;
  const veteranScore = clamp(Math.round(missions * 0.3 + kills * 0.2 + exp * 0.01), 0, RATING_WEIGHTS.veteran);

  const statPart = finalAvg / N_MAX * RATING_WEIGHTS.stat;
  const traitPart = traitScore / TRAIT_SCORE_CAP * RATING_WEIGHTS.trait;
  const generalPart = talent.avg / N_MAX * RATING_WEIGHTS.general;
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
    kind: opts.kind || 'pilot'
  };
}

/**
 * 人物评级。
 * @param {object} pilot 机师（读 stats/general/personal/mechId）
 * @param {object} state 游戏状态（用于找 pilot.mechId 对应机体与装备）
 * @returns {{stars:number,grade:string,traitScore:number,statScore:number,
 *   traitPart:number,statPart:number,talentScore:number,veteranScore:number,
 *   finalStats:object,finalAvg:number,kind:string}}
 */
export function pilotRating(pilot, state) {
  return computeRating(pilot, state);
}

/**
 * 机体评级（可选）：机体属性×2 + 装备 + 机师属性；特性分取机体特性。
 * @param {object} unit 机体
 * @param {object} state 游戏状态（用于找 unit.pilotId 对应机师）
 */
export function unitRating(unit, state) {
  const pilot = (unit && state && Array.isArray(state.pilots))
    ? state.pilots.find(p => p && p.id === unit.pilotId) || null
    : null;
  return computeRating(pilot, state, {
    unit: unit || null,
    personal: (unit && Array.isArray(unit.traits)) ? unit.traits : [],
    kind: 'unit'
  });
}
