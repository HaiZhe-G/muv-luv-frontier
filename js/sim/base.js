// 基地设施 / 月资源结算 / 维修与医疗（纯逻辑，不碰 DOM）
// 数值依据：讨论稿 12 §2.1（收入/支出）、§2.2（设施）、§2.3.4（医疗）、§2.4.2（维修）；
// 11 §6（经济曲线）、§6.5（设施成本）。单位：CR = kCR，SUP = 吨。
import { clamp } from '../core/util.js';
import { addRes, log } from '../core/state.js';
import { DATA } from '../data/index.js';

// 9 项核心设施（与 state.base.facilities 对齐）
export const FACILITY_KEYS = ['hangar', 'repair', 'training', 'simulator', 'medical', 'rnd', 'barracks', 'command', 'supply'];
export const FACILITY_NAMES = {
  hangar: '机库', repair: '维修厂', training: '训练场', simulator: '模拟器', medical: '医疗',
  rnd: '研发', barracks: '宿舍', command: '指挥', supply: '补给库'
};
// Lv1 月维护（12 §2.2.1 九项核心合计 300）
export const FACILITY_MAINT = {
  hangar: 45, repair: 40, training: 30, simulator: 40, medical: 35,
  rnd: 45, barracks: 20, command: 25, supply: 20
};
// 升级成本：C0 × 3^(L−1) × (1+0.04×(y−1975))，SUP = 30% 的 kCR 值（12 §2.2.2）
export const UPGRADE_C0 = 3200;

const INFLATION = (year) => 1 + 0.04 * ((Number(year) || 1975) - 1975);
// 运营通胀：与月收入 B 同斜率（4.5%/年），避免“收入涨、支出不涨”导致 CR 无限膨胀
const ECON_INFL = (year) => 1 + 0.045 * ((Number(year) || 1975) - 1975);

// 维修/医疗单价（kCR）：维修 = 缺失 HP × 1.6 × 运营通胀 × 维修厂折扣；
// 医疗 = 每名伤员每周固定费 × 运营通胀 × 医疗等级折扣。12 §2.4.2 / §2.3.4（按网页版比例缩放）。
export const REPAIR_CR_PER_HP = 1.6;
export const MED_CR_BASE = 50;

export function facilityLevel(state, key) {
  const f = state && state.base && state.base.facilities ? state.base.facilities : {};
  return clamp(Number(f[key]) || 1, 1, 5);
}

export function facilityUpkeep(state) {
  let total = 0;
  for (const key of FACILITY_KEYS) {
    const lv = facilityLevel(state, key);
    // Lv1 基准；每级 +50% 维护（Lv5 约 3 倍）
    total += (FACILITY_MAINT[key] || 20) * (1 + 0.5 * (lv - 1));
  }
  return Math.round(total);
}

// 单设施升级报价（只读）
export function upgradeQuote(state, key) {
  if (!FACILITY_KEYS.includes(key)) return null;
  const lv = facilityLevel(state, key);
  if (lv >= 5) return { ok: false, reason: '已是最高等级', level: lv, max: true };
  const cr = Math.round(UPGRADE_C0 * Math.pow(3, lv - 1) * INFLATION(state.year));
  const sup = Math.round(cr * 0.30);
  const need = {};
  if (lv + 1 === 3) need.command = 2;
  if (lv + 1 >= 4) need.pol = lv + 1 === 4 ? 10 : 20;
  return { ok: true, key, level: lv, nextLevel: lv + 1, cr, sup, need };
}

// 升级设施：检查资源/前置 → 扣款 → 升级 → 写日志
export function upgradeFacility(state, key) {
  const q = upgradeQuote(state, key);
  if (!q) return { ok: false, reason: '未知设施' };
  if (!q.ok) return q;
  if (q.need.command && facilityLevel(state, 'command') < q.need.command) {
    return { ok: false, reason: `需要指挥设施 Lv${q.need.command}` };
  }
  if (q.need.pol && (Number(state.resources.POL) || 0) < q.need.pol) {
    return { ok: false, reason: `需要政治资本 ≥${q.need.pol}` };
  }
  if ((Number(state.resources.CR) || 0) < q.cr) return { ok: false, reason: `资金不足（需 ${q.cr} kCR）` };
  if ((Number(state.resources.SUP) || 0) < q.sup) return { ok: false, reason: `物资不足（需 ${q.sup} 吨）` };

  addRes(state, 'CR', -q.cr);
  addRes(state, 'SUP', -q.sup);
  state.base.facilities[key] = q.nextLevel;
  log(state, `基地设施「${FACILITY_NAMES[key] || key}」升级至 Lv${q.nextLevel}（花费 ${q.cr} kCR / ${q.sup} 吨）。`, 'base');
  return { ok: true, key, level: q.nextLevel, cr: q.cr, sup: q.sup };
}

