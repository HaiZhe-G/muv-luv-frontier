// 周训练盘 UI 模块（纯渲染，不修改 screens.js；由 Lead/ui-dev 接入概况页/基地页）
//
// 导出：
//   renderBoard(state, actions)            返回训练盘 HTML 字符串（像素卡牌/格子风格）
//   bindBoard(root, state, actions)        在 root 上事件委托绑定（选格 / 队伍训练重点）
//   mountBoard(root, state, actions)       innerHTML + bindBoard 一次完成
//   renderBoardFacilityPanel(state)        基地页“本周训练盘加成/解锁”区块 HTML
//   renderBoardMini(state)                 概况页侧栏用的紧凑摘要 HTML
//
// actions 兼容 app.js 的 actions 对象：使用 actions.rerender / actions.toast；
// 若 Lead 提供 actions.selectBoardTile(id) / actions.setBoardTeamFocus(list) 则优先走它们，
// 否则模块内直接调用 board.selectTile / training_cards.setTeamFocus 并触发 rerender。
import { escapeHtml as esc } from '../core/util.js';
import {
  boardSummary, selectTile, describeEffects,
  ensureBoard, ensureTeamFocus, setTeamFocus, TEAM_FOCUS_MAX
} from '../sim/board.js';

const STAT_LABEL = { ACC: '精度', PWR: '火力', MOB: '机动', RNG: '射程', SNS: '索敌', CMD: '指挥', EXE: '执行' };
const QUALITY_CLASS = { white: 'white', blue: 'blue', purple: 'purple', gold: 'gold' };
const SOURCE_ICON = { 设施: '▣', 队伍重点: '★', 事件: '❗' };

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);

function qualityClass(id) { return QUALITY_CLASS[id] || 'white'; }
function sourceIcon(src) {
  if (!src) return '▣';
  for (const k of Object.keys(SOURCE_ICON)) if (String(src).includes(k)) return SOURCE_ICON[k];
  return '▣';
}

// ---------- 小部件 ----------
function focusChips(summary) {
  const focus = summary.teamFocus || [];
  return Object.keys(STAT_LABEL).map(k => {
    const on = focus.includes(k);
    const full = focus.length >= TEAM_FOCUS_MAX && !on;
    return `<button type="button" class="bd-fchip${on ? ' is-on' : ''}${full ? ' is-full' : ''}"
      data-bd-focus="${k}" title="队伍训练重点：${STAT_LABEL[k]}（1—3 项）"
      aria-pressed="${on ? 'true' : 'false'}">${STAT_LABEL[k]}</button>`;
  }).join('');
}

function tileHtml(tile, canSelect) {
  const q = qualityClass(tile.quality);
  const lines = (tile.effectLines || []).slice(0, 4).map(l => `<span class="bd-tile-eff">${esc(l)}</span>`).join('');
  const disabled = !canSelect;
  return `<button type="button" class="bd-tile bd-tile--${q}${tile.selected ? ' is-selected' : ''}${disabled ? ' is-locked' : ''}"
    data-bd-tile="${esc(tile.id)}"${disabled ? ' aria-disabled="true"' : ''}>
    <span class="bd-tile-top">
      <span class="bd-tile-icon" aria-hidden="true">${esc(tile.icon || '·')}</span>
      <span class="bd-q bd-q--${q}">${esc(tile.qualityLabel || '白')}</span>
    </span>
    <span class="bd-tile-type">${esc(tile.typeName || '')} · ${esc(tile.facilityName || '')}</span>
    <b class="bd-tile-title">${esc(tile.title || '')}</b>
    <span class="bd-tile-desc">${esc(tile.desc || '')}</span>
    <span class="bd-tile-effects">${lines || '<span class="bd-tile-eff bd-tile-eff--none">—</span>'}</span>
    <span class="bd-tile-foot">
      <em>${tile.card && tile.card.count ? '抽训练卡' : '立即生效'}</em>
      <b>${tile.selected ? '已选择' : (disabled ? '——' : '选择')}</b>
    </span>
  </button>`;
}

function cardHtml(card) {
  const q = qualityClass(card.quality);
  const total = Math.max(1, num(card.durationWeeks));
  const left = Math.max(0, num(card.remainingWeeks));
  const played = Math.max(0, total - left);
  const pips = Array.from({ length: total }, (_, i) => `<i class="${i < played ? 'is-done' : ''}"></i>`).join('');
  const lines = describeEffects(card.weekly || {}).slice(0, 4);
  return `<div class="bd-card bd-card--${q}">
    <div class="bd-card-head">
      <span class="bd-card-src" title="来源">${sourceIcon(card.source)} ${esc(card.source || '设施')}</span>
      <span class="bd-q bd-q--${q}">${esc(card.qualityLabel || '白')}</span>
    </div>
    <b class="bd-card-name">${esc(card.name || '训练卡')}</b>
    <div class="bd-card-pips" title="剩余 ${left}/${total} 周">${pips}</div>
    <div class="bd-card-eff">${lines.map(l => `<span>${esc(l)}</span>`).join('') || '<span>—</span>'}</div>
    <div class="bd-card-foot"><span>剩余 ${left} 周</span>${(card.focus || []).map(f => `<em>${esc(STAT_LABEL[f] || f)}</em>`).join('')}</div>
  </div>`;
}

