// js/sim/loadout.js —— 挂载/装备逻辑（纯函数，只吃 unit / DATA）
// ⚠ 本文件**不 import** js/core/state.js、js/sim/mecha.js、js/sim/battle.js（避免循环）：
//   仅 import js/data/weapons.js，可被 state.unitStats / battle.buildHand / UI 安全引用。
// ─────────────────────────────────────────────────────────────
// 对外 API：
//   weaponStats(unit)      → {ACC,PWR,MOB,RNG,SNS,ANT,CMD,EXE} 属性加值（5 项主判定 clamp[-2,4]）
//   weaponCards(unit)      → 战术卡数组（source:'装备'，字段与 DATA.cards 同构）
//   weaponCardsOf(slot)    → 单件武器的卡（含 0 张）
//   canEquip(slot, weapon) → {ok, reason} 槽位兼容
//   compatibleWeapons(slot)→ 该槽位可装武器列表
//   defaultWeaponFor(slot, chassis) / defaultLoadout(chassis) → 标配（跳过自毁/战役层/试作）
//   slotView(unit)         → UI 用槽位详情（含武装对象/悬浮窗数据）
//   weaponTooltipData(id) / weaponTooltipHtml(id) → 武器悬浮窗数据/HTML 片段
//   TYPE_LABEL / SIZE_LABEL / CLASS_LABEL / FAMILY_LABEL 等 i18n 常量
// ─────────────────────────────────────────────────────────────
import { weapons } from '../data/weapons.js';

// ── 常量表 ──
export const SIZE_RANK = Object.freeze({ S: 0, M: 1, L: 2, XL: 3 });
export const SIZE_LABEL = Object.freeze({ S: 'S 小型', M: 'M 中型', L: 'L 大型', XL: 'XL 超大型' });
export const SIZE_SHORT = Object.freeze({ S: 'S', M: 'M', L: 'L', XL: 'XL' });
export const TYPE_LABEL = Object.freeze({
  BALLISTIC: '实弹', ENERGY: '能量', MISSILE: '导弹', MELEE: '近战',
  UTILITY: '辅助', ARMOR: '装甲', SPECIAL: '特殊', ANY: '万能'
});
export const TYPE_ORDER = Object.freeze(['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE', 'UTILITY', 'ARMOR', 'SPECIAL', 'ANY']);
export const CLASS_LABEL = Object.freeze({
  ASSAULT_GUN: '突击炮', BLADE: '近战兵装', MISSILE: '导弹吊舱', SUPPORT_GUN: '支援火炮',
  ARMOR: '装甲', ELECTRONIC: '辅助电子', ENERGY: '能量兵装', SPECIAL: '特殊装备'
});
export const FAMILY_LABEL = Object.freeze({
  ASSAULT: '突进', FIRE: '火力压制', SNIPE: '点杀', GUARD: '阵形拦截',
  RECON: '侦察索敌', C2: '指挥支援', MOB: '机动', SPC: '特殊'
});
export const FAMILY_PRIMARY = Object.freeze({
  ASSAULT: 'MOB', FIRE: 'PWR', SNIPE: 'RNG', GUARD: 'SNS', RECON: 'SNS', C2: 'CMD', MOB: 'MOB', SPC: 'ACC'
});
export const FAMILY_SECOND = Object.freeze({
  ASSAULT: 'ACC', FIRE: 'ACC', SNIPE: 'ACC', GUARD: 'MOB', RECON: 'RNG', C2: 'CMD', MOB: 'ACC', SPC: 'MOB'
});
// 与 sim/battle.js SPECIAL_META 对齐的特殊机制（只允许这些键）
export const SPECIAL_LABEL = Object.freeze({
  CROSSFIRE: '交叉火网', JAM: '电子干扰', SMOKE: '烟幕规避', AMBUSH: '伏击', DECAP: '斩首行动',
  PINCER: '钳形攻势', BARRAGE: '弹幕覆盖', AP: '破甲弹', DRONE: '维修无人机', DATALINK: '数据链',
  OVERLOAD: '超载射击', DECOY: '诱饵', SNIPEX: '定点清除', FEIGN: '佯退', EMP: '电磁脉冲', TERRAIN: '地形利用'
});
// 卡族之外的第二卡族（L/XL 或双卡族武器给第 2 张卡时用）
const ALT_FAMILY = Object.freeze({
  FIRE: 'ASSAULT', ASSAULT: 'MOB', SNIPE: 'RECON', GUARD: 'C2', RECON: 'C2', C2: 'GUARD', MOB: 'ASSAULT', SPC: 'C2'
});
const COUNTERS = Object.freeze({
  FIRE: { GUARD: 2 }, ASSAULT: { FIRE: 2 }, SNIPE: { C2: 2 }, GUARD: { ASSAULT: 2 },
  RECON: { SNIPE: 1 }, C2: { RECON: 2 }, MOB: { GUARD: 1 }, SPC: {}
});
const TYPE_FAMILY = Object.freeze({
  BALLISTIC: 'FIRE', ENERGY: 'SNIPE', MISSILE: 'FIRE', MELEE: 'ASSAULT',
  UTILITY: 'C2', ARMOR: 'GUARD', SPECIAL: 'SPC', ANY: 'FIRE'
});
const SIZE_TL = Object.freeze({ S: [3, 6], M: [4, 7], L: [5, 8], XL: [6, 9] });
const MAIN_TYPES = new Set(['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE']);
const STAT_KEYS_5 = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS'];
// 默认标配时跳过的危险/非常规件
const DEFAULT_SKIP_TAGS = new Set(['自毁装置', '战役层', '试作']);

