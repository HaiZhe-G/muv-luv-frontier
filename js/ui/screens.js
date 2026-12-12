// js/ui/screens.js —— 非战斗界面（奶油纸张 + 像素硬阴影 + Muv-Luv 素材）
// 主接口：renderScreen(root, state, actions, tab)
// 次级接口：openPilotDetail / openMechaDetail / openRecruitModal / openEventModal / renderEventBody / showEventById
import {
  escapeHtml as esc, fmt, grade, dateLabel, seasonOf,
  resourceLabel, statLabel, seatLabel, SEATS, STAT_KEYS, RES_KEYS, clamp
} from '../core/util.js';
import { openModal, closeModal, toast, confirmDialog } from './modals.js';
import { DATA } from '../data/index.js';
import { teamGrade, unitStats } from '../core/state.js';
import { ART, pilotPortrait, mechaArt, betaArt, scene, icon } from '../data/assets.js';
import { buildScheduleForYear, nextBattleWeek } from '../sim/campaign.js';
import { upgradeQuote } from '../sim/base.js';
// v3 系统接线：周训练盘 / 特性评级 / 装备机体 / 科技树 / 特性悬浮窗
import { ensureBoard } from '../sim/board.js';
import { renderBoard, bindBoard, renderBoardFacilityPanel } from './board_view.js';
import { renderTechTree, bindTechTree } from './tech_tree.js';
import { pilotRating } from '../sim/rating.js';
import { slotView, compatibleWeapons, weaponTooltipHtml } from '../sim/loadout.js';
import { traitTipAttrs } from './trait_tip.js';

/* ============================================================
 * 0. 数据表 / 常量
 * ========================================================== */
const arrayOf = key => (DATA && Array.isArray(DATA[key]) ? DATA[key].filter(x => x && x.id) : []);
const FRONTS = arrayOf('fronts');
const MECHA = arrayOf('mecha');
const WEAPONS = arrayOf('weapons');
const TRAITS = arrayOf('traits');
const EVENTS = arrayOf('events');
const MAP = {
  mecha: new Map(MECHA.map(x => [x.id, x])),
  weapon: new Map(WEAPONS.map(x => [x.id, x])),
  trait: new Map(TRAITS.map(x => [x.id, x])),
  front: new Map(FRONTS.map(x => [x.id, x])),
  event: new Map(EVENTS.map(x => [x.id, x]))
};

const NATIONS = { US: '美国', SU: '苏联', JP: '日本', EU: '欧盟', CN: '中国', IL: '以色列', UN: '联合国' };
const NATION_ORDER = ['US', 'SU', 'JP', 'EU', 'CN', 'IL', 'UN'];
const PILOT_STATUS = {
  active: { label: '在役', cls: 'ok' },
  cadet: { label: '学员', cls: 'info' },
  injured: { label: '伤员', cls: 'warn' },
  retired: { label: '退役', cls: 'muted' },
  dead: { label: '阵亡', cls: 'bad' }
};
const UNIT_STATUS = {
  ready: { label: '待命', cls: 'ok' },
  repair: { label: '维修', cls: 'warn' },
  destroyed: { label: '损毁', cls: 'bad' }
};
const RES_ICON = { CR: '₡', SUP: '▣', GE: '◆', FUEL: '油', PART: '⚙', DATA: '⬢', REP: '★', POL: '⚑' };
const GENERAL_TRAITS = [
  { key: 'G1', name: '乘胜追击', desc: '突破防线后发动核心打击时提高伤害' },
  { key: 'G2', name: '战机判断', desc: '敌方已有突入单位时提升攻击精度/火力' },
  { key: 'G3', name: '近战（进攻）', desc: '近战进攻时的属性修正' },
  { key: 'G4', name: '抗压', desc: '削减压力对自身数值的影响' },
  { key: 'G5', name: '近战（防守）', desc: '近战防守时的属性修正' },
  { key: 'G6', name: '战场态势判断', desc: '防线被突破时提升 RNG/SNS' },
  { key: 'G7', name: '近战/远程偏好', desc: '纯二选一标签' },
  { key: 'G8', name: '抗伤病', desc: '降低击坠后受伤概率' },
  { key: 'G9', name: '生存力', desc: '降低受伤后死亡率' }
];
const FACILITIES = [
  { key: 'hangar', name: '机库', jp: '格納庫', desc: '容机数量与可用机体上限' },
  { key: 'repair', name: '维修厂', jp: '整備廠', desc: '修复周数与每周维修台数' },
  { key: 'training', name: '训练场', jp: '訓練場', desc: '每周训练收益' },
  { key: 'simulator', name: '模拟器', jp: 'シミュレータ', desc: '模拟战收益与特性经验' },
  { key: 'medical', name: '医疗', jp: '医務室', desc: '康复周数与重伤率' },
  { key: 'rnd', name: '研发', jp: '開発部', desc: 'DATA 转化与逆向项目' },
  { key: 'barracks', name: '宿舍', jp: '寮', desc: '容量与疲劳/压力恢复' },
  { key: 'command', name: '指挥', jp: '司令部', desc: '编制上限与行动位' },
  { key: 'supply', name: '补给库', jp: '補給庫', desc: '储备上限与断供缓冲' }
];
const LEVEL_COST = [3200, 9600, 28800, 86400, 0];
const TEAM_META = {
  G: { name: '民兵', color: '#a4947a' }, F: { name: '新兵', color: '#7a8fa5' },
  E: { name: '常规', color: '#2e7cd2' }, D: { name: '中坚', color: '#2f9e4f' },
  C: { name: '精英', color: '#f07f1e' }, B: { name: '特种', color: '#d64545' },
  A: { name: '王牌', color: '#8a6bc4' }, S: { name: '特级', color: '#c79a06' }
};
const LOG_TYPES = {
  battle: { label: '战斗', ico: '⚔' }, train: { label: '训练', ico: '🏋' },
  tech: { label: '科技', ico: '🔬' }, event: { label: '事件', ico: '❗' },
  base: { label: '后勤', ico: '🏠' }, info: { label: '系统', ico: 'ℹ' }
};
const RARITY = {
  common: { label: '普通', cls: 'r1' }, uncommon: { label: '优良', cls: 'r2' },
  rare: { label: '稀有', cls: 'r3' }, epic: { label: '史诗', cls: 'r4' },
  legendary: { label: '传说', cls: 'r5' }, 普通: { label: '普通', cls: 'r1' },
  稀有: { label: '稀有', cls: 'r3' }, 金: { label: '金', cls: 'r4' },
  传说: { label: '传说', cls: 'r5' }, 负面: { label: '负面', cls: 'rneg' },
  优良: { label: '优良', cls: 'r2' }, 史诗: { label: '史诗', cls: 'r4' }
};
const FRONT_SCENES = {
  'FR-01': 'battle1', 'FR-02': 'warrior', 'FR-03': 'battle2', 'FR-04': 'tactical',
  'FR-05': 'space', 'FR-06': 'hive', 'FR-07': 'base', 'FR-08': 'battle2'
};
const SVG_BOOK = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><line x1="8" y1="2.5" x2="8" y2="13.5" stroke="currentColor" stroke-width="1.2"/><line x1="4.2" y1="5.6" x2="6.6" y2="5.6" stroke="currentColor" stroke-width="1"/><line x1="4.2" y1="8" x2="6.6" y2="8" stroke="currentColor" stroke-width="1"/><line x1="9.6" y1="5.6" x2="11.8" y2="5.6" stroke="currentColor" stroke-width="1"/></svg>';
const SVG_DUMBBELL = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><g fill="currentColor"><rect x="1" y="6" width="2.4" height="4"/><rect x="12.6" y="6" width="2.4" height="4"/><rect x="3.4" y="7" width="9.2" height="2"/><rect x="5" y="4.4" width="1.5" height="7.2"/><rect x="9.5" y="4.4" width="1.5" height="7.2"/></g></svg>';
function weekTrainIcon(w) { return `<span class="ei-week-ico">${w % 2 === 0 ? SVG_BOOK : SVG_DUMBBELL}</span>`; }

// 模块级 UI 状态（重渲染后保留）
const ui = { pilotFilter: 'all', logFilter: 'all', selectedUnitId: null };

/* ============================================================
 * 1. 通用工具
 * ========================================================== */
