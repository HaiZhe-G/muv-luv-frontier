// 机体/单位与编成（纯逻辑，不碰 DOM）
// 依据：讨论稿 09（机体底盘/槽位/武装）、12 §2.6（12 单位 = 9 席 + 3 预备）；
// 单位 = 机师 + 机体，属性 = 机师 7 属性 + 机体 6 项加值（state.unitStats）+ 装备加值（sim/loadout）。
import { clamp, uid, SEATS, STAT_KEYS } from '../core/util.js';
import { getPilot, getUnit, unitStats } from '../core/state.js';
import { DATA } from '../data/index.js';
import { canEquip, defaultLoadout, loadoutSummary, weaponStats } from './loadout.js';

// 席位主属性（只用于编成/训练建议，无战斗修正）
export const SEAT_PRIMARY = {
  P1: 'CMD', P2: 'CMD', P3: 'PWR', P4: 'ACC', P5: 'PWR',
  P6: 'MOB', P7: 'MOB', P8: 'SNS', P9: 'RNG'
};

function weaponList() { return DATA.weapons || []; }
function mechaList() { return DATA.mecha || []; }
export function chassisById(id) { return mechaList().find(m => m && m.id === id) || null; }
export function isVariantChassis(m) { return !!(m && m.baseId); }
export function variantsOf(baseId) { return mechaList().filter(m => m && m.baseId === baseId); }

function freshId(state, prefix) {
  const used = new Set((state.units || []).map(u => u && u.id));
  let id = uid(prefix);
  let guard = 0;
  while (used.has(id) && guard++ < 20) id = uid(prefix);
  return id;
}

// 创建一台单位（默认按槽位大小/类型装标配武装；支持基础机与变体）。返回 unit；失败返回 null。
export function createUnit(state, chassisId, nation) {
  const m = chassisById(chassisId);
  if (!m) return null;
  if (!Array.isArray(state.units)) state.units = [];
  const unit = {
    id: freshId(state, 'u'),
    chassisId: m.id,
    baseId: m.baseId || null,
    variantTag: m.variantTag || '标准',
    name: m.name || m.id,
    nation: nation || m.nation || 'UN',
    gen: Number(m.gen) || 1,
    hp: Number(m.hp) || 170,
    maxHp: Number(m.hp) || 170,
    stats: { ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, ...(m.stats || {}) },
    traits: Array.isArray(m.traits) ? m.traits.slice() : [],
    slots: (m.slots || []).map((s, i) => ({
      id: 's' + (i + 1),
      size: s.size,
      type: s.type,
      weaponId: null
    })),
    status: 'ready',
    pilotId: null,
    seat: null,
    repairWeeks: 0
  };
  // 标配武装：走 loadout 的国籍/槽位偏好，跳过自毁/战役层/试作等危险件
  for (const row of defaultLoadout(m)) {
    const slot = unit.slots.find(s => s.id === row.slotId);
    if (slot && row.weaponId) slot.weaponId = row.weaponId;
  }
  state.units.push(unit);
  // 新机体先放预备
  if (Array.isArray(state.reserves) && state.reserves.length < 3) state.reserves.push(unit.id);
  return unit;
}

// 换装：槽位大小必须相等；类型相等，或槽位/武装任一方为 ANY
export function equipWeapon(state, unitId, slotId, weaponId) {
  const unit = getUnit(state, unitId);
  if (!unit) return { ok: false, reason: '找不到该机体' };
  const slot = (unit.slots || []).find(s => s && s.id === slotId);
  if (!slot) return { ok: false, reason: '找不到该槽位' };
  if (weaponId === null || weaponId === undefined) {
    slot.weaponId = null;
    return { ok: true, unitId, slotId, weaponId: null };
  }
  const w = weaponList().find(x => x && x.id === weaponId);
  if (!w) return { ok: false, reason: '找不到该武装' };
  const fit = canEquip(slot, w);
  if (!fit.ok) return { ok: false, reason: fit.reason };
  slot.weaponId = w.id;
  return { ok: true, unitId, slotId, weaponId: w.id };
}

