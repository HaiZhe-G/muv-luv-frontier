// ============================================================
// tests/battle.test.mjs — 战场交战 v2 引擎/界面测试（node:test）
// 运行：node --test tests/battle.test.mjs
// 覆盖 BATTLE_REDESIGN.md 与 BALANCE_BATTLE.md（R1—R9）：
// 交火/回合/阶段/受挫、集结与对比、8 张手牌、来源徽章、特殊机制、
// 双方独立掷骰与双方伤害、战线崩溃、术语 0 棒球词、
// TL/CMD/EXE/counter 生效、空席 debuff、0 参战席兜底、阵亡率、难度曲线、卡牌选择率。
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createBattle, battleStep, autoBattle, battleLog, snapshot,
  BATTLE_CONST, BATTLE_TUNING, ENEMY_SCALING, ADVANCE_TABLE, SPECIAL_META, OUTCOMES, OUTCOME_LABEL,
} from '../js/sim/battle.js';
import { newGame } from '../js/core/state.js';
import { DATA } from '../js/data/index.js';
import * as Campaign from '../js/sim/campaign.js';
import { trainWeek } from '../js/sim/training.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SEATS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];

// 必须全程避免的棒球词汇（BATTLE_REDESIGN §0）
const FORBIDDEN = [
  '棒球', '打席', '上半局', '下半局', '出局', '本垒', '一垒', '二垒', '三垒', '垒包',
  '跑者', '全垒打', '短打', '打带跑', '投手', '捕手', '内野', '外野', '安打', '打击率',
  '比分', '球员', '打线', '局数', '三振', '保送', '盗垒', '牺牲打', '双杀', '触击', '满垒',
];
function findForbidden(text) {
  const hit = [];
  for (const w of FORBIDDEN) if (String(text).includes(w)) hit.push(w);
  return hit;
}
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const pct = (n, d) => Math.round(1000 * n / Math.max(1, d)) / 10;

// ---------- fixture：12 机师（N=7）+ 12 台一代机（HP 170） ----------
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
    base: { facilities: {} }, tech: { nodes: {}, dataByNation: {} }, flags: {}, log: [],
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
function runBattle(seed, battleIndex = 0, enemy = makeEnemy()) {
  const state = makeState(seed); state.stats.battles = battleIndex;
  const battle = createBattle(state, enemy);
  const out = autoBattle(state, battle);
  return { state, battle, result: out.result };
}

// ---------- 真实链路辅助：按真实赛程 + campaign.makeEnemy ----------
const GRADE_OF = g => (g === 'S' ? 2 : g === 'A' ? 1 : g === 'B' ? 0 : -1);
function realMissions(state, year, count) {
  const sched = Campaign.buildScheduleForYear(state, year);
  const grades = sched.map(m => m.grade);
  const out = [];
  for (let i = 0; i < count; i++) {
    const grade = grades[i % Math.max(1, grades.length)] || 'B';
    out.push({ id: `T-${year}-${i}-${grade}`, grade, enemyGrade: GRADE_OF(grade), intensity: 8 });
  }
  return out;
}

// ---------- 参考部队：真实战役玩家强度（低训练 + 年代机体） ----------
const SEAT_PRIMARY = { P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR', P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG' };
function eraState(seed, year, weeks, chassisId) {
  const s = newGame(seed);
  for (let i = 0; i < weeks; i++) {
    for (const p of s.pilots) {
      const u = s.units.find(x => x.id === p.mechId);
      const st = p.seat || (u ? u.seat : null);
      const pr = st ? SEAT_PRIMARY[st] : 'ACC';
      p.focus = st ? [pr, 'ACC'] : ['ACC', 'MOB'];
    }
    trainWeek(s);
  }
  const m = DATA.mecha.find(x => x.id === chassisId);
  if (m) for (const u of s.units) {
    u.chassisId = m.id; u.name = m.name; u.gen = m.gen; u.maxHp = m.hp; u.hp = m.hp;
    u.stats = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...m.stats };
  }
  s.year = year; s.week = 1; s.frontId = 'FR-01';
  return s;
}

// ---- 构造注入用卡（引擎结算只看字段，不看 preview） ----
function injectCard(over = {}) {
  return {
    uid: 'inj-' + Math.random().toString(36).slice(2), id: 'INJ-000', name: '注入战术',
    role: 'atk', side: 'ATK', family: 'CHG', tl: [3, 4], primary: 'ACC', secondary: 'MOB',
    // ANT 不在引擎攻/防折算里：作为「无加成」基线卡的占位属性
    boost: { stat: 'ANT', val: 0 }, counter: null, source: '通用', sourceDetail: '测试',
    special: null, desc: '', preview: { mods: {} }, ...over,
  };
}
const PLAIN_DEF = () => injectCard({ role: 'def', side: 'DEF', family: 'CHG' });

