// ============================================================
// js/sim/trait_effects.js —— 特性机制执行层（v4「条件触发型特性」）
//
// 设计参考：実況パワフルプロ野球「栄冠ナイン」特殊能力（金特/青特/赤特）与性格固有戦術：
//   - 特能不是纯数值，而是「场面限定 + 条件触发 + 正面/负面 + 个人/团队/敌方」的结构化效果；
//   - 例：強心臓（得点圏で球速+2）、ギアチェンジ（5回以降・接戦・走者あり）、
//     トップギア（先発1—2回限定）、闘魂（リード2点以内 + 自責点2以下）、
//     ドクターK（2ストライク）、威圧感（2番手以降）、赤特（负面）。
//   本模块把这种设计搬到 Muv-Luv 战场：每条机制在 traits.js 用 mechanics 字段声明
//   { kind, hook, timing, condition, effect, negative, scope, params }，
//   由这里按 hook（触发时机）分发到对应 handler，在 battle.js / 训练 / 维修 / 经济 / 事件里真实改数值。
//
// 对外 API：
//   collectTraitMods(holders, trigger, ctx)  聚合一组持有者（unit / pilot）在某触发时机生效的机制
//   initBattleTraits(battle, state)          战斗开始：整场光环（队长 CMD / 电子战 TL / 夜战 / 联军）
//   onBattleEvent(battle, event, payload)    战斗事件（队友被击毁 / 突破 / 核心打击）
//   applyTraitDamageReduction(battle, events) 铁壁 / 诱饵：逐条改写伤害事件
//   traitTryReroll(battle, side, units)      幸运：每场一次失败重掷
//   traitCrashMods(battle, unit)             被击坠时的生还判定修正
//   traitCoreDamageMult(battle, unit)        核心打击伤害倍率
//   trainingMods / cardExpMods / yellowTileMods / repairMods / economyMods / eventMods
//                                           非战斗系统接线（周训练 / 训练卡 / 黄格 / 维修 / 经济 / 事件）
//   mechanicsLines(traitOrId) / mechanicsText(traitOrId)  tooltip 数据
//
// 非战斗系统接线示例（由对应系统 owner 采纳；本模块不反向依赖 training/base/campaign/board）：
//   training.js：     const tm = trainingMods(state, p);
//                     xp *= tm.xpMult；p.stress = clamp(p.stress - 1 + tm.stressDelta, 0, 100)
//   training_cards.js const ce = cardExpMods(p); exp += base * ce.cardXpMult   // 逐机师结算
//   board.js：        efficiency = clamp(efficiency * yellowTileMods(teamFocusPilots).yellowMult, ...)
//   base.js：         const rm = repairMods(state, u);
//                     perWeek *= rm.repairSpeedMult；crCost *= rm.repairCostMult
//   base.js：         const em = economyMods(state); income.total = Math.round(income.total * em.incomeMult)
//   campaign.js：     const evm = eventMods(state, p); stress 增值 *= evm.stressMult
// 夜战环境：createBattle 前设置 state.flags.nightBattle = true（或 state.weather='night'）；
// 多国部队 / 敌方激光单位：由 state.pilots[].nation 与敌方集群模板自动判定，无需额外接线。
// ============================================================
import { clamp } from '../core/util.js';
import { traits, traitById } from '../data/traits.js';

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const SIDES = ['player', 'enemy'];

// ============================================================
// 触发时机枚举（tooltip / 调试共用）
// ============================================================
export const TRAIT_TRIGGERS = Object.freeze({
  BATTLE_START: 'battle_start',
  ENGAGE: 'engage',
  ATTACK_SUCCESS: 'attack_success',
  DEFENSE_SUCCESS: 'defense_success',
  BREAKTHROUGH: 'breakthrough',
  CORE_STRIKE: 'core_strike',
  UNIT_DESTROYED: 'unit_destroyed',
  CRASH: 'crash',
  DAMAGE: 'damage',
  WEEKLY_TRAINING: 'weekly_training',
  TRAINING_CARD: 'training_card',
  YELLOW_TILE: 'yellow_tile',
  BASE_REPAIR: 'base_repair',
  ECONOMY: 'economy',
  EVENT: 'event'
});

export const TRIGGER_LABELS = Object.freeze({
  battle_start: '战斗开始',
  engage: '交火结算',
  attack_success: '进攻成功',
  defense_success: '防御成功',
  breakthrough: '突破',
  core_strike: '核心打击',
  unit_destroyed: '队友被击毁',
  crash: '被击坠',
  damage: '受到伤害',
  weekly_training: '周训练',
  training_card: '训练卡经验',
  yellow_tile: '黄格效率',
  base_repair: '基地维修',
  economy: '经济结算',
  event: '事件结算'
});

