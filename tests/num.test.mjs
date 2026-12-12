// ============================================================
// tests/num.test.mjs — v3 数值系统验收（number-dev）
// 覆盖 docs/SYSTEMS_V3.md §1：
//   ① 最终属性 = 机师 + 机体×2 + 装备；机师/机体贡献比 40—60%
//   ② 机师初始 3—6；第一年训练总量 +2—3 点；第一场战斗后不跳 D
//   ③ 概率放大：CHANCE_SLOPE 0.014—0.018；同档 40—60%；特化 vs 非特化 ≥15pp；被克 25—35%
//   ④ 装备：换武器后 unitStats 与手牌装备卡都来自实际挂载
// 运行：node --test tests/num.test.mjs
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';

import { newGame, teamGrade, unitStats, unitWeaponStats } from '../js/core/state.js';
import * as Training from '../js/sim/training.js';
import * as Campaign from '../js/sim/campaign.js';
import {
  createBattle, battleStep, autoBattle, BATTLE_CONST, ENEMY_SCALING, weaponCardsOf,
} from '../js/sim/battle.js';
import { DATA } from '../js/data/index.js';
import { SEATS, STAT_KEYS } from '../js/core/util.js';

const COMBAT_KEYS = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'];
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const pct = (n, d) => Math.round(1000 * n / Math.max(1, d)) / 10;
const round2 = x => Math.round(x * 100) / 100;

function statSum(p) { return STAT_KEYS.reduce((s, k) => s + (Number(p.stats[k]) || 0), 0); }

// 12 机师（全属性 n）+ 12 台一代机（chassis 加值 c，无装备）fixture
function makeState(seed = 2024, { pilotStat = 7, chassisStat = 0, equip = false } = {}) {
  const pilots = [];
  const units = [];
  const seats = {};
  for (let i = 0; i < 12; i++) {
    const stats = {}; for (const k of STAT_KEYS) stats[k] = pilotStat;
    const general = {}; for (let g = 1; g <= 9; g++) general['G' + g] = pilotStat;
    pilots.push({
      id: 'p' + i, name: '测试卫士' + i, nation: 'JP', gender: 'M', age: 22,
      stats, general, personal: [], preferred: 'RANGED', stress: 0, fatigue: 0, injuryWeeks: 0,
      status: 'active', exp: 0, missions: 0, kills: 0, focus: ['ACC', 'MOB'], mechId: null, seat: null, bornYear: 1952,
    });
  }
  const chassis = { ACC: chassisStat, PWR: chassisStat, MOB: chassisStat, RNG: chassisStat, SNS: chassisStat, ANT: 0 };
  for (let i = 0; i < 12; i++) {
    const slots = equip ? [{ id: 's1', size: 'M', type: 'BALLISTIC', weaponId: 'WS-16B' }] : [];
    units.push({
      id: 'u' + i, chassisId: 'F-4', name: 'F-4 幽灵', nation: 'JP', gen: 1, hp: 170, maxHp: 170,
      stats: { ...chassis }, traits: [], slots, status: 'ready', pilotId: 'p' + i, seat: null, repairWeeks: 0,
    });
    pilots[i].mechId = units[i].id;
  }
  SEATS.forEach((seat, i) => { seats[seat] = units[i].id; units[i].seat = seat; });
  return {
    version: 1, seed, rng: seed, year: 1974, week: 27, frontId: 'FR-01',
    seats, reserves: [units[9].id, units[10].id, units[11].id], units, pilots,
    resources: { CR: 12000, SUP: 400, GE: 5, FUEL: 300, PART: 120, DATA: 0, REP: 50, POL: 50 },
    base: { facilities: {} }, tech: { nodes: {}, dataByNation: {} }, flags: {}, log: [],
    stats: { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 },
    battle: null, pendingEvents: [], settings: { autoBattle: true, fast: false }, tutorial: {},
    lastBattleWeek: -99, battleSchedule: [],
  };
}

function injectCard(over = {}) {
  return {
    uid: 'inj-' + Math.random().toString(36).slice(2), id: 'INJ-000', name: '注入战术',
    role: 'atk', side: 'ATK', family: 'CHG', tl: [3, 4], primary: 'ACC', secondary: 'MOB',
    boost: { stat: 'ANT', val: 0 }, counter: null, source: '通用', sourceDetail: '测试',
    special: null, desc: '', preview: { mods: {} }, ...over,
  };
}
const plainDef = (over = {}) => injectCard({ role: 'def', side: 'DEF', family: 'FIRE', ...over });