// ============================================================
// 1. 结构与接口
// ============================================================
test('createBattle：双方各 12 单位，回合/阶段/集结/对比/8 张手牌齐备', () => {
  const state = makeState(1001);
  const battle = createBattle(state, makeEnemy());
  assert.equal(battle.units.player.length, 12);
  assert.equal(battle.units.enemy.length, 12);
  assert.equal(battle.playerUnits.length, 12);
  assert.equal(battle.enemyUnits.length, 12);
  assert.equal(battle.round, 1);
  assert.equal(battle.innings, 1);
  assert.ok(['first', 'second'].includes(battle.phase));
  assert.equal(battle.breaks, 0);
  assert.ok(Array.isArray(battle.log) && battle.log.length > 0);
  assert.ok(battle.pending, '首个交火应已准备');
  const p = battle.pending;
  assert.ok(p.compare, 'pending.compare 必须存在');
  for (const key of ['A1', 'D1', 'A2', 'D2', 'atkChance', 'defChance', 'cmdDiff']) {
    assert.equal(typeof p.compare[key], 'number', `compare.${key}`);
  }
  assert.ok(p.compare.atkChance >= BATTLE_CONST.CHANCE_MIN && p.compare.atkChance <= BATTLE_CONST.CHANCE_MAX);
  assert.ok(p.compare.defChance >= BATTLE_CONST.CHANCE_MIN && p.compare.defChance <= BATTLE_CONST.CHANCE_MAX);
  assert.ok(Array.isArray(p.atkDraw.draws) && Array.isArray(p.defDraw.draws));
  assert.equal(battle.hand.length, BATTLE_CONST.HAND_SIZE, '玩家手牌 8 张');
  for (const card of battle.hand) {
    assert.ok(['装备', '职阶', '通用'].includes(card.source), `卡牌来源徽章：${card.source}`);
    assert.equal(typeof card.sourceDetail, 'string');
    assert.ok(card.preview && card.preview.mods, '每张卡带 preview.mods');
    assert.equal(typeof card.preview.mods.atkChance, 'number');
    assert.equal(typeof card.preview.mods.defChance, 'number');
    assert.ok(card.preview.source);
  }
  // 参战单位是抽中的出击席单位，且每方至少 1 个
  assert.ok(p.atkParticipants.length >= 1 && p.atkParticipants.length <= 5);
  assert.ok(p.defParticipants.length >= 1 && p.defParticipants.length <= 5);
});

test('battleStep：选牌结算一次交火；先有对比面板，后选牌；不修改 state', () => {
  const state = makeState(2002);
  const battle = createBattle(state, makeEnemy());
  const before = JSON.stringify(state);
  const compare = battle.pending.compare;
  assert.ok(compare && battle.hand.length === 8);
  const card = battle.hand[0];
  const out = battleStep(state, battle, card.uid);
  assert.equal(typeof out.done, 'boolean');
  if (!out.done) {
    assert.equal(battle.pitch, 1, '应结算 1 次交火');
    assert.ok(battle.last, '应写入 battle.last');
    assert.ok([OUTCOMES.BREAKTHROUGH, OUTCOMES.COUNTERED, OUTCOMES.CLASH, OUTCOMES.DISENGAGE].includes(battle.last.outcome));
    assert.equal(typeof battle.last.atkSuccess, 'boolean');
    assert.equal(typeof battle.last.defSuccess, 'boolean');
    assert.ok(Array.isArray(battle.last.damageEvents));
    assert.ok(battle.pending, '应准备好下一次交火');
    assert.equal(battle.hand.length, 8);
  }
  assert.equal(JSON.stringify(state), before, 'battleStep 不得改 state');
});

test('autoBattle：完整场次输出 result，字段兼容 campaign', () => {
  const { battle, result } = runBattle(3003);
  assert.ok(result);
  assert.ok(['player', 'enemy', 'draw'].includes(result.winner));
  assert.ok(['annihilation', 'collapse', 'decision'].includes(result.type));
  assert.equal(result.rounds, battle.round);
  assert.equal(result.innings, battle.round);
  assert.ok(result.rounds >= 1 && result.rounds <= BATTLE_CONST.MAX_ROUNDS);
  assert.equal(result.playerUnits.length, 12);
  assert.equal(result.enemyUnits.length, 12);
  assert.equal(typeof result.kills.player, 'number');
  assert.equal(typeof result.kills.enemy, 'number');
  assert.equal(typeof result.deaths.player, 'number');
  assert.equal(typeof result.injured.player, 'number');
  assert.ok(Array.isArray(result.pilotOutcomes));
  assert.ok(result.stats.player.damage > 0 && result.stats.enemy.damage > 0, '双方都应造成伤害');
  assert.ok(result.summary.includes('回合') && !findForbidden(result.summary).length);
});

test('快照 snapshot：含回合/阶段/受挫/对比/推进带', () => {
  const state = makeState(8888);
  const battle = createBattle(state, makeEnemy());
  const snap = snapshot(battle);
  assert.ok(snap);
  assert.equal(snap.round, 1);
  assert.ok(['first', 'second'].includes(snap.phase));
  assert.equal(typeof snap.breaks, 'number');
  assert.ok(snap.compare);
  assert.ok(snap.player.total === 12 && snap.enemy.total === 12);
  assert.ok(Array.isArray(snap.advance.player) && Array.isArray(snap.advance.enemy));
  assert.equal(snap.hand.length, 8);
});

// ============================================================
// 2. 术语：0 棒球词
// ============================================================
test('术语检查：引擎/UI/卡牌数据与本场日志无棒球词', () => {
  for (const rel of ['js/sim/battle.js', 'js/ui/battle.js', 'js/data/cards.js']) {
    const file = path.join(ROOT, rel);
    const text = fs.readFileSync(file, 'utf8');
    const hits = findForbidden(text);
    assert.deepEqual(hits, [], `${rel} 出现棒球词：${hits.join('、')}`);
  }
  const { battle } = runBattle(4242);
  const allText = battle.log.map(l => l.text).join('\n');
  assert.deepEqual(findForbidden(allText), [], '战斗日志出现棒球词');
  for (const c of DATA.cards) {
    assert.deepEqual(findForbidden((c.name || '') + (c.desc || '') + (c.sourceDetail || '')), [], `卡牌 ${c.id} 含棒球词`);
  }
});

// ============================================================
// 3. 战术卡与特殊机制
// ============================================================
test('卡池：56+ 张、每张有 source、至少 16 张特殊机制卡', () => {
  assert.ok(DATA.cards.length >= 56, `卡池 ${DATA.cards.length} 张，应 ≥56`);
  for (const c of DATA.cards) {
    assert.ok(['装备', '职阶', '通用'].includes(c.source), `${c.id} source 非法：${c.source}`);
    assert.equal(typeof c.sourceDetail, 'string');
  }
  const specials = DATA.cards.filter(c => c.special);
  assert.ok(specials.length >= 16, `特殊机制卡 ${specials.length} 张，应 ≥16`);
  const keys = new Set(specials.map(c => c.special));
  assert.ok(keys.size >= 10, `特殊机制种类 ${keys.size}，应 ≥10`);
  for (const k of keys) assert.ok(SPECIAL_META[k], `引擎未实现特殊机制 ${k}`);
});

