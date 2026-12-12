// 周训练盘（Weekly Training Board）—— 纯逻辑，不碰 DOM
// 依据：docs/SYSTEMS_V3.md §2（周训练盘）、§2.2（流程）、§2.3（格子类型）、§2.4（设施联动）
//
// 每周生成 6—8 个训练格（白/蓝/紫/金 品质），玩家选 1 格，效果立即应用或抽训练卡；
// 未选格直接推进时自动执行普通训练格；周结算顺序：训练卡成长 → 疲劳/压力 → 设施/经济 → 事件。
// 设施等级决定格子池（解锁类型）与品质；队伍整体训练重点 state.teamFocus（1—3 项）影响卡池/品质。
//
// 状态惰性初始化（不改 core/state.js）：
//   state.board = { year, week, tiles, selected, cards, teamFocus, history, autoTile, lastTicked }
//   state.teamFocus = ['ACC', 'MOB']            // 队伍整体训练重点 1—3 项
//   state.trainingCards —— 兼容别名，始终与 state.board.cards 同引用
//
// 主要 API：
//   generateBoard(state)   生成当周训练盘（并保留跨周的训练卡）
//   ensureBoard(state)     惰性保证当前周训练盘存在（旧存档无 board 时自动生成）
//   selectTile(state, id)  选择 1 格并立即结算
//   tickBoard(state)       周结算（未选则自动普通格；训练卡成长/递减/到期；写 history）
//   boardSummary(state)    UI 只读摘要
//   boardFacilityBonus(state) / boardSpec(state)  基地页“训练盘加成/解锁”数据（见 base.js）
import { clamp, rng, weightedPick, STAT_KEYS } from '../core/util.js';
import { addRes, log } from '../core/state.js';
import {
  facilityLevel, FACILITY_BOARD_LINK, FACILITY_NAMES,
  boardSpec, boardFacilityBonus, facilityBoardBonus,
  BOARD_GROWTH_SCALE
} from './base.js';
import {
  QUALITIES, qualityById, qualityIndex, qualityWeightOf, rollQuality,
  ensureTeamFocus, setTeamFocus, TEAM_FOCUS_MAX,
  activeCards, maxActiveCards, drawTrainingCard, addTrainingCard, tickTrainingCards,
  applyEffectsPack, cardView, CARD_CHANNELS
} from './training_cards.js';

// 训练盘/训练卡公共导出（Lead 可从 board.js 统一取）
export {
  QUALITIES, qualityById, qualityIndex,
  ensureTeamFocus, setTeamFocus, TEAM_FOCUS_MAX,
  activeCards, maxActiveCards, drawTrainingCard, addTrainingCard, tickTrainingCards,
  applyEffectsPack, cardView, CARD_CHANNELS,
  boardSpec, boardFacilityBonus, facilityBoardBonus
};

// ============================================================
// 参数（数值调参入口；成长统一乘 base.js 的 BOARD_GROWTH_SCALE）
// ============================================================
export const BOARD_TUNING = Object.freeze({
  tileCountMin: 6,
  tileCountMax: 8,
  guaranteeNormalTile: true,
  historyLimit: 16,
  tileFacilityLevelBonus: 0.10, // 设施每高 1 级，该类型格子权重 +10%
  focusWeightBonus: 0.35,       // 队伍重点与格子属性重合 1 项 → 权重 +35%
  focusQualityBonus: 0.35       // 队伍重点与格子属性重合 1 项 → 品质偏移 +0.35
});

