// js/ui/tech_tree.js —— 机体科技树（战雷陆战式：国家列 × 世代行、连线、变体折叠）
// 纯字符串渲染 + 可选 DOM 绑定；不 import core/state.js、不碰 screens.js。
// 对外 API：
//   renderTechTree(state, actions)          → HTML 字符串（state 为 string 也无妨，向后兼容）
//   renderTechTree(rootEl, state, actions)  → 渲染到 DOM 并绑定，返回 rootEl
//   bindTechTree(root, state, actions)      → 事件代理：采购 buyMecha / 数据加速 accelerateTech
//   techTreeModel(state)                    → 纯数据模型（测试/截图/其他 UI 复用）
//   chassisTooltipData(id) / chassisTooltipHtml(id) / weaponTooltipData(id) / weaponTooltipHtml(id)
// 折叠：用原生 <details>，变体（baseId 指向的基础机）收在基础卡内；点击基础卡展开/收起变体。
// ─────────────────────────────────────────────────────────────
import { DATA } from '../data/index.js';
import { mechaArt } from '../data/assets.js';
import {
  defaultLoadout, weaponById, weaponTooltipHtml, weaponTooltipData,
  SIZE_LABEL, TYPE_LABEL, CLASS_LABEL
} from '../sim/loadout.js';

