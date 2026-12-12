// ============================================================
// tests/trait_mechanics.test.mjs —— 特性机制（条件触发型特性）验收
//
// 覆盖：
//   1. traits.js 的 mechanics 数据完整性（≥30 条：触发时机/条件/效果/负面/评分）
//   2. 触发场景覆盖（战斗开始/首交火/攻防成功/突破/核心打击/被击坠/残血/队友阵亡/
//      敌方激光/夜战/多国/周训练/训练卡/黄格/维修/经济/事件/条件型）
//   3. trait_effects.js 的 collectTraitMods / initBattleTraits / onBattleEvent /
//      applyTraitDamageReduction / traitTryReroll / traitCrashMods / traitCoreDamageMult
//   4. battle.js 真实接入（≥8 条机制在 battleStep 里改真实判定/伤害/TL）
//   5. 正负面、边界、旧测试兼容（无机制特性时零修正 / 结果结构不变）
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  traits, traitById, TRAIT_RARITIES, TRAIT_SCORE_RANGE, rollStartingTraits
} from '../js/data/traits.js';
import {
  TRAIT_TRIGGERS, TRIGGER_LABELS, mechanicOf, traitsOf, hasTraitKind,
  collectTraitMods, initBattleTraits, onBattleEvent, applyTraitDamageReduction,
  traitTryReroll, traitCrashMods, traitCoreDamageMult, traitAuraChance, traitTlDebuff,
  mechanicsLines, mechanicsText, mechanicTraits, mechanicTriggerCoverage,
  trainingMods, cardExpMods, yellowTileMods, repairMods, economyMods, eventMods
} from '../js/sim/trait_effects.js';
import { createBattle, battleStep, autoBattle, BATTLE_CONST } from '../js/sim/battle.js';
import { newGame } from '../js/core/state.js';
import { traitTooltipHtml } from '../js/ui/trait_tip.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SEATS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];

/* ============================================================
 * fixture：12 机师（N=7）+ 12 台一代机；与 battle.test.mjs 同构
 * ========================================================== */
function makePilot(i, n = 7) {
  const stats = {}; for (const k of ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'CMD', 'EXE']) stats[k] = n;
  const general = {}; for (let g = 1; g <= 9; g++) general['G' + g] = n;
  return {
    id: 'p' + i, name: '卫士' + i, nation: ['US', 'SU', 'JP', 'EU'][i % 4], gender: i % 2 ? 'M' : 'F', age: 22,
    stats, general, personal: [], preferred: 'RANGED', stress: 0, fatigue: 0, injuryWeeks: 0,
    status: 'active', exp: 0, missions: 0, kills: 0, focus: ['ACC', 'MOB'], mechId: null, seat: null, bornYear: 1952, note: '',
  };
}
function makeUnit(i, hp = 170) {
  return {
    id: 'u' + i, chassisId: 'F-4', name: 'F-4 幽灵', nation: 'US', gen: 1, hp, maxHp: hp,
    stats: { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0 }, traits: [], slots: [],
    status: 'ready', pilotId: 'p' + i, seat: null, repairWeeks: 0,
  };
}
function makeState(seed = 12345) {
  const pilots = [], units = [], seats = {};
  for (let i = 1; i <= 12; i++) pilots.push(makePilot(i));
  for (let i = 1; i <= 12; i++) units.push(makeUnit(i));
  SEATS.forEach((seat, i) => { seats[seat] = units[i].id; units[i].seat = seat; pilots[i].mechId = units[i].id; pilots[i].seat = seat; });
  return {
    version: 1, seed: seed >>> 0, rng: seed >>> 0, year: 1974, week: 27, frontId: 'FR-01',
    seats, reserves: [units[9].id, units[10].id, units[11].id], units, pilots,
    resources: { CR: 12000, SUP: 400, GE: 5, FUEL: 300, PART: 120, DATA: 0, REP: 50, POL: 50 },
    base: { facilities: { repair: 2, medical: 2 } }, tech: { nodes: {}, dataByNation: {} }, flags: {}, log: [],
    stats: { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 },
    battle: null, pendingEvents: [], settings: { autoBattle: true, fast: false }, tutorial: {},
  };
}
function makeEnemy(overrides = {}) {
  return {
    id: 'BETA-TEST', name: 'BETA 测试集群', gen: 1, hp: 170, noScale: true,
    stats: { ACC: 7, PWR: 7, MOB: 7, RNG: 7, SNS: 7, CMD: 7, EXE: 7 }, ...overrides,
  };
}
function plainCard(role) {
  return {
    uid: 'plain-' + role, id: 'PLAIN-' + role, name: '基础战术', role,
    side: role === 'atk' ? 'ATK' : 'DEF', family: 'CHG', tl: [3, 4], primary: 'ACC', secondary: 'MOB',
    boost: { stat: 'ANT', val: 0 }, counter: null, source: '通用', sourceDetail: '测试',
    special: null, desc: '', preview: { mods: {} },
  };
}

/** 找一个 createBattle 后玩家进攻的种子（保证测试里玩家担任 atk） */
function findPlayerAtkSeed(start = 5000) {
  for (let s = start; s < start + 400; s++) {
    const battle = createBattle(makeState(s), makeEnemy());
    if (battle.pending && battle.pending.atkSide === 'player') return s;
  }
  throw new Error('未找到玩家进攻种子');
}

/**
 * 单交火对决：玩家 P1 攻 vs BETA P1 守，双方各 1 个参战单位，固定普通卡。
 * 通过同一 seed 的「对照 / 机制」两局对比，验证机制真的改变判定/伤害/TL。
 * opts.preAtkPersonal：createBattle 前写入（战斗开始光环类）
 * opts.postAtkPersonal / postDefPersonal：createBattle 后写入（交火/受伤类）
 * opts.preEvent：结算前触发战斗事件
 */