test('8 张手牌里特殊机制卡 1—3 张（不再固定 ≥2），每张有预览', () => {
  for (const seed of [11, 22, 33, 44, 55]) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    assert.equal(battle.hand.length, 8);
    const specials = battle.hand.filter(c => c.special);
    assert.ok(specials.length >= 1 && specials.length <= 3, `seed ${seed} 特殊卡 ${specials.length} 张（应为 1—3）`);
    for (const c of specials) {
      assert.ok(c.preview.specialText.length > 0);
      assert.ok(c.preview.specialText.includes(SPECIAL_META[c.special].name) || c.preview.specialText.includes('：'));
    }
  }
});

test('特殊机制逐条结算：16 种 special 都能被引擎执行且写入 last', () => {
  const keys = Object.keys(SPECIAL_META);
  assert.ok(keys.length >= 16);
  for (const key of keys) {
    const state = makeState(7000 + keys.indexOf(key));
    const battle = createBattle(state, makeEnemy());
    const plain = PLAIN_DEF();
    const isAtkHand = !!(battle.pending && (battle.pending.atkSide === 'player'));
    const testCard = injectCard({
      role: isAtkHand ? 'atk' : 'def', side: isAtkHand ? 'ATK' : 'DEF',
      family: 'C2', tl: [4, 7], primary: 'CMD', special: key,
    });
    if (isAtkHand) {
      battle.pending.atkCards = [testCard, ...battle.pending.atkCards.slice(0, 7)];
      battle.pending.defCards = [plain];
    } else {
      battle.pending.defCards = [testCard];
      battle.pending.atkCards = [plain];
    }
    assert.doesNotThrow(() => battleStep(state, battle, testCard.uid), `special ${key} 结算崩溃`);
    const last = battle.last;
    assert.ok(last, `special ${key} 未产生 last`);
    const usedKey = isAtkHand ? last.atkSpecial : last.defSpecial;
    assert.equal(usedKey, key, `special ${key} 未被使用（实际 ${usedKey}）`);
    assert.ok(Array.isArray(last.damageEvents));
  }
});

// ============================================================
// 4. 对比 / 双方独立掷骰 / 四种结果 / 双方伤害
// ============================================================
test('对比与成功率：A1/D1/A2/D2 与 clamp 公式一致，且成功率在 15%—90%', () => {
  const state = makeState(5151);
  const battle = createBattle(state, makeEnemy());
  const c = battle.pending.compare;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const atk = BATTLE_CONST.CHANCE_BASE + BATTLE_CONST.CHANCE_SLOPE * (c.A1 - c.D1);
  const def = BATTLE_CONST.CHANCE_BASE + BATTLE_CONST.CHANCE_SLOPE * (c.D2 - c.A2);
  assert.ok(Math.abs(c.atkChance - clamp(atk, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX)) < 1e-9);
  assert.ok(Math.abs(c.defChance - clamp(def, BATTLE_CONST.CHANCE_MIN, BATTLE_CONST.CHANCE_MAX)) < 1e-9);
  assert.ok(BATTLE_CONST.CHANCE_SLOPE >= 0.014 && BATTLE_CONST.CHANCE_SLOPE <= 0.018, 'CHANCE_SLOPE 目标 0.014—0.018（v3 概率放大）');
  assert.ok(BATTLE_CONST.CHANCE_MIN >= 0.10 && BATTLE_CONST.CHANCE_MAX <= 0.95);
});

test('四种交战结果都会出现，且结果与双方掷骰一致', () => {
  const seen = new Set();
  let withBothDamage = 0, withAtkDamage = 0, withDefDamage = 0, steps = 0;
  for (const seed of [101, 202, 303, 404, 505, 606]) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    for (let i = 0; i < 40 && !battle.result; i++) {
      const r = battleStep(state, battle, null);
      steps++;
      const last = battle.last;
      if (!last) break;
      seen.add(last.outcome);
      if (last.atkSuccess && !last.defSuccess) assert.equal(last.outcome, OUTCOMES.BREAKTHROUGH);
      if (!last.atkSuccess && last.defSuccess) assert.equal(last.outcome, OUTCOMES.COUNTERED);
      if (last.atkSuccess && last.defSuccess) assert.equal(last.outcome, OUTCOMES.CLASH);
      if (!last.atkSuccess && !last.defSuccess) assert.equal(last.outcome, OUTCOMES.DISENGAGE);
      const atkDmg = last.damageEvents.filter(e => e.fromRole === 'atk').length;
      const defDmg = last.damageEvents.filter(e => e.fromRole === 'def').length;
      if (atkDmg) withAtkDamage++;
      if (defDmg) withDefDamage++;
      if (atkDmg && defDmg) withBothDamage++;
      if (r.done) break;
    }
  }
  for (const key of Object.values(OUTCOMES)) assert.ok(seen.has(key), `未出现结果 ${key}`);
  assert.ok(steps > 50);
  assert.ok(withAtkDamage > 0, '应出现进攻伤害');
  assert.ok(withDefDamage > 0, '应出现防御反击伤害');
  assert.ok(withBothDamage > 0, '应出现双方同时造成伤害的交火');
});