function nationLabel(id) { return NATIONS[id] || String(id || '—'); }
function pilotById(state, id) { return ((state && state.pilots) || []).find(p => p && p.id === id) || null; }
function unitById(state, id) { return ((state && state.units) || []).find(u => u && u.id === id) || null; }
function mechaOf(unit) { return unit ? MAP.mecha.get(unit.chassisId) || null : null; }
function weaponOf(id) { return MAP.weapon.get(id) || null; }
function weaponName(id) { const w = weaponOf(id); return w ? w.name : (id ? String(id) : '—'); }
function traitInfo(id) {
  const t = MAP.trait.get(id);
  return t ? { id, ...t } : { id, name: id ? String(id) : '未知特性', desc: '（数据缺失）', rarity: 'common' };
}
function frontOf(state) { return (state && state.frontId && MAP.front.get(state.frontId)) || FRONTS[0] || null; }
function rarityInfo(r) {
  if (r == null) return RARITY.common;
  if (typeof r === 'number') return [RARITY.common, RARITY.common, RARITY.uncommon, RARITY.rare, RARITY.epic, RARITY.legendary][clamp(Math.round(r), 0, 5)] || RARITY.common;
  return RARITY[String(r)] || RARITY[String(r).toLowerCase()] || { label: String(r), cls: 'r1' };
}
function statusBadge(status) {
  const s = PILOT_STATUS[status] || { label: String(status || '—'), cls: 'muted' };
  return `<span class="ei-badge ei-badge--${s.cls}">${esc(s.label)}</span>`;
}
function unitStatusBadge(status) {
  const s = UNIT_STATUS[status] || { label: String(status || '—'), cls: 'muted' };
  return `<span class="ei-badge ei-badge--${s.cls}">${esc(s.label)}</span>`;
}
function chip(text, cls) { return `<span class="ei-chip${cls ? ' ei-chip--' + cls : ''}">${esc(text)}</span>`; }
function stars(n, max) {
  const v = clamp(Math.round(Number(n) || 0), 0, max || 10);
  return `<span class="ei-stars" title="烈度 ${v}/10">${'★'.repeat(v)}${'☆'.repeat((max || 10) - v)}</span>`;
}
function gcolor(n) {
  const v = clamp(Number(n) || 0, 0, 20);
  if (v < 6) return '#a4947a';
  if (v < 10) return '#2e7cd2';
  if (v < 14) return '#2f9e4f';
  if (v < 18) return '#f07f1e';
  return '#d64545';
}
function gradeChip(n) {
  const g = grade(n);
  return `<span class="ei-grade" style="color:${gcolor(g.n)}">${esc(g.label)}</span>`;
}
function bar(value, max, color, cls) {
  const v = Number(value) || 0;
  const m = Number(max) || 1;
  const pct = clamp(v / m * 100, 0, 100);
  return `<span class="ei-bar${cls ? ' ' + cls : ''}"><i style="width:${pct.toFixed(1)}%;background:${color || 'var(--ei-orange)'}"></i></span>`;
}
function hpColor(ratio) { return ratio > 0.6 ? 'var(--ei-green)' : ratio > 0.3 ? 'var(--ei-yellow)' : 'var(--ei-red)'; }
function stressColor(v) { const n = Number(v) || 0; return n > 70 ? 'var(--ei-red)' : n > 40 ? 'var(--ei-orange)' : 'var(--ei-green)'; }
function fatigueColor(v) { const n = Number(v) || 0; return n > 70 ? 'var(--ei-red)' : n > 40 ? 'var(--ei-orange)' : 'var(--ei-blue)'; }
function clampText(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
function emptyState(text) { return `<div class="empty">${esc(text)}</div>`; }
function avatar(pilot, size) {
  const src = pilot ? pilotPortrait(pilot) : pilotPortrait(null);
  return `<span class="ei-avatar${size ? ' ei-avatar--' + size : ''}"><img src="${esc(src)}" alt="${esc(pilot ? pilot.name : '')}" loading="lazy"></span>`;
}
function mechaImg(chassisId, cls) {
  return `<img class="${cls || 'ei-mecha-img'}" src="${esc(mechaArt(chassisId))}" alt="" loading="lazy">`;
}
function sceneBanner(name, title, sub, actionsHtml) {
  return `<div class="ei-banner" style="background-image:url('${esc(scene(name))}')">
    <div class="ei-banner-shade"></div>
    <div class="ei-banner-inner">
      <div class="ei-banner-title">${esc(title)}</div>
      ${sub ? `<div class="ei-banner-sub">${esc(sub)}</div>` : ''}
    </div>
    ${actionsHtml ? `<div class="ei-banner-actions">${actionsHtml}</div>` : ''}
  </div>`;
}

/** 最终属性（人 + 机） */
function finalStats(state, pilot, unit) {
  if (unit) {
    try {
      const s = unitStats(state, unit);
      if (s && typeof s === 'object') {
        const out = {};
        STAT_KEYS.forEach(k => { out[k] = Number(s[k]) || 0; });
        return out;
      }
    } catch (err) { /* 回退 */ }
  }
  const base = (pilot && pilot.stats) || (unit && unit.stats) || {};
  const add = (unit && unit.stats) || {};
  const out = {};
  STAT_KEYS.forEach(k => { out[k] = clamp((Number(base[k]) || 0) + (Number(add[k]) || 0), 0, 20); });
  return out;
}

function teamGradeInfo(state) {
  let label = 'G', filled = 0, avg = 0;
  try {
    const g = teamGrade(state);
    if (g && typeof g === 'object') {
      label = String(g.label || 'G');
      filled = Number(g.filled) || 0;
      avg = Number(g.n) || 0;
    }
  } catch (err) { /* 忽略 */ }
  const meta = TEAM_META[label] || TEAM_META.G;
  return { label, name: meta.name, color: meta.color, filled, avg };
}

function unitPower(state, unit) {
  if (!unit) return 0;
  const st = finalStats(state, pilotById(state, unit.pilotId), unit);
  const ratio = unit.maxHp > 0 ? clamp((unit.hp || 0) / unit.maxHp, 0, 1) : 1;
  return STAT_KEYS.reduce((sum, k) => sum + st[k], 0) / STAT_KEYS.length + ratio * 2;
}

/* ---------- v3：评级 / 特性 tooltip / 训练盘 / 变体 辅助 ---------- */
function ratingOf(pilot, state) {
  try {
    const r = pilotRating(pilot, state);
    return r && Number.isFinite(Number(r.stars)) ? r : null;
  } catch (err) { return null; }
}
function ratingTag(r, cls) {
  if (!r) return '';
  return `<span class="ei-rating${cls ? ' ' + cls : ''}" title="综合评级 ${r.stars}/1000 · 特性分 ${r.traitScore} · 属性分 ${r.statScore} · 天赋 ${r.talentScore}"><b>★${fmt(r.stars)}</b><em>${esc(r.grade)}</em></span>`;
}
/** 特性 chip：带 data-trait-id，交给 attachTraitTips 渲染悬浮窗 */
function traitChip(id, kind) {
  const t = traitInfo(id);
  const r = rarityInfo(t.rarity);
  return `<span class="ei-trait ${r.cls}" ${traitTipAttrs(id, kind || 'pilot')}>${esc(t.name)}<em>${esc(r.label)}</em></span>`;
}
function ensureBoardSafe(state) {
  try { return ensureBoard(state); } catch (err) { return null; }
}
const BASE_CHASSIS = new Map(MECHA.filter(m => !m.baseId && !m.variantOf).map(m => [m.id, m]));
function baseOfChassis(m) { return m && m.baseId ? (MAP.mecha.get(m.baseId) || null) : (m || null); }
function chassisUnlocked(state, m) {
  if (!m) return false;
  if (m.baseId) {
    const base = baseOfChassis(m);
    if (base && mechaUnlocked(state, base) && Number(m.year) <= Number((state && state.year) || 1974)) return true;
    const node = techNode(state, m.techNode || m.baseId);
    return !!(node && node.unlocked);
  }
  return mechaUnlocked(state, m);
}
function variantChip(m) {
  return m && m.baseId ? chip(m.variantTag || '变体', 'orange') : '';
}
function seatOfUnit(state, unit) {
  if (!unit) return null;
  if (unit.seat) return unit.seat;
  const seats = (state && state.seats) || {};
  for (const s of SEATS) if (seats[s] === unit.id) return s;
  const idx = ((state && state.reserves) || []).indexOf(unit.id);
  return idx >= 0 ? 'R' + (idx + 1) : null;
}

function techNode(state, chassisId) {
  const nodes = (state && state.tech && state.tech.nodes) || {};
  const keys = [chassisId, 'N-' + chassisId, String(chassisId).replace(/^N-/, '')];
  for (const k of keys) if (nodes[k]) return nodes[k];
  const hit = Object.keys(nodes).find(k => k === chassisId || k.endsWith('-' + chassisId));
  return hit ? nodes[hit] : null;
}
function nodePct(node) {
  if (!node) return 0;
  if (node.unlocked) return 100;
  const p = Number(node.progress) || 0;
  let cost = Number(node.cost);
  if (!(cost > 0)) cost = p > 100 ? p : 100;
  let pct = p / cost * 100;
  if (pct > 100 && p <= 100) pct = p;
  return clamp(pct, 0, 100);
}
function mechaUnlocked(state, m) {
  const node = techNode(state, m.nodeId || m.node || m.id);
  if (node && node.unlocked) return true;
  return Number(m.year) <= Number((state && state.year) || 1974);
}

function act(actions, method, ...args) {
  if (!actions || typeof actions[method] !== 'function') {
    toast(`接口未接入：${method}`, 'warn');
    return undefined;
  }
  try {
    return actions[method](...args);
  } catch (err) {
    console.error('[ui] action 执行失败：' + method, err);
    toast(`操作失败：${err && err.message ? err.message : err}`, 'error');
    return undefined;
  }
}

/** 统一挂载：innerHTML + 事件代理 */
function mount(root, html, handlers) {
  root.innerHTML = html;
  const shell = root.firstElementChild;
  if (!shell) return null;
  const fire = (fn, el, ev) => {
    try {
      const r = fn(el, ev);
      if (r && typeof r.catch === 'function') r.catch(err => { console.error('[ui] 事件处理失败', err); toast('操作失败：' + (err && err.message ? err.message : err), 'error'); });
    } catch (err) {
      console.error('[ui] 事件处理失败', err);
      toast('操作失败：' + (err && err.message ? err.message : err), 'error');
    }
  };
  shell.addEventListener('click', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el || !shell.contains(el)) return;
    const fn = handlers[el.dataset.act];
    if (typeof fn === 'function') { ev.preventDefault(); fire(fn, el, ev); }
  });
  shell.addEventListener('change', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-change]') : null;
    if (!el || !shell.contains(el)) return;
    const fn = handlers[el.dataset.change];
    if (typeof fn === 'function') fire(fn, el, ev);
  });
  return shell;
}

/* ============================================================
 * 2. 页面骨架 / 日程辅助
 * ========================================================== */
function pageHead(jp, cn, sub, actionsHtml) {
  return `<header class="ei-pagehead">
    <div class="ei-titlewrap">
      <span class="ei-titlejp">${esc(jp)}</span>
      <h1 class="ei-title">${esc(cn)}</h1>
      ${sub ? `<p class="ei-sub">${esc(sub)}</p>` : ''}
    </div>
    ${actionsHtml ? `<div class="ei-head-actions">${actionsHtml}</div>` : ''}
  </header>`;
}

function facilityLevel(state, key) {
  const f = (state && state.base && state.base.facilities) || {};
  const v = Number(f[key]);
  return Number.isFinite(v) ? v : 1;
}
function logLine(item) {
  if (!item) return '';
  const key = logTypeKey(item.type);
  const t = LOG_TYPES[key] || LOG_TYPES.info;
  return `<li class="ei-logline ei-logline--${key}">
    <span class="ei-logtime">${esc(item.t || '')}</span>
    <span class="ei-logtype">${t.ico} ${esc(t.label)}</span>
    <span class="ei-logtext">${esc(item.text || '')}</span>
  </li>`;
}
function logTypeKey(type) {
  const s = String(type || '').toLowerCase();
  if (LOG_TYPES[s]) return s;
  if (/battle|combat|战/.test(s)) return 'battle';
  if (/train|培养|养成/.test(s)) return 'train';
  if (/tech|research|科技|机/.test(s)) return 'tech';
  if (/event|事件|story|剧情/.test(s)) return 'event';
  if (/base|logi|supply|后勤|维修/.test(s)) return 'base';
  return 'info';
}

function scheduleForYear(state) {
  const list = Array.isArray(state.battleSchedule)
    ? state.battleSchedule.filter(m => m && Number(m.year) === Number(state.year))
    : [];
  if (list.length) return list;
  try { return (buildScheduleForYear(state, Number(state.year)) || []).filter(Boolean); }
  catch (err) { return []; }
}
function upcomingBattle(state) {
  try {
    const n = nextBattleWeek(state);
    if (n && n.year === state.year) return n;
    if (n) return n;
  } catch (err) { /* 回退 */ }
  const list = scheduleForYear(state).filter(m => !m.done && Number(m.week) >= Number(state.week));
  list.sort((a, b) => a.week - b.week);
  return list[0] || null;
}
function monthOfWeek(w) { return clamp(Math.ceil((Number(w) * 12) / 52), 1, 12); }

/* ============================================================
 * 3. 概况（名册 + 日程盘 + 情报）
 * ========================================================== */
function rosterItem(state, pilot) {
  const unit = ((state.units) || []).find(u => u && u.pilotId === pilot.id) || null;
  const seat = seatOfUnit(state, unit);
  const stats = pilot.stats || {};
  const rating = ratingOf(pilot, state);
  const minis = STAT_KEYS.map(k => {
    const v = Number(stats[k]) || 0;
    return `<span class="ei-mini" title="${esc(statLabel(k))} ${grade(v).label}"><i style="height:${clamp(v / 20 * 100, 4, 100)}%;background:${gcolor(v)}"></i></span>`;
  }).join('');
  const fatigue = Math.round(Number(pilot.fatigue) || 0);
  const injury = Math.round(Number(pilot.injuryWeeks) || 0);
  return `<li class="ei-roster-item" data-act="pilot" data-id="${esc(pilot.id)}" title="点击查看机师详情">
    ${avatar(pilot, 'sm')}
    <div class="ei-roster-main">
      <div class="ei-roster-name">${esc(pilot.name || '无名')}
        <span class="ei-roster-nation">${esc(nationLabel(pilot.nation))}${pilot.age != null ? ' · ' + esc(pilot.age) + '岁' : ''}</span>
        ${rating ? `<span class="ei-roster-rating" title="综合评级">★${fmt(rating.stars)} <em>${esc(rating.grade)}</em></span>` : ''}
      </div>
      <div class="ei-roster-minis">${minis}</div>
    </div>
    <div class="ei-roster-side">
      ${statusBadge(pilot.status)}
      <span class="ei-roster-seat">${seat ? esc(String(seat).startsWith('R') ? '预备' : seat) : '未编成'}</span>
      ${fatigue > 0 ? `<span class="ei-roster-cond" title="疲劳 ${fatigue}">疲${fatigue}</span>` : ''}
      ${injury > 0 ? `<span class="ei-roster-cond ei-roster-cond--red" title="伤病 ${injury} 周">伤${injury}</span>` : ''}
    </div>
  </li>`;
}

