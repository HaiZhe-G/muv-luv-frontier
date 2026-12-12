// 周训练与休整（纯逻辑，不碰 DOM）
// 数值依据：docs/SYSTEMS_V3.md §1.2（成长变慢：第一年训练总量 +2—3 点）、讨论稿 11 §3.2/§3.3；
// 统一 XP：1 属性点 = XP_PER_POINT XP。
import { clamp, rng, N_MAX, STAT_KEYS } from '../core/util.js';
// 软上限（v3，raw 值）：主倾向 12 / 副倾向 11 / 其余 10；机师 raw 0—14。
// 训练不会越限；实战经验（campaign.finishBattle）只加极少量经验，不直接填属性。
export const SOFT_CAP = Object.freeze({ primary: 12, secondary: 11, other: 10 });

// 专项精训周基准 XP（v3：X0 4.0→1.7；自动训练按 55% 执行）
export const X0_WEEK = 1.7;
export const AUTO_TRAIN_FACTOR = 0.55;
// 1 属性点 = 9 XP（v3：5→9，成长速度约为旧版 15%）
export const XP_PER_POINT = 9;

// 席位 → 训练主属性（只作训练匹配加成，不产生战斗修正，02 §10.1 仅作建议）
export const SEAT_PRIMARY = {
  P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR',
  P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG'
};

const AGE_TABLE = [
  [0, 17, 1.20], [18, 20, 1.40], [21, 24, 1.10],
  [25, 29, 0.80], [30, 34, 0.50], [35, 200, 0.20]
];

// 11 §3.4 年龄训练系数
export function ageFactor(age) {
  const a = Number.isFinite(age) ? age : 20;
  for (const [lo, hi, m] of AGE_TABLE) if (a >= lo && a <= hi) return m;
  return 0.20;
}

// 12 §2.2.1 训练场：Lv1—5 → +0/+8/+16/+24/+32%
export function facilityFactor(level) {
  return 1 + 0.08 * (clamp(Number(level) || 1, 1, 5) - 1);
}

// 11 §3.2 疲劳四档
export function fatigueFactor(fatigue) {
  const f = Number(fatigue) || 0;
  if (f <= 40) return 1.00;
  if (f <= 60) return 0.85;
  if (f <= 84) return 0.60;
  return 0;
}

// 11 §3.2 压力系数
export function stressFactor(stress) {
  return (Number(stress) || 0) >= 80 ? 0.80 : 1.00;
}

// 天赋：普通 0.85 / 良好 1.00 / 优秀 1.15 / 天才 1.30（state 未写时按 1.00）
const TALENT = { ordinary: 0.85, good: 1.00, excellent: 1.15, genius: 1.30 };
export function talentFactor(pilot) {
  if (!pilot) return 1.00;
  if (typeof pilot.talent === 'number' && pilot.talent > 0) return pilot.talent;
  const t = pilot.potential || pilot.talent;
  if (typeof t === 'string' && TALENT[t]) return TALENT[t];
  return 1.00;
}

// 软上限：focus[0]=主 18；其余 focus=副 17；非 focus=其余 16
export function softCapFor(pilot, stat) {
  const focus = (pilot && Array.isArray(pilot.focus)) ? pilot.focus : [];
  const i = focus.indexOf(stat);
  if (i === 0) return SOFT_CAP.primary;
  if (i > 0) return SOFT_CAP.secondary;
  return SOFT_CAP.other;
}

// 训练倾向分配权重（1—3 项）
export function focusWeights(n) {
  if (n <= 1) return [1];
  if (n === 2) return [0.65, 0.35];
  return [0.55, 0.28, 0.17];
}

// 统计教官数（事件/UI 可给 pilot.instructor = true；未设置时按 0）
export function countCoaches(state) {
  if (!state || !Array.isArray(state.pilots)) return 0;
  return state.pilots.filter(p => p && p.instructor === true && p.status !== 'dead' && p.status !== 'retired').length;
}

// 本周训练乘数（不含软上限与随机度）
export function trainingMultipliers(state, pilot) {
  const facLv = state && state.base && state.base.facilities ? state.base.facilities.training : 1;
  return {
    mFac: facilityFactor(facLv),
    mAge: ageFactor(pilot.age),
    mCoach: 1 + 0.10 * Math.min(3, countCoaches(state)),
    mState: fatigueFactor(pilot.fatigue) * stressFactor(pilot.stress),
    mTalent: talentFactor(pilot)
  };
}

function normalizeFocus(pilot) {
  const focus = Array.isArray(pilot.focus) ? pilot.focus.filter(k => STAT_KEYS.includes(k)).slice(0, 3) : [];
  if (focus.length) return focus;
  pilot.focus = ['ACC', 'MOB'];
  return pilot.focus;
}

function round2(x) { return Math.round(x * 100) / 100; }

