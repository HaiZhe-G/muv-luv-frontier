// js/ui/screens.js —— 非战斗界面（原生 DOM + 模板字符串，中文，深色军事风）
// 对外主接口：renderScreen(root, state, actions, tab)
// 次级接口：openPilotDetail / openMechaDetail / openRecruitModal / openEventModal / showEventById
import {
  escapeHtml as esc, fmt, grade, dateLabel, seasonOf,
  resourceLabel, statLabel, seatLabel, SEATS, STAT_KEYS, RES_KEYS, clamp
} from '../core/util.js';
import { openModal, closeModal, toast, confirmDialog } from './modals.js';
import { DATA } from '../data/index.js';
import { teamGrade, unitStats } from '../core/state.js';

/* ============================================================
 * 0. 数据表与常量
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

const NATIONS = { US: '美国', SU: '苏联', JP: '日本', EU: '欧洲联盟', CN: '中国', IL: '以色列', UN: '联合国' };
const NATION_ORDER = ['US', 'SU', 'JP', 'EU', 'CN', 'IL', 'UN'];
const PILOT_STATUS = {
  active: { label: '在役', cls: 'ok' },
  cadet: { label: '学员', cls: 'info' },
  injured: { label: '伤员', cls: 'warn' },
  retired: { label: '退役', cls: 'muted' },
  dead: { label: '阵亡', cls: 'danger' }
};
const UNIT_STATUS = {
  ready: { label: '待命', cls: 'ok' },
  repair: { label: '维修', cls: 'warn' },
  destroyed: { label: '损毁', cls: 'danger' }
};
const RES_ICON = { CR: '₡', SUP: '▣', GE: '◆', FUEL: '油', PART: '⚙', DATA: '⬢', REP: '★', POL: '⚑' };
const GENERAL_TRAITS = [
  { key: 'G1', name: '乘胜追击', desc: '突破防线后直击中枢时提高伤害（N/20 转倍率）' },
  { key: 'G2', name: '战机判断', desc: '敌方已有 RUNNER 时提升 ACC/PWR' },
  { key: 'G3', name: '近战（进攻）', desc: '近战进攻时的属性修正' },
  { key: 'G4', name: '抗压', desc: '削减压力对自身数值的影响（不减免伤害）' },
  { key: 'G5', name: '近战（防守）', desc: '近战防守时的属性修正' },
  { key: 'G6', name: '战场态势判断', desc: '我方防线被突破时提升 RNG/SNS' },
  { key: 'G7', name: '近战/远程偏好', desc: '纯二选一标签，决定 G3/G5 判定对象' },
  { key: 'G8', name: '抗伤病', desc: '降低被击坠后受伤的概率（第一段骰）' },
  { key: 'G9', name: '生存力', desc: '降低受伤后死亡的概率（第二段骰）' }
];
const FACILITIES = [
  { key: 'hangar', name: '机库', desc: '容机数量与可用机体上限' },
  { key: 'repair', name: '维修厂', desc: '修复周数与每周维修台数' },
  { key: 'training', name: '训练场', desc: '每周训练收益' },
  { key: 'simulator', name: '模拟器', desc: '模拟战收益与特性经验' },
  { key: 'medical', name: '医疗', desc: '康复周数与重伤率' },
  { key: 'rnd', name: '研发', desc: 'DATA 转化与逆向项目' },
  { key: 'barracks', name: '宿舍', desc: '容量与疲劳/压力恢复' },
  { key: 'command', name: '指挥', desc: '编制上限与行动位' },
  { key: 'supply', name: '补给库', desc: '储备上限与断供缓冲' }
];
const LEVEL_COST = [3200, 9600, 28800, 86400, 0]; // 预计费用（UI 估算，以实际结算为准）
const TEAM_TIERS = [
  { max: 2, label: 'G', name: '民兵', color: '#6e7681' },
  { max: 5, label: 'F', name: '新兵', color: '#8b949e' },
  { max: 8, label: 'E', name: '常规', color: '#58a6ff' },
  { max: 11, label: 'D', name: '中坚', color: '#3fb950' },
  { max: 14, label: 'C', name: '精英', color: '#d29922' },
  { max: 17, label: 'B', name: '特种', color: '#f0883e' },
  { max: 19, label: 'A', name: '王牌', color: '#f85149' },
  { max: 999, label: 'S', name: '特级', color: '#ff7b72' }
];
const LOG_TYPES = {
  battle: { label: '战斗', cls: 'battle' },
  train: { label: '训练', cls: 'train' },
  tech: { label: '科技', cls: 'tech' },
  event: { label: '事件', cls: 'event' },
  base: { label: '后勤', cls: 'base' },
  info: { label: '系统', cls: 'info' }
};
const RARITY = {
  common: { label: '普通', cls: 'r1' },
  uncommon: { label: '优良', cls: 'r2' },
  rare: { label: '稀有', cls: 'r3' },
  epic: { label: '史诗', cls: 'r4' },
  legendary: { label: '传说', cls: 'r5' },
  // 数据侧中文档位（traits.js：普通 / 稀有 / 金 / 传说 / 负面）
  普通: { label: '普通', cls: 'r1' },
  稀有: { label: '稀有', cls: 'r3' },
  金: { label: '金', cls: 'r4' },
  传说: { label: '传说', cls: 'r5' },
  负面: { label: '负面', cls: 'r-neg' },
  优良: { label: '优良', cls: 'r2' },
  史诗: { label: '史诗', cls: 'r4' }
};

// 模块级 UI 状态（重渲染后仍保留筛选/选择）
const ui = {
  pilotFilter: 'all',
  logFilter: 'all',
  selectedUnitId: null
};

/* ============================================================
 * 1. 通用工具
 * ========================================================== */