// 重新按国籍偏好装标配（保留玩家自定义前可用；改装工坊“一键标配”）
export function resetLoadout(state, unitId) {
  const unit = getUnit(state, unitId);
  const m = unit ? chassisById(unit.chassisId) : null;
  if (!unit || !m) return { ok: false, reason: '找不到该机体' };
  const load = defaultLoadout(m);
  for (const slot of unit.slots) {
    const row = load.find(r => r.slotId === slot.id);
    slot.weaponId = row ? row.weaponId : null;
  }
  return { ok: true, unitId, loadout: load };
}

// 单位装备摘要（UI/悬浮窗用）
export function unitLoadout(unit) {
  if (!unit) return null;
  return { ...loadoutSummary(unit), weaponStats: weaponStats(unit) };
}


// 装配预备/席位：seat=null|'RESERVE' → 回预备；否则占用该席位（原占位者回预备）
export function assignSeat(state, unitId, seat) {
  const unit = getUnit(state, unitId);
  if (!unit) return { ok: false, reason: '找不到该机体' };
  if (!state.seats) state.seats = Object.fromEntries(SEATS.map(s => [s, null]));
  if (!Array.isArray(state.reserves)) state.reserves = [];

  const clearFromSeats = () => {
    for (const s of SEATS) if (state.seats[s] === unit.id) state.seats[s] = null;
    state.reserves = state.reserves.filter(id => id !== unit.id);
    unit.seat = null;
  };

  if (seat === null || seat === undefined || seat === '' || seat === 'RESERVE' || seat === 'reserve') {
    clearFromSeats();
    if (!state.reserves.includes(unit.id)) state.reserves.push(unit.id);
    if (unit.pilotId) { const p = getPilot(state, unit.pilotId); if (p) p.seat = null; }
    return { ok: true, unitId, seat: null, reserve: true };
  }
  if (!SEATS.includes(seat)) return { ok: false, reason: '未知席位' };

  const prevId = state.seats[seat];
  if (prevId && prevId !== unit.id) {
    const prev = getUnit(state, prevId);
    if (prev) {
      prev.seat = null;
      if (!state.reserves.includes(prev.id)) state.reserves.push(prev.id);
      if (prev.pilotId) { const pp = getPilot(state, prev.pilotId); if (pp) pp.seat = null; }
    }
  }
  clearFromSeats();
  state.seats[seat] = unit.id;
  unit.seat = seat;
  if (unit.pilotId) { const p = getPilot(state, unit.pilotId); if (p) p.seat = seat; }
  return { ok: true, unitId, seat };
}

// 可出击机师：在役、无伤病（重伤/阵亡/退役/学员都不能进入编成）
export function pilotFitForDuty(p) {
  return !!p && p.status === 'active' && !(Number(p.injuryWeeks) > 0);
}

function attachPilot(unit, pilot, seat) {
  if (!unit || !pilot) return false;
  pilot.mechId = unit.id;
  pilot.seat = seat || null;
  unit.pilotId = pilot.id;
  return true;
}