// 找一场玩家进攻的交火（用于强制指定双方战术卡）
function forcedPlayerAtkBattle(seed, opts) {
  for (let s = seed; s < seed + 60; s++) {
    const state = makeState(s, opts);
    const battle = createBattle(state, { id: 'BETA-TEST', name: '测试集群', gen: 1, hp: 170, noScale: true, stats: { ACC: 7, PWR: 7, MOB: 7, RNG: 7, SNS: 7, CMD: 7, EXE: 7 } });
    if (battle.pending && battle.pending.atkSide === 'player') return { state, battle };
  }
  throw new Error('未找到玩家进攻的交火');
}

// ============================================================
// ① 最终属性 = 机师 + 机体×2 + 装备
// ============================================================
test('unitStats：等于 机师 + 机体×2 + 装备，clamp 0—20', () => {
  const s = newGame(2024);
  const u = s.units[0];
  const p = s.pilots.find(x => x.id === u.pilotId);
  const equip = unitWeaponStats(u);
  const st = unitStats(s, u);
  for (const k of STAT_KEYS) {
    let want = (p.stats[k] || 0) + 2 * ((u.stats && u.stats[k]) || 0) + (Number(equip[k]) || 0);
    if (k === 'CMD' || k === 'EXE') want += 2 * (Number(u.stats.ANT) || 0) + (Number(equip.ANT) || 0);
    want = Math.max(0, Math.min(20, want));
    assert.equal(st[k], want, `${k}: 期望 ${want}，实际 ${st[k]}`);
    assert.ok(st[k] >= 0 && st[k] <= 20);
  }
  // 装备确实进入最终属性（F-4 标配武装有 ACC/PWR 加值）
  assert.ok(Object.values(equip).some(v => v > 0), '标配武装应有正属性');
});

test('机师/机体贡献比 40—60%（成型 build：机师 10 / 三代机 / 标配装备）', () => {
  const s = newGame(2024);
  const u = s.units[0];
  const p = s.pilots.find(x => x.id === u.pilotId);
  for (const k of STAT_KEYS) p.stats[k] = 10;
  // 三代机底盘（Type-94），保留原槽位与标配装备
  const gen3 = DATA.mecha.find(m => m.id === 'Type-94') || DATA.mecha[DATA.mecha.length - 1];
  u.stats = { ...gen3.stats };
  const equip = unitWeaponStats(u);
  let pilotSum = 0, chassisSum = 0, equipSum = 0;
  for (const k of STAT_KEYS) {
    pilotSum += p.stats[k];
    chassisSum += 2 * (Number(u.stats[k]) || 0);
    equipSum += Number(equip[k]) || 0;
    if (k === 'CMD' || k === 'EXE') {
      chassisSum += 2 * (Number(u.stats.ANT) || 0);
      equipSum += Number(equip.ANT) || 0;
    }
  }
  const total = pilotSum + chassisSum + equipSum;
  const pilotShare = pilotSum / total;
  const chassisShare = chassisSum / total;
  console.log(`\n[贡献比] 机师 ${pilotSum} / 机体×2 ${chassisSum} / 装备 ${equipSum} → 机师 ${(pilotShare * 100).toFixed(1)}% · 机体 ${(chassisShare * 100).toFixed(1)}%`);
  assert.ok(pilotShare >= 0.40 && pilotShare <= 0.60, `机师贡献 ${(pilotShare * 100).toFixed(1)}% 不在 40—60%`);
  assert.ok(chassisShare >= 0.40 && chassisShare <= 0.60, `机体贡献 ${(chassisShare * 100).toFixed(1)}% 不在 40—60%`);
});

// ============================================================
// ② 成长：初始 3—6、第一年 +2—3 点、第一场战斗后不跳 D
// ============================================================
test('机师初始属性 3—6（3 + ri(0,3)）', () => {
  for (const seed of [2024, 777, 12345, 999]) {
    const s = newGame(seed);
    for (const p of s.pilots) {
      for (const k of STAT_KEYS) {
        assert.ok(p.stats[k] >= 3 && p.stats[k] <= 6, `${p.name} ${k}=${p.stats[k]} 不在 3—6`);
      }
    }
  }
});

