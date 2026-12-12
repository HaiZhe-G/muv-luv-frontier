// js/ui/trait_tip.js —— 人物 / 机体特性悬浮窗
// 用法（Lead 接线）：
//   1) 在 index.html 引入 css/trait_tip.css
//   2) 在 app.js / screens.js 渲染完成后调用：attachTraitTips(root)
//      - root 可以是 #screen（推荐，事件委托在稳定节点上）
//      - 会自动给 screens.js 里 .ei-trait 标签补 data-trait-id 再挂 hover
//   3) 也可自行写标签：<span data-trait-id="T-001" data-trait-kind="pilot">…</span>
//      或调用 traitTipAttrs(id, kind) 生成属性串。
// 纯逻辑部分（traitTooltipHtml）不依赖 DOM，可在 Node 测试中直接调用。
import { traits, traitById } from '../data/traits.js';
import { escapeHtml as esc } from '../core/util.js';

export const TRAIT_TIP_ATTR = 'data-trait-id';
export const TRAIT_TIP_KIND_ATTR = 'data-trait-kind';

const RARITY_META = {
  普通: { label: '普通', cls: 'trait-tip-r1', rank: 1 },
  稀有: { label: '稀有', cls: 'trait-tip-r3', rank: 3 },
  金: { label: '金', cls: 'trait-tip-r4', rank: 4 },
  传说: { label: '传说', cls: 'trait-tip-r5', rank: 5 },
  负面: { label: '负面', cls: 'trait-tip-rneg', rank: 0 },
  common: { label: '普通', cls: 'trait-tip-r1', rank: 1 },
  uncommon: { label: '优良', cls: 'trait-tip-r2', rank: 2 },
  rare: { label: '稀有', cls: 'trait-tip-r3', rank: 3 },
  epic: { label: '史诗', cls: 'trait-tip-r4', rank: 4 },
  legendary: { label: '传说', cls: 'trait-tip-r5', rank: 5 },
  negative: { label: '负面', cls: 'trait-tip-rneg', rank: 0 }
};

const KIND_META = {
  pilot: { label: '人物特性', cls: 'trait-tip--pilot', icon: '👤' },
  mecha: { label: '机体特性', cls: 'trait-tip--mecha', icon: '🤖' }
};

const STAT_LABEL = {
  ACC: '攻击精度', PWR: '火力', MOB: '机动', RNG: '射程',
  SNS: '索敌', CMD: '指挥力', EXE: '执行力', ANT: '通讯天线'
};
const RES_LABEL = {
  CR: '资金', SUP: '物资', GE: 'G 元素', FUEL: '燃料',
  PART: '备件', DATA: '数据', REP: '声望', POL: '政治资本'
};

/**
 * 数据缺失时的兜底映射：机体特性 ID 若尚未收录进 traits.js，
 * 用可读占位（仍可 hover，避免界面出现“未知特性”裸 ID）。
 * 当前 mecha.js 全部 26 个 MT-xx 引用均已在 traits.js 收录（含本次补全的 MT-12）；
 * 本表留作后续机体变体新增 ID 时的显式接线点（未收录的 ID 会走下方通用占位）。
 */
const MECHA_TRAIT_FALLBACK = Object.freeze({
  // 例：'MT-01': { name: '试作机框架', rarity: '稀有', score: 50, desc: '…' }
});

const NAME_TO_TRAIT = new Map();
for (const t of traits) if (!NAME_TO_TRAIT.has(t.name)) NAME_TO_TRAIT.set(t.name, t);

function rarityMeta(r) {
  return RARITY_META[r] || RARITY_META[String(r).toLowerCase()] || RARITY_META['普通'];
}

function kindMeta(kind) {
  return KIND_META[kind] || KIND_META.pilot;
}

function kindOfId(id) {
  return String(id || '').startsWith('MT-') ? 'mecha' : 'pilot';
}

/**
 * 取特性展示数据（含数据缺失兜底）。
 * @returns {{id:string,name:string,rarity:string,rarityLabel:string,rarityCls:string,
 *   score:number,tag:string,desc:string,effects:Array,kind:string,known:boolean}}
 */
export function getTraitInfo(id, kind) {
  const key = id == null ? '' : String(id);
  let raw = traitById(key);
  if (!raw && MECHA_TRAIT_FALLBACK[key]) {
    raw = { id: key, rarity: '稀有', tag: '机体', score: 50, effects: [], ...MECHA_TRAIT_FALLBACK[key] };
  }
  const fallbackKind = kindOfId(key);
  const k = kind || (raw && raw.tag === '机体' ? 'mecha' : fallbackKind);
  const rm = rarityMeta(raw && raw.rarity);
  if (!raw) {
    return {
      id: key,
      name: `未收录特性 ${key || '???'}`,
      rarity: '普通',
      rarityLabel: rm.label,
      rarityCls: rm.cls,
      score: 0,
      tag: kindMeta(k).label,
      desc: `该${kindMeta(k).label}尚未收录详细档案（数据缺失）。`,
      effects: [],
      kind: k,
      known: false
    };
  }
  return {
    id: key,
    name: raw.name || key,
    rarity: raw.rarity || '普通',
    rarityLabel: rm.label,
    rarityCls: rm.cls,
    score: Math.max(0, Math.min(100, Math.round(Number(raw.score) || 0))),
    tag: raw.tag || '',
    desc: raw.desc || '',
    effects: Array.isArray(raw.effects) ? raw.effects : [],
    kind: k,
    known: true
  };
}