// 清理无效编成：
// - 死亡/重伤/退役/学员机师从机体上撤下（伤员禁止出击）
// - 不可出击机体（repair/destroyed）从席位与预备撤出，机师转可再分配
// - 席位/预备数组里的悬空 id、重复 id 一律修正
// 返回 { released, unseated } 便于日志/测试。
export function clearStaleAssignments(state) {
  const report = { released: 0, unseated: 0 };
  if (!state || typeof state !== 'object') return report;
  if (!state.seats) state.seats = Object.fromEntries(SEATS.map(s => [s, null]));
  if (!Array.isArray(state.units)) state.units = [];
  if (!Array.isArray(state.pilots)) state.pilots = [];
  const byId = new Map(state.units.filter(Boolean).map(u => [u.id, u]));

  // 1) 机师资格：不合格机师下机
  for (const u of state.units) {
    if (!u) continue;
    if (!u.pilotId) { u.pilotId = null; continue; }
    const p = state.pilots.find(x => x && x.id === u.pilotId) || null;
    if (!pilotFitForDuty(p)) {
      if (p && p.mechId === u.id) { p.mechId = null; p.seat = null; }
      u.pilotId = null;
      report.released++;
    }
  }

  // 2) 机体状态：不可出击机体撤席撤预备（机师可换乘其它机体）
  for (const u of state.units) {
    if (!u) continue;
    if (u.status === 'ready') continue;
    for (const s of SEATS) { if (state.seats[s] === u.id) { state.seats[s] = null; report.unseated++; } }
    if (Array.isArray(state.reserves)) state.reserves = state.reserves.filter(id => id !== u.id);
    u.seat = null;
    if (u.pilotId) {
      const p = state.pilots.find(x => x && x.id === u.pilotId);
      if (p && p.mechId === u.id) { p.mechId = null; p.seat = null; }
      u.pilotId = null;
      report.released++;
    }
  }

  // 3) 席位悬空/指向不可出击单位 → 清空
  for (const s of SEATS) {
    const id = state.seats[s];
    if (id === undefined || id === null || id === '') { state.seats[s] = null; continue; }
    const u = byId.get(id);
    if (!u || u.status !== 'ready') state.seats[s] = null;
    else u.seat = s;
  }
  // 4) 预备：去空、去重、只留可出击且未占席的单位；最多 3 台
  if (!Array.isArray(state.reserves)) state.reserves = [];
  const seen = new Set();
  const reserves = [];
  for (const raw of state.reserves) {
    if (!raw || seen.has(raw)) continue;
    const u = byId.get(raw);
    if (!u || u.status !== 'ready' || u.seat) continue;
    seen.add(raw);
    if (reserves.length < 3) reserves.push(raw);
  }
  state.reserves = reserves;

  // 5) 机师 mechId 反向一致性
  for (const p of state.pilots) {
    if (!p || !p.mechId) continue;
    const u = byId.get(p.mechId);
    if (!u || u.pilotId !== p.id) { p.mechId = null; p.seat = null; }
  }
  return report;
}

// 给单位配机师：优先 active 且未上机者，按单位/席位需求挑最合适的
function crewUnit(state, unit, usedPilots) {
  if (!unit || unit.pilotId) return unit;
  const candidates = (state.pilots || []).filter(p =>
    pilotFitForDuty(p) && !usedPilots.has(p.id) && !p.mechId
  );
  if (!candidates.length) return unit;
  const need = SEAT_PRIMARY[unit.seat] || 'ACC';
  candidates.sort((a, b) => (b.stats?.[need] || 0) - (a.stats?.[need] || 0));
  const p = candidates[0];
  attachPilot(unit, p, unit.seat);
  usedPilots.add(p.id);
  return unit;
}