function duel(seed, opts = {}) {
  const state = makeState(seed);
  if (opts.flags) state.flags = { ...state.flags, ...opts.flags };
  if (opts.atkHp != null) state.units[0].hp = opts.atkHp;
  if (opts.preAtkPersonal) state.pilots[0].personal = [opts.preAtkPersonal];
  const battle = createBattle(state, opts.enemy || makeEnemy());
  if (!battle.pending || battle.pending.atkSide !== 'player') throw new Error('seed 不是玩家进攻：' + seed);
  const atkUnit = battle.units.player[0];
  const defUnit = battle.units.enemy[0];
  if (opts.postAtkPersonal) atkUnit.personal = [opts.postAtkPersonal];
  if (opts.postDefPersonal) defUnit.personal = [opts.postDefPersonal];
  if (opts.atkStats) atkUnit.stats = { ...atkUnit.stats, ...opts.atkStats };
  if (opts.defStats) defUnit.stats = { ...defUnit.stats, ...opts.defStats };
  const atkCard = plainCard('atk');
  const defCard = plainCard('def');
  battle.pending.atkParticipants = [atkUnit];
  battle.pending.defParticipants = [defUnit];
  const drawOf = (unit) => ({ draws: [{ seatIndex: 0, seat: 'P1', seatLabel: 'P1', unit, empty: false }], k: 1, empty: false, emptyCount: 0 });
  battle.pending.atkDraw = drawOf(atkUnit);
  battle.pending.defDraw = drawOf(defUnit);
  battle.pending.atkCards = [atkCard];
  battle.pending.defCards = [defCard];
  if (opts.preEvent) opts.preEvent(battle);
  battleStep(state, battle, atkCard.uid);
  return { state, battle, last: battle.last, atkUnit, defUnit };
}

/** 在 seed 区间里找满足 predicate 的「对照局」种子（对照局不带任何机制特性） */
function findDuelSeed(predicate, start = 6000) {
  for (let s = start; s < start + 600; s++) {
    let run = null;
    try { run = duel(s); } catch (e) { continue; } // 跳过 BETA 先手的种子
    if (run.last && predicate(run)) return s;
  }
  throw new Error('未找到满足条件的对决种子');
}

function sumDmg(events, role) {
  return events.filter(e => e.fromRole === role).reduce((s, e) => s + (Number(e.dmg) || 0), 0);
}

/* ============================================================
 * 1. 数据：mechanics 字段完整性 / 评分 / 场景覆盖
 * ========================================================== */
test('机制特性数据：≥30 条，每条有触发时机/条件/效果/负面/评分', () => {
  const list = mechanicTraits();
  assert.ok(list.length >= 30, `机制特性应 ≥30 条（实际 ${list.length}）`);
  assert.equal(new Set(list.map(t => t.id)).size, list.length, '机制特性 ID 唯一');

  const scopes = new Set(['self', 'team', 'enemy', 'collection']);
  const ids = new Set();
  for (const t of traits) { assert.ok(!ids.has(t.id), `全局 ID 唯一：${t.id}`); ids.add(t.id); }

  for (const t of list) {
    assert.ok(TRAIT_RARITIES.includes(t.rarity), `${t.id} 稀有度合法`);
    const [lo, hi] = TRAIT_SCORE_RANGE[t.rarity];
    assert.ok(Number.isInteger(t.score) && t.score >= lo && t.score <= hi, `${t.id} score ${t.score} 在 ${lo}—${hi}`);
    assert.ok(Array.isArray(t.effects) && t.effects.length > 0, `${t.id} 保留基础数值效果（tooltip 数值条）`);
    const m = t.mechanics;
    assert.ok(typeof m.kind === 'string' && m.kind.length > 1, `${t.id} mechanics.kind`);
    assert.ok(typeof m.hook === 'string' || Array.isArray(m.hook), `${t.id} mechanics.hook`);
    for (const k of ['timing', 'condition', 'effect', 'negative']) {
      assert.ok(typeof m[k] === 'string' && m[k].trim().length >= 2, `${t.id} mechanics.${k} 完整`);
    }
    assert.ok(scopes.has(m.scope), `${t.id} mechanics.scope=${m.scope} 合法`);
    assert.ok(m.params && typeof m.params === 'object', `${t.id} mechanics.params`);
    assert.ok(t.desc.includes('【机制】'), `${t.id} desc 内含【机制】摘要（现有 tooltip 可直接展示）`);
  }
});

test('机制特性数据：触发场景覆盖（战斗开始/首交火/攻防成功/突破/核心打击/被击坠/残血/夜战/多国/训练/经济/事件…）', () => {
  const coverage = mechanicTriggerCoverage();
  const required = {
    battle_start: '战斗开始',
    engage: '交火结算',
    attack_success: '进攻成功',
    defense_success: '防御成功',
    breakthrough: '突破',
    core_strike: '核心打击',
    unit_destroyed: '队友阵亡',
    crash: '被击坠',
    damage: '受到伤害',
    weekly_training: '周训练',
    training_card: '训练卡经验',
    yellow_tile: '黄格效率',
    base_repair: '基地维修',
    economy: '经济',
    event: '事件'
  };
  for (const [key, label] of Object.entries(required)) {
    assert.ok(Array.isArray(coverage[key]) && coverage[key].length > 0, `缺少触发场景：${label}（${key}）`);
  }
  // 触发时机枚举与 tooltip 标签一致
  for (const key of Object.keys(TRAIT_TRIGGERS).map(k => TRAIT_TRIGGERS[k])) {
    assert.ok(typeof TRIGGER_LABELS[key] === 'string', `TRIGGER_LABELS 缺少 ${key}`);
    assert.ok(Array.isArray(coverage[key]), `没有特性使用触发点 ${key}`);
  }
  // 需求点名的机制都在（名称 → 机制）
  const named = {
    'T-201': '逆境反击', 'T-202': '先手必胜', 'T-203': '铁壁', 'T-204': '伏击专家',
    'T-205': '诱饵大师', 'T-107': '电子干扰', 'T-087': '编队指挥', 'T-208': '幸运',
    'T-209': '复仇', 'T-122': '恐慌', 'T-060': '独走癖', 'T-073': '旧伤',
    'T-223': '训练狂', 'T-226': '维修直觉', 'T-229': '士气家'
  };
  for (const [id, name] of Object.entries(named)) {
    const t = traitById(id);
    assert.ok(t, `缺少特性 ${id} ${name}`);
    assert.equal(t.name, name, `${id} 名称为 ${name}`);
    assert.ok(t.mechanics, `${id} ${name} 应有 mechanics`);
  }
});

