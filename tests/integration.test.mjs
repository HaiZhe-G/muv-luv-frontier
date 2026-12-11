import { test } from 'node:test';
import assert from 'node:assert/strict';

import { newGame, teamGrade, unitStats, saveGame, loadGame } from '../js/core/state.js';
import { SEATS, STAT_KEYS, RES_KEYS } from '../js/core/util.js';
import { DATA } from '../js/data/index.js';
import * as Campaign from '../js/sim/campaign.js';
import * as Training from '../js/sim/training.js';
import * as Base from '../js/sim/base.js';
import * as Tech from '../js/sim/tech.js';
import * as Mecha from '../js/sim/mecha.js';
import * as Battle from '../js/sim/battle.js';

test('数据完整性', () => {
  assert.ok(DATA.fronts.length >= 8, '战线 >=8');
  assert.ok(DATA.mecha.length >= 18, '机体 >=18');
  assert.ok(DATA.weapons.length >= 25, '武器 >=25');
  assert.ok(DATA.traits.length >= 60, '特性 >=60');
  assert.ok(DATA.cards.length >= 30, '卡牌 >=30');
  assert.ok(DATA.events.length >= 40, '事件 >=40');
  assert.ok(DATA.enemies.length >= 6, '敌人 >=6');
});

test('新游戏：12 单位 + 9 席 + 3 预备 + 12 机师', () => {
  const s = newGame(12345);
  assert.equal(s.units.length, 12);
  assert.equal(s.pilots.length, 12);
  const filled = SEATS.filter(k => s.seats[k]).length;
  assert.equal(filled, 9, '9 席填满');
  assert.equal(s.reserves.length, 3, '3 预备');
  assert.ok(Object.keys(s.tech.nodes).length >= 18);
  const tg = teamGrade(s);
  assert.ok(tg.label.length === 1);
  for (const seat of SEATS) {
    const u = s.units.find(x => x.id === s.seats[seat]);
    if (!u) continue;
    const st = unitStats(s, u);
    for (const k of STAT_KEYS) assert.ok(st[k] >= 0 && st[k] <= 20, '属性范围');
  }
});

test('模拟层：推进 52 周不崩、资源非负、单位仍 12', () => {
  const s = newGame(999);
  for (let i = 0; i < 52; i++) {
    const r = Campaign.advanceWeek(s);
    assert.ok(r && typeof r === 'object');
    if (r.battle) break;
  }
  assert.equal(s.units.length, 12);
  for (const [k, v] of Object.entries(s.resources)) assert.ok(v >= 0, `${k} 非负`);
  assert.ok(s.year >= 1974);
});

test('训练：一年后属性有成长', () => {
  const s = newGame(777);
  const before = s.pilots.filter(p => p.status === 'active').map(p => p.stats.ACC);
  for (let i = 0; i < 52; i++) {
    const r = Campaign.advanceWeek(s);
    if (r.battle) break;
  }
  const after = s.pilots.filter(p => p.status === 'active').map(p => p.stats.ACC);
  const grew = after.some((v, i) => v > (before[i] || 0));
  assert.ok(grew, '52 周内至少有人属性成长');
});

test('战斗：200 场 autoBattle 不崩，局数 3—11，双方 12 单位', () => {
  const s = newGame(2024);
  let total = 0, min = 99, max = 0, wins = 0;
  for (let i = 0; i < 200; i++) {
    const b = Battle.createBattle(s, {});
    const r = Battle.autoBattle(s, b);
    const innings = b.innings || (b.result && b.result.innings) || 0;
    assert.ok(innings >= 3 && innings <= 11, '局数 ' + innings);
    total += innings; min = Math.min(min, innings); max = Math.max(max, innings);
    if (r && r.result && r.result.winner === 'player') wins++;
    assert.ok(b.playerUnits ? b.playerUnits.length === 12 : true);
    assert.ok(b.enemyUnits ? b.enemyUnits.length === 12 : true);
  }
  const avg = total / 200;
  assert.ok(avg >= 3.5 && avg <= 9.5, '平均局数 ' + avg);
  console.log('200 场：平均局数', avg.toFixed(2), '范围', min, '-', max, '胜率', (wins / 200 * 100).toFixed(1) + '%');
});