const WEAPON_MAP = new Map(weapons.map(w => [w.id, w]));
export function weaponById(id) { return WEAPON_MAP.get(id) || null; }
export function allWeapons() { return weapons; }
export function sizeRank(s) { return SIZE_RANK[String(s || 'M').toUpperCase()] ?? 1; }

const EMPTY_STATS = () => ({ ACC: 0, PWR: 0, MOB: 0, RNG: 0, SNS: 0, ANT: 0, CMD: 0, EXE: 0 });

// ── 槽位兼容：大小必须相等；类型相等，或任一方为 ANY ──
export function canEquip(slot, weapon) {
  if (!slot) return { ok: false, reason: '槽位不存在' };
  if (!weapon) return { ok: false, reason: '武装不存在' };
  const ss = String(slot.size || '').toUpperCase();
  const ws = String(weapon.size || '').toUpperCase();
  if (ss !== ws) return { ok: false, reason: `槽位大小不符（需要 ${ss}，武装为 ${ws}）` };
  const st = String(slot.type || '').toUpperCase();
  const wt = String(weapon.type || '').toUpperCase();
  if (st === 'ANY' || wt === 'ANY') return { ok: true };
  if (st !== wt) return { ok: false, reason: `槽位类型不符（${TYPE_LABEL[st] || st} 槽不能装 ${TYPE_LABEL[wt] || wt}）` };
  return { ok: true };
}

export function compatibleWeapons(slot) {
  if (!slot) return [];
  return weapons.filter(w => canEquip(slot, w).ok);
}