test('机制特性：正负面都有，且负面机制真实写负收益；纯数值特性保留', () => {
  const list = mechanicTraits();
  const positive = list.filter(t => t.rarity !== '负面');
  const negative = list.filter(t => t.rarity === '负面');
  assert.ok(positive.length >= 24, `正面/中性机制特性应 ≥24（实际 ${positive.length}）`);
  assert.ok(negative.length >= 4, `负面机制特性应 ≥4（实际 ${negative.length}）`);
  for (const t of negative) {
    assert.ok(t.score <= 25, `${t.id} 负面 score ≤25`);
    assert.ok(/负面/.test(t.mechanics.negative), `${t.id} mechanics.negative 注明负面`);
    const p = t.mechanics.params || {};
    const harmful = (Number(p.chance) || 0) < 0 || (Number(p.deathMult) || 1) < 1 ||
      (Number(p.cardXpMult) || 1) < 1 || t.id === 'T-122' || t.id === 'T-060';
    assert.ok(harmful, `${t.id} 的负面机制应有负收益参数`);
  }

  // 保留一部分纯数值特性（无 mechanics），满足“不要全是纯数值、也不要全变机制”
  const pure = traits.filter(t => !t.mechanics && Array.isArray(t.effects) && t.effects.length);
  assert.ok(pure.length >= 30, `纯数值特性应保留 ≥30 条（实际 ${pure.length}）`);
  assert.equal(traitById('T-001').mechanics, undefined, 'T-001 弹着观测仍是纯数值特性');

  // 稀有度均分仍保持 普通<稀有<金<传说、负面<普通
  const avg = r => { const arr = traits.filter(t => t.rarity === r); return arr.reduce((s, t) => s + t.score, 0) / arr.length; };
  assert.ok(avg('普通') < avg('稀有') && avg('稀有') < avg('金') && avg('金') < avg('传说'));
  assert.ok(avg('负面') < avg('普通'));
});

test('tooltip 数据：机制文案含触发/条件/效果/负面，评分 + 现有 tooltip 能展示机制摘要', () => {
  const t = traitById('T-202');
  const lines = mechanicsLines('T-202');
  assert.equal(lines.length, 4, '四条机制文案齐全');
  assert.ok(lines.some(l => l.startsWith('触发：')));
  assert.ok(lines.some(l => l.startsWith('条件：')));
  assert.ok(lines.some(l => l.startsWith('效果：')));
  assert.ok(lines.some(l => l.startsWith('负面：')));
  const text = mechanicsText(t);
  assert.ok(text.includes(t.mechanics.condition) && text.includes(t.mechanics.effect));
  assert.equal(mechanicsLines('T-001').length, 0, '纯数值特性无机制文案');
  assert.equal(mechanicsText('NOPE'), '');

  const html = traitTooltipHtml('T-202');
  assert.ok(html.includes('【机制】'), '现有 tooltip 通过 desc 展示机制摘要');
  assert.ok(html.includes(`>${t.score}<`), 'tooltip 含特性评分');
  assert.ok(html.includes('触发：'), 'tooltip 含触发时机文案');
  assert.ok(html.includes('负面：'), 'tooltip 含负面条目');
});

/* ============================================================
 * 2. collectTraitMods：条件型机制（正/负/边界）
 * ========================================================== */
function battleFx(seed = 9001, enemy = makeEnemy()) {
  const battle = createBattle(makeState(seed), enemy);
  if (!battle.traitFx) initBattleTraits(battle, makeState(seed));
  return battle;
}
function withPersonal(unit, id) { unit.personal = [id]; return unit; }