// 推进一周的自动训练：
// - dead/retired 跳过；伤病（injuryWeeks>0）只养伤不训练（由 base.repairTick 推进康复）
// - 疲劳 ≥85 或玩家手动休整 → 强制/主动休整
// - 其余按 focus 训练，收益 = X0 × 设施 × 年龄 × 教官 × 状态 × 天赋 × 软上限 × rand(0.90,1.10)
export function trainWeek(state) {
  const report = { year: state.year, week: state.week, trained: 0, rested: 0, injured: 0, gains: [] };
  const pilots = Array.isArray(state.pilots) ? state.pilots : [];
  const dormLv = clamp((state.base && state.base.facilities && state.base.facilities.barracks) || 1, 1, 5);
  const dormMul = 1 + 0.15 * (dormLv - 1); // 宿舍：疲劳/压力恢复 +15%/级（12 §2.2.1）

  for (const p of pilots) {
    if (!p || p.status === 'dead' || p.status === 'retired') continue;
    if (!p.stats) p.stats = {};
    for (const k of STAT_KEYS) if (!Number.isFinite(p.stats[k])) p.stats[k] = 7;
    if (!p.trainXp || typeof p.trainXp !== 'object') p.trainXp = {};

    // 养伤：不训练、不累加疲劳（康复在 base.repairTick 里按医疗等级推进）
    if (Number(p.injuryWeeks) > 0) { report.injured++; continue; }

    // 休整：手动休整或疲劳 ≥85 强制休整（07 §3.2 / 11 §4.3）
    if (p.restRequested === true || (Number(p.fatigue) || 0) >= 85) {
      p.fatigue = clamp((Number(p.fatigue) || 0) - 35 * dormMul, 0, 100);
      p.stress = clamp((Number(p.stress) || 0) - 8 * dormMul, 0, 100);
      p.restRequested = false;
      report.rested++;
      continue;
    }

    const focus = normalizeFocus(p);
    const baseXp = X0_WEEK * AUTO_TRAIN_FACTOR;
    const m = trainingMultipliers(state, p);
    const rand = 0.90 + rng(state) * 0.20;
    const seatStat = SEAT_PRIMARY[p.seat] || focus[0];
    const weights = focusWeights(focus.length);
    let totalPoints = 0;

    for (let i = 0; i < focus.length; i++) {
      const stat = focus[i];
      const cap = softCapFor(p, stat);
      if (p.stats[stat] >= cap) { p.trainXp[stat] = 0; continue; }
      // 11 §3.2 二次软上限乘数
      const mCap = clamp(1 - Math.pow(p.stats[stat] / cap, 2), 0.02, 1.00);
      const mSeat = stat === seatStat ? 1.15 : 1.00;
      const mult = m.mFac * m.mAge * m.mCoach * m.mState * m.mTalent * mCap * mSeat * rand;
      const xp = baseXp * (weights[i] || 0) * mult;
      p.trainXp[stat] = (p.trainXp[stat] || 0) + xp;
      p.exp = round2((Number(p.exp) || 0) + xp);

      let points = 0;
      // 1 属性点 = 5 XP；训练不能突破软上限
      while (p.trainXp[stat] >= XP_PER_POINT && p.stats[stat] < cap) {
        p.trainXp[stat] -= XP_PER_POINT;
        p.stats[stat] = clamp(p.stats[stat] + 1, 0, N_MAX);
        points++;
      }
      if (p.stats[stat] >= cap) p.trainXp[stat] = 0;
      if (points > 0) {
        totalPoints += points;
        report.gains.push({ pilotId: p.id, stat, points, value: p.stats[stat] });
      }
    }

    // 训练消耗疲劳（专项 18，自动训练按中位 12）；每周自然消解 1 点压力
    p.fatigue = clamp((Number(p.fatigue) || 0) + (totalPoints > 0 ? 12 : 9), 0, 100);
    p.stress = clamp((Number(p.stress) || 0) - 1, 0, 100);
    if (totalPoints > 0) report.trained++;
  }
  return report;
}

// 设置训练倾向（1—3 项，去重）
export function setFocus(state, pilotId, stats) {
  const p = (state.pilots || []).find(x => x && x.id === pilotId);
  if (!p) return { ok: false, reason: '找不到该机师' };
  const list = Array.isArray(stats) ? stats : [stats];
  const focus = [...new Set(list.filter(k => STAT_KEYS.includes(k)))].slice(0, 3);
  if (!focus.length) return { ok: false, reason: '训练项无效' };
  p.focus = focus;
  return { ok: true, focus };
}

// 手动休整：下一次 trainWeek 结算休整收益并清空标记
export function restPilot(state, pilotId) {
  const p = (state.pilots || []).find(x => x && x.id === pilotId);
  if (!p) return { ok: false, reason: '找不到该机师' };
  if (p.status === 'dead' || p.status === 'retired') return { ok: false, reason: '该机师已离队' };
  p.restRequested = true;
  return { ok: true };
}

// 单名机师的训练强度评分（训练场/医疗界面可展示；纯只读）
export function trainingEfficiency(state, pilot) {
  if (!pilot) return 0;
  const m = trainingMultipliers(state, pilot);
  const focus = Array.isArray(pilot.focus) && pilot.focus.length ? pilot.focus : ['ACC'];
  let sumCap = 0;
  for (const stat of focus) {
    const cap = softCapFor(pilot, stat);
    sumCap += clamp(1 - Math.pow((pilot.stats?.[stat] || 0) / cap, 2), 0.02, 1);
  }
  return round2(m.mFac * m.mAge * m.mCoach * m.mState * m.mTalent * (sumCap / focus.length));
}