// ============================================================
// 格子类型（20 种，覆盖 §2.3 全部类型；每类 1—2 个变体）
// effects 字段：stats(分数属性点) / fatigue / stress / res / data / exp / repair / heal / injury / card
// ============================================================
export const TILE_TYPES = Object.freeze([
  {
    id: 'train', name: '普通训练', icon: '訓', facility: 'training', minLevel: 1, weight: 24, normal: true,
    variants: [
      { id: 'basic_marks', name: '基础射击演练', desc: '全队基础射击与队形训练，稳定积累。', weight: 1, effects: { stats: { ACC: 0.018, MOB: 0.008 }, fatigue: 2 } },
      { id: 'physical', name: '体能强化', desc: '耐力与爆发训练，为长时间作战打底。', weight: 1, effects: { stats: { MOB: 0.016, EXE: 0.008 }, fatigue: 3 } },
      { id: 'cQC_basic', name: '白兵基础', desc: '近距离白兵战的基础动作定型。', weight: 0.8, effects: { stats: { PWR: 0.014, CMD: 0.006 }, fatigue: 2 } }
    ]
  },
  {
    id: 'special', name: '专项特训', icon: '特', facility: 'training', minLevel: 2, weight: 17,
    variants: [
      { id: 'acc_camp', name: '精度强化班', desc: '针对个人短板的强化课程，附带训练卡。', weight: 1, qualityBias: 0.2, effects: { stats: { ACC: 0.045 }, fatigue: 4, res: { CR: -60 }, card: 1 } },
      { id: 'mob_camp', name: '机动特训班', desc: '高强度机动课程，附带训练卡。', weight: 1, qualityBias: 0.2, effects: { stats: { MOB: 0.045 }, fatigue: 5, card: 1 } },
      { id: 'pwr_camp', name: '火力特训班', desc: '重火力操作与弹药管理课程，附带训练卡。', weight: 0.8, qualityBias: 0.2, effects: { stats: { PWR: 0.045 }, fatigue: 5, res: { PART: -2 }, card: 1 } }
    ]
  },
  {
    id: 'simulator', name: '模拟器特训', icon: '模', facility: 'simulator', minLevel: 1, weight: 16,
    variants: [
      { id: 'sim_basic', name: '模拟器基础课程', desc: '虚拟战场熟悉流程，安全高效。', weight: 1, effects: { stats: { ACC: 0.02, CMD: 0.01 }, fatigue: 1, stress: 0.5, exp: 2, card: 1 } },
      { id: 'sim_hard', name: '高强度模拟战', desc: '连续模拟战对抗，成长快压力也高。', weight: 0.9, qualityBias: 0.25, effects: { stats: { ACC: 0.03, MOB: 0.02 }, fatigue: 3, stress: 1.5, exp: 4, card: 1 } }
    ]
  },
  {
    id: 'livefire', name: '实机演习', icon: '演', facility: 'training', minLevel: 3, weight: 12,
    variants: [
      { id: 'live_shot', name: '实机射击演习', desc: '真机实弹，消耗大但收益直接。', weight: 1, effects: { stats: { ACC: 0.03, RNG: 0.02 }, fatigue: 6, res: { PART: -3, FUEL: -5 }, exp: 4, card: 1 } },
      { id: 'live_maneuver', name: '编队机动演习', desc: '大编队机动与协同，检验指挥链。', weight: 0.9, effects: { stats: { MOB: 0.03, CMD: 0.02 }, fatigue: 6, res: { FUEL: -5 }, exp: 4 } }
    ]
  },
  {
    id: 'recovery', name: '恢复/疗养', icon: '休', facility: 'barracks', minLevel: 1, weight: 14,
    variants: [
      { id: 'onsen', name: '温泉疗养', desc: '轮换疗养，大幅恢复疲劳与压力。', weight: 1, effects: { fatigue: -16, stress: -8, res: { CR: -40 } } },
      { id: 'leave', name: '轮换休假', desc: '短期休假，压力清空效果最好。', weight: 1, effects: { fatigue: -12, stress: -10, res: { CR: -20, POL: 1 } } }
    ]
  },
  {
    id: 'medical', name: '医疗', icon: '醫', facility: 'medical', minLevel: 1, weight: 12,
    variants: [
      { id: 'checkup', name: '全员体检', desc: '系统检查与康复指导，加速伤员归队。', weight: 1, effects: { heal: 1, fatigue: -4, res: { CR: -60 } } },
      { id: 'rehab', name: '康复疗程', desc: '针对伤员的集中康复，消耗医疗经费。', weight: 0.9, effects: { heal: 1.5, res: { CR: -100 } } }
    ]
  },
  {
    id: 'event', name: '事件', icon: '事', facility: 'command', minLevel: 1, weight: 10,
    variants: [
      { id: 'supply_mission', name: '临时任务', desc: '临时支援任务，获得资源与声望。', weight: 1, effects: { res: { CR: 120, REP: 1, POL: 1 }, fatigue: 1 } },
      { id: 'inspection', name: '军部视察', desc: '军部视察后的表彰与压力波动。', weight: 0.9, effects: { stress: 1, res: { REP: 2, POL: 2 }, card: 1 } }
    ]
  },
  {
    id: 'research', name: '科研', icon: '研', facility: 'rnd', minLevel: 1, weight: 11,
    variants: [
      { id: 'data_project', name: '数据分析项目', desc: '把训练数据转化为研发进度。', weight: 1, effects: { data: 5, res: { CR: -80 }, exp: 1 } },
      { id: 'reverse', name: '逆向工程', desc: '解析缴获技术，DATA 收益更高。', weight: 0.8, qualityBias: 0.2, effects: { data: 8, res: { CR: -150, PART: -4 }, exp: 2 } }
    ]
  },
  {
    id: 'analysis', name: '数据分析', icon: '析', facility: 'rnd', minLevel: 2, weight: 10,
    variants: [
      { id: 'drill_mining', name: '战训数据挖掘', desc: '从训练记录中提取改进点。', weight: 1, effects: { data: 4, stats: { SNS: 0.01 }, exp: 2, fatigue: 1 } },
      { id: 'beta_analysis', name: 'BETA 行为分析', desc: '分析 BETA 行动模式，提升索敌。', weight: 0.9, effects: { data: 6, stats: { SNS: 0.015 }, exp: 2 } }
    ]
  },
  {
    id: 'economy', name: '经济/拨款', icon: '資', facility: 'supply', minLevel: 1, weight: 9,
    variants: [
      { id: 'extra_budget', name: '追加拨款申请', desc: '争取到一笔追加军费，略微消耗声望。', weight: 1, effects: { res: { CR: 280, REP: -1 }, fatigue: 1 } },
      { id: 'tender', name: '军需招标', desc: '压低采购价，需要政治资本运作。', weight: 0.9, effects: { res: { CR: 180, POL: -1 } } }
    ]
  },
  {
    id: 'supply', name: '补给', icon: '補', facility: 'supply', minLevel: 1, weight: 11,
    variants: [
      { id: 'convoy', name: '补给列车到着', desc: '大批物资抵达，缓解后勤压力。', weight: 1, effects: { res: { SUP: 45, FUEL: 25, PART: 8 } } },
      { id: 'special_order', name: '特需物资调配', desc: '优先调配备件，花费少量资金。', weight: 0.9, effects: { res: { SUP: 25, PART: 12, CR: -60 } } }
    ]
  },
  {
    id: 'hangar', name: '机库整备', icon: '庫', facility: 'hangar', minLevel: 1, weight: 12,
    variants: [
      { id: 'full_check', name: '机库全面整备', desc: '所有机体检修一遍，修复 HP。', weight: 1, effects: { repair: 14, res: { PART: -3 } } },
      { id: 'preflight', name: '出击前检查', desc: '快速检修，消耗少量备件。', weight: 1, effects: { repair: 8, res: { PART: -1, CR: -40 } } }
    ]
  },
  {
    id: 'refit', name: '改装工坊', icon: '改', facility: 'repair', minLevel: 1, weight: 10,
    variants: [
      { id: 'weapon_tune', name: '武器调校', desc: '调校武器与瞄具，小幅提升属性。', weight: 1, effects: { stats: { RNG: 0.02, PWR: 0.015 }, res: { CR: -100, PART: -3 }, fatigue: 2 } },
      { id: 'armor_trial', name: '装甲强化试作', desc: '试装强化装甲，顺便修复机体。', weight: 0.9, effects: { repair: 10, stats: { PWR: 0.01 }, res: { PART: -5 } } }
    ]
  },
  {
    id: 'intel', name: '情报', icon: '情', facility: 'command', minLevel: 2, weight: 9,
    variants: [
      { id: 'enemy_review', name: '敌情研判', desc: '分析敌军动向，提升索敌与经验。', weight: 1, effects: { exp: 4, data: 3, stats: { SNS: 0.012 }, fatigue: 1 } },
      { id: 'signal_intel', name: '窃听情报', desc: '截获敌方通讯，获得政治资本。', weight: 0.9, effects: { res: { POL: 1 }, data: 2, exp: 3, fatigue: 1 } }
    ]
  },
  {
    id: 'diplomacy', name: '外交', icon: '交', facility: 'command', minLevel: 2, weight: 8,
    variants: [
      { id: 'alliance', name: '同盟协商', desc: '与盟国协调立场，提升声望与政治资本。', weight: 1, effects: { res: { POL: 4, REP: 2 }, fatigue: 1 } },
      { id: 'tech_exchange', name: '技术交流', desc: '与盟国交换技术资料，获得 DATA。', weight: 0.9, effects: { res: { POL: 2 }, data: 6, exp: 1 } }
    ]
  },
  {
    id: 'tactics', name: '战术研习', icon: '戰', facility: 'simulator', minLevel: 2, weight: 11,
    variants: [
      { id: 'sand_table', name: '战术推演研讨', desc: '兵棋推演与战术研讨，附带训练卡。', weight: 1, qualityBias: 0.15, effects: { stats: { CMD: 0.03, SNS: 0.015 }, exp: 3, fatigue: 2, card: 1 } },
      { id: 'after_action', name: '战例复盘', desc: '复盘历次作战，提炼指挥经验。', weight: 0.9, effects: { stats: { CMD: 0.025, ACC: 0.01 }, exp: 3, card: 1 } }
    ]
  },
  {
    id: 'morale', name: '士气/宣传', icon: '宣', facility: 'command', minLevel: 1, weight: 10,
    variants: [
      { id: 'propaganda', name: '部队宣传片', desc: '拍摄宣传素材，稳定士气并提升声望。', weight: 1, effects: { stress: -8, res: { POL: 2, REP: 1 } } },
      { id: 'comfort', name: '慰问演出', desc: '文艺慰问，疲劳与压力一起下降。', weight: 0.9, effects: { stress: -10, fatigue: -6, res: { POL: 1 } } }
    ]
  },
  {
    id: 'risky', name: '危险高收益', icon: '險', facility: 'command', minLevel: 3, weight: 5,
    variants: [
      { id: 'extreme_drill', name: '极限强度特训', desc: '高风险高强度特训，有人受伤的风险。', weight: 1, qualityBias: 0.5, effects: { stats: { ACC: 0.06, MOB: 0.04 }, fatigue: 14, stress: 4, injury: 1, res: { CR: 100 } } },
      { id: 'live_ammo', name: '实弹极限演习', desc: '实弹条件下的极限演习，收益与风险并存。', weight: 0.8, qualityBias: 0.5, effects: { stats: { PWR: 0.06, RNG: 0.04 }, fatigue: 15, res: { PART: -5, CR: 150 }, injury: 1, exp: 6 } }
    ]
  },
  {
    id: 'salvage', name: 'BETA 残骸回收', icon: '骸', facility: 'hangar', minLevel: 2, weight: 8,
    variants: [
      { id: 'recovery_team', name: '残骸回收作业', desc: '回收战场残骸，补充备件与 G 元素。', weight: 1, effects: { res: { PART: 20, GE: 1 }, data: 5, fatigue: 4, repair: 8 } },
      { id: 'wreck_analysis', name: '残骸技术分析', desc: '分析残骸结构，获得研究与资金支持。', weight: 0.9, effects: { data: 8, res: { GE: 1, CR: 60 }, fatigue: 3 } }
    ]
  },
  {
    id: 'joint', name: '联合演习', icon: '聯', facility: 'command', minLevel: 3, weight: 7,
    variants: [
      { id: 'multinational', name: '多国联合演习', desc: '与盟军联合演习，全面提升并附带训练卡。', weight: 1, qualityBias: 0.4, effects: { stats: { CMD: 0.03, ACC: 0.02, MOB: 0.01 }, exp: 5, fatigue: 5, res: { REP: 3, POL: 2 }, card: 1 } },
      { id: 'cross_service', name: '跨军种协同', desc: '跨军种协同训练，指挥与索敌提升明显。', weight: 0.9, qualityBias: 0.4, effects: { stats: { CMD: 0.04, SNS: 0.02 }, exp: 5, fatigue: 4, res: { POL: 3 }, card: 1 } }
    ]
  }
]);

