// 周训练盘 v4 —— 荣冠模式（実況パワフルプロ野球「栄冠ナイン」）适配 + 训练月（4 周 × 7 天 = 28 天）
// 依据：docs/BOARD_EIKAN_SPEC.md（正确机制） + docs/SYSTEMS_V3.md §2（仅参考设施联动）
// 纯逻辑，不碰 DOM。
//
// 核心机制：
//   - 1 周 = 7 天；state.board.tiles 固定 7 格（day1 周初起点 → day7）。
//   - 1 个训练月 = 4 周 × 7 天 = 28 天（1 年 52 周 = 13 个训练月），与 campaign.settleWeek
//     每 4 周一次的月结对齐：满 28 天换月，不需要改周循环。
//   - 训练卡面数字 = 推进天数 steps 1—5；选卡后 day += steps（不能越过 day7 / 固定大格）。
//   - 每前进 1 天按卡面训练内容给全队经验（走 training.js 的 trainXp/softCapFor/XP_PER_POINT）。
//   - 停下的格子触发落点事件；中间格只出现在 path 里、不触发。
//   - 黄格提升“下一张训练卡”经验倍率（efficiency，1.5—2.0，用后重置）。
//   - day 到 7 或踩到固定大格（固定战斗/固定事件）→ 周结束；调用 campaign.settleWeek 走既有
//     周结算（资源/事件/战斗/月结/恢复，不再执行旧 trainWeek 大增长），然后生成下一周盘。
//   - 战斗周 day7 = 固定战斗大格：weekEnded=true 但不推进日期（等 finishBattle 战后推进）。
//   - 进度保证：手牌整手都无法推进时自动补一张「基础体能训练（1 天）」保底卡，
//     因此可以只靠出卡自然推进周/月，不依赖「推进一周 / 到事件」按钮。
//
// state.board：
//   { year, week, day:1..7, days:7, tiles:[7], hand:[3—6], deck:[], handSize, efficiency,
//     history:[], teamFocus:[], finished, battleDue, fixedDay, fixedType, turn, lastPlay, lastEvents,
//     monthIndex:1..13, monthWeek:1..4, monthDays:28 }
//
// 主要 API（保持向后兼容）：
//   ensureBoard(state)            旧存档惰性初始化 / 归一化（补训练月字段）
//   generateWeekBoard(state)      生成当周 7 天盘（别名 generateBoard）
//   drawHand(state)               从牌库补到手牌上限（含保底卡保证）
//   ensureProgressCard(state,board) 无可用推进卡时补保底训练卡
//   playCard(state, cardId)       选卡 → 前进天 → 逐日经验 → 落格结算 → 消耗/补抽 → 周结束
//   previewCard(state, cardId)    UI 预览：走几天 / 经过哪些格 / 经验倍率 / 落点
//   finishWeek(state, opts)       day≥7/固定格时调用周循环，生成下一周盘
//   boardSummary(state)           UI 只读摘要（新增 month / yearSchedule / monthDay 等）
//   trainingMonthOf(week)         周 → 训练月（index 1—13 / startWeek / endWeek / weekOfMonth / days）
//   monthPlan(state)              当前训练月 4 周 × 7 天月盘数据（当前周真实格，其余周预测/已过/未进行）
//   yearSchedulePlan(state)       全年 13 个训练月 × 4 周赛程（UI 年度悬浮窗）
import {
  clamp, pick, weightedPick
} from '../core/util.js';
import {
  facilityLevel, FACILITY_NAMES, FACILITY_KEYS,
  boardSpec, boardFacilityBonus, facilityBoardBonus,
  BOARD_GROWTH_SCALE, BOARD_DAYS, BOARD_FIXED_BATTLE_DAY
} from './base.js';
import {
  QUALITIES, qualityById, qualityIndex, rollQuality,
  ensureTeamFocus, setTeamFocus, TEAM_FOCUS_MAX,
  CARD_TEMPLATES, cardView, describeEffects, cardTotalEffects,
  applyEffectsPack, drawCard, cardPool, cardWeight, maxHandSize,
  instantiateCard
} from './training_cards.js';
import { settleWeek, currentMission, makeEnemy, ensureSchedule, nextBattleWeek } from './campaign.js';

// 训练卡公共导出（UI 可从 board.js 统一取）
export {
  QUALITIES, qualityById, qualityIndex,
  ensureTeamFocus, setTeamFocus, TEAM_FOCUS_MAX,
  cardView, describeEffects, cardTotalEffects,
  applyEffectsPack, drawCard, cardPool, cardWeight, CARD_TEMPLATES,
  boardSpec, boardFacilityBonus, facilityBoardBonus,
  settleWeek
};

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
function round3(x) { return Math.round(x * 1000) / 1000; }
function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ============================================================
// 参数（数值调参入口；属性成长统一乘 base.BOARD_GROWTH_SCALE）
// ============================================================
export const BOARD_TUNING = Object.freeze({
  historyLimit: 30,
  tileFacilityLevelBonus: 0.10, // 设施每高 1 级，该类型格子权重 +10%
  focusWeightBonus: 0.35,       // 队伍重点与格子属性重合 1 项 → 权重 +35%
  focusQualityBonus: 0.35,      // 队伍重点匹配 → 品质偏移 +0.35
  yellowEfficiencyMin: 1.5,     // 黄格：下一次训练卡经验倍率下限
  yellowEfficiencyMax: 2.0,
  handMixTrainingGuarantee: true,
  maxHandSpecial: 1,            // 手牌最多同时 1 张不移动特殊卡
  fixedEventChanceMod: 5,       // 约 1/5 的普通周出现固定事件大格
  weeksPerMonth: 4,             // 1 个训练月 = 4 周 = 28 天（与周结算 4 周一次的月结对齐）
  daysPerWeek: 7
});

// 训练月：1 年 52 周 = 13 个训练月，每月固定 4 周 × 7 天 = 28 天。
// 与 campaign.settleWeek 每 4 周一次的月结对齐，因此“28 天换月”不需要改周循环。
export function trainingMonthOf(week) {
  const w = clamp(Math.round(num(week)) || 1, 1, 52);
  const per = BOARD_TUNING.weeksPerMonth;
  const index = Math.floor((w - 1) / per) + 1; // 1—13
  const startWeek = (index - 1) * per + 1;
  return { index, startWeek, endWeek: startWeek + per - 1, weekOfMonth: w - startWeek + 1, weeks: per, days: per * BOARD_TUNING.daysPerWeek };
}


// ============================================================
// 7 天日程格类型（22 种；覆盖 spec §4 全部清单 + 周初起点）
// 每类 1—3 个变体；effects 为“落格一次性结算”效果（品质会在生成时缩放）
// ============================================================
function v(id, name, desc, weight, effects, extra = {}) {
  return { id, name, desc, weight, effects, ...extra };
}