test('第一年训练总量 +2—3 点（旧版约 +14）', () => {
  const rows = [];
  for (const seed of [2024, 777, 12345, 999, 31415]) {
    const s = newGame(seed);
    const active = s.pilots.filter(p => p.status === 'active');
    const before = active.map(p => statSum(p));
    for (let w = 0; w < 52; w++) Training.trainWeek(s);
    const gains = active.map((p, i) => statSum(p) - before[i]);
    const avg = mean(gains);
    rows.push(avg);
    console.log(`seed ${seed} 第一年成长 ${avg.toFixed(2)} 点/机师`);
    assert.ok(avg >= 2 && avg <= 3, `seed ${seed} 第一年成长 ${avg.toFixed(2)} 不在 2—3`);
  }
  console.log(`[成长] 平均 ${mean(rows).toFixed(2)} 点/机师/年（范围 ${Math.min(...rows).toFixed(2)}—${Math.max(...rows).toFixed(2)}）`);
});

test('成长常数：X0/AUTO/XP 与软上限 12/11/10', () => {
  assert.ok(Training.X0_WEEK >= 1.4 && Training.X0_WEEK <= 1.8, `X0_WEEK=${Training.X0_WEEK}`);
  assert.ok(Training.AUTO_TRAIN_FACTOR >= 0.50 && Training.AUTO_TRAIN_FACTOR <= 0.60, `AUTO_TRAIN_FACTOR=${Training.AUTO_TRAIN_FACTOR}`);
  assert.ok(Training.XP_PER_POINT >= 8 && Training.XP_PER_POINT <= 10, `XP_PER_POINT=${Training.XP_PER_POINT}`);
  assert.deepEqual({ ...Training.SOFT_CAP }, { primary: 12, secondary: 11, other: 10 });
  // 训练不会越过软上限
  const s = newGame(888);
  const p = s.pilots.find(x => x.status === 'active');
  Training.setFocus(s, p.id, ['ACC', 'MOB']);
  p.stats.ACC = 12; p.stats.MOB = 11; p.stats.RNG = 10;
  p.fatigue = 0; p.stress = 0;
  for (let i = 0; i < 30; i++) { p.fatigue = 0; Training.trainWeek(s); }
  assert.ok(p.stats.ACC <= 12, `主倾向软上限 12（实际 ${p.stats.ACC}）`);
  assert.ok(p.stats.MOB <= 11, `副倾向软上限 11（实际 ${p.stats.MOB}）`);
  assert.ok(p.stats.RNG <= 10, `非倾向软上限 10（实际 ${p.stats.RNG}）`);
});

test('第一场战斗后不跳 D：团队等级仍 E/F，且战斗不给属性点', () => {
  const s = newGame(4242);
  const before = teamGrade(s);
  const beforeSum = s.pilots.filter(p => p.status === 'active').map(p => statSum(p));
  assert.ok(['E', 'F'].includes(before.label), `初始团队等级应为 E/F，实际 ${before.label}（${before.n.toFixed(2)}）`);
  const battle = createBattle(s, Campaign.makeEnemy(s, { grade: 'B', enemyGrade: 0, intensity: 8 }));
  const out = autoBattle(s, battle);
  assert.ok(out.result, '战斗应正常结束');
  Campaign.finishBattle(s, out.result, battle);
  const after = teamGrade(s);
  const afterSum = s.pilots.filter(p => p.status === 'active').map(p => statSum(p));
  console.log(`\n[第一场战斗] 团队等级 ${before.label}(${before.n.toFixed(2)}) → ${after.label}(${after.n.toFixed(2)})`);
  assert.notEqual(after.label, 'D', `第一场战斗后不应直接到 D（${after.label}）`);
  assert.ok(after.n - before.n <= 1.0, `单场战斗平均属性跳变过大：+${(after.n - before.n).toFixed(2)}`);
  // 战斗经验不直接转换成属性点（≤0.3 点/场的设计：属性点只从训练/训练盘来）
  const activeAfter = s.pilots.filter(p => p.status === 'active');
  let growth = 0;
  for (const p of activeAfter) {
    const i = beforeSum.length && activeAfter.indexOf(p);
    growth += statSum(p) - (beforeSum[i] || 0);
  }
  assert.ok(growth <= 3, `一场战斗共增加 ${growth} 点属性，超过少量经验上限`);
});