const TILE_TYPE_MAP = new Map(TILE_TYPES.map(t => [t.id, t]));

export function tileTypeById(id) {
  return TILE_TYPE_MAP.get(id) || null;
}

function typeNameOf(id) {
  const t = TILE_TYPE_MAP.get(id);
  return t ? t.name : String(id || '');
}

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
function round3(x) { return Math.round(x * 1000) / 1000; }

// 当前设施等级下已解锁的格子类型 id（测试/基地页可用）
export function unlockedTileTypes(state) {
  const out = [];
  for (const type of TILE_TYPES) {
    if (facilityLevel(state, type.facility) >= type.minLevel) out.push(type.id);
  }
  return out;
}

// 格子池：类型 × 变体（按设施等级过滤）
function tilePool(state) {
  const out = [];
  for (const type of TILE_TYPES) {
    const lv = facilityLevel(state, type.facility);
    if (lv < type.minLevel) continue;
    for (const variant of type.variants) {
      out.push({ type, variant, key: `${type.id}:${variant.id}`, lv });
    }
  }
  return out;
}

function entryStats(entry) {
  return entry && entry.variant && entry.variant.effects && entry.variant.effects.stats
    ? Object.keys(entry.variant.effects.stats) : [];
}

function tileWeight(state, entry) {
  const type = entry.type;
  const lv = facilityLevel(state, type.facility);
  let w = Math.max(1, num(type.weight)) * Math.max(0.1, num(entry.variant.weight) || 1);
  w *= 1 + BOARD_TUNING.tileFacilityLevelBonus * Math.max(0, lv - type.minLevel);
  const focus = ensureTeamFocus(state);
  const match = entryStats(entry).filter(k => focus.includes(k)).length;
  w *= 1 + BOARD_TUNING.focusWeightBonus * match;
  return w;
}

