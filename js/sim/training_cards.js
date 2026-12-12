// 训练卡系统（纯逻辑，不碰 DOM）
// 依据：docs/SYSTEMS_V3.md §2（周训练盘）、§2.2（训练卡 1—3 周 / 最多 2—3 张 / 队伍重点）、§2.4（设施联动）
//
// 训练卡 = 由训练盘格子/事件抽到的“周常训练计划”：
//   - 有名字、内容、来源（设施 / 队伍重点 / 事件）、持续 1—3 周；
//   - 每周给「成长 / 疲劳 / 压力 / 资源」效果，最后一周结算完成后给一次完成奖励；
//   - 同时最多 2—3 张（指挥设施 Lv3+ 解锁第 3 张），满员时替换剩余周数最少的卡；
//   - 队伍整体训练重点 state.teamFocus（1—3 项）提高对应卡池权重与品质；
//   - 设施等级提高对应卡池权重与品质。
//
// 卡上的属性成长走与 training.js 相同的 XP 累积器（p.trainXp）与软上限，
// 因此不会绕过训练软上限；疲劳/压力/资源直接结算。
import { clamp, rng, weightedPick, pick, STAT_KEYS } from '../core/util.js';
import { addRes, log } from '../core/state.js';
import { facilityLevel, FACILITY_NAMES, boardSpec } from './base.js';
import { softCapFor, XP_PER_POINT } from './training.js';

// ============================================================
// 品质（白 / 蓝 / 紫 / 金）—— 训练盘格子与训练卡共用
// ============================================================
export const QUALITIES = Object.freeze([
  { id: 'white', label: '白', name: '普通', mult: 1.0, color: '#a4947a' },
  { id: 'blue', label: '蓝', name: '精良', mult: 1.3, color: '#2e7cd2' },
  { id: 'purple', label: '紫', name: '稀有', mult: 1.7, color: '#8a6bc4' },
  { id: 'gold', label: '金', name: '卓越', mult: 2.2, color: '#c79a06' }
]);

const QUALITY_INDEX = Object.fromEntries(QUALITIES.map((q, i) => [q.id, i]));

export function qualityById(id) {
  return QUALITIES.find(q => q.id === id) || QUALITIES[0];
}
export function qualityIndex(id) {
  const i = QUALITY_INDEX[id];
  return Number.isFinite(i) ? i : 0;
}
export function qualityWeightOf(id) {
  return qualityById(id).mult;
}

// 品质权重：shift 越大越容易出高品质（设施等级 / 队伍重点 / 格子变体加成）
export function qualityWeights(shift = 0) {
  const s = clamp(Number(shift) || 0, -3, 8);
  return [
    Math.max(10, 60 * Math.max(0.15, 1 - 0.18 * s)),
    26 * (1 + 0.05 * s),
    11 * (1 + 0.12 * s),
    3 * (1 + 0.22 * s)
  ];
}

// 按品质权重掷一次品质（推进 state.rng，确定性可复现）
export function rollQuality(state, shift = 0) {
  const ws = qualityWeights(shift);
  const total = ws.reduce((a, b) => a + b, 0);
  let r = rng(state) * total;
  for (let i = 0; i < ws.length; i++) {
    r -= ws[i];
    if (r <= 0) return QUALITIES[i];
  }
  return QUALITIES[0];
}

// ============================================================
// 队伍整体训练重点 state.teamFocus（1—3 项，影响卡池/品质）
// ============================================================
export const TEAM_FOCUS_MAX = 3;

function validStatList(list) {
  return [...new Set((Array.isArray(list) ? list : [list]).filter(k => STAT_KEYS.includes(k)))].slice(0, TEAM_FOCUS_MAX);
}

// 惰性初始化：旧存档没有 teamFocus 时，从在役机师的训练倾向统计出最常练的 1—3 项
export function ensureTeamFocus(state) {
  if (!state || typeof state !== 'object') return ['ACC', 'MOB'];
  if (!Array.isArray(state.teamFocus)) state.teamFocus = [];
  const cur = validStatList(state.teamFocus);
  if (cur.length) {
    state.teamFocus = cur;
    return state.teamFocus;
  }
  const count = {};
  for (const p of (state.pilots || [])) {
    if (!p || p.status === 'dead' || p.status === 'retired') continue;
    const focus = Array.isArray(p.focus) ? p.focus : [];
    for (const k of focus) if (STAT_KEYS.includes(k)) count[k] = (count[k] || 0) + 1;
  }
  const ranked = Object.keys(count).sort((a, b) => count[b] - count[a]);
  const derived = ranked.slice(0, 2);
  while (derived.length < 1) derived.push('ACC');
  state.teamFocus = derived;
  return state.teamFocus;
}