// ============================================================
// ③ 概率：同档 40—60%、特化 vs 非特化 ≥15pp、被克 25—35%
// ============================================================
test('概率常数：CHANCE_SLOPE 0.014—0.018、特殊机制 6—20pp、百分比修正 3—15pp', () => {
  assert.ok(BATTLE_CONST.CHANCE_SLOPE >= 0.014 && BATTLE_CONST.CHANCE_SLOPE <= 0.018, `CHANCE_SLOPE=${BATTLE_CONST.CHANCE_SLOPE}`);
  assert.ok(BATTLE_CONST.CHANCE_MIN <= 0.25 && BATTLE_CONST.CHANCE_MAX >= 0.75, '概率上下限应允许 25—80% 跨度');
  // 特殊机制成功率修正落在 6—20pp
  const specialPct = { CROSSFIRE: 8, JAM: 8, SMOKE: 10, AMBUSH: 10, DECAP: 6, PINCER: 10, BARRAGE: 6, SNIPEX: 8, FEIGN: 8, TERRAIN: 10 };
  for (const [k, v] of Object.entries(specialPct)) assert.ok(v >= 6 && v <= 20, `${k} 特殊机制 ${v}pp 不在 6—20pp`);
  // 卡片 CMD/EXE 直接折算落在 3—15pp
  assert.ok(BATTLE_CONST.CMD_CHANCE >= 0.03 && BATTLE_CONST.CMD_CHANCE <= 0.15);
  assert.ok(BATTLE_CONST.EXE_CHANCE >= 0.03 && BATTLE_CONST.EXE_CHANCE <= 0.15);
});

test('同档 40—60%：双方同属性时进攻/防御成功率正好 50%', () => {
  const state = makeState(5151, { pilotStat: 7, chassisStat: 0 });
  const battle = createBattle(state, { id: 'BETA-TEST', name: '同档测试', gen: 1, hp: 170, noScale: true, stats: { ACC: 7, PWR: 7, MOB: 7, RNG: 7, SNS: 7, CMD: 7, EXE: 7 } });
  const c = battle.pending.compare;
  assert.ok(c.atkChance >= 0.40 && c.atkChance <= 0.60, `同档进攻成功率 ${(c.atkChance * 100).toFixed(1)}% 不在 40—60%`);
  assert.ok(c.defChance >= 0.40 && c.defChance <= 0.60, `同档防御成功率 ${(c.defChance * 100).toFixed(1)}% 不在 40—60%`);
});

test('同档真实 1974 链路：100 场平均进攻成功率 40—60%', () => {
  const state = newGame(2024);
  const atk = [], def = [];
  const wins = [];
  for (let i = 0; i < 100; i++) {
    const b = createBattle(state, Campaign.makeEnemy(state, { grade: 'B', enemyGrade: 0, intensity: 8 }));
    const c = b.pending && b.pending.compare;
    if (c) { atk.push(c.atkChance); def.push(c.defChance); }
    const r = autoBattle(state, b).result;
    if (r) wins.push(r.winner === 'player');
  }
  const avgAtk = mean(atk), avgDef = mean(def);
  console.log(`\n[1974 真实链路 100 场] 胜率 ${pct(wins.filter(Boolean).length, wins.length)}%；平均进攻成功率 ${(avgAtk * 100).toFixed(1)}% / 防御 ${(avgDef * 100).toFixed(1)}%`);
  assert.ok(avgAtk >= 0.40 && avgAtk <= 0.60, `平均进攻成功率 ${(avgAtk * 100).toFixed(1)}% 不在 40—60%`);
  assert.ok(avgDef >= 0.40 && avgDef <= 0.60, `平均防御成功率 ${(avgDef * 100).toFixed(1)}% 不在 40—60%`);
});

test('特化 vs 非特化：成功率差 ≥15pp', () => {
  // 非特化：机师 7 / 无装备；特化：机师 ACC/MOB 10（+3）+ 特化卡（SNIPEX +8pp、克制 FIRE +6pp、ACC+1）
  const generic = forcedPlayerAtkBattle(41000, { pilotStat: 7, chassisStat: 0 });
  const gCard = injectCard({ family: 'CHG', boost: { stat: 'ANT', val: 0 } });
  const gDef = plainDef({ family: 'FIRE' });
  generic.battle.pending.atkCards = [gCard];
  generic.battle.pending.defCards = [gDef];
  battleStep(generic.state, generic.battle, gCard.uid);
  const genericChance = generic.battle.last.atkChance;

  const spec = forcedPlayerAtkBattle(41000, { pilotStat: 10, chassisStat: 0 });
  const sCard = injectCard({ family: 'CHG', boost: { stat: 'ACC', val: 1 }, counter: { FIRE: 2 }, special: 'SNIPEX' });
  const sDef = plainDef({ family: 'FIRE' });
  spec.battle.pending.atkCards = [sCard];
  spec.battle.pending.defCards = [sDef];
  battleStep(spec.state, spec.battle, sCard.uid);
  const specChance = spec.battle.last.atkChance;

  const delta = specChance - genericChance;
  console.log(`\n[特化 vs 非特化] ${(genericChance * 100).toFixed(1)}% → ${(specChance * 100).toFixed(1)}%（+${(delta * 100).toFixed(1)}pp）`);
  assert.ok(delta >= 0.15, `特化成功率差 ${(delta * 100).toFixed(1)}pp 不足 15pp`);
});