function calendarHtml(state) {
  const schedule = scheduleForYear(state);
  const battleMap = new Map();
  schedule.forEach(m => { if (m && m.week) battleMap.set(Number(m.week), m); });
  const pending = Array.isArray(state.pendingEvents) ? state.pendingEvents.length : 0;
  const curWeek = Number(state.week) || 1;
  const months = Array.from({ length: 12 }, () => []);
  for (let w = 1; w <= 52; w++) months[monthOfWeek(w) - 1].push(w);
  const monthHtml = months.map((weeks, i) => {
    const cells = weeks.map(w => {
      const mission = battleMap.get(w);
      const isCurrent = w === curWeek;
      const isPast = w < curWeek;
      const isBattle = !!mission && !mission.done;
      const isEvent = isCurrent && pending > 0;
      let ico = '';
      if (isBattle) ico = `<img class="ei-week-beta" src="${esc(betaArt('BETA-SOLDIER'))}" alt="BETA">`;
      else if (isEvent) ico = '<span class="ei-week-alert">!</span>';
      else ico = weekTrainIcon(w);
      const cls = ['ei-week', isCurrent ? 'is-current' : '', isPast ? 'is-past' : '', isBattle ? 'is-battle' : '', isEvent ? 'is-event' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-act="weekinfo" data-w="${w}" title="第 ${w} 周${mission ? ' · ' + esc(mission.name || '固定作战') : (isCurrent ? ' · 本周' : '')}">
        <span class="ei-week-n">${w}</span>${ico}
      </button>`;
    }).join('');
    return `<div class="ei-cal-month"><div class="ei-cal-mlabel">${i + 1}月</div><div class="ei-cal-weeks">${cells}</div></div>`;
  }).join('');
  return `<div class="ei-panel ei-cal-panel">
    <div class="ei-panelhead">
      <h2 class="ei-panel-title">年間日程盤</h2>
      <span class="ei-panel-sub">${esc(state.year)} 年 · 第 ${curWeek} 周 · ${esc(seasonOf(curWeek))}</span>
    </div>
    <div class="ei-cal">${monthHtml}</div>
    <div class="ei-cal-legend">
      <span><i class="ei-dot ei-dot--cur"></i>本周</span>
      <span><i class="ei-dot ei-dot--battle"></i>固定作战</span>
      <span><i class="ei-dot ei-dot--event"></i>待办事件</span>
      <span><i class="ei-dot ei-dot--train"></i>训练 / 休整</span>
    </div>
  </div>`;
}

function intelHtml(state) {
  const front = frontOf(state);
  const tg = teamGradeInfo(state);
  const seatCount = SEATS.filter(s => (state.seats || {})[s]).length;
  const reserveCount = ((state.reserves || []).filter(Boolean)).length;
  const next = upcomingBattle(state);
  const pendingIds = Array.isArray(state.pendingEvents) ? state.pendingEvents.slice(0, 3) : [];
  const pending = pendingIds.map(id => MAP.event.get(id) || EVENTS.find(e => e && e.id === id)).filter(Boolean);
  const recent = (Array.isArray(state.log) ? state.log.slice(-6).reverse() : []);

  return `<div class="ei-panel ei-intel-card">
      <div class="ei-panelhead"><h2 class="ei-panel-title">部隊情報</h2></div>
      <div class="ei-grade-row">
        <div class="ei-grade-letter" style="border-color:${tg.color};color:${tg.color}">${esc(tg.label)}</div>
        <div class="ei-grade-meta">
          <b>团队等级 · ${esc(tg.name)}</b>
          <span>${tg.filled}/9 席 · 平均 ${tg.avg.toFixed(1)}</span>
          <span>在役 ${(state.pilots || []).filter(p => p.status === 'active').length} 名 · 机体 ${(state.units || []).length} 台</span>
        </div>
      </div>
      <dl class="ei-kv">
        <div><dt>战线</dt><dd>${esc(front ? front.name : '未指定')}</dd></div>
        <div><dt>烈度</dt><dd>${front ? stars(front.intensity) : '—'}</dd></div>
        <div><dt>拨款 / 补给</dt><dd>×${(Number(front && front.funding) || 1).toFixed(2)} / ×${(Number(front && front.supply) || 1).toFixed(2)}</dd></div>
        <div><dt>编制</dt><dd>${seatCount}/9 席 · 预备 ${reserveCount}/3</dd></div>
      </dl>
      <div class="ei-nextbattle">
        <div class="ei-nextbattle-k">下一场固定作战</div>
        ${next
      ? `<div class="ei-nextbattle-v">${esc(next.year)} 年 W${String(next.week).padStart(2, '0')} · ${esc(next.grade || 'B')} 级<br><span>${esc(next.name || '战线作战')}</span></div>`
      : '<div class="ei-nextbattle-v ei-muted">本年度作战日程已完结</div>'}
      </div>
    </div>
    <div class="ei-panel ei-intel-card">
      <div class="ei-panelhead"><h2 class="ei-panel-title">待办事件</h2><span class="ei-panel-sub">${pending.length} 件</span></div>
      ${pending.length
      ? `<ul class="ei-pending">${pending.map(ev => `<li><span class="ei-pending-title">${esc(ev.title || ev.id)}</span><button type="button" class="btn btn-sm" data-act="event" data-id="${esc(ev.id)}">查看</button></li>`).join('')}</ul>`
      : '<p class="ei-muted ei-emptyline">暂无待办事件。推进一周看看会发生什么。</p>'}
    </div>
    <div class="ei-panel ei-intel-card">
      <div class="ei-panelhead"><h2 class="ei-panel-title">最近日志</h2></div>
      <ul class="ei-logmini">${recent.length ? recent.map(logLine).join('') : '<li class="ei-muted">暂无记录</li>'}</ul>
    </div>`;
}

function schedulePanel(state) {
  const schedule = scheduleForYear(state).slice().sort((a, b) => Number(a.week) - Number(b.week));
  const cur = Number(state.week) || 1;
  const rows = schedule.map(m => {
    const w = Number(m.week) || 0;
    const done = !!m.done;
    const due = w === cur;
    return `<li class="ei-mission${done ? ' is-done' : ''}${due ? ' is-due' : ''}">
      <span class="ei-mission-week">W${String(w).padStart(2, '0')}</span>
      <span class="ei-mission-grade">${esc(m.grade || 'B')}</span>
      <span class="ei-mission-name">${esc(m.name || '战线作战')}</span>
      <span class="ei-mission-terrain">${esc(m.terrain || '')}</span>
      <span class="ei-mission-state">${done ? '已结束' : due ? '本周' : '待命'}</span>
    </li>`;
  }).join('');
  return `<div class="ei-panel ei-mission-panel">
    <div class="ei-panelhead"><h2 class="ei-panel-title">年度作战日程</h2><span class="ei-panel-sub">${schedule.length} 场固定作战 · 历史节点年会出现 S 级</span></div>
    ${schedule.length ? `<ul class="ei-mission-list">${rows}</ul>` : '<p class="ei-muted ei-emptyline">本年度作战日程尚未生成</p>'}
  </div>`;
}

function renderOverview(root, state, actions) {
  const pilots = (state.pilots || []).slice().sort((a, b) => {
    const rank = st => ({ active: 0, cadet: 1, injured: 2, retired: 3, dead: 4 })[st] ?? 9;
    return rank(a.status) - rank(b.status);
  });
  const tg = teamGradeInfo(state);
  const week = Number(state.week) || 1;
  const battle = upcomingBattle(state);
  ensureBoardSafe(state);
  let boardHtml = '';
  try { boardHtml = renderBoard(state, actions); }
  catch (err) { console.error('[ui] 训练盘渲染失败', err); }
  const html = `<div class="ei-page ei-overview">
    <div class="ei-overview-grid">
      <aside class="ei-col-roster">
        <div class="ei-panel ei-roster-panel">
          <div class="ei-panelhead">
            <h2 class="ei-panel-title">部隊名簿</h2>
            <span class="ei-panel-sub">${pilots.length} 名 · 等级 <b style="color:${tg.color}">${esc(tg.label)}</b></span>
          </div>
          <ul class="ei-roster-list" data-act="none">
            ${pilots.length ? pilots.map(p => rosterItem(state, p)).join('') : emptyState('还没有机师')}
          </ul>
        </div>
      </aside>
      <section class="ei-col-cal">
        ${calendarHtml(state)}
        <div class="ei-panel ei-weeknow">
          <div class="ei-weeknow-left">
            <span class="ei-weeknow-label">本周行动</span>
            <b>${esc(dateLabel(state.year, week))}</b>
            <span class="ei-muted">${battle && Number(battle.week) === week ? '固定作战待出击' : '训练 / 休整周'}</span>
          </div>
          <div class="ei-weeknow-right">
            <button type="button" class="btn btn-primary cmd-big" data-act="week">▶ 推进一周</button>
            <button type="button" class="btn cmd-big" data-act="advance">⏩ 到事件 / 战斗</button>
          </div>
        </div>
        ${schedulePanel(state)}
      </section>
      <aside class="ei-col-intel">${intelHtml(state)}</aside>
    </div>
    ${boardHtml ? `<div class="ei-board-wrap">${boardHtml}</div>` : ''}
  </div>`;

  const shell = mount(root, html, {
    week() { act(actions, 'advanceWeek'); },
    advance() { act(actions, 'advanceToEventOrBattle'); },
    pilot(el) { openPilotDetail(state, pilotById(state, el.dataset.id), actions); },
    event(el) {
      const rootEl = document.getElementById('modal-root');
      if (rootEl && rootEl.children.length) { toast('请先处理当前弹窗', 'warn'); return; }
      showEventById(state, el.dataset.id, actions);
    },
    weekinfo(el) {
      const w = Number(el.dataset.w);
      const mission = scheduleForYear(state).find(m => Number(m.week) === w);
      if (mission) toast(`W${w} 固定作战：${mission.name || '作战'}（${mission.grade || 'B'} 级）`, 'battle');
      else if (w === Number(state.week)) toast('本周正在行动中', 'info');
      else if (w < Number(state.week)) toast(`W${w} 已过去`, 'info');
      else toast(`W${w} 常规训练周`, 'info');
    }
  });
  // 周训练盘：事件委托（选格 / 队伍训练重点），每次重渲染后重新绑定
  if (shell) {
    const boardEl = shell.querySelector('.bd-board');
    if (boardEl) {
      try { bindBoard(boardEl, state, actions); }
      catch (err) { console.error('[ui] 训练盘绑定失败', err); }
    }
  }
}

/* ============================================================
 * 4. 机师页
 * ========================================================== */
function pilotCard(state, p) {
  const unit = ((state.units) || []).find(u => u && u.pilotId === p.id) || null;
  const seat = seatOfUnit(state, unit);
  const stats = p.stats || {};
  const rating = ratingOf(p, state);
  const statCells = STAT_KEYS.map(k => {
    const v = Number(stats[k]) || 0;
    return `<div class="ei-pstat" title="${esc(statLabel(k))} ${grade(v).label}">
      <span class="ei-pstat-k">${esc(k)}</span>
      <span class="ei-pstat-bar"><i style="height:${clamp(v / 20 * 100, 4, 100)}%;background:${gcolor(v)}"></i></span>
      <b style="color:${gcolor(v)}">${esc(grade(v).label)}</b>
    </div>`;
  }).join('');
  const personal = (Array.isArray(p.personal) ? p.personal : []);
  const traits = personal.slice(0, 4).map(id => traitChip(id, 'pilot')).join('');
  const totalTraits = personal.length;
  const stress = Math.round(Number(p.stress) || 0);
  const fatigue = Math.round(Number(p.fatigue) || 0);
  const injury = Math.round(Number(p.injuryWeeks) || 0);
  const focus = (Array.isArray(p.focus) ? p.focus : []).map(k => statLabel(k));
  return `<article class="ei-pilot-card" data-act="pilot" data-id="${esc(p.id)}" title="点击查看详情">
    <div class="ei-pilot-portrait">${avatar(p, 'lg')}
      ${statusBadge(p.status)}
    </div>
    <div class="ei-pilot-body">
      <div class="ei-pilot-name">${esc(p.name || '无名')}${ratingTag(rating)}</div>
      <div class="ei-pilot-meta">${esc(nationLabel(p.nation))}${p.age != null ? ' · ' + esc(p.age) + ' 岁' : ''}${seat ? ' · ' + esc(String(seat).startsWith('R') ? '预备' : seat) : ' · 未编成'}</div>
      <div class="ei-pstats">${statCells}</div>
      <div class="ei-pilot-traits">${rating ? `<span class="ei-trait ei-trait--score">特性分 ${rating.traitScore}</span>` : ''}${traits || '<span class="ei-trait ei-trait--dim">无个人特性</span>'}${totalTraits > 4 ? `<span class="ei-trait ei-trait--dim">+${totalTraits - 4}</span>` : ''}</div>
      <div class="ei-pilot-cond">
        <span class="ei-cond"><em>压力</em>${bar(stress, 100, stressColor(stress))}<b>${stress}</b></span>
        <span class="ei-cond"><em>疲劳</em>${bar(fatigue, 100, fatigueColor(fatigue))}<b>${fatigue}</b></span>
        <span class="ei-cond"><em>伤病</em><b class="${injury > 0 ? 'ei-danger' : ''}">${injury > 0 ? injury + ' 周' : '无'}</b></span>
      </div>
      <div class="ei-pilot-focus">训练倾向：${focus.length ? focus.map(f => `<span class="ei-chip ei-chip--blue">${esc(f)}</span>`).join('') : '<span class="ei-muted">未设置</span>'}</div>
    </div>
  </article>`;
}

function renderPilots(root, state, actions) {
  const pilots = (state.pilots || []);
  const counts = { all: pilots.length };
  Object.keys(PILOT_STATUS).forEach(k => { counts[k] = pilots.filter(p => p.status === k).length; });
  const filter = ui.pilotFilter === 'all' || PILOT_STATUS[ui.pilotFilter] ? ui.pilotFilter : 'all';
  const list = filter === 'all' ? pilots : pilots.filter(p => p.status === filter);
  const chips = ['all', ...Object.keys(PILOT_STATUS)].map(k => {
    const label = k === 'all' ? '全部' : PILOT_STATUS[k].label;
    return `<button type="button" class="ei-chip ei-chip--filter${ui.pilotFilter === k ? ' is-on' : ''}" data-act="filter" data-filter="${k}">${esc(label)}<b>${counts[k] || 0}</b></button>`;
  }).join('');
  const html = `<div class="ei-page">
    ${pageHead('機師名簿', '机师名册', `7 属性 · 9 通用特性 · 个人特性 · 压力/疲劳/伤病（共 ${pilots.length} 名）`,
    `<button type="button" class="btn btn-primary" data-act="recruit">＋ 招募机师</button>`)}
    <div class="ei-filterbar">${chips}</div>
    <div class="ei-pilots-grid">
      ${list.length ? list.map(p => pilotCard(state, p)).join('') : emptyState('没有符合条件的机师')}
    </div>
  </div>`;
  mount(root, html, {
    filter(el) { ui.pilotFilter = el.dataset.filter || 'all'; renderPilots(root, state, actions); },
    pilot(el) { openPilotDetail(state, pilotById(state, el.dataset.id), actions); },
    recruit() { openRecruitModal(state, actions); }
  });
}

export function openPilotDetail(state, pilot, actions) {
  if (!pilot) { toast('找不到该机师', 'warn'); return null; }
  const unit = ((state.units) || []).find(u => u && u.pilotId === pilot.id) || null;
  const chassis = mechaOf(unit);
  const seat = seatOfUnit(state, unit);
  const stats = pilot.stats || {};
  const final = finalStats(state, pilot, unit);
  const rating = ratingOf(pilot, state);
  const focusDraft = (Array.isArray(pilot.focus) ? pilot.focus.filter(k => STAT_KEYS.includes(k)) : []).slice(0, 3);
  const stress = Math.round(Number(pilot.stress) || 0);
  const fatigue = Math.round(Number(pilot.fatigue) || 0);
  const injury = Math.round(Number(pilot.injuryWeeks) || 0);
  const assignText = unit
    ? `${chassis ? chassis.name : (unit.name || unit.chassisId)}${seat ? ' · ' + (String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat + ' ' + seatLabel(seat)) : ' · 未编入'}`
    : '未配属机体';

  const statRows = STAT_KEYS.map(k => {
    const v = Number(stats[k]) || 0;
    const fv = Number(final[k]);
    return `<div class="ei-strow">
      <span class="ei-strow-k">${esc(statLabel(k))}</span>
      ${bar(v, 20, gcolor(v), 'ei-bar--lg')}
      <span class="ei-strow-v" style="color:${gcolor(v)}">${esc(grade(v).label)}<em>${Number.isFinite(fv) ? ' / ' + grade(fv).label : ''}</em></span>
    </div>`;
  }).join('');

  const general = GENERAL_TRAITS.map(t => {
    if (t.key === 'G7') {
      const raw = pilot.preferred != null ? pilot.preferred : (pilot.general || {}).G7;
      const text = typeof raw === 'string' ? (/ranged|远程/i.test(raw) ? '远程偏好' : '近战偏好') : (Number(raw) === 1 ? '远程偏好' : '近战偏好');
      return `<div class="ei-traitrow" title="${esc(t.desc)}"><span><b>${t.key}</b> ${esc(t.name)}</span><span class="ei-chip">${esc(text)}</span></div>`;
    }
    const v = Number((pilot.general || {})[t.key]) || 0;
    return `<div class="ei-traitrow" title="${esc(t.desc)}"><span><b>${t.key}</b> ${esc(t.name)}</span>${gradeChip(v)}</div>`;
  }).join('');

  const personal = (Array.isArray(pilot.personal) ? pilot.personal : []);
  const body = `<div class="ei-detail">
    <div class="ei-detail-left">
      <div class="ei-portrait-xl">${avatar(pilot, 'xl')}</div>
      <div class="ei-detail-name">${esc(pilot.name || '无名')}</div>
      <div class="ei-detail-badges">
        ${statusBadge(pilot.status)}
        ${chip(nationLabel(pilot.nation), 'blue')}
        ${chip((pilot.gender === 'F' ? '女' : '男') + (pilot.age != null ? ' · ' + pilot.age + '岁' : ''))}
      </div>
      ${rating ? `<div class="ei-rating-panel">
        <div class="ei-rating-panel-head">${ratingTag(rating, 'ei-rating--lg')}<span class="ei-rating-panel-label">1—1000 星评级</span></div>
        <div class="ei-rating-breakdown">
          <span>特性分 <b>${rating.traitScore}</b></span>
          <span>属性分 <b>${rating.statScore}</b></span>
          <span>天赋 <b>${rating.talentScore}</b></span>
          ${rating.veteranScore ? `<span>老兵 <b>${rating.veteranScore}</b></span>` : ''}
        </div>
      </div>` : ''}
      <div class="ei-detail-assign">配属：${esc(assignText)}</div>
      <div class="ei-detail-conds">
        <div class="ei-condline"><span>压力</span>${bar(stress, 100, stressColor(stress))}<b>${stress}</b></div>
        <div class="ei-condline"><span>疲劳</span>${bar(fatigue, 100, fatigueColor(fatigue))}<b>${fatigue}</b></div>
        <div class="ei-condline"><span>伤病</span>${bar(injury, 8, 'var(--ei-red)')}<b>${injury > 0 ? injury + ' 周' : '健康'}</b></div>
      </div>
      <div class="ei-detail-career">
        <span>出击 <b>${fmt(pilot.missions || 0)}</b></span>
        <span>击坠 <b>${fmt(pilot.kills || 0)}</b></span>
        <span>经验 <b>${fmt(pilot.exp || 0)}</b></span>
      </div>
    </div>
    <div class="ei-detail-right">
      <section class="ei-detail-sec"><h3>7 项属性</h3>${statRows}</section>
      <section class="ei-detail-sec"><h3>9 项通用特性</h3><div class="ei-traits9">${general}</div></section>
      <section class="ei-detail-sec"><h3>个人特性 <em>（${personal.length} 条 · 悬停查看评分）</em></h3>
        <div class="ei-traitpool">${personal.length ? personal.map(id => traitChip(id, 'pilot')).join('') : '<span class="ei-muted">暂无个人特性（可通过事件 / 训练 / 战斗获得）</span>'}</div>
      </section>
      <section class="ei-detail-sec"><h3>训练倾向 <em>（选 1—3 项）</em></h3>
        <div class="ei-focusrow" data-focus-row>${focusButtons(focusDraft)}</div>
        <p class="ei-muted ei-tip">当前：<b data-focus-hint>${focusDraft.map(k => statLabel(k)).join('、') || '未设置'}</b></p>
      </section>
      <div class="ei-detail-actions">
        <button type="button" class="btn btn-primary" data-act="focus-apply">应用训练倾向</button>
        <button type="button" class="btn" data-act="rest">安排休整</button>
        <button type="button" class="btn btn-danger" data-act="dismiss">退役 / 解雇</button>
      </div>
    </div>
  </div>`;

  const overlay = openModal(body, { title: '機師詳細', wide: true, noVN: true, className: 'ei-modal-pilot' });
  const row = overlay.querySelector('[data-focus-row]');
  const hint = overlay.querySelector('[data-focus-hint]');
  const paint = () => {
    if (row) row.innerHTML = focusButtons(focusDraft);
    if (hint) hint.textContent = focusDraft.map(k => statLabel(k)).join('、') || '未设置';
  };
  overlay.addEventListener('click', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return;
    const a = el.dataset.act;
    if (a === 'focus-toggle') {
      ev.preventDefault();
      const k = el.dataset.stat;
      const i = focusDraft.indexOf(k);
      if (i >= 0) {
        if (focusDraft.length <= 1) { toast('至少保留 1 项训练倾向', 'warn'); return; }
        focusDraft.splice(i, 1);
      } else {
        if (focusDraft.length >= 3) { toast('训练倾向最多 3 项', 'warn'); return; }
        focusDraft.push(k);
      }
      paint();
    } else if (a === 'focus-apply') {
      ev.preventDefault();
      if (!focusDraft.length) { toast('至少选择 1 项训练倾向', 'warn'); return; }
      closeModal();
      act(actions, 'setPilotFocus', pilot.id, focusDraft.slice());
    } else if (a === 'rest') {
      ev.preventDefault();
      closeModal();
      act(actions, 'restPilot', pilot.id);
    } else if (a === 'dismiss') {
      ev.preventDefault();
      confirmDialog({
        title: '退役 / 解雇',
        text: `确定让 ${pilot.name || '该机师'} 退役 / 离开部队吗？此操作不可撤销。`,
        okText: '确认退役',
        danger: true
      }).then(ok => {
        if (!ok) return;
        closeModal();
        act(actions, 'dismissPilot', pilot.id);
        toast('已办理退役', 'ok');
      });
    }
  });
  return overlay;
}

function focusButtons(draft) {
  return STAT_KEYS.map(k => {
    const on = draft.includes(k);
    const disabled = !on && draft.length >= 3;
    return `<button type="button" class="ei-focusbtn${on ? ' is-on' : ''}" data-act="focus-toggle" data-stat="${k}"${disabled ? ' disabled' : ''}>
      ${esc(statLabel(k))}<em>${esc(k)}</em>
    </button>`;
  }).join('');
}

export function openRecruitModal(state, actions) {
  const pilots = (state.pilots || []);
  const active = pilots.filter(p => p.status === 'active').length;
  const cadet = pilots.filter(p => p.status === 'cadet').length;
  const front = frontOf(state);
  const body = `<div class="ei-recruit">
    <p class="ei-vn-text">“部队需要新鲜血液。要现在招募一名学员吗？”</p>
    <ul class="ei-recruit-facts">
      <li><span>当前战线</span><b>${esc(front ? front.name : '—')}</b></li>
      <li><span>生源质量</span><b>${front && front.recruit ? '★'.repeat(clamp(Number(front.recruit), 1, 5)) : '—'}</b></li>
      <li><span>在役 / 学员</span><b>${active} / ${cadet}</b></li>
      <li><span>新兵特性</span><b>随机 0—3 条</b></li>
    </ul>
    <p class="ei-muted ei-tip">新兵自带随机个人特性（0—3 条，普通/稀有/传说）；个人特性悬停可查看评分与效果。</p>
    <div class="ei-vn-actions">
      <button type="button" class="btn btn-primary" data-act="recruit-now">招募一名学员</button>
    </div>
  </div>`;
  const overlay = openModal(body, {
    title: '招募',
    vn: true,
    scene: 'base',
    portrait: pilotPortrait(pilots[Number(state.week || 1) % Math.max(1, pilots.length)] || pilots[0] || null),
    noFoot: true,
    className: 'ei-modal-recruit'
  });
  overlay.addEventListener('click', ev => {
    if (!ev.target || !ev.target.closest) return;
    if (!ev.target.closest('[data-act="recruit-now"]')) return;
    ev.preventDefault();
    closeModal();
    act(actions, 'recruitPilot');
  });
  return overlay;
}

/* ============================================================
 * 5. 机体页
 * ========================================================== */
const SIZE_RANK = { S: 0, M: 1, L: 2, XL: 3 };
function sizeRank(s) { return SIZE_RANK[String(s || '').toUpperCase()] ?? 1; }
function weaponFits(slot, w) {
  if (!slot || !w) return false;
  const st = String(slot.type || '').toUpperCase();
  const wt = String(w.type || '').toUpperCase();
  if (st && wt && st !== wt) return false;
  return sizeRank(w.size) <= sizeRank(slot.size);
}
function weaponsText(unit) {
  try {
    const sv = slotView(unit);
    if (sv.length) {
      return sv.map(s => `<span class="ei-wpn${s.weaponId ? '' : ' ei-wpn--empty'}" title="${esc(s.sizeLabel)} · ${esc(s.typeLabel)}">${esc(s.weaponName)}</span>`).join('');
    }
  } catch (err) { /* 回退旧逻辑 */ }
  const slots = Array.isArray(unit && unit.slots) ? unit.slots : [];
  if (!slots.length) return '<span class="ei-muted">无挂载</span>';
  return slots.map(s => `<span class="ei-wpn" title="${esc(s.type || '')} / ${esc(s.size || '')}">${esc(weaponName(s.weaponId))}</span>`).join('');
}

function unitCard(state, unit) {
  const chassis = mechaOf(unit);
  const base = chassis && chassis.baseId ? (MAP.mecha.get(chassis.baseId) || null) : null;
  const pilot = pilotById(state, unit.pilotId);
  const seat = seatOfUnit(state, unit);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  return `<article class="ei-mecha-card" data-act="unit" data-id="${esc(unit.id)}" title="点击查看详情 / 换装">
    <div class="ei-mecha-art">${mechaImg(unit.chassisId)}
      ${unitStatusBadge(unit.status)}
    </div>
    <div class="ei-mecha-body">
      <div class="ei-mecha-name">${esc(unit.name || (chassis ? chassis.name : unit.chassisId))}${variantChip(chassis)}</div>
      <div class="ei-mecha-meta">${esc(nationLabel(unit.nation || (chassis && chassis.nation)))} · ${esc(chassis && chassis.gen != null ? chassis.gen + ' 代' : '—')}${chassis && chassis.year ? ' · ' + esc(chassis.year) : ''}${base ? ' · 基础 ' + esc(base.name) : ''}</div>
      <div class="ei-mecha-hp">
        <span>HP</span>${bar(unit.hp, unit.maxHp, hpColor(ratio), 'ei-bar--lg')}<b>${fmt(unit.hp || 0)}/${fmt(unit.maxHp || 0)}</b>
      </div>
      <div class="ei-mecha-chips">${chip('槽位 ' + ((unit.slots || []).length))}<span class="ei-wpnlist">${weaponsText(unit)}</span></div>
      <div class="ei-mecha-foot">
        <span class="ei-mecha-pilot">${pilot ? avatar(pilot, 'xs') + esc(pilot.name) : '<span class="ei-muted">无驾驶员</span>'}</span>
        <span class="ei-chip ei-chip--orange">${seat ? esc(String(seat).startsWith('R') ? '预备' : seat) : '未编成'}</span>
      </div>
    </div>
  </article>`;
}

function chassisRow(state, m) {
  const base = m && m.baseId ? (MAP.mecha.get(m.baseId) || null) : null;
  const node = techNode(state, m.nodeId || m.node || m.techNode || m.id);
  const unlocked = chassisUnlocked(state, m);
  const pct = nodePct(node);
  const year = Number(m.year) || 1974;
  const near = !unlocked && year <= (Number(state.year) || 1974) + 8;
  const artId = m.baseId ? m.baseId : m.id;
  return `<div class="ei-techrow${unlocked ? ' is-unlocked' : ''}${m.baseId ? ' is-variant' : ''}">
    <div class="ei-techrow-art"><img class="ei-techrow-img" src="${esc(mechaArt(artId))}" alt="" loading="lazy"></div>
    <div class="ei-techrow-main">
      <div class="ei-techrow-name">${esc(m.name || m.id)}${variantChip(m)}
        <span class="ei-techrow-year">${year} · ${esc(nationLabel(m.nation))} · ${esc(m.gen != null ? m.gen + '代' : '')}${base ? ' · 基础 ' + esc(base.name) : ''}</span>
      </div>
      <div class="ei-techrow-meta">
        ${unlocked ? '<span class="ei-badge ei-badge--ok">已解锁</span>' : near ? '<span class="ei-badge ei-badge--warn">可加速</span>' : '<span class="ei-badge ei-badge--muted">未解锁</span>'}
        ${chip('HP ' + (m.hp || '—'))}
        ${node && !unlocked && Number(node.npc) > 0 ? chip('NPC ' + Math.round(Number(node.npc)) + '%') : ''}
      </div>
      ${unlocked ? '' : `<div class="ei-techrow-progress">${bar(pct, 100, 'var(--ei-yellow)', 'ei-bar--lg')}<em>${pct.toFixed(0)}%</em></div>`}
    </div>
    <div class="ei-techrow-side">
      ${unlocked
      ? `<button type="button" class="btn btn-sm" data-act="buy" data-id="${esc(m.id)}">采购</button>`
      : (m.baseId
        ? '<span class="ei-muted ei-tip">随基础机解锁 · 到年列装</span>'
        : `<button type="button" class="btn btn-sm btn-ghost" data-act="accel" data-id="${esc(m.id)}">DATA 加速</button>`)}
    </div>
  </div>`;
}

function renderMecha(root, state, actions) {
  const units = (state.units || []);
  const bases = MECHA.filter(m => !m.baseId && !m.variantOf);
  const variantsByBase = new Map();
  MECHA.forEach(m => {
    if (m && m.baseId) {
      if (!variantsByBase.has(m.baseId)) variantsByBase.set(m.baseId, []);
      variantsByBase.get(m.baseId).push(m);
    }
  });
  const groups = (() => {
    const map = new Map();
    bases.forEach(m => {
      const n = m.nation || 'UN';
      if (!map.has(n)) map.set(n, []);
      map.get(n).push(m);
    });
    const order = [...NATION_ORDER.filter(n => map.has(n)), ...[...map.keys()].filter(n => !NATION_ORDER.includes(n))];
    return order.map(n => ({ nation: n, list: map.get(n).slice().sort((a, b) => (a.year || 0) - (b.year || 0) || (a.gen || 0) - (b.gen || 0)) }));
  })();
  const variantCount = MECHA.length - bases.length;
  const html = `<div class="ei-page">
    ${pageHead('機體格納庫', '机体与科技树', `我方 ${units.length} 台机体 · 基础机 ${bases.length} 型 / 变体 ${variantCount} 型 · 当前 ${esc(state.year)} 年`,
    `<button type="button" class="btn" data-act="supply">申请 UN 配给</button>`)}
    <section class="ei-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">配属机体</h2><span class="ei-panel-sub">9 席 + 3 预备 · 槽位与武装随机体差异</span></div>
      <div class="ei-mecha-grid">
        ${units.length ? units.map(u => unitCard(state, u)).join('') : emptyState('还没有机体，去下方采购或等待 UN 配给')}
      </div>
    </section>
    <section class="ei-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">開發 / 採購</h2><span class="ei-panel-sub">基础机解锁 ${bases.filter(m => chassisUnlocked(state, m)).length}/${bases.length} · 展开基础卡查看变体</span></div>
      <div class="ei-tech-groups">
        ${groups.map(g => `<details class="ei-techgroup"${g.list.some(m => chassisUnlocked(state, m)) ? ' open' : ''}>
          <summary><b>${esc(nationLabel(g.nation))}</b><span class="ei-muted">${g.list.length} 基础机 · 变体 ${g.list.reduce((n, m) => n + (variantsByBase.get(m.id) || []).length, 0)}</span></summary>
          <div class="ei-techrows">${g.list.map(m => {
      const vars = variantsByBase.get(m.id) || [];
      const unlockedVars = vars.filter(v => chassisUnlocked(state, v)).length;
      return `<div class="ei-base-block${chassisUnlocked(state, m) ? ' is-unlocked' : ''}">
              ${chassisRow(state, m)}
              ${vars.length ? `<details class="ei-variant-fold">
                <summary class="ei-variant-toggle">变体 ×${vars.length} <em>已解锁 ${unlockedVars}</em></summary>
                <div class="ei-variant-list">${vars.map(v => chassisRow(state, v)).join('')}</div>
              </details>` : '<div class="ei-variant-none">无变体</div>'}
            </div>`;
    }).join('')}</div>
        </details>`).join('')}
      </div>
    </section>
  </div>`;
  mount(root, html, {
    unit(el) { openMechaDetail(state, unitById(state, el.dataset.id), actions); },
    buy(el) {
      confirmDialog({ title: '采购机体', text: '确认采购该机体？将消耗资金与备件。', okText: '采购' }).then(ok => {
        if (!ok) return;
        act(actions, 'buyMecha', el.dataset.id);
      });
    },
    accel(el) { act(actions, 'accelerateTech', el.dataset.id); },
    supply() {
      if (actions && typeof actions.requestSupply === 'function') act(actions, 'requestSupply');
      else toast('UN 配给在年末 W50 结算时统一发放', 'info');
    }
  });
}

export function openMechaDetail(state, unit, actions) {
  if (!unit) { toast('找不到该机体', 'warn'); return null; }
  const chassis = mechaOf(unit);
  const baseChassis = chassis && chassis.baseId ? (MAP.mecha.get(chassis.baseId) || null) : null;
  const pilot = pilotById(state, unit.pilotId);
  const seat = seatOfUnit(state, unit);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  const mechStats = (unit.stats || (chassis && chassis.stats) || {});
  const statKeys = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'ANT'];
  const statCells = statKeys.map(k => {
    const v = Number(mechStats[k]) || 0;
    return `<div class="ei-mechstat"><span>${esc(statLabel(k) || (k === 'ANT' ? '通讯天线' : k))}</span><b style="color:${gcolor(v * 4)}">+${esc(String(v))}</b></div>`;
  }).join('');
  const traits = Array.isArray(unit.traits) ? unit.traits : [];
  let slotRows = '';
  try {
    const sv = slotView(unit);
    slotRows = sv.map(slot => {
      const rawSlot = { id: slot.id, size: slot.size, type: slot.type };
      const fits = compatibleWeapons(rawSlot);
      const options = ['<option value="">— 空 —</option>'].concat(fits.map(w => {
        const sel = w.id === slot.weaponId ? ' selected' : '';
        return `<option value="${esc(w.id)}"${sel}>${esc(w.name)}（${esc(w.size || '?')}·${esc(String(w.type || '通用'))}）</option>`;
      })).join('');
      const weaponCell = slot.weaponId
        ? `<span class="tt-tipwrap"><span class="tt-tip-wname">${esc(slot.weaponName)}</span>${weaponTooltipHtml(slot.weaponId)}</span>`
        : '<span class="ei-muted">— 空 —</span>';
      return `<tr>
        <td class="ei-num">${esc(slot.id)}</td>
        <td>${chip(slot.sizeLabel, 'muted')} ${chip(slot.typeLabel, 'blue')}</td>
        <td>${weaponCell}</td>
        <td><div class="ei-refit"><select class="ei-select" data-slot="${esc(slot.id)}">${options}</select><button type="button" class="btn btn-sm" data-act="equip" data-slot="${esc(slot.id)}" data-size="${esc(slot.size)}" data-type="${esc(slot.type)}">换装</button></div></td>
      </tr>`;
    }).join('');
  } catch (err) {
    console.error('[ui] 槽位视图失败', err);
    slotRows = `<tr><td colspan="4">${emptyState('槽位数据读取失败')}</td></tr>`;
  }

  const body = `<div class="ei-detail ei-detail--mecha">
    <div class="ei-detail-left ei-detail-left--mecha">
      <div class="ei-mecha-stage">${mechaImg(unit.chassisId, 'ei-mecha-stage-img')}</div>
      <div class="ei-detail-name">${esc(chassis ? chassis.name : (unit.name || unit.chassisId))}${variantChip(chassis)}</div>
      <div class="ei-detail-badges">
        ${unitStatusBadge(unit.status)}
        ${chip(nationLabel(unit.nation || (chassis && chassis.nation)), 'blue')}
        ${chip(chassis && chassis.gen != null ? chassis.gen + ' 代' : '—')}
        ${chip(chassis && chassis.year ? '服役 ' + chassis.year : '—')}
        ${baseChassis ? chip('基础 ' + baseChassis.name, 'muted') : ''}
      </div>
      <div class="ei-detail-conds">
        <div class="ei-condline"><span>HP</span>${bar(unit.hp, unit.maxHp, hpColor(ratio))}<b>${fmt(unit.hp || 0)} / ${fmt(unit.maxHp || 0)}</b></div>
        ${unit.repairWeeks ? `<div class="ei-condline"><span>维修</span><b class="ei-danger">剩余 ${esc(unit.repairWeeks)} 周</b></div>` : ''}
      </div>
      <div class="ei-detail-career">
        <span>机师 <b>${esc(pilot ? pilot.name : '无人')}</b></span>
        <span>席位 <b>${esc(seat ? (String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat + ' ' + seatLabel(seat)) : '未编入')}</b></span>
      </div>
      <div class="ei-traits9 ei-traits9--mecha">
        <div class="ei-traitrow"><span>机体特性 <em>（悬停查看评分）</em></span></div>
        <div class="ei-traitpool">${traits.length ? traits.map(id => traitChip(id, 'mecha')).join('') : '<span class="ei-muted">无</span>'}</div>
      </div>
    </div>
    <div class="ei-detail-right">
      <section class="ei-detail-sec"><h3>机体 6 项加值</h3><div class="ei-mechstats">${statCells}</div>
        <p class="ei-muted ei-tip">攻击精度/火力/机动/射程/索敌 + 通讯天线（只作用于指挥/执行）。</p>
      </section>
      <section class="ei-detail-sec"><h3>挂载与改装 <em>（按槽位大小/类型校验兼容；悬停武装查看属性/特殊/生成卡）</em></h3>
        <div class="ei-slotwrap"><table class="ei-table ei-table--slots">
          <thead><tr><th>槽位</th><th>大小 / 类型</th><th>当前武装</th><th>更换</th></tr></thead>
          <tbody>${slotRows || `<tr><td colspan="4">${emptyState('该机体没有可改装槽位')}</td></tr>`}</tbody>
        </table></div>
      </section>
      ${chassis && chassis.desc ? `<section class="ei-detail-sec"><h3>机体档案</h3><p class="ei-note">${esc(chassis.desc)}</p></section>` : ''}
    </div>
  </div>`;
  const overlay = openModal(body, { title: '機體詳細 / 改裝', wide: true, noVN: true, className: 'ei-modal-mecha' });
  overlay.addEventListener('click', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return;
    if (el.dataset.act !== 'equip') return;
    ev.preventDefault();
    const slotId = el.dataset.slot;
    const slot = { size: el.dataset.size, type: el.dataset.type };
    const row = el.closest('tr');
    const select = row ? row.querySelector('select') : null;
    const weaponId = select ? select.value : '';
    if (!weaponId) { toast('请先选择一件武装', 'warn'); return; }
    let fits = [];
    try { fits = compatibleWeapons(slot); } catch (err) { fits = []; }
    if (!fits.some(w => w.id === weaponId)) { toast('该武装与槽位不兼容（大小或类型不符）', 'warn'); return; }
    const ok = act(actions, 'equipWeapon', unit.id, slotId, weaponId);
    if (ok === false) { toast('换装失败：类型/大小不兼容或资源不足', 'error'); return; }
    closeModal();
  });
  return overlay;
}

/* ============================================================
 * 6. 编成页
 * ========================================================== */
function seatCard(state, seat, unit) {
  const isReserve = String(seat).startsWith('R');
  const label = isReserve ? '预备 ' + seat.slice(1) : seat;
  const name = isReserve ? '予備' : seatLabel(seat);
  if (!unit) {
    return `<div class="ei-seat is-empty" data-act="seat" data-seat="${esc(seat)}" title="点击放入已选单位">
      <div class="ei-seat-head"><b>${esc(label)}</b><span>${esc(name)}</span></div>
      <div class="ei-seat-empty">＋ 空席</div>
    </div>`;
  }
  const chassis = mechaOf(unit);
  const pilot = pilotById(state, unit.pilotId);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  return `<div class="ei-seat${unit.status === 'repair' ? ' is-repair' : ''}" data-act="seat" data-seat="${esc(seat)}" title="点击移动 / 替换">
    <div class="ei-seat-head"><b>${esc(label)}</b><span>${esc(name)}</span></div>
    <div class="ei-seat-main">
      ${avatar(pilot, 'sm')}
      <div class="ei-seat-info">
        <span class="ei-seat-pilot">${esc(pilot ? pilot.name : '无驾驶员')}</span>
        <span class="ei-seat-mech">${esc(chassis ? chassis.name : (unit.name || unit.chassisId))}</span>
        <div class="ei-seat-hp">${bar(unit.hp, unit.maxHp, hpColor(ratio))}<em>${fmt(unit.hp || 0)}</em></div>
      </div>
    </div>
    ${unit.status !== 'ready' ? `<div class="ei-seat-status">${unitStatusBadge(unit.status)}</div>` : ''}
  </div>`;
}

function rosterUnitCard(state, unit) {
  const chassis = mechaOf(unit);
  const pilot = pilotById(state, unit.pilotId);
  const seat = seatOfUnit(state, unit);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  const selected = ui.selectedUnitId === unit.id;
  return `<div class="ei-unitcard${selected ? ' is-selected' : ''}${unit.status !== 'ready' ? ' is-disabled' : ''}" data-act="pick" data-id="${esc(unit.id)}" data-drag-unit="${esc(unit.id)}" draggable="true" title="点击选中后点席位编入；也可拖拽">
    <div class="ei-unitcard-head">${avatar(pilot, 'sm')}
      <div class="ei-unitcard-id">
        <b>${esc(chassis ? chassis.name : (unit.name || unit.chassisId))}</b>
        <span>${esc(pilot ? pilot.name : '无驾驶员')} · 战力 ${unitPower(state, unit).toFixed(1)}</span>
      </div>
      ${unitStatusBadge(unit.status)}
    </div>
    <div class="ei-unitcard-hp">${bar(unit.hp, unit.maxHp, hpColor(ratio))}<em>${fmt(unit.hp || 0)}/${fmt(unit.maxHp || 0)}</em></div>
    <div class="ei-unitcard-foot">
      <span class="ei-muted">${esc(nationLabel(unit.nation || (chassis && chassis.nation)))}</span>
      <span class="ei-chip ${seat ? 'ei-chip--orange' : 'ei-chip--muted'}">${seat ? esc(String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat) : '未编入'}</span>
    </div>
  </div>`;
}

function renderFormation(root, state, actions) {
  const seats = state.seats || {};
  const reserves = Array.isArray(state.reserves) ? state.reserves : [];
  const units = (state.units || []);
  const tg = teamGradeInfo(state);
  const filled = SEATS.filter(s => seats[s]).length;
  const readyUnits = units.filter(u => u.status !== 'destroyed');
  const seatHtml = SEATS.map(s => seatCard(state, s, unitById(state, seats[s]))).join('');
  const reserveHtml = [0, 1, 2].map(i => seatCard(state, 'R' + (i + 1), unitById(state, reserves[i]))).join('');
  const html = `<div class="ei-page">
    ${pageHead('出撃編成', '出击编成', `9 席 + 3 预备 · 先选中单位再点席位，或直接拖拽。空席会让判定属性 −3Δ、TL −2`,
    `<div class="ei-gradebox"><span>团队等级</span><b style="color:${tg.color};border-color:${tg.color}">${esc(tg.label)}</b><em>${esc(tg.name)}</em></div>
     <button type="button" class="btn btn-primary" data-act="auto">自动编成</button>`)}
    <section class="ei-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">出击席位</h2><span class="ei-panel-sub">${filled}/9 · ${ui.selectedUnitId ? '已选中单位，点击席位放入' : '点击下方单位卡片开始'}</span></div>
      <div class="ei-seat-grid">${seatHtml}</div>
      <div class="ei-panelhead ei-panelhead--sub"><h2 class="ei-panel-title">预备席</h2><span class="ei-panel-sub">${reserves.filter(Boolean).length}/3</span></div>
      <div class="ei-seat-grid ei-seat-grid--reserve">${reserveHtml}</div>
    </section>
    <section class="ei-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">可用单位</h2><span class="ei-panel-sub">${readyUnits.length} 台</span></div>
      <div class="ei-unitgrid">${readyUnits.length ? readyUnits.map(u => rosterUnitCard(state, u)).join('') : emptyState('没有可用单位')}</div>
    </section>
  </div>`;

  const shell = mount(root, html, {
    pick(el) {
      ui.selectedUnitId = ui.selectedUnitId === el.dataset.id ? null : el.dataset.id;
      const cards = shell ? shell.querySelectorAll('.ei-unitcard') : [];
      cards.forEach(c => c.classList.toggle('is-selected', c.dataset.id === ui.selectedUnitId));
      const hint = shell ? shell.querySelector('.ei-panel-sub') : null;
      if (hint) hint.textContent = ui.selectedUnitId ? '已选中单位，点击席位放入' : '点击下方单位卡片开始';
    },
    seat(el) {
      const seat = el.dataset.seat;
      const unitId = ui.selectedUnitId;
      if (!unitId) {
        const cur = unitById(state, String(seat).startsWith('R') ? reserves[Number(seat.slice(1)) - 1] : seats[seat]);
        if (cur) toast('该席位已编入 ' + (pilotById(state, cur.pilotId)?.name || cur.name || '单位') + '，先选中其他单位再点击可替换', 'info');
        else toast('请先在下方选中一个单位', 'warn');
        return;
      }
      ui.selectedUnitId = null;
      const ok = act(actions, 'assignSeat', unitId, seat);
      if (ok !== false) toast('已编入席位 ' + seat, 'ok');
    },
    auto() {
      if (actions && typeof actions.autoAssign === 'function') { act(actions, 'autoAssign'); return; }
      const used = new Set(Object.values(seats).filter(Boolean).concat(reserves.filter(Boolean)));
      const pool = units.filter(u => u.status !== 'destroyed').sort((a, b) => unitPower(state, b) - unitPower(state, a));
      let count = 0;
      SEATS.forEach(seat => {
        if (seats[seat]) return;
        const cand = pool.find(u => !used.has(u.id));
        if (!cand) return;
        used.add(cand.id);
        act(actions, 'assignSeat', cand.id, seat);
        count++;
      });
      toast(count ? `已自动编入 ${count} 台单位` : '席位已满', count ? 'ok' : 'info');
    }
  });
  if (!shell) return;
  shell.addEventListener('dragstart', ev => {
    const card = ev.target && ev.target.closest ? ev.target.closest('[data-drag-unit]') : null;
    if (!card) return;
    try { ev.dataTransfer.setData('text/plain', card.dataset.dragUnit); ev.dataTransfer.effectAllowed = 'move'; } catch (err) { /* 忽略 */ }
    card.classList.add('is-dragging');
  });
  shell.addEventListener('dragend', ev => {
    const card = ev.target && ev.target.closest ? ev.target.closest('[data-drag-unit]') : null;
    if (card) card.classList.remove('is-dragging');
    shell.querySelectorAll('.ei-seat.is-drophover').forEach(s => s.classList.remove('is-drophover'));
  });
  shell.addEventListener('dragover', ev => {
    const slot = ev.target && ev.target.closest ? ev.target.closest('[data-seat]') : null;
    if (!slot) return;
    ev.preventDefault();
    slot.classList.add('is-drophover');
  });
  shell.addEventListener('dragleave', ev => {
    const slot = ev.target && ev.target.closest ? ev.target.closest('[data-seat]') : null;
    if (slot) slot.classList.remove('is-drophover');
  });
  shell.addEventListener('drop', ev => {
    const slot = ev.target && ev.target.closest ? ev.target.closest('[data-seat]') : null;
    if (!slot) return;
    ev.preventDefault();
    let unitId = '';
    try { unitId = ev.dataTransfer.getData('text/plain'); } catch (err) { unitId = ''; }
    if (!unitId) return;
    const ok = act(actions, 'assignSeat', unitId, slot.dataset.seat);
    if (ok !== false) toast('已编入席位 ' + slot.dataset.seat, 'ok');
  });
}

/* ============================================================
 * 7. 基地页
 * ========================================================== */
function facilityEffect(key, level) {
  const lv = clamp(Number(level) || 1, 1, 5);
  switch (key) {
    case 'hangar': return `容机 ${12 + 4 * (lv - 1)} 台 · 可用机体 +${lv - 1}`;
    case 'repair': return `修复周数 −${10 * (lv - 1)}% · 每周维修 ${lv + 1} 台`;
    case 'training': return `训练收益 +${8 * (lv - 1)}%`;
    case 'simulator': return `模拟战 +${10 * (lv - 1)}% · 特性经验 +${5 * (lv - 1)}%`;
    case 'medical': return `康复周数 −${10 * (lv - 1)}% · 重伤率 −${3 * (lv - 1)}%`;
    case 'rnd': return `数据转化 +${15 * (lv - 1)}% · 逆向 ${lv} 项/年`;
    case 'barracks': return `恢复 +${15 * (lv - 1)}% · 容量 ${20 + 6 * (lv - 1)}`;
    case 'command': return `编制上限 ${18 + 3 * (lv - 1)} · 行动位 +${lv >= 3 ? 1 : 0}`;
    case 'supply': return `储备 ×${(1 + 0.5 * (lv - 1)).toFixed(1)} · 断供缓冲 ${2 + (lv - 1)} 周`;
    default: return '';
  }
}
function upgradeCost(level) { return LEVEL_COST[clamp(Number(level) || 1, 1, 5) - 1] || 0; }

function renderBase(root, state, actions) {
  const facilities = (state.base && state.base.facilities) || {};
  const front = frontOf(state);
  const funding = Number(front && front.funding) || 1;
  const income = Math.round(8000 * funding);
  const personnel = 46 * 60;
  const upkeep = FACILITIES.reduce((s, f) => s + facilityLevel(state, f.key) * 140, 0);
  const expense = personnel + upkeep;
  const repairQueue = (state.units || []).filter(u => u && (u.status === 'repair' || Number(u.repairWeeks) > 0));
  const medQueue = (state.pilots || []).filter(p => p && (p.status === 'injured' || Number(p.injuryWeeks) > 0));
  // v3：本周训练盘与设施联动（升级后 app 会重渲染，面板随之刷新）
  ensureBoardSafe(state);
  let facilityPanel = '';
  try { facilityPanel = renderBoardFacilityPanel(state); }
  catch (err) { console.error('[ui] 训练盘设施面板渲染失败', err); }
  const facCards = FACILITIES.map(f => {
    const lv = facilityLevel(state, f.key);
    const maxed = lv >= 5;
    let q = null;
    try { q = upgradeQuote(state, f.key); } catch (err) { q = null; }
    const costText = maxed
      ? '已满级'
      : (q && q.ok ? `预计 ${fmt(q.cr)} CR · ${fmt(q.sup)} SUP` : ((q && q.reason) || '条件未知'));
    const needs = q && q.ok ? [
      q.need && q.need.command ? `需指挥 Lv${q.need.command}` : '',
      q.need && q.need.pol ? `需政治 ≥${q.need.pol}` : ''
    ].filter(Boolean) : [];
    return `<div class="ei-faccard">
      <div class="ei-faccard-head"><div><b>${esc(f.name)}</b><span class="ei-faccard-jp">${esc(f.jp)}</span></div><span class="ei-lv">Lv${lv}</span></div>
      <div class="ei-faccard-desc">${esc(f.desc)}</div>
      <div class="ei-faccard-effect">${esc(facilityEffect(f.key, lv))}</div>
      <div class="ei-faccard-foot">
        <span class="ei-muted">${esc(costText)}${needs.length ? ' · ' + esc(needs.join(' / ')) : ''}</span>
        <button type="button" class="btn btn-sm${maxed ? '' : ' btn-primary'}" data-act="upgrade" data-key="${f.key}"${maxed ? ' disabled' : ''}>${maxed ? '满级' : '升级'}</button>
      </div>
    </div>`;
  }).join('');
  const resChips = RES_KEYS.map(k => `<span class="ei-res"><em>${esc(RES_ICON[k] || '·')}</em><span>${esc(resourceLabel(k))}</span><b>${esc(fmt((state.resources || {})[k] || 0))}</b></span>`).join('');
  const html = `<div class="ei-page">
    ${sceneBanner('hangar', '基地运营', `${front ? front.name : ''} · 设施决定自动吞吐与后勤上限`, '')}
    <div class="ei-base-grid">
      <section class="ei-panel">
        <div class="ei-panelhead"><h2 class="ei-panel-title">資源 / 收支</h2><span class="ei-panel-sub">估算值</span></div>
        <div class="ei-resbar">${resChips}</div>
        <div class="ei-flow">
          <div class="ei-flow-col ei-flow-col--in"><span>月收入估算</span><b>+${fmt(income)}</b><em>拨款 ×${funding.toFixed(2)}</em></div>
          <div class="ei-flow-col ei-flow-col--out"><span>固定支出估算</span><b>−${fmt(expense)}</b><em>人员 ${fmt(personnel)} · 设施 ${fmt(upkeep)}</em></div>
          <div class="ei-flow-col ${income - expense >= 0 ? 'ei-flow-col--in' : 'ei-flow-col--out'}"><span>月度净额</span><b>${income - expense >= 0 ? '+' : ''}${fmt(income - expense)}</b><em>以实际结算为准</em></div>
        </div>
      </section>
      <section class="ei-panel">
        <div class="ei-panelhead"><h2 class="ei-panel-title">維修 / 醫療隊列</h2></div>
        <h3 class="ei-subhead">维修队列 <em>${repairQueue.length}</em></h3>
        ${repairQueue.length ? `<ul class="ei-qlist">${repairQueue.map(u => {
      const chassis = mechaOf(u);
      return `<li><span>${esc(chassis ? chassis.name : (u.name || u.chassisId))}</span><b>${Number(u.repairWeeks) > 0 ? esc(u.repairWeeks) + ' 周' : '待维修'}</b><button type="button" class="btn btn-sm" data-act="repair" data-id="${esc(u.id)}">维修</button></li>`;
    }).join('')}</ul>` : '<p class="ei-muted ei-emptyline">暂无待维修机体</p>'}
        <h3 class="ei-subhead">医疗队列 <em>${medQueue.length}</em></h3>
        ${medQueue.length ? `<ul class="ei-qlist">${medQueue.map(p => `<li><span>${esc(p.name || '无名')}</span><b>${Number(p.injuryWeeks) > 0 ? esc(p.injuryWeeks) + ' 周' : '康复中'}</b></li>`).join('')}</ul>` : '<p class="ei-muted ei-emptyline">暂无需治疗人员</p>'}
      </section>
    </div>
    <section class="ei-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">9 類施設</h2><span class="ei-panel-sub">升级费用为界面估算，以实际结算为准</span></div>
      <div class="ei-facgrid">${facCards}</div>
    </section>
    <section class="ei-panel ei-board-fac-panel">
      <div class="ei-panelhead"><h2 class="ei-panel-title">訓練盤聯動</h2><span class="ei-panel-sub">设施等级 → 解锁格子 / 品质 / 训练卡位</span></div>
      ${facilityPanel || '<p class="ei-muted ei-emptyline">本周训练盘尚未生成，推进一周后刷新。</p>'}
    </section>
  </div>`;
  mount(root, html, {
    upgrade(el) {
      const key = el.dataset.key;
      const f = FACILITIES.find(x => x.key === key);
      let q = null;
      try { q = upgradeQuote(state, key); } catch (err) { q = null; }
      if (!q) { toast('无法读取升级条件', 'warn'); return; }
      if (!q.ok) { toast(q.reason || '升级条件不足', 'warn'); return; }
      if ((Number(state.resources.CR) || 0) < q.cr) { toast(`资金不足（需 ${fmt(q.cr)} CR）`, 'warn'); return; }
      if ((Number(state.resources.SUP) || 0) < q.sup) { toast(`物资不足（需 ${fmt(q.sup)} 吨）`, 'warn'); return; }
      confirmDialog({
        title: '升级设施',
        text: `将 ${f ? f.name : key} 从 Lv${q.level} 升级到 Lv${q.nextLevel}，消耗 ${fmt(q.cr)} CR、${fmt(q.sup)} SUP。确认？`,
        okText: '升级'
      }).then(ok => {
        if (!ok) return;
        act(actions, 'upgradeFacility', key);
      });
    },
    repair(el) { act(actions, 'repairUnit', el.dataset.id); }
  });
}

/* ============================================================
 * 8. 战线页
 * ========================================================== */
function frontCard(state, f) {
  const current = state.frontId === f.id;
  const nations = Array.isArray(f.mechaNations) ? f.mechaNations : [];
  const sceneName = FRONT_SCENES[f.id] || 'battle1';
  return `<article class="ei-front-card${current ? ' is-current' : ''}" style="background-image:linear-gradient(160deg, rgba(255, 250, 240, .78), rgba(247, 241, 223, .87)), url('${esc(scene(sceneName))}')">
    <div class="ei-front-head">
      <div class="ei-front-title"><b>${esc(f.name || f.id)}</b><span>${esc(f.id || '')}</span></div>
      ${current ? '<span class="ei-badge ei-badge--ok">当前战线</span>' : ''}
    </div>
    <p class="ei-front-desc">${esc(f.desc || '')}</p>
    <div class="ei-front-stats">
      <div><span>烈度</span><b>${stars(f.intensity)}</b></div>
      <div><span>拨款</span><b>×${(Number(f.funding) || 1).toFixed(2)}</b></div>
      <div><span>补给</span><b>×${(Number(f.supply) || 1).toFixed(2)}</b></div>
      <div><span>生源</span><b>${'★'.repeat(clamp(Number(f.recruit) || 1, 0, 5))}</b></div>
      <div><span>年战斗</span><b>${esc(f.battlesPerYear != null ? f.battlesPerYear : '—')}</b></div>
      <div><span>机体国别</span><b>${esc(nations.map(nationLabel).join(' / ') || '—')}</b></div>
    </div>
    <div class="ei-front-foot">
      <button type="button" class="btn${current ? '' : ' btn-primary'}" data-act="switch" data-id="${esc(f.id)}"${current ? ' disabled' : ''}>${current ? '驻防中' : '选择该战线'}</button>
    </div>
  </article>`;
}

function renderFronts(root, state, actions) {
  const current = frontOf(state);
  const year = Number(state.year) || 1974;
  const week = Number(state.week) || 1;
  const canFreeSwitch = week <= 6;
  const html = `<div class="ei-page">
    ${pageHead('戰線選擇', '战线选择', `每年年初 W1—W6 可自由换线；其余时间换线需要转移成本`, `<span class="ei-chip ${canFreeSwitch ? 'ei-chip--green' : 'ei-chip--orange'}">${esc(year)} 年 · ${canFreeSwitch ? '年初调整窗口' : '非年初 · 换线有成本'}</span>`)}
    <section class="ei-panel ei-front-summary">
      <div><span>当前战线</span><b>${esc(current ? current.name : '未指定')}</b></div>
      <div><span>烈度</span><b>${current ? stars(current.intensity) : '—'}</b></div>
      <div><span>拨款修正</span><b>×${current ? (Number(current.funding) || 1).toFixed(2) : '—'}</b></div>
      <div><span>生源</span><b>${current && current.recruit ? '★'.repeat(clamp(Number(current.recruit), 0, 5)) : '—'}</b></div>
    </section>
    <div class="ei-front-grid">${FRONTS.length ? FRONTS.map(f => frontCard(state, f)).join('') : emptyState('战线数据尚未载入')}</div>
  </div>`;
  mount(root, html, {
    switch(el) {
      const id = el.dataset.id;
      if (id === state.frontId) { toast('已经驻防在该战线', 'info'); return; }
      if (canFreeSwitch) { act(actions, 'selectFront', id); return; }
      confirmDialog({
        title: '切换战线',
        text: '现在不是年初换线窗口。切换将产生转移成本（资金与燃料消耗、训练效率下降）。确认切换？',
        okText: '确认切换',
        danger: true
      }).then(ok => { if (ok) act(actions, 'selectFront', id); });
    }
  });
}

/* ============================================================
 * 9. 科技页
 * ========================================================== */
function renderTech(root, state, actions) {
  // v3：整页替换为 tech_tree.js（5 国家列 × 世代行、变体折叠、基础机/武器悬浮窗）
  let treeHtml = '';
  try { treeHtml = renderTechTree(state, actions); }
  catch (err) { console.error('[ui] 科技树渲染失败', err); }
  const html = `<div class="ei-page ei-page--tech">
    ${treeHtml || '<div class="empty">科技树模块未加载。</div>'}
  </div>`;
  const shell = mount(root, html, {});
  if (shell) {
    const tt = shell.querySelector('.tt-root');
    if (tt) {
      try { bindTechTree(tt, state, actions); }
      catch (err) { console.error('[ui] 科技树绑定失败', err); }
    }
  }
}

/* ============================================================
 * 10. 日志页
 * ========================================================== */
function renderLog(root, state, actions) {
  const all = Array.isArray(state.log) ? state.log.slice().reverse() : [];
  const filters = ['all', ...Object.keys(LOG_TYPES)];
  const filter = filters.includes(ui.logFilter) ? ui.logFilter : 'all';
  const list = filter === 'all' ? all : all.filter(item => logTypeKey(item.type) === filter);
  const chips = filters.map(k => {
    const label = k === 'all' ? '全部' : LOG_TYPES[k].label;
    const count = k === 'all' ? all.length : all.filter(item => logTypeKey(item.type) === k).length;
    return `<button type="button" class="ei-chip ei-chip--filter${filter === k ? ' is-on' : ''}" data-act="filter" data-filter="${k}">${esc(label)}<b>${count}</b></button>`;
  }).join('');
  const html = `<div class="ei-page">
    ${pageHead('部隊日誌', '部队日志', `最新在上 · 最多保留 300 条 · 当前 ${all.length} 条`)}
    ${sceneBanner('tactical', '作戦記録', '每一次推进、每一场战斗、每一个离开的人，都会留在部队日志里。', '')}
    <div class="ei-filterbar">${chips}</div>
    <div class="ei-logbox">
      <ul class="ei-log-list">${list.length ? list.map(logLine).join('') : '<li class="ei-muted ei-emptyline">暂无该类日志</li>'}</ul>
    </div>
  </div>`;
  mount(root, html, {
    filter(el) { ui.logFilter = el.dataset.filter || 'all'; renderLog(root, state, actions); }
  });
}

/* ============================================================
 * 11. 事件弹窗（视觉小说式）
 * ========================================================== */
function pickEventScene(event) {
  const h = String(event && (event.front || event.id || event.title) || '');
  if (/FR-08|hive|巢穴/i.test(h)) return 'hive';
  if (/FR-05|space|宇宙|轨/i.test(h)) return 'space';
  if (/FR-01|battle1|欧/i.test(h)) return 'battle1';
  if (/FR-04|tactical|日本|太平洋/i.test(h)) return 'tactical';
  if (/FR-03|battle2|亚洲/i.test(h)) return 'battle2';
  if (/base|基地|补给/i.test(h)) return 'base';
  return ['battle1', 'tactical', 'hangar', 'base', 'warrior'][Math.abs(hashStrLocal(h)) % 5];
}
function hashStrLocal(s) {
  let h = 2166136261 >>> 0;
  s = String(s || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function pickEventPortrait(event, state) {
  const pilots = (state && state.pilots) || [];
  if (pilots.length) return pilotPortrait(pilots[hashStrLocal(String(event && (event.id || event.title))) % pilots.length]);
  const pool = [...ART.portraits.F, ...ART.portraits.M];
  return 'assets/portraits/' + pool[hashStrLocal(String(event && event.title)) % pool.length] + '.png';
}

/**
 * 事件对话框内容（供 app.js / openEventModal 复用）
 * @param {object} event DATA.events 中的事件
 * @param {object} state 游戏状态（可为空）
 */
export function renderEventBody(event, state) {
  if (!event) return '';
  const meta = [];
  if (event.type) meta.push(String(event.type));
  if (event.minYear || event.maxYear) meta.push(`${event.minYear || '?'}—${event.maxYear || '?'}`);
  if (event.front) meta.push('战线 ' + event.front);
  const choices = Array.isArray(event.choices) && event.choices.length ? event.choices : [{ text: '知道了' }];
  return `<div class="ei-vn-body">
    ${meta.length ? `<div class="ei-vn-meta">${meta.map(t => chip(t)).join('')}</div>` : ''}
    <div class="ei-vn-text">${esc(event.text || '')}</div>
    <div class="ei-vn-choices">
      ${choices.map((c, i) => `<button type="button" class="ei-vn-choice" data-act="choice" data-idx="${i}">
        <span class="ei-vn-choice-key">${esc('ABC'[i] || String(i + 1))}</span>
        <span class="ei-vn-choice-body"><b>${esc(c.text || c.label || '选项 ' + (i + 1))}</b>${c.desc ? `<i>${esc(c.desc)}</i>` : ''}</span>
      </button>`).join('')}
    </div>
  </div>`;
}

export function openEventModal(state, event, actions) {
  if (!event) return null;
  const overlay = openModal(renderEventBody(event, state), {
    title: event.title ? '事件 · ' + event.title : '事件',
    wide: true,
    vn: true,
    scene: pickEventScene(event),
    portrait: pickEventPortrait(event, state),
    noFoot: true,
    className: 'ei-modal-event'
  });
  overlay.addEventListener('click', ev => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-act="choice"]') : null;
    if (!btn) return;
    ev.preventDefault();
    const idx = Number(btn.dataset.idx) || 0;
    closeModal();
    act(actions, 'chooseEvent', event.id, idx);
  });
  return overlay;
}

export function showEventById(state, eventId, actions) {
  const ev = MAP.event.get(eventId) || EVENTS.find(e => e && e.id === eventId);
  if (!ev) {
    toast('事件数据缺失：' + eventId, 'warn');
    act(actions, 'chooseEvent', eventId, 0);
    return null;
  }
  return openEventModal(state, ev, actions);
}

/* ============================================================
 * 12. 路由
 * ========================================================== */
const TAB_ALIASES = {
  overview: 'overview', summary: 'overview', home: 'overview', hub: 'overview',
  概况: 'overview', 总览: 'overview', 主页: 'overview',
  pilots: 'pilots', pilot: 'pilots', roster: 'pilots', 机师: 'pilots', 机师列表: 'pilots', 名册: 'pilots',
  mecha: 'mecha', mech: 'mecha', unit: 'mecha', units: 'mecha', 机体: 'mecha', 科技树: 'mecha',
  formation: 'formation', team: 'formation', 编成: 'formation', 编制: 'formation',
  base: 'base', 基地: 'base', 基地运营: 'base',
  fronts: 'fronts', front: 'fronts', 战线: 'fronts',
  tech: 'tech', research: 'tech', 科技: 'tech', 研发: 'tech',
  log: 'log', logs: 'log', 日志: 'log', 记录: 'log'
};
const RENDERERS = {
  overview: renderOverview,
  pilots: renderPilots,
  mecha: renderMecha,
  formation: renderFormation,
  base: renderBase,
  fronts: renderFronts,
  tech: renderTech,
  log: renderLog
};

function normalizeTab(tab) {
  const raw = String(tab == null ? '' : tab).trim();
  if (TAB_ALIASES[raw]) return TAB_ALIASES[raw];
  const lower = raw.toLowerCase();
  if (TAB_ALIASES[lower]) return TAB_ALIASES[lower];
  return 'overview';
}

/**
 * 渲染非战斗页面。
 * @param {HTMLElement|string} root #screen
 * @param {object} state 唯一事实源
 * @param {object} actions app.js 提供的动作集合
 * @param {string} tab overview/pilots/mecha/formation/base/fronts/tech/log（也接受中文）
 */
export function renderScreen(root, state, actions, tab) {
  let el = root;
  if (typeof el === 'string') el = document.querySelector(el);
  if (!el) return;
  if (!state) {
    el.innerHTML = '<div class="ei-page"><div class="empty">尚无战役数据，请先开始新游戏。</div></div>';
    return;
  }
  const key = normalizeTab(tab);
  const renderer = RENDERERS[key] || renderOverview;
  try {
    renderer(el, state, actions || {});
  } catch (err) {
    console.error('[ui] 页面渲染失败：' + key, err);
    el.innerHTML = `<div class="ei-page"><div class="empty">页面渲染失败（${esc(key)}）：${esc(err && err.message ? err.message : err)}</div></div>`;
  }
}

export default {
  renderScreen,
  openPilotDetail,
  openMechaDetail,
  openRecruitModal,
  openEventModal,
  renderEventBody,
  showEventById
};