export const TILE_TYPES = Object.freeze([
  {
    id: 'start', name: '周初', icon: '始', facility: null, minLevel: 0, weight: 0, fixed: false, start: true,
    variants: [
      v('assembly', '周初集结', '一周开始，部队在基地完成集结与整备。', 1, { fatigue: -2, stress: -2 }),
      v('briefing', '周初简报', '情报简报与任务布置，全队迅速进入状态。', 1, { exp: 0.2, stress: -1 }),
      v('inspection', '周初点检', '机体与装备例行点检，修复少量损耗。', 1, { repair: 6, fatigue: -1 })
    ]
  },
  // ---- 基础 5 色 ----
  {
    id: 'white', name: '白格', icon: '白', facility: 'training', minLevel: 1, weight: 24, fixed: false,
    variants: [
      v('small_good', '训练小成', '训练间隙的意外收获，全队状态不错。', 3, { res: { CR: 60 }, exp: 0.4 }),
      v('instructor', '教官指点', '路过的教官临时指点，训练更有针对性。', 2.6, { stats: { ACC: 0.008 }, exp: 0.3 }),
      v('equipment', '器材补充', '仓库角落翻出一批可用备件。', 2, { res: { PART: 2 } }),
      v('minor_bad', '状态不佳', '有人状态低迷，训练效果打折。', 1.6, { fatigue: 4, stress: 1 }),
      v('good_news', '好消息', '基地传来好消息，士气小幅提升。', 2, { res: { REP: 1 }, stress: -2 })
    ]
  },
  {
    id: 'blue', name: '好事件蓝格', icon: '蓝', facility: 'command', minLevel: 1, weight: 12, fixed: false,
    variants: [
      v('praise', '军部表彰', '上周的表现得到军部表彰，全队士气高涨。', 1, { res: { REP: 2, POL: 1 }, stress: -5 }, { qualityBias: 0.1 }),
      v('bonus', '追加奖励', '作战表现换来一笔追加奖励。', 1, { res: { CR: 220, SUP: 12 } }),
      v('veteran_visit', '老兵来访', '退役老兵回基地交流，传授实战经验。', 1.1, { stats: { CMD: 0.006, ACC: 0.004 }, exp: 0.5 }, { qualityBias: 0.1 })
    ]
  },
  {
    id: 'red', name: '坏事件红格', icon: '红', facility: 'command', minLevel: 1, weight: 11, fixed: false,
    variants: [
      v('equipment_fail', '装备故障', '训练中装备故障，维修费用与士气都受影响。', 1, { res: { CR: -120, PART: -3 }, stress: 3 }),
      v('scolding', '军部斥责', '军部对近期表现不满，发来斥责通报。', 1, { res: { REP: -2 }, stress: 6 }),
      v('minor_accident', '训练事故', '训练中出现轻微事故，装备损坏、士气受挫。', 0.8, { fatigue: 5, res: { PART: -2 } }, { qualityBias: -0.1 })
    ]
  },
  {
    id: 'green', name: '回复绿格', icon: '绿', facility: 'barracks', minLevel: 1, weight: 14, fixed: false,
    variants: [
      v('onsen', '温泉疗养', '轮换疗养，大幅恢复疲劳与压力。', 1, { fatigue: -16, stress: -8, res: { CR: -40 } }),
      v('leave', '轮换休假', '短期休假，压力清空效果最好。', 1, { fatigue: -12, stress: -10, res: { POL: 1 } }),
      v('medic', '医护休整', '医疗班安排康复疗程，伤员恢复加快。', 0.9, { fatigue: -8, heal: 0.5, res: { CR: -50 } })
    ]
  },
  {
    id: 'yellow', name: '训练效率黄格', icon: '黄', facility: 'training', minLevel: 1, weight: 10, fixed: false,
    variants: [
      v('hot_hands', '手感火热', '训练状态极佳，下一次训练效果大增。', 1, { stats: { ACC: 0.004 } }, { efficiency: 1.5 }),
      v('breakthrough', '突破瓶颈', '有人突破长期瓶颈，全队训练效率提升。', 0.9, {}, { efficiency: 1.75, qualityBias: 0.15 }),
      v('coach_focus', '教官特训', '教官集中指导，下一次训练效率大幅提升。', 0.7, {}, { efficiency: 2.0, qualityBias: 0.2 })
    ]
  },
  // ---- 主题格 ----
  {
    id: 'special', name: '专项特训格', icon: '特', facility: 'training', minLevel: 2, weight: 10, fixed: false,
    variants: [
      v('acc_camp', '精度强化班', '针对个人短板的强化课程，附带专项训练卡。', 1, { stats: { ACC: 0.03 }, fatigue: 4, res: { CR: -60 } }, { card: 1, qualityBias: 0.2 }),
      v('mob_camp', '机动特训班', '高强度机动课程，附带专项训练卡。', 1, { stats: { MOB: 0.03 }, fatigue: 5 }, { card: 1, qualityBias: 0.2 }),
      v('pwr_camp', '火力特训班', '重火力操作与弹药管理课程，附带专项训练卡。', 0.8, { stats: { PWR: 0.03 }, fatigue: 5, res: { PART: -2 } }, { card: 1, qualityBias: 0.2 })
    ]
  },
  {
    id: 'simulator', name: '模拟器特训格', icon: '模', facility: 'simulator', minLevel: 1, weight: 11, fixed: false,
    variants: [
      v('sim_basic', '模拟器基础课程', '虚拟战场熟悉流程，安全高效。', 1, { stats: { ACC: 0.02, CMD: 0.01 }, fatigue: 1, stress: 0.5, exp: 0.6 }, { qualityBias: 0.1 }),
      v('sim_hard', '高强度模拟战', '连续模拟战对抗，成长快压力也高。', 0.9, { stats: { ACC: 0.03, MOB: 0.02 }, fatigue: 3, stress: 1.5, exp: 1.0, res: { CR: -40 } }, { qualityBias: 0.25 })
    ]
  },
  {
    id: 'research', name: '科研格', icon: '研', facility: 'rnd', minLevel: 1, weight: 10, fixed: false,
    variants: [
      v('data_project', '数据分析项目', '把训练数据转化为研发进度。', 1, { data: 5, res: { CR: -80 }, exp: 0.6 }),
      v('reverse', '逆向工程', '解析缴获技术，DATA 收益更高。', 0.8, { data: 8, res: { CR: -150, PART: -4 } }, { qualityBias: 0.2 })
    ]
  },
  {
    id: 'economy', name: '经济格', icon: '资', facility: 'supply', minLevel: 1, weight: 9, fixed: false,
    variants: [
      v('extra_budget', '追加拨款', '争取到一笔追加军费，略微消耗声望。', 1, { res: { CR: 280, REP: -1 } }),
      v('tender', '军需招标', '压低采购价，需要政治资本运作。', 0.9, { res: { CR: 180, POL: -1 } })
    ]
  },
  {
    id: 'supply', name: '补给格', icon: '补', facility: 'supply', minLevel: 1, weight: 11, fixed: false,
    variants: [
      v('convoy', '补给列车到着', '大批物资抵达，缓解后勤压力。', 1, { res: { SUP: 45, FUEL: 25, PART: 8 } }),
      v('special_order', '特需物资调配', '优先调配备件，花费少量资金。', 0.9, { res: { SUP: 25, PART: 12, CR: -60 } })
    ]
  },
  {
    id: 'hangar', name: '机库整备格', icon: '库', facility: 'hangar', minLevel: 1, weight: 12, fixed: false,
    variants: [
      v('full_check', '机库全面整备', '所有机体检修一遍，修复 HP。', 1, { repair: 14, res: { PART: -3 } }),
      v('preflight', '出击前检查', '快速检修，消耗少量备件。', 1, { repair: 8, res: { PART: -1, CR: -40 } })
    ]
  },
  {
    id: 'refit', name: '改装格', icon: '改', facility: 'repair', minLevel: 1, weight: 9, fixed: false,
    variants: [
      v('weapon_tune', '武器调校', '调校武器与瞄具，小幅提升属性。', 1, { stats: { RNG: 0.012, PWR: 0.008 }, res: { CR: -100, PART: -3 }, fatigue: 2 }),
      v('armor_trial', '装甲强化试作', '试装强化装甲，顺便修复机体。', 0.9, { repair: 10, stats: { PWR: 0.006 }, res: { PART: -5 } })
    ]
  },
  {
    id: 'intel', name: '情报格', icon: '情', facility: 'command', minLevel: 2, weight: 9, fixed: false,
    variants: [
      v('enemy_review', '敌情研判', '分析敌军动向，提升索敌与经验。', 1, { exp: 1.0, data: 3, stats: { SNS: 0.008 }, fatigue: 1 }),
      v('signal_intel', '窃听情报', '截获敌方通讯，获得政治资本。', 0.9, { res: { POL: 1 }, data: 2, exp: 0.8 })
    ]
  },
  {
    id: 'diplomacy', name: '外交格', icon: '交', facility: 'command', minLevel: 2, weight: 8, fixed: false,
    variants: [
      v('alliance', '同盟协商', '与盟国协调立场，提升声望与政治资本。', 1, { res: { POL: 4, REP: 2 }, fatigue: 1 }),
      v('tech_exchange', '技术交流', '与盟国交换技术资料，获得 DATA。', 0.9, { res: { POL: 2 }, data: 6, exp: 0.4 })
    ]
  },
  {
    id: 'tactics', name: '战术研习格', icon: '战', facility: 'simulator', minLevel: 2, weight: 11, fixed: false,
    variants: [
      v('sand_table', '战术推演研讨', '兵棋推演与战术研讨，附带训练卡。', 1, { stats: { CMD: 0.02, SNS: 0.008 }, exp: 0.8, fatigue: 2 }, { card: 1, qualityBias: 0.15 }),
      v('after_action', '战例复盘', '复盘历次作战，提炼指挥经验。', 0.9, { stats: { CMD: 0.015, ACC: 0.006 }, exp: 0.8 })
    ]
  },
  {
    id: 'morale', name: '士气格', icon: '宣', facility: 'command', minLevel: 1, weight: 10, fixed: false,
    variants: [
      v('propaganda', '部队宣传片', '拍摄宣传素材，稳定士气并提升声望。', 1, { stress: -8, res: { POL: 2, REP: 1 } }),
      v('comfort', '慰问演出', '文艺慰问，疲劳与压力一起下降。', 0.9, { stress: -10, fatigue: -6, res: { POL: 1 } })
    ]
  },
  {
    id: 'risky', name: '危险高收益格', icon: '险', facility: 'command', minLevel: 3, weight: 5, fixed: false,
    variants: [
      v('extreme_drill', '极限强度特训', '高风险高强度特训，有人受伤的风险。', 1, { stats: { ACC: 0.035, MOB: 0.02 }, fatigue: 14, stress: 4, injury: 1, res: { CR: 100 } }, { qualityBias: 0.5 }),
      v('live_ammo', '实弹极限演习', '实弹条件下的极限演习，收益与风险并存。', 0.8, { stats: { PWR: 0.035, RNG: 0.02 }, fatigue: 15, res: { PART: -5, CR: 150 }, injury: 1, exp: 1.0 }, { qualityBias: 0.5 })
    ]
  },
  {
    id: 'salvage', name: 'BETA 残骸格', icon: '骸', facility: 'hangar', minLevel: 2, weight: 8, fixed: false,
    variants: [
      v('recovery_team', '残骸回收作业', '回收战场残骸，补充备件与 G 元素。', 1, { res: { PART: 20, GE: 1 }, data: 5, fatigue: 4, repair: 8 }),
      v('wreck_analysis', '残骸技术分析', '分析残骸结构，获得研究与资金支持。', 0.9, { data: 8, res: { GE: 1, CR: 60 }, fatigue: 3 })
    ]
  },
  {
    id: 'joint', name: '联合演习格', icon: '联', facility: 'command', minLevel: 3, weight: 7, fixed: false,
    variants: [
      v('multinational', '多国联合演习', '与盟军联合演习，全面提升并附带训练卡。', 1, { stats: { CMD: 0.02, ACC: 0.012, MOB: 0.006 }, exp: 1.2, fatigue: 5, res: { REP: 3, POL: 2 } }, { card: 1, qualityBias: 0.4 }),
      v('cross_service', '跨军种协同', '跨军种协同训练，指挥与索敌提升明显。', 0.9, { stats: { CMD: 0.025, SNS: 0.012 }, exp: 1.2, fatigue: 4, res: { POL: 3 } }, { card: 1, qualityBias: 0.4 })
    ]
  },
  {
    id: 'medical', name: '医疗格', icon: '医', facility: 'medical', minLevel: 1, weight: 10, fixed: false,
    variants: [
      v('checkup', '全员体检', '系统检查与康复指导，加速伤员归队。', 1, { heal: 0.6, fatigue: -4, res: { CR: -60 } }),
      v('rehab', '康复疗程', '针对伤员的集中康复，消耗医疗经费。', 0.9, { heal: 1.0, res: { CR: -100 } })
    ]
  },
  // ---- 固定大格（不可越过；day7 战斗 / 指定日固定事件） ----
  {
    id: 'battle', name: '固定战斗大格', icon: '战', facility: null, minLevel: 0, weight: 0, fixed: true, battle: true,
    variants: []
  },
  {
    id: 'fixed_event', name: '固定事件大格', icon: '式', facility: null, minLevel: 0, weight: 0, fixed: true, event: true,
    variants: []
  }
]);