// ── 标配选择：按槽位类型/国籍标签打分，跳过危险件；保证确定性 ──
function nationTagOf(nation) {
  return ({ US: '美国', SU: '苏联', JP: '日本', EU: '欧盟', CN: '中国', IL: '以色列', UN: 'UN' })[nation] || '';
}
function defaultWeaponFor(slot, chassis) {
  const fits = compatibleWeapons(slot).filter(w => !(w.tags || []).some(t => DEFAULT_SKIP_TAGS.has(t)));
  if (!fits.length) return null;
  const nationTag = nationTagOf(chassis && chassis.nation);
  const wantClass = ({
    BALLISTIC: 'ASSAULT_GUN', ENERGY: 'ENERGY', MISSILE: 'MISSILE', MELEE: 'BLADE',
    UTILITY: 'ELECTRONIC', ARMOR: 'ARMOR', SPECIAL: 'SPECIAL', ANY: 'ASSAULT_GUN'
  })[String(slot.type || '').toUpperCase()] || 'ASSAULT_GUN';
  const scored = fits.map((w, i) => {
    let score = 0;
    if (w.class === wantClass) score += 4;
    if (nationTag && (w.tags || []).includes(nationTag)) score += 3;
    // 通用件略优；数据越“标准”越优先
    if ((w.tags || []).includes('通用')) score += 1;
    // 同分时保持目录顺序（稳定）
    return { w, score, i };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.i - b.i));
  return scored[0].w;
}

// 整机标配：返回 [{slotId, weaponId}]，未装返回 null
export function defaultLoadout(chassis) {
  if (!chassis || !Array.isArray(chassis.slots)) return [];
  return chassis.slots.map(s => {
    const w = defaultWeaponFor(s, chassis);
    return { slotId: s.id, weaponId: w ? w.id : null };
  });
}

// ── 属性加值：所有已挂武器 stats 求和，5 项主判定 clamp[-2,4] ──
export function weaponStats(unit) {
  const out = EMPTY_STATS();
  if (!unit || !Array.isArray(unit.slots)) return out;
  for (const slot of unit.slots) {
    if (!slot || !slot.weaponId) continue;
    const w = weaponById(slot.weaponId);
    if (!w || !w.stats) continue;
    for (const k of STAT_KEYS_5) out[k] += Number(w.stats[k]) || 0;
    out.ANT += Number(w.stats.ANT) || 0;
  }
  for (const k of STAT_KEYS_5) out[k] = Math.max(-2, Math.min(4, out[k]));
  out.ANT = Math.max(0, Math.min(6, out.ANT));
  return out;
}

// 逐槽加值明细（UI 用）
export function weaponStatBreakdown(unit) {
  const rows = [];
  if (!unit || !Array.isArray(unit.slots)) return rows;
  for (const slot of unit.slots) {
    const w = slot.weaponId ? weaponById(slot.weaponId) : null;
    rows.push({
      slotId: slot.id, size: slot.size, type: slot.type,
      weaponId: slot.weaponId || null, weapon: w,
      stats: w ? { ...w.stats } : {}
    });
  }
  return rows;
}

