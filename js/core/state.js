// 游戏状态：初始存档、存档读写、团队等级、单位属性
import { DATA } from '../data/index.js';
import { pickPortrait } from '../data/assets.js';
import {
  clamp, avg, sum, uid, ri, pick, shuffle, rng, dateLabel,
  N_MAX, SEATS, STAT_KEYS, grade
} from './util.js';

const SAVE_KEY = 'muvluv_frontier_save_v1';
const VERSION = 1;
const NATIONS = ['US', 'SU', 'JP', 'EU', 'CN', 'IL', 'UN'];
const NATION_WEIGHT = [3, 2, 2, 2, 1, 1, 1];

export function dateStr(state) { return dateLabel(state.year, state.week); }

export function newGame(seed = Date.now()) {
  const state = {
    version: VERSION,
    seed: seed >>> 0,
    rng: seed >>> 0,
    year: 1974,
    week: 27,
    frontId: 'FR-01',
    resources: { CR: 12000, SUP: 400, GE: 5, FUEL: 300, PART: 120, DATA: 0, REP: 50, POL: 50 },
    base: {
      facilities: { hangar: 1, repair: 1, training: 1, simulator: 1, medical: 1, rnd: 1, barracks: 1, command: 1, supply: 1 }
    },
    pilots: [],
    units: [],
    seats: Object.fromEntries(SEATS.map(s => [s, null])),
    reserves: [],
    tech: { nodes: {}, dataByNation: { US: 0, SU: 0, JP: 0, EU: 0, CN: 0, IL: 0, UN: 0 } },
    research: { points: 0 },
    flags: {},
    log: [],
    stats: { battles: 0, wins: 0, losses: 0, kills: 0, deaths: 0, rebuilt: 0, weeks: 0 },
    battle: null,
    pendingEvents: [],
    settings: { autoBattle: true, fast: false },
    tutorial: {},
    lastBattleWeek: -99,
    battleSchedule: [],
    savedAt: 0
  };

  // 12 名机师
  const nationPool = [];
  NATIONS.forEach((n, i) => { for (let k = 0; k < NATION_WEIGHT[i]; k++) nationPool.push(n); });
  for (let i = 0; i < 12; i++) {
    state.pilots.push(createPilot(state, { nation: nationPool[i % nationPool.length], age: 18 + ri(state, 0, 6) }));
  }

  // 12 台初始机体
  const chassis = starterChassis();
  for (let i = 0; i < 12; i++) {
    const u = createUnitFromChassis(state, chassis, i);
    state.units.push(u);
    if (i < 9) { state.seats[SEATS[i]] = u.id; u.seat = SEATS[i]; }
    else { state.reserves.push(u.id); }
  }

  // 机师上机：12 名机师对应 12 台机体（否则初始部队全是空机）
  for (const u of state.units) {
    const p = state.pilots.find(x => x.status === 'active' && !x.mechId);
    if (p) { p.mechId = u.id; u.pilotId = p.id; }
  }

  // 科技节点：每台机体一个节点
  for (const m of DATA.mecha) {
    const unlocked = (m.year || 1974) <= state.year;
    state.tech.nodes[m.id] = { progress: unlocked ? 100 : 0, unlocked };
  }

  log(state, '联合国前线混成战术机部队成立。F-4“幽灵”列装，第一代战术机时代开始。', 'story');
  log(state, '当前部队由 9 席 + 3 预备组成。请先熟悉机师、机体与基地。', 'info');
  return state;
}

function starterChassis() {
  return DATA.mecha.find(m => m.id === 'F-4') || DATA.mecha.find(m => (m.gen || 1) <= 1) || DATA.mecha[0];
}

export function createPilot(state, opts = {}) {
  const nation = opts.nation || pick(state, NATIONS);
  const names = (DATA.names && DATA.names[nation]) || { first: ['卫士'], last: ['无名'] };
  const first = pick(state, names.first || ['卫士']);
  const last = pick(state, names.last || ['无名']);
  const base = 4 + ri(state, 0, 4);
  const stats = {};
  for (const k of STAT_KEYS) stats[k] = clamp(base + ri(state, -1, 2), 0, N_MAX);
  const general = {};
  for (let i = 1; i <= 9; i++) general['G' + i] = i === 7 ? (rng(state) < 0.5 ? 1 : 0) : clamp(base + ri(state, -1, 2), 0, N_MAX);
  const preferred = opts.preferred || pick(state, ['MELEE', 'RANGED']);
  const pilot = {
    id: 'p' + (state.pilots.length + 1) + '_' + Math.random().toString(36).slice(2, 6),
    name: last + ' ' + first,
    nation,
    gender: rng(state) < 0.5 ? 'M' : 'F',
    age: opts.age || 18 + ri(state, 0, 6),
    stats, general,
    personal: [],
    preferred,
    stress: 0, fatigue: 0, injuryWeeks: 0,
    status: opts.status || 'active',
    exp: 0, missions: 0, kills: 0,
    focus: shuffle(state, STAT_KEYS).slice(0, 2),
    mechId: null, seat: null,
    bornYear: state.year - (opts.age || 20),
    note: ''
  };
  pilot.portrait = pickPortrait(pilot.gender, pilot.id || pilot.name);
  return pilot;
}