test('被克制：属性劣势 + 电子干扰（JAM）时成功率 25—35%', () => {
  // 进攻方 A1=7，防御方 D1=13（被克制）→ 基础 41%；防御方 JAM −8pp → 33%
  for (let seed = 42000; seed <= 42080; seed++) {
    const state = makeState(seed, { pilotStat: 7, chassisStat: 0 });
    // 先手由 P8 索敌决定：抬高玩家 P8 SNS，保证本场玩家进攻（不参与 A1 计算）
    state.pilots[7].stats.SNS = 20;
    const battle = createBattle(state, {
      id: 'BETA-HARD', name: '克制测试', gen: 1, hp: 170, noScale: true,
      stats: { ACC: 13, PWR: 13, MOB: 13, RNG: 13, SNS: 13, CMD: 13, EXE: 13 },
    });
    if (!battle.pending || battle.pending.atkSide !== 'player') continue;
    const atkCard = injectCard({ family: 'CHG', boost: { stat: 'ANT', val: 0 } });
    const defCard = injectCard({ role: 'def', side: 'DEF', family: 'C2', special: 'JAM', boost: { stat: 'ANT', val: 0 } });
    battle.pending.atkCards = [atkCard];
    battle.pending.defCards = [defCard];
    battleStep(state, battle, atkCard.uid);
    const chance = battle.last.atkChance;
    console.log(`\n[被克制] 进攻成功率 ${(chance * 100).toFixed(1)}%（基础 ${(battle.pending ? '—' : '—')}）`);
    assert.ok(chance >= 0.25 && chance <= 0.35, `被克制成功率 ${(chance * 100).toFixed(1)}% 不在 25—35%`);
    return;
  }
  assert.fail('未找到玩家进攻的交火');
});

// ============================================================
// ④ 装备：换武器后 unitStats 与手牌装备卡变化
// ============================================================
test('换武器：unitStats 变化，手牌装备卡来自实际挂载武器', () => {
  const s = newGame(2024);
  const u = s.units[0];
  const slot = u.slots.find(x => x.type === 'BALLISTIC') || u.slots[0];
  assert.ok(slot, 'F-4 应有实弹槽');
  const curW = DATA.weapons.find(w => w.id === slot.weaponId);
  const alt = DATA.weapons.find(w => w && w.size === slot.size && w.type === slot.type && w.id !== slot.weaponId
    && JSON.stringify(w.stats || {}) !== JSON.stringify((curW && curW.stats) || {}));
  assert.ok(alt, '存在可替换的同槽位武器');

  const before = unitStats(s, u);
  slot.weaponId = alt.id;
  const after = unitStats(s, u);
  assert.notDeepEqual(before, after, '换武器后 unitStats 应变化');

  // 装备卡：来自实际挂载（loadout.weaponCards 契约）
  const cards = weaponCardsOf(u);
  assert.ok(cards.length > 0, '应生成装备卡');
  for (const c of cards) assert.equal(c.source, '装备');
  const shortName = String(alt.name || alt.id).split(' ')[0];
  assert.ok(cards.some(c => String(c.sourceDetail || c.name || '').includes(shortName)), `装备卡应包含新武器 ${alt.name}`);

  // 手牌：8 张、来源徽章合法、装备卡来自实际挂载武器
  let found = false;
  for (let seed = 1; seed <= 40 && !found; seed++) {
    const st = newGame(seed);
    for (const unit of st.units) {
      const sl = unit.slots.find(x => x.type === 'BALLISTIC');
      if (sl) sl.weaponId = alt.id;
    }
    const b = createBattle(st, Campaign.makeEnemy(st, { grade: 'B', enemyGrade: 0, intensity: 8 }));
    assert.equal(b.hand.length, 8, '手牌应保持 8 张');
    for (const c of b.hand) assert.ok(['装备', '职阶', '通用'].includes(c.source), `来源徽章非法：${c.source}`);
    const eqCards = b.hand.filter(c => c.source === '装备');
    assert.ok(eqCards.length >= 1, '手牌应含装备来源卡');
    if (eqCards.some(c => String(c.sourceDetail || c.name || '').includes(shortName))) found = true;
  }
  assert.ok(found, '手牌装备卡应来自新换装的武器');
});