// ── 卡牌生成 ──
function canonFamily(f) {
  const key = String(f || '').toUpperCase();
  if (FAMILY_LABEL[key]) return key;
  const alias = { CHG: 'ASSAULT', FIR: 'FIRE', SNP: 'SNIPE', REC: 'RECON', GRD: 'GUARD' };
  return alias[key] || 'FIRE';
}
function bestPositiveStat(w) {
  let best = null; let bestV = -Infinity;
  for (const k of STAT_KEYS_5) {
    const v = Number((w.stats || {})[k]) || 0;
    if (v > bestV) { bestV = v; best = k; }
  }
  return bestV > 0 ? best : null;
}
function boostStatFor(w, family) {
  const want = FAMILY_PRIMARY[family] || 'ACC';
  if (Object.prototype.hasOwnProperty.call(w.stats || {}, want) && Number(w.stats[want]) > 0) return want;
  return bestPositiveStat(w) || want;
}
function tlFor(w) {
  const t = SIZE_TL[String(w.size || 'M').toUpperCase()] || SIZE_TL.M;
  return [t[0], t[1]];
}
function sideFor(family) {
  if (family === 'GUARD') return 'DEF';
  if (family === 'C2' || family === 'RECON') return 'GEN';
  return 'ATK';
}
function effectLines(w) {
  const out = [];
  for (const e of (w.effects || [])) {
    if (!e) continue;
    if (e.note) { out.push(e.note); continue; }
    if (e.type === 'battle') { out.push(`${e.key} ${e.value > 0 ? '+' : ''}${e.value}`); continue; }
    if (e.type === 'stat') out.push(`${e.stat} ${e.value > 0 ? '+' : ''}${e.value}`);
  }
  return out;
}
function cardCountFor(w) {
  const type = String(w.type || '').toUpperCase();
  const isMain = MAIN_TYPES.has(type);
  if (!isMain) {
    // 辅助/装甲/特殊：有特殊机制、卡族或本身是 SPECIAL 才产卡
    if (type === 'SPECIAL') return sizeRank(w.size) >= 2 ? 2 : 1;
    if (w.special || (w.cardFamilies || []).length) return 1;
    return 0;
  }
  const families = w.cardFamilies || [];
  if (families.length > 1 || sizeRank(w.size) >= 2) return 2;
  return 1;
}
function cardNameFor(w, family, idx) {
  const short = String(w.name || w.id).split(' ')[0] || w.id;
  const fam = FAMILY_LABEL[family] || family;
  return idx === 0 && w.cardName ? w.cardName : `${short}·${fam}`;
}
export function weaponCardsOf(slot) {
  if (!slot || !slot.weaponId) return [];
  const w = weaponById(slot.weaponId);
  if (!w) return [];
  const count = cardCountFor(w);
  if (!count) return [];
  const families = (w.cardFamilies && w.cardFamilies.length)
    ? w.cardFamilies.map(canonFamily)
    : [TYPE_FAMILY[String(w.type || '').toUpperCase()] || 'FIRE'];
  const cards = [];
  // 特殊机制只挂在一张卡上：单卡武器=该卡；多卡时 SPECIAL/XL 放主卡，否则放副卡
  const specialIndex = w.special
    ? (count > 1 ? ((String(w.type || '').toUpperCase() === 'SPECIAL' || sizeRank(w.size) >= 3) ? 0 : 1) : 0)
    : -1;
  for (let i = 0; i < count; i++) {
    let family = families[i] || ALT_FAMILY[families[0]] || 'FIRE';
    if (i > 0 && family === families[0]) family = ALT_FAMILY[families[0]] || 'ASSAULT';
    const tl = tlFor(w);
    const stat = boostStatFor(w, family);
    const special = i === specialIndex ? w.special : null;
    const lines = effectLines(w);
    cards.push({
      id: `EQ-${w.id}-${i}`,
      name: cardNameFor(w, family, i),
      side: sideFor(family),
      family,
      tl: tl.slice(),
      primary: FAMILY_PRIMARY[family] || 'ACC',
      secondary: FAMILY_SECOND[family] || 'ACC',
      boost: { stat, val: 1 },
      counter: { ...(COUNTERS[family] || {}) },
      special,
      source: '装备',
      sourceDetail: w.name,
      effectText: lines.join('；'),
      desc: w.desc || `${w.name}的战术运用。`
    });
  }
  return cards;
}
export function weaponCards(unit) {
  if (!unit || !Array.isArray(unit.slots)) return [];
  const out = [];
  const seen = new Set();
  for (const slot of unit.slots) {
    for (const card of weaponCardsOf(slot)) {
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
    }
  }
  return out;
}

// ── UI 槽位视图 ──
export function slotView(unit) {
  if (!unit || !Array.isArray(unit.slots)) return [];
  return unit.slots.map(s => {
    const w = s.weaponId ? weaponById(s.weaponId) : null;
    return {
      id: s.id, size: s.size, type: s.type,
      sizeLabel: SIZE_LABEL[String(s.size).toUpperCase()] || s.size,
      typeLabel: TYPE_LABEL[String(s.type).toUpperCase()] || s.type,
      weapon: w, weaponId: s.weaponId || null,
      weaponName: w ? w.name : '— 空 —',
      cards: w ? weaponCardsOf(s).length : 0
    };
  });
}