const TILE_TYPE_MAP = new Map(TILE_TYPES.map(t => [t.id, t]));

export function tileTypeById(id) { return TILE_TYPE_MAP.get(id) || null; }

// 当前设施等级下可随机出现的格子类型 id（不含 start / 固定大格）
export function unlockedTileTypes(state) {
  const out = [];
  for (const type of TILE_TYPES) {
    if (!type.facility) continue;
    if (facilityLevel(state, type.facility) >= (type.minLevel || 1)) out.push(type.id);
  }
  return out;
}

function tilePool(state) {
  return TILE_TYPES.filter(type => type.facility && facilityLevel(state, type.facility) >= (type.minLevel || 1));
}

function variantStats(variant) {
  return Object.keys((variant && variant.effects && variant.effects.stats) || {});
}

function tileFocusMatch(state, variant) {
  const focus = ensureTeamFocus(state);
  return variantStats(variant).filter(k => focus.includes(k)).length;
}

function tileWeight(state, type) {
  let w = Math.max(1, num(type.weight) || 10);
  if (type.facility) {
    const lv = facilityLevel(state, type.facility);
    w *= 1 + BOARD_TUNING.tileFacilityLevelBonus * Math.max(0, lv - (type.minLevel || 1));
  }
  const bias = type.variants.reduce((s, vv) => s + tileFocusMatch(state, vv), 0) / Math.max(1, type.variants.length);
  w *= 1 + BOARD_TUNING.focusWeightBonus * bias;
  return w;
}

function qualityShiftForTile(state, type, variant) {
  let shift = 0;
  if (type.facility) shift += 0.55 * Math.max(0, facilityLevel(state, type.facility) - (type.minLevel || 1));
  shift += num(variant && variant.qualityBias);
  shift += BOARD_TUNING.focusQualityBonus * tileFocusMatch(state, variant);
  return shift;
}

// 品质缩放：属性成长吃品质×全局成长倍率；资源/数据/修复/康复吃品质；疲劳/压力/受伤不缩放
function scaleTileEffects(effects, qualityMult) {
  const eff = effects || {};
  const out = {};
  const growth = (num(qualityMult) || 1) * (num(BOARD_GROWTH_SCALE) || 1);
  if (eff.stats) {
    out.stats = {};
    for (const [k, val] of Object.entries(eff.stats)) out.stats[k] = round3(num(val) * growth);
  }
  if (eff.fatigue !== undefined) out.fatigue = num(eff.fatigue);
  if (eff.stress !== undefined) out.stress = num(eff.stress);
  if (eff.res) {
    out.res = {};
    for (const [k, val] of Object.entries(eff.res)) out.res[k] = Math.round(num(val) * (num(qualityMult) || 1));
  }
  if (eff.data !== undefined) out.data = round3(num(eff.data) * (num(qualityMult) || 1));
  if (eff.exp !== undefined) out.exp = round3(num(eff.exp) * (num(qualityMult) || 1));
  if (eff.repair !== undefined) out.repair = Math.round(num(eff.repair) * (num(qualityMult) || 1));
  if (eff.heal !== undefined) out.heal = round3(num(eff.heal) * (num(qualityMult) || 1));
  if (eff.injury !== undefined) out.injury = Math.max(0, Math.round(num(eff.injury)));
  if (eff.card !== undefined) out.card = Math.max(0, Math.round(num(eff.card)));
  if (eff.efficiency !== undefined) out.efficiency = num(eff.efficiency);
  return out;
}

function makeTile(state, type, day) {
  const variants = type.variants && type.variants.length ? type.variants : [v('default', type.name, '', 1, {})];
  const variant = weightedPick(state, variants, vv => Math.max(0.1, num(vv.weight) || 1)) || variants[0];
  const quality = rollQuality(state, qualityShiftForTile(state, type, variant));
  const effects = scaleTileEffects(variant.effects, quality.mult);
  const efficiencyBoost = variant.efficiency
    ? clamp(num(variant.efficiency), BOARD_TUNING.yellowEfficiencyMin, BOARD_TUNING.yellowEfficiencyMax)
    : null;
  const cardCount = Math.max(0, Math.round(num(effects.card)));
  if (!cardCount) delete effects.card;
  return {
    id: `bt_${num(state.year)}_${num(state.week)}_${day}`,
    day,
    idx: day - 1,
    type: type.id,
    typeName: type.name,
    variant: variant.id,
    title: variant.name,
    desc: variant.desc || '',
    icon: type.icon,
    quality: quality.id,
    qualityLabel: quality.label,
    qualityMult: quality.mult,
    qualityColor: quality.color,
    fixed: !!type.fixed,
    resolved: false,
    effects,
    effectLines: describeEffects(effects),
    efficiencyBoost,
    cardCount: cardCount || 0,
    facility: type.facility || null,
    facilityName: type.facility ? (FACILITY_NAMES[type.facility] || type.facility) : '基地'
  };
}

// ---------------- 固定大格 ----------------
const FIXED_EVENTS = Object.freeze([
  { id: 'entrance', name: '入学式', desc: '新一期学员入学式，基地气氛热闹。', effects: { res: { POL: 1, REP: 1 }, stress: -4 } },
  { id: 'culture', name: '文化祭', desc: '基地文化祭，全队放松心情。', effects: { stress: -6, fatigue: -4, res: { CR: -80 } } },
  { id: 'camp', name: '合宿训练', desc: '集中合宿训练，短期强化但疲劳增加。', effects: { stats: { ACC: 0.02, MOB: 0.02 }, fatigue: 8 } },
  { id: 'inspection', name: '军部视察', desc: '军部视察与讲评，声望提升但压力增加。', effects: { res: { REP: 2, POL: 2 }, stress: 2 } },
  { id: 'graduation', name: '毕业式', desc: '学员毕业式，部队补充新血。', effects: { res: { REP: 1 }, stress: -3 } },
  { id: 'refit_check', name: '换装检阅', desc: '新装备换装检阅，机体得到整备。', effects: { repair: 10, res: { PART: -2 } } }
]);

function rollFixedEventFor(state, year, week) {
  const h = hashStr(`${state.seed >>> 0}:${num(year)}:${num(week)}:fixed`);
  if ((h % BOARD_TUNING.fixedEventChanceMod) !== 0) return null;
  const day = 4 + (h >>> 3) % 4; // day 4—7（不可越过的大格）
  const ev = FIXED_EVENTS[(h >>> 7) % FIXED_EVENTS.length];
  return { day, event: ev, hash: h };
}

function rollFixedEvent(state) {
  return rollFixedEventFor(state, state.year, state.week);
}

function battleTile(state, mission, day) {
  return {
    id: `bt_${num(state.year)}_${num(state.week)}_${day}`,
    day, idx: day - 1,
    type: 'battle', typeName: '固定战斗大格', variant: mission ? mission.id : 'battle',
    title: mission ? `固定作战：${mission.name}` : '固定作战',
    desc: mission ? `本周固定大格，无法越过：${mission.grade} 级作战。` : '本周固定战斗大格，无法越过。',
    icon: '戰', quality: 'white', qualityLabel: '白', qualityMult: 1, qualityColor: '#a4947a',
    fixed: true, resolved: false, effects: {}, effectLines: [],
    efficiencyBoost: null, cardCount: 0, facility: null, facilityName: '军部',
    missionId: mission ? mission.id : null, grade: mission ? mission.grade : null
  };
}

