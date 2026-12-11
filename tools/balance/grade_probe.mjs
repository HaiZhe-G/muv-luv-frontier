// 诊断：各年代 S/A 级任务的敌方构成与总 HP；intensity 曲线
import { newGame } from '../../js/core/state.js';
import { createBattle, battleStep } from '../../js/sim/battle.js';
import { makeEnemy, buildScheduleForYear } from '../../js/sim/campaign.js';
import { trainWeek } from '../../js/sim/training.js';
import { DATA } from '../../js/data/index.js';

const SEAT_PRIMARY = { P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR', P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG' };
function seatOf(s, p) { if (p.seat) return p.seat; const u = s.units.find(x => x.id === p.mechId); return u ? u.seat : null; }
function focus(s) { for (const p of s.pilots) { const st = seatOf(s, p); const pr = st ? SEAT_PRIMARY[st] : 'ACC'; p.focus = st ? [pr, 'ACC'] : ['ACC', 'MOB']; } }
function mk(seed, year, weeks, chassisId) {
  const s = newGame(seed);
  for (let i = 0; i < weeks; i++) { focus(s); trainWeek(s); }
  const m = DATA.mecha.find(x => x.id === chassisId);
  for (const u of s.units) {
    u.chassisId = m.id; u.name = m.name; u.gen = m.gen; u.maxHp = m.hp; u.hp = m.hp;
    u.stats = { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...m.stats };
  }
  s.year = year; s.week = 1; s.frontId = 'FR-01';
  return s;
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function run(st, mission, intensity) {
  const enemy = makeEnemy(st, { ...mission, intensity });
  const b = createBattle(st, enemy);
  const enemyHp = b.enemyUnits.reduce((a, u) => a + u.maxHp, 0);
  const enemyPwr = mean(b.enemyUnits.map(u => u.stats.PWR));
  const enemyComps = [...new Set(b.enemyUnits.map(u => u.templateName))];
  const playerHp = b.playerUnits.reduce((a, u) => a + u.maxHp, 0);
  let steps = 0;
  while (!b.result && steps < 400) { battleStep(st, b, null); steps++; }
  const r = b.result;
  return { win: r.winner === 'player', dmgP: r.stats.player.damage, enemyHp, playerHp, enemyPwr, rounds: r.rounds, comps: enemyComps, type: r.type, lostP: r.player.destroyed, lostE: r.enemy.destroyed };
}
for (const [tag, year, weeks, chassis] of [
  ['1974 norm', 1974, 80, 'F-4'], ['1978 norm', 1978, 80, 'F-4'], ['1983 norm', 1983, 120, 'Type-82'],
  ['1985 norm', 1985, 80, 'F-14'], ['1995 norm', 1995, 80, 'F-16'], ['1995 ace', 1995, 300, 'Type-94'],
  ['2001 norm', 2001, 80, 'Type-94'], ['2001 ace', 2001, 300, 'F-22'],
]) {
  for (const grade of ['S', 'A', 'B', 'C']) {
    const enemyGrade = grade === 'S' ? 2 : grade === 'A' ? 1 : grade === 'B' ? 0 : -1;
    const rows = [];
    for (const seed of [2024, 777, 12345, 555]) {
      const st = mk(seed, year, weeks, chassis);
      for (let i = 0; i < 15; i++) rows.push(run(st, { id: `s-${tag}-${grade}-${i}`, grade, enemyGrade, intensity: 8 }, 8));
    }
    console.log(`${tag} ${grade}: win ${(100 * rows.filter(r => r.win).length / rows.length).toFixed(1)}% | enemyHp ${Math.round(mean(rows.map(r => r.enemyHp)))} playerHp ${Math.round(mean(rows.map(r => r.playerHp)))} | dmgP ${Math.round(mean(rows.map(r => r.dmgP)))} | enemyPWR ${mean(rows.map(r => r.enemyPwr)).toFixed(1)} | R ${mean(rows.map(r => r.rounds)).toFixed(2)} | lost ${mean(rows.map(r => r.lostP)).toFixed(1)}/${mean(rows.map(r => r.lostE)).toFixed(1)} | ${rows[0].comps.join('/')}`);
  }
}
// intensity 曲线（1974 新兵、2001 ace）
console.log('\nintensity 曲线:');
for (const [tag, year, weeks, chassis] of [['1974 rookie', 1974, 0, 'F-4'], ['2001 ace', 2001, 300, 'F-22']]) {
  const st = mk(2024, year, weeks, chassis);
  const sched = buildScheduleForYear(st, year);
  for (const I of [1, 3, 5, 7, 10]) {
    const rows = [];
    for (const seed of [2024, 777, 12345, 555]) {
      const s2 = mk(seed, year, weeks, chassis);
      for (let i = 0; i < 20; i++) {
        const mission = { ...sched[i % sched.length], intensity: I };
        rows.push(run(s2, mission, I));
      }
    }
    console.log(`  ${tag} I${I}: win ${(100 * rows.filter(r => r.win).length / rows.length).toFixed(1)}% | enemyHp ${Math.round(mean(rows.map(r => r.enemyHp)))} dmgP ${Math.round(mean(rows.map(r => r.dmgP)))} R ${mean(rows.map(r => r.rounds)).toFixed(2)}`);
  }
}