// ── 武器悬浮窗数据（供 trait_tip.js / tech_tree.js / 机体详情复用）──
export function weaponTooltipData(id) {
  const w = weaponById(id);
  if (!w) return null;
  const cards = weaponCardsOf({ id: 's1', size: w.size, type: w.type, weaponId: w.id });
  return {
    id: w.id,
    name: w.name,
    size: w.size,
    sizeLabel: SIZE_LABEL[String(w.size).toUpperCase()] || w.size,
    type: w.type,
    typeLabel: TYPE_LABEL[String(w.type).toUpperCase()] || w.type,
    class: w.class,
    classLabel: CLASS_LABEL[w.class] || w.class,
    stats: { ...(w.stats || {}) },
    statLines: STAT_KEYS_5
      .filter(k => Number((w.stats || {})[k]))
      .map(k => ({ key: k, value: Number(w.stats[k]) }))
      .concat(Number((w.stats || {}).ANT) ? [{ key: 'ANT', value: Number(w.stats.ANT) }] : []),
    effects: (w.effects || []).slice(),
    effectLines: effectLines(w),
    cardFamilies: (w.cardFamilies || []).map(canonFamily),
    familyLabels: (w.cardFamilies || []).map(f => FAMILY_LABEL[canonFamily(f)] || canonFamily(f)),
    special: w.special || null,
    specialLabel: w.special ? (SPECIAL_LABEL[w.special] || w.special) : null,
    tags: (w.tags || []).slice(),
    desc: w.desc || '',
    cardCount: cards.length,
    cards: cards.map(c => ({ id: c.id, name: c.name, family: c.family, familyLabel: FAMILY_LABEL[c.family], tl: c.tl, primary: c.primary, special: c.special }))
  };
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 悬浮窗 HTML 片段（纯函数，可注入任意 .tt-tipwrap / .ei-tip 容器）
const WEAPON_STAT_CN = Object.freeze({ ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行', ANT: '通讯天线' });
export function weaponTooltipHtml(id) {
  const d = weaponTooltipData(id);
  if (!d) return '';
  const stats = d.statLines.map(s => `<span class="tt-tip-stat"><b>\</b>${s.value > 0 ? '+' : ''}${esc(s.value)}</span>`).join('');
  const special = d.specialLabel ? `<div class="tt-tip-special">特殊：${esc(d.specialLabel)}</div>` : '';
  const effects = d.effectLines.length ? `<div class="tt-tip-effects">${d.effectLines.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : '';
  const cards = d.cards.length ? `<div class="tt-tip-cards">生成卡：${d.cards.map(c => `<span>${esc(c.name)}（TL ${c.tl[0]}—${c.tl[1]}）</span>`).join('')}</div>` : '';
  return `<div class="tt-tip tt-tip--weapon">
    <div class="tt-tip-head"><b>${esc(d.name)}</b><em>${esc(d.sizeLabel)} · ${esc(d.typeLabel)} · ${esc(d.classLabel)}</em></div>
    ${stats ? `<div class="tt-tip-stats">${stats}</div>` : ''}
    ${special}${effects}${cards}
    <p class="tt-tip-desc">${esc(d.desc)}</p>
  </div>`;
}

// ── 摘要（编成/机库排序用）──
export function loadoutSummary(unit) {
  const st = weaponStats(unit);
  const slots = slotView(unit);
  return {
    stats: st,
    slots,
    filled: slots.filter(s => s.weaponId).length,
    total: slots.length,
    mainWeapons: slots.filter(s => s.weapon && MAIN_TYPES.has(String(s.weapon.type || '').toUpperCase())).length,
    cards: weaponCards(unit).length
  };
}

export default {
  weaponStats, weaponCards, weaponCardsOf, canEquip, compatibleWeapons,
  defaultLoadout, defaultWeaponFor, slotView, weaponTooltipData, weaponTooltipHtml, loadoutSummary
};