function facilityStrip(summary) {
  const notes = (summary.facility && summary.facility.notes) || [];
  if (!notes.length) return '';
  const rows = notes.map(n => `<span class="bd-fac" title="${esc(n.text)}">
    <b>${esc(n.label)}</b><em>Lv${n.level}</em><span>${esc(n.text)}</span></span>`).join('');
  return `<div class="bd-facstrip"><div class="bd-sechead">基地设施 → 本周训练盘</div><div class="bd-faclist">${rows}</div></div>`;
}

function historyHtml(summary) {
  const list = summary.history || [];
  if (!list.length) return '';
  const rows = list.map(h => `<li class="bd-hist bd-hist--${qualityClass(h.quality)}">
    <span class="bd-hist-date">W${String(h.week).padStart(2, '0')}</span>
    <b>${esc(h.title || '未选择')}</b>
    <em>${h.auto ? '自动' : '手动'}</em>
  </li>`).join('');
  return `<div class="bd-history"><div class="bd-sechead">最近结算</div><ul class="bd-histlist">${rows}</ul></div>`;
}

// ============================================================
// 主渲染
// ============================================================
export function renderBoard(state, actions = {}) {
  const summary = boardSummary(state);
  if (!summary) return '<div class="bd-board bd-board--empty">训练盘尚未生成。</div>';
  const canSelect = !!summary.canSelect;
  const tiles = summary.tiles.map(t => tileHtml(t, canSelect)).join('');
  const cards = summary.cards.length
    ? summary.cards.map(cardHtml).join('')
    : '<div class="bd-card bd-card--empty">暂无训练卡。选择「专项特训 / 模拟器特训 / 战术研习 / 联合演习」等格子可抽取训练卡。</div>';
  const focus = summary.teamFocus || [];
  const selectedText = summary.selectedTile ? `本周已选择：${esc(summary.selectedTile.title)}` : '本周尚未选择训练格';
  return `<section class="bd-board" aria-label="周训练盘">
    <header class="bd-head">
      <div class="bd-head-main">
        <span class="bd-kicker">WEEKLY TRAINING BOARD</span>
        <h2 class="bd-title">周训练盘</h2>
        <span class="bd-date">${esc(summary.date || '')}</span>
      </div>
      <div class="bd-head-stats">
        <span class="bd-chip">本周 ${summary.tiles.length} 格</span>
        <span class="bd-chip">训练卡 ${summary.cardCount}/${summary.maxCards}</span>
        <span class="bd-chip bd-chip--wide">重点 ${focus.join(' / ') || '未设置'}</span>
      </div>
    </header>
    <div class="bd-status${canSelect ? '' : ' is-locked'}">${canSelect ? '选择 1 格：效果立即生效或抽取训练卡；推进一周时若未选择会自动执行普通训练格。' : selectedText + '，推进一周后生成新盘。'}</div>
    <div class="bd-focusbar">
      <span class="bd-focus-label">队伍训练重点<em>（1—${TEAM_FOCUS_MAX} 项，影响卡池与品质）</em></span>
      <div class="bd-focus-chips">${focusChips(summary)}</div>
    </div>
    <div class="bd-grid" role="list">${tiles}</div>
    <div class="bd-cards">
      <div class="bd-sechead">训练计划卡 <em>${summary.cardCount}/${summary.maxCards}</em></div>
      <div class="bd-cardlist">${cards}</div>
    </div>
    ${facilityStrip(summary)}
    ${historyHtml(summary)}
  </section>`;
}

// ============================================================
// 事件绑定（事件委托，root.innerHTML 重绘后依然有效）
// ============================================================
const BOUND = new WeakSet();

