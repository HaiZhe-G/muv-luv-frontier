// 游戏状态：初始存档、存档读写、团队等级、单位属性
import { DATA } from '../data/index.js';
import { pickPortrait } from '../data/assets.js';
import { rollStartingTraits } from '../data/traits.js';
import {
  clamp, avg, sum, uid, ri, pick, shuffle, rng, dateLabel,
  N_MAX, SEATS, STAT_KEYS, grade
} from './util.js';

// 机甲装备属性：由 mecha-dev 的 js/sim/loadout.js 提供（weaponStats(unit) → 稀疏属性对象）。
// 该模块尚未落地时用本地兜底（unit.slots + DATA.weapons.stats 求和），保证本模块可独立运行。
// 注意：loadout.js 只应 import data 层，不要回引 core/state.js（避免 top-level await 循环）。
let LOADOUT = null;
try {
  const mod = await import('../sim/loadout.js');
  LOADOUT = mod || null;
} catch (e) {
  LOADOUT = null;
}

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
  // v3 数值：机师初始 3—6（3 + ri(0,3)，均值 4.5），不再 4—8。
  const roll = () => clamp(3 + ri(state, 0, 3), 0, N_MAX);
  const stats = {};
  for (const k of STAT_KEYS) stats[k] = roll();
  const general = {};
  for (let i = 1; i <= 9; i++) general['G' + i] = i === 7 ? (rng(state) < 0.5 ? 1 : 0) : roll();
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
  // 特性抽取使用独立随机流，不扰动战役/战斗的 state.rng 序列
  const _savedRng = state.rng;
  let _h = 2166136261;
  for (const ch of String(pilot.id || pilot.name)) { _h ^= ch.charCodeAt(0); _h = Math.imul(_h, 16777619); }
  state.rng = ((Number(_savedRng) || 1) ^ (_h >>> 0)) >>> 0;
  try { pilot.personal = rollStartingTraits(state, pilot); } catch (e) { pilot.personal = []; }
  state.rng = _savedRng;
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
  // 自动装默认武器：优先 loadout.defaultLoadout(chassis)（按国籍/安全件选择）；
  // 未落地时退回「按槽位 size+type 找第一件」的旧逻辑。
  let defaulted = null;
  if (LOADOUT && typeof LOADOUT.defaultLoadout === 'function') {
    try {
      defaulted = LOADOUT.defaultLoadout(chassis);
    } catch (e) { defaulted = null; }
  }
  if (Array.isArray(defaulted)) {
    for (let i = 0; i < unit.slots.length; i++) {
      const item = defaulted[i];
      if (item == null) continue;
      const slot = unit.slots[i];
      if (typeof item === 'string') slot.weaponId = item;
      else if (typeof item === 'object') {
        const sid = item.slotId || item.id;
        const wid = item.weaponId || item.wid || item.weapon;
        if (wid) {
          const target = (sid && unit.slots.find(s => s.id === sid)) || slot;
          target.weaponId = wid;
        }
      }
    }
  } else if (defaulted && typeof defaulted === 'object') {
    for (const [sid, wid] of Object.entries(defaulted)) {
      if (!wid) continue;
      const slot = unit.slots.find(s => s.id === sid || s.type === sid);
      if (slot) slot.weaponId = wid;
    }
  }
  for (const slot of unit.slots) {
    if (slot.weaponId) continue;
    const w = (DATA.weapons || []).find(x => x.size === slot.size && x.type === slot.type && x.type !== 'SPECIAL');
    if (w) slot.weaponId = w.id;
  }
  return unit;
}

export function getPilot(state, id) { return state.pilots.find(p => p.id === id) || null; }
export function getUnit(state, id) { return state.units.find(u => u.id === id) || null; }
export function seatUnit(state, seat) { return getUnit(state, state.seats[seat]); }
export function unitPilot(state, unit) { return unit && unit.pilotId ? getPilot(state, unit.pilotId) : null; }

// 装备属性：优先 mecha-dev 的 loadout.weaponStats；缺文件/异常时本地兜底。
// 返回稀疏对象（ACC/PWR/MOB/RNG/SNS/ANT，负值为配重/装甲带来的惩罚）。
export function fallbackWeaponStats(unit) {
  const out = {};
  const slots = (unit && Array.isArray(unit.slots)) ? unit.slots : [];
  const list = (DATA && Array.isArray(DATA.weapons)) ? DATA.weapons : [];
  for (const slot of slots) {
    if (!slot || !slot.weaponId) continue;
    const w = list.find(x => x && x.id === slot.weaponId);
    if (!w || !w.stats) continue;
    for (const k of [...STAT_KEYS, 'ANT']) {
      const v = Number(w.stats[k]);
      if (Number.isFinite(v) && v !== 0) out[k] = (out[k] || 0) + v;
    }
  }
  return out;
}

export function unitWeaponStats(unit) {
  if (LOADOUT && typeof LOADOUT.weaponStats === 'function') {
    try {
      const r = LOADOUT.weaponStats(unit);
      if (r && typeof r === 'object') return r;
    } catch (e) { /* 落到本地兜底 */ }
  }
  return fallbackWeaponStats(unit);
}

// v3 最终属性：final[k] = clamp(pilot.stats[k] + chassis.stats[k]*2 + weaponStats[k], 0, N_MAX)
// 机体/装备没有 CMD/EXE 列，其 ANT（通讯/指挥天线）按机体×2、装备×1 折算进 CMD/EXE；
// 这样 UI（本函数）与 battle.js 的出战属性沿用同一口径。
export function unitStats(state, unit) {
  const p = unitPilot(state, unit);
  const chassis = (unit && unit.stats) || {};
  const equip = unitWeaponStats(unit);
  const ant = Number(chassis.ANT) || 0;
  const out = {};
  for (const k of STAT_KEYS) {
    let v = p && p.stats ? Number(p.stats[k]) || 0 : 0;
    v += 2 * (Number(chassis[k]) || 0);
    v += Number(equip[k]) || 0;
    if (k === 'CMD' || k === 'EXE') {
      v += 2 * ant + (Number(equip.ANT) || 0);   // 通讯天线：机体×2、装备×1
    }
    out[k] = clamp(v, 0, N_MAX);
  }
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