// 只补空位（不覆盖玩家手动编成）：ready 机体顶上空席/预备，空闲可出击机师上机。
// 席位优先：若机师被放在“长凳机体”（既非席位也非预备）上，而席位缺人，则把机师调回席位。
// 开战前调用即可保证“伤员/阵亡不占席”，由可用预备自然顶上空缺。
export function fillVacantSeats(state) {
  if (!state || typeof state !== 'object') return { seats: 0, reserves: 0 };
  clearStaleAssignments(state);
  const byId = new Map((state.units || []).filter(Boolean).map(u => [u.id, u]));
  const inReserve = new Set(state.reserves || []);
  let seatCount = 0, reserveCount = 0;

  // 0) 席位优先：把长凳/预备机体上的机师调到空席位（席位 > 预备 > 长凳）
  const seatGap = () => SEATS.filter(s => { const u = byId.get(state.seats[s]); return u && !u.pilotId; }).length;
  if (seatGap() > 0) {
    for (const u of (state.units || [])) {
      if (seatGap() <= 0) break;
      if (!u || !u.pilotId) continue;
      if (u.seat) continue;                       // 已在席位上
      if (inReserve.has(u.id)) continue;          // 预备先不动（下一步统一处理）
      const p = state.pilots.find(x => x && x.id === u.pilotId);
      if (p) { p.mechId = null; p.seat = null; }
      u.pilotId = null;
    }
  }
  const unseated = (state.units || []).filter(u =>
    u && u.status === 'ready' && !u.seat && !inReserve.has(u.id) && !SEATS.some(s => state.seats[s] === u.id)
  );
  const idle = (state.pilots || []).filter(p => pilotFitForDuty(p) && !p.mechId);
  let ri = 0;

  // 1) 已有席位但空机师 → 补机师（按席位主属性挑最合适的空闲机师）
  for (const s of SEATS) {
    const u = byId.get(state.seats[s]);
    if (!u || u.pilotId || !idle.length) continue;
    const need = SEAT_PRIMARY[s] || 'ACC';
    idle.sort((a, b) => (b.stats?.[need] || 0) - (a.stats?.[need] || 0));
    attachPilot(u, idle.shift(), s);
  }
  // 2) 空席 → 用 ready 机体补，再配空闲机师
  for (const s of SEATS) {
    if (state.seats[s]) continue;
    const u = unseated[ri];
    if (!u) break;
    ri++;
    state.seats[s] = u.id;
    u.seat = s;
    seatCount++;
    if (!u.pilotId && idle.length) {
      const need = SEAT_PRIMARY[s] || 'ACC';
      idle.sort((a, b) => (b.stats?.[need] || 0) - (a.stats?.[need] || 0));
      attachPilot(u, idle.shift(), s);
    }
  }
  // 2.5) 仍有机师缺口且机师都在预备机上 → 从预备机调人上席位（席位优先）
  if (seatGap() > 0) {
    for (const id of (state.reserves || []).slice()) {
      if (seatGap() <= 0) break;
      const u = byId.get(id);
      if (!u || !u.pilotId) continue;
      const emptySeat = SEATS.find(s => { const su = byId.get(state.seats[s]); return su && !su.pilotId; });
      if (!emptySeat) break;
      const target = byId.get(state.seats[emptySeat]);
      const p = state.pilots.find(x => x && x.id === u.pilotId);
      u.pilotId = null;
      if (target && p) attachPilot(target, p, emptySeat);
    }
  }
  // 3) 预备补到 3 台（仍只从 ready 机体里取）
  while (state.reserves.length < 3 && ri < unseated.length) {
    const u = unseated[ri];
    ri++;
    if (!u || u.seat) continue;
    state.reserves.push(u.id);
    u.seat = null;
    reserveCount++;
    if (!u.pilotId && idle.length) attachPilot(u, idle.shift(), null);
  }
  return { seats: seatCount, reserves: reserveCount };
}