function signed(v) { const n = Number(v) || 0; return (n > 0 ? '+' : '') + n; }

function formatEffect(e) {
  if (!e || typeof e !== 'object') return null;
  const v = Number(e.value) || 0;
  switch (e.type) {
    case 'stat':
      return { text: `${STAT_LABEL[e.stat] || e.stat} ${signed(v)}`, tone: v >= 0 ? 'up' : 'down' };
    case 'res':
      return { text: `${RES_LABEL[e.key] || e.key} ${signed(v)}`, tone: v >= 0 ? 'up' : 'down' };
    case 'stress':
      return { text: `压力 ${signed(v)}`, tone: v <= 0 ? 'up' : 'down' };
    case 'fatigue':
      return { text: `疲劳 ${signed(v)}`, tone: v <= 0 ? 'up' : 'down' };
    case 'repair':
      return { text: `修复量 ${signed(v)}`, tone: v >= 0 ? 'up' : 'down' };
    case 'data':
      return { text: `数据 ${signed(v)}`, tone: v >= 0 ? 'up' : 'down' };
    case 'injury':
      return { text: `伤病 ${signed(v)}`, tone: v <= 0 ? 'up' : 'down' };
    case 'trait': {
      const t = traitById(e.id);
      return { text: `附加特性：${t ? t.name : e.id}`, tone: t && t.rarity === '负面' ? 'down' : 'up' };
    }
    case 'flag':
      return { text: `标记：${e.key || ''}${e.value != null ? ' ' + signed(e.value) : ''}`, tone: 'neutral' };
    default:
      return { text: `${e.type || '效果'}${e.value != null ? ' ' + signed(v) : ''}`, tone: 'neutral' };
  }
}

function effectsHtml(effects) {
  const list = (Array.isArray(effects) ? effects : []).map(formatEffect).filter(Boolean);
  if (!list.length) return '<div class="trait-tip-effects"><span class="trait-tip-effect trait-tip-effect--neutral">无直接数值修正</span></div>';
  return `<div class="trait-tip-effects">${list.map(f =>
    `<span class="trait-tip-effect trait-tip-effect--${f.tone}">${esc(f.text)}</span>`).join('')}</div>`;
}

function scoreBar(score) {
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  return `<span class="trait-tip-scorebar" aria-hidden="true"><i style="width:${pct}%"></i></span>`;
}

/**
 * 生成特性悬浮窗 HTML（含名称 / 稀有度 / 评分 / 效果 / 描述）。
 * @param {string} id 特性 ID，如 T-001 / MT-32
 * @param {'pilot'|'mecha'} [kind] 默认按 ID 推断（MT- 开头为机体）
 * @returns {string} HTML 字符串
 */
export function traitTooltipHtml(id, kind) {
  const info = getTraitInfo(id, kind);
  const km = kindMeta(info.kind);
  const tagHtml = info.tag && info.tag !== km.label
    ? `<span class="trait-tip-tag">${esc(info.tag)}</span>` : '';
  return `<div class="trait-tip-card ${km.cls} ${info.known ? '' : 'trait-tip-card--missing'}" data-tip-id="${esc(info.id)}">
  <div class="trait-tip-head">
    <span class="trait-tip-kind">${km.icon} ${esc(km.label)}</span>
    <span class="trait-tip-rarity ${info.rarityCls}">${esc(info.rarityLabel)}</span>
  </div>
  <div class="trait-tip-name">${esc(info.name)}</div>
  <div class="trait-tip-meta">${tagHtml}<span class="trait-tip-score"><b>${info.score}</b><em>/100 特性评分</em></span></div>
  ${scoreBar(info.score)}
  ${effectsHtml(info.effects)}
  <div class="trait-tip-desc">${esc(info.desc)}</div>
</div>`;
}

/** 生成可直接写进标签的属性串：traitTipAttrs('T-001','pilot') → 'data-trait-id="T-001" data-trait-kind="pilot"' */
export function traitTipAttrs(id, kind) {
  const info = getTraitInfo(id, kind);
  return `${TRAIT_TIP_ATTR}="${esc(info.id)}" ${TRAIT_TIP_KIND_ATTR}="${esc(info.kind)}"`;
}

/**
 * 给 screens.js 现有的 .ei-trait 标签补 data-trait-id / data-trait-kind（按名称匹配）。
 * screens.js 不需要改动；渲染后调用一次即可。
 * @returns {number} 补全的标签数量
 */