test('条件型机制：残血 / 首交火 / 防守方 / 无预备 / 连续战斗 / 参战≥3 的生效与失效边界', () => {
  // 逆境反击：HP<50% 且进攻方才有进攻加成
  const b1 = battleFx(9001);
  const u1 = b1.units.player[0];
  u1.maxHp = 170; u1.hp = 60; withPersonal(u1, 'T-201');
  const m1 = collectTraitMods([u1], 'engage', { battle: b1, role: 'atk', side: 'player' });
  assert.equal(m1.chance, 0.05);
  assert.equal(m1.dmgMult, 1.15);
  assert.deepEqual(m1.triggered, ['T-201']);
  u1.hp = 150;
  const m1b = collectTraitMods([u1], 'engage', { battle: b1, role: 'atk', side: 'player' });
  assert.equal(m1b.chance, 0, 'HP≥50% 不触发');
  u1.hp = 60;
  const m1c = collectTraitMods([u1], 'engage', { battle: b1, role: 'def', side: 'player' });
  assert.equal(m1c.chance, 0.02, '防御方残血只有小幅加成');
  assert.equal(m1c.dmgMult, 1, '防御方不获得伤害加成');

  // 先手必胜：只有 pitch=0 且进攻方
  const b2 = battleFx(9002);
  const u2 = withPersonal(b2.units.player[0], 'T-202');
  assert.equal(collectTraitMods([u2], 'engage', { battle: b2, role: 'atk', side: 'player' }).chance, 0.08);
  b2.pitch = 1;
  assert.equal(collectTraitMods([u2], 'engage', { battle: b2, role: 'atk', side: 'player' }).chance, 0, '第 2 次交火失效');
  b2.pitch = 0;
  assert.equal(collectTraitMods([u2], 'engage', { battle: b2, role: 'def', side: 'player' }).chance, 0, '防御方不触发');

  // 死守：防御方且无存活预备
  const b3 = battleFx(9003);
  const u3 = withPersonal(b3.units.player[0], 'T-218');
  const withReserve = collectTraitMods([u3], 'engage', { battle: b3, role: 'def', side: 'player' });
  assert.equal(withReserve.chance, 0, '有预备时死守不生效');
  for (const r of b3.units.player.slice(9, 12)) { r.alive = false; r.present = false; }
  assert.equal(collectTraitMods([u3], 'engage', { battle: b3, role: 'def', side: 'player' }).chance, 0.06);

  // 破釜沉舟：HP<40% 且无预备 → 伤害 ×1.2
  const b4 = battleFx(9004);
  const u4 = withPersonal(b4.units.player[0], 'T-219');
  u4.maxHp = 170; u4.hp = 50; // 29%
  assert.equal(collectTraitMods([u4], 'engage', { battle: b4, role: 'atk', side: 'player' }).dmgMult, 1, '有预备时无加成');
  for (const r of b4.units.player.slice(9, 12)) { r.alive = false; r.present = false; }
  assert.equal(collectTraitMods([u4], 'engage', { battle: b4, role: 'atk', side: 'player' }).dmgMult, 1.2);

  // 老兵节奏 / 旧伤：第 3 次交火起
  const b5 = battleFx(9005);
  const u5 = withPersonal(b5.units.player[0], 'T-221');
  b5.pitch = 1;
  assert.equal(collectTraitMods([u5], 'engage', { battle: b5, role: 'atk', side: 'player' }).chance, 0);
  b5.pitch = 2;
  assert.equal(collectTraitMods([u5], 'engage', { battle: b5, role: 'atk', side: 'player' }).chance, 0.02);
  const u5b = withPersonal(b5.units.player[1], 'T-073');
  assert.equal(collectTraitMods([u5b], 'engage', { battle: b5, role: 'atk', side: 'player' }).chance, -0.02);
  b5.pitch = 0;
  assert.equal(collectTraitMods([u5b], 'engage', { battle: b5, role: 'atk', side: 'player' }).chance, 0, '旧伤在前期不发作');

  // 协同射击：进攻方参战 ≥3
  const b6 = battleFx(9006);
  const u6 = withPersonal(b6.units.player[0], 'T-222');
  assert.equal(collectTraitMods([u6], 'engage', { battle: b6, role: 'atk', side: 'player', participantCount: 2 }).chance, 0);
  assert.equal(collectTraitMods([u6], 'engage', { battle: b6, role: 'atk', side: 'player', participantCount: 3 }).chance, 0.03);
  assert.equal(collectTraitMods([u6], 'engage', { battle: b6, role: 'def', side: 'player', participantCount: 4 }).chance, 0, '防御方不触发');

  // 独走癖（负面）：只有防御方吃惩罚
  const b7 = battleFx(9007);
  const u7 = withPersonal(b7.units.player[0], 'T-060');
  assert.equal(collectTraitMods([u7], 'engage', { battle: b7, role: 'def', side: 'player' }).chance, -0.03);
  assert.equal(collectTraitMods([u7], 'engage', { battle: b7, role: 'atk', side: 'player' }).chance, 0);
});

test('条件型机制：敌方激光 / 夜战 / 多国部队 / 进攻成功 / 防御成功', () => {
  // 反激光机动 + 激光恐惧：取决于敌方是否有激光单位
  const b1 = battleFx(9101);
  const u1 = withPersonal(b1.units.player[0], 'T-215');
  assert.equal(collectTraitMods([u1], 'engage', { battle: b1, role: 'atk', side: 'player' }).chance, 0, '无激光时不触发');
  b1.traitFx.env.foeLaser.player = true;
  assert.equal(collectTraitMods([u1], 'engage', { battle: b1, role: 'atk', side: 'player' }).chance, 0.04);
  const u1b = withPersonal(b1.units.player[1], 'T-214');
  assert.equal(collectTraitMods([u1b], 'engage', { battle: b1, role: 'atk', side: 'player' }).chance, -0.03, '激光恐惧为负收益');

  // 夜战专家：只有夜战环境
  const b2 = battleFx(9102);
  const u2 = withPersonal(b2.units.player[0], 'T-216');
  assert.equal(collectTraitMods([u2], 'battle_start', { battle: b2, side: 'player' }).chance, 0);
  b2.traitFx.env.night = true;
  assert.equal(collectTraitMods([u2], 'battle_start', { battle: b2, side: 'player' }).chance, 0.06);

  // 联军协调：≥3 国家
  const b3 = battleFx(9103);
  const u3 = withPersonal(b3.units.player[0], 'T-217');
  assert.equal(collectTraitMods([u3], 'battle_start', { battle: b3, side: 'player' }).chance, 0.03);
  b3.traitFx.env.nations = ['US'];
  assert.equal(collectTraitMods([u3], 'battle_start', { battle: b3, side: 'player' }).chance, 0);

  // 进攻成功 / 防御成功：只有判定成功才加伤
  const b4 = battleFx(9104);
  const u4 = withPersonal(b4.units.player[0], 'T-015');
  assert.equal(collectTraitMods([u4], 'attack_success', { battle: b4, role: 'atk', side: 'player', success: true }).dmgMult, 1.12);
  assert.equal(collectTraitMods([u4], 'attack_success', { battle: b4, role: 'atk', side: 'player', success: false }).dmgMult, 1);
  const u4b = withPersonal(b4.units.player[1], 'T-204');
  assert.equal(collectTraitMods([u4b], 'defense_success', { battle: b4, role: 'def', side: 'player', success: true }).dmgMult, 1.25);
  assert.equal(collectTraitMods([u4b], 'defense_success', { battle: b4, role: 'def', side: 'player', success: false }).dmgMult, 1);
});