function fixedEventTile(state, fixed, day) {
  const ev = fixed.event;
  return {
    id: `bt_${num(state.year)}_${num(state.week)}_${day}`,
    day, idx: day - 1,
    type: 'fixed_event', typeName: '固定事件大格', variant: ev.id,
    title: ev.name, desc: ev.desc,
    icon: '式', quality: 'blue', qualityLabel: '蓝', qualityMult: 1.3, qualityColor: '#2e7cd2',
    fixed: true, resolved: false,
    effects: scaleTileEffects(ev.effects, 1),
    effectLines: describeEffects(ev.effects),
    efficiencyBoost: null, cardCount: 0, facility: null, facilityName: '基地'
  };
}

function startTile(state) {
  const type = TILE_TYPE_MAP.get('start');
  const variant = weightedPick(state, type.variants, vv => Math.max(0.1, num(vv.weight) || 1)) || type.variants[0];
  return {
    id: `bt_${num(state.year)}_${num(state.week)}_1`,
    day: 1, idx: 0,
    type: 'start', typeName: '周初', variant: variant.id,
    title: variant.name, desc: variant.desc,
    icon: '始', quality: 'white', qualityLabel: '白', qualityMult: 1, qualityColor: '#a4947a',
    fixed: false, resolved: true,
    effects: scaleTileEffects(variant.effects, 1),
    effectLines: describeEffects(variant.effects),
    efficiencyBoost: null, cardCount: 0, facility: null, facilityName: '基地'
  };
}

// 周初起点格在生成时自动结算一次（小型整备效果）
function applyStartTile(state, tile) {
  if (!tile || tile.type !== 'start') return null;
  const report = applyEffectsPack(state, tile.effects || {});
  const lines = describeEffects(tile.effects);
  return { title: tile.title, desc: tile.desc, effectLines: lines, report };
}

// ============================================================
// 训练月（4 周 × 7 天 = 28 天）—— UI 月盘 / 年度悬浮窗数据源
// ============================================================
function absWeekOf(year, week) { return num(year) * 52 + num(week); }

// 战役开始的绝对周：当前绝对周 − 已进行周数（stats.weeks）。
// 用于区分「本周之前的已进行周（已过）」与「战役开始前的周（未进行）」。
function campaignStartAbs(state) {
  const played = Math.max(0, num(state && state.stats && state.stats.weeks));
  return absWeekOf(state.year, state.week) - played;
}

// 非当前周：不消耗 rng，只用 seed+年+周 hash 预测固定大格（与 generateWeekBoard 的
// rollFixedEventFor 完全一致），其余日格标记为「训练日 / 已结束 / 未进行」占位。
function plannedDayCell(state, week, day, ctx) {
  const cell = {
    day,
    idx: day - 1,
    week,
    type: 'training',
    typeName: '训练日',
    title: day === 1 ? '周初' : '训练日',
    desc: '',
    icon: day === 1 ? '始' : '训',
    quality: 'white',
    qualityLabel: '白',
    qualityColor: '#a4947a',
    fixed: false,
    resolved: false,
    passed: !!ctx.past,
    current: false,
    placeholder: true,
    planned: true,
    isStart: day === 1,
    isBattle: false,
    isFixedEvent: false,
    effectLines: []
  };
  if (ctx.pre) {
    cell.type = 'pre';
    cell.typeName = '未进行';
    cell.title = '战役开始前';
    cell.icon = '—';
    cell.tone = 'white';
    return cell;
  }
  if (ctx.past) {
    cell.type = 'past';
    cell.typeName = '已结束';
    cell.title = '已结束';
    cell.icon = '済';
    cell.tone = 'white';
    return cell;
  }
  if (ctx.mission && day === ctx.missionDay) {
    cell.type = 'battle';
    cell.typeName = '固定战斗大格';
    cell.title = `固定作战：${ctx.mission.name || '战线作战'}`;
    cell.desc = `${ctx.mission.grade || 'C'} 级作战，到达后无法越过并出击。`;
    cell.icon = '戰';
    cell.quality = 'white';
    cell.fixed = true;
    cell.isBattle = true;
    cell.missionId = ctx.mission.id || null;
    cell.grade = ctx.mission.grade || null;
    return cell;
  }
  if (ctx.fixedEvent && Number(ctx.fixedEvent.day) === day) {
    cell.type = 'fixed_event';
    cell.typeName = '固定事件大格';
    cell.title = ctx.fixedEvent.event.name;
    cell.desc = ctx.fixedEvent.event.desc || '';
    cell.icon = '式';
    cell.fixed = true;
    cell.isFixedEvent = true;
    cell.effectLines = describeEffects(ctx.fixedEvent.event.effects || {});
    return cell;
  }
  if (ctx.mission && day === ctx.missionDay) {
    cell.fixed = true;
  }
  // 未来周：用确定性伪随机预测具体日程（不消耗真实 state.rng、不修改 state），
  // 让玩家能看到下周/下下周的格子类型、标题、效果；到达该周时会重新生成真实盘。
  if (!ctx.past && !ctx.pre) {
    try {
      const probe = Object.assign(Object.create(state), state, {
        rng: predictSeed(state, week, day),
        year: num(state.year),
        week: num(week)
      });
      let tile;
      if (day === 1) {
        tile = startTile(probe);
      } else {
        const pool = tilePool(probe);
        const type = weightedPick(probe, pool, t => tileWeight(probe, t)) || TILE_TYPE_MAP.get('white');
        tile = makeTile(probe, type, day);
      }
      return Object.assign({}, tile, {
        week: num(week), current: false, passed: false, pre: false,
        placeholder: true, planned: true, predicted: true, resolved: false
      });
    } catch (err) {
      // 预测失败时退回占位，不影响真实盘
    }
  }
  return cell;
}

