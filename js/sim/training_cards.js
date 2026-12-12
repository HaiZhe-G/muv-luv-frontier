// 训练卡系统 v2（荣冠模式：卡面数字 = 推进天数 1—5 天；纯逻辑，不碰 DOM）
// 依据：docs/BOARD_EIKAN_SPEC.md
//
// 核心规则：
//   - 每张卡写「训练内容」和「训练持续时间 N 天」（steps 1—5，不移动特殊卡 steps=0）；
//   - 选卡后棋子按 steps 前进天数，每前进 1 天按卡面内容给全队经验（走 training.js 的
//     trainXp / softCapFor / XP_PER_POINT 累积器，不绕过软上限）；
//   - 卡片不是“持续 N 周的被动卡”：没有 remainingWeeks，经验在推进当天即时结算；
//   - 卡池由 9 项设施等级 + 队伍整体训练重点 state.teamFocus 决定（设施解锁，重点加权/提品质）；
//   - 手牌上限（3—6）由指挥设施决定，见 base.boardSpec(state).handSize。
//
// 卡实例字段（UI/测试依赖）：id/name/content/steps/focus/quality/source/effects/desc，
// 另有 training/mobile/qualityLabel/qualityMult/sourceType/facility/utility/stepsLabel。
import { clamp, rng, weightedPick, pick, STAT_KEYS } from '../core/util.js';
import { addRes, log } from '../core/state.js';
import { facilityLevel, FACILITY_NAMES, boardSpec } from './base.js';
import { softCapFor, XP_PER_POINT } from './training.js';
import { cardExpMods } from './trait_effects.js';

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

export function qualityById(id) { return QUALITIES.find(q => q.id === id) || QUALITIES[0]; }
export function qualityIndex(id) { const i = QUALITY_INDEX[id]; return Number.isFinite(i) ? i : 0; }
export function qualityWeightOf(id) { return qualityById(id).mult; }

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
// 队伍整体训练重点 state.teamFocus（1—3 项，影响卡池权重与品质）
// ============================================================
export const TEAM_FOCUS_MAX = 3;

function validStatList(list) {
  return [...new Set((Array.isArray(list) ? list : [list]).filter(k => STAT_KEYS.includes(k)))].slice(0, TEAM_FOCUS_MAX);
}

// 惰性初始化：旧存档没有 teamFocus 时，从在役机师训练倾向统计出最常练的 1—2 项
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
    for (const k of (Array.isArray(p.focus) ? p.focus : [])) if (STAT_KEYS.includes(k)) count[k] = (count[k] || 0) + 1;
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
// 卡模板
//   卡是“选择后推进 steps 天的日程卡”，effects 对移动卡是「每天」的收益，
//   对 steps=0 的特殊卡是「使用一次」的收益。
//   字段：id/name/content/desc/steps/focus/kind/training/facility/minLevel/weight/effects
//         utility（不移动特殊卡的行为）、dynamicFocus（按队伍重点动态生成）
// ============================================================
export const CARD_KINDS = Object.freeze({ training: '训练', utility: '生活/指令', special: '特殊指令' });

function trainingCard(id, name, content, steps, focus, facility, minLevel, weight, effects, desc) {
  return { id, name, content, desc, kind: 'training', training: true, steps, focus, facility, minLevel, weight, effects };
}