// 设置队伍整体训练重点（1—3 项，去重；非法返回 false）
export function setTeamFocus(state, stats) {
  const list = validStatList(stats);
  if (!list.length) return { ok: false, reason: '训练重点需要 1—3 项有效属性' };
  const previous = Array.isArray(state.teamFocus) ? state.teamFocus.slice() : [];
  state.teamFocus = list;
  if (state.board) state.board.teamFocus = list.slice();
  log(state, `队伍训练重点调整为：${list.join(' / ')}。`, 'train');
  return { ok: true, focus: list.slice(), previous };
}

// ============================================================
// 训练卡模板
// weekly / complete 效果字段（与训练盘格子复用同一套解释器）：
//   stats: { ACC: 0.03 }      —— 每周给全队（健康在役/学员）的分数属性点
//   fatigue / stress: number  —— 每周疲劳 / 压力变化
//   res: { CR: -80 }          —— 每周资源变化
//   data: number              —— 每周 DATA 转化
//   heal: number              —— 每周为伤员推进的康复周数
//   repair: number            —— 每周为受损机体修复的 HP
//   exp: number               —— 每周额外实战/训练经验
// ============================================================
export const CARD_CHANNELS = Object.freeze({ facility: '设施', focus: '队伍重点', event: '事件' });

export const CARD_TEMPLATES = Object.freeze([
  {
    id: 'marksman', name: '精准射击课程', desc: '移动靶与弹道修正训练，稳步提高射击精度。',
    focus: ['ACC'], facility: 'training', minFacilityLevel: 1, channel: 'facility', weight: 14, durationWeeks: 2,
    weekly: { stats: { ACC: 0.03 }, fatigue: 2, stress: 0.5 },
    complete: { stats: { ACC: 0.02 } }
  },
  {
    id: 'evasive', name: '机动规避训练', desc: '低空变向与紧急闪避，磨炼机师的机动本能。',
    focus: ['MOB'], facility: 'training', minFacilityLevel: 1, channel: 'facility', weight: 14, durationWeeks: 2,
    weekly: { stats: { MOB: 0.03 }, fatigue: 3 },
    complete: { stats: { MOB: 0.02 } }
  },
  {
    id: 'heavy_fire', name: '重火力压制', desc: '重武器连射与火力分配，训练持续压制能力。',
    focus: ['PWR'], facility: 'training', minFacilityLevel: 2, channel: 'facility', weight: 11, durationWeeks: 3,
    weekly: { stats: { PWR: 0.03 }, fatigue: 4, res: { CR: -60 } },
    complete: { stats: { PWR: 0.02, ACC: 0.01 } }
  },
  {
    id: 'melee_drill', name: '近战格斗特训', desc: '近身接战与斩击时机，高风险高消耗。',
    focus: ['PWR', 'MOB'], facility: 'training', minFacilityLevel: 2, channel: 'facility', weight: 9, durationWeeks: 2,
    weekly: { stats: { PWR: 0.02, MOB: 0.02 }, fatigue: 5, stress: 1 },
    complete: { stats: { PWR: 0.02 } }
  },
  {
    id: 'sim_pack', name: '模拟器战术包', desc: '预设战场数据的战术推演，提升指挥与索敌。',
    focus: ['CMD', 'SNS'], facility: 'simulator', minFacilityLevel: 1, channel: 'facility', weight: 12, durationWeeks: 2,
    weekly: { stats: { CMD: 0.02, SNS: 0.015 }, fatigue: 1, stress: 0.5, exp: 1 },
    complete: { stats: { CMD: 0.015 } }
  },
  {
    id: 'sim_intense', name: '模拟器高强度对抗', desc: '连续高烈度对抗，成长快、疲劳与压力也高。',
    focus: ['ACC', 'MOB'], facility: 'simulator', minFacilityLevel: 2, channel: 'facility', weight: 8, durationWeeks: 3,
    weekly: { stats: { ACC: 0.02, MOB: 0.02 }, fatigue: 5, stress: 2 },
    complete: { stats: { ACC: 0.02, MOB: 0.02 } }
  },
  {
    id: 'rnd_study', name: '研发数据研习', desc: '把捕获数据转化为可用的战术与装备知识。',
    focus: ['SNS'], facility: 'rnd', minFacilityLevel: 1, channel: 'facility', weight: 10, durationWeeks: 2,
    weekly: { data: 2, stats: { SNS: 0.015 }, fatigue: 1 },
    complete: { data: 3 }
  },
  {
    id: 'med_rehab', name: '医疗康复程序', desc: '医疗班的系统康复训练，加速伤员归队。',
    focus: [], facility: 'medical', minFacilityLevel: 1, channel: 'facility', weight: 9, durationWeeks: 1,
    weekly: { heal: 0.6, fatigue: -10, stress: -2, res: { CR: -40 } },
    complete: { fatigue: -5 }
  },
  {
    id: 'dorm_rest', name: '宿舍休整周', desc: '轮换休整，恢复疲劳与压力，不产生训练成长。',
    focus: [], facility: 'barracks', minFacilityLevel: 1, channel: 'facility', weight: 10, durationWeeks: 1,
    weekly: { fatigue: -14, stress: -8 },
    complete: { stress: -4 }
  },
  {
    id: 'cmd_drill', name: '指挥协同演练', desc: '多席位协同与战场指挥流程训练。',
    focus: ['CMD'], facility: 'command', minFacilityLevel: 1, channel: 'facility', weight: 11, durationWeeks: 2,
    weekly: { stats: { CMD: 0.03 }, fatigue: 2, res: { CR: -40 } },
    complete: { stats: { CMD: 0.015 } }
  },
  {
    id: 'morale_tour', name: '士气巡回宣讲', desc: '政治部巡回演讲与心理疏导，稳定情绪。',
    focus: [], facility: 'command', minFacilityLevel: 1, channel: 'facility', weight: 8, durationWeeks: 1,
    weekly: { stress: -10, res: { POL: 1, REP: 1 } },
    complete: { stress: -4 }
  },
  {
    id: 'hangar_maintenance', name: '装甲维护实习', desc: '机师亲手参与整备，熟悉机体结构。',
    focus: ['PWR'], facility: 'hangar', minFacilityLevel: 1, channel: 'facility', weight: 9, durationWeeks: 2,
    weekly: { repair: 2, res: { PART: -1 }, stats: { PWR: 0.01 }, fatigue: 1 },
    complete: { repair: 4 }
  },
  {
    id: 'supply_logistics', name: '后勤调度实习', desc: '参与补给调度，提升部队后勤效率。',
    focus: [], facility: 'supply', minFacilityLevel: 1, channel: 'facility', weight: 8, durationWeeks: 2,
    weekly: { res: { SUP: 8, CR: 30 }, fatigue: 1 },
    complete: { res: { SUP: 15 } }
  },
  {
    id: 'joint_observe', name: '联合演习观察', desc: '与友军联合演习，积累多国协同经验。',
    focus: ['CMD', 'SNS'], facility: 'command', minFacilityLevel: 2, channel: 'facility', weight: 7, durationWeeks: 3,
    weekly: { stats: { CMD: 0.02 }, exp: 3, fatigue: 2, res: { REP: 1 } },
    complete: { stats: { CMD: 0.02, SNS: 0.01 }, res: { REP: 2 } }
  },
  {
    id: 'refit_practice', name: '改装工坊实训', desc: '在改装工坊学习武器与装甲的调校。',
    focus: ['PWR', 'RNG'], facility: 'repair', minFacilityLevel: 1, channel: 'facility', weight: 8, durationWeeks: 2,
    weekly: { stats: { RNG: 0.02 }, repair: 1, res: { PART: -2 } },
    complete: { stats: { RNG: 0.015 } }
  },
  {
    id: 'team_focus', name: '队伍重点强化', desc: '围绕本队训练重点编排的强化课程。',
    focus: [], dynamicFocus: true, channel: 'focus', weight: 16, durationWeeks: 2,
    weekly: { stats: { ACC: 0.03 }, fatigue: 2, stress: 1 },
    complete: { stats: { ACC: 0.015 } }
  },
  {
    id: 'veteran_talk', name: '老兵传帮带', desc: '老兵带新人的经验传授，全属性小幅成长。',
    focus: [], channel: 'event', weight: 12, durationWeeks: 2,
    weekly: { stats: { CMD: 0.01, ACC: 0.005, MOB: 0.005 }, stress: -1, exp: 1 },
    complete: { exp: 4 }
  },
  {
    id: 'commend_training', name: '表彰后加练', desc: '受表彰后士气高涨，训练效率提升。',
    focus: [], channel: 'event', weight: 10, durationWeeks: 1,
    weekly: { fatigue: 2, stress: -6, stats: { ACC: 0.015 } },
    complete: { res: { REP: 1 } }
  }
]);