// 自动编成：9 席 + 3 预备；按席位主属性给每席挑最合适的 ready 机体，并把可出击机师派上机。
// 伤员/阵亡机师与其机体一律不进入编成（先 clearStaleAssignments）。
export function autoAssign(state) {
  if (!state.seats) state.seats = Object.fromEntries(SEATS.map(s => [s, null]));
  if (!Array.isArray(state.reserves)) state.reserves = [];
  clearStaleAssignments(state);
  const usable = (state.units || []).filter(u => u && u.status === 'ready');
  const used = new Set();
  const seatResult = {};

  // 先清空席位与预备标记
  for (const s of SEATS) state.seats[s] = null;
  state.reserves = [];

  for (const seat of SEATS) {
    const primary = SEAT_PRIMARY[seat];
    let best = null; let bestScore = -Infinity;
    for (const u of usable) {
      if (used.has(u.id)) continue;
      const s = unitStats(state, u);
      const score = (s[primary] || 0) * 2 + ((s.ACC || 0) + (s.MOB || 0) + (s.SNS || 0)) / 3;
      if (score > bestScore) { bestScore = score; best = u; }
    }
    if (best) {
      used.add(best.id);
      state.seats[seat] = best.id;
      best.seat = seat;
      seatResult[seat] = best.id;
    }
  }
  // 剩余单位进预备（最多 3 台；其余 ready 机体留在 units 里待补位）
  for (const u of usable) {
    if (used.has(u.id)) continue;
    u.seat = null;
    if (state.reserves.length < 3) state.reserves.push(u.id);
  }

  // 派机师（含预备机）
  const usedPilots = new Set();
  for (const seat of SEATS) {
    const u = getUnit(state, state.seats[seat]);
    if (u) crewUnit(state, u, usedPilots);
  }
  for (const id of state.reserves) {
    const u = getUnit(state, id);
    if (u) crewUnit(state, u, usedPilots);
  }
  // 已配机师同步 seat
  for (const p of (state.pilots || [])) {
    if (!p || !p.mechId) continue;
    const u = getUnit(state, p.mechId);
    p.seat = u ? u.seat || null : null;
  }
  return { ok: true, seats: seatResult, reserves: state.reserves.slice() };
}

// 单位战力评分（编成/排序用；不进入战斗判定公式）
export function unitPower(state, unit) {
  if (!unit) return 0;
  const s = unitStats(state, unit);
  const statAvg = STAT_KEYS.reduce((acc, k) => acc + (s[k] || 0), 0) / STAT_KEYS.length;
  const hpRatio = Number(unit.maxHp) > 0 ? clamp(Number(unit.hp) / Number(unit.maxHp), 0, 1) : 1;
  const genBonus = (Number(unit.gen) || 1) * 6;
  const statusPenalty = unit.status === 'destroyed' ? 0 : unit.status === 'repair' ? 0.55 : 1;
  return Math.round((10 + statAvg * 4 + genBonus) * hpRatio * statusPenalty * 100) / 100;
}

// 单位摘要（UI 只读）
export function unitSummary(state, unit) {
  if (!unit) return null;
  const chassis = chassisById(unit.chassisId);
  const base = chassis && chassis.baseId ? chassisById(chassis.baseId) : null;
  const pilot = unit.pilotId ? getPilot(state, unit.pilotId) : null;
  const loadout = loadoutSummary(unit);
  return {
    ...unit,
    chassis,
    baseChassis: base,
    pilot,
    stats: unitStats(state, unit),
    weaponStats: loadout.stats,
    loadout,
    power: unitPower(state, unit),
    seatPrimary: unit.seat ? SEAT_PRIMARY[unit.seat] : null
  };
}

// 按国家/世代/基础机筛选可用机体底盘（机体页/采购/科技树用）
export function availableChassis(state, opts = {}) {
  const { nation, gen, unlockedOnly = true, includeVariants = true, baseId } = opts;
  const nodes = (state.tech && state.tech.nodes) || {};
  return mechaList().filter(m => {
    if (!m) return false;
    if (nation && m.nation !== nation) return false;
    if (gen && Number(m.gen) !== Number(gen)) return false;
    if (baseId && (m.baseId || m.id) !== baseId) return false;
    if (!includeVariants && m.baseId) return false;
    if (unlockedOnly) {
      const node = nodes[m.id];
      const isUnlocked = node ? node.unlocked : Number(m.year) <= Number(state.year);
      if (!isUnlocked) return false;
    }
    return true;
  });
}

// 变体解锁（科技树折叠卡用）：节点已解锁且到达变体服役年
export function variantUnlocked(state, variantOrId) {
  const v = typeof variantOrId === 'string' ? chassisById(variantOrId) : variantOrId;
  if (!v) return false;
  const nodes = (state && state.tech && state.tech.nodes) || {};
  const node = nodes[v.id];
  if (node && node.unlocked) return true;
  return Number(v.year) <= Number((state && state.year) || 1974);
}