test('突破推进：突入单位进入推进带，满带/IV 触发核心打击并归零', () => {
  let sawAdvance = false, sawCore = 0;
  for (const seed of [11, 22, 33, 44, 55]) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    for (let i = 0; i < 70 && !battle.result; i++) {
      battleStep(state, battle, null);
      const last = battle.last;
      if (last && last.advance && last.advance.R > 0) {
        sawAdvance = true;
        if (last.coreStrike && last.coreStrike.length) {
          sawCore++;
          assert.equal(battle.runners[last.atkSide].length, 0, '核心打击后突破梯队应归零');
        }
        for (const mv of last.breakerMoves) {
          assert.deepEqual(findForbidden(mv.text), [], '推进文案含棒球词');
        }
      }
    }
  }
  assert.ok(sawAdvance, '应出现突破推进');
  assert.ok(sawCore > 0, '应出现核心打击');
});

// ============================================================
// 5. 平衡：真实 campaign.makeEnemy 链路（BALANCE_BATTLE R9）
// ============================================================
test('1974 真实 makeEnemy 链路：200 场胜率 40—60%、回合 5—8、5—8 占比 ≥60%、10 回合 ≤15%', () => {
  const seeds = [2024, 777, 12345];
  const N = 200;
  const rows = [];
  let zeroParticipation = 0, badHand = 0;
  for (const seed of seeds) {
    const s = newGame(seed);
    const missions = realMissions(s, 1974, Math.ceil(N / seeds.length) + 1);
    for (let i = 0; i < Math.ceil(N / seeds.length) && rows.length < N; i++) {
      const b = createBattle(s, Campaign.makeEnemy(s, missions[i]));
      if (b.hand.length !== 8) badHand++;
      for (const card of b.hand) assert.ok(card.source && card.preview);
      const p0 = b.pending;
      if (!p0 || p0.atkParticipants.length === 0 || p0.defParticipants.length === 0) zeroParticipation++;
      const r = autoBattle(s, b).result;
      rows.push(r);
      assert.deepEqual(findForbidden(b.log.map(l => l.text).join('\n')), []);
      for (const u of [...r.playerUnits, ...r.enemyUnits]) assert.ok(u.hp >= 0);
      assert.ok(b.pitch <= b.result.rounds * 2 * BATTLE_CONST.MAX_ENGAGEMENTS_PER_PHASE + 2, `交火数 ${b.pitch} 超限`);
    }
  }
  const n = rows.length;
  const win = pct(rows.filter(r => r.winner === 'player').length, n);
  const rounds = rows.map(r => r.rounds);
  const meanRounds = mean(rounds);
  const in58 = pct(rounds.filter(r => r >= 5 && r <= 8).length, n);
  const r10 = pct(rounds.filter(r => r >= 10).length, n);
  const dmgP = Math.round(mean(rows.map(r => r.stats.player.damage)));
  const dmgE = Math.round(mean(rows.map(r => r.stats.enemy.damage)));
  const deaths = mean(rows.map(r => r.deaths.player));
  const engagements = mean(rows.map(r => r.pitches));
  console.log(`\n[1974 真实 makeEnemy 链路 ${n} 场] 胜率 ${win}%；回合均值 ${meanRounds.toFixed(2)}；5—8 回合 ${in58}%；10 回合 ${r10}%`);
  console.log(`  双方伤害 我方 ${dmgP} / BETA ${dmgE}；阵亡/场 ${deaths.toFixed(2)}；交火/场 ${engagements.toFixed(1)}；0 参战席 ${zeroParticipation}`);
  assert.ok(win >= 40 && win <= 60, `胜率应在 40%—60%，实际 ${win}%`);
  assert.ok(meanRounds >= 5 && meanRounds <= 8, `回合均值应在 5—8，实际 ${meanRounds.toFixed(2)}`);
  assert.ok(in58 >= 60, `5—8 回合占比应 ≥60%，实际 ${in58}%`);
  assert.ok(r10 <= 15, `10 回合占比应 ≤15%，实际 ${r10}%`);
  assert.ok(dmgP > 0 && dmgE > 0, '双方都应造成伤害');
  assert.ok(deaths <= 1.5, `阵亡/场过高：${deaths.toFixed(2)}`);
  assert.ok(engagements >= 40 && engagements <= 90, `交火/场应在 40—90，实际 ${engagements.toFixed(1)}`);
  assert.equal(zeroParticipation, 0, '不得出现 0 参战席空交火');
  assert.equal(badHand, 0, '每场手牌都应为 8 张');
}, { timeout: 240000 });