function nationLabel(id) { return NATIONS[id] || String(id || '—'); }
function pilotById(state, id) { return (state && state.pilots || []).find(p => p && p.id === id) || null; }
function unitById(state, id) { return (state && state.units || []).find(u => u && u.id === id) || null; }
function mechaOf(unit) { return unit ? MAP.mecha.get(unit.chassisId) || null : null; }
function weaponOf(id) { return MAP.weapon.get(id) || null; }
function weaponName(id) { const w = weaponOf(id); return w ? w.name : (id ? String(id) : '—'); }
function traitInfo(id) {
  const t = MAP.trait.get(id);
  if (t) return { id, ...t };
  return { id, name: id ? String(id) : '未知特性', desc: '（数据缺失）', rarity: 'common' };
}
function frontOf(state) {
  const id = state && state.frontId;
  return (id && MAP.front.get(id)) || null;
}
function rarityInfo(r) {
  if (r == null) return RARITY.common;
  if (typeof r === 'number') return [RARITY.common, RARITY.common, RARITY.uncommon, RARITY.rare, RARITY.epic, RARITY.legendary][clamp(Math.round(r), 0, 5)] || RARITY.common;
  const s = String(r).toLowerCase();
  return RARITY[s] || { label: String(r), cls: 'r1' };
}
function statusBadge(status) {
  const s = PILOT_STATUS[status] || { label: String(status || '—'), cls: 'muted' };
  return `<span class="sc-badge sc-badge-${s.cls}">${esc(s.label)}</span>`;
}
function unitStatusBadge(status) {
  const s = UNIT_STATUS[status] || { label: String(status || '—'), cls: 'muted' };
  return `<span class="sc-badge sc-badge-${s.cls}">${esc(s.label)}</span>`;
}
function badge(text, cls) { return `<span class="sc-badge${cls ? ' sc-badge-' + cls : ''}">${esc(text)}</span>`; }
function tag(text, cls) { return `<span class="sc-tag${cls ? ' ' + cls : ''}">${esc(text)}</span>`; }
function starLine(n) {
  const v = clamp(Math.round(Number(n) || 0), 0, 10);
  return `<span class="sc-stars" title="烈度 ${v}/10">${'★'.repeat(v)}${'☆'.repeat(10 - v)}</span>`;
}
function bar(value, max, color, cls) {
  const v = Number(value) || 0;
  const m = Number(max) || 1;
  const pct = clamp(v / m * 100, 0, 100);
  return `<span class="sc-bar${cls ? ' ' + cls : ''}"><i style="width:${pct.toFixed(1)}%;background:${color || '#58a6ff'}"></i></span>`;
}
function hpColor(ratio) { return ratio > 0.6 ? '#3fb950' : ratio > 0.3 ? '#d29922' : '#f85149'; }
function stressColor(v) { const n = Number(v) || 0; return n > 70 ? '#f85149' : n > 40 ? '#f0883e' : '#3fb950'; }
function fatigueColor(v) { const n = Number(v) || 0; return n > 70 ? '#f85149' : n > 40 ? '#f0883e' : '#58a6ff'; }
function clampText(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
function emptyState(text) { return `<div class="sc-empty">${esc(text)}</div>`; }

function generalTraits(p) {
  const g = (p && p.general) || {};
  return GENERAL_TRAITS.map(t => {
    if (t.key === 'G7') {
      const raw = (p && p.preferred) != null ? p.preferred : g.G7;
      let text = '二选一';
      if (typeof raw === 'string') text = /ranged|远程/i.test(raw) ? '远程偏好' : '近战偏好';
      else if (raw != null) text = Number(raw) === 1 ? '远程偏好' : '近战偏好';
      return `<div class="sc-traitline" title="${esc(t.desc)}"><span class="sc-traitline-k"><b>${t.key}</b> ${esc(t.name)}</span><span class="sc-tag">${esc(text)}</span></div>`;
    }
    const v = Number(g[t.key]) || 0;
    const gr = grade(v);
    return `<div class="sc-traitline" title="${esc(t.desc)}"><span class="sc-traitline-k"><b>${t.key}</b> ${esc(t.name)}</span>` +
      `<span class="sc-grade" style="color:${gr.color}">${gr.label}</span></div>`;
  }).join('');
}

function personalTraits(p) {
  const ids = (p && Array.isArray(p.personal)) ? p.personal : [];
  if (!ids.length) return '<span class="sc-muted">暂无个人特性（可通过事件/训练/战斗获得）</span>';
  return ids.map(id => {
    const t = traitInfo(id);
    const r = rarityInfo(t.rarity);
    return `<span class="sc-traitchip ${r.cls}" title="${esc(t.desc || '')}">${esc(t.name)}<em>${esc(r.label)}</em></span>`;
  }).join('');
}

/** 机师最终属性（人 + 机）：优先用 state.unitStats，失败则本地相加 */
function finalStats(state, pilot, unit) {
  if (unit) {
    try {
      const s = unitStats(state, unit);
      if (s && typeof s === 'object') {
        const out = {};
        STAT_KEYS.forEach(k => { out[k] = Number(s[k]) || 0; });
        if (STAT_KEYS.every(k => out[k] !== undefined)) return out;
      }
    } catch (err) { /* 回退到本地计算 */ }
  }
  const base = (pilot && pilot.stats) || (unit && unit.stats) || {};
  const add = (unit && unit.stats) || {};
  const out = {};
  STAT_KEYS.forEach(k => { out[k] = clamp((Number(base[k]) || 0) + (Number(add[k]) || 0), 0, 20); });
  return out;
}

function safeTeamGrade(state) {
  try {
    const g = teamGrade(state);
    if (g && typeof g === 'object') {
      const idx = Number.isFinite(g.idx) ? clamp(g.idx, 0, TEAM_TIERS.length - 1) : null;
      const tier = idx == null ? null : TEAM_TIERS[idx];
      const label = String(g.label || (tier && tier.label) || '—').slice(0, 2);
      return {
        label,
        name: (tier && tier.name) || '',
        color: (tier && tier.color) || '#58a6ff',
        avg: g.n,
        filled: g.filled
      };
    }
    if (typeof g === 'string' && g.trim()) return { label: g.trim().slice(0, 2), name: '', color: '#58a6ff' };
  } catch (err) { /* 回退 */ }
  const seats = (state && state.seats) || {};
  const vals = [];
  SEATS.forEach(seat => {
    const u = unitById(state, seats[seat]);
    if (!u) return;
    const st = finalStats(state, pilotById(state, u.pilotId), u);
    STAT_KEYS.forEach(k => vals.push(st[k]));
  });
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  const tier = TEAM_TIERS.find(t => avg <= t.max) || TEAM_TIERS[TEAM_TIERS.length - 1];
  return { label: tier.label, name: tier.name, color: tier.color, avg };
}

function unitPower(state, unit) {
  if (!unit) return 0;
  const st = finalStats(state, pilotById(state, unit.pilotId), unit);
  const ratio = unit.maxHp > 0 ? clamp((unit.hp || 0) / unit.maxHp, 0, 1) : 1;
  return STAT_KEYS.reduce((sum, k) => sum + st[k], 0) / STAT_KEYS.length + ratio * 2;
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
  // 模糊兜底：node key 里包含机体 id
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

/** 统一挂载：innerHTML + 事件代理。handlers = { name: fn(el, ev) } */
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
 * 2. 概况
 * ========================================================== */
function facilityLevel(state, key) {
  const f = (state && state.base && state.base.facilities) || {};
  const v = Number(f[key]);
  return Number.isFinite(v) ? v : 1;
}
function resourceStrip(state) {
  const res = (state && state.resources) || {};
  return '<div class="sc-resstrip">' + RES_KEYS.map(k => {
    const v = Number(res[k]) || 0;
    return `<div class="sc-resitem" title="${esc(resourceLabel(k))}">
      <span class="sc-resicon">${esc(RES_ICON[k] || '·')}</span>
      <span class="sc-resval">${esc(fmt(v))}</span>
      <span class="sc-reskey">${esc(resourceLabel(k))}</span>
    </div>`;
  }).join('') + '</div>';
}

function logLine(item) {
  if (!item) return '';
  const key = logTypeKey(item.type);
  const t = LOG_TYPES[key] || LOG_TYPES.info;
  return `<li class="sc-logline sc-log-${t.cls}">
    <span class="sc-logtime">${esc(item.t || '')}</span>
    <span class="sc-logtype">${esc(t.label)}</span>
    <span class="sc-logtext">${esc(item.text || '')}</span>
  </li>`;
}
function logTypeKey(type) {
  const s = String(type || '').toLowerCase();
  if (LOG_TYPES[s]) return s;
  if (/battle|combat|战/.test(s)) return 'battle';
  if (/train|train|培养|养成/.test(s)) return 'train';
  if (/tech|research|机|科技/.test(s)) return 'tech';
  if (/event|事件/.test(s)) return 'event';
  if (/base|logi|supply|后勤|维修/.test(s)) return 'base';
  return 'info';
}

function renderOverview(root, state, actions) {
  const year = Number(state.year) || 1974;
  const week = Number(state.week) || 1;
  const front = frontOf(state);
  const tg = safeTeamGrade(state);
  const stats = state.stats || {};
  const facilities = FACILITIES.map(f => {
    const lv = facilityLevel(state, f.key);
    return `<div class="sc-facmini"><span>${esc(f.name)}</span><b>Lv${lv}</b></div>`;
  }).join('');
  const seatCount = SEATS.filter(s => (state.seats || {})[s]).length;
  const reserveCount = ((state.reserves || []).filter(Boolean)).length;
  const recent = (Array.isArray(state.log) ? state.log.slice(-8).reverse() : []);
  const pending = Array.isArray(state.pendingEvents) ? state.pendingEvents.length : 0;
  const battlePending = !!state.battle;

  const alertHtml = battlePending
    ? `<div class="sc-alert sc-alert-danger"><b>战斗待处理</b><span>本周的固定战斗尚未结算。</span><button type="button" class="sc-btn sc-btn-danger" data-act="battle">进入战斗</button></div>`
    : pending
      ? `<div class="sc-alert sc-alert-warn"><b>待办事件 ×${pending}</b><span>有事件等待你的决定。</span><button type="button" class="sc-btn sc-btn-primary" data-act="event">处理事件</button></div>`
      : '';

  const html = `
  <div class="sc-page sc-overview">
    <section class="sc-hero">
      <div class="sc-hero-main">
        <div class="sc-eyebrow">联合国前线混成战术机部队</div>
        <h1 class="sc-hero-title">${esc(dateLabel(year, week))}<span class="sc-hero-season">${esc(seasonOf(week))}</span></h1>
        <div class="sc-hero-sub">
          <span>战线：<b>${esc(front ? front.name : (state.frontId || '未指定'))}</b></span>
          <span>烈度：${front ? starLine(front.intensity) : '—'}</span>
          <span>编制：<b>${seatCount}</b>/9 席 · 预备 <b>${reserveCount}</b>/3</span>
        </div>
      </div>
      <div class="sc-hero-side">
        <div class="sc-gradebox" style="border-color:${tg.color}">
          <span class="sc-gradebox-k">团队等级</span>
          <b class="sc-gradebox-v" style="color:${tg.color}">${esc(tg.label)}</b>
          <span class="sc-gradebox-n">${esc(tg.name || '')}</span>
        </div>
      </div>
    </section>
    ${alertHtml}
    ${resourceStrip(state)}
    <div class="sc-grid2">
      <section class="sc-card">
        <header class="sc-cardhead"><h2>基地设施</h2><span class="sc-muted">9 类 · 平均 Lv${(FACILITIES.reduce((s, f) => s + facilityLevel(state, f.key), 0) / FACILITIES.length).toFixed(1)}</span></header>
        <div class="sc-facgrid">${facilities}</div>
      </section>
      <section class="sc-card">
        <header class="sc-cardhead"><h2>部队状况</h2></header>
        <div class="sc-factlist">
          <div><span>战斗</span><b>${fmt(stats.battles || 0)}</b></div>
          <div><span>胜 / 负</span><b>${fmt(stats.wins || 0)} / ${fmt(stats.losses || 0)}</b></div>
          <div><span>累计击坠</span><b>${fmt(stats.kills || 0)}</b></div>
          <div><span>阵亡</span><b class="sc-danger">${fmt(stats.deaths || 0)}</b></div>
          <div><span>在役机师</span><b>${(state.pilots || []).filter(p => p.status === 'active').length} / ${(state.pilots || []).length}</b></div>
          <div><span>机体总数</span><b>${(state.units || []).length}</b></div>
        </div>
      </section>
    </div>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>最近日志</h2></header>
      <ul class="sc-loglist sc-loglist-sm">${recent.length ? recent.map(logLine).join('') : '<li class="sc-empty">暂无日志</li>'}</ul>
    </section>
    <section class="sc-quick">
      <button type="button" class="sc-btn sc-btn-primary" data-act="week">▶ 推进一周</button>
      <button type="button" class="sc-btn" data-act="advance">⏩ 推进到事件/战斗</button>
      <button type="button" class="sc-btn sc-btn-ghost" data-act="save">💾 保存</button>
    </section>
  </div>`;

  mount(root, html, {
    week() { act(actions, 'advanceWeek'); },
    advance() { act(actions, 'advanceToEventOrBattle'); },
    save() { act(actions, 'save'); },
    event() {
      const ids = Array.isArray(state.pendingEvents) ? state.pendingEvents : [];
      if (ids.length) showEventById(state, ids[0], actions);
      else toast('没有待处理事件', 'info');
    },
    battle() {
      if (actions && typeof actions.startBattle === 'function') act(actions, 'startBattle');
      else if (actions && typeof actions.setTab === 'function') act(actions, 'setTab', 'battle');
      else toast('战斗界面尚未接入', 'warn');
    }
  });
}

/* ============================================================
 * 3. 机师
 * ========================================================== */
function recordOf(p) {
  const exp = Number(p && p.exp) || 0;
  const rank = ['伍长', '军曹', '曹长', '少尉', '中尉', '上尉', '少佐', '中佐', '大佐'][clamp(Math.floor(exp / 120), 0, 8)];
  return { rank, exp };
}

function pilotRow(state, p) {
  const attrs = STAT_KEYS.map(k => {
    const v = Number((p.stats || {})[k]) || 0;
    const g = grade(v);
    return `<span class="sc-miniattr" title="${esc(statLabel(k))} ${g.label}（N=${g.n}）"><em>${esc(k)}</em><i style="color:${g.color}">${g.label}</i></span>`;
  }).join('');
  const traits = Array.isArray(p.personal) ? p.personal.length : 0;
  const stress = Math.round(Number(p.stress) || 0);
  const fatigue = Math.round(Number(p.fatigue) || 0);
  const injury = Math.round(Number(p.injuryWeeks) || 0);
  return `<tr class="sc-row" data-act="pilot" data-id="${esc(p.id)}" title="点击查看机师详情">
    <td class="sc-name">${esc(p.name || '无名')}${p.note ? `<i class="sc-note" title="${esc(p.note)}">●</i>` : ''}</td>
    <td>${esc(nationLabel(p.nation))}</td>
    <td class="sc-num">${p.age != null ? esc(p.age) : '—'}</td>
    <td>${statusBadge(p.status)}</td>
    <td><div class="sc-attrcell">${attrs}</div></td>
    <td><div class="sc-meter"><span class="sc-meter-k">压</span>${bar(stress, 100, stressColor(stress))}<em>${stress}</em></div></td>
    <td><div class="sc-meter"><span class="sc-meter-k">疲</span>${bar(fatigue, 100, fatigueColor(fatigue))}<em>${fatigue}</em></div></td>
    <td class="sc-num">${injury > 0 ? `<span class="sc-danger">${injury} 周</span>` : '—'}</td>
    <td class="sc-num">${traits} 条</td>
  </tr>`;
}

function renderPilots(root, state, actions) {
  const pilots = Array.isArray(state.pilots) ? state.pilots : [];
  const counts = { all: pilots.length };
  Object.keys(PILOT_STATUS).forEach(k => { counts[k] = pilots.filter(p => p.status === k).length; });
  const filter = ui.pilotFilter === 'all' || PILOT_STATUS[ui.pilotFilter] ? ui.pilotFilter : 'all';
  const list = filter === 'all' ? pilots : pilots.filter(p => p.status === filter);
  const sorted = list.slice().sort((a, b) => {
    const rank = st => ({ active: 0, cadet: 1, injured: 2, retired: 3, dead: 4 })[st] ?? 9;
    return (rank(a.status) - rank(b.status)) || (Number(a.id) - Number(b.id)) || String(a.name).localeCompare(String(b.name));
  });

  const chips = ['all', ...Object.keys(PILOT_STATUS)].map(k => {
    const label = k === 'all' ? '全部' : PILOT_STATUS[k].label;
    return `<button type="button" class="sc-chipbtn${ui.pilotFilter === k ? ' is-on' : ''}" data-act="filter" data-filter="${k}">${esc(label)}<em>${counts[k] || 0}</em></button>`;
  }).join('');

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">机师名册</h1>
        <p class="sc-muted">7 属性 · 9 通用特性 · 个人特性 · 压力/疲劳/伤病。点击任意一行查看详情与训练倾向。</p>
      </div>
      <div class="sc-pagehead-actions">
        <button type="button" class="sc-btn sc-btn-primary" data-act="recruit">＋ 招募</button>
      </div>
    </header>
    <div class="sc-filterbar">${chips}</div>
    <div class="sc-tablewrap">
      <table class="sc-table sc-table-pilots">
        <thead><tr>
          <th>姓名</th><th>国籍</th><th>年龄</th><th>状态</th><th>7 属性</th><th>压力</th><th>疲劳</th><th>伤病</th><th>特性</th>
        </tr></thead>
        <tbody>${sorted.length ? sorted.map(p => pilotRow(state, p)).join('') : `<tr><td colspan="9">${emptyState('没有符合条件的机师')}</td></tr>`}</tbody>
      </table>
    </div>
  </div>`;

  mount(root, html, {
    filter(el) {
      ui.pilotFilter = el.dataset.filter || 'all';
      renderPilots(root, state, actions);
    },
    pilot(el) { openPilotDetail(state, pilotById(state, el.dataset.id), actions); },
    recruit() { openRecruitModal(state, actions); }
  });
}

export function openPilotDetail(state, pilot, actions) {
  if (!pilot) { toast('找不到该机师', 'warn'); return null; }
  const unit = (state.units || []).find(u => u && u.pilotId === pilot.id) || null;
  const chassis = mechaOf(unit);
  const seat = seatOfUnit(state, unit);
  const rec = recordOf(pilot);
  const stats = pilot.stats || {};
  const final = finalStats(state, pilot, unit);
  const focusDraft = (Array.isArray(pilot.focus) ? pilot.focus.filter(k => STAT_KEYS.includes(k)) : []).slice(0, 3);
  const stress = Math.round(Number(pilot.stress) || 0);
  const fatigue = Math.round(Number(pilot.fatigue) || 0);
  const injury = Math.round(Number(pilot.injuryWeeks) || 0);
  const assignText = unit
    ? `${chassis ? chassis.name : (unit.name || unit.chassisId)}${seat ? ' · ' + (String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat + ' ' + seatLabel(seat)) : ' · 未编入'}`
    : '未配属机体';

  const statHtml = STAT_KEYS.map(k => {
    const v = Number(stats[k]) || 0;
    const fv = Number(final[k]);
    const g = grade(v);
    const fg = Number.isFinite(fv) ? grade(fv) : null;
    return `<div class="sc-statline">
      <span class="sc-statline-k">${esc(statLabel(k))}</span>
      ${bar(v, 20, g.color, 'sc-bar-lg')}
      <span class="sc-statline-v" style="color:${g.color}">${g.label}<em>N=${g.n}</em></span>
      ${fg ? `<span class="sc-statline-f" title="含机体加值">${fg.label}</span>` : ''}
    </div>`;
  }).join('');

  const body = `
    <div class="sc-pilot-detail">
      <div class="sc-pilot-head">
        <div class="sc-pilot-name">${esc(pilot.name || '无名')}</div>
        <div class="sc-pilot-meta">
          ${statusBadge(pilot.status)}
          ${badge(nationLabel(pilot.nation), 'info')}
          ${badge((pilot.gender === 'F' ? '女' : '男') + ' · ' + (pilot.age != null ? pilot.age + ' 岁' : '年龄未知'), 'muted')}
          ${badge(rec.rank, 'muted')}
        </div>
        <div class="sc-pilot-assign">配属：${esc(assignText)}</div>
      </div>
      <div class="sc-cols2">
        <section class="sc-subcard">
          <h3>7 项属性</h3>
          ${statHtml}
          <p class="sc-muted sc-tip">左侧为人物属性（0—20，G- 到 A+），右侧小字为含机体加值的最终值。</p>
        </section>
        <section class="sc-subcard">
          <h3>状态与生涯</h3>
          <div class="sc-meterline"><span>压力</span>${bar(stress, 100, stressColor(stress))}<em>${stress}/100</em></div>
          <div class="sc-meterline"><span>疲劳</span>${bar(fatigue, 100, fatigueColor(fatigue))}<em>${fatigue}/100</em></div>
          <div class="sc-meterline"><span>伤病</span>${bar(injury, 8, '#f85149')}<em>${injury > 0 ? injury + ' 周' : '健康'}</em></div>
          <div class="sc-factlist sc-factlist-sm">
            <div><span>出击</span><b>${fmt(pilot.missions || 0)}</b></div>
            <div><span>击坠</span><b>${fmt(pilot.kills || 0)}</b></div>
            <div><span>经验</span><b>${fmt(pilot.exp || 0)}</b></div>
            <div><span>出生年</span><b>${pilot.bornYear != null ? esc(pilot.bornYear) : '—'}</b></div>
          </div>
          ${pilot.note ? `<p class="sc-note-text">${esc(pilot.note)}</p>` : ''}
        </section>
      </div>
      <section class="sc-subcard">
        <h3>9 项通用特性</h3>
        <div class="sc-traits9">${generalTraits(pilot)}</div>
      </section>
      <section class="sc-subcard">
        <h3>个人特性 <em class="sc-muted">（${(pilot.personal || []).length} 条，无条数上限）</em></h3>
        <div class="sc-traitpool">${personalTraits(pilot)}</div>
      </section>
      <section class="sc-subcard">
        <h3>训练倾向 <em class="sc-muted">（选 1—3 项，每周自动训练）</em></h3>
        <div class="sc-focusrow" data-focus-row>${focusButtons(focusDraft)}</div>
        <p class="sc-muted sc-tip">点击属性切换倾向；当前：<b data-focus-hint>${focusDraft.map(k => statLabel(k)).join('、') || '未设置'}</b></p>
      </section>
      <div class="sc-detail-actions">
        <button type="button" class="sc-btn sc-btn-primary" data-act="focus-apply">应用训练倾向</button>
        <button type="button" class="sc-btn" data-act="rest">安排休整</button>
        <button type="button" class="sc-btn sc-btn-danger" data-act="dismiss">退役 / 解雇</button>
      </div>
    </div>`;

  const overlay = openModal(body, { title: '机师详情', wide: true });
  const row = overlay.querySelector('[data-focus-row]');
  const hint = overlay.querySelector('[data-focus-hint]');
  const paintFocus = () => {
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
      paintFocus();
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
    return `<button type="button" class="sc-focusbtn${on ? ' is-on' : ''}" data-act="focus-toggle" data-stat="${k}"${disabled ? ' disabled' : ''}>
      ${esc(statLabel(k))}<em>${esc(k)}</em>
    </button>`;
  }).join('');
}

export function openRecruitModal(state, actions) {
  const pilots = Array.isArray(state.pilots) ? state.pilots : [];
  const active = pilots.filter(p => p.status === 'active').length;
  const cadet = pilots.filter(p => p.status === 'cadet').length;
  const front = frontOf(state);
  const body = `
    <p class="sc-muted">招募受战线生源与各国关系影响：低烈度战线质量更高，高烈度战线名额更多。正式招募点每年 W2、W30。</p>
    <div class="sc-factlist">
      <div><span>当前战线</span><b>${esc(front ? front.name : '—')}</b></div>
      <div><span>生源质量</span><b>${front && front.recruit ? '★'.repeat(clamp(Number(front.recruit) || 1, 0, 5)) : '—'}</b></div>
      <div><span>在役机师</span><b>${active}</b></div>
      <div><span>学员</span><b>${cadet}</b></div>
    </div>
    <div class="sc-confirm-actions">
      <button type="button" class="sc-btn sc-btn-primary" data-act="recruit-now">招募一名学员</button>
    </div>`;
  const overlay = openModal(body, { title: '招募机师' });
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
 * 4. 机体（科技树 + 单位列表 + 改装）
 * ========================================================== */
const SIZE_RANK = { S: 0, M: 1, L: 2, XL: 3 };
function sizeRank(s) { return SIZE_RANK[String(s || '').toUpperCase()] ?? 1; }
function typeLabelOf(slot) { return String(slot && slot.type ? slot.type : '通用'); }
function weaponFits(slot, w) {
  if (!slot || !w) return false;
  const st = String(slot.type || '').toUpperCase();
  const wt = String(w.type || '').toUpperCase();
  if (st && wt && st !== wt) return false;
  return sizeRank(w.size) <= sizeRank(slot.size);
}
function weaponText(unit) {
  const slots = Array.isArray(unit && unit.slots) ? unit.slots : [];
  if (!slots.length) return '<span class="sc-muted">无挂载</span>';
  return slots.map(s => `<span class="sc-wpn" title="${esc(typeLabelOf(s))} / ${esc(s.size || '?')}">${esc(weaponName(s.weaponId))}</span>`).join('');
}

function chassisTechRow(state, m) {
  const node = techNode(state, m.nodeId || m.node || m.id);
  const unlocked = mechaUnlocked(state, m);
  const pct = nodePct(node);
  const year = Number(m.year) || 1974;
  const nearFuture = !unlocked && year <= (Number(state.year) || 1974) + 8;
  const statusCls = unlocked ? 'ok' : nearFuture ? 'warn' : 'muted';
  const statusLabel = unlocked ? '已解锁' : nearFuture ? '可加速' : '未解锁';
  return `<div class="sc-techrow${unlocked ? ' is-unlocked' : ''}">
    <div class="sc-techrow-main">
      <div class="sc-techrow-name">${esc(m.name || m.id)}<span class="sc-techrow-year">${year} · ${esc(nationLabel(m.nation))} · ${esc(m.gen != null ? m.gen + ' 代' : '')}</span></div>
      <div class="sc-techrow-meta">${badge(statusLabel, statusCls)} ${m.hp ? badge('HP ' + m.hp, 'muted') : ''}${!unlocked && node && Number(node.npc) > 0 ? badge('NPC ' + Math.round(Number(node.npc)) + '%', 'muted') : ''} ${m.desc ? `<span class="sc-muted sc-techrow-desc">${esc(clampText(m.desc, 46))}</span>` : ''}</div>
    </div>
    <div class="sc-techrow-side">
      ${unlocked ? '' : `<div class="sc-progress" title="研发进度 ${pct.toFixed(0)}%">${bar(pct, 100, '#d29922', 'sc-bar-lg')}<em>${pct.toFixed(0)}%</em></div>`}
      ${unlocked
      ? `<button type="button" class="sc-btn sc-btn-sm" data-act="buy" data-id="${esc(m.id)}">采购</button>`
      : `<button type="button" class="sc-btn sc-btn-sm sc-btn-ghost" data-act="accel" data-id="${esc(m.id)}">DATA 加速</button>`}
    </div>
  </div>`;
}

function chassisGroups(state) {
  const groups = new Map();
  MECHA.forEach(m => {
    const n = m.nation || 'UN';
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(m);
  });
  const order = [...NATION_ORDER.filter(n => groups.has(n)), ...[...groups.keys()].filter(n => !NATION_ORDER.includes(n))];
  return order.map(n => ({ nation: n, list: groups.get(n).slice().sort((a, b) => (a.year || 0) - (b.year || 0) || (a.gen || 0) - (b.gen || 0)) }));
}

function renderMecha(root, state, actions) {
  const currentYear = Number(state.year) || 1974;
  const units = Array.isArray(state.units) ? state.units : [];
  const groups = chassisGroups(state);
  const treeHtml = groups.length
    ? groups.map(g => {
      const open = g.list.some(m => mechaUnlocked(state, m)) ? ' open' : '';
      return `<details class="sc-fold"${open}>
        <summary><b>${esc(nationLabel(g.nation))}</b><span class="sc-muted">${g.list.length} 台 · ${g.list[0] ? g.list[0].year : ''}—${g.list[g.list.length - 1] ? g.list[g.list.length - 1].year : ''}</span></summary>
        <div class="sc-techrows">${g.list.map(m => chassisTechRow(state, m)).join('')}</div>
      </details>`;
    }).join('')
    : emptyState('机体数据尚未载入');

  const unitRows = units.map(u => {
    const chassis = mechaOf(u);
    const pilot = pilotById(state, u.pilotId);
    const seat = seatOfUnit(state, u);
    const ratio = u.maxHp > 0 ? clamp((Number(u.hp) || 0) / u.maxHp, 0, 1) : 0;
    return `<tr class="sc-row" data-act="unit" data-id="${esc(u.id)}" title="点击查看改装详情">
      <td class="sc-name">${esc(u.name || (chassis ? chassis.name : u.chassisId || '未知机体'))}</td>
      <td>${esc(nationLabel(u.nation || (chassis && chassis.nation)))}</td>
      <td><div class="sc-meter"><span class="sc-meter-k">HP</span>${bar(u.hp, u.maxHp, hpColor(ratio))}<em>${fmt(u.hp || 0)}/${fmt(u.maxHp || 0)}</em></div></td>
      <td class="sc-num">${(u.slots || []).length}</td>
      <td><div class="sc-wpnlist">${weaponText(u)}</div></td>
      <td>${unitStatusBadge(u.status)}</td>
      <td>${esc(pilot ? pilot.name : '—')}</td>
      <td>${seat ? esc(String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat) : '—'}</td>
      <td><button type="button" class="sc-btn sc-btn-sm" data-act="unit" data-id="${esc(u.id)}">改装</button></td>
    </tr>`;
  }).join('');

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">机体与科技树</h1>
        <p class="sc-muted">科技节点按国家 / 年份推进；投入 DATA 可提前解锁，解锁后可采购或等待 UN 配给。当前年份 ${currentYear}。</p>
      </div>
      <div class="sc-pagehead-actions">
        <button type="button" class="sc-btn sc-btn-ghost" data-act="supply">申请 UN 配给</button>
      </div>
    </header>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>科技树</h2><span class="sc-muted">已解锁 ${MECHA.filter(m => mechaUnlocked(state, m)).length} / ${MECHA.length}</span></header>
      <div class="sc-techtree">${treeHtml}</div>
    </section>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>我方单位</h2><span class="sc-muted">${units.length} 台 · 9 席 + 3 预备</span></header>
      <div class="sc-tablewrap">
        <table class="sc-table">
          <thead><tr><th>机体</th><th>国家</th><th>HP</th><th>槽位</th><th>武装</th><th>状态</th><th>机师</th><th>席位</th><th></th></tr></thead>
          <tbody>${units.length ? unitRows : `<tr><td colspan="9">${emptyState('还没有机体，去科技树采购/申请配给')}</td></tr>`}</tbody>
        </table>
      </div>
    </section>
  </div>`;

  mount(root, html, {
    buy(el) {
      confirmDialog({ title: '采购机体', text: '确认采购该机体？将消耗资金与备件。', okText: '采购' }).then(ok => {
        if (!ok) return;
        act(actions, 'buyMecha', el.dataset.id);
      });
    },
    accel(el) {
      const id = el.dataset.id;
      act(actions, 'accelerateTech', id);
    },
    unit(el) { openMechaDetail(state, unitById(state, el.dataset.id), actions); },
    supply() {
      if (actions && typeof actions.requestSupply === 'function') act(actions, 'requestSupply');
      else toast('UN 配给在年末 W50 结算时统一发放', 'info');
    }
  });
}

export function openMechaDetail(state, unit, actions) {
  if (!unit) { toast('找不到该机体', 'warn'); return null; }
  const chassis = mechaOf(unit);
  const pilot = pilotById(state, unit.pilotId);
  const seat = seatOfUnit(state, unit);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  const mechStats = (unit.stats || (chassis && chassis.stats) || {});
  const statKeys = ['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'ANT'];
  const statCells = statKeys.map(k => {
    const v = Number(mechStats[k]) || 0;
    const g = grade(v);
    return `<div class="sc-mechstat"><span>${esc(statLabel(k) || (k === 'ANT' ? '通讯天线' : k))}</span><b style="color:${g.color}">${v}<em>${g.label}</em></b></div>`;
  }).join('');
  const traits = Array.isArray(unit.traits) ? unit.traits : [];
  const traitHtml = traits.length
    ? traits.map(id => { const t = traitInfo(id); return `<span class="sc-traitchip r2" title="${esc(t.desc || '')}">${esc(t.name)}</span>`; }).join('')
    : '<span class="sc-muted">无机体特性</span>';

  const slots = Array.isArray(unit.slots) ? unit.slots : [];
  const slotRows = slots.map(slot => {
    let fits = WEAPONS.filter(w => weaponFits(slot, w));
    const loose = fits.length === 0;
    if (loose) fits = WEAPONS.slice();
    const options = ['<option value="">— 空 —</option>'].concat(fits.map(w => {
      const sel = w.id === slot.weaponId ? ' selected' : '';
      return `<option value="${esc(w.id)}"${sel}>${esc(w.name)}（${esc(w.size || '?')}·${esc(w.type || '通用')}）</option>`;
    })).join('');
    return `<tr>
      <td class="sc-num">${esc(slot.id || '—')}</td>
      <td>${badge(String(slot.size || '?'), 'muted')} ${badge(typeLabelOf(slot), 'info')}</td>
      <td>${esc(weaponName(slot.weaponId))}</td>
      <td>
        <div class="sc-refit">
          <select class="sc-select" data-slot="${esc(slot.id)}">${options}</select>
          <button type="button" class="sc-btn sc-btn-sm" data-act="equip" data-slot="${esc(slot.id)}">换装</button>
        </div>
        ${loose ? '<div class="sc-muted sc-tip">该槽位无严格兼容武装，已放开全部武装供选择。</div>' : ''}
      </td>
    </tr>`;
  }).join('');

  const body = `
    <div class="sc-mecha-detail">
      <div class="sc-cols2">
        <section class="sc-subcard">
          <h3>${esc(chassis ? chassis.name : (unit.name || unit.chassisId || '机体'))}</h3>
          <div class="sc-pilot-meta">
            ${unitStatusBadge(unit.status)}
            ${badge(nationLabel(unit.nation || (chassis && chassis.nation)), 'info')}
            ${badge(chassis && chassis.gen != null ? chassis.gen + ' 代' : '—', 'muted')}
            ${badge(chassis && chassis.year ? '服役 ' + chassis.year : '—', 'muted')}
          </div>
          <div class="sc-meterline"><span>HP</span>${bar(unit.hp, unit.maxHp, hpColor(ratio), 'sc-bar-lg')}<em>${fmt(unit.hp || 0)} / ${fmt(unit.maxHp || 0)}</em></div>
          ${unit.repairWeeks ? `<p class="sc-danger">维修剩余 ${esc(unit.repairWeeks)} 周</p>` : ''}
          <div class="sc-mechstats">${statCells}</div>
          <p class="sc-muted sc-tip">机体 6 项加值：ACC/PWR/MOB/RNG/SNS + 通讯天线（只作用于 CMD/EXE）。</p>
        </section>
        <section class="sc-subcard">
          <h3>配属与特性</h3>
          <div class="sc-factlist">
            <div><span>机师</span><b>${esc(pilot ? pilot.name : '— 无人驾驶 —')}</b></div>
            <div><span>席位</span><b>${esc(seat ? (String(seat).startsWith('R') ? '预备 ' + seat.slice(1) : seat + ' ' + seatLabel(seat)) : '未编入')}</b></div>
            <div><span>槽位</span><b>${slots.length} 个</b></div>
          </div>
          <h3 class="sc-subhead">机体特性</h3>
          <div class="sc-traitpool">${traitHtml}</div>
          ${chassis && chassis.desc ? `<p class="sc-note-text">${esc(chassis.desc)}</p>` : ''}
        </section>
      </div>
      <section class="sc-subcard">
        <h3>挂载与改装 <em class="sc-muted">（只能装 ≤ 槽位大小且类型兼容的武装）</em></h3>
        <div class="sc-tablewrap">
          <table class="sc-table sc-table-slots">
            <thead><tr><th>槽位</th><th>大小 / 类型</th><th>当前武装</th><th>更换</th></tr></thead>
            <tbody>${slotRows || `<tr><td colspan="4">${emptyState('该机体没有可改装槽位')}</td></tr>`}</tbody>
          </table>
        </div>
      </section>
      <div class="sc-detail-actions">
        <button type="button" class="sc-btn sc-btn-ghost" data-act="close">关闭</button>
      </div>
    </div>`;

  const overlay = openModal(body, { title: '机体详情 / 改装', wide: true });
  overlay.addEventListener('click', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return;
    const a = el.dataset.act;
    if (a === 'equip') {
      ev.preventDefault();
      const slotId = el.dataset.slot;
      const row = el.closest('tr');
      const select = row ? row.querySelector('select') : null;
      const weaponId = select ? select.value : '';
      if (!weaponId) { toast('请先选择一件武装（或保持空槽）', 'warn'); return; }
      const ok = act(actions, 'equipWeapon', unit.id, slotId, weaponId);
      if (ok === false) { toast('换装失败：类型/大小不兼容或资源不足', 'error'); return; }
      closeModal();
    } else if (a === 'close') {
      ev.preventDefault();
      closeModal();
    }
  });
  return overlay;
}

/* ============================================================
 * 5. 编成
 * ========================================================== */
function seatCard(state, seat, unit, actions) {
  const isReserve = String(seat).startsWith('R');
  const label = isReserve ? '预备 ' + seat.slice(1) : seat;
  const name = isReserve ? '预备席' : seatLabel(seat);
  if (!unit) {
    return `<div class="sc-seat is-empty" data-act="seat" data-seat="${esc(seat)}" title="点击放入已选单位">
      <div class="sc-seat-top"><b>${esc(label)}</b><span>${esc(name)}</span></div>
      <div class="sc-seat-empty">＋ 空席</div>
    </div>`;
  }
  const chassis = mechaOf(unit);
  const pilot = pilotById(state, unit.pilotId);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  return `<div class="sc-seat${unit.status === 'repair' ? ' is-repair' : ''}" data-act="seat" data-seat="${esc(seat)}" title="点击移动/替换">
    <div class="sc-seat-top"><b>${esc(label)}</b><span>${esc(name)}</span></div>
    <div class="sc-seat-name">${esc(chassis ? chassis.name : unit.name || unit.chassisId)}</div>
    <div class="sc-seat-sub">${esc(pilot ? pilot.name : '无驾驶员')}</div>
    <div class="sc-meter">${bar(unit.hp, unit.maxHp, hpColor(ratio))}<em>${fmt(unit.hp || 0)}</em></div>
    ${unit.status !== 'ready' ? unitStatusBadge(unit.status) : ''}
  </div>`;
}

function rosterCard(state, unit) {
  const chassis = mechaOf(unit);
  const pilot = pilotById(state, unit.pilotId);
  const seat = seatOfUnit(state, unit);
  const power = unitPower(state, unit);
  const ratio = unit.maxHp > 0 ? clamp((Number(unit.hp) || 0) / unit.maxHp, 0, 1) : 0;
  const selected = ui.selectedUnitId === unit.id;
  return `<div class="sc-unitcard${selected ? ' is-selected' : ''}${unit.status !== 'ready' ? ' is-disabled' : ''}" data-act="pick" data-id="${esc(unit.id)}" data-drag-unit="${esc(unit.id)}" draggable="true" title="点击选中后点席位编入；也可直接拖拽">
    <div class="sc-unitcard-top">
      <b>${esc(chassis ? chassis.name : unit.name || unit.chassisId)}</b>
      ${unitStatusBadge(unit.status)}
    </div>
    <div class="sc-unitcard-sub">${esc(pilot ? pilot.name : '—')} · ${esc(nationLabel(unit.nation || (chassis && chassis.nation)))}</div>
    <div class="sc-unitcard-mid">${bar(unit.hp, unit.maxHp, hpColor(ratio))}<em>${fmt(unit.hp || 0)}/${fmt(unit.maxHp || 0)}</em></div>
    <div class="sc-unitcard-foot">
      <span class="sc-power">战力 ${power.toFixed(1)}</span>
      ${seat ? `<span class="sc-tag">${esc(String(seat).startsWith('R') ? '预备' : seat)}</span>` : '<span class="sc-tag sc-tag-dim">未编入</span>'}
    </div>
  </div>`;
}

function renderFormation(root, state, actions) {
  const seats = state.seats || {};
  const reserves = Array.isArray(state.reserves) ? state.reserves : [];
  const units = Array.isArray(state.units) ? state.units : [];
  const tg = safeTeamGrade(state);
  const filled = SEATS.filter(s => seats[s]).length;
  const readyUnits = units.filter(u => u.status !== 'destroyed');

  const seatHtml = SEATS.map(s => seatCard(state, s, unitById(state, seats[s]), actions)).join('');
  const reserveHtml = [0, 1, 2].map(i => seatCard(state, 'R' + (i + 1), unitById(state, reserves[i]), actions)).join('');

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">出击编成</h1>
        <p class="sc-muted">9 席 + 3 预备。先在下方选中单位，再点击席位（或直接拖拽）。空席会导致该方判定属性 −3Δ、TL −2。</p>
      </div>
      <div class="sc-pagehead-actions">
        <div class="sc-gradebox sc-gradebox-sm" style="border-color:${tg.color}">
          <span class="sc-gradebox-k">团队等级</span><b class="sc-gradebox-v" style="color:${tg.color}">${esc(tg.label)}</b>
          <span class="sc-gradebox-n">${esc(tg.name || '')}</span>
        </div>
        <button type="button" class="sc-btn sc-btn-primary" data-act="auto">自动编成</button>
      </div>
    </header>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>出击席位</h2><span class="sc-muted">${filled}/9 · ${ui.selectedUnitId ? '已选中单位，点击席位放入' : '点击下方单位卡片开始'}</span></header>
      <div class="sc-seatgrid">${seatHtml}</div>
      <header class="sc-cardhead sc-cardhead-sub"><h2>预备席</h2><span class="sc-muted">${reserves.filter(Boolean).length}/3</span></header>
      <div class="sc-seatgrid sc-seatgrid-reserve">${reserveHtml}</div>
    </section>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>可用单位</h2><span class="sc-muted">${readyUnits.length} 台</span></header>
      <div class="sc-unitgrid">${readyUnits.length ? readyUnits.map(u => rosterCard(state, u)).join('') : emptyState('没有可用单位')}</div>
    </section>
  </div>`;

  const shell = mount(root, html, {
    pick(el) {
      ui.selectedUnitId = ui.selectedUnitId === el.dataset.id ? null : el.dataset.id;
      const cards = shell ? shell.querySelectorAll('.sc-unitcard') : [];
      cards.forEach(c => c.classList.toggle('is-selected', c.dataset.id === ui.selectedUnitId));
      const hint = shell ? shell.querySelector('.sc-cardhead .sc-muted') : null;
      if (hint) hint.textContent = ui.selectedUnitId ? '已选中单位，点击席位放入' : '点击下方单位卡片开始';
    },
    seat(el) {
      const seat = el.dataset.seat;
      const unitId = ui.selectedUnitId;
      if (!unitId) {
        const current = unitById(state, String(seat).startsWith('R') ? reserves[Number(seat.slice(1)) - 1] : seats[seat]);
        if (current) { toast('该席位已编入 ' + (pilotById(state, current.pilotId)?.name || current.name || '单位') + '，先选中其他单位再点击可替换', 'info'); }
        else toast('请先在下方选中一个单位', 'warn');
        return;
      }
      ui.selectedUnitId = null;
      const ok = act(actions, 'assignSeat', unitId, seat);
      if (ok !== false) toast('已编入席位 ' + seat, 'ok');
    },
    auto() {
      if (actions && typeof actions.autoAssign === 'function') { act(actions, 'autoAssign'); return; }
      // 兜底：用 assignSeat 逐个补齐空席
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
      toast(count ? `已自动编入 ${count} 台单位` : '席位已满，无需自动编成', count ? 'ok' : 'info');
    }
  });

  if (!shell) return;
  // 拖拽编成
  shell.addEventListener('dragstart', ev => {
    const card = ev.target && ev.target.closest ? ev.target.closest('[data-drag-unit]') : null;
    if (!card) return;
    try { ev.dataTransfer.setData('text/plain', card.dataset.dragUnit); ev.dataTransfer.effectAllowed = 'move'; } catch (err) { /* 忽略 */ }
    card.classList.add('is-dragging');
  });
  shell.addEventListener('dragend', ev => {
    const card = ev.target && ev.target.closest ? ev.target.closest('[data-drag-unit]') : null;
    if (card) card.classList.remove('is-dragging');
    shell.querySelectorAll('.sc-seat.sc-drop-hover').forEach(s => s.classList.remove('sc-drop-hover'));
  });
  shell.addEventListener('dragover', ev => {
    const slot = ev.target && ev.target.closest ? ev.target.closest('[data-seat]') : null;
    if (!slot) return;
    ev.preventDefault();
    slot.classList.add('sc-drop-hover');
  });
  shell.addEventListener('dragleave', ev => {
    const slot = ev.target && ev.target.closest ? ev.target.closest('[data-seat]') : null;
    if (slot) slot.classList.remove('sc-drop-hover');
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
 * 6. 基地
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

  const facCards = FACILITIES.map(f => {
    const lv = facilityLevel(state, f.key);
    const cost = upgradeCost(lv);
    const maxed = lv >= 5;
    return `<div class="sc-faccard">
      <div class="sc-faccard-top"><b>${esc(f.name)}</b><span class="sc-lv">Lv${lv}</span></div>
      <div class="sc-faccard-desc">${esc(f.desc)}</div>
      <div class="sc-faccard-effect">${esc(facilityEffect(f.key, lv))}</div>
      <div class="sc-faccard-foot">
        <span class="sc-muted">${maxed ? '已满级' : '升级预计 ' + fmt(cost) + ' CR'}</span>
        <button type="button" class="sc-btn sc-btn-sm${maxed ? '' : ' sc-btn-primary'}" data-act="upgrade" data-key="${f.key}"${maxed ? ' disabled' : ''}>${maxed ? '满级' : '升级'}</button>
      </div>
    </div>`;
  }).join('');

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">基地运营</h1>
        <p class="sc-muted">设施等级决定自动吞吐；升级费用为界面估算，以实际月度结算为准。</p>
      </div>
      <div class="sc-pagehead-actions">${badge('补给库储备 ' + fmt((state.resources || {}).SUP || 0), 'info')}</div>
    </header>
    <div class="sc-grid2">
      <section class="sc-card">
        <header class="sc-cardhead"><h2>资源储备</h2></header>
        ${resourceStrip(state)}
        <div class="sc-flow">
          <div class="sc-flow-col sc-flow-income"><span>月收入估算</span><b>+${fmt(income)}</b><em>拨款 ×${funding.toFixed(2)}</em></div>
          <div class="sc-flow-col sc-flow-expense"><span>固定支出估算</span><b>−${fmt(expense)}</b><em>人员 ${fmt(personnel)} · 设施 ${fmt(upkeep)}</em></div>
          <div class="sc-flow-col ${income - expense >= 0 ? 'sc-flow-income' : 'sc-flow-expense'}"><span>月度净额</span><b>${income - expense >= 0 ? '+' : ''}${fmt(income - expense)}</b><em>估算值</em></div>
        </div>
      </section>
      <section class="sc-card">
        <header class="sc-cardhead"><h2>队列</h2></header>
        <div class="sc-queue">
          <h3>维修队列 <em>${repairQueue.length}</em></h3>
          ${repairQueue.length ? `<ul class="sc-qlist">${repairQueue.map(u => {
        const chassis = mechaOf(u);
        return `<li><span>${esc(chassis ? chassis.name : u.name || u.chassisId)}</span><b>${Number(u.repairWeeks) > 0 ? esc(u.repairWeeks) + ' 周' : '待维修'}</b><button type="button" class="sc-btn sc-btn-sm" data-act="repair" data-id="${esc(u.id)}">维修</button></li>`;
      }).join('')}</ul>` : '<p class="sc-muted">暂无待维修机体</p>'}
        </div>
        <div class="sc-queue">
          <h3>医疗队列 <em>${medQueue.length}</em></h3>
          ${medQueue.length ? `<ul class="sc-qlist">${medQueue.map(p => `<li><span>${esc(p.name || '无名')}</span><b>${Number(p.injuryWeeks) > 0 ? esc(p.injuryWeeks) + ' 周' : '康复中'}</b></li>`).join('')}</ul>` : '<p class="sc-muted">暂无需治疗人员</p>'}
        </div>
      </section>
    </div>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>9 类设施</h2><span class="sc-muted">点击升级（预计费用，实际以结算为准）</span></header>
      <div class="sc-facgrid sc-facgrid-lg">${facCards}</div>
    </section>
  </div>`;

  mount(root, html, {
    upgrade(el) {
      const key = el.dataset.key;
      const f = FACILITIES.find(x => x.key === key);
      const lv = facilityLevel(state, key);
      const cost = upgradeCost(lv);
      if (lv >= 5) { toast('该设施已满级', 'info'); return; }
      confirmDialog({
        title: '升级设施',
        text: `将 ${f ? f.name : key} 从 Lv${lv} 升级到 Lv${lv + 1}，预计消耗 ${fmt(cost)} CR（以结算为准）。确认？`,
        okText: '升级'
      }).then(ok => {
        if (!ok) return;
        act(actions, 'upgradeFacility', key);
      });
    },
    repair(el) {
      act(actions, 'repairUnit', el.dataset.id);
    }
  });
}

/* ============================================================
 * 7. 战线
 * ========================================================== */
function frontCard(state, f) {
  const current = state.frontId === f.id;
  const nations = Array.isArray(f.mechaNations) ? f.mechaNations : [];
  return `<div class="sc-frontcard${current ? ' is-current' : ''}" data-front="${esc(f.id)}">
    <div class="sc-frontcard-top">
      <div>
        <b class="sc-frontname">${esc(f.name || f.id)}</b>
        <span class="sc-muted">${esc(f.id || '')}</span>
      </div>
      ${current ? badge('当前战线', 'ok') : ''}
    </div>
    <p class="sc-frontdesc">${esc(f.desc || '')}</p>
    <div class="sc-frontstats">
      <div><span>烈度</span><b>${starLine(f.intensity)}</b></div>
      <div><span>拨款</span><b>×${(Number(f.funding) || 1).toFixed(2)}</b></div>
      <div><span>补给</span><b>×${(Number(f.supply) || 1).toFixed(2)}</b></div>
      <div><span>生源</span><b>${'★'.repeat(clamp(Number(f.recruit) || 1, 0, 5))}</b></div>
      <div><span>年战斗</span><b>${esc(f.battlesPerYear != null ? f.battlesPerYear : '—')}</b></div>
      <div><span>机体国别</span><b>${esc(nations.map(nationLabel).join(' / ') || '—')}</b></div>
    </div>
    <div class="sc-frontcard-foot">
      <button type="button" class="sc-btn sc-btn-sm${current ? '' : ' sc-btn-primary'}" data-act="switch" data-id="${esc(f.id)}"${current ? ' disabled' : ''}>${current ? '驻防中' : '选择该战线'}</button>
    </div>
  </div>`;
}

function renderFronts(root, state, actions) {
  const current = frontOf(state);
  const year = Number(state.year) || 1974;
  const week = Number(state.week) || 1;
  const canFreeSwitch = week <= 2;
  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">战线选择</h1>
        <p class="sc-muted">每条战线的烈度、拨款、补给、生源与机体供给都不同。正式换线在每年年初 W1—W2；其余时间切换需要转移成本。</p>
      </div>
      <div class="sc-pagehead-actions">
        ${badge(year + ' 年 · ' + (canFreeSwitch ? '年初窗口内，可自由调整' : '非年初，换线有转移成本'), canFreeSwitch ? 'ok' : 'warn')}
      </div>
    </header>
    <section class="sc-summary">
      <div><span>当前战线</span><b>${esc(current ? current.name : '未指定')}</b></div>
      <div><span>烈度</span><b>${current ? starLine(current.intensity) : '—'}</b></div>
      <div><span>拨款修正</span><b>×${current ? (Number(current.funding) || 1).toFixed(2) : '—'}</b></div>
      <div><span>生源</span><b>${current && current.recruit ? '★'.repeat(clamp(Number(current.recruit), 0, 5)) : '—'}</b></div>
    </section>
    <div class="sc-frontgrid">${FRONTS.length ? FRONTS.map(f => frontCard(state, f)).join('') : emptyState('战线数据尚未载入')}</div>
  </div>`;

  mount(root, html, {
    switch(el) {
      const id = el.dataset.id;
      if (id === state.frontId) { toast('已经驻防在该战线', 'info'); return; }
      if (canFreeSwitch) {
        act(actions, 'selectFront', id);
        return;
      }
      confirmDialog({
        title: '切换战线',
        text: '现在不是年初换线窗口。切换将产生转移成本（约 2—4 周、资金与燃料消耗、训练效率下降）。确认切换？',
        okText: '确认切换',
        danger: true
      }).then(ok => {
        if (!ok) return;
        act(actions, 'selectFront', id);
      });
    }
  });
}

/* ============================================================
 * 8. 科技
 * ========================================================== */
function renderTech(root, state, actions) {
  const points = Number(state.research && state.research.points) || 0;
  const dataByNation = (state.tech && state.tech.dataByNation) || {};
  const maxData = Math.max(1, ...NATION_ORDER.map(n => Number(dataByNation[n]) || 0));
  const dataBars = NATION_ORDER.map(n => {
    const v = Number(dataByNation[n]) || 0;
    return `<div class="sc-nationdata">
      <span class="sc-nationname">${esc(nationLabel(n))}</span>
      ${bar(v, maxData, '#58a6ff')}
      <b>${fmt(v)}</b>
    </div>`;
  }).join('');

  const groups = chassisGroups(state);
  const nodeRows = groups.map(g => `<div class="sc-techgroup">
    <h3 class="sc-subhead">${esc(nationLabel(g.nation))} <em class="sc-muted">${g.list.filter(m => mechaUnlocked(state, m)).length}/${g.list.length} 已解锁</em></h3>
    ${g.list.map(m => chassisTechRow(state, m)).join('')}
  </div>`).join('');

  const currentYear = Number(state.year) || 1974;
  const testCandidates = MECHA.filter(m => Number(m.year) <= currentYear && Number(m.gen) >= 2).slice(-6);

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">科技研发</h1>
        <p class="sc-muted">各国按历史进度自动研发；玩家使用某国机体的数据可加速该分支。通用 DATA 也可直接投入加速。</p>
      </div>
      <div class="sc-pagehead-actions">
        <div class="sc-databig"><span>通用 DATA</span><b>${fmt(points)}</b></div>
      </div>
    </header>
    <div class="sc-grid2">
      <section class="sc-card">
        <header class="sc-cardhead"><h2>各国数据积累</h2></header>
        <div class="sc-nationdatas">${dataBars}</div>
      </section>
      <section class="sc-card">
        <header class="sc-cardhead"><h2>测试机</h2><span class="sc-muted">年末 W50 统一配给</span></header>
        ${testCandidates.length ? `<ul class="sc-qlist">${testCandidates.map(m => `<li><span>${esc(m.name)}</span><b>${esc(m.year)} · ${esc(m.gen)} 代</b></li>`).join('')}</ul>` : '<p class="sc-muted">当前年代暂无测试机配额</p>'}
        <p class="sc-muted sc-tip">为对应国家提供优质数据可提高测试机优先分配概率。</p>
      </section>
    </div>
    <section class="sc-card">
      <header class="sc-cardhead"><h2>科技节点</h2><span class="sc-muted">按国家 / 年份排列</span></header>
      <div class="sc-techtree">${nodeRows || emptyState('科技数据尚未载入')}</div>
    </section>
  </div>`;

  mount(root, html, {
    buy(el) {
      confirmDialog({ title: '采购机体', text: '确认采购该机体？将消耗资金与备件。', okText: '采购' }).then(ok => {
        if (!ok) return;
        act(actions, 'buyMecha', el.dataset.id);
      });
    },
    accel(el) { act(actions, 'accelerateTech', el.dataset.id); }
  });
}

/* ============================================================
 * 9. 日志
 * ========================================================== */
function renderLog(root, state, actions) {
  const all = Array.isArray(state.log) ? state.log.slice().reverse() : [];
  const filters = ['all', ...Object.keys(LOG_TYPES)];
  const filter = filters.includes(ui.logFilter) ? ui.logFilter : 'all';
  const list = filter === 'all' ? all : all.filter(item => logTypeKey(item.type) === filter);
  const chips = filters.map(k => {
    const label = k === 'all' ? '全部' : LOG_TYPES[k].label;
    const count = k === 'all' ? all.length : all.filter(item => logTypeKey(item.type) === k).length;
    return `<button type="button" class="sc-chipbtn${filter === k ? ' is-on' : ''}" data-act="filter" data-filter="${k}">${esc(label)}<em>${count}</em></button>`;
  }).join('');

  const html = `
  <div class="sc-page">
    <header class="sc-pagehead">
      <div>
        <h1 class="sc-pagetitle">部队日志</h1>
        <p class="sc-muted">按类型过滤 · 最多保留 300 条 · 最新在上。</p>
      </div>
      <div class="sc-pagehead-actions">${badge(list.length + ' 条记录', 'muted')}</div>
    </header>
    <div class="sc-filterbar">${chips}</div>
    <div class="sc-logbox">
      <ul class="sc-loglist">${list.length ? list.map(logLine).join('') : `<li class="sc-empty">暂无该类日志</li>`}</ul>
    </div>
  </div>`;

  mount(root, html, {
    filter(el) {
      ui.logFilter = el.dataset.filter || 'all';
      renderLog(root, state, actions);
    }
  });
}

/* ============================================================
 * 10. 事件弹窗
 * ========================================================== */
export function showEventById(state, eventId, actions) {
  const ev = MAP.event.get(eventId) || EVENTS.find(e => e && e.id === eventId);
  if (!ev) {
    toast('事件数据缺失：' + eventId, 'warn');
    // 尽量推进队列，避免卡死
    act(actions, 'chooseEvent', eventId, 0);
    return null;
  }
  return openEventModal(state, ev, actions);
}

export function openEventModal(state, event, actions) {
  if (!event) return null;
  const ev = event;
  const meta = [];
  if (ev.type) meta.push(String(ev.type));
  if (ev.minYear || ev.maxYear) meta.push(`${ev.minYear || '?'}—${ev.maxYear || '?'}`);
  if (ev.front) meta.push('战线 ' + ev.front);
  const choices = Array.isArray(ev.choices) && ev.choices.length
    ? ev.choices
    : [{ text: '知道了', desc: '' }];
  const choiceHtml = choices.map((c, i) => `
    <button type="button" class="sc-choice" data-act="choice" data-idx="${i}">
      <span class="sc-choice-key">${esc('ABC'[i] || String(i + 1))}</span>
      <span class="sc-choice-body">
        <b>${esc(c.text || c.label || '选项 ' + (i + 1))}</b>
        ${c.desc ? `<i>${esc(c.desc)}</i>` : ''}
      </span>
    </button>`).join('');

  const body = `
    <div class="sc-event">
      ${meta.length ? `<div class="sc-event-meta">${meta.map(t => tag(t)).join('')}</div>` : ''}
      <p class="sc-event-text">${esc(ev.text || '')}</p>
      <div class="sc-choice-list">${choiceHtml}</div>
    </div>`;
  const overlay = openModal(body, { title: ev.title ? '事件 · ' + ev.title : '事件', wide: true });
  overlay.addEventListener('click', ev2 => {
    const btn = ev2.target && ev2.target.closest ? ev2.target.closest('[data-act="choice"]') : null;
    if (!btn) return;
    ev2.preventDefault();
    const idx = Number(btn.dataset.idx) || 0;
    closeModal();
    act(actions, 'chooseEvent', ev.id, idx);
  });
  return overlay;
}

/* ============================================================
 * 11. 路由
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
 * @param {HTMLElement|string} root 容器（#screen）
 * @param {object} state 唯一事实源
 * @param {object} actions app.js 提供的动作集合
 * @param {string} tab 页面 id（overview/pilots/mecha/formation/base/fronts/tech/log，也接受中文）
 */
export function renderScreen(root, state, actions, tab) {
  let el = root;
  if (typeof el === 'string') el = document.querySelector(el);
  if (!el) return;
  if (!state) {
    el.innerHTML = '<div class="sc-page"><div class="sc-empty">尚无战役数据，请先开始新游戏。</div></div>';
    return;
  }
  const key = normalizeTab(tab);
  const renderer = RENDERERS[key] || renderOverview;
  try {
    renderer(el, state, actions || {});
  } catch (err) {
    console.error('[ui] 页面渲染失败：' + key, err);
    el.innerHTML = `<div class="sc-page"><div class="sc-empty sc-danger">页面渲染失败（${esc(key)}）：${esc(err && err.message ? err.message : err)}</div></div>`;
    return;
  }
}

export default { renderScreen, openPilotDetail, openMechaDetail, openRecruitModal, openEventModal, showEventById };