test('战斗事件：队友被击毁触发复仇/恐慌，突破/核心打击触发突击队长', () => {
  const b = createBattle(makeState(9201), makeEnemy());
  const u = withPersonal(b.units.player[0], 'T-209');
  const panicUnit = withPersonal(b.units.player[1], 'T-122');
  let m = collectTraitMods([u], 'engage', { battle: b, role: 'atk', side: 'player' });
  assert.equal(m.chance, 0, '队友未被击毁前复仇不触发');

  const evt = onBattleEvent(b, 'unit_destroyed', { unit: b.units.player[2], side: 'player' });
  assert.ok(evt.notes.some(n => n.startsWith('复仇：')), '产生复仇提示');
  assert.ok(evt.notes.some(n => n.startsWith('恐慌：')), '产生恐慌提示');
  m = collectTraitMods([u], 'engage', { battle: b, role: 'atk', side: 'player' });
  assert.equal(m.chance, 0.05);
  assert.equal(m.dmgMult, 1.12);
  const mp = collectTraitMods([panicUnit], 'engage', { battle: b, role: 'atk', side: 'player' });
  assert.equal(mp.chance, -0.02, '恐慌为负收益');

  const b2 = createBattle(makeState(9202), makeEnemy());
  const leader = withPersonal(b2.units.player[0], 'T-210');
  assert.equal(traitCoreDamageMult(b2, leader), 1.25);
  assert.equal(traitCoreDamageMult(b2, b2.units.player[1]), 1);
  const btEvt = onBattleEvent(b2, 'breakthrough', { side: 'player', R: 2 });
  assert.ok(btEvt.notes.some(n => n.startsWith('突击队长：')));
});

test('整场光环：队长 CMD +1 / 电子干扰敌方 TL−1（战斗中真实改写单位与 TL 修正）', () => {
  const seed = findPlayerAtkSeed(9300);
  const control = duel(seed);
  const elite = duel(seed, { preAtkPersonal: 'T-087' });
  assert.equal(control.battle.traitFx.tlDebuff.enemy, 0);
  assert.equal(elite.battle.traitFx.chanceBonus.player, 0);
  // 全体玩家单位 CMD +1（战斗内生效，不改 state）
  for (const u of elite.battle.units.player) {
    if (!u.present || !u.alive) continue;
    const base = control.battle.units.player.find(x => x.id === u.id);
    assert.equal(u.stats.CMD, Math.min(20, base.stats.CMD + 1), `${u.name} CMD +1`);
  }
  assert.ok(elite.battle.traitNotes.some(n => n.includes('编队指挥')), '战报记录队长光环');
  // 对照局没有机制触发
  assert.deepEqual(control.last.trait.triggered, []);
  assert.deepEqual(control.last.trait.notes, []);

  const jam = duel(seed, { preAtkPersonal: 'T-107' });
  assert.equal(jam.battle.traitFx.tlDebuff.enemy, 1, '电子干扰整场压制敌方 TL');
  assert.equal(traitTlDebuff(jam.battle, 'enemy'), 1);
  assert.equal(jam.last.trait.defTl, -1, '本交火防御方 TL 修正 −1');
  assert.ok(jam.battle.traitNotes.some(n => n.includes('电子干扰')));
});

test('受伤改写：铁壁每场首次减伤 35%，诱饵大师把 45% 伤害转移给预备单位', () => {
  // 找一局进攻成功的对照局（保证有进攻伤害事件）
  const seed = findDuelSeed(run => run.last.atkSuccess && sumDmg(run.last.damageEvents, 'atk') > 4);
  const control = duel(seed);
  const controlDmg = sumDmg(control.last.damageEvents, 'atk');
  assert.ok(controlDmg > 4);

  const wall = duel(seed, { postDefPersonal: 'T-203' });
  const wallDmg = sumDmg(wall.last.damageEvents, 'atk');
  assert.equal(wallDmg, Math.max(1, Math.round(controlDmg * 0.65)), '铁壁把首次伤害压到 65%');
  assert.ok(wall.last.trait.damageReduction.some(n => n.startsWith('铁壁：')));
  assert.equal(wall.defUnit.traitFx.guardUsed, true, '铁壁每场只触发一次');

  const decoy = duel(seed, { postDefPersonal: 'T-205' });
  const ev = decoy.last.damageEvents.find(e => e.fromRole === 'atk');
  assert.ok(ev && ev.transfer, '诱饵产生伤害转移');
  assert.ok(ev.transfer.dmg >= 1 && ev.transfer.dmg <= Math.round(controlDmg * 0.5), '转移约 45% 伤害');
  assert.ok(decoy.last.trait.damageReduction.some(n => n.startsWith('诱饵：')));
});