test('跨年份曲线（真实 makeEnemy 链路）：1974/1985/2001 各 100 场，无断崖', () => {
  // v3 成长变慢（第一年 +2—3 点）：年代对应训练改为「到该年为至的累计周数」，
  // 否则 20 周只是新兵，不再代表“该年代常规部队”。
  const plan = [
    { year: 1974, weeks: 0, chassis: 'F-4', label: '1974 新编成 F-4' },
    { year: 1985, weeks: 11 * 52, chassis: 'F-4', label: '1985 常规 F-4/11年' },
    { year: 2001, weeks: 27 * 52, chassis: 'Type-94', label: '2001 常规 Type-94/27年' },
  ];
  const seeds = [2024, 777, 12345];
  const out = [];
  for (const p of plan) {
    const rows = [];
    for (const seed of seeds) {
      const st = eraState(seed, p.year, p.weeks, p.chassis);
      const missions = realMissions(st, p.year, Math.ceil(100 / seeds.length) + 1);
      for (let i = 0; i < Math.ceil(100 / seeds.length) && rows.length < 100; i++) {
        const r = autoBattle(st, createBattle(st, Campaign.makeEnemy(st, missions[i]))).result;
        if (r) rows.push(r);
      }
    }
    const n = rows.length;
    const rounds = rows.map(r => r.rounds);
    out.push({
      label: p.label, n,
      win: pct(rows.filter(r => r.winner === 'player').length, n),
      meanRounds: +mean(rounds).toFixed(2),
      in58: pct(rounds.filter(r => r >= 5 && r <= 8).length, n),
      r10: pct(rounds.filter(r => r >= 10).length, n),
      dmgP: Math.round(mean(rows.map(r => r.stats.player.damage))),
      dmgE: Math.round(mean(rows.map(r => r.stats.enemy.damage))),
      deaths: +mean(rows.map(r => r.deaths.player)).toFixed(2),
    });
  }
  console.log('\n[跨年份曲线 / 真实 makeEnemy]');
  console.log('| 场景 | N | 胜率% | 回合 | 5—8回合% | 10回合% | 我伤 | 敌伤 | 阵亡/场 |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const r of out) console.log(`| ${r.label} | ${r.n} | ${r.win} | ${r.meanRounds} | ${r.in58} | ${r.r10} | ${r.dmgP} | ${r.dmgE} | ${r.deaths} |`);
  for (const r of out) {
    assert.ok(r.win >= 35 && r.win <= 80, `${r.label} 胜率 ${r.win}% 超出 35—80`);
    assert.ok(r.meanRounds <= 9.7, `${r.label} 回合均值 ${r.meanRounds} 过长`);
    assert.ok(r.dmgP > 0 && r.dmgE > 0, '双方都应造成伤害');
  }
  assert.ok(out[0].win >= 40, `1974 胜率 ${out[0].win}% 过低（断崖）`);
  assert.ok(out[2].win >= 40, `2001 胜率 ${out[2].win}% 过低（断崖）`);
  assert.ok(out[2].r10 <= 35, `2001 10 回合占比 ${out[2].r10}% 过高`);
  assert.ok(out[0].in58 >= 50 && out[1].in58 >= 45, '早中期 5—8 回合占比不足');
}, { timeout: 240000 });

test('等级曲线 C/B/A/S（真实 makeEnemy）：C>B>A>S 单调、不出现 A/S 断崖', () => {
  const eras = [
    { year: 1974, weeks: 0, chassis: 'F-4', label: '1974 新编成' },
    { year: 1995, weeks: 21 * 52, chassis: 'Type-89', label: '1995 常规' },
    { year: 2001, weeks: 27 * 52, chassis: 'Type-94', label: '2001 常规' },
  ];
  const seeds = [2024, 777, 12345];
  const matrix = [];
  for (const e of eras) {
    const row = { label: e.label, grades: {} };
    for (const grade of ['C', 'B', 'A', 'S']) {
      const rows = [];
      for (const seed of seeds) {
        const st = eraState(seed, e.year, e.weeks, e.chassis);
        for (let i = 0; i < 14; i++) {
          const mission = { id: `GC-${e.year}-${grade}-${seed}-${i}`, grade, enemyGrade: GRADE_OF(grade), intensity: 8 };
          const r = autoBattle(st, createBattle(st, Campaign.makeEnemy(st, mission))).result;
          if (r) rows.push(r);
        }
      }
      row.grades[grade] = pct(rows.filter(r => r.winner === 'player').length, rows.length);
    }
    matrix.push(row);
  }
  console.log('\n[难度等级曲线 C/B/A/S（真实 makeEnemy，I8）]');
  console.log('| 场景 | C | B | A | S |');
  console.log('|---|---|---|---|---|');
  for (const r of matrix) console.log(`| ${r.label} | ${r.grades.C}% | ${r.grades.B}% | ${r.grades.A}% | ${r.grades.S}% |`);
  for (const r of matrix) {
    const g = r.grades;
    assert.ok(g.C >= 55, `${r.label} C 级胜率 ${g.C}% 过低`);
    assert.ok(g.C >= g.B - 12, `${r.label} C(${g.C}) 应 ≥ B(${g.B})（容差 12pp）`);
    assert.ok(g.B >= g.A - 12, `${r.label} B(${g.B}) 应 ≥ A(${g.A})（容差 12pp）`);
    assert.ok(g.A >= g.S - 12, `${r.label} A(${g.A}) 应 ≥ S(${g.S})（容差 12pp）`);
    assert.ok(g.A >= 10, `${r.label} A 级胜率 ${g.A}% 出现断崖`);
    assert.ok(g.S >= 5, `${r.label} S 级胜率 ${g.S}% 出现断崖`);
  }
}, { timeout: 240000 });

// ============================================================
// 6. 阵亡率 / 空席（BALANCE_BATTLE R1/R6 + QA_BATTLE）
// ============================================================
test('击坠两段骰：G8=G9=7 时单台被毁阵亡率约 7%（2%—12%），每场 ≤1.2 人', () => {
  let destroyed = 0, deaths = 0, battles = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { result } = runBattle(seed, seed);
    destroyed += result.player.destroyed;
    deaths += result.deaths.player;
    battles++;
  }
  const ratio = deaths / Math.max(1, destroyed);
  console.log(`\n[击坠两段骰] ${battles} 场：被毁 ${destroyed} 台，阵亡 ${deaths} 人 → 单台阵亡率 ${(ratio * 100).toFixed(1)}%；阵亡/场 ${(deaths / battles).toFixed(2)}`);
  assert.ok(ratio >= 0.02 && ratio <= 0.12, `单台被毁阵亡率 ${(ratio * 100).toFixed(1)}% 不在 2%—12%（INJ_BASE=${BATTLE_CONST.INJ_BASE}, DEATH_BASE=${BATTLE_CONST.DEATH_BASE}）`);
  assert.ok(deaths / battles <= 1.2, `阵亡/场 ${(deaths / battles).toFixed(2)} 过高`);
  assert.ok(BATTLE_CONST.INJ_BASE <= 0.50 && BATTLE_CONST.DEATH_BASE <= 0.20, '两段骰常数应已下调');
});

