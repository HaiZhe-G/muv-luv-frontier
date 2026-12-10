// js/ui/modals.js —— 模态框 / Toast（原生 DOM，无外部依赖）
// 对外接口：openModal(html, opts) / closeModal() / closeAllModals() / toast(text, type) / confirmDialog(opts)
import { escapeHtml } from '../core/util.js';

const modalStack = [];       // { overlay, closable, onClose, prevFocus }
let escBound = false;

function ensureNode(id, cls) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
  }
  if (cls && !el.classList.contains(cls)) el.classList.add(cls);
  return el;
}

/** 保证 #modal-root 存在（index.html 已提供，这里兜底） */
export function modalRoot() { return ensureNode('modal-root', 'sc-modal-root'); }

function toastRoot() {
  const el = ensureNode('toast-root', 'sc-toast-root');
  // style.css 给 #toast-root 设了 z-index:200；模态框遮罩更高，这里保证 Toast 永远在最上层
  try { el.style.zIndex = '2100'; } catch (err) { /* 忽略 */ }
  return el;
}

function onEsc(e) {
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  const top = modalStack[modalStack.length - 1];
  if (!top) return;
  if (!top.closable) return;
  e.preventDefault();
  e.stopPropagation();
  popModal(top.overlay, 'esc');
}

function bindEsc() {
  if (escBound) return;
  escBound = true;
  document.addEventListener('keydown', onEsc, true);
}
function unbindEsc() {
  if (!escBound || modalStack.length) return;
  escBound = false;
  document.removeEventListener('keydown', onEsc, true);
}

function popModal(overlay, reason) {
  const idx = modalStack.findIndex(m => m.overlay === overlay);
  if (idx < 0) return;
  const entry = modalStack.splice(idx, 1)[0];
  if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  try {
    if (typeof entry.onClose === 'function') entry.onClose(reason);
  } catch (err) {
    console.error('[ui] modal onClose 出错', err);
  }
  try {
    if (entry.prevFocus && typeof entry.prevFocus.focus === 'function' && document.contains(entry.prevFocus)) {
      entry.prevFocus.focus();
    }
  } catch (err) { /* 忽略失焦失败 */ }
  unbindEsc();
}

/**
 * 打开模态框。
 * @param {string} html 已经转义好的安全 HTML
 * @param {{
 *   title?:string, wide?:boolean, className?:string, closable?:boolean, footer?:string,
 *   onOk?:Function, onCancel?:Function, okText?:string, cancelText?:string,
 *   danger?:boolean, noFoot?:boolean, onClose?:Function
 * }} opts
 *   给了 onOk/onCancel 且未传 footer / noFoot 时，自动生成"取消 / 确认"页脚按钮。
 *   onOk / onCancel 返回 false（或 Promise<false>）时保持弹窗不关闭。
 * @returns {HTMLElement} 遮罩节点（便于调用方继续 addEventListener）
 */