// 品质偏移：设施等级 + 队伍重点匹配 + 变体偏好
function qualityShiftForEntry(state, entry) {
  const lv = facilityLevel(state, entry.type.facility);
  const shift = 0.55 * Math.max(0, lv - entry.type.minLevel);
  const focus = ensureTeamFocus(state);
  const match = entryStats(entry).filter(k => focus.includes(k)).length;
  return shift + BOARD_TUNING.focusQualityBonus * match + (num(entry.variant.qualityBias) || 0);
}

// 品质倍率缩放：属性成长吃品质×全局成长倍率；资源/数据/修复/康复吃品质；疲劳/压力不缩放（保持平衡可读）
function scaleTileEffects(effects, qualityMult) {
  const eff = effects || {};
  const out = {};
  const growth = qualityMult * (num(BOARD_GROWTH_SCALE) || 1);
  if (eff.stats) {
    out.stats = {};
    for (const [k, v] of Object.entries(eff.stats)) out.stats[k] = round3(num(v) * growth);
  }
  if (eff.fatigue !== undefined) out.fatigue = num(eff.fatigue);
  if (eff.stress !== undefined) out.stress = num(eff.stress);
  if (eff.res) {
    out.res = {};
    for (const [k, v] of Object.entries(eff.res)) out.res[k] = Math.round(num(v) * qualityMult);
  }
  if (eff.data !== undefined) out.data = Math.round(num(eff.data) * qualityMult);
  if (eff.exp !== undefined) out.exp = round3(num(eff.exp) * qualityMult);
  if (eff.repair !== undefined) out.repair = Math.round(num(eff.repair) * qualityMult);
  if (eff.heal !== undefined) out.heal = round3(num(eff.heal) * qualityMult);
  if (eff.injury !== undefined) out.injury = Math.max(0, Math.round(num(eff.injury)));
  if (eff.card !== undefined) out.card = Math.max(0, Math.round(num(eff.card)));
  return out;
}