export const CARD_TEMPLATES = Object.freeze([
  // -------------------- 训练卡（≥20 种；steps 1—5 天） --------------------
  trainingCard('marksman', '精准射击课程', '射击训练 · 精度', 3, ['ACC'], 'training', 1, 14,
    { stats: { ACC: 0.010 }, fatigue: 0.8, stress: 0.2 }, '移动靶与弹道修正训练，稳步提高射击精度。'),
  trainingCard('evasive', '机动规避训练', '机动训练 · 回避', 4, ['MOB'], 'training', 1, 14,
    { stats: { MOB: 0.010 }, fatigue: 1.0 }, '低空变向与紧急闪避，磨炼机师的机动本能。'),
  trainingCard('cqb_basic', '白兵基础', '近战训练 · 火力', 2, ['PWR'], 'training', 1, 11,
    { stats: { PWR: 0.012 }, fatigue: 1.1 }, '近距离白兵战的基础动作定型。'),
  trainingCard('heavy_fire', '重火力压制', '火力训练 · 持续压制', 4, ['PWR'], 'training', 2, 11,
    { stats: { PWR: 0.010 }, fatigue: 1.2, res: { CR: -10 } }, '重武器连射与火力分配，训练持续压制能力。'),
  trainingCard('melee_drill', '近战格斗特训', '近战训练 · 格斗', 3, ['PWR', 'MOB'], 'training', 2, 9,
    { stats: { PWR: 0.006, MOB: 0.006 }, fatigue: 1.3 }, '近身接战与斩击时机，高风险高消耗。'),
  trainingCard('formation', '阵型协同训练', '战术训练 · 阵型', 5, ['CMD', 'EXE'], 'training', 2, 10,
    { stats: { CMD: 0.006, EXE: 0.005 }, fatigue: 0.6 }, '编队阵型与协同动作，指挥链磨合。'),
  trainingCard('range_train', '射程测算训练', '射击训练 · 射程', 3, ['RNG'], 'training', 2, 10,
    { stats: { RNG: 0.010 }, fatigue: 0.6 }, '距离判定与提前量计算，提升有效射程。'),
  trainingCard('accuracy_snap', '速射反应训练', '射击训练 · 反应', 1, ['ACC'], 'training', 2, 9,
    { stats: { ACC: 0.016 }, fatigue: 1.2 }, '短时间高强度速射，追求反应速度。'),
  trainingCard('marksman_long', '远程精度特训', '射击训练 · 狙击', 5, ['ACC'], 'training', 4, 6,
    { stats: { ACC: 0.009 }, fatigue: 0.9, exp: 0.2 }, '长距离精密射击的专项强化课程。'),
  trainingCard('sim_basic', '模拟器基础课程', '模拟训练 · 基础', 2, ['ACC', 'CMD'], 'simulator', 1, 12,
    { stats: { ACC: 0.006, CMD: 0.005 }, fatigue: 0.3 }, '虚拟战场熟悉流程，安全高效。'),
  trainingCard('sim_intense', '模拟器高强度对抗', '模拟训练 · 对抗', 4, ['ACC', 'MOB'], 'simulator', 2, 8,
    { stats: { ACC: 0.007, MOB: 0.007 }, fatigue: 1.4, stress: 0.3 }, '连续高烈度模拟对抗，成长快压力也高。'),
  trainingCard('sim_team', '模拟器编队对抗', '模拟训练 · 编队', 3, ['CMD', 'SNS'], 'simulator', 3, 8,
    { stats: { CMD: 0.008, SNS: 0.006 }, fatigue: 1.0 }, '多机编队模拟对抗，检验指挥与索敌。'),
  trainingCard('livefire', '实弹射击训练', '实机训练 · 实弹', 4, ['ACC', 'RNG'], 'training', 3, 7,
    { stats: { ACC: 0.008, RNG: 0.006 }, fatigue: 1.5, res: { PART: -1 } }, '真机实弹，消耗备件但收益直接。'),
  trainingCard('exec_drill', '执行力强化', '指挥训练 · 执行', 3, ['EXE'], 'command', 1, 10,
    { stats: { EXE: 0.010 }, fatigue: 0.8 }, '命令传达与执行流程的强化演练。'),
  trainingCard('command_drill', '指挥协同演练', '指挥训练 · 协同', 4, ['CMD'], 'command', 1, 11,
    { stats: { CMD: 0.010 }, fatigue: 0.8, res: { CR: -15 } }, '多席位协同与战场指挥流程训练。'),
  trainingCard('recon', '索敌侦察训练', '索敌训练 · 侦察', 3, ['SNS'], 'command', 2, 9,
    { stats: { SNS: 0.010 }, fatigue: 0.7, data: 0.5 }, '雷达与目视索敌流程训练，积累战场数据。'),
  trainingCard('tactics_study', '战术研习', '战术训练 · 推演', 3, ['CMD', 'EXE'], 'simulator', 2, 8,
    { stats: { CMD: 0.007, EXE: 0.006 }, fatigue: 0.5 }, '兵棋推演与战例研讨，提升指挥判断。'),
  trainingCard('joint_drill', '联合演习科目', '联合训练 · 协同', 5, ['CMD', 'SNS', 'ACC'], 'command', 3, 6,
    { stats: { CMD: 0.005, SNS: 0.004, ACC: 0.003 }, fatigue: 1.2, exp: 0.2 }, '与盟军联合演习科目，全面提升。'),
  trainingCard('joint_observe', '联合演习观察', '联合训练 · 观摩', 3, ['CMD', 'SNS'], 'command', 2, 7,
    { stats: { CMD: 0.006, SNS: 0.005 }, fatigue: 0.8, exp: 0.3 }, '观摩友军联合演习，积累多国协同经验。'),
  trainingCard('stamina', '体能强化', '体能训练 · 耐力', 5, ['MOB', 'EXE'], 'barracks', 1, 9,
    { stats: { MOB: 0.005, EXE: 0.005 }, fatigue: 1.8 }, '耐力与爆发训练，为长时间作战打底。'),
  trainingCard('maintenance_drill', '整备实操', '机务训练 · 维修', 2, ['PWR'], 'hangar', 1, 8,
    { stats: { PWR: 0.008 }, fatigue: 0.9, repair: 1.5 }, '机师亲手参与整备，熟悉机体结构并修复损伤。'),
  trainingCard('refit_practice', '改装工坊实训', '机务训练 · 改装', 3, ['RNG', 'PWR'], 'repair', 1, 8,
    { stats: { RNG: 0.007, PWR: 0.004 }, fatigue: 0.8, res: { PART: -1 } }, '在改装工坊学习武器与装甲调校。'),
  trainingCard('medical_drill', '卫生救护训练', '医疗训练 · 救护', 2, ['EXE'], 'medical', 1, 7,
    { stats: { EXE: 0.008 }, fatigue: 0.5, heal: 0.1 }, '战场救护与伤员后送训练，兼顾康复知识。'),
  trainingCard('rnd_study', '研发数据研习', '研发训练 · 数据', 3, ['SNS'], 'rnd', 1, 8,
    { stats: { SNS: 0.007 }, fatigue: 0.4, data: 1.5 }, '把捕获数据转化为可用的战术与装备知识。'),
  trainingCard('veteran_talk', '老兵传帮带', '经验传授 · 全属性', 2, ['CMD', 'ACC'], 'command', 1, 9,
    { stats: { CMD: 0.005, ACC: 0.004 }, stress: -0.5 }, '老兵带新人的经验传授，全属性小幅成长。'),
  {
    id: 'team_focus', name: '队伍重点强化', content: '训练 · 队伍重点', kind: 'training', training: true,
    steps: 4, focus: [], facility: null, minLevel: 1, weight: 14, dynamicFocus: true,
    effects: { stats: { ACC: 0.010 }, fatigue: 0.8, stress: 0.2 },
    desc: '围绕本队训练重点编排的强化课程（按队伍重点动态生成属性）。'
  },

  // -------------------- 非训练 1 天卡（steps=1） --------------------
  {
    id: 'study', name: '学习会', content: '学习 · 经验', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'rnd', minLevel: 1, weight: 9,
    effects: { exp: 1.5, stress: 0.8 }, desc: '组织集体学习，积累经验但略增压力。'
  },
  {
    id: 'career_talk', name: '进路相谈', content: '生活 · 进路', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'command', minLevel: 1, weight: 8,
    effects: { stress: -8, fatigue: -3 }, desc: '与机师逐一谈话，缓解心理压力。'
  },
  {
    id: 'mess_hall', name: '食事会', content: '生活 · 食事', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'barracks', minLevel: 1, weight: 9,
    effects: { fatigue: -6, stress: -7, res: { CR: -30 } }, desc: '改善伙食的聚餐，恢复疲劳与士气。'
  },
  {
    id: 'rest', name: '休整', content: '生活 · 休整', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'barracks', minLevel: 1, weight: 10,
    effects: { fatigue: -12, stress: -5 }, desc: '轮换休整，恢复疲劳与压力，不产生训练成长。'
  },
  {
    id: 'logistics', name: '后勤支援', content: '后勤 · 补给', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'supply', minLevel: 1, weight: 9,
    effects: { res: { SUP: 12, PART: 2 } }, desc: '协调后勤与补给调度，补充物资与备件。'
  },
  {
    id: 'diplomacy', name: '外交交涉', content: '外交 · 政治', kind: 'utility', training: false, steps: 1,
    focus: [], facility: 'command', minLevel: 2, weight: 7,
    effects: { res: { POL: 1, REP: 1 } }, desc: '与友军/军部交涉，积累政治资本与声望。'
  },
  {
    id: 'scout', name: '斥候侦察', content: '侦察 · 索敌', kind: 'utility', training: false, steps: 1,
    focus: ['SNS'], facility: 'command', minLevel: 2, weight: 7,
    effects: { data: 2, exp: 0.5 }, desc: '派出斥候侦察敌情，获得情报数据。'
  },

  // -------------------- 不移动特殊卡（steps=0，使用即触发效果） --------------------
  {
    id: 'practice_order', name: '练习指示', content: '指令 · 训练重点', kind: 'special', training: false, steps: 0,
    focus: [], facility: 'command', minLevel: 1, weight: 6, utility: 'focus',
    effects: {}, desc: '向全队下达练习指示：把队伍训练重点切换为本卡标注的属性。'
  },
  {
    id: 'schedule_shift', name: '日程重排', content: '指令 · 重抽手牌', kind: 'special', training: false, steps: 0,
    focus: [], facility: 'command', minLevel: 2, weight: 5, utility: 'redraw',
    effects: {}, desc: '重新安排本周日程：弃掉当前手牌并重新抽满。'
  },
  {
    id: 'joint_request', name: '联合演习申请', content: '指令 · 联合演习', kind: 'special', training: false, steps: 0,
    focus: [], facility: 'command', minLevel: 3, weight: 5, utility: 'joint',
    effects: { exp: 2, stats: { CMD: 0.02, ACC: 0.01 }, fatigue: 4, res: { POL: 1 } },
    desc: '申请与盟军联合演习，全队获得经验，并额外获得一张训练卡。'
  },
  {
    id: 'salvage_request', name: 'BETA 残骸回收申请', content: '指令 · 残骸回收', kind: 'special', training: false, steps: 0,
    focus: [], facility: 'hangar', minLevel: 2, weight: 5, utility: 'salvage',
    effects: { res: { PART: 12, GE: 1 }, data: 3 }, desc: '申请回收 BETA 残骸，补充备件与 G 元素。'
  },
  {
    id: 'scout_request', name: '新生 Scout', content: '指令 · 招募侦察', kind: 'special', training: false, steps: 0,
    focus: [], facility: 'command', minLevel: 2, weight: 4, utility: 'scout',
    effects: { res: { REP: 1, POL: 1 }, data: 2 }, desc: '派出侦察分队接触潜在新兵，积累声望与情报。'
  }
]);