// ============================================================
// 基础工具
// ============================================================
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function round3(x) { return Math.round(x * 1000) / 1000; }

function scaleNumbers(obj, mult) {
  if (!obj || typeof obj !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number') out[k] = round3(v * mult);
    else if (v && typeof v === 'object') out[k] = scaleNumbers(v, mult);
    else out[k] = v;
  }
  return out;
}

function cloneEffects(effects, mult = 1) {
  if (!effects || typeof effects !== 'object') return {};
  const out = {};
  if (effects.stats) out.stats = scaleNumbers(effects.stats, mult);
  for (const k of ['fatigue', 'stress', 'data', 'heal', 'repair', 'exp', 'injury']) {
    if (effects[k] !== undefined) out[k] = round3(num(effects[k]) * mult);
  }
  if (effects.res) out.res = scaleNumbers(effects.res, mult);
  if (effects.card) out.card = effects.card;
  return out;
}

// 健康、可训练的在役/学员机师
export function trainablePilots(state) {
  return (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired'
    && p.status !== 'injured' && !(num(p.injuryWeeks) > 0));
}

function allLivingPilots(state) {
  return (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired');
}

// DATA / 研发点入账（与研究/科技进度接线一致）
export function applyDataGain(state, amount) {
  const v = num(amount);
  if (!v) return;
  if (!state.tech) state.tech = { nodes: {}, dataByNation: {} };
  if (!state.tech.dataByNation) state.tech.dataByNation = {};
  state.tech.dataByNation.UN = num(state.tech.dataByNation.UN) + v;
  if (!state.research) state.research = { points: 0 };
  state.research.points = num(state.research.points) + v;
  if (state.resources) state.resources.DATA = num(state.resources.DATA) + v;
}

// 给单名机师累积属性 XP（走 training.js 的 trainXp / 软上限，不绕过训练上限）
export function grantStatXp(state, pilot, stat, points) {
  const v = num(points);
  if (!v || !STAT_KEYS.includes(stat)) return 0;
  if (!pilot.stats) pilot.stats = {};
  if (!Number.isFinite(Number(pilot.stats[stat]))) pilot.stats[stat] = 7;
  if (!pilot.trainXp || typeof pilot.trainXp !== 'object') pilot.trainXp = {};
  const per = num(XP_PER_POINT) > 0 ? num(XP_PER_POINT) : 5;
  const cap = typeof softCapFor === 'function' ? Number(softCapFor(pilot, stat)) : 16;
  if (pilot.stats[stat] >= cap) return 0;
  pilot.trainXp[stat] = num(pilot.trainXp[stat]) + v * per;
  pilot.exp = round3(num(pilot.exp) + v * per);
  let gained = 0;
  while (pilot.trainXp[stat] >= per && pilot.stats[stat] < cap) {
    pilot.trainXp[stat] -= per;
    pilot.stats[stat] += 1;
    gained++;
  }
  if (pilot.stats[stat] >= cap) pilot.trainXp[stat] = 0;
  return gained;
}

// 统一效果结算（训练卡每周 / 完成 / 训练盘格子共用）
// opts.mult：品质倍率；opts.targets：默认全队健康机师；opts.includeInjured：康复类效果可作用于伤员
export function applyEffectsPack(state, effects, opts = {}) {
  const mult = num(opts.mult) || 1;
  const eff = effects || {};
  const report = { gains: [], fatigue: 0, stress: 0, res: {}, data: 0, heal: 0, repair: 0, exp: 0, messages: [] };
  const healthy = Array.isArray(opts.targets) ? opts.targets : trainablePilots(state);
  const living = Array.isArray(opts.targets) ? opts.targets : allLivingPilots(state);

  if (eff.stats) {
    for (const [stat, val] of Object.entries(eff.stats)) {
      if (!STAT_KEYS.includes(stat)) continue;
      for (const p of healthy) {
        const gained = grantStatXp(state, p, stat, num(val) * mult);
        if (gained > 0) report.gains.push({ pilotId: p.id, stat, points: gained, value: p.stats[stat] });
      }
    }
  }
  if (eff.fatigue !== undefined) {
    const v = num(eff.fatigue) * mult;
    for (const p of living) {
      const before = num(p.fatigue);
      p.fatigue = clamp(before + v, 0, 100);
      report.fatigue += p.fatigue - before;
    }
  }
  if (eff.stress !== undefined) {
    const v = num(eff.stress) * mult;
    for (const p of living) {
      const before = num(p.stress);
      p.stress = clamp(before + v, 0, 100);
      report.stress += p.stress - before;
    }
  }
  if (eff.res) {
    for (const [k, val] of Object.entries(eff.res)) {
      const v = Math.round(num(val) * mult);
      if (!v) continue;
      addRes(state, k, v);
      report.res[k] = (report.res[k] || 0) + v;
    }
  }
  if (eff.data) {
    const v = Math.round(num(eff.data) * mult);
    applyDataGain(state, v);
    report.data += v;
  }
  if (eff.exp) {
    const v = round3(num(eff.exp) * mult);
    for (const p of healthy) p.exp = round3(num(p.exp) + v);
    report.exp += v;
  }
  if (eff.repair) {
    const v = Math.round(num(eff.repair) * mult);
    for (const u of (state.units || [])) {
      if (!u || u.status === 'destroyed') continue;
      const maxHp = Math.max(1, num(u.maxHp) || 1);
      if (num(u.hp) >= maxHp) continue;
      u.hp = clamp(num(u.hp) + v, 0, maxHp);
      report.repair += Math.min(v, maxHp - num(u.hp) + v);
      if (u.hp >= maxHp) { u.hp = maxHp; u.status = 'ready'; u.repairWeeks = 0; u.destroyedInBattle = false; }
    }
  }
  if (eff.heal) {
    const v = num(eff.heal) * mult;
    for (const p of living) {
      if (num(p.injuryWeeks) <= 0) continue;
      p.injuryWeeks = Math.max(0, num(p.injuryWeeks) - v);
      report.heal += v;
      if (p.injuryWeeks <= 0) {
        p.injuryWeeks = 0;
        if (p.status === 'injured') p.status = p.wasCadet ? 'cadet' : 'active';
        p.wasCadet = false;
        p.stress = 0;
      }
    }
  }
  if (eff.injury) {
    const victims = healthy.filter(p => p.status !== 'injured');
    const v = Math.max(0, Math.round(num(eff.injury)));
    for (let i = 0; i < v && victims.length; i++) {
      const idx = Math.floor(rng(state) * victims.length);
      const p = victims.splice(idx, 1)[0];
      p.wasCadet = p.status === 'cadet';
      p.status = 'injured';
      p.injuryWeeks = Math.max(num(p.injuryWeeks), 2);
      if (p.mechId) {
        const u = (state.units || []).find(x => x && x.id === p.mechId);
        if (u && u.pilotId === p.id) { u.pilotId = null; }
        p.mechId = null;
        p.seat = null;
      }
      log(state, `训练盘事故：${p.name} 受伤（${Math.ceil(p.injuryWeeks)} 周）。`, 'injury');
    }
  }
  return report;
}

// ============================================================
// 活动训练卡（state.board.cards 为权威；state.trainingCards 为兼容别名）
// ============================================================
export function activeCards(state) {
  if (!state || typeof state !== 'object') return [];
  if (state.board && Array.isArray(state.board.cards)) return state.board.cards;
  if (Array.isArray(state.trainingCards)) return state.trainingCards;
  return [];
}

export function maxActiveCards(state) {
  return boardSpec(state).maxCards;
}

// 生成一张卡实例（按模板 + 品质；qualityShift 由设施等级/队伍重点决定）
export function instantiateCard(state, tpl, quality, opts = {}) {
  const q = quality || QUALITIES[0];
  const teamFocus = ensureTeamFocus(state);
  let focus = Array.isArray(tpl.focus) ? tpl.focus.slice() : [];
  if (tpl.dynamicFocus || !focus.length) {
    const candidates = teamFocus.length ? teamFocus : STAT_KEYS.slice(0, 2);
    focus = [pick(state, candidates) || 'ACC'];
  }
  const facilityName = tpl.facility ? (FACILITY_NAMES[tpl.facility] || tpl.facility) : '';
  let source = CARD_CHANNELS[opts.channel] || (tpl.channel ? CARD_CHANNELS[tpl.channel] : '设施');
  if (tpl.channel === 'facility' && facilityName) source = `设施·${facilityName}`;
  if (tpl.channel === 'focus') source = '队伍重点';
  if (tpl.channel === 'event') source = '事件';
  const duration = clamp(Math.round(num(tpl.durationWeeks)) || 1, 1, 3);
  const seq = (num(state.cardSeq) || 0) + 1;
  state.cardSeq = seq;
  const weekly = cloneEffects(tpl.weekly, q.mult);
  // 动态重点卡：把 weekly.stats 的键换成实际 focus
  if (tpl.dynamicFocus && weekly.stats) {
    const statKeys = Object.keys(weekly.stats);
    if (statKeys.length) {
      const val = weekly.stats[statKeys[0]];
      weekly.stats = { [focus[0]]: val };
    }
  }
  return {
    id: `tc_${tpl.id}_${state.year}_${state.week}_${seq}`,
    tplId: tpl.id,
    name: tpl.name,
    desc: tpl.desc,
    focus,
    quality: q.id,
    qualityLabel: q.label,
    qualityMult: q.mult,
    source,
    sourceType: tpl.channel || 'facility',
    facility: tpl.facility || null,
    durationWeeks: duration,
    remainingWeeks: duration,
    startedYear: Number(state.year) || 0,
    startedWeek: Number(state.week) || 0,
    weekly,
    complete: tpl.complete ? cloneEffects(tpl.complete, q.mult) : undefined
  };
}

// 卡模板权重：队伍重点匹配 / 指定设施加成
export function cardWeight(state, tpl, opts = {}) {
  let w = Math.max(1, num(tpl.weight) || 10);
  const teamFocus = ensureTeamFocus(state);
  const focusMatch = (tpl.focus || []).filter(k => teamFocus.includes(k)).length;
  w *= 1 + 0.8 * focusMatch;
  if (tpl.facility) {
    const lv = facilityLevel(state, tpl.facility);
    w *= 1 + 0.10 * Math.max(0, lv - (Number(tpl.minFacilityLevel) || 1));
  }
  if (opts.facility && tpl.facility === opts.facility) w *= 1.6;
  if (opts.focus && Array.isArray(opts.focus)) {
    w *= 1 + 0.5 * (tpl.focus || []).filter(k => opts.focus.includes(k)).length;
  }
  return w;
}

// 卡池：设施等级不足 / 频道不符的模板不进入抽卡池
export function cardPool(state, opts = {}) {
  const channel = opts.channel || 'facility';
  return CARD_TEMPLATES.filter(tpl => {
    if (channel !== 'event' && tpl.channel === 'event') return false;
    if (channel === 'facility' && tpl.channel === 'focus') return true; // 设施也能抽到重点卡
    if (tpl.facility) {
      const lv = facilityLevel(state, tpl.facility);
      if (lv < (Number(tpl.minFacilityLevel) || 1)) return false;
    }
    return true;
  });
}

// 抽一张训练卡（不直接入队；board.js / 事件调用后走 addTrainingCard）
export function drawTrainingCard(state, opts = {}) {
  const channel = opts.channel || 'facility';
  const pool = cardPool(state, { ...opts, channel });
  if (!pool.length) return null;
  const tpl = weightedPick(state, pool, t => cardWeight(state, t, opts));
  if (!tpl) return null;
  const lvl = tpl.facility ? facilityLevel(state, tpl.facility) : 1;
  const teamFocus = ensureTeamFocus(state);
  const match = (tpl.focus || []).filter(k => teamFocus.includes(k)).length;
  const shift = 0.5 * Math.max(0, lvl - (Number(tpl.minFacilityLevel) || 1)) + 0.45 * match + num(opts.qualityShift);
  const quality = rollQuality(state, shift);
  return instantiateCard(state, tpl, quality, { ...opts, channel });
}

// 入队：满员时替换剩余周数最少（同剩余周数时品质最低）的卡
export function addTrainingCard(state, card) {
  if (!card) return { ok: false, reason: '没有可加入的训练卡' };
  const cards = activeCards(state);
  const cap = maxActiveCards(state);
  let replaced = null;
  if (cards.length >= cap) {
    let idx = 0;
    for (let i = 1; i < cards.length; i++) {
      const a = cards[i];
      const b = cards[idx];
      const ar = num(a.remainingWeeks), br = num(b.remainingWeeks);
      if (ar < br || (ar === br && qualityIndex(a.quality) < qualityIndex(b.quality))) idx = i;
    }
    replaced = cards.splice(idx, 1)[0] || null;
  }
  cards.push(card);
  if (state.board) {
    state.board.cards = cards;
    state.trainingCards = cards;
  } else {
    state.trainingCards = cards;
  }
  log(state, `训练卡「${card.name}」（${card.qualityLabel}·剩 ${card.remainingWeeks} 周）加入训练计划。`, 'train');
  return { ok: true, card, replaced, cap };
}

// ============================================================
// 每周结算：训练卡成长 → 疲劳/压力 → 资源 → 到期移除（完成奖励）
// ============================================================
export function tickTrainingCards(state) {
  const cards = activeCards(state);
  const report = {
    cards: [], expired: [], gains: [], fatigue: 0, stress: 0, res: {}, data: 0, heal: 0, repair: 0,
    statPoints: 0
  };
  if (!cards.length) return report;
  for (const card of cards.slice()) {
    const info = {
      id: card.id, name: card.name, quality: card.quality, qualityLabel: card.qualityLabel,
      remainingWeeks: num(card.remainingWeeks), gains: [], completed: false
    };
    const weekly = applyEffectsPack(state, card.weekly, { mult: 1 });
    report.gains.push(...weekly.gains);
    report.fatigue += weekly.fatigue;
    report.stress += weekly.stress;
    for (const [k, v] of Object.entries(weekly.res || {})) report.res[k] = (report.res[k] || 0) + v;
    report.data += weekly.data;
    report.heal += weekly.heal;
    report.repair += weekly.repair;
    info.gains = weekly.gains.map(g => `${g.stat}+${g.points}`);
    card.remainingWeeks = Math.max(0, num(card.remainingWeeks) - 1);
    if (card.remainingWeeks <= 0) {
      if (card.complete) {
        const done = applyEffectsPack(state, card.complete, { mult: 1 });
        report.gains.push(...done.gains);
        report.fatigue += done.fatigue;
        report.stress += done.stress;
        for (const [k, v] of Object.entries(done.res || {})) report.res[k] = (report.res[k] || 0) + v;
        report.data += done.data;
        report.heal += done.heal;
        report.repair += done.repair;
        info.gains.push(...done.gains.map(g => `${g.stat}+${g.points}`));
      }
      info.completed = true;
      report.expired.push({ id: card.id, name: card.name, quality: card.quality, gains: info.gains });
      const idx = cards.indexOf(card);
      if (idx >= 0) cards.splice(idx, 1);
      log(state, `训练卡「${card.name}」完成（${card.qualityLabel}）。`, 'train');
    }
    info.remainingWeeks = card.remainingWeeks;
    info.gains = [...new Set(info.gains)];
    report.cards.push(info);
    report.statPoints += weekly.gains.reduce((s, g) => s + g.points, 0);
  }
  report.statPoints += report.expired.reduce((s, e) => s + e.gains.length, 0);
  if (state.board) {
    state.board.cards = cards;
    state.trainingCards = cards;
  } else {
    state.trainingCards = cards;
  }
  return report;
}

// 训练卡展示摘要（UI 用；纯只读）
export function cardView(card) {
  if (!card) return null;
  return {
    id: card.id,
    name: card.name,
    desc: card.desc,
    focus: Array.isArray(card.focus) ? card.focus.slice() : [],
    quality: card.quality,
    qualityLabel: card.qualityLabel,
    source: card.source,
    durationWeeks: card.durationWeeks,
    remainingWeeks: card.remainingWeeks,
    weekly: card.weekly
  };
}

export const CARD_SOURCES = Object.freeze(['设施', '队伍重点', '事件']);