function makeTile(state, entry, index) {
  const quality = rollQuality(state, qualityShiftForEntry(state, entry));
  const effects = scaleTileEffects(entry.variant.effects, quality.mult);
  const cardCount = Math.max(0, Math.round(num(effects.card)));
  if (!cardCount) delete effects.card;
  return {
    id: `bt_${state.year}_${state.week}_${index}`,
    type: entry.type.id,
    typeName: entry.type.name,
    variant: entry.variant.id,
    title: entry.variant.name,
    desc: entry.variant.desc,
    quality: quality.id,
    qualityLabel: quality.label,
    qualityMult: quality.mult,
    icon: entry.type.icon,
    facility: entry.type.facility,
    facilityName: FACILITY_NAMES[entry.type.facility] || entry.type.facility,
    duration: 0,
    effects,
    card: cardCount ? { count: cardCount, channel: 'facility' } : null
  };
}

// 普通训练格（自动推进时使用）
function normalTileOf(board) {
  if (!board || !Array.isArray(board.tiles)) return null;
  return board.tiles.find(t => t && t.type === 'train')
    || board.tiles.find(t => t && t.type === 'recovery')
    || board.tiles[0] || null;
}

// ============================================================
// 生成 / 惰性初始化
// ============================================================
export function ensureBoard(state) {
  if (!state || typeof state !== 'object') return null;
  const b = state.board;
  const stale = !b || !Array.isArray(b.tiles) || !b.tiles.length
    || Number(b.year) !== Number(state.year) || Number(b.week) !== Number(state.week);
  if (stale) return generateBoard(state);
  // 旧存档/被外部改写的字段做归一化
  if (!Array.isArray(b.cards)) b.cards = Array.isArray(state.trainingCards) ? state.trainingCards : [];
  state.trainingCards = b.cards;
  if (!Array.isArray(b.history)) b.history = [];
  const focus = ensureTeamFocus(state);
  b.teamFocus = focus.slice();
  return b;
}