// 允许外部用「场景名」而不是引擎触发点来查询（例如测试/UI 用 low_hp 表达残血场景）
const HOOK_ALIAS = Object.freeze({
  first_engage: 'engage',
  low_hp: 'engage',
  enemy_laser: 'engage',
  continuous_battle: 'engage',
  no_reserve: 'engage',
  ally_destroyed: 'unit_destroyed',
  destroyed: 'unit_destroyed',
  night_battle: 'battle_start',
  coalition: 'battle_start',
  recovery: 'weekly_training'
});
function normHook(h) { const s = String(h || ''); return HOOK_ALIAS[s] || s; }

function hookMatches(hook, trigger) {
  const want = normHook(trigger);
  if (Array.isArray(hook)) return hook.some(h => normHook(h) === want);
  return normHook(hook) === want;
}

// ============================================================
// 特性解析
// ============================================================
function traitIdsOf(holder) {
  const ids = [];
  if (!holder) return ids;
  if (Array.isArray(holder.personal)) ids.push(...holder.personal);
  if (Array.isArray(holder.traits)) ids.push(...holder.traits);
  return ids;
}

/** 取持有者（机师/单位）身上的特性定义数组（个人 personal + 机体 traits，去重保序） */
export function traitsOf(holder) {
  const out = [];
  const seen = new Set();
  for (const id of traitIdsOf(holder)) {
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    const t = typeof id === 'string' ? traitById(id) : null;
    if (t) out.push(t);
  }
  return out;
}

/** 取特性机制数据（字符串 ID 或特性对象）；无 mechanics 返回 null */
export function mechanicOf(traitOrId) {
  const t = typeof traitOrId === 'string' ? traitById(traitOrId) : traitOrId;
  return (t && t.mechanics) ? t.mechanics : null;
}

/** 持有者是否拥有某条机制 kind（如 'ironWall'） */
export function hasTraitKind(holder, kind) {
  for (const t of traitsOf(holder)) {
    if (t.mechanics && t.mechanics.kind === kind) return true;
  }
  return false;
}

// ============================================================
// 聚合结果容器
// ============================================================
function baseMods() {
  return {
    // 成功率 / 伤害 / 战术等级
    chance: 0,
    dmgMult: 1,
    tlMod: 0,
    incomingDmgMult: 1,
    // 每场一次重掷（幸运）
    reroll: false,
    // 战斗开始光环
    teamCmd: 0,
    enemyTl: 0,
    // 训练 / 后勤 / 经济 / 事件
    xpMult: 1,
    cardXpMult: 1,
    yellowMult: 1,
    repairSpeedMult: 1,
    repairCostMult: 1,
    incomeMult: 1,
    stressMult: 1,
    stressDelta: 0,
    // 击坠生还
    deathMult: 1,
    // 可读信息
    notes: [],
    triggered: [],
    skipped: [],
    evaluated: 0
  };
}

const ADDITIVE = ['chance', 'tlMod', 'teamCmd', 'enemyTl', 'stressDelta'];
const MULTIPLICATIVE = ['dmgMult', 'incomingDmgMult', 'xpMult', 'cardXpMult', 'yellowMult',
  'repairSpeedMult', 'repairCostMult', 'incomeMult', 'stressMult', 'deathMult'];

function mergeResult(out, r) {
  for (const k of ADDITIVE) {
    if (r[k] != null && num(r[k]) !== 0) {
      // teamCmd / enemyTl 取最大值（同队多台不叠加），其余累加
      if (k === 'teamCmd' || k === 'enemyTl') out[k] = Math.max(out[k], num(r[k]));
      else out[k] += num(r[k]);
    }
  }
  for (const k of MULTIPLICATIVE) {
    if (r[k] != null && num(r[k]) !== 0) out[k] *= num(r[k]);
  }
  if (r.reroll) out.reroll = true;
}

// ============================================================
// 单个机制 handler
// 签名：(mech, holder, ctx, out, trait) → { applied, ...deltas, note, why }
//   applied=false 表示条件不满足（不会触发任何数值）
// ============================================================
function hpRatio(u) {
  const max = num(u && u.maxHp), hp = num(u && u.hp);
  return max > 0 ? hp / max : 0;
}
function fxOf(battle) {
  if (!battle) return null;
  if (!battle.traitFx) battle.traitFx = defaultFx();
  return battle.traitFx;
}
function defaultFx() {
  return {
    initialized: false,
    env: {
      night: false,
      coalition: false,
      nations: [],
      foeLaser: { player: false, enemy: false }
    },
    tlDebuff: { player: 0, enemy: 0 },
    chanceBonus: { player: 0, enemy: 0 },
    revenge: { player: 0, enemy: 0 },
    reroll: { player: { used: false }, enemy: { used: false } },
    shock: { player: false, enemy: false },
    events: [],
    notes: []
  };
}
function reservesOf(battle, side) {
  if (!battle || !battle.units || !battle.units[side]) return [];
  return battle.units[side].slice(9, 12).filter(u => u && u.present && u.alive);
}
function hasReserve(battle, side) { return reservesOf(battle, side).length > 0; }
function sideName(side) { return side === 'player' ? '我方' : 'BETA'; }