export function enhanceTraitChips(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  let nodes;
  try { nodes = root.querySelectorAll(`.ei-trait:not([${TRAIT_TIP_ATTR}])`); } catch (err) { return 0; }
  let count = 0;
  for (const el of nodes) {
    if (el.classList && el.classList.contains('ei-trait--dim')) continue;
    let name = String(el.textContent || '').trim();
    if (!name) continue;
    // 详情页标签里带 <em>稀有度</em>，去掉后再匹配名称
    const em = el.querySelector && el.querySelector('em');
    if (em && em.textContent) name = name.replace(String(em.textContent).trim(), '').trim();
    const trait = NAME_TO_TRAIT.get(name);
    if (!trait) continue;
    const mechaCtx = !!(el.closest && (el.closest('.ei-traits9--mecha') || el.closest('.ei-detail--mecha')));
    const kind = (trait.tag === '机体' || mechaCtx) ? 'mecha' : 'pilot';
    el.setAttribute(TRAIT_TIP_ATTR, trait.id);
    el.setAttribute(TRAIT_TIP_KIND_ATTR, kind);
    count++;
  }
  return count;
}

const rootCleanup = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

function readKind(el, id) {
  const k = el.getAttribute && el.getAttribute(TRAIT_TIP_KIND_ATTR);
  if (k === 'pilot' || k === 'mecha') return k;
  if (el.closest && (el.closest('.ei-traits9--mecha') || el.closest('.ei-detail--mecha'))) return 'mecha';
  return kindOfId(id);
}

/**
 * 在 root 上挂载特性悬浮窗（事件委托，可重复调用）。
 * 若 root 已有实例则只补全标签并返回原清理函数。
 * @param {Element} root 建议传 #screen（稳定节点）
 * @param {{enhance?:boolean}} [opts]
 * @returns {Function|null} cleanup 函数（移除监听 / 节点）
 */
export function attachTraitTips(root, opts = {}) {
  if (!root || typeof document === 'undefined' || typeof root.addEventListener !== 'function') return null;
  if (opts.enhance !== false) enhanceTraitChips(root);
  if (rootCleanup && rootCleanup.has(root)) return rootCleanup.get(root);

  const tip = document.createElement('div');
  tip.className = 'trait-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);

  let currentEl = null;

  function findTarget(node) {
    if (!node || typeof node.closest !== 'function') return null;
    const el = node.closest(`[${TRAIT_TIP_ATTR}]`);
    if (!el || tip.contains(el)) return null;
    return el;
  }

  function place(el) {
    if (typeof el.getBoundingClientRect !== 'function') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const margin = 10;
    tip.style.left = '0px';
    tip.style.top = '0px';
    const tw = tip.offsetWidth || 280;
    const th = tip.offsetHeight || 160;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(8, Math.min(left, vw - tw - 8));
    let top = rect.bottom + margin;
    if (top + th > vh - 8) top = rect.top - th - margin;
    if (top < 8) top = 8;
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }

  function show(el) {
    const id = el.getAttribute(TRAIT_TIP_ATTR);
    if (!id) return;
    currentEl = el;
    tip.innerHTML = traitTooltipHtml(id, readKind(el, id));
    tip.hidden = false;
    place(el);
  }

  function hide() {
    currentEl = null;
    tip.hidden = true;
  }

  function onOver(ev) {
    const el = findTarget(ev.target);
    if (!el) return;
    if (el !== currentEl) show(el);
  }
  function onOut(ev) {
    const el = findTarget(ev.target);
    if (el && el === currentEl) hide();
  }
  function onFocusIn(ev) {
    const el = findTarget(ev.target);
    if (el) show(el);
  }
  function onFocusOut() { hide(); }
  function onScroll() { hide(); }

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', onOut);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);
  document.addEventListener('scroll', onScroll, true);

  // screens.js / modals.js 每次重渲染都是整块 innerHTML 替换：
  // 用 MutationObserver 自动补 data-trait-id，接入方无需在每次渲染后重复调用。
  let observer = null;
  if (opts.observe !== false && typeof MutationObserver !== 'undefined' && typeof root.querySelectorAll === 'function') {
    try {
      observer = new MutationObserver(() => enhanceTraitChips(root));
      observer.observe(root, { childList: true, subtree: true });
    } catch (e) { observer = null; }
  }

  const cleanup = () => {
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('pointerout', onOut);
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', hide);
    if (observer) { try { observer.disconnect(); } catch (e) { /* 忽略 */ } }
    tip.remove();
    if (rootCleanup) rootCleanup.delete(root);
  };
  window.addEventListener('resize', hide);
  if (rootCleanup) rootCleanup.set(root, cleanup);
  return cleanup;
}

/** 移除 root 上的特性悬浮窗（一般不用手动调用） */
export function detachTraitTips(root) {
  if (!root || !rootCleanup) return false;
  const cleanup = rootCleanup.get(root);
  if (!cleanup) return false;
  cleanup();
  return true;
}