// 生成当周训练盘（保留跨周训练卡与历史；确定性：仅用 state.rng / hash 式 id）
export function generateBoard(state, opts = {}) {
  if (!state || typeof state !== 'object') return null;
  if (!state.rng) state.rng = (Number(state.seed) || 1) >>> 0;
  const prev = state.board && typeof state.board === 'object' ? state.board : {};
  const prevCards = Array.isArray(prev.cards) ? prev.cards : (Array.isArray(state.trainingCards) ? state.trainingCards : []);
  const prevHistory = Array.isArray(prev.history) ? prev.history.slice(-BOARD_TUNING.historyLimit) : [];
  const focus = ensureTeamFocus(state);
  const spec = boardSpec(state);
  const want = clamp(Math.round(num(opts.tiles) || spec.tileCount), BOARD_TUNING.tileCountMin, BOARD_TUNING.tileCountMax);

  const pool = tilePool(state);
  const picked = [];
  const usedKeys = new Set();

  // 1) 保底 1 个普通训练格（保证未选格时也能自动结算普通训练）
  if (BOARD_TUNING.guaranteeNormalTile) {
    const normalPool = pool.filter(e => e.type.normal === true);
    if (normalPool.length) {
      const entry = weightedPick(state, normalPool, e => tileWeight(state, e));
      if (entry) {
        picked.push(entry);
        usedKeys.add(entry.key);
      }
    }
  }

  // 2) 其余格子按权重无放回抽取（池子抽干后允许重复，保证 6—8 格）
  while (picked.length < want) {
    const candidates = pool.filter(e => !usedKeys.has(e.key));
    if (!candidates.length) {
      const entry = weightedPick(state, pool, e => tileWeight(state, e));
      if (!entry) break;
      picked.push(entry);
      continue;
    }
    const entry = weightedPick(state, candidates, e => tileWeight(state, e));
    if (!entry) break;
    picked.push(entry);
    usedKeys.add(entry.key);
  }

  const tiles = picked.map((entry, i) => makeTile(state, entry, i));
  const board = {
    year: Number(state.year) || 0,
    week: Number(state.week) || 0,
    tiles,
    selected: null,
    autoTile: false,
    cards: Array.isArray(prevCards) ? prevCards : [],
    teamFocus: focus.slice(),
    history: prevHistory,
    generatedAt: `W${String(Number(state.week) || 0).padStart(2, '0')}`
  };
  state.board = board;
  state.trainingCards = board.cards;
  return board;
}

// ============================================================
// 格子效果结算
// ============================================================
function applyTile(state, tile) {
  const result = { ok: true, applied: [], card: null, replacedCard: null, messages: [] };
  const report = applyEffectsPack(state, tile.effects || {}, { mult: 1 });
  result.report = report;
  if (report.gains.length) {
    const byStat = {};
    for (const g of report.gains) byStat[g.stat] = (byStat[g.stat] || 0) + g.points;
    result.applied.push(`属性成长：${Object.entries(byStat).map(([k, v]) => `${k}+${v}`).join('、')}`);
  }
  if (report.fatigue) result.applied.push(`全队疲劳 ${report.fatigue > 0 ? '+' : ''}${Math.round(report.fatigue)}`);
  if (report.stress) result.applied.push(`全队压力 ${report.stress > 0 ? '+' : ''}${Math.round(report.stress)}`);
  for (const [k, v] of Object.entries(report.res || {})) {
    if (v) result.applied.push(`${k} ${v > 0 ? '+' : ''}${v}`);
  }
  if (report.data) result.applied.push(`DATA +${report.data}`);
  if (report.heal) result.applied.push(`伤兵康复 +${round3(report.heal)} 周`);
  if (report.repair) result.applied.push(`机体修复 +${report.repair} HP`);
  if (report.exp) result.applied.push(`经验 +${round3(report.exp)}`);
  if (tile.card && tile.card.count > 0) {
    const drawn = drawTrainingCard(state, { channel: tile.card.channel || 'facility', facility: tile.facility });
    if (drawn) {
      const added = addTrainingCard(state, drawn);
      result.card = added.card;
      result.replacedCard = added.replaced || null;
      result.applied.push(`训练卡「${drawn.name}」（${drawn.qualityLabel}·${drawn.durationWeeks} 周）`);
    }
  }
  return result;
}