test('空席：缺编席位进抽签池并真实吃 debuff（属性 −3 / TL −2），不会 0 参战', () => {
  let sawEmpty = false;
  for (let seed = 1; seed <= 24; seed++) {
    const state = makeState(seed);
    // 人为制造 2 个空席位（机体大破），保留 3 台预备
    state.units[0].status = 'destroyed'; state.units[0].hp = 0;
    state.units[1].status = 'destroyed'; state.units[1].hp = 0;
    const battle = createBattle(state, makeEnemy());
    for (let step = 0; step < 30 && !battle.result; step++) {
      const p = battle.pending;
      if (!p) break;
      assert.ok(p.atkParticipants.length >= 1 && p.defParticipants.length >= 1, '任何交火都不得 0 参战');
      if (p.atkDraw.draws.some(d => d.empty) || p.defDraw.draws.some(d => d.empty)) {
        sawEmpty = true;
        if (p.compare.atkEmpty) {
          assert.equal(p.compare.atkEmptyCount, p.atkDraw.draws.filter(d => d.empty).length, '空席计数');
          assert.equal(p.compare.tlAtkPenalty, BATTLE_CONST.EMPTY_TL_DEBUFF, '空席 TL 惩罚');
          assert.ok(p.atkParticipants.length < p.atkDraw.draws.length, '空席不得计入参战');
        }
        if (p.compare.defEmpty) {
          assert.equal(p.compare.defEmptyCount, p.defDraw.draws.filter(d => d.empty).length, '空席计数');
          assert.equal(p.compare.tlDefPenalty, BATTLE_CONST.EMPTY_TL_DEBUFF, '空席 TL 惩罚');
          assert.ok(p.defParticipants.length < p.defDraw.draws.length, '空席不得计入参战');
        }
      }
      battleStep(state, battle, null);
    }
  }
  assert.ok(sawEmpty, '缺编席位应能进入抽签池（此前 empty 恒 false）');
});

// ============================================================
// 7. 死数值修复：TL / CMD / EXE / counter / DRONE / TERRAIN / DATALINK
// ============================================================
function forcedPlayerAtkBattle(seed) {
  for (let s = seed; s < seed + 30; s++) {
    const state = makeState(s);
    const battle = createBattle(state, makeEnemy());
    if (battle.pending && battle.pending.atkSide === 'player') return { state, battle };
  }
  throw new Error('未找到玩家进攻的对局');
}
test('TL/CMD/EXE 不再是死属性：卡牌加成真实进入 TL / 成功率', () => {
  const run = (seedBase, boost) => {
    const { state, battle } = forcedPlayerAtkBattle(seedBase);
    const card = injectCard({ boost, family: 'C2' });
    battle.pending.atkCards = [card, ...battle.pending.atkCards];
    battle.pending.defCards = [PLAIN_DEF()];
    battleStep(state, battle, card.uid);
    return battle.last;
  };
  // TL：TL+1 卡（同种子同 RNG，基础掷骰一致）
  let tlPlain = null, tlCard = null;
  for (let seed = 30001; seed <= 30030; seed++) {
    tlPlain = run(seed, { stat: 'ANT', val: 0 });
    tlCard = run(seed, { stat: 'TL', val: 1 });
    if (tlCard.atkTL !== tlPlain.atkTL) break;
  }
  assert.ok(tlCard.atkTL >= tlPlain.atkTL + 1 || tlCard.atkTL === BATTLE_CONST.TL_MAX, `TL 卡未进入 TL：${tlPlain.atkTL} → ${tlCard.atkTL}`);
  assert.ok(tlCard.atkChance > tlPlain.atkChance, 'TL 加成应提高成功率');
  // CMD / EXE：直接折算成功率（同种子同 RNG → 差值精确等于常数）
  let cmdPlain = null, cmdCard = null;
  for (let seed = 30101; seed <= 30130; seed++) {
    cmdPlain = run(seed, { stat: 'ANT', val: 0 });
    cmdCard = run(seed, { stat: 'CMD', val: 1 });
    if (Math.abs(cmdCard.atkChance - cmdPlain.atkChance - BATTLE_CONST.CMD_CHANCE) < 1e-9) break;
  }
  assert.ok(Math.abs((cmdCard.atkChance - cmdPlain.atkChance) - BATTLE_CONST.CMD_CHANCE) < 1e-9, `CMD 加成未进入成功率：${cmdCard.atkChance} vs ${cmdPlain.atkChance}`);
  let exePlain = null, exeCard = null;
  for (let seed = 30201; seed <= 30230; seed++) {
    exePlain = run(seed, { stat: 'ANT', val: 0 });
    exeCard = run(seed, { stat: 'EXE', val: 1 });
    if (Math.abs(exeCard.atkChance - exePlain.atkChance - BATTLE_CONST.EXE_CHANCE) < 1e-9) break;
  }
  assert.ok(Math.abs((exeCard.atkChance - exePlain.atkChance) - BATTLE_CONST.EXE_CHANCE) < 1e-9, `EXE 加成未进入成功率：${exeCard.atkChance} vs ${exePlain.atkChance}`);
  assert.equal(cmdCard.cardBoost.atk.CMD, 1);
  assert.equal(exeCard.cardBoost.atk.EXE, 1);
});

test('counter 克制生效：克制对方战术族时 +3pp×点数命中、+6%×点数伤害', () => {
  const run = (seedBase, counter) => {
    const { state, battle } = forcedPlayerAtkBattle(seedBase);
    const card = injectCard({ counter });
    battle.pending.atkCards = [card, ...battle.pending.atkCards];
    battle.pending.defCards = [injectCard({ role: 'def', side: 'DEF', family: 'FIRE' })];
    battleStep(state, battle, card.uid);
    return battle.last;
  };
  const plain = run(31001, null);
  const hit = run(31001, { FIRE: 2 });
  const miss = run(31001, { GUARD: 2 });
  assert.ok(Math.abs((hit.atkChance - plain.atkChance) - 0.06) < 1e-9, `克制命中加成错误：${hit.atkChance} vs ${plain.atkChance}`);
  assert.ok(Math.abs(miss.atkChance - plain.atkChance) < 1e-9, '未克制不应加成');
  assert.equal(hit.counter.atk.chance, 0.06);
  assert.equal(hit.counter.atk.dmgMult, 1.12);
});