const NATIONS = Object.freeze(['US', 'SU', 'JP', 'EU', 'CN']);
const NATION_LABEL = Object.freeze({ US: '美国', SU: '苏联', JP: '日本', EU: '欧盟', CN: '中国', IL: '以色列', UN: '联合国' });
const NATION_MARK = Object.freeze({ US: '★', SU: '☭', JP: '⛩', EU: '✦', CN: '☯', IL: '✡', UN: '◉' });
const GEN_LABEL = Object.freeze({ 1: '一代', 1.5: '一代半', 2: '二代', 2.5: '二代半', 3: '三代' });
const GEN_DESC = Object.freeze({
  1: '1974—1982 · 装甲厚、火力重、机动差',
  1.5: '1979—1988 · 一代深度升级，火控换代',
  2: '1982—1995 · 二代标准，全面跃升',
  2.5: '1991—1999 · 二代深度升级（折叠在二代卡内）',
  3: '1994—2001 · 高机动·高信息化（晚期三代同样折叠）'
});
const VARIANT_LABEL = Object.freeze({ 标准: '标准', 特化: '特化', 改装: '改装' });
const STAT_KEYS = Object.freeze(['ACC', 'PWR', 'MOB', 'RNG', 'SNS', 'ANT']);
const STAT_LABEL = Object.freeze({ ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', ANT: '天线' });
const SLOT_TYPE_SHORT = Object.freeze({
  BALLISTIC: '弹', ENERGY: '能', MISSILE: '弹', MELEE: '刀',
  UTILITY: '辅', ARMOR: '甲', SPECIAL: '特', ANY: '万'
});

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function mechaList() { return (DATA && Array.isArray(DATA.mecha)) ? DATA.mecha.filter(m => m && m.id) : []; }
function baseList() { return mechaList().filter(m => !m.baseId); }
function variantsOfBase(baseId) { return mechaList().filter(m => m && m.baseId === baseId); }
function chassisById(id) { return mechaList().find(m => m && m.id === id) || null; }
function yearOf(state) { return Number((state && state.year) || 1974); }
function nodesOf(state) { return (state && state.tech && state.tech.nodes) || {}; }
function nodeOf(state, id) { return nodesOf(state)[id] || null; }
function progressOf(state, id) {
  const n = nodeOf(state, id);
  if (!n) return 0;
  if (n.unlocked) return 100;
  let cost = Number(n.cost);
  if (!(cost > 0)) cost = 100;
  let p = Number(n.progress) || 0;
  const pct = cost === 100 ? p : (p / cost) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}
function isUnlocked(state, m) {
  const n = nodeOf(state, m.id);
  if (n && n.unlocked) return true;
  return Number(m.year) <= yearOf(state);
}
function nodePct(state, m) {
  const n = nodeOf(state, m.id);
  if (!n) return Math.max(0, Math.min(100, Math.round(((yearOf(state) - (Number(m.year) - 3)) / 3) * 100)));
  return progressOf(state, m.id);
}
function isNear(state, m) {
  return !isUnlocked(state, m) && Number(m.year) <= yearOf(state) + 3;
}
function traitInfo(id) {
  const t = (DATA.traits || []).find(x => x && x.id === id);
  return t ? { id, name: t.name || id, desc: t.desc || '', rarity: t.rarity || '' } : { id, name: id, desc: '', rarity: '' };
}
function statLine(stats) {
  return STAT_KEYS
    .filter(k => Number((stats || {})[k]))
    .map(k => ({ key: k, label: STAT_LABEL[k], value: Number(stats[k]) }));
}
function slotCount(m) { return Array.isArray(m && m.slots) ? m.slots.length : 0; }
function hardpoints(m) {
  return (m && Array.isArray(m.slots) ? m.slots : []).filter(s => ['BALLISTIC', 'ENERGY', 'MISSILE', 'MELEE', 'ANY'].includes(String(s.type).toUpperCase())).length;
}
function statDelta(base, variant) {
  const out = [];
  for (const k of STAT_KEYS) {
    const d = (Number(variant.stats && variant.stats[k]) || 0) - (Number(base.stats && base.stats[k]) || 0);
    if (d) out.push({ key: k, value: d, label: STAT_LABEL[k] });
  }
  return out;
}
function typeKey(t) { return String(t || '').toUpperCase(); }

// ── 纯数据模型 ──
export function techTreeModel(state) {
  const y = yearOf(state);
  const bases = baseList();
  const gens = [...new Set(bases.map(b => Number(b.gen) || 1))].sort((a, b) => a - b);
  const nationRows = NATIONS.map(nation => {
    const rows = gens.map(gen => {
      const nodes = bases
        .filter(b => (b.nation || 'UN') === nation && (Number(b.gen) || 1) === gen)
        .sort((a, b) => (Number(a.year) || 0) - (Number(b.year) || 0))
        .map(baseNode);
      return { gen, label: GEN_LABEL[gen] || (gen + ' 代'), desc: GEN_DESC[gen] || '', nodes };
    });
    const all = bases.filter(b => (b.nation || 'UN') === nation);
    return {
      nation, label: NATION_LABEL[nation] || nation, mark: NATION_MARK[nation] || '◆',
      rows,
      baseCount: all.length,
      unlockedCount: all.filter(b => isUnlocked(state, b)).length,
      variantCount: all.reduce((n, b) => n + variantsOfBase(b.id).length, 0)
    };
  });
  const variants = mechaList().filter(m => m.baseId);
  return {
    year: y,
    gens: gens.map(g => ({ gen: g, label: GEN_LABEL[g] || (g + ' 代'), desc: GEN_DESC[g] || '' })),
    nations: nationRows,
    totals: {
      bases: bases.length,
      variants: variants.length,
      chassis: mechaList().length,
      unlockedBases: bases.filter(b => isUnlocked(state, b)).length,
      unlockedVariants: variants.filter(v => isUnlocked(state, v)).length
    }
  };

  function baseNode(base) {
    const vs = variantsOfBase(base.id);
    return {
      id: base.id,
      name: base.name,
      nation: base.nation,
      gen: Number(base.gen) || 1,
      year: Number(base.year) || 1974,
      hp: base.hp,
      role: base.role || '',
      roleAlt: base.roleAlt || [],
      variantTag: base.variantTag || '标准',
      stats: { ...(base.stats || {}) },
      statLine: statLine(base.stats),
      slots: (base.slots || []).map(s => ({ size: s.size, type: s.type })),
      slotCount: slotCount(base),
      hardpoints: hardpoints(base),
      traits: (base.traits || []).map(traitInfo),
      art: mechaArt(base.id),
      unlocked: isUnlocked(state, base),
      near: isNear(state, base),
      progress: nodePct(state, base),
      yearsLeft: Math.max(0, (Number(base.year) || 1974) - yearOf(state)),
      defaultWeapons: defaultWeaponsOf(base),
      variants: vs.map(v => {
        const vb = {
          id: v.id, name: v.name, nation: v.nation || base.nation,
          gen: Number(v.gen) || base.gen, year: Number(v.year) || base.year,
          hp: v.hp, variantTag: v.variantTag || '改装',
          stats: { ...(v.stats || {}) }, statLine: statLine(v.stats),
          statDelta: statDelta(base, v),
          slots: (v.slots || []).map(s => ({ size: s.size, type: s.type })),
          slotCount: slotCount(v), hardpoints: hardpoints(v),
          traits: (v.traits || []).map(traitInfo),
          unlocked: isUnlocked(state, v),
          near: isNear(state, v),
          progress: nodePct(state, v),
          yearsLeft: Math.max(0, (Number(v.year) || base.year) - yearOf(state)),
          baseId: base.id, baseName: base.name,
          defaultWeapons: defaultWeaponsOf(v)
        };
        vb.slotDelta = vb.slotCount - slotCount(base);
        return vb;
      }),
      variantCount: vs.length
    };
  }

  function defaultWeaponsOf(chassis) {
    const rows = defaultLoadout(chassis);
    return rows.filter(r => r.weaponId).map(r => {
      const w = weaponById(r.weaponId);
      return { slotId: r.slotId, weaponId: r.weaponId, name: w ? w.name : r.weaponId, size: w ? w.size : '', type: w ? w.type : '' };
    });
  }
}

// ── 悬浮窗数据 ──
export function chassisTooltipData(id) {
  const m = chassisById(id);
  if (!m) return null;
  const base = m.baseId ? chassisById(m.baseId) : m;
  const load = defaultLoadout(m);
  return {
    id: m.id,
    name: m.name,
    baseId: m.baseId || null,
    baseName: base ? base.name : m.name,
    variantTag: m.variantTag || '标准',
    nation: m.nation,
    nationLabel: NATION_LABEL[m.nation] || m.nation || '—',
    gen: m.gen,
    genLabel: GEN_LABEL[m.gen] || (m.gen + ' 代'),
    year: m.year,
    hp: m.hp,
    role: m.role || '',
    stats: { ...(m.stats || {}) },
    statLine: statLine(m.stats),
    slots: (m.slots || []).map(s => ({
      size: s.size, type: s.type,
      sizeLabel: SIZE_LABEL[s.size] || s.size,
      typeLabel: TYPE_LABEL[typeKey(s.type)] || s.type
    })),
    traits: (m.traits || []).map(traitInfo),
    defaultWeapons: load.filter(r => r.weaponId).map(r => {
      const w = weaponById(r.weaponId);
      return { ...r, weapon: w, tooltip: w ? weaponTooltipData(w.id) : null };
    }),
    variants: variantsOfBase(m.baseId || m.id).map(v => ({ id: v.id, name: v.name, year: v.year, variantTag: v.variantTag })),
    desc: m.desc || ''
  };
}

export function chassisTooltipHtml(id) {
  const d = chassisTooltipData(id);
  if (!d) return '';
  const stats = d.statLine.map(s => `<span class="tt-tip-stat"><b>${esc(s.label)}</b>${s.value > 0 ? '+' : ''}${esc(s.value)}</span>`).join('');
  const slots = d.slots.map(s => `<i class="tt-slot tt-s-${esc(String(s.size).toLowerCase())} tt-t-${esc(String(s.type).toLowerCase())}">${esc(SLOT_TYPE_SHORT[typeKey(s.type)] || '?')}${esc(s.size)}</i>`).join('');
  const traits = d.traits.length ? `<div class="tt-tip-traits">${d.traits.map(t => `<span title="${esc(t.desc)}">${esc(t.name)}</span>`).join('')}</div>` : '';
  const weapons = d.defaultWeapons.length
    ? `<div class="tt-tip-weapons"><span class="tt-tip-k">标配</span>${d.defaultWeapons.map(x => `<span class="tt-tip-wname">${esc(x.name)}</span>`).join('')}</div>`
    : '';
  return `<div class="tt-tip tt-tip--chassis">
    <div class="tt-tip-head"><b>${esc(d.name)}</b><em>${esc(d.nationLabel)} · ${esc(d.genLabel)} · ${esc(d.year)}</em></div>
    <div class="tt-tip-stats">${stats}<span class="tt-tip-stat"><b>HP</b>${esc(d.hp)}</span><span class="tt-tip-stat"><b>槽位</b>${d.slots.length}</span></div>
    <div class="tt-tip-slots">${slots}</div>
    ${traits}${weapons}
    <p class="tt-tip-desc">${esc(d.desc)}</p>
  </div>`;
}

// ── 片段渲染 ──
function slotChips(m, max = 8) {
  const slots = (m && Array.isArray(m.slots)) ? m.slots : [];
  return slots.slice(0, max).map(s => {
    const tk = typeKey(s.type);
    return `<i class="tt-slot tt-s-${esc(String(s.size).toLowerCase())} tt-t-${esc(tk.toLowerCase())}" title="${esc(SIZE_LABEL[s.size] || s.size)} · ${esc(TYPE_LABEL[tk] || s.type)}">${esc(SLOT_TYPE_SHORT[tk] || '?')}${esc(s.size)}</i>`;
  }).join('');
}
function stateBadge(state, m) {
  if (isUnlocked(state, m)) return '<span class="tt-badge tt-badge--ok">已解锁</span>';
  if (isNear(state, m)) return `<span class="tt-badge tt-badge--near">可加速 ${Math.max(0, Number(m.year) - yearOf(state))} 年</span>`;
  return `<span class="tt-badge tt-badge--lock">${Math.max(0, Number(m.year) - yearOf(state))} 年后</span>`;
}
function progressBar(state, m) {
  if (isUnlocked(state, m)) return '';
  const pct = nodePct(state, m);
  return `<span class="tt-progress"><i style="width:${pct}%"></i><em>${pct}%</em></span>`;
}
function actionButtons(state, m) {
  if (isUnlocked(state, m)) {
    return `<button type="button" class="tt-btn tt-btn--buy" data-act="buy" data-id="${esc(m.id)}">采购</button>`;
  }
  if (isNear(state, m)) {
    return `<button type="button" class="tt-btn tt-btn--accel" data-act="accel" data-id="${esc(m.id)}">DATA 加速</button>`;
  }
  return `<span class="tt-btn tt-btn--lock" aria-disabled="true">未解锁</span>`;
}
function weaponChips(chassis) {
  const rows = defaultLoadout(chassis);
  const items = rows.filter(r => r.weaponId);
  if (!items.length) return '<span class="tt-wchip tt-wchip--empty">无标配</span>';
  return items.map(r => {
    const w = weaponById(r.weaponId);
    if (!w) return '';
    return `<span class="tt-tipwrap tt-wchipwrap">
      <span class="tt-wchip tt-wchip--${esc(String(w.type).toLowerCase())}">${esc(w.name)}</span>
      ${weaponTooltipHtml(w.id)}
    </span>`;
  }).join('');
}
function variantRow(state, base, v) {
  const delta = statDelta(base, v);
  const deltaHtml = delta.length
    ? delta.map(d => `<span class="tt-delta ${d.value > 0 ? 'is-up' : 'is-down'}">${esc(d.label)}${d.value > 0 ? '+' : ''}${esc(d.value)}</span>`).join('')
    : '<span class="tt-delta">同基础属性</span>';
  return `<div class="tt-variant${isUnlocked(state, v) ? ' is-unlocked' : ''}">
    <div class="tt-variant-head">
      ${v.variantTag ? `<span class="tt-tag tt-tag--${esc(v.variantTag)}">${esc(VARIANT_LABEL[v.variantTag] || v.variantTag)}</span>` : ''}
      <span class="tt-variant-name">${esc(v.name)}</span>
      <span class="tt-variant-meta">${esc((NATION_LABEL[v.nation] || v.nation || ''))} · ${esc(GEN_LABEL[v.gen] || (v.gen + ' 代'))} · ${esc(v.year)} · HP ${esc(v.hp)}</span>
      ${stateBadge(state, v)}
      ${progressBar(state, v)}
    </div>
    <div class="tt-variant-body">
      <div class="tt-variant-stats">${deltaHtml}<span class="tt-delta tt-delta--slots">槽 ${esc(v.slotCount)}${v.slotDelta ? '（' + (v.slotDelta > 0 ? '+' : '') + esc(v.slotDelta) + '）' : ''}</span></div>
      <div class="tt-variant-line">
        <div class="tt-variant-slots">${slotChips(v)}</div>
        <div class="tt-variant-weapons">${weaponChips(v)}</div>
        <div class="tt-variant-actions">${actionButtons(state, v)}</div>
      </div>
    </div>
  </div>`;
}
function baseCard(state, base, openBase) {
  const unlocked = isUnlocked(state, base);
  const vs = variantsOfBase(base.id);
  const tip = chassisTooltipHtml(base.id);
  const roleTxt = base.role ? `主适 ${esc(base.role)}` : '—';
  return `<details class="tt-base${unlocked ? ' is-unlocked' : ''}${vs.length ? ' has-variants' : ''}" data-base="${esc(base.id)}"${openBase ? ' open' : ''}>
    <summary class="tt-card">
      <span class="tt-tipwrap tt-card-tipwrap tt-card-artwrap">
        <span class="tt-card-art"><img src="${esc(mechaArt(base.id))}" alt="" loading="lazy"><b class="tt-card-year">${esc(base.year)}</b></span>
        ${tip}
      </span>
      <span class="tt-card-main">
        <span class="tt-card-name">${esc(base.name)}</span>
        <span class="tt-card-meta">${esc(base.gen)} 代 · ${roleTxt}${base.hp ? ' · HP ' + esc(base.hp) : ''}</span>
        <span class="tt-card-slots">${slotChips(base)}<em class="tt-hp">槽 ${slotCount(base)}</em></span>
      </span>
      <span class="tt-card-foot">
        <span class="tt-card-state">${stateBadge(state, base)}${progressBar(state, base)}</span>
        ${vs.length ? `<span class="tt-fold">变体 <b>×${vs.length}</b></span>` : ''}
        <span class="tt-card-action">${actionButtons(state, base)}</span>
      </span>
    </summary>
    ${vs.length ? `<div class="tt-variants">${vs.map(v => variantRow(state, base, v)).join('')}</div>` : ''}
  </details>`;
}

// ── 主渲染 ──
export function renderTechTree(a, b, c) {
  let root = null; let state = a; let actions = b;
  if (a && typeof a === 'object' && a.nodeType === 1 && typeof a.innerHTML === 'string') {
    root = a; state = b; actions = c;
  }
  const html = techTreeHtml(state || {}, actions || {});
  if (root) { root.innerHTML = html; bindTechTree(root, state, actions); return root; }
  return html;
}

export function techTreeHtml(state, actions) {
  const model = techTreeModel(state);
  const year = model.year;
  const canAct = actions && typeof actions === 'object';
  const nationHeads = model.nations.map(n => `<div class="tt-nation" data-nation="${esc(n.nation)}">
      <b class="tt-nation-mark">${esc(n.mark)}</b>
      <span class="tt-nation-name">${esc(n.label)}</span>
      <em>${n.unlockedCount}/${n.baseCount} · 变体 ${n.variantCount}</em>
    </div>`).join('');
  const rows = model.gens.map(g => {
    const cells = model.nations.map(n => {
      const row = n.rows.find(r => r.gen === g.gen);
      const nodes = row ? row.nodes : [];
      const cards = nodes.map(node => {
        const base = chassisById(node.id);
        // 默认只展开初始机 F-4，其余折叠（点击基础卡展开变体）
        const openBase = !!base && base.id === 'F-4' && node.unlocked;
        return base ? baseCard(state, base, openBase) : '';
      }).join('');
      return `<div class="tt-cell" data-gen="${esc(g.gen)}" data-nation="${esc(n.nation)}">${cards || '<span class="tt-empty">—</span>'}</div>`;
    }).join('');
    return `<div class="tt-genlabel" data-gen="${esc(g.gen)}">
        <b>${esc(g.label)}</b><em>${esc(g.desc)}</em>
      </div>${cells}`;
  }).join('');
  const total = model.totals;
  return `<div class="tt-root" data-actions="${canAct ? '1' : '0'}">
    <div class="tt-head">
      <div class="tt-head-main">
        <h2 class="tt-title"><span class="tt-title-jp">機体開発</span>机体科技树</h2>
        <p class="tt-sub">国家列 × 世代行 · 点击基础卡展开变体 · 蓝色为已解锁</p>
      </div>
      <div class="tt-head-stats">
        <span class="tt-stat"><b>${esc(year)}</b><em>当前年份</em></span>
        <span class="tt-stat"><b>${total.unlockedBases}/${total.bases}</b><em>基础机解锁</em></span>
        <span class="tt-stat"><b>${total.unlockedVariants}/${total.variants}</b><em>变体解锁</em></span>
      </div>
      <div class="tt-legend">
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-ballistic">弹M</i>实弹</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-energy">能M</i>能量</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-missile">弹M</i>导弹</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-melee">刀M</i>近战</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-utility">辅M</i>辅助</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-armor">甲M</i>装甲</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-special">特M</i>特殊</span>
        <span class="tt-legend-item"><i class="tt-slot tt-s-m tt-t-any">万M</i>万能</span>
      </div>
    </div>
    <div class="tt-scroll">
      <div class="tt-grid" style="--tt-gens:${model.gens.length}">
        <div class="tt-corner"><span>世代</span><em>国家</em></div>
        ${nationHeads}
        ${rows}
      </div>
    </div>
    <p class="tt-foot">数据加速最多提前 3 年解锁；变体继承基础机科技节点，服役年到达后自动列装。悬浮卡面可查看槽位、属性与标配武装。</p>
  </div>`;
}

// ── DOM 绑定（事件代理）──
// 可重复调用：重新渲染后用新 actions 覆盖旧 actions，避免持有过期闭包。
export function bindTechTree(root, state, actions) {
  if (!root || typeof root.addEventListener !== 'function') return root;
  root.__ttActions = actions || {};
  root.__ttState = state || null;
  root.__ttActionsRef = root.__ttActionsRef || { get: () => root.__ttActions };
  if (root.dataset && root.dataset.ttBound === '1') return root;
  if (root.dataset) root.dataset.ttBound = '1';
  root.addEventListener('click', ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el || !root.contains(el)) return;
    const acts = root.__ttActionsRef.get() || {};
    const id = el.dataset.id;
    const method = el.dataset.act === 'buy' ? 'buyMecha' : el.dataset.act === 'accel' ? 'accelerateTech' : null;
    if (!method || typeof acts[method] !== 'function') return;
    ev.preventDefault();
    ev.stopPropagation();
    try { acts[method](id); } catch (err) { console.error('[tech_tree] action 失败', method, err); }
  });
  return root;
}

export { weaponTooltipData, weaponTooltipHtml };
export default { renderTechTree, bindTechTree, techTreeModel, chassisTooltipData, chassisTooltipHtml, weaponTooltipData, weaponTooltipHtml };