// 预测用确定性种子：不与 state.rng 共享，同一存档同一年/周/日结果稳定
function predictSeed(state, week, day) {
  let h = (Number(state && state.seed) || 1) >>> 0;
  h = Math.imul(h ^ (Number(state && state.year) || 0), 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (Number(week) || 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (Number(day) || 0), 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) || 1;
}

function missionView(m) {
  if (!m) return null;
  return {
    id: m.id || m.missionId || null,
    name: m.name || '战线作战',
    grade: m.grade || 'C',
    week: num(m.week),
    intensity: num(m.intensity),
    terrain: m.terrain || '',
    done: !!m.done
  };
}

// 当前训练月（4 周 × 7 天 = 28 天）：当前周取真实 board.tiles，其余周为预测占位。
export function monthPlan(state) {
  if (!state || typeof state !== 'object') return null;
  const board = ensureBoard(state);
  const curWeek = clamp(num(state.week) || (board && board.week) || 1, 1, 52);
  const tm = trainingMonthOf(curWeek);
  let schedule = [];
  try { schedule = ensureSchedule(state) || []; } catch (err) { schedule = []; }
  const findMission = (week) => schedule.find(m => m && Number(m.year) === Number(state.year) && Number(m.week) === week) || null;
  const curAbs = absWeekOf(state.year, curWeek);
  const startAbs = campaignStartAbs(state);
  const weeks = [];
  for (let i = 0; i < tm.weeks; i++) {
    const week = tm.startWeek + i;
    const abs = absWeekOf(state.year, week);
    const mission = findMission(week);
    const current = week === curWeek;
    const pre = abs < startAbs;
    const past = !pre && abs < curAbs;
    const fixedEvent = current ? null : rollFixedEventFor(state, state.year, week);
    const ctx = { mission, missionDay: BOARD_FIXED_BATTLE_DAY, fixedEvent, past, pre };
    const days = [];
    for (let d = 1; d <= BOARD_TUNING.daysPerWeek; d++) {
      if (current && board && board.tiles && board.tiles[d - 1]) {
        days.push(tileView(board.tiles[d - 1], { selected: d === num(board.day) }));
      } else {
        days.push(plannedDayCell(state, week, d, ctx));
      }
    }
    weeks.push({
      week,
      weekOfMonth: i + 1,
      current,
      past,
      pre,
      future: abs > curAbs,
      mission: mission ? missionView(mission) : null,
      fixedEvent: fixedEvent ? { day: fixedEvent.day, id: fixedEvent.event.id, name: fixedEvent.event.name, desc: fixedEvent.event.desc || '' } : null,
      days,
      fixed: !!((mission && !past && !pre) || (fixedEvent && !past && !pre))
    });
  }
  // 下两周（跨训练月）也生成可预测日程，保证玩家总能看到「下周/下下周」的安排
  const futureWeeks = [];
  for (let k = 1; k <= 2; k++) {
    const week = curWeek + k;
    if (week > 52) break;
    const abs = absWeekOf(state.year, week);
    const mission = findMission(week);
    const fixedEvent = rollFixedEventFor(state, state.year, week);
    const ctx = { mission, missionDay: BOARD_FIXED_BATTLE_DAY, fixedEvent, past: false, pre: false };
    const days = [];
    for (let d = 1; d <= BOARD_TUNING.daysPerWeek; d++) days.push(plannedDayCell(state, week, d, ctx));
    futureWeeks.push({
      week, weekOfMonth: null, current: false, past: false, pre: false, future: true,
      mission: mission ? missionView(mission) : null,
      fixedEvent: fixedEvent ? { day: fixedEvent.day, id: fixedEvent.event.id, name: fixedEvent.event.name, desc: fixedEvent.event.desc || '' } : null,
      days, fixed: !!(mission || fixedEvent), futureOfMonth: true
    });
  }
  const weekOfMonth = clamp(tm.weekOfMonth, 1, tm.weeks);
  const day = board ? clamp(num(board.day) || 1, 1, BOARD_TUNING.daysPerWeek) : 1;
  const dayOfMonth = pastOrCurrentDay(weekOfMonth, day);
  return {
    index: tm.index,
    label: `训练月 ${tm.index}`,
    year: num(state.year),
    startWeek: tm.startWeek,
    endWeek: tm.endWeek,
    weeks: tm.weeks,
    days: tm.days,
    dayOfMonth,
    weekOfMonth,
    day,
    currentWeek: curWeek,
    progress: round3(dayOfMonth / tm.days),
    nextWeek: curWeek + 1 <= 52 ? curWeek + 1 : null,
    weeksData: weeks,
    futureWeeks
  };
}

function pastOrCurrentDay(weekOfMonth, day) {
  const v = Math.max(1, Math.round((weekOfMonth - 1) * BOARD_TUNING.daysPerWeek + day));
  return clamp(v, 1, BOARD_TUNING.weeksPerMonth * BOARD_TUNING.daysPerWeek);
}

// 全年 52 周 = 13 个训练月的赛程（悬浮窗数据源）：固定作战 / 预测固定事件 / 当前周标记
export function yearSchedulePlan(state) {
  if (!state || typeof state !== 'object') return null;
  let schedule = [];
  try { schedule = ensureSchedule(state) || []; } catch (err) { schedule = []; }
  const cur = clamp(num(state.week) || 1, 1, 52);
  const per = BOARD_TUNING.weeksPerMonth;
  const curAbs = absWeekOf(state.year, cur);
  const startAbs = campaignStartAbs(state);
  const months = [];
  for (let m = 1; m <= Math.ceil(52 / per); m++) {
    const startWeek = (m - 1) * per + 1;
    const weeks = [];
    for (let w = startWeek; w < startWeek + per && w <= 52; w++) {
      const abs = absWeekOf(state.year, w);
      const mission = schedule.find(x => x && Number(x.year) === Number(state.year) && Number(x.week) === w) || null;
      const fixed = rollFixedEventFor(state, state.year, w);
      weeks.push({
        week: w,
        current: w === cur,
        past: abs < startAbs ? false : abs < curAbs,
        pre: abs < startAbs,
        mission: mission ? missionView(mission) : null,
        fixedEvent: fixed ? { day: fixed.day, id: fixed.event.id, name: fixed.event.name } : null
      });
    }
    months.push({ index: m, label: `训练月 ${m}`, startWeek, endWeek: startWeek + per - 1, current: cur >= startWeek && cur < startWeek + per, weeks });
  }
  let nextBattle = null;
  try { nextBattle = nextBattleWeek(state); } catch (err) { nextBattle = null; }
  return {
    year: num(state.year),
    currentWeek: cur,
    months,
    missions: schedule.map(missionView).filter(Boolean),
    nextBattle: nextBattle ? { year: num(nextBattle.year), week: num(nextBattle.week), name: nextBattle.name, grade: nextBattle.grade, due: !!nextBattle.due } : null
  };
}

// 保证 7 天盘里至少有 1 个白格 + 1 个（蓝/绿/黄）核心格（不替换固定大格）
function ensureTileVariety(state, tiles) {
  const flexible = tiles.filter(t => t.day >= 2 && !t.fixed);
  if (!flexible.length) return;
  const hasWhite = flexible.some(t => t.type === 'white');
  if (!hasWhite) {
    const target = pick(state, flexible.filter(t => t.type !== 'white')) || flexible[0];
    replaceTile(state, tiles, target, 'white');
  }
  const core = ['blue', 'green', 'yellow'];
  const hasCore = tiles.some(t => t.day >= 2 && !t.fixed && core.includes(t.type));
  if (!hasCore) {
    const pool = tiles.filter(t => t.day >= 2 && !t.fixed && !core.includes(t.type));
    const target = pick(state, pool) || flexible[0];
    replaceTile(state, tiles, target, pick(state, core));
  }
}

function replaceTile(state, tiles, oldTile, typeId) {
  const type = TILE_TYPE_MAP.get(typeId);
  if (!type || !oldTile) return;
  const idx = tiles.indexOf(oldTile);
  if (idx < 0) return;
  const next = makeTile(state, type, oldTile.day);
  next.resolved = oldTile.resolved;
  tiles[idx] = next;
}

// ============================================================
// 牌库 / 手牌
// ============================================================
function rollHandCard(state, kind) {
  let card = drawCard(state, kind ? { kind } : {});
  if (!card && kind) card = drawCard(state, {});
  return card;
}

function fillDeck(state, board) {
  const want = Math.max(2, Math.round(num(board.handSize) || 3));
  board.deck = Array.isArray(board.deck) ? board.deck : [];
  let guard = 0;
  while (board.deck.length < want && guard++ < want * 3) {
    const card = rollHandCard(state);
    if (!card) break;
    board.deck.push(card);
  }
}

// 手牌构成保证：至少 1 张训练卡；不移动特殊卡最多 1 张；且至少 1 张能推进天数的卡。
// 若整手牌都无法移动（极端：全是 steps=0 特殊卡），自动补一张保底「基础体能训练 1 天」，
// 保证「不点推进按钮、只靠出卡」也能自然走完周/月（见任务要求 4）。
const BAILOUT_CARD_TEMPLATE = Object.freeze({
  id: 'bailout_basic', name: '基础体能训练', content: '体能训练 · 保底', kind: 'training', training: true,
  steps: 1, focus: ['MOB', 'EXE'], facility: null, minLevel: 1, weight: 1,
  effects: { stats: { MOB: 0.004, EXE: 0.003 }, fatigue: 0.6 },
  desc: '日程保底训练：没有可推进的卡时自动补入，确保日程继续前进。'
});

function hasMobileCard(hand) {
  return (Array.isArray(hand) ? hand : []).some(c => c && num(c.steps) > 0 && c.mobile !== false);
}

function makeBailoutCard(state) {
  const card = instantiateCard(state, BAILOUT_CARD_TEMPLATE, QUALITIES[0]);
  card.id = `tc_bailout_${num(state.year)}_${num(state.week)}_${num(state.cardSeq) || 0}`;
  card.steps = 1;
  card.mobile = true;
  card.training = true;
  card.utility = null;
  card.stepsLabel = '训练持续时间：1 天';
  card.bailout = true;
  card.source = '保底';
  card.sourceType = 'bailout';
  return card;
}

// 手牌里若没有能推进天数的卡，插入一张保底卡（幂等；返回补入的卡或 null）
export function ensureProgressCard(state, board) {
  if (!state || !board || board.finished) return null;
  if (hasMobileCard(board.hand)) return null;
  if (!Array.isArray(board.hand)) board.hand = [];
  const card = makeBailoutCard(state);
  // 手牌已满时先挤掉一张特殊卡（steps=0），否则挤掉最后一张
  if (board.hand.length >= (num(board.handSize) || 3)) {
    let idx = board.hand.findIndex(c => c && num(c.steps) === 0);
    if (idx < 0) idx = board.hand.length - 1;
    if (idx >= 0) board.hand.splice(idx, 1);
  }
  board.hand.push(card);
  return card;
}

// 手牌构成保证：至少 1 张训练卡；不移动特殊卡最多 1 张
function ensureHandMix(state, board) {
  const hand = board.hand;
  if (!Array.isArray(hand)) return;
  if (BOARD_TUNING.handMixTrainingGuarantee && !hand.some(c => c && c.training)) {
    const idx = hand.findIndex(c => c && !c.training);
    const card = rollHandCard(state, 'training');
    if (card && idx >= 0) hand[idx] = card;
    else if (card) hand.push(card);
  }
  const specials = hand.filter(c => c && c.kind === 'special');
  for (let i = BOARD_TUNING.maxHandSpecial; i < specials.length; i++) {
    const idx = hand.indexOf(specials[i]);
    const card = rollHandCard(state, i % 2 === 0 ? 'training' : 'utility');
    if (card) hand[idx] = card;
  }
}

function fillHandInternal(state, board) {
  const size = Math.max(1, Math.round(num(board.handSize) || 3));
  const drawn = [];
  let guard = 0;
  while (board.hand.length < size && guard++ < size * 4) {
    let card = null;
    if (Array.isArray(board.deck) && board.deck.length) card = board.deck.shift();
    if (!card) card = rollHandCard(state);
    if (!card) break;
    board.hand.push(card);
    drawn.push(card);
  }
  ensureHandMix(state, board);
  const bailout = ensureProgressCard(state, board);
  if (bailout) drawn.push(bailout);
  return { ok: true, drawn, hand: board.hand, deckCount: (board.deck || []).length };
}

// 补抽到手牌上限（UI/测试 API）
export function drawHand(state) {
  const board = ensureBoard(state);
  if (!board) return { ok: false, drawn: [], hand: [], deckCount: 0, error: '训练盘未生成' };
  return fillHandInternal(state, board);
}

// ============================================================
// 生成 / 惰性初始化
// ============================================================
export function generateWeekBoard(state, opts = {}) {
  if (!state || typeof state !== 'object') return null;
  if (!state.rng) state.rng = (Number(state.seed) || 1) >>> 0;
  const prev = state.board && typeof state.board === 'object' ? state.board : {};
  const prevHistory = Array.isArray(prev.history) ? prev.history.slice(-BOARD_TUNING.historyLimit) : [];
  const focus = ensureTeamFocus(state);
  const spec = boardSpec(state);

  const mission = currentMission(state);
  const fixed = mission ? null : rollFixedEvent(state);
  const fixedDay = mission ? spec.fixedBattleDay : (fixed ? fixed.day : null);
  const fixedType = mission ? 'battle' : (fixed ? 'fixed_event' : null);

  // 每天用与未来预测相同的确定性种子生成，保证「未来两周预览」与实际到达时的格子一致。
  const realRng = state.rng;
  state.rng = predictSeed(state, state.week, 1);
  const tiles = [startTile(state)];
  state.rng = realRng;
  for (let day = 2; day <= BOARD_DAYS; day++) {
    if (mission && day === spec.fixedBattleDay) { tiles.push(battleTile(state, mission, day)); continue; }
    if (fixed && day === fixed.day) { tiles.push(fixedEventTile(state, fixed, day)); continue; }
    const pool = tilePool(state);
    state.rng = predictSeed(state, state.week, day);
    const type = weightedPick(state, pool, t => tileWeight(state, t));
    const tile = makeTile(state, type || TILE_TYPE_MAP.get('white'), day);
    state.rng = realRng;
    tiles.push(tile);
  }
  ensureTileVariety(state, tiles);

  const board = {
    version: 3,
    year: num(state.year),
    week: num(state.week),
    day: 1,
    days: BOARD_DAYS,
    tiles,
    hand: [],
    deck: [],
    handSize: spec.handSize,
    efficiency: 1,
    history: prevHistory,
    teamFocus: focus.slice(),
    finished: false,
    battleDue: false,
    fixedDay,
    fixedType,
    turn: 0,
    lastPlay: null,
    lastEvents: [],
    startEvent: null,
    spec,
    // 训练月（4 周 × 7 天 = 28 天）：28 天换月，与周结算 4 周一次的月结一致
    monthIndex: trainingMonthOf(num(state.week)).index,
    monthWeek: trainingMonthOf(num(state.week)).weekOfMonth,
    monthDays: BOARD_TUNING.weeksPerMonth * BOARD_TUNING.daysPerWeek
  };
  state.board = board;
  fillDeck(state, board);
  fillHandInternal(state, board);
  // 周初起点格：生成即结算一次
  board.startEvent = applyStartTile(state, tiles[0]);
  state.trainingCards = board.hand; // 旧字段兼容别名（新系统里等于手牌）
  return board;
}

// 旧名字兼容
export function generateBoard(state, opts = {}) { return generateWeekBoard(state, opts); }

export function ensureBoard(state) {
  if (!state || typeof state !== 'object') return null;
  const b = state.board;
  const stale = !b || typeof b !== 'object'
    || !Array.isArray(b.tiles) || b.tiles.length !== BOARD_DAYS
    || !Array.isArray(b.hand)
    || !Number.isFinite(Number(b.day)) || !Number.isFinite(Number(b.days))
    || Number(b.year) !== Number(state.year) || Number(b.week) !== Number(state.week);
  if (stale) return generateWeekBoard(state);

  // 旧存档 / 外部改写字段归一化
  if (!Array.isArray(b.deck)) b.deck = [];
  if (!Array.isArray(b.history)) b.history = [];
  if (!Number.isFinite(Number(b.handSize)) || Number(b.handSize) < 3) b.handSize = maxHandSize(state);
  else b.handSize = boardSpec(state).handSize;
  if (!Number.isFinite(Number(b.efficiency)) || Number(b.efficiency) < 1) b.efficiency = 1;
  if (typeof b.finished !== 'boolean') b.finished = Number(b.day) >= Number(b.days);
  if (typeof b.battleDue !== 'boolean') b.battleDue = false;
  if (!Array.isArray(b.lastEvents)) b.lastEvents = [];
  if (!Number.isFinite(Number(b.day))) b.day = 1;
  if (Number(b.day) > Number(b.days)) b.day = Number(b.days);
  // 训练月字段（旧存档补全）
  const tm = trainingMonthOf(Number(b.week));
  if (!Number.isFinite(Number(b.monthIndex))) b.monthIndex = tm.index;
  if (!Number.isFinite(Number(b.monthWeek))) b.monthWeek = tm.weekOfMonth;
  if (!Number.isFinite(Number(b.monthDays))) b.monthDays = BOARD_TUNING.weeksPerMonth * BOARD_TUNING.daysPerWeek;
  b.teamFocus = ensureTeamFocus(state).slice();
  for (const t of b.tiles) {
    if (!t || typeof t !== 'object') continue;
    if (!Array.isArray(t.effectLines)) t.effectLines = describeEffects(t.effects || {});
    if (typeof t.resolved !== 'boolean') t.resolved = false;
    if (typeof t.fixed !== 'boolean') t.fixed = false;
  }
  if (b.hand.length < b.handSize && !b.finished) fillHandInternal(state, b);
  else if (!b.finished) ensureProgressCard(state, b);
  state.trainingCards = b.hand;
  return b;
}

// ============================================================
// 棋盘移动 / 落格结算
// ============================================================
// steps 天（不能越过 day7 / 固定大格）
export function planMovement(board, steps) {
  const day = clamp(num(board.day), 1, board.days);
  const fixedDay = num(board.fixedDay);
  const want = Math.max(0, Math.round(num(steps)));
  let target = Math.min(day + want, board.days);
  if (fixedDay > day && target > fixedDay) target = fixedDay;
  target = Math.max(day, target);
  const path = [];
  for (let d = day + 1; d <= target; d++) path.push(board.tiles[d - 1]);
  return { from: day, target, moved: target - day, path, fixed: fixedDay > day && target === fixedDay };
}

function summarizeGains(report) {
  const out = { stats: {}, fatigue: 0, stress: 0, exp: 0, data: 0 };
  if (!report) return out;
  for (const g of (report.gains || [])) out.stats[g.stat] = (out.stats[g.stat] || 0) + g.points;
  out.fatigue = round3(num(report.fatigue));
  out.stress = round3(num(report.stress));
  out.exp = round3(num(report.exp));
  out.data = round3(num(report.data));
  return out;
}

// 落点结算（只结算终点格）
function resolveLanding(state, board, tile) {
  const out = { landing: tileView(tile), events: [], weekEnded: false, battleDue: false, mission: null, report: null };
  if (!tile) return out;
  tile.resolved = true;
  const pushEvent = (kind, title, text, lines) => out.events.push({ type: kind, title, text: text || '', effectLines: lines || [] });
  const type = tile.type;

  if (type === 'battle' || (tile.fixed && tile.missionId)) {
    out.weekEnded = true;
    out.battleDue = true;
    out.mission = currentMission(state) || null;
    pushEvent('固定战斗', tile.title, out.mission ? `本周固定作战「${out.mission.name}」——无法越过，出击确认。` : '本周固定战斗，无法越过。', []);
    return out;
  }
  if (type === 'fixed_event') {
    out.weekEnded = true;
    out.report = applyEffectsPack(state, tile.effects || {});
    pushEvent('固定事件', tile.title, tile.desc || '', describeEffects(tile.effects || {}));
    return out;
  }
  if (type === 'yellow') {
    const boost = clamp(num(tile.efficiencyBoost) || BOARD_TUNING.yellowEfficiencyMin, BOARD_TUNING.yellowEfficiencyMin, BOARD_TUNING.yellowEfficiencyMax);
    board.efficiency = Math.max(num(board.efficiency) || 1, boost);
    const lines = [`下一次训练卡经验 ×${boost.toFixed(1)}`];
    if (tile.effects && Object.keys(tile.effects).length) {
      out.report = applyEffectsPack(state, tile.effects);
      lines.push(...describeEffects(tile.effects));
    }
    pushEvent('训练效率', tile.title, tile.desc || '训练效率提升。', lines);
    return out;
  }
  if (type === 'special') {
    out.report = applyEffectsPack(state, tile.effects || {});
    const drawn = drawCard(state, { kind: 'training', qualityShift: 1.2 });
    const lines = [...describeEffects(tile.effects || {})];
    if (drawn) {
      if ((board.hand || []).length < board.handSize) board.hand.push(drawn);
      else board.deck.push(drawn);
      lines.push(`获得训练卡「${drawn.name}」（${drawn.qualityLabel}·${drawn.steps} 天）`);
    }
    pushEvent('专项特训', tile.title, tile.desc || '专项特训完成。', lines);
    return out;
  }
  // 白/蓝/红/绿/科研/经济/补给/机库/改装/情报/外交/战术研习/士气/危险/残骸/联合/医疗
  out.report = applyEffectsPack(state, tile.effects || {});
  let text = tile.desc || '';
  if (out.report && out.report.injury) text += `　训练事故：${out.report.injury} 人受伤。`;
  pushEvent(tile.typeName || '事件', tile.title, text, describeEffects(tile.effects || {}));
  return out;
}

// 不移动特殊卡（steps=0）
function applyUtility(state, board, card) {
  const out = { events: [], report: null };
  const push = (title, text, lines) => out.events.push({ type: '特殊指令', title, text: text || '', effectLines: lines || [] });
  switch (card.utility) {
    case 'focus': {
      const focus = (Array.isArray(card.focus) && card.focus.length ? card.focus : ensureTeamFocus(state)).slice(0, TEAM_FOCUS_MAX);
      const r = setTeamFocus(state, focus);
      board.teamFocus = (state.teamFocus || []).slice();
      push(card.name, `队伍训练重点调整为 ${board.teamFocus.join(' / ')}`, r.ok ? [`训练重点：${board.teamFocus.join(' / ')}`] : []);
      break;
    }
    case 'redraw': {
      const old = board.hand.splice(0, board.hand.length);
      for (const c of old) board.deck.push(c);
      const drawn = fillHandInternal(state, board);
      out.report = { gains: [] };
      push(card.name, '日程已重排，手牌重新抽取。', (drawn.drawn || []).map(c => `新卡「${c.name}」（${c.steps} 天）`));
      break;
    }
    case 'joint': {
      out.report = applyEffectsPack(state, card.effects || {});
      const bonus = drawCard(state, { kind: 'training', qualityShift: 1.2 });
      if (bonus) board.deck.push(bonus);
      push(card.name, '联合演习申请获批，全队获得经验。', [...describeEffects(card.effects || {}), bonus ? `训练卡「${bonus.name}」进入牌库` : '']);
      break;
    }
    case 'salvage':
    case 'scout':
    default: {
      out.report = applyEffectsPack(state, card.effects || {});
      push(card.name, card.desc || '', describeEffects(card.effects || {}));
      break;
    }
  }
  return out;
}

// ============================================================
// 选卡：playCard（核心 API）
// ============================================================
export function playCard(state, cardId) {
  const board = ensureBoard(state);
  if (!board) return { ok: false, error: '训练盘未生成', reason: '训练盘未生成', weekEnded: false };
  if (board.finished) return { ok: false, error: '本周日程已结束（等待周结算/战斗）', reason: '本周日程已结束', weekEnded: false };
  const hand = board.hand || [];
  const idx = hand.findIndex(c => c && c.id === cardId);
  if (idx < 0) return { ok: false, error: '手牌中没有该卡', reason: '手牌中没有该卡', weekEnded: false };
  const card = hand[idx];
  const steps = clamp(Math.round(num(card.steps)), 0, 5);
  const effBefore = Math.max(1, num(board.efficiency) || 1);
  const xpMult = card.training ? effBefore : 1;
  const events = [];
  let dayGains = { stats: {}, fatigue: 0, stress: 0, exp: 0, data: 0 };
  let moved = 0, path = [], landing = null;
  let weekEnded = false, battleDue = false, mission = null;
  let dayReport = null;

  if (steps > 0) {
    const plan = planMovement(board, steps);
    moved = plan.moved;
    path = plan.path;
    for (let i = 0; i < moved; i++) {
      const rep = applyEffectsPack(state, card.effects || {}, { xpMult });
      dayReport = rep;
      for (const g of (rep.gains || [])) dayGains.stats[g.stat] = (dayGains.stats[g.stat] || 0) + g.points;
      dayGains.fatigue = round3(dayGains.fatigue + num(rep.fatigue));
      dayGains.stress = round3(dayGains.stress + num(rep.stress));
      dayGains.exp = round3(dayGains.exp + num(rep.exp));
      dayGains.data = round3(dayGains.data + num(rep.data));
    }
    // 消耗卡片
    hand.splice(idx, 1);
    board.turn = num(board.turn) + 1;
    if (card.training) board.efficiency = 1; // 黄格效率被本张训练卡消耗
    board.day = plan.target;

    // 落格结算（只结算终点）
    const tile = board.tiles[plan.target - 1];
    const res = resolveLanding(state, board, tile);
    landing = res.landing;
    events.push(...res.events);
    weekEnded = !!res.weekEnded;
    battleDue = !!res.battleDue;
    mission = res.mission || null;
  } else {
    hand.splice(idx, 1);
    board.turn = num(board.turn) + 1;
    const res = applyUtility(state, board, card);
    events.push(...res.events);
    if (card.training) board.efficiency = 1;
  }

  // 补抽
  const drawn = fillHandInternal(state, board);

  // 记录 history / lastPlay
  const record = {
    year: board.year,
    week: board.week,
    day: board.day,
    cardId: card.id,
    cardName: card.name,
    steps,
    moved,
    landingType: landing ? landing.type : null,
    landingTitle: landing ? landing.title : null,
    quality: card.quality,
    qualityLabel: card.qualityLabel,
    training: !!card.training,
    fixed: !!(landing && landing.fixed),
    gains: dayGains,
    events
  };
  board.history = Array.isArray(board.history) ? board.history : [];
  board.history.push(record);
  if (board.history.length > BOARD_TUNING.historyLimit) board.history.splice(0, board.history.length - BOARD_TUNING.historyLimit);
  board.lastEvents = events.slice();
  board.lastPlay = {
    cardId: card.id, cardName: card.name, steps, moved, day: board.day,
    expMult: xpMult, dayGains, landing, events,
    weekEnded: weekEnded || board.day >= board.days, battleDue
  };

  // 周结束：day 到 7 或固定大格 → 调用既有周循环并生成下一周盘
  const reachedEnd = weekEnded || board.day >= board.days;
  let weekResult = null;
  let battleEnemy = null;
  if (reachedEnd) {
    board.finished = true;
    board.battleDue = battleDue;
    weekResult = finishWeek(state, {});
    battleDue = !!(weekResult && weekResult.battleDue);
    mission = (weekResult && weekResult.mission) || mission;
    battleEnemy = (weekResult && weekResult.enemy) || null;
  }
  if (board.lastPlay && reachedEnd) {
    board.lastPlay.weekEnded = true;
    board.lastPlay.battleDue = battleDue;
    board.lastPlay.mission = battleDue ? mission : null;
    board.lastPlay.enemy = battleDue ? battleEnemy : null;
  }

  const activeBoard = state.board || board;
  return {
    ok: true,
    moved,
    days: moved,
    steps,
    day: board.day, // 本周实际落点（day7 / 固定大格）
    nextDay: activeBoard !== board ? activeBoard.day : null,
    path: (path || []).map(t => tileView(t)),
    landing,
    events,
    dayGains,
    dayReport: summarizeGains(dayReport),
    expMult: xpMult,
    efficiency: activeBoard.efficiency || 1,
    weekEnded: reachedEnd,
    battleDue,
    mission: battleDue ? mission : null,
    enemy: battleDue ? battleEnemy : null,
    year: state.year,
    week: state.week,
    cards: {
      hand: (activeBoard.hand || []).map(cardView),
      handCount: (activeBoard.hand || []).length,
      deckCount: (activeBoard.deck || []).length,
      drawn: (drawn.drawn || []).map(cardView),
      played: cardView(card)
    },
    board: activeBoard,
    weekResult
  };
}

// UI 预览：会走几天、经过哪些格、落点、经验倍率
export function previewCard(state, cardId) {
  const board = ensureBoard(state);
  if (!board) return { ok: false, error: '训练盘未生成' };
  if (board.finished) return { ok: false, error: '本周日程已结束' };
  const card = (board.hand || []).find(c => c && c.id === cardId);
  if (!card) return { ok: false, error: '手牌中没有该卡' };
  const steps = clamp(Math.round(num(card.steps)), 0, 5);
  const eff = Math.max(1, num(board.efficiency) || 1);
  const expMult = card.training ? eff : 1;
  if (steps <= 0) {
    return {
      ok: true, cardId: card.id, card: cardView(card), steps: 0, moved: 0, days: 0,
      path: [], landing: null, efficiency: eff, expMult: 1, expBonusText: '',
      willEndWeek: false, willTriggerBattle: false,
      effectLines: cardView(card).effectLines
    };
  }
  const plan = planMovement(board, steps);
  const landingTile = plan.moved > 0 ? board.tiles[plan.target - 1] : null;
  const willEndWeek = plan.target >= board.days || !!(landingTile && landingTile.fixed);
  const willTriggerBattle = !!(landingTile && (landingTile.type === 'battle' || (landingTile.fixed && landingTile.missionId)));
  // 预计总收益（每日效果 × 实际天数 × 效率倍率；仅属性/经验吃效率）
  const total = { stats: {}, fatigue: 0, stress: 0, exp: 0, data: 0 };
  if (plan.moved > 0 && card.effects) {
    const e = card.effects;
    if (e.stats) for (const [k, val] of Object.entries(e.stats)) total.stats[k] = round3(num(val) * plan.moved * expMult);
    total.fatigue = round3(num(e.fatigue) * plan.moved);
    total.stress = round3(num(e.stress) * plan.moved);
    total.exp = round3(num(e.exp) * plan.moved * expMult);
    total.data = round3(num(e.data) * plan.moved);
  }
  return {
    ok: true,
    cardId: card.id,
    card: cardView(card),
    steps,
    moved: plan.moved,
    days: plan.moved,
    path: plan.path.map(t => tileView(t)),
    landing: landingTile ? tileView(landingTile) : null,
    efficiency: eff,
    expMult,
    expBonusText: expMult > 1 ? `训练效率 ×${expMult.toFixed(1)}（黄格加成）` : '',
    willEndWeek,
    willTriggerBattle,
    totalEffects: total,
    totalLines: describeEffects(total),
    effectLines: cardView(card).effectLines
  };
}

// ============================================================
// 周结束：day≥7 / 固定大格 → 调用既有周循环（campaign.settleWeek）
// ============================================================
export function finishWeek(state, opts = {}) {
  const board = state && state.board;
  if (!board || typeof board !== 'object') return { ok: false, error: '训练盘未生成', weekEnded: false };
  const reached = !!board.finished || num(board.day) >= num(board.days) || !!board.battleDue;
  if (!reached) {
    if (!opts.force) return { ok: false, error: '本周尚未结束（day < 7）', weekEnded: false };
    // 兜底：没有可用卡时直接推进到 day7 / 固定大格并结算落点
    const fixedDay = num(board.fixedDay);
    const target = fixedDay > num(board.day) ? fixedDay : num(board.days);
    board.day = target;
    const res = resolveLanding(state, board, board.tiles[target - 1]);
    board.finished = true;
    board.battleDue = !!res.battleDue;
  }
  board.finished = true;
  const settlement = settleWeek(state, { skipBattle: !!opts.skipBattle });
  if (settlement && settlement.battleDue) board.battleDue = true;
  return {
    ok: true,
    weekEnded: true,
    battleDue: !!(settlement && settlement.battleDue),
    mission: (settlement && settlement.mission) || null,
    enemy: (settlement && settlement.enemy) || null,
    events: (settlement && settlement.events) || [],
    month: (settlement && settlement.month) || null,
    messages: (settlement && settlement.log) || [],
    year: state.year,
    week: state.week,
    board: state.board,
    settlement
  };
}

// ============================================================
// UI 只读数据
// ============================================================
export function tileView(tile, opts = {}) {
  if (!tile) return null;
  return {
    id: tile.id,
    day: tile.day,
    idx: tile.idx,
    type: tile.type,
    typeName: tile.typeName,
    variant: tile.variant,
    title: tile.title,
    desc: tile.desc,
    icon: tile.icon,
    quality: tile.quality,
    qualityLabel: tile.qualityLabel,
    qualityMult: tile.qualityMult,
    qualityColor: tile.qualityColor,
    fixed: !!tile.fixed,
    resolved: !!tile.resolved,
    isBattle: tile.type === 'battle',
    isFixedEvent: tile.type === 'fixed_event',
    isStart: tile.type === 'start',
    isYellow: tile.type === 'yellow',
    facility: tile.facility,
    facilityName: tile.facilityName,
    effects: tile.effects || {},
    effectLines: Array.isArray(tile.effectLines) ? tile.effectLines : describeEffects(tile.effects || {}),
    efficiencyBoost: tile.efficiencyBoost || null,
    cardCount: tile.cardCount || 0,
    missionId: tile.missionId || null,
    grade: tile.grade || null,
    selected: opts.selected === true
  };
}

function handCapSource(state) {
  const cmd = facilityLevel(state, 'command');
  return `指挥设施 Lv${cmd}（手牌上限 ${boardSpec(state).handSize}）`;
}

// 基地页设施面板：设施 → 格子类型 / 训练卡 / 品质偏移 / 手牌上限
function facilityPanelData(state) {
  const bonus = boardFacilityBonus(state);
  const spec = boardSpec(state);
  return FACILITY_KEYS.map(key => {
    const f = bonus.facilities[key] || facilityBoardBonus(state, key);
    const lv = f.level;
    const cards = CARD_TEMPLATES.filter(t => t.facility === key && lv >= (Number(t.minLevel) || 1)).map(t => ({ id: t.id, name: t.name, kind: t.kind }));
    const nextCards = CARD_TEMPLATES.filter(t => t.facility === key && (Number(t.minLevel) || 1) === lv + 1).map(t => t.name);
    return {
      key,
      label: f.label,
      level: lv,
      qualityShift: f.qualityShift,
      tiles: f.unlockedNames || [],
      nextTiles: f.nextNames || [],
      cards,
      nextCards,
      handCap: key === 'command' ? spec.handSize : 0,
      handCapLabel: key === 'command' ? `手牌上限 ${spec.handSize}` : '',
      note: key === 'command' ? `指挥设施决定手牌上限（当前 ${spec.handSize} 张）` : '设施等级提升对应格子的品质与解锁'
    };
  });
}

export function boardSummary(state) {
  const board = ensureBoard(state);
  if (!board) return null;
  const spec = boardSpec(state);
  const hand = board.hand || [];
  const battleMission = board.battleDue ? (currentMission(state) || null) : null;
  const battleEnemy = battleMission ? makeEnemy(state, battleMission) : null;
  const month = monthPlan(state);
  const yearSchedule = yearSchedulePlan(state);
  const monthDay = month ? month.dayOfMonth : null;
  return {
    year: board.year,
    week: board.week,
    date: `${board.year} 年 W${String(board.week).padStart(2, '0')}`,
    day: board.day,
    days: board.days,
    remainingDays: Math.max(0, board.days - board.day),
    tiles: board.tiles.map(t => tileView(t, { selected: t.day === board.day })),
    hand: hand.map(cardView),
    handCount: hand.length,
    deckCount: (board.deck || []).length,
    handSize: board.handSize,
    handCapSource: handCapSource(state),
    efficiency: Math.max(1, num(board.efficiency) || 1),
    efficiencyLabel: (num(board.efficiency) || 1) > 1 ? `下次训练 ×${(num(board.efficiency) || 1).toFixed(1)}` : '无加成',
    teamFocus: ensureTeamFocus(state).slice(),
    teamFocusCap: TEAM_FOCUS_MAX,
    history: (board.history || []).slice(-8).reverse(),
    finished: !!board.finished,
    battleDue: !!board.battleDue,
    battleMission,
    battleEnemy,
    fixedDay: board.fixedDay || null,
    fixedType: board.fixedType || null,
    canPlay: !board.finished && hand.length > 0,
    canDraw: hand.length < board.handSize,
    lastPlay: board.lastPlay || null,
    pendingEvents: (board.lastEvents || []).slice(),
    startEvent: board.startEvent || null,
    facilities: facilityPanelData(state),
    facility: boardFacilityBonus(state),
    spec,
    qualities: QUALITIES.map(q => ({ id: q.id, label: q.label, name: q.name, color: q.color, mult: q.mult })),
    // ---- v4：训练月（4 周 × 7 天 = 28 天）与全年赛程（悬浮窗）----
    month,
    monthIndex: month ? month.index : null,
    monthLabel: month ? month.label : '',
    monthDay,
    monthDays: month ? month.days : BOARD_TUNING.weeksPerMonth * BOARD_TUNING.daysPerWeek,
    monthProgress: month ? month.progress : 0,
    yearSchedule
  };
}

// 训练盘加成的可读文本（基地页/概况页用；不依赖 DOM）
export function boardBonusText(state) {
  const bonus = boardFacilityBonus(state);
  const spec = boardSpec(state);
  const unlocked = bonus.unlockedTypes.filter(t => t !== 'start');
  return {
    summary: `每周 ${spec.days} 天日程 · 手牌上限 ${spec.handSize} 张 · 已解锁 ${unlocked.length} 种特殊格子`,
    facilityNotes: bonus.notes
  };
}

// 存档自检（供 Lead 启动时自检 / 测试用）
export function boardSelfCheck(state) {
  const issues = [];
  const board = ensureBoard(state);
  if (!board) return { ok: false, issues: ['训练盘未生成'] };
  if (board.tiles.length !== BOARD_DAYS) issues.push(`格数异常：${board.tiles.length}`);
  if (!board.tiles.some(t => t.type === 'start')) issues.push('缺少 day1 周初格');
  if (!Array.isArray(board.hand)) issues.push('手牌异常');
  if (board.hand.length > board.handSize) issues.push('手牌超过上限');
  if (!Number.isFinite(Number(board.day))) issues.push('day 异常');
  const focus = ensureTeamFocus(state);
  if (focus.length < 1 || focus.length > TEAM_FOCUS_MAX) issues.push('队伍重点数量异常');
  return { ok: issues.length === 0, issues, tiles: board.tiles.length, hand: board.hand.length, day: board.day, teamFocus: focus.slice() };
}

// 旧接口兼容壳：新玩法是选手牌卡（playCard）；selectTile 不再按格子选择。
export function selectTile(state, id) {
  if (!state || typeof state !== 'object') return { ok: false, error: '状态无效', reason: '状态无效' };
  const board = ensureBoard(state);
  const card = board && (board.hand || []).find(c => c && c.id === id);
  if (card) return playCard(state, card.id);
  return {
    ok: false,
    error: '旧接口 selectTile 已废弃：荣冠模式改为「选手牌训练卡」推进天数，请用 playCard(state, cardId)',
    reason: '旧接口 selectTile 已废弃，请用 playCard(state, cardId)'
  };
}