const MOD_HANDLERS = {
  // ── 战斗：交火结算 ──
  lastStand(mech, unit, ctx) {
    if (!ctx.battle) return { applied: false };
    const p = mech.params || {};
    if (hpRatio(unit) >= num(p.hpBelow != null ? p.hpBelow : 0.5)) return { applied: false };
    if (ctx.role === 'def' && p.chanceDef == null) return { applied: false };
    const chance = ctx.role === 'atk' ? num(p.chance != null ? p.chance : 0.05) : num(p.chanceDef);
    const dmgMult = ctx.role === 'atk' ? num(p.dmgMult != null ? p.dmgMult : 1.15) : 1;
    return {
      applied: true, chance, dmgMult,
      note: `逆境反击：${unit.name || '卫士'} 残血反击（${ctx.role === 'atk' ? '进攻' : '防御'}成功率 +${(chance * 100).toFixed(0)}pp${dmgMult > 1 ? `、伤害 ×${dmgMult}` : ''}）`
    };
  },
  firstStrike(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b || ctx.role !== 'atk' || num(b.pitch) !== 0) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : 0.08);
    const dmgMult = num(p.dmgMult != null ? p.dmgMult : 1.12);
    return {
      applied: true, chance, dmgMult,
      note: `先手必胜：${unit.name || '卫士'} 首次交火先声夺人（进攻成功率 +${(chance * 100).toFixed(0)}pp、伤害 ×${dmgMult}）`
    };
  },
  ambusher(mech, unit, ctx) {
    if (ctx.role !== 'def' || ctx.success !== true) return { applied: false };
    const p = mech.params || {};
    const dmgMult = num(p.dmgMult != null ? p.dmgMult : 1.25);
    return {
      applied: true, dmgMult,
      note: `伏击专家：${unit.name || '卫士'} 抓住破绽反击（反击伤害 ×${dmgMult}）`
    };
  },
  precisionStreak(mech, unit, ctx) {
    if (ctx.role !== 'atk' || ctx.success !== true) return { applied: false };
    const p = mech.params || {};
    const dmgMult = num(p.dmgMult != null ? p.dmgMult : 1.12);
    return {
      applied: true, dmgMult,
      note: `速射本能：${unit.name || '卫士'} 命中后节奏更稳（本交火伤害 ×${dmgMult}）`
    };
  },
  lucky(mech, unit, ctx) {
    // 真正的重掷由 battle.js 在掷骰失败后调用 traitTryReroll 触发；
    // 这里只在显式传入 success=false 的查询中报告可用性（便于测试/UI）。
    if (!ctx.battle) return { applied: false };
    const fx = fxOf(ctx.battle);
    const side = ctx.side;
    if (!side || !fx.reroll[side] || fx.reroll[side].used) return { applied: false };
    if (ctx.success !== false) return { applied: false };
    return { applied: true, reroll: true, note: `幸运：${unit.name || '卫士'} 的失败判定可以重掷（每场一次）` };
  },
  revenge(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const fx = fxOf(b);
    const side = ctx.side;
    if (!side || !(num(fx.revenge[side]) > 0)) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : 0.05);
    const dmgMult = num(p.dmgMult != null ? p.dmgMult : 1.12);
    return {
      applied: true, chance, dmgMult,
      note: `复仇：${unit.name || '卫士'} 为倒下的队友加火（进攻成功率 +${(chance * 100).toFixed(0)}pp、伤害 ×${dmgMult}）`
    };
  },
  antiLaser(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const fx = fxOf(b);
    if (!(fx.env && fx.env.foeLaser && fx.env.foeLaser[ctx.side])) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : 0.04);
    return {
      applied: true, chance,
      note: `反激光机动：${unit.name || '卫士'} 抓住激光预热的窗口（成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },
  holdLine(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b || ctx.role !== 'def') return { applied: false };
    if (hasReserve(b, ctx.side)) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : 0.06);
    return {
      applied: true, chance,
      note: `死守：${unit.name || '卫士'} 无预备仍钉住阵地（防御成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },
  desperate(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const p = mech.params || {};
    if (hpRatio(unit) >= num(p.hpBelow != null ? p.hpBelow : 0.4)) return { applied: false };
    if (hasReserve(b, ctx.side)) return { applied: false };
    const dmgMult = num(p.dmgMult != null ? p.dmgMult : 1.2);
    return {
      applied: true, dmgMult,
      note: `破釜沉舟：${unit.name || '卫士'} 残血无援，伤害 ×${dmgMult}`
    };
  },
  veteranRhythm(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const p = mech.params || {};
    if (num(b.pitch) < num(p.minPitch != null ? p.minPitch : 2)) return { applied: false };
    const chance = num(p.chance != null ? p.chance : 0.02);
    return {
      applied: true, chance,
      note: `老兵节奏：${unit.name || '卫士'} 摸清节奏（成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },
  coordinatedFire(mech, unit, ctx) {
    if (ctx.role !== 'atk') return { applied: false };
    const p = mech.params || {};
    const count = num(ctx.participantCount);
    if (count < num(p.minParticipants != null ? p.minParticipants : 3)) return { applied: false };
    const chance = num(p.chance != null ? p.chance : 0.03);
    return {
      applied: true, chance,
      note: `协同射击：${unit.name || '卫士'} 与本方 ${count} 单位弹道重叠（进攻成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },
  panic(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const fx = fxOf(b);
    if (!fx.shock[ctx.side]) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : -0.02);
    return {
      applied: true, chance,
      note: `恐慌：${unit.name || '卫士'} 因队友被毁而动摇（成功率 ${(chance * 100).toFixed(0)}pp）`
    };
  },
  maverick(mech, unit, ctx) {
    if (ctx.role !== 'def') return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : -0.03);
    return {
      applied: true, chance,
      note: `独走癖：${unit.name || '卫士'} 不服从队形（防御成功率 ${(chance * 100).toFixed(0)}pp）`
    };
  },
  oldWound(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const p = mech.params || {};
    if (num(b.pitch) < num(p.minPitch != null ? p.minPitch : 2)) return { applied: false };
    const chance = num(p.chance != null ? p.chance : -0.02);
    return {
      applied: true, chance,
      note: `旧伤：${unit.name || '卫士'} 久战后旧伤发作（成功率 ${(chance * 100).toFixed(0)}pp）`
    };
  },
  laserAllergy(mech, unit, ctx) {
    const b = ctx.battle;
    if (!b) return { applied: false };
    const fx = fxOf(b);
    if (!(fx.env && fx.env.foeLaser && fx.env.foeLaser[ctx.side])) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : -0.03);
    return {
      applied: true, chance,
      note: `激光恐惧：${unit.name || '卫士'} 被激光锁定声干扰（成功率 ${(chance * 100).toFixed(0)}pp）`
    };
  },
  assaultLeader(mech, unit, ctx) {
    // 数值部分由 traitCoreDamageMult 在核心打击时结算；事件钩子只负责战报
    if (!ctx.battle) return { applied: false };
    return {
      applied: true,
      note: `突击队长：${unit.name || '卫士'} 的突破战果记入战报`
    };
  },

  // ── 战斗开始光环（由 initBattleTraits 汇总） ──
  captain(mech, unit, ctx) {
    const p = mech.params || {};
    return { applied: true, teamCmd: num(p.cmdBonus != null ? p.cmdBonus : 1) };
  },
  jammer(mech, unit, ctx) {
    const p = mech.params || {};
    return { applied: true, enemyTl: num(p.tlDebuff != null ? p.tlDebuff : 1) };
  },
  nightOwl(mech, unit, ctx) {
    const env = (ctx.env || (ctx.battle && ctx.battle.traitFx && ctx.battle.traitFx.env)) || {};
    if (!env.night) return { applied: false };
    const p = mech.params || {};
    const chance = num(p.chance != null ? p.chance : 0.06);
    return {
      applied: true, chance,
      note: `夜战专家：${unit.name || '卫士'} 在夜色里如鱼得水（本方全程成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },
  coalitionAce(mech, unit, ctx) {
    const env = (ctx.env || (ctx.battle && ctx.battle.traitFx && ctx.battle.traitFx.env)) || {};
    const p = mech.params || {};
    const need = num(p.minNations != null ? p.minNations : 3);
    if (!env.coalition || (env.nations || []).length < need) return { applied: false };
    const chance = num(p.chance != null ? p.chance : 0.03);
    return {
      applied: true, chance,
      note: `联军协调：${unit.name || '卫士'} 把多国部队拧成一条命令（本方全程成功率 +${(chance * 100).toFixed(0)}pp）`
    };
  },

  // ── 非战斗：周训练 / 训练卡 / 黄格 / 维修 / 经济 / 事件 ──
  trainingFanatic(mech, pilot) {
    if (normInactivePilot(pilot, 'training')) return { applied: false };
    const p = mech.params || {};
    return {
      applied: true, xpMult: num(p.xpMult != null ? p.xpMult : 1.12),
      note: `训练狂：${pilot.name || '卫士'} 加练（周训练经验 ×${num(p.xpMult != null ? p.xpMult : 1.12)}）`
    };
  },
  cardAbsorb(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, cardXpMult: num(p.cardXpMult != null ? p.cardXpMult : 1.2),
      note: `卡片吸收：${pilot.name || '卫士'} 从训练卡里多榨出经验（×${num(p.cardXpMult != null ? p.cardXpMult : 1.2)}）`
    };
  },
  perfectionist(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, cardXpMult: num(p.cardXpMult != null ? p.cardXpMult : 0.85),
      note: `完美主义：${pilot.name || '卫士'} 反复打磨动作（训练卡经验 ×${num(p.cardXpMult != null ? p.cardXpMult : 0.85)}）`
    };
  },
  yellowSense(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, yellowMult: num(p.yellowMult != null ? p.yellowMult : 1.15),
      note: `黄格嗅觉：${pilot.name || '卫士'} 精准踩中训练效率格（黄格效率 ×${num(p.yellowMult != null ? p.yellowMult : 1.15)}）`
    };
  },
  repairIntuition(mech, unit) {
    const p = mech.params || {};
    return {
      applied: true,
      repairSpeedMult: num(p.speedMult != null ? p.speedMult : 1.25),
      repairCostMult: num(p.costMult != null ? p.costMult : 0.85),
      note: `维修直觉：${(unit && unit.name) || '机体'} 维修加速（速度 ×${num(p.speedMult != null ? p.speedMult : 1.25)}、费用 ×${num(p.costMult != null ? p.costMult : 0.85)}）`
    };
  },
  quartermaster(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, incomeMult: num(p.incomeMult != null ? p.incomeMult : 1.03),
      note: `军需家：${(pilot && pilot.name) || '部队'} 把预算挤出余量（月收入 ×${num(p.incomeMult != null ? p.incomeMult : 1.03)}）`
    };
  },
  eventVeteran(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, stressMult: num(p.stressMult != null ? p.stressMult : 0.7),
      note: `事件老手：${(pilot && pilot.name) || '卫士'} 见惯场面（事件压力 ×${num(p.stressMult != null ? p.stressMult : 0.7)}）`
    };
  },
  morale(mech, pilot) {
    const p = mech.params || {};
    return {
      applied: true, stressDelta: num(p.stressDelta != null ? p.stressDelta : -2),
      note: `士气家：${(pilot && pilot.name) || '卫士'} 抬升班级气氛（每周额外恢复压力 ${Math.abs(num(p.stressDelta != null ? p.stressDelta : -2))}）`
    };
  },

  // ── 被击坠：数值由 traitCrashMods 读取 ──
  survivor(mech, unit) {
    const p = mech.params || {};
    return {
      applied: true, deathMult: num(p.deathMult != null ? p.deathMult : 0.5),
      note: `八分钟余烬：${(unit && unit.name) || '卫士'} 生还判定更顽强（阵亡概率 ×${num(p.deathMult != null ? p.deathMult : 0.5)}）`
    };
  }
};

/** 训练/事件类：伤病或主动休整的人不参加训练机制 */
function normInactivePilot(pilot, kind) {
  if (!pilot) return true;
  if (pilot.status === 'dead' || pilot.status === 'retired') return true;
  if (kind === 'training') {
    if (num(pilot.injuryWeeks) > 0) return true;
    if (pilot.restRequested === true) return true;
  }
  return false;
}

// ============================================================
// 聚合入口
// ============================================================
/**
 * 聚合一组持有者在某触发时机生效的特性机制。
 * @param {Array|object} holders 单位/机师数组（含 personal / traits 特性 ID）
 * @param {string} trigger 触发时机（见 TRAIT_TRIGGERS，也接受场景别名）
 * @param {object} [ctx] { battle, role:'atk'|'def', side, foeSide, success, participantCount, env, state }
 * @returns {object} 聚合修正（chance / dmgMult / tlMod / xpMult / notes / triggered ...）
 */
export function collectTraitMods(holders, trigger, ctx = {}) {
  const out = baseMods();
  const list = Array.isArray(holders) ? holders : (holders ? [holders] : []);
  const context = { ...ctx };
  if (!context.battle && context.state && context.state.battle && context.state.battle.units) context.battle = context.state.battle;
  for (const holder of list) {
    if (!holder) continue;
    if (holder.alive === false || holder.present === false) continue;
    for (const t of traitsOf(holder)) {
      const mech = t.mechanics;
      if (!mech || !hookMatches(mech.hook, trigger)) continue;
      out.evaluated += 1;
      const fn = MOD_HANDLERS[mech.kind];
      if (typeof fn !== 'function') continue;
      let r = null;
      try { r = fn(mech, holder, context, out, t); } catch (e) { r = null; }
      if (r && r.applied) {
        mergeResult(out, r);
        if (!out.triggered.includes(t.id)) out.triggered.push(t.id);
        if (r.note && !out.notes.includes(r.note)) out.notes.push(r.note);
      } else if (!out.skipped.includes(t.id)) {
        out.skipped.push(t.id);
      }
    }
  }
  return out;
}

// ============================================================
// 战斗开始：整场光环初始化
// ============================================================
function coalitionNations(state) {
  const set = new Set();
  if (!state) return [];
  for (const p of (state.pilots || [])) {
    if (p && p.nation && p.status !== 'dead' && p.status !== 'retired') set.add(p.nation);
  }
  if (!set.size) for (const u of (state.units || [])) if (u && u.nation) set.add(u.nation);
  return [...set];
}
function isLaserUnit(u) {
  if (!u) return false;
  // 以「实际模板」判定，而不是席位名：任何编成都有 P1/P9 席位，但只有真的编入
  // 激光级 / 重激光级集群（chassisId / 模板名）时才满足「敌方激光单位」条件。
  const key = String(u.chassisId || u.id || '');
  if (/LASER/i.test(key)) return true;
  if (/激光级/.test(String(u.sub || ''))) return true;
  return /激光级/.test(String(u.templateName || ''));
}
function otherSide(side) { return side === 'player' ? 'enemy' : 'player'; }

/**
 * 战斗开始时初始化特性状态机：夜战/多国/敌方激光环境、队长 CMD、电子战 TL、重掷计数。
 * 必须在 battle.units 建好之后、首次交火之前调用；不消耗随机数。
 * @returns {string[]} 战报用提示
 */
export function initBattleTraits(battle, state) {
  if (!battle || !battle.units) return [];
  const fx = fxOf(battle);
  const night = !!((state && state.flags && state.flags.nightBattle) ||
    state && (state.weather === 'night' || state.environment === 'night' || state.night === true));
  const nations = coalitionNations(state);
  const env = {
    night,
    coalition: nations.length >= ((battle.traitFx && battle.traitFx.env && battle.traitFx.env.minNations) || 3),
    nations,
    foeLaser: {
      player: (battle.units.enemy || []).some(u => u && u.present && u.alive !== false && isLaserUnit(u)),
      enemy: (battle.units.player || []).some(u => u && u.present && isLaserUnit(u))
    }
  };
  fx.env = { ...fx.env, ...env };
  const notes = [];
  for (const side of SIDES) {
    const units = (battle.units[side] || []).filter(u => u && u.present && u.alive);
    for (const u of units) {
      if (!u.traitFx) u.traitFx = {};
      if (hasTraitKind(u, 'ironWall') && u.traitFx.guardUsed == null) u.traitFx.guardUsed = false;
      if (hasTraitKind(u, 'decoyMaster') && u.traitFx.decoyUsed == null) u.traitFx.decoyUsed = false;
    }
    const mods = collectTraitMods(units, 'battle_start', { battle, side, role: 'team', env });
    if (mods.teamCmd > 0) {
      for (const u of units) {
        if (!u.stats) u.stats = {};
        u.stats.CMD = clamp(num(u.stats.CMD) + mods.teamCmd, 0, 20);
      }
      notes.push(`编队指挥：${sideName(side)} 全体单位 CMD +${mods.teamCmd}（战斗内生效）`);
    }
    if (mods.enemyTl > 0) {
      const foe = otherSide(side);
      fx.tlDebuff[foe] = Math.min(2, num(fx.tlDebuff[foe]) + mods.enemyTl);
      notes.push(`电子干扰：${sideName(foe)} 战术等级 −${mods.enemyTl}（整场）`);
    }
    if (mods.chance) fx.chanceBonus[side] = num(fx.chanceBonus[side]) + mods.chance;
    for (const n of mods.notes) if (!notes.includes(n)) notes.push(n);
  }
  fx.initialized = true;
  fx.notes = notes;
  battle.traitNotes = notes;
  return notes;
}

// ============================================================
// 战斗事件
// ============================================================
/**
 * 战斗事件钩子（队友被击毁 / 突破 / 核心打击）。
 * @returns {{notes:string[], triggered:string[]}}
 */
export function onBattleEvent(battle, event, payload = {}) {
  const out = { notes: [], triggered: [] };
  if (!battle || !battle.units) return out;
  const fx = fxOf(battle);
  fx.events = Array.isArray(fx.events) ? fx.events : [];
  fx.events.push(event);
  if (event === 'unit_destroyed') {
    const unit = payload.unit || null;
    const side = payload.side || (unit && unit.side);
    if (side) {
      fx.revenge[side] = num(fx.revenge[side]) + 1;
      fx.shock[side] = true;
      const alive = (battle.units[side] || []).filter(u => u && u.alive && u.present);
      const rev = alive.filter(u => hasTraitKind(u, 'revenge'));
      if (rev.length) {
        out.notes.push(`复仇：${rev.map(u => u.name).join('、')} 目睹队友被毁，火力上涌`);
        out.triggered.push('revenge');
      }
      const pan = alive.filter(u => hasTraitKind(u, 'panic'));
      if (pan.length) {
        out.notes.push(`恐慌：${pan.map(u => u.name).join('、')} 因队友被毁而动摇`);
        out.triggered.push('panic');
      }
    }
  } else if (event === 'breakthrough' || event === 'core_strike') {
    const side = payload.side;
    if (side) {
      const holders = (battle.units[side] || []).filter(u => u && u.alive && u.present && hasTraitKind(u, 'assaultLeader'));
      if (holders.length) {
        out.notes.push(`突击队长：${holders.map(u => u.name).join('、')} 带领突破，核心打击增伤生效`);
        out.triggered.push('assaultLeader');
      }
    }
  }
  return out;
}

// ============================================================
// 伤害改写：铁壁（首次减伤）/ 诱饵（转移伤害）
// ============================================================
function findUnit(battle, id) {
  for (const side of SIDES) {
    for (const u of (battle.units[side] || [])) if (u && u.id === id) return u;
  }
  return null;
}

/**
 * 逐条改写伤害事件：
 *   - 铁壁：目标本场首次受到伤害 ×ratio（最低 1），每场一次；
 *   - 诱饵大师：目标本场首次被命中时把部分伤害转移给己方预备单位（无预备失效）。
 * @returns {string[]} 战报提示
 */
export function applyTraitDamageReduction(battle, events) {
  const notes = [];
  if (!battle || !battle.units || !Array.isArray(events)) return notes;
  fxOf(battle);
  for (const ev of events) {
    if (!ev || ev.self || !ev.toId || !(num(ev.dmg) > 0)) continue;
    const unit = findUnit(battle, ev.toId);
    if (!unit || unit.alive === false) continue;
    if (!unit.traitFx) unit.traitFx = {};
    // 铁壁
    if (hasTraitKind(unit, 'ironWall') && unit.traitFx.guardUsed !== true) {
      const mech = mechanicOf('T-203');
      const ratio = num(mech && mech.params ? mech.params.ratio : 0.65);
      const before = num(ev.dmg);
      ev.dmg = Math.max(1, Math.round(before * ratio));
      unit.traitFx.guardUsed = true;
      notes.push(`铁壁：${unit.name} 挡下本场首次伤害 ${before - ev.dmg} 点`);
    }
    // 诱饵大师
    if (hasTraitKind(unit, 'decoyMaster') && unit.traitFx.decoyUsed !== true && !ev.transfer) {
      const reserve = reservesOf(battle, unit.side)[0];
      if (reserve && num(ev.dmg) > 1) {
        const mech = mechanicOf('T-205');
        const ratio = num(mech && mech.params ? mech.params.ratio : 0.45);
        const moved = Math.max(1, Math.round(num(ev.dmg) * ratio));
        ev.dmg = Math.max(1, num(ev.dmg) - moved);
        ev.transfer = { toId: reserve.id, toName: reserve.name, dmg: moved };
        unit.traitFx.decoyUsed = true;
        notes.push(`诱饵：${unit.name} 把 ${moved} 点伤害引向预备单位「${reserve.name}」`);
      }
    }
  }
  return notes;
}

// ============================================================
// 幸运：每场一次失败重掷
// ============================================================
/**
 * 检查参战单位里是否有「幸运」持有者，并消耗本场重掷次数。
 * @returns {{name:string}|null} 成功返回重掷者信息（battle.js 负责实际重掷），无可用返回 null
 */
export function traitTryReroll(battle, side, participants) {
  if (!battle) return null;
  const fx = fxOf(battle);
  const r = fx.reroll[side] || (fx.reroll[side] = { used: false });
  if (r.used) return null;
  const holder = (participants || []).find(u => u && u.alive !== false && hasTraitKind(u, 'lucky'));
  if (!holder) return null;
  r.used = true;
  r.by = holder.id;
  return { name: holder.name || '卫士' };
}

// ============================================================
// 被击坠 / 核心打击
// ============================================================
/** 被击坠生还判定修正（八分钟余烬等）：阵亡概率乘数 */
export function traitCrashMods(battle, unit) {
  const out = { deathMult: 1, triggered: [], notes: [] };
  if (!unit) return out;
  for (const t of traitsOf(unit)) {
    if (!t.mechanics || t.mechanics.kind !== 'survivor') continue;
    const p = t.mechanics.params || {};
    out.deathMult *= num(p.deathMult != null ? p.deathMult : 0.5);
    out.triggered.push(t.id);
    const deathMult = num(p.deathMult != null ? p.deathMult : 0.5);
    out.notes.push(`八分钟余烬：${unit.name || '卫士'} 生还判定更顽强（阵亡概率 ×${deathMult}）`);
  }
  return out;
}

/** 核心打击伤害倍率（突击队长） */
export function traitCoreDamageMult(battle, unit) {
  let mult = 1;
  if (!unit) return mult;
  for (const t of traitsOf(unit)) {
    if (!t.mechanics || t.mechanics.kind !== 'assaultLeader') continue;
    const p = t.mechanics.params || {};
    mult *= num(p.coreDmgMult != null ? p.coreDmgMult : 1.25);
  }
  return mult;
}

/** 整场光环：某方全程成功率加成（夜战专家 / 联军协调） */
export function traitAuraChance(battle, side) {
  const fx = battle && battle.traitFx;
  return fx ? num(fx.chanceBonus[side]) : 0;
}

/** 整场光环：某方战术等级被电子干扰压制值 */
export function traitTlDebuff(battle, side) {
  const fx = battle && battle.traitFx;
  return fx ? num(fx.tlDebuff[side]) : 0;
}

/** 调试 / UI：战斗开始时的特性提示 */
export function traitBattleNotes(battle) {
  return (battle && (battle.traitNotes || (battle.traitFx && battle.traitFx.notes))) || [];
}

// ============================================================
// 非战斗系统接线（训练 / 训练卡 / 黄格 / 维修 / 经济 / 事件）
// 说明：这些函数是纯只读聚合；接线方把返回的乘数/增量乘进原公式即可，
// 不改变原系统的随机流（不消耗 rng）。
// ============================================================
function asPilots(pilotOrPilots) {
  if (Array.isArray(pilotOrPilots)) return pilotOrPilots.filter(Boolean);
  return pilotOrPilots ? [pilotOrPilots] : [];
}

/** 周训练：经验倍率 / 额外压力恢复 */
export function trainingMods(state, pilotOrPilots, ctx = {}) {
  const pilots = asPilots(pilotOrPilots);
  const m = collectTraitMods(pilots, 'weekly_training', { ...ctx, state });
  return {
    xpMult: m.xpMult,
    stressDelta: m.stressDelta,
    notes: m.notes, triggered: m.triggered
  };
}

/** 训练卡：经验倍率（按机师逐个结算；传入数组时等价于把各乘数相乘，调用方应逐人调用） */
export function cardExpMods(pilotOrPilots, ctx = {}) {
  const m = collectTraitMods(asPilots(pilotOrPilots), 'training_card', ctx);
  return { cardXpMult: m.cardXpMult, notes: m.notes, triggered: m.triggered };
}

/** 黄格（训练效率格）：倍率（全队只取最强的一条，不按人数叠乘） */
export function yellowTileMods(pilotOrPilots, ctx = {}) {
  let yellowMult = 1;
  const notes = [], triggered = [];
  for (const holder of asPilots(pilotOrPilots)) {
    const m = collectTraitMods([holder], 'yellow_tile', ctx);
    if (m.yellowMult > yellowMult) yellowMult = m.yellowMult;
    for (const n of m.notes) if (!notes.includes(n)) notes.push(n);
    for (const id of m.triggered) if (!triggered.includes(id)) triggered.push(id);
  }
  return { yellowMult, notes, triggered };
}

/** 基地维修：修理速度 / 费用倍率 */
export function repairMods(state, unitOrUnits, ctx = {}) {
  const units = Array.isArray(unitOrUnits) ? unitOrUnits.filter(Boolean) : (unitOrUnits ? [unitOrUnits] : []);
  const m = collectTraitMods(units, 'base_repair', { ...ctx, state });
  return {
    repairSpeedMult: m.repairSpeedMult,
    repairCostMult: m.repairCostMult,
    notes: m.notes, triggered: m.triggered
  };
}

/** 经济：月收入倍率（取全队持有者中最强的一条，不按人数叠加） */
export function economyMods(state, pilotsOrUnits, ctx = {}) {
  const holders = Array.isArray(pilotsOrUnits)
    ? pilotsOrUnits.filter(Boolean)
    : (pilotsOrUnits ? [pilotsOrUnits] : ((state && state.pilots) || []));
  let incomeMult = 1;
  const notes = [], triggered = [];
  for (const holder of holders) {
    const m = collectTraitMods([holder], 'economy', { ...ctx, state });
    // 收入倍率不按人数叠加：取最大值
    if (m.incomeMult > incomeMult) incomeMult = m.incomeMult;
    for (const n of m.notes) if (!notes.includes(n)) notes.push(n);
    for (const id of m.triggered) if (!triggered.includes(id)) triggered.push(id);
  }
  return { incomeMult, notes, triggered };
}

/** 事件：压力增量倍率（只压制压力，不放大收益） */
export function eventMods(state, pilotOrPilots, ctx = {}) {
  const m = collectTraitMods(asPilots(pilotOrPilots), 'event', { ...ctx, state });
  return { stressMult: m.stressMult, notes: m.notes, triggered: m.triggered };
}

// ============================================================
// tooltip / 数据辅助
// ============================================================
/**
 * 机制文案行（供 tooltip 展示「触发 / 条件 / 效果 / 负面」）。
 * @returns {string[]}
 */
export function mechanicsLines(traitOrId) {
  const t = typeof traitOrId === 'string' ? traitById(traitOrId) : traitOrId;
  const m = t && t.mechanics;
  if (!m) return [];
  const lines = [];
  const timing = m.timing || (TRIGGER_LABELS[m.hook] || m.hook);
  if (timing) lines.push(`触发：${timing}`);
  if (m.condition) lines.push(`条件：${m.condition}`);
  if (m.effect) lines.push(`效果：${m.effect}`);
  if (m.negative) lines.push(`负面：${m.negative}`);
  return lines;
}

/** 机制文案单行（tooltip 数据 / 战报） */
export function mechanicsText(traitOrId) {
  return mechanicsLines(traitOrId).join('；');
}

/** 全部带机制特性的定义（tooltip / 平衡检查用） */
export function mechanicTraits() {
  return traits.filter(t => t && t.mechanics);
}

/** 按触发时机分组统计（数据完整性 / 覆盖度检查用） */
export function mechanicTriggerCoverage() {
  const coverage = {};
  for (const t of mechanicTraits()) {
    const hooks = Array.isArray(t.mechanics.hook) ? t.mechanics.hook : [t.mechanics.hook];
    for (const h of hooks) {
      const key = normHook(h);
      if (!coverage[key]) coverage[key] = [];
      if (!coverage[key].includes(t.id)) coverage[key].push(t.id);
    }
  }
  return coverage;
}