test('幸运：每场一次失败重掷（traitTryReroll 只能成功一次）', () => {
  const seed = findDuelSeed(run => run.last.atkSuccess === false && run.last.defSuccess === false);
  const control = duel(seed);
  assert.equal(control.last.atkSuccess, false, '对照局首掷失败');
  const lucky = duel(seed, { postAtkPersonal: 'T-208' });
  assert.ok(lucky.last.trait.notes.some(n => n.includes('幸运')), '失败后触发重掷提示');
  assert.equal(lucky.battle.traitFx.reroll.player.used, true, '本场重掷次数已消耗');

  const b = createBattle(makeState(9401), makeEnemy());
  const u = withPersonal(b.units.player[0], 'T-208');
  const first = traitTryReroll(b, 'player', [u]);
  assert.ok(first && first.name, '第一次重掷可用');
  assert.equal(traitTryReroll(b, 'player', [u]), null, '第二次重掷不可用');
  assert.equal(traitTryReroll(b, 'player', [b.units.player[1]]), null, '没有幸运特性的单位不可重掷');
});

test('被击坠：八分钟余烬把阵亡概率 ×0.5，但不影响抗伤判定', () => {
  const battle = createBattle(makeState(9501), makeEnemy());
  const unit = withPersonal(battle.units.player[0], 'T-069');
  const mods = traitCrashMods(battle, unit);
  assert.equal(mods.deathMult, 0.5);
  assert.deepEqual(mods.triggered, ['T-069']);
  assert.ok(mods.notes.some(n => n.includes('八分钟余烬')));
  const plain = traitCrashMods(battle, battle.units.player[1]);
  assert.equal(plain.deathMult, 1);
  assert.deepEqual(plain.triggered, []);
});

/* ============================================================
 * 3. battle.js 真实接入：判定 / 伤害 / TL 被机制真实改变
 * ========================================================== */
test('battle 接入①：逆境反击让残血进攻方成功率 +5pp（控制组同 seed 对比）', () => {
  const seed = findPlayerAtkSeed(7000);
  const control = duel(seed, { atkHp: 170 });
  const lowHp = duel(seed, { postAtkPersonal: 'T-201', atkHp: 60 });
  assert.ok(lowHp.last.trait.triggered.includes('T-201'), '触发记录');
  assert.ok(Math.abs((lowHp.last.atkChance - control.last.atkChance) - 0.05) < 1e-9,
    `进攻成功率差应 +5pp（${control.last.atkChance} → ${lowHp.last.atkChance}）`);
  assert.ok(lowHp.last.trait.notes.some(n => n.startsWith('逆境反击')));

  const fullHp = duel(seed, { postAtkPersonal: 'T-201', atkHp: 170 });
  assert.ok(Math.abs(fullHp.last.atkChance - control.last.atkChance) < 1e-9, '满血不触发');
});

test('battle 接入②：先手必胜只在首次交火 +8pp，第二次失效', () => {
  const seed = findPlayerAtkSeed(7100);
  const control = duel(seed);
  const buff = duel(seed, { postAtkPersonal: 'T-202' });
  assert.ok(Math.abs((buff.last.atkChance - control.last.atkChance) - 0.08) < 1e-9);
  assert.ok(buff.last.trait.triggered.includes('T-202'));

  const b = createBattle(makeState(7100), makeEnemy());
  const u = withPersonal(b.units.player[0], 'T-202');
  const m = collectTraitMods([u], 'engage', { battle: b, role: 'atk', side: 'player' });
  assert.equal(m.chance, 0.08);
  b.pitch = 1;
  assert.equal(collectTraitMods([u], 'engage', { battle: b, role: 'atk', side: 'player' }).chance, 0, '第 2 次交火失效');
});

test('battle 接入③：伏击专家让防御成功后的反击伤害 ×1.25', () => {
  const seed = findDuelSeed(run => run.last.defSuccess && sumDmg(run.last.damageEvents, 'def') > 4);
  const control = duel(seed);
  const controlDmg = sumDmg(control.last.damageEvents, 'def');
  assert.ok(controlDmg > 4);
  const ambush = duel(seed, { postDefPersonal: 'T-204' });
  const buffDmg = sumDmg(ambush.last.damageEvents, 'def');
  assert.equal(ambush.last.trait.defDmgMult, 1.25);
  assert.ok(buffDmg > controlDmg, '反击伤害提高');
  // 单事件伤害取整（round）会把 1.25 倍放大到 1.2—1.35 的可见区间
  assert.ok(buffDmg >= controlDmg * 1.15 && buffDmg <= controlDmg * 1.4,
    `反击伤害倍率约 1.25（${controlDmg} → ${buffDmg}）`);
});

test('battle 接入④：复仇在队友被击毁后让进攻成功率 +5pp', () => {
  const seed = findPlayerAtkSeed(7200);
  const control = duel(seed);
  const buff = duel(seed, {
    postAtkPersonal: 'T-209',
    preEvent: (battle) => onBattleEvent(battle, 'unit_destroyed', { unit: battle.units.player[1], side: 'player' })
  });
  assert.ok(buff.last.trait.triggered.includes('T-209'));
  assert.ok(Math.abs((buff.last.atkChance - control.last.atkChance) - 0.05) < 1e-9);
});

test('battle 接入⑤：夜战专家在夜战环境提供本方全程 +6pp', () => {
  const seed = findPlayerAtkSeed(7300);
  const control = duel(seed, { flags: { nightBattle: true } });
  const night = duel(seed, { preAtkPersonal: 'T-216', flags: { nightBattle: true } });
  assert.equal(control.battle.traitFx.chanceBonus.player, 0);
  assert.equal(night.battle.traitFx.chanceBonus.player, 0.06);
  assert.equal(night.last.trait.aura.atk, 0.06);
  assert.ok(Math.abs((night.last.atkChance - control.last.atkChance) - 0.06) < 1e-9);
  const day = duel(seed, { preAtkPersonal: 'T-216' });
  assert.equal(day.last.trait.aura.atk, 0, '白天不触发');
});

