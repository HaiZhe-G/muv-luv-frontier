// tools/balance/tuning_probe.mjs — 调参沙箱：在运行时修改可变的调参对象（BATTLE_TUNING / ENEMY_SCALING），
// 用同一批场景量化每条建议的预期影响。不修改任何源码文件。
// 运行：node tools/balance/tuning_probe.mjs
import { newGame } from '../../js/core/state.js';
import { createBattle, battleStep, BATTLE_TUNING, ENEMY_SCALING, BATTLE_CONST } from '../../js/sim/battle.js';
import { makeEnemy, buildScheduleForYear } from '../../js/sim/campaign.js';
import { trainWeek } from '../../js/sim/training.js';
import { DATA } from '../../js/data/index.js';

const SEAT_PRIMARY = { P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR', P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG' };
function seatOf(s, p) { if (p.seat) return p.seat; const u = s.units.find(x => x.id === p.mechId); return u ? u.seat : null; }
function focus(s) { for (const p of s.pilots) { const st = seatOf(s, p); const pr = st ? SEAT_PRIMARY[st] : 'ACC'; p.focus = st ? [pr, 'ACC'] : ['ACC', 'MOB']; } }
const cache = new Map();
function eraState(seed, year, weeks, chassisId) {
  const key = `${seed}|${year}|${weeks}|${chassisId}`;
  if (cache.has(key)) return cache.get(key);
  const s = newGame(seed);
  for (let i = 0; i < weeks; i++) { focus(s); trainWeek(s); }
  const m = DATA.mecha.find(x => x.id === chassisId);
  for (const u of s.units) {
    u.chassisId = m.id; u.name = m.name; u.gen = m.gen; u.maxHp = m.hp; u.hp = m.hp;
    u.stats = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...m.stats };
  }
  s.year = year; s.week = 1; s.frontId = 'FR-01';
  cache.set(key, s);
  return s;
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const pct = (n, d) => (100 * n / d).toFixed(1);
function runOne(st, enemy) {
  const b = createBattle(st, enemy);
  let steps = 0;
  while (!b.result && steps < 500) { battleStep(st, b, null); steps++; }
  return b.result;
}
// 场景定义：{name, year, weeks, chassis, grade, intensity, N}
const SCEN = [
  { name: '1974新兵', year: 1974, weeks: 0, chassis: 'F-4', grade: 'B', intensity: 8, N: 80 },
  { name: '1974练度中', year: 1974, weeks: 80, chassis: 'F-4', grade: 'B', intensity: 8, N: 80 },
  { name: '1985常规', year: 1985, weeks: 80, chassis: 'F-14', grade: 'A', intensity: 8, N: 80 },
  { name: '2001精锐', year: 2001, weeks: 300, chassis: 'F-22', grade: 'B', intensity: 8, N: 80 },
  { name: '2001精锐S', year: 2001, weeks: 300, chassis: 'F-22', grade: 'S', intensity: 10, N: 80 },
];
const SEEDS = [2024, 777, 12345, 555];
function measure(scen) {
  const rows = [];
  for (const seed of SEEDS) {
    const st = eraState(seed, scen.year, scen.weeks, scen.chassis);
    st.ident = 0;
    const sched = buildScheduleForYear(st, scen.year);
    const goalGrade = scen.grade;
    const enemyGrade = goalGrade === 'S' ? 2 : goalGrade === 'A' ? 1 : goalGrade === 'B' ? 0 : -1;
    for (let i = 0; i < scen.N / SEEDS.length; i++) {
      const mission = { id: `t-${scen.name}-${i}`, grade: goalGrade, enemyGrade, intensity: scen.intensity };
      const r = runOne(st, makeEnemy(st, mission));
      if (!r) continue;
      rows.push(r);
    }
  }
  const n = rows.length;
  return {
    win: +pct(rows.filter(r => r.winner === 'player').length, n),
    rounds: +mean(rows.map(r => r.rounds)).toFixed(2),
    max10: +pct(rows.filter(r => r.rounds >= 10).length, n),
    decision: +pct(rows.filter(r => r.type === 'decision').length, n),
    dmgP: Math.round(mean(rows.map(r => r.stats.player.damage))),
    dmgE: Math.round(mean(rows.map(r => r.stats.enemy.damage))),
  };
}
const baseT = { ...BATTLE_TUNING };
const baseE = { ...ENEMY_SCALING };
function reset() { Object.assign(BATTLE_TUNING, baseT); Object.assign(ENEMY_SCALING, baseE); }
function apply(v) {
  reset();
  if (v.dmgScale) BATTLE_TUNING.dmgScale = v.dmgScale;
  if (v.coreScale) BATTLE_TUNING.coreScale = v.coreScale;
  if (v.collapseHpRatio != null) BATTLE_TUNING.collapseHpRatio = v.collapseHpRatio;
  if (v.collapseUnits != null) BATTLE_TUNING.collapseUnits = v.collapseUnits;
  if (v.hp2001) ENEMY_SCALING.hp2001 = v.hp2001;
  if (v.stat2001) ENEMY_SCALING.stat2001 = v.stat2001;
  if (v.intensityHp) ENEMY_SCALING.intensityHp = v.intensityHp;
  if (v.intensityStat) ENEMY_SCALING.intensityStat = v.intensityStat;
}
const VARIANTS = [
  { name: 'V0 基线', v: {} },
  { name: 'V1 dmgScale .30→.36', v: { dmgScale: 0.36 } },
  { name: 'V2 dmgScale .30→.42', v: { dmgScale: 0.42 } },
  { name: 'V3 hp2001 1.6→1.3 / stat 1.35→1.2', v: { hp2001: 1.30, stat2001: 1.20 } },
  { name: 'V4 collapse 12%→6%', v: { collapseHpRatio: 0.06 } },
  { name: 'V5 intensity ×2 (hp .02 / stat .024)', v: { intensityHp: 0.02, intensityStat: 0.024 } },
  { name: 'V6 组合: dmg .36 + hp1.3/stat1.2', v: { dmgScale: 0.36, hp2001: 1.30, stat2001: 1.20 } },
  { name: 'V7 组合: dmg .40 + hp1.25/stat1.15 + int .02', v: { dmgScale: 0.40, hp2001: 1.25, stat2001: 1.15, intensityHp: 0.02, intensityStat: 0.024 } },
];
console.log('V0 基线常数: dmgScale', baseT.dmgScale, 'collapseHpRatio', baseT.collapseHpRatio, 'hp2001', baseE.hp2001, 'stat2001', baseE.stat2001);
const header = ['场景', ...SCEN.map(s => s.name)];
console.log('\n===== 胜率（%）=====');
console.log('| 变体 | ' + SCEN.map(s => s.name).join(' | ') + ' |');
console.log('|' + '---|'.repeat(SCEN.length + 1));
const results = {};
for (const v of VARIANTS) {
  apply(v.v);
  const row = SCEN.map(s => measure(s));
  results[v.name] = row;
  console.log(`| ${v.name} | ${row.map(r => r.win).join(' | ')} |`);
}
console.log('\n===== 回合均值 / 10回合% / 判定% / 双方伤害 =====');
for (const v of VARIANTS) {
  const row = results[v.name];
  console.log(`\n[${v.name}]`);
  for (let i = 0; i < SCEN.length; i++) {
    const r = row[i];
    console.log(`  ${SCEN[i].name}: R ${r.rounds} | 10回合 ${r.max10}% | 判定 ${r.decision}% | dmg ${r.dmgP}/${r.dmgE}`);
  }
}
reset();
console.log('\n（已恢复所有常数；本脚本未修改任何源码文件）');