// 选择 1 格：效果立即应用（资源/成长/事件/抽训练卡）
export function selectTile(state, tileId) {
  const board = ensureBoard(state);
  if (!board) return { ok: false, reason: '训练盘未生成' };
  if (board.selected) {
    if (board.selected === tileId) return { ok: false, reason: '本周已选择该训练格' };
    return { ok: false, reason: '本周已选择训练格，推进一周后会生成新盘', selected: board.selected };
  }
  const tile = board.tiles.find(t => t && t.id === tileId);
  if (!tile) return { ok: false, reason: '找不到该训练格' };
  const applied = applyTile(state, tile);
  board.selected = tile.id;
  board.autoTile = false;
  board.selectedAt = { year: board.year, week: board.week };
  log(state, `本周训练盘：选择「${tile.title}」（${tile.qualityLabel}）${applied.applied.length ? '：' + applied.applied.join('；') : ''}。`, 'train');
  return { ok: true, tile, ...applied };
}

// ============================================================
// 周结算：若未选格自动普通格 → 训练卡成长/递减/到期 → 写入 history
// ============================================================
export function tickBoard(state, opts = {}) {
  const board = ensureBoard(state);
  if (!board) return { ok: false, reason: '训练盘未生成', cards: [] };
  const alreadyTicked = board.lastTicked
    && Number(board.lastTicked.year) === Number(state.year)
    && Number(board.lastTicked.week) === Number(state.week);
  if (alreadyTicked) {
    return { ok: true, already: true, year: Number(state.year), week: Number(state.week), auto: false, tile: null, cards: { cards: [], expired: [] }, messages: [] };
  }
  board.lastTicked = { year: Number(state.year), week: Number(state.week) };
  const messages = [];
  let auto = false;
  let tile = null;
  let tileApplied = null;

  if (!board.selected) {
    const normal = normalTileOf(board);
    if (normal) {
      const applied = applyTile(state, normal);
      board.selected = normal.id;
      board.autoTile = true;
      auto = true;
      tile = normal;
      tileApplied = applied;
      messages.push(`本周未选择训练盘，自动执行「${normal.title}」（${normal.qualityLabel}）。`);
    } else {
      messages.push('本周训练盘没有可用格子。');
    }
  } else {
    tile = board.tiles.find(t => t && t.id === board.selected) || null;
    if (!tile) messages.push('本周选择的训练格已失效。');
  }

  // 训练卡成长 → 疲劳/压力 → 资源（顺序固定；设施/经济/事件由 campaign.advanceWeek 继续）
  const cardReport = tickTrainingCards(state);
  if (cardReport.cards.length) {
    messages.push(`训练卡结算 ${cardReport.cards.length} 张${cardReport.expired.length ? `，完成 ${cardReport.expired.length} 张` : ''}。`);
  }
  board.cards = activeCards(state);
  state.trainingCards = board.cards;

  board.history = Array.isArray(board.history) ? board.history : [];
  board.history.push({
    year: board.year,
    week: board.week,
    tileId: tile ? tile.id : null,
    type: tile ? tile.type : null,
    title: tile ? tile.title : null,
    quality: tile ? tile.quality : null,
    auto,
    cards: cardReport.cards.map(c => c.name).slice(0, 3)
  });
  if (board.history.length > BOARD_TUNING.historyLimit) {
    board.history.splice(0, board.history.length - BOARD_TUNING.historyLimit);
  }

  return {
    ok: true,
    year: Number(state.year),
    week: Number(state.week),
    auto,
    tile: tile ? tileView(tile) : null,
    tileApplied: tileApplied ? { applied: tileApplied.applied, card: tileApplied.card } : null,
    cards: cardReport,
    messages
  };
}