export function createUnitFromChassis(state, chassis, index = 0) {
  const unit = {
    id: 'u' + (state.units.length + index + 1) + '_' + Math.random().toString(36).slice(2, 6),
    chassisId: chassis.id,
    name: chassis.name,
    nation: chassis.nation,
    gen: chassis.gen || 1,
    hp: chassis.hp, maxHp: chassis.hp,
    stats: { ...chassis.stats },
    traits: (chassis.traits || []).slice(),
    slots: (chassis.slots || []).map((s, i) => ({ id: 's' + (i + 1), size: s.size, type: s.type, weaponId: null })),
    status: 'ready',
    pilotId: null, seat: null,
    repairWeeks: 0
  };
  // 自动装默认武器
  for (const slot of unit.slots) {
    if (slot.weaponId) continue;
    const w = (DATA.weapons || []).find(x => x.size === slot.size && x.type === slot.type);
    if (w) slot.weaponId = w.id;
  }
  return unit;
}

export function getPilot(state, id) { return state.pilots.find(p => p.id === id) || null; }
export function getUnit(state, id) { return state.units.find(u => u.id === id) || null; }
export function seatUnit(state, seat) { return getUnit(state, state.seats[seat]); }
export function unitPilot(state, unit) { return unit && unit.pilotId ? getPilot(state, unit.pilotId) : null; }

export function unitStats(state, unit) {
  const p = unitPilot(state, unit);
  const out = {};
  for (const k of STAT_KEYS) out[k] = clamp((p ? p.stats[k] : 0) + ((unit && unit.stats && unit.stats[k]) || 0), 0, N_MAX);
  return out;
}

export function unitPower(state, unit) {
  if (!unit) return 0;
  const s = unitStats(state, unit);
  const hp = unit.status === 'ready' ? unit.hp : 0;
  return hp * (1 + 0.03 * sum(STAT_KEYS.map(k => s[k])) / 7);
}

export function teamGrade(state) {
  const arr = [];
  for (const seat of SEATS) {
    const u = seatUnit(state, seat);
    if (u && u.status === 'ready') {
      const s = unitStats(state, u);
      arr.push(avg(STAT_KEYS.map(k => s[k])));
    }
  }
  const n = arr.length ? avg(arr) : 0;
  let label = 'G', idx = 0;
  if (n >= 20) { label = 'S'; idx = 7; }
  else if (n >= 18) { label = 'A'; idx = 6; }
  else if (n >= 15) { label = 'B'; idx = 5; }
  else if (n >= 12) { label = 'C'; idx = 4; }
  else if (n >= 9) { label = 'D'; idx = 3; }
  else if (n >= 6) { label = 'E'; idx = 2; }
  else if (n >= 3) { label = 'F'; idx = 1; }
  return { n, label, idx, filled: arr.length };
}

export function addRes(state, key, value) {
  if (!(key in state.resources)) state.resources[key] = 0;
  state.resources[key] += value;
  if (state.resources[key] < 0) state.resources[key] = 0;
}

export function log(state, text, type = 'info') {
  state.log.push({ t: dateStr(state), type, text });
  if (state.log.length > 300) state.log.splice(0, state.log.length - 300);
}

export function saveGame(state) {
  try {
    if (typeof localStorage === 'undefined') return false;
    state.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    return true;
  } catch (e) { return false; }
}

export function loadGame() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || s.version !== VERSION) return null;
    return s;
  } catch (e) { return null; }
}

export function wipeSave() {
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(SAVE_KEY); } catch (e) {}
}

// 招募：生成一名学员/新兵
export function recruitPilot(state, nation) {
  const p = createPilot(state, { nation, age: 17 + ri(state, 0, 2), status: 'cadet' });
  state.pilots.push(p);
  return p;
}

// 给单位配一名空闲机师（简化：自动找 active 且未上机者）
export function autoCrew(state) {
  for (const u of state.units) {
    if (u.pilotId) continue;
    const p = state.pilots.find(x => x.status === 'active' && !x.mechId);
    if (p) { p.mechId = u.id; u.pilotId = p.id; }
  }
}