export function openModal(html, opts = {}) {
  const root = modalRoot();
  const closable = opts.closable !== false;
  const overlay = document.createElement('div');
  overlay.className = 'sc-overlay' + (opts.wide ? ' sc-overlay-wide' : '') +
    (opts.danger ? ' sc-overlay-danger' : '');
  const cls = opts.className ? ' ' + String(opts.className).replace(/["'<>]/g, '') : '';

  let footer = '';
  if (opts.footer) {
    footer = '<footer class="sc-modal-foot">' + opts.footer + '</footer>';
  } else if (!opts.noFoot && (typeof opts.onOk === 'function' || typeof opts.onCancel === 'function')) {
    footer = '<footer class="sc-modal-foot">' +
      '<button type="button" class="sc-btn sc-btn-ghost" data-sc-cancel="1">' +
      escapeHtml(opts.cancelText || '取消') + '</button>' +
      '<button type="button" class="sc-btn ' + (opts.danger ? 'sc-btn-danger' : 'sc-btn-primary') + '" data-sc-ok="1">' +
      escapeHtml(opts.okText || (opts.danger ? '确认' : '确定')) + '</button>' +
      '</footer>';
  }

  overlay.innerHTML =
    '<section class="sc-modal' + cls + '" role="dialog" aria-modal="true" tabindex="-1"' +
    (opts.title ? ' aria-label="' + escapeHtml(opts.title) + '"' : '') + '>' +
    '<header class="sc-modal-head">' +
    '<h3 class="sc-modal-title">' + escapeHtml(opts.title || '') + '</h3>' +
    (closable ? '<button type="button" class="sc-modal-x" data-sc-close="1" aria-label="关闭">✕</button>' : '') +
    '</header>' +
    '<div class="sc-modal-body">' + html + '</div>' +
    footer +
    '</section>';

  // 统一处理页脚按钮：回调可返回 false / Promise<false> 以保持弹窗
  const runFooter = (cb, kind) => {
    let ret;
    try {
      ret = typeof cb === 'function' ? cb() : undefined;
    } catch (err) {
      console.error('[ui] modal ' + kind + ' 回调出错', err);
      return;
    }
    const close = () => popModal(overlay, kind);
    if (ret && typeof ret.then === 'function') {
      ret.then(v => { if (v !== false) close(); }).catch(err => console.error('[ui] modal 回调失败', err));
    } else if (ret !== false) {
      close();
    }
  };

  overlay.addEventListener('click', ev => {
    if (ev.target === overlay) {
      if (closable) popModal(overlay, 'overlay');
      return;
    }
    if (!ev.target || !ev.target.closest) return;
    const okBtn = ev.target.closest('[data-sc-ok]');
    if (okBtn) {
      ev.preventDefault();
      runFooter(opts.onOk, 'ok');
      return;
    }
    const cancelBtn = ev.target.closest('[data-sc-cancel]');
    if (cancelBtn) {
      ev.preventDefault();
      runFooter(opts.onCancel, 'cancel');
      return;
    }
    const closeBtn = ev.target.closest('[data-sc-close],.sc-modal-x');
    if (closeBtn) {
      ev.preventDefault();
      if (closable) popModal(overlay, 'button');
    }
  });

  root.appendChild(overlay);
  modalStack.push({ overlay, closable, onClose: opts.onClose, prevFocus: document.activeElement });
  bindEsc();
  // 焦点放到面板本身（避免关闭按钮出现焦点环），键盘仍可用 Tab 进入内容
  const panel = overlay.querySelector('.sc-modal');
  if (panel && panel.focus) {
    try { panel.focus({ preventScroll: true }); } catch (err) { /* 忽略 */ }
  }
  return overlay;
}

/** 关闭最上层模态框 */
export function closeModal() {
  const top = modalStack[modalStack.length - 1];
  if (top) popModal(top.overlay, 'closeModal');
}

/** 关闭全部模态框（切换页签/重开游戏时用） */
export function closeAllModals() {
  while (modalStack.length) {
    const top = modalStack[modalStack.length - 1];
    popModal(top.overlay, 'closeAll');
  }
}

const TOAST_TYPES = {
  info: 'info', ok: 'ok', success: 'ok', good: 'ok',
  warn: 'warn', warning: 'warn', error: 'error', danger: 'error', battle: 'battle'
};

/**
 * 浮动提示（右下角堆叠，约 2.6 秒自动消失）
 * @param {string} text 纯文本（内部 textContent，天然防 XSS）
 * @param {'info'|'ok'|'warn'|'error'|'battle'} type
 */
export function toast(text, type = 'info') {
  const root = toastRoot();
  const kind = TOAST_TYPES[type] || 'info';
  const el = document.createElement('div');
  el.className = 'sc-toast sc-toast-' + kind;
  el.setAttribute('role', 'status');
  el.textContent = String(text == null ? '' : text);
  root.appendChild(el);
  // 最多同时显示 5 条
  while (root.children.length > 5) root.removeChild(root.firstChild);
  const t = setTimeout(() => {
    el.classList.add('sc-toast-out');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
  }, 2600);
  el.addEventListener('click', () => {
    clearTimeout(t);
    if (el.parentNode) el.parentNode.removeChild(el);
  });
  return el;
}

/**
 * 确认对话框（返回 Promise<boolean>）
 * @param {{title?:string,text?:string,okText?:string,cancelText?:string,danger?:boolean}} opts
 */
export function confirmDialog(opts = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = val => {
      if (done) return;
      done = true;
      closeModal();
      resolve(val);
    };
    const html =
      '<p class="sc-confirm-text">' + escapeHtml(opts.text || '确定执行此操作吗？') + '</p>' +
      '<div class="sc-confirm-actions">' +
      '<button type="button" class="sc-btn sc-btn-ghost" data-confirm-cancel="1">' + escapeHtml(opts.cancelText || '取消') + '</button>' +
      '<button type="button" class="sc-btn ' + (opts.danger ? 'sc-btn-danger' : 'sc-btn-primary') + '" data-confirm-ok="1">' +
      escapeHtml(opts.okText || '确认') + '</button>' +
      '</div>';
    const overlay = openModal(html, {
      title: opts.title || '请确认',
      className: 'sc-modal-confirm',
      onClose: () => finish(false)
    });
    overlay.addEventListener('click', ev => {
      if (!ev.target || !ev.target.closest) return;
      if (ev.target.closest('[data-confirm-ok]')) { ev.preventDefault(); finish(true); }
      else if (ev.target.closest('[data-confirm-cancel]')) { ev.preventDefault(); finish(false); }
    });
  });
}