test('battle 接入⑥：联军协调在多国部队提供 +3pp，单国部队无加成', () => {
  const seed = findPlayerAtkSeed(7400);
  const control = duel(seed);
  const coalition = duel(seed, { preAtkPersonal: 'T-217' });
  assert.equal(coalition.battle.traitFx.env.coalition, true);
  assert.ok(Math.abs((coalition.last.atkChance - control.last.atkChance) - 0.03) < 1e-9);

  // 单国部队：把玩家 12 名机师国籍统一 → env.coalition=false
  const single = makeState(seed);
  for (const p of single.pilots) p.nation = 'US';
  for (const u of single.units) u.nation = 'US';
  single.pilots[0].personal = ['T-217'];
  const b = createBattle(single, makeEnemy());
  assert.equal(b.traitFx.env.coalition, false, '单国部队不算多国');
  assert.equal(b.traitFx.chanceBonus.player, 0);
});

test('battle 接入⑦：铁壁/诱饵在真实 battleStep 伤害事件里生效', () => {
  const seed = findDuelSeed(run => run.last.atkSuccess && run.last.damageEvents.length > 0);
  const control = duel(seed);
  const wall = duel(seed, { postDefPersonal: 'T-203' });
  assert.ok(control.last.damageEvents.length > 0);
  assert.ok(wall.last.trait.damageReduction.length > 0, 'battle.last.trait 暴露受伤改写');
  const cEv = control.last.damageEvents.find(e => e.fromRole === 'atk');
  const wEv = wall.last.damageEvents.find(e => e.fromRole === 'atk');
  assert.ok(wEv.dmg < cEv.dmg, `铁壁降低真实伤害（${cEv.dmg} → ${wEv.dmg}）`);
});

test('battle 接入⑧：幸运在真实掷骰失败后消耗重掷；恐慌在队友阵亡后 −2pp', () => {
  const seed = findDuelSeed(run => run.last.atkSuccess === false && run.last.defSuccess === false);
  const lucky = duel(seed, { postAtkPersonal: 'T-208' });
  assert.equal(lucky.battle.traitFx.reroll.player.used, true, '真实 battleStep 触发重掷');
  assert.ok(lucky.last.trait.notes.some(n => n.includes('幸运')));

  const s2 = findPlayerAtkSeed(7500);
  const control = duel(s2);
  const panic = duel(s2, {
    postAtkPersonal: 'T-122',
    preEvent: (battle) => onBattleEvent(battle, 'unit_destroyed', { unit: battle.units.player[1], side: 'player' })
  });
  assert.ok(panic.last.trait.triggered.includes('T-122'));
  assert.ok((panic.last.atkChance - control.last.atkChance) < 0, '恐慌降低成功率');
});

test('battle 接入⑨：速射本能让进攻成功后的伤害 ×1.12；敌方激光模板进入场面判定', () => {
  const seed = findDuelSeed(run => run.last.atkSuccess && sumDmg(run.last.damageEvents, 'atk') > 4);
  const control = duel(seed);
  const buff = duel(seed, { postAtkPersonal: 'T-015' });
  assert.equal(buff.last.trait.atkDmgMult, 1.12);
  const cd = sumDmg(control.last.damageEvents, 'atk');
  const bd = sumDmg(buff.last.damageEvents, 'atk');
  assert.ok(bd > cd, `进攻成功伤害提高（${cd} → ${bd}）`);
  assert.ok(bd <= cd * 1.25, '伤害倍率不会异常放大');

  // 敌方激光模板 → 场面条件成立；普通模板 → 不成立
  const laserEnemy = makeEnemy({ id: 'BETA-LASER', name: '激光级集群', gen: 2 });
  const normalEnemy = makeEnemy();
  assert.equal(createBattle(makeState(9950), laserEnemy).traitFx.env.foeLaser.player, true);
  assert.equal(createBattle(makeState(9950), normalEnemy).traitFx.env.foeLaser.player, false);
});

test('battle 接入⑩：无机制特性时零修正（旧对局结构/随机流不受影响）', () => {  const seed = findPlayerAtkSeed(7600);
  const a = duel(seed);
  const b = duel(seed);
  assert.deepEqual(a.last.trait.triggered, []);
  assert.deepEqual(a.last.trait.notes, []);
  assert.equal(a.last.trait.atkChance, 0);
  assert.equal(a.last.trait.atkDmgMult, 1);
  assert.equal(a.last.trait.atkTl, 0);
  assert.equal(a.last.atkChance, b.last.atkChance, '同 seed 对照结果一致');
  assert.equal(a.last.outcome, b.last.outcome);

  // 完整 autoBattle（无特性）仍产出既有结果结构
  const state = makeState(7700);
  const battle = createBattle(state, makeEnemy());
  const result = autoBattle(state, battle).result;
  assert.ok(result && ['player', 'enemy', 'draw'].includes(result.winner));
  assert.ok(Array.isArray(result.playerUnits) && result.playerUnits.length === 12);
  assert.ok(result.stats.player.damage >= 0 && result.stats.enemy.damage >= 0);
  assert.ok(battle.traitFx && battle.traitFx.initialized);
});

/* ============================================================
 * 4. 非战斗系统机制（周训练 / 训练卡 / 黄格 / 维修 / 经济 / 事件）
 * ========================================================== */