const TEMPLATE_MAP = new Map(CARD_TEMPLATES.map(t => [t.id, t]));

export function cardTemplateById(id) { return TEMPLATE_MAP.get(id) || null; }

// ============================================================
// 基础工具
// ============================================================
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
function round3(x) { return Math.round(x * 1000) / 1000; }

// 每日训练收益的全局刻度：卡面 effects 按「每天」结算，这里统一放大到与旧周训练量级相当
// （数值调参入口：0 会关闭训练成长；改这个系数即整体调整荣冠模式成长速度）
export const CARD_DAILY_SCALE = 2.2;

const STAT_LABEL = { ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行' };
export function statLabel(k) { return STAT_LABEL[k] || k; }

// 卡效果缩放：品质只放大成长类收益（属性/经验/康复/维修/数据），
// 疲劳/压力/资源消耗不随品质膨胀（便于数值平衡）。
function scaleCardEffects(effects, mult) {
  const eff = effects || {};
  const out = {};
  const m = num(mult) || 1;
  if (eff.stats) {
    out.stats = {};
    for (const [k, v] of Object.entries(eff.stats)) out.stats[k] = round3(num(v) * m);
  }
  for (const k of ['fatigue', 'stress', 'res', 'injury', 'efficiency', 'card', 'utility']) {
    if (eff[k] !== undefined) out[k] = eff[k];
  }
  for (const k of ['data', 'exp', 'heal', 'repair']) {
    if (eff[k] !== undefined) out[k] = round3(num(eff[k]) * m);
  }
  return out;
}

function cloneEffects(effects) {
  if (!effects || typeof effects !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(effects)) {
    if (v && typeof v === 'object') out[k] = { ...v };
    else out[k] = v;
  }
  return out;
}

// 卡的总收益（每日效果 × 天数；用于 UI “预计总收益”）
export function cardTotalEffects(card) {
  if (!card || !card.effects) return {};
  const steps = Math.max(1, num(card.steps));
  const eff = card.effects;
  const out = cloneEffects(eff);
  if (eff.stats) {
    out.stats = {};
    for (const [k, v] of Object.entries(eff.stats)) out.stats[k] = round3(num(v) * steps);
  }
  for (const k of ['fatigue', 'stress', 'data', 'exp', 'heal', 'repair']) {
    if (eff[k] !== undefined) out[k] = round3(num(eff[k]) * steps);
  }
  return out;
}

// ============================================================
// 机师目标 / XP 累积器（复用 training.js 的 trainXp / softCapFor / XP_PER_POINT）
// ============================================================
export function trainablePilots(state) {
  return (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired'
    && p.status !== 'injured' && !(num(p.injuryWeeks) > 0));
}

function allLivingPilots(state) {
  return (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired');
}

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
  const per = num(XP_PER_POINT) > 0 ? num(XP_PER_POINT) : 9;
  const cap = typeof softCapFor === 'function' ? Number(softCapFor(pilot, stat)) : 20;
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

// 统一效果结算（训练卡每日 / 格子落点 / 特殊卡共用）
// opts.xpMult：只放大“属性/经验”（黄格训练效率）；opts.mult：整体倍率；opts.targets：默认全队可训练机师
export function applyEffectsPack(state, effects, opts = {}) {
  const mult = num(opts.mult) || 1;
  const xpMult = (opts.xpMult === undefined ? 1 : num(opts.xpMult)) || 1;
  const eff = effects || {};
  const report = { gains: [], fatigue: 0, stress: 0, res: {}, data: 0, heal: 0, repair: 0, exp: 0, injury: 0, messages: [] };
  const healthy = Array.isArray(opts.targets) ? opts.targets : trainablePilots(state);
  const living = Array.isArray(opts.targets) ? opts.targets : allLivingPilots(state);
  let traitCardMult = 1;
  try { traitCardMult = Number(cardExpMods(healthy).cardXpMult) || 1; } catch (e) { traitCardMult = 1; }

  if (eff.stats) {
    for (const [stat, val] of Object.entries(eff.stats)) {
      if (!STAT_KEYS.includes(stat)) continue;
      const amount = num(val) * mult * xpMult * traitCardMult;
      for (const p of healthy) {
        const gained = grantStatXp(state, p, stat, amount);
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
    if (v) { applyDataGain(state, v); report.data += v; }
  }
  if (eff.exp) {
    const v = round3(num(eff.exp) * mult * xpMult);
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
      report.repair += v;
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
    const v = Math.max(0, Math.round(num(eff.injury) * mult));
    for (let i = 0; i < v && victims.length; i++) {
      const idx = Math.floor(rng(state) * victims.length);
      const p = victims.splice(idx, 1)[0];
      p.wasCadet = p.status === 'cadet';
      p.status = 'injured';
      p.injuryWeeks = Math.max(num(p.injuryWeeks), 2);
      if (p.mechId) {
        const u = (state.units || []).find(x => x && x.id === p.mechId);
        if (u && u.pilotId === p.id) u.pilotId = null;
        p.mechId = null;
        p.seat = null;
      }
      report.injury++;
      log(state, `训练事故：${p.name} 受伤（${Math.ceil(p.injuryWeeks)} 周）。`, 'injury');
    }
  }
  return report;
}

// ============================================================
// 卡池 / 抽卡
// ============================================================
// 卡池：设施等级不足的模板不进池；opts.kind 过滤训练/生活/特殊
export function cardPool(state, opts = {}) {
  const kind = opts.kind || null;
  return CARD_TEMPLATES.filter(tpl => {
    if (kind && tpl.kind !== kind) return false;
    if (tpl.facility) {
      const lv = facilityLevel(state, tpl.facility);
      if (lv < (Number(tpl.minLevel) || 1)) return false;
    }
    return true;
  });
}

// 卡模板权重：队伍重点匹配 / 设施等级 / 设施偏好
export function cardWeight(state, tpl, opts = {}) {
  let w = Math.max(1, num(tpl.weight) || 10);
  const teamFocus = ensureTeamFocus(state);
  const focusMatch = (tpl.focus || []).filter(k => teamFocus.includes(k)).length;
  w *= 1 + 0.8 * focusMatch;
  if (tpl.facility) {
    const lv = facilityLevel(state, tpl.facility);
    w *= 1 + 0.10 * Math.max(0, lv - (Number(tpl.minLevel) || 1));
    if (opts.biasFacility && tpl.facility === opts.biasFacility) w *= 1.6;
  }
  return w;
}

// 生成一张卡实例（按模板 + 品质）
export function instantiateCard(state, tpl, quality, opts = {}) {
  const q = quality || QUALITIES[0];
  const teamFocus = ensureTeamFocus(state);
  let focus = Array.isArray(tpl.focus) ? tpl.focus.slice() : [];
  let effects = cloneEffects(tpl.effects);
  if (tpl.dynamicFocus) {
    const candidates = teamFocus.length ? teamFocus : STAT_KEYS.slice(0, 2);
    focus = [pick(state, candidates) || 'ACC'];
    const keys = Object.keys(effects.stats || {});
    if (keys.length) {
      const val = effects.stats[keys[0]];
      effects.stats = { [focus[0]]: val };
    }
  }
  const facilityName = tpl.facility ? (FACILITY_NAMES[tpl.facility] || tpl.facility) : '';
  let source;
  if (tpl.dynamicFocus) source = '队伍重点';
  else if (tpl.kind === 'special') source = facilityName ? `基地·${facilityName}` : '基地指令';
  else if (tpl.kind === 'utility') source = facilityName ? `基地·${facilityName}` : '基地';
  else source = facilityName ? `设施·${facilityName}` : '基地';
  const seq = (num(state.cardSeq) || 0) + 1;
  state.cardSeq = seq;
  const steps = clamp(Math.round(num(tpl.steps)), 0, 5);
  // 移动卡的效果是“每天”的量，统一乘 CARD_DAILY_SCALE；不移动特殊卡是一次性效果
  const dailyScale = steps > 0 ? CARD_DAILY_SCALE : 1;
  const scaled = scaleCardEffects(effects, q.mult * dailyScale);
  return {
    id: `tc_${tpl.id}_${num(state.year)}_${num(state.week)}_${seq}`,
    tplId: tpl.id,
    name: tpl.name,
    content: tpl.content || '',
    desc: tpl.desc || '',
    steps,
    stepsLabel: `训练持续时间：${steps} 天`,
    kind: tpl.kind || 'training',
    training: tpl.training === true,
    mobile: steps > 0,
    focus,
    quality: q.id,
    qualityLabel: q.label,
    qualityMult: q.mult,
    qualityColor: q.color,
    source,
    sourceType: tpl.facility ? 'facility' : (tpl.dynamicFocus ? 'focus' : 'event'),
    facility: tpl.facility || null,
    facilityName,
    utility: tpl.utility || null,
    effects: scaled,
    perDay: steps > 0
  };
}

// 抽一张卡（不直接入队；board.drawHand 负责入队）
export function drawCard(state, opts = {}) {
  const pool = cardPool(state, opts);
  if (!pool.length) return null;
  const tpl = weightedPick(state, pool, t => cardWeight(state, t, opts));
  if (!tpl) return null;
  const lvl = tpl.facility ? facilityLevel(state, tpl.facility) : 1;
  const teamFocus = ensureTeamFocus(state);
  const match = (tpl.focus || []).filter(k => teamFocus.includes(k)).length;
  const shift = 0.5 * Math.max(0, lvl - (Number(tpl.minLevel) || 1)) + 0.45 * match + num(opts.qualityShift);
  const quality = rollQuality(state, shift);
  return instantiateCard(state, tpl, quality, opts);
}

// 手牌上限（3—6，指挥设施决定）
export function maxHandSize(state) {
  return boardSpec(state).handSize;
}

// 旧接口兼容别名
export function maxActiveCards(state) { return maxHandSize(state); }

// ============================================================
// 展示
// ============================================================
const RES_LABEL = { CR: '资金', SUP: '物资', GE: 'G元素', FUEL: '燃料', PART: '备件', DATA: '数据', REP: '声望', POL: '政治资本' };

// 把效果对象转成可读行（UI/日志共用；兼容旧签名 describeEffects(effects)）
export function describeEffects(effects, opts = {}) {
  const eff = effects || {};
  const perDay = !!opts.perDay;
  const suffix = perDay ? '/天' : '';
  const lines = [];
  if (eff.stats) {
    for (const [k, v] of Object.entries(eff.stats)) lines.push(`全队 ${statLabel(k)} ${v > 0 ? '+' : ''}${round3(v)}${suffix}`);
  }
  if (eff.fatigue) lines.push(`疲劳 ${eff.fatigue > 0 ? '+' : ''}${round3(eff.fatigue)}${suffix}`);
  if (eff.stress) lines.push(`压力 ${eff.stress > 0 ? '+' : ''}${round3(eff.stress)}${suffix}`);
  if (eff.res) for (const [k, v] of Object.entries(eff.res)) if (v) lines.push(`${RES_LABEL[k] || k} ${v > 0 ? '+' : ''}${v}`);
  if (eff.data) lines.push(`DATA +${round3(eff.data)}${suffix}`);
  if (eff.exp) lines.push(`经验 +${round3(eff.exp)}${suffix}`);
  if (eff.repair) lines.push(`机体修复 +${round3(eff.repair)} HP`);
  if (eff.heal) lines.push(`伤员康复 +${round3(eff.heal)} 周`);
  if (eff.injury) lines.push(`⚠ 受伤风险 ${eff.injury} 人`);
  if (eff.efficiency) lines.push(`下次训练效率 ×${round3(eff.efficiency)}`);
  if (eff.card) lines.push(`抽 ${eff.card} 张训练卡`);
  return lines;
}

// 卡展示摘要（UI 用；纯只读）
export function cardView(card) {
  if (!card) return null;
  const mobile = card.mobile !== false && num(card.steps) > 0;
  const steps = num(card.steps);
  return {
    id: card.id,
    tplId: card.tplId || null,
    name: card.name,
    content: card.content || '',
    desc: card.desc || '',
    steps,
    stepsLabel: `训练持续时间：${steps} 天`,
    focus: Array.isArray(card.focus) ? card.focus.slice() : [],
    focusLabels: (Array.isArray(card.focus) ? card.focus : []).map(statLabel),
    kind: card.kind || 'training',
    kindLabel: CARD_KINDS[card.kind] || '训练',
    training: !!card.training,
    mobile,
    utility: card.utility || null,
    quality: card.quality,
    qualityLabel: card.qualityLabel,
    qualityMult: card.qualityMult,
    qualityColor: card.qualityColor,
    source: card.source,
    sourceType: card.sourceType || null,
    facility: card.facility || null,
    facilityName: card.facilityName || '',
    effects: card.effects || {},
    effectLines: describeEffects(card.effects || {}, { perDay: mobile }),
    totalEffects: mobile && steps > 1 ? cardTotalEffects(card) : null,
    totalLines: mobile && steps > 1 ? describeEffects(cardTotalEffects(card)) : null
  };
}

export const CARD_SOURCES = Object.freeze(['设施', '队伍重点', '事件', '基地']);