// ============================================================
// UI 只读摘要
// ============================================================
export function tileView(tile) {
  if (!tile) return null;
  return {
    id: tile.id,
    type: tile.type,
    typeName: tile.typeName,
    variant: tile.variant,
    title: tile.title,
    desc: tile.desc,
    quality: tile.quality,
    qualityLabel: tile.qualityLabel,
    qualityMult: tile.qualityMult,
    icon: tile.icon,
    facility: tile.facility,
    facilityName: tile.facilityName,
    effects: tile.effects,
    effectLines: describeEffects(tile.effects),
    card: tile.card,
    selected: false
  };
}

export function describeEffects(effects) {
  const eff = effects || {};
  const lines = [];
  const statName = { ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行' };
  if (eff.stats) {
    for (const [k, v] of Object.entries(eff.stats)) lines.push(`${statName[k] || k} ${v > 0 ? '+' : ''}${round3(v)}`);
  }
  if (eff.fatigue) lines.push(`疲劳 ${eff.fatigue > 0 ? '+' : ''}${Math.round(eff.fatigue)}`);
  if (eff.stress) lines.push(`压力 ${eff.stress > 0 ? '+' : ''}${Math.round(eff.stress)}`);
  if (eff.res) for (const [k, v] of Object.entries(eff.res)) if (v) lines.push(`${k} ${v > 0 ? '+' : ''}${v}`);
  if (eff.data) lines.push(`DATA +${eff.data}`);
  if (eff.exp) lines.push(`经验 +${round3(eff.exp)}`);
  if (eff.repair) lines.push(`修复 +${eff.repair} HP`);
  if (eff.heal) lines.push(`康复 +${round3(eff.heal)} 周`);
  if (eff.injury) lines.push(`⚠ 受伤风险 ${eff.injury} 人`);
  if (eff.card) lines.push('抽 1 张训练卡');
  return lines;
}

export function boardSummary(state) {
  const board = ensureBoard(state);
  if (!board) return null;
  const cards = activeCards(state);
  return {
    year: board.year,
    week: board.week,
    date: `${board.year} 年 W${String(board.week).padStart(2, '0')}`,
    tiles: board.tiles.map(t => ({ ...tileView(t), selected: board.selected === t.id })),
    selected: board.selected,
    selectedTile: board.tiles.map(tileView).find(t => t && t.id === board.selected) || null,
    autoTile: !!board.autoTile,
    cards: cards.map(cardView),
    cardCount: cards.length,
    maxCards: maxActiveCards(state),
    teamFocus: ensureTeamFocus(state).slice(),
    teamFocusCap: TEAM_FOCUS_MAX,
    facility: boardFacilityBonus(state),
    spec: boardSpec(state),
    history: (board.history || []).slice(-6).reverse(),
    qualities: QUALITIES.map(q => ({ id: q.id, label: q.label, name: q.name, color: q.color })),
    canSelect: !board.selected,
    ticked: !!board.lastTicked && Number(board.lastTicked.year) === Number(state.year) && Number(board.lastTicked.week) === Number(state.week)
  };
}

// 训练盘加成的可读文本（基地页/概况页用；不依赖 DOM）
export function boardBonusText(state) {
  const bonus = boardFacilityBonus(state);
  const spec = boardSpec(state);
  const unlocked = bonus.unlockedTypes.filter(t => t !== 'train');
  return {
    summary: `每周 ${spec.tileCount} 格 · 同时 ${spec.maxCards} 张训练卡 · 已解锁 ${unlocked.length} 种特殊格子`,
    facilityNotes: bonus.notes
  };
}

// 训练卡/训练盘状态在存档中的最小校验（供 Lead 启动时自检用）
export function boardSelfCheck(state) {
  const issues = [];
  const board = ensureBoard(state);
  if (!board) return { ok: false, issues: ['训练盘未生成'] };
  if (board.tiles.length < 6 || board.tiles.length > 8) issues.push(`格子数异常：${board.tiles.length}`);
  if (!board.tiles.some(t => t.type === 'train')) issues.push('缺少普通训练格');
  if (!Array.isArray(board.cards)) issues.push('训练卡列表异常');
  if (board.cards.length > maxActiveCards(state)) issues.push('训练卡超过上限');
  const focus = ensureTeamFocus(state);
  if (focus.length < 1 || focus.length > TEAM_FOCUS_MAX) issues.push('队伍重点数量异常');
  return { ok: issues.length === 0, issues, tiles: board.tiles.length, cards: board.cards.length, teamFocus: focus.slice() };
}