export function bindBoard(root, state, actions = {}) {
  if (!root || typeof root.addEventListener !== 'function') return () => {};
  if (BOUND.has(root)) return () => {};
  BOUND.add(root);

  const rerender = () => {
    if (typeof actions.rerender === 'function') { actions.rerender(); return; }
    if (typeof actions.onRerender === 'function') { actions.onRerender(); return; }
    root.innerHTML = renderBoard(state, actions);
  };
  const toast = (text, type) => { try { if (typeof actions.toast === 'function') actions.toast(text, type); } catch (e) { /* ignore */ } };

  const handler = (ev) => {
    const target = ev.target && ev.target.closest ? ev.target : null;
    if (!target) return;
    const tileEl = target.closest('[data-bd-tile]');
    if (tileEl) {
      ev.preventDefault();
      const id = tileEl.getAttribute('data-bd-tile');
      if (typeof actions.selectBoardTile === 'function') { actions.selectBoardTile(id); return; }
      const res = selectTile(state, id);
      if (!res.ok) { toast(res.reason || '无法选择该训练格', 'warn'); return; }
      const gained = (res.applied || []).slice(0, 3).join('；');
      toast(`已选择「${res.tile.title}」${gained ? '：' + gained : ''}`, 'success');
      rerender();
      return;
    }
    const focusEl = target.closest('[data-bd-focus]');
    if (focusEl) {
      ev.preventDefault();
      const stat = focusEl.getAttribute('data-bd-focus');
      const current = ensureTeamFocus(state).slice();
      let next;
      if (current.includes(stat)) {
        if (current.length <= 1) { toast('训练重点至少保留 1 项', 'warn'); return; }
        next = current.filter(k => k !== stat);
      } else {
        if (current.length >= TEAM_FOCUS_MAX) { toast(`训练重点最多 ${TEAM_FOCUS_MAX} 项`, 'warn'); return; }
        next = [...current, stat];
      }
      if (typeof actions.setBoardTeamFocus === 'function') { actions.setBoardTeamFocus(next); return; }
      setTeamFocus(state, next);
      toast(`队伍训练重点：${next.join(' / ')}`, 'info');
      rerender();
    }
  };

  root.addEventListener('click', handler);
  return () => root.removeEventListener('click', handler);
}

export function mountBoard(root, state, actions = {}) {
  if (!root) return () => {};
  ensureBoard(state);
  root.innerHTML = renderBoard(state, actions);
  return bindBoard(root, state, actions);
}

// ============================================================
// 基地页 / 概况页附加区块
// ============================================================

// 基地页：本周训练盘加成/解锁（每项设施一行，含升级后解锁提示）
export function renderBoardFacilityPanel(state) {
  const summary = boardSummary(state);
  if (!summary) return '';
  const spec = summary.spec || {};
  const rows = Object.values((summary.facility && summary.facility.facilities) || {}).map(f => {
    const next = f.nextNames && f.nextNames.length ? `Lv${f.level + 1} 解锁 ${f.nextNames.join(' / ')}` : '已全解锁';
    return `<div class="bd-frow bd-frow--${esc(f.key)}">
      <span class="bd-frow-name">${esc(f.label)}</span>
      <span class="bd-frow-lv">Lv${f.level}</span>
      <span class="bd-frow-unlocked">${f.unlockedNames.length ? esc(f.unlockedNames.join(' / ')) : '—'}</span>
      <span class="bd-frow-next">${esc(next)}</span>
      <span class="bd-frow-q" title="该设施对训练盘品质的加成">品质 +${(Number(f.qualityShift) || 0).toFixed(2)}</span>
    </div>`;
  }).join('');
  return `<div class="bd-fpanel">
    <div class="bd-sechead">本周训练盘加成 / 解锁 <em>${spec.tileCount || 6} 格 · 同时 ${spec.maxCards || 2} 张训练卡</em></div>
    <div class="bd-frows">${rows}</div>
    <p class="bd-fnote">设施升级会提高对应格子的品质偏移并解锁新格子类型；当前队伍训练重点：${esc((summary.teamFocus || []).join(' / ') || '未设置')}。</p>
  </div>`;
}

// 概况页侧栏：紧凑摘要（格数/已选/训练卡/重点）
export function renderBoardMini(state) {
  const summary = boardSummary(state);
  if (!summary) return '';
  const selected = summary.selectedTile;
  const cards = (summary.cards || []).map(c => `<li><b>${esc(c.name)}</b><em>${esc(c.qualityLabel)} · 剩 ${c.remainingWeeks} 周</em></li>`).join('');
  return `<div class="bd-mini">
    <div class="bd-mini-head"><b>周训练盘</b><span>${esc(summary.date || '')}</span></div>
    <div class="bd-mini-row"><span>本周格子</span><b>${summary.tiles.length} 格</b></div>
    <div class="bd-mini-row"><span>已选</span><b>${selected ? esc(selected.title) : '未选择'}</b></div>
    <div class="bd-mini-row"><span>训练卡</span><b>${summary.cardCount}/${summary.maxCards}</b></div>
    ${cards ? `<ul class="bd-mini-cards">${cards}</ul>` : ''}
  </div>`;
}

export const BOARD_VIEW_EXPORTS = Object.freeze(['renderBoard', 'bindBoard', 'mountBoard', 'renderBoardFacilityPanel', 'renderBoardMini']);