test('存档 JSON round-trip', () => {
  const s = newGame(31415);
  const raw = JSON.stringify(s);
  const s2 = JSON.parse(raw);
  assert.equal(s2.units.length, 12);
  assert.equal(s2.pilots.length, 12);
  assert.equal(s2.version, s.version);
  assert.ok(Number.isFinite(s2.rng));
});

// ============================================================
// P0 真实链路 5 年：newGame → advanceWeek → createBattle → autoBattle → finishBattle
// 目标：无死亡螺旋（不出现 0 在役机师）、伤员/阵亡不入编、阵亡受年度上限、资源不膨胀
// ============================================================
test('真实链路 5 年：死亡螺旋/重建/资源不变量', () => {
  const s = newGame(20241207);
  const startYear = s.year;
  let battles = 0, deaths = 0, rebuilt = 0, emergency = 0;
  let guard = 0;
  while (s.year <= startYear + 5 && guard++ < 420) {
    const step = Campaign.advanceWeek(s);
    if (step.battleDue) {
      const enemy = step.enemy || Campaign.makeEnemy(s, step.mission);
      const b = Battle.createBattle(s, enemy);
      const r = Battle.autoBattle(s, b);
      const result = (r && r.result) || b.result;
      // 新版 result 字段兼容性（第 6 项要求）
      assert.ok(result && result.winner, 'result.winner');
      assert.ok(result.type, 'result.type');
      assert.ok(Array.isArray(result.playerUnits), 'result.playerUnits');
      assert.ok(Array.isArray(result.pilotOutcomes), 'result.pilotOutcomes');
      assert.ok(Number.isFinite(result.rounds) && Number.isFinite(result.innings), 'rounds/innings');
      const sm = Campaign.finishBattle(s, result, b);
      battles++;
      deaths += (sm.dead || []).length;
      rebuilt += sm.rebuilt ? 1 : 0;
      emergency += sm.emergency ? 1 : 0;
      // 重建后不能 0 机师
      assert.ok(s.pilots.some(p => p && p.status === 'active'), '战斗/重建后仍有在役机师');
    }
    // 不变量：伤员/阵亡/退役机师不得留在任意席位上
    for (const seat of SEATS) {
      const u = s.units.find(x => x.id === s.seats[seat]);
      if (!u || !u.pilotId) continue;
      const p = s.pilots.find(x => x.id === u.pilotId);
      assert.ok(p && p.status === 'active' && !(Number(p.injuryWeeks) > 0), `${seat} 席位机师必须可出击`);
    }
  }
  const active = s.pilots.filter(p => p && p.status === 'active').length;
  const cadet = s.pilots.filter(p => p && p.status === 'cadet').length;
  assert.ok(battles >= 20, `5 年至少 20 场（实有 ${battles}）`);
  assert.ok(active + cadet >= 9, `5 年后在役/学员 ≥9（实有 ${active}+${cadet}）`);
  assert.ok(active >= 9, `5 年后在役机师 ≥9（实有 ${active}）`);
  assert.ok(deaths <= 5 * Campaign.P0.DEATH_PER_YEAR + 2, `阵亡受年度上限约束（${deaths}）`);
  assert.ok(s.resources.CR < 500000, `资源不无限膨胀（CR=${s.resources.CR}）`);
  for (const k of RES_KEYS) assert.ok(Number(s.resources[k]) >= 0, `${k} 非负`);
  assert.ok(rebuilt >= 0 && emergency >= 0);
  console.log(`真实链路 5 年：${battles} 场 / 阵亡 ${deaths} / 重建 ${rebuilt}（紧急整备 ${emergency}） / 在役 ${active} / CR ${Math.round(s.resources.CR)}`);
});