test('维修无人机（DRONE）只治疗、不造成伤害（QA_BATTLE P2-1）', () => {
  for (let seed = 32001; seed <= 32030; seed++) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    const playerRole = battle.pending.atkSide === 'player' ? 'atk' : 'def';
    const drone = injectCard({ role: playerRole, side: playerRole === 'atk' ? 'ATK' : 'DEF', special: 'DRONE', family: 'C2' });
    const plain = injectCard({ role: playerRole === 'atk' ? 'def' : 'atk', side: playerRole === 'atk' ? 'DEF' : 'ATK', family: 'CHG' });
    if (playerRole === 'atk') { battle.pending.atkCards = [drone]; battle.pending.defCards = [plain]; }
    else { battle.pending.defCards = [drone]; battle.pending.atkCards = [plain]; }
    battleStep(state, battle, drone.uid);
    const last = battle.last;
    const playerDmg = last.damageEvents.filter(e => e.fromSide === 'player' && !e.self).length;
    assert.equal(playerDmg, 0, '维修无人机使用方不应造成伤害');
    assert.ok(last.atkSpecial === 'DRONE' || last.defSpecial === 'DRONE');
    return;
  }
  assert.fail('未完成 DRONE 测试');
});

test('地形利用（TERRAIN）仅防御方可用且 D1+1 生效（数据/引擎一致）', () => {
  for (const c of DATA.cards) {
    if (c.special === 'TERRAIN') assert.equal(c.side, 'DEF', `${c.id} 地形利用应为防御方专用`);
  }
  for (let seed = 33001; seed <= 33040; seed++) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    if (battle.pending.atkSide === 'player') continue; // 需要玩家防御
    const baseD1 = battle.pending.compare.D1;
    const terrain = injectCard({ role: 'def', side: 'DEF', special: 'TERRAIN', family: 'RECON' });
    battle.pending.defCards = [terrain];
    battle.pending.atkCards = [injectCard({ role: 'atk', side: 'ATK' })];
    battleStep(state, battle, terrain.uid);
    const last = battle.last;
    assert.equal(last.defSpecial, 'TERRAIN');
    assert.ok(Math.abs(last.D1 - (baseD1 + 1)) < 1e-9, `TERRAIN 应使 D1 +1：${baseD1} → ${last.D1}`);
    assert.ok(last.defChance > 0);
    return;
  }
  assert.fail('未完成 TERRAIN 测试');
});

test('数据链（DATALINK）：成功率与 TL+1 真正生效并暴露层数（QA_BATTLE P2-3）', () => {
  for (let seed = 34001; seed <= 34040; seed++) {
    const { state, battle } = forcedPlayerAtkBattle(seed);
    const dl = injectCard({ role: 'atk', side: 'ATK', special: 'DATALINK', family: 'C2', boost: { stat: 'TL', val: 1 } });
    battle.pending.atkCards = [dl, ...battle.pending.atkCards];
    battle.pending.defCards = [PLAIN_DEF()];
    battleStep(state, battle, dl.uid);
    const pending = battle.pending;
    if (!pending) return; // 战斗恰好结束则跳过
    const layer = pending.atkSide === 'player' ? pending.compare.tlAtkBonus : pending.compare.tlDefBonus;
    assert.ok(layer >= 1, '数据链的 TL+1 应进入下一交火 compare');
    assert.ok((pending.compare.datalinkLayers.atk || 0) + (pending.compare.datalinkLayers.def || 0) >= 1, '应暴露数据链层数');
    assert.ok(pending.compare.persistentNotes.length >= 1, 'compare 应暴露数据链说明');
    battleStep(state, battle, null);
    if (battle.last) {
      const consumed = pending.atkSide === 'player' ? battle.last.tlBonus.atk : battle.last.tlBonus.def;
      assert.ok((consumed || 0) >= 1, 'resolveEngagement 应消费 tlBonus');
      assert.ok(battle.last.persistentNotes.length >= 1, '战报应包含数据链说明');
    }
    return;
  }
  assert.fail('未完成 DATALINK 测试');
});

// ============================================================
// 8. 结算文案 / 平衡常数 / autoPick / 确定性
// ============================================================
test('结算摘要理由与结束类型一致：collapse 不写成「12 单位全灭」（QA_BATTLE P1-3）', () => {
  let sawCollapse = false;
  for (let seed = 1; seed <= 40 && !sawCollapse; seed++) {
    const { result } = runBattle(seed, seed);
    if (!result) continue;
    if (result.type === 'collapse') {
      sawCollapse = true;
      assert.ok(result.summary.includes('战线崩溃'), `collapse 摘要应含“战线崩溃”：${result.summary}`);
      assert.ok(!result.summary.includes('全灭'), `collapse 摘要不应写“全灭”：${result.summary}`);
      assert.ok(result.reason && result.reason.includes('战线崩溃'));
      assert.ok(result.player.destroyed < 12 && result.enemy.destroyed < 12, 'collapse 时双方常仍有存活');
    } else if (result.type === 'decision') {
      assert.ok(result.summary.includes('回合上限'), `decision 摘要应含“回合上限”：${result.summary}`);
    } else if (result.type === 'annihilation') {
      assert.ok(result.summary.includes('全灭'), 'annihilation 摘要应含“全灭”');
    }
  }
  assert.ok(sawCollapse, '应出现 collapse 结局');
});