// 月收入：B(y) × 战线拨款 × 声望系数 × 规模系数 × UN 系数 + 赞助
// 12 §3.1 / 11 §6.2；K_un 在本作暂不设 UN 关系字段，取基准 0.80（未做外交的低位）
export function monthlyIncome(state) {
  const year = Number(state.year) || 1975;
  const B = 6000 * (1 + 0.045 * (year - 1975));
  // 战线拨款系数直接读 DATA.fronts（10 是烈度/拨款的唯一源，12 只做经济换算）
  const f = (DATA.fronts || []).find(x => x && x.id === state.frontId) || null;
  const funding = f && Number.isFinite(f.funding) ? f.funding : 1.0;
  const rep = Number(state.resources && state.resources.REP) || 0;
  const K_res = clamp(0.80 + rep / 300, 0.80, 1.10);
  const readyUnits = (state.units || []).filter(u => u && u.status === 'ready').length;
  // 规模系数按“出击编制 12 台”封顶：囤积大量备用机不会无限抬高拨款（P0 经济修复）
  const K_size = clamp(0.80 + 0.02 * Math.min(12, readyUnits), 0.80, 1.04);
  const K_un = 0.80;
  const grant = Math.round(B * funding * K_res * K_size * K_un);
  const sponsor = Math.round(B * 0.02);
  return { base: Math.round(B), funding, K_res, K_size, K_un, grant, sponsor, total: grant + sponsor };
}

// 月支出：设施维护 + 机师薪 + 支援人员 + 机体维护 + 行政 + 训练/补给消耗
// P0 经济修复：以上全部按运营通胀（4.5%/年）增长，与月收入同斜率 →
// 名义结余随年代温和增长而不会凭空膨胀；维修/医疗/重建另计（见 repairTick / campaign）。
export function monthlyExpense(state) {
  const infl = ECON_INFL(state.year);
  const pilots = (state.pilots || []).filter(p => p && p.status !== 'dead' && p.status !== 'retired');
  let salary = 0;
  for (const p of pilots) {
    const rank = p.status === 'cadet' ? 0.3 : p.status === 'injured' ? 0.7 : p.instructor ? 1.2 : 1.0;
    salary += 60 * rank;
  }
  const units = (state.units || []).filter(u => u && u.status !== 'destroyed');
  let mechUpkeep = 0;
  for (const u of units) mechUpkeep += 150 * (u.gen >= 3 ? 1.2 : u.gen >= 2 ? 1.0 : 0.8);
  const support = 28 * 30; // 支援人员 28 人（12 §2.1.4 的 46 人编制）
  const admin = 380;
  const fac = facilityUpkeep(state);
  const consume = 800; // 训练/补给/出击变动的月均摊（12 §2.1.3 变动支出）
  return {
    facility: Math.round(fac * infl), salary: Math.round(salary * infl), support: Math.round(support * infl),
    mech: Math.round(mechUpkeep * infl), admin: Math.round(admin * infl), consume: Math.round(consume * infl),
    total: Math.round((fac + salary + support + mechUpkeep + admin + consume) * infl)
  };
}

// 每月资源结算（W4/8/…/48 调用）：入金、扣维护、发月配给
export function resourceTick(state) {
  const income = monthlyIncome(state);
  const expense = monthlyExpense(state);
  const net = income.total - expense.total;
  addRes(state, 'CR', net);

  // 月配给：物资/燃料/备件/G 元素（12 §2.1.1；G 元素 1980 后才可能有）
  const ready = (state.units || []).filter(u => u && u.status === 'ready').length;
  const supGain = 60 + ready * 2;
  const fuelGain = 50 + ready * 2;
  // 备件是维修的主要瓶颈：产量必须能覆盖“每场战斗的损伤”，否则维修雪崩（P0）
  const partGain = 16 + ready * 2;
  addRes(state, 'SUP', supGain);
  addRes(state, 'FUEL', fuelGain);
  addRes(state, 'PART', partGain);
  if (Number(state.year) >= 1980) addRes(state, 'GE', 1);

  log(state, `月结算（${state.year} W${String(state.week).padStart(2, '0')}）：收入 ${income.total} kCR，支出 ${expense.total} kCR，结余 ${net >= 0 ? '+' : ''}${net} kCR。`, net >= 0 ? 'info' : 'warn');
  return { ...income, expense, net, supGain, fuelGain, partGain };
}