test('非战斗机制：训练狂/卡片吸收/黄格嗅觉/维修直觉/军需家/士气家的真实倍率', () => {
  const state = makeState(8100);
  const p1 = { name: '甲', personal: ['T-223'], status: 'active', injuryWeeks: 0 };
  const tm = trainingMods(state, p1);
  assert.equal(tm.xpMult, 1.12);
  assert.deepEqual(tm.triggered, ['T-223']);
  // 真实公式语义：基础周经验 ×1.12
  const baseXp = 1.7 * 0.55;
  assert.ok(Math.abs(baseXp * tm.xpMult - baseXp - 0.12 * baseXp) < 1e-12);

  const rest = trainingMods(state, { name: '乙', personal: ['T-223'], status: 'active', injuryWeeks: 2 });
  assert.equal(rest.xpMult, 1, '伤病中不参训 → 不触发');
  const rested = trainingMods(state, { name: '丙', personal: ['T-229'], status: 'active', injuryWeeks: 0 });
  assert.equal(rested.stressDelta, -2, '士气家每周额外恢复 2 点压力');

  assert.equal(cardExpMods(p1).cardXpMult, 1, '训练狂不提升训练卡经验');
  assert.equal(cardExpMods({ name: '丁', personal: ['T-224'] }).cardXpMult, 1.2, '卡片吸收训练卡经验 +20%');
  assert.equal(cardExpMods({ name: '丁2', personal: ['T-230'] }).cardXpMult, 0.85, '完美主义训练卡经验 −15%');
  assert.equal(yellowTileMods({ name: '戊', personal: ['T-225'] }).yellowMult, 1.15, '黄格效率 ×1.15');

  const rep = repairMods(state, { name: 'F-4', id: 'u1' }, {});
  const withTrait = repairMods(state, { name: 'F-4', id: 'u1', traits: ['T-226'] }, {});
  assert.equal(rep.repairSpeedMult, 1);
  assert.equal(withTrait.repairSpeedMult, 1.25);
  assert.equal(withTrait.repairCostMult, 0.85);

  const eco = economyMods(state, [{ name: '甲', personal: ['T-227'] }, { name: '乙', personal: ['T-227'] }]);
  assert.equal(eco.incomeMult, 1.03, '军需家月收入 ×1.03（多台不叠加）');
  assert.equal(economyMods(state, [{ name: '甲' }]).incomeMult, 1);

  const evm = eventMods(state, { name: '甲', personal: ['T-228'] });
  assert.equal(evm.stressMult, 0.7, '事件老手压制事件压力 30%');
});

test('非战斗机制：真实 newGame 机师 + 特性分配仍可复现（seed 稳定）', () => {
  const a = newGame(20241207);
  const b = newGame(20241207);
  assert.deepEqual(a.pilots.map(p => p.personal), b.pilots.map(p => p.personal), '同 seed 新兵特性一致');
  const state = { rng: 777 };
  const r1 = rollStartingTraits(state, { preferred: 'RANGED' });
  const state2 = { rng: 777 };
  const r2 = rollStartingTraits(state2, { preferred: 'RANGED' });
  assert.deepEqual(r1, r2, '无 seed 的临时 state 仍按 rng 复现');
  assert.ok(r1.length <= 3);
  // 复现的新兵特性里可能带机制特性；collectTraitMods 不会因合法数据抛错
  for (const p of a.pilots) {
    for (const id of p.personal) assert.ok(traitById(id), `特性 ID 存在：${id}`);
    assert.doesNotThrow(() => collectTraitMods([p], 'weekly_training', { state: a }));
  }
});

/* ============================================================
 * 5. 结构 / 兼容：traitsOf / 机体特性 / 旧接口
 * ========================================================== */
test('结构：traitsOf 合并 personal + 机体 traits，未知 ID 忽略；battle.last.trait 结构稳定', () => {
  const pilot = { personal: ['T-202', 'NOPE'] };
  const unit = { personal: pilot.personal, traits: ['MT-32'] };
  const list = traitsOf(unit).map(t => t.id);
  assert.deepEqual(list, ['T-202', 'MT-32']);
  assert.equal(hasTraitKind(unit, 'firstStrike'), true);
  assert.equal(hasTraitKind(unit, 'jammer'), false);
  assert.equal(mechanicOf('MT-32'), null);

  const seed = findPlayerAtkSeed(7800);
  const last = duel(seed).last;
  for (const key of ['atkChance', 'defChance', 'atkTl', 'defTl', 'atkDmgMult', 'defDmgMult', 'triggered', 'notes']) {
    assert.ok(key in last.trait, `battle.last.trait.${key} 存在`);
  }
  assert.ok(Array.isArray(last.trait.triggered) && Array.isArray(last.trait.notes));
});

test('兼容：battle.js 只是新增 trait 字段/日志，不改既有结果字段与常量', () => {
  const seed = findPlayerAtkSeed(7900);
  const last = duel(seed).last;
  for (const key of ['round', 'phase', 'pitch', 'atkSide', 'defSide', 'atkSuccess', 'defSuccess',
    'outcome', 'atkChance', 'defChance', 'damageEvents', 'participants', 'destroyed']) {
    assert.ok(key in last, `last.${key} 保留`);
  }
  assert.equal(BATTLE_CONST.MAX_ROUNDS, 10);
  assert.equal(BATTLE_CONST.HAND_SIZE, 8);
  assert.equal(BATTLE_CONST.BREAKS_PER_PHASE, 3);
  // 旧引擎术语回归：源文件不得出现棒球用语（与 battle.test 的 TERM_AUDIT 呼应）
  const text = fs.readFileSync(path.join(ROOT, 'js/sim/trait_effects.js'), 'utf8');
  const forbidden = ['棒球', '打席', '投手', '捕手', '打线', '局数'];
  for (const w of forbidden) assert.ok(!text.includes(w), `trait_effects.js 不得含棒球词：${w}`);
});