test('平衡常数与调参口径：死亡/伤害/难度/阶段上限', () => {
  assert.ok(BATTLE_CONST.INJ_BASE === 0.45, `INJ_BASE=${BATTLE_CONST.INJ_BASE}`);
  assert.ok(BATTLE_CONST.DEATH_BASE === 0.16, `DEATH_BASE=${BATTLE_CONST.DEATH_BASE}`);
  assert.ok(BATTLE_TUNING.dmgScale >= 0.35 && BATTLE_TUNING.dmgScale <= 0.42, `dmgScale=${BATTLE_TUNING.dmgScale}`);
  assert.ok(ENEMY_SCALING.hp2001 >= 1.20 && ENEMY_SCALING.hp2001 <= 1.30, `hp2001=${ENEMY_SCALING.hp2001}`);
  assert.ok(ENEMY_SCALING.stat2001 >= 1.10 && ENEMY_SCALING.stat2001 <= 1.20, `stat2001=${ENEMY_SCALING.stat2001}`);
  assert.ok(ENEMY_SCALING.tierPenalty >= 0.88 && ENEMY_SCALING.tierPenalty <= 0.93, `tierPenalty=${ENEMY_SCALING.tierPenalty}`);
  assert.ok(ENEMY_SCALING.intensityStat >= 0.020 && ENEMY_SCALING.intensityHp >= 0.018, '烈度应约翻倍');
  assert.equal(BATTLE_CONST.MAX_ENGAGEMENTS_PER_PHASE, 6);
  assert.equal(BATTLE_CONST.HAND_SIZE, 8);
  assert.equal(BATTLE_CONST.BREAKS_PER_PHASE, 3);
  assert.equal(BATTLE_CONST.MAX_ROUNDS, 10);
});

test('autoPick：特殊卡不再 99% 必选，普通卡参与竞争', () => {
  let special = 0, total = 0;
  const specialsSeen = new Set();
  for (let seed = 35001; seed <= 35040; seed++) {
    const state = makeState(seed);
    const battle = createBattle(state, makeEnemy());
    let steps = 0;
    while (!battle.result && steps < 200) {
      battleStep(state, battle, null);
      steps++;
      const last = battle.last;
      if (!last) continue;
      const card = last.atkSide === 'player' ? last.atkCard : last.defCard;
      if (!card) continue;
      total++;
      if (card.special) { special++; specialsSeen.add(card.special); }
    }
  }
  const specialShare = special / Math.max(1, total);
  console.log(`\n[autoPick] 玩家选牌 ${total} 次：特殊卡 ${(specialShare * 100).toFixed(1)}%（不同特殊机制 ${specialsSeen.size} 种）`);
  assert.ok(specialShare <= 0.95, `特殊卡占比 ${(specialShare * 100).toFixed(1)}% 仍接近必选`);
  assert.ok(1 - specialShare >= 0.05, '普通卡应至少占 5%（此前 ≈0%）');
  assert.ok(specialsSeen.size >= 5, '特殊机制应有多种被使用');
}, { timeout: 180000 });

test('确定性：相同种子+状态 → 相同结果', () => {
  const a = runBattle(7777, 0);
  const b = runBattle(7777, 0);
  assert.equal(a.result.winner, b.result.winner);
  assert.equal(a.result.rounds, b.result.rounds);
  assert.equal(a.result.pitches, b.result.pitches);
  assert.equal(battleLog(a.battle).length, battleLog(b.battle).length);
});

test('createBattle：推进 state.rng，同一存档连战种子不重复', () => {
  const state = makeState(6006);
  const seeds = [];
  for (let i = 0; i < 5; i++) { const b = createBattle(state, {}); seeds.push(b.seed); autoBattle(state, b); }
  assert.equal(new Set(seeds).size, 5);
  assert.ok(Number.isFinite(state.rng));
});

test('敌方年份分级与 noScale 显式模板', () => {
  const s74 = makeState(7001); s74.year = 1974;
  const b74 = createBattle(s74, {});
  for (const u of b74.enemyUnits) assert.ok(u.tier <= 1);
  const s01 = makeState(7002); s01.year = 2001;
  const b01 = createBattle(s01, {});
  assert.ok(b01.enemyUnits.some(u => u.tier >= 2));
  // 年份缩放主要体现在 BETA 属性上（HP 总量按等级带 / 我方规模校准）
  const avgStat = arr => arr.reduce((a, u) => a + u.stats.ACC + u.stats.PWR + u.stats.RNG, 0) / arr.length;
  assert.ok(avgStat(b01.enemyUnits) > avgStat(b74.enemyUnits) * 1.1, '2001 敌方属性应明显高于 1974');
  const bs = createBattle(makeState(7003), makeEnemy());
  assert.ok(bs.enemyUnits.every(u => u.maxHp === 170), 'noScale 显式模板不应被等级带改写');
});

test('卡池与 R4 表：概率和为 100，四档齐全（内部仍用 I—IV 表示）', () => {
  assert.equal(ADVANCE_TABLE.length, 7);
  for (const row of ADVANCE_TABLE) {
    assert.equal(row.p.length, 4);
    assert.equal(row.p.reduce((s, x) => s + x, 0), 100);
  }
  assert.ok(BATTLE_TUNING.dmgScale > 0);
});

// ============================================================
// 9. UI 模块导出可 import（无需 DOM）
// ============================================================
test('js/ui/battle.js 导出 renderBattle / openBattleModal / closeBattleModal', async () => {
  const mod = await import('../js/ui/battle.js');
  assert.equal(typeof mod.renderBattle, 'function');
  assert.equal(typeof mod.openBattleModal, 'function');
  assert.equal(typeof mod.closeBattleModal, 'function');
  const fakeRoot = { innerHTML: '' };
  assert.doesNotThrow(() => mod.renderBattle(fakeRoot, null, null, {}));
  assert.ok(fakeRoot.innerHTML.length > 0);
});