// 每周维修/医疗：
// - 维修厂每周最多修复 Lv+1（+Lv/2 取整）台机体；按缺失 HP 收费（kCR）+ 备件，
//   维修厂等级越高单价越低（12 §2.4.2）
// - 医疗每级每周治疗 1 名伤员，消耗资金；资金不足时只能自然恢复（较慢）
// 战后不再免费全修，修复是真实的资源消耗（P0 经济修复）。
export function repairTick(state) {
  const lv = facilityLevel(state, 'repair');
  const medLv = facilityLevel(state, 'medical');
  const infl = ECON_INFL(state.year);
  // 维修吞吐：Lv1 每周 4 台、Lv5 每周 12 台；维修厂等级越高，战损恢复越快（12 §2.2.3）
  const capacity = 2 + 2 * lv;
  const report = { repaired: 0, healed: 0, spentCR: 0, spentPART: 0, skipped: 0 };

  // 轻伤优先：先把机体修到可用（按缺失 HP 升序），避免“满编等大修”
  const damaged = (state.units || [])
    .filter(u => u && u.status !== 'destroyed' && (u.status === 'repair' || Number(u.hp) < Number(u.maxHp)))
    .sort((a, b) => (Number(a.maxHp) - Number(a.hp)) - (Number(b.maxHp) - Number(b.hp)));
  for (const u of damaged) {
    if (report.repaired >= capacity) break;
    const maxHp = Math.max(1, Number(u.maxHp) || 1);
    const missing = Math.max(0, maxHp - Number(u.hp));
    if (missing <= 0) continue;
    // 维修点：缺失 HP × 单价 × 通胀 × 等级折扣（Lv1 约 1.5，Lv5 约 1.2 kCR/点）
    const unitPrice = REPAIR_CR_PER_HP * Math.max(0.7, 1 - 0.06 * (lv - 1));
    const crCost = Math.max(16, Math.round(missing * unitPrice * infl));
    const partCost = Math.max(1, Math.min(4, Math.ceil(missing / 60)));
    if ((Number(state.resources.PART) || 0) < partCost || (Number(state.resources.CR) || 0) < crCost) {
      report.skipped++;
      continue;
    }
    addRes(state, 'PART', -partCost);
    addRes(state, 'CR', -crCost);
    report.spentPART += partCost;
    report.spentCR += crCost;

    // 损毁机体修满前保持 repair（不能出击）；轻伤/中破机体修好后仍是 ready，可带伤编成
    const wrecked = u.destroyedInBattle === true || Number(u.hp) <= 0;
    u.status = 'repair';
    // 每周修复 50%（维修厂等级再 +5%/级）
    const perWeek = Math.max(1, Math.ceil(maxHp * (0.5 + 0.05 * (lv - 1))));
    u.hp = clamp(Number(u.hp) + perWeek, 0, maxHp);
    u.repairWeeks = Math.max(0, (Number(u.repairWeeks) || 0) - 1);
    if (u.hp >= maxHp) {
      u.hp = maxHp;
      u.repairWeeks = 0;
      u.status = 'ready';
      u.destroyedInBattle = false;
    } else if (!wrecked) {
      // 轻伤：维修期间仍可出击（战斗按当前 HP 计算）
      u.status = 'ready';
    }
    report.repaired++;
  }

  // 医疗：每级 1 人/周，收费；资金不足时不占用床位（自然恢复更慢）
  const medCost = Math.max(15, Math.round(MED_CR_BASE * infl * Math.max(0.7, 1 - 0.08 * (medLv - 1))));
  const healRate = 1 / (1 - 0.1 * medLv);
  let slots = medLv;
  for (const p of (state.pilots || [])) {
    if (!p || Number(p.injuryWeeks) <= 0) continue;
    const canTreat = slots > 0 && (Number(state.resources.CR) || 0) >= medCost;
    if (canTreat) {
      addRes(state, 'CR', -medCost);
      report.spentCR += medCost;
      p.injuryWeeks = Math.max(0, Number(p.injuryWeeks) - healRate);
      p.fatigue = clamp((Number(p.fatigue) || 0) - 8, 0, 100);
      p.stress = clamp((Number(p.stress) || 0) - 4, 0, 100);
      slots--;
    } else {
      // 没有床位/没钱也自然恢复（较慢）
      p.injuryWeeks = Math.max(0, Number(p.injuryWeeks) - 0.6);
    }
    if (p.injuryWeeks <= 0) {
      p.injuryWeeks = 0;
      if (p.status === 'injured') p.status = p.wasCadet ? 'cadet' : 'active';
      p.wasCadet = false;
      p.stress = 0;
      report.healed++;
    }
  }

  return report;
}

// 设施维护估算（UI 用）
export function baseSummary(state) {
  return {
    facilities: Object.fromEntries(FACILITY_KEYS.map(k => [k, facilityLevel(state, k)])),
    upkeep: facilityUpkeep(state),
    income: monthlyIncome(state),
    expense: monthlyExpense(state)
  };
}
