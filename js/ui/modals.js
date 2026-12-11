// js/ui/modals.js —— 像素风模态框 / 视觉小说式事件弹窗 / Toast
// 对外接口（app.js 依赖）：openModal(html, opts) / closeModal() / closeAllModals() / toast(text, type) / confirmDialog(opts)
// opts 兼容：title / wide / className / closable / footer / noFoot / onOk / onCancel / okText / cancelText / danger / onClose
// 新增（可选）：vn / scene / portrait（事件类内容自动变成“左立绘 + 右对话框”的视觉小说样式）
import { escapeHtml } from '../core/util.js';
import { ART, scene, portraitPath } from '../data/assets.js';

const modalStack = [];       // { overlay, closable, onClose, prevFocus }
let escBound = false;

const VN_SCENES = ['battle1', 'tactical', 'hangar', 'base', 'warrior', 'hive'];
const PORTRAIT_KEYS = [...ART.portraits.F, ...ART.portraits.M];

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str == null ? '' : str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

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

/** 保证 #modal-root 存在 */
export function modalRoot() { return ensureNode('modal-root', 'sc-modal-root'); }

function toastRoot() {
  const el = ensureNode('toast-root', 'sc-toast-root');
  try { el.style.zIndex = '2200'; } catch (err) { /* 忽略 */ }
  return el;
}

function onEsc(e) {
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  const top = modalStack[modalStack.length - 1];
  if (!top || !top.closable) return;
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
  } catch (err) { console.error('[ui] modal onClose 出错', err); }
  try {
    if (entry.prevFocus && document.contains(entry.prevFocus) && entry.prevFocus.focus) entry.prevFocus.focus();
  } catch (err) { /* 忽略 */ }
  unbindEsc();
}

function buildVN(title, opts) {
  const h = hashStr(opts.scene || title || '事件');
  const sceneName = VN_SCENES[h % VN_SCENES.length];
  const bg = opts.scene ? scene(String(opts.scene)) : scene(sceneName);
  const portrait = opts.portrait || portraitPath(PORTRAIT_KEYS[(h >>> 3) % PORTRAIT_KEYS.length]);
  const sceneLabel = String(opts.scene || sceneName).toUpperCase();
  return '<div class="ei-vn-modal">' +
    '<div class="ei-vn-stage" style="background-image:url(\'' + escapeHtml(bg) + '\')">' +
    '<span class="ei-vn-scenelabel">' + escapeHtml(sceneLabel) + '</span>' +
    '<img class="ei-vn-char" src="' + escapeHtml(portrait) + '" alt="">' +
    '</div>' +
    '<div class="ei-vn-dialog"></div>' +
    '</div>';
}

/**
 * 打开像素风模态框。
 * @param {string} html 安全 HTML
 * @param {object} opts 见文件头
 * @returns {HTMLElement} 遮罩节点
 */
export function openModal(html, opts = {}) {
  const root = modalRoot();
  const closable = opts.closable !== false;
  const bodyHtml = String(html == null ? '' : html);
  const isVN = opts.vn || (!opts.noVN && /class="event-text"/.test(bodyHtml));
  const overlay = document.createElement('div');
  overlay.className = 'sc-overlay' + (opts.wide || isVN ? ' sc-overlay--wide' : '');
  const extra = opts.className ? ' ' + String(opts.className).replace(/["'<>]/g, '') : '';
  const modalClass = 'sc-modal' + (isVN ? ' sc-modal--vn' : '') + extra;

  let footer = '';
  if (opts.footer) {
    footer = '<footer class="sc-modal-foot">' + opts.footer + '</footer>';
  } else if (!opts.noFoot && (typeof opts.onOk === 'function' || typeof opts.onCancel === 'function')) {
    footer = '<footer class="sc-modal-foot">' +
      '<button type="button" class="btn btn-ghost" data-sc-cancel="1">' + escapeHtml(opts.cancelText || '取消') + '</button>' +
      '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-sc-ok="1">' +
      escapeHtml(opts.okText || (opts.danger ? '确认' : '确定')) + '</button>' +
      '</footer>';
  }

  overlay.innerHTML =
    '<section class="' + modalClass + '" role="dialog" aria-modal="true" tabindex="-1"' +
    (opts.title ? ' aria-label="' + escapeHtml(opts.title) + '"' : '') + '>' +
    '<header class="sc-modal-head">' +
    '<h3 class="sc-modal-title">' + escapeHtml(opts.title || '') + '</h3>' +
    (closable ? '<button type="button" class="sc-modal-x" data-sc-close="1" aria-label="关闭">✕</button>' : '') +
    '</header>' +
    (isVN
      ? buildVN(opts.title, opts) + '<div class="sc-modal-foot sc-modal-foot--vn"><button type="button" class="btn btn-sm btn-ghost" data-sc-close="1">关闭</button></div>'
      : '<div class="sc-modal-body">' + bodyHtml + '</div>' + footer) +
    '</section>';

  if (isVN) {
    const dlg = overlay.querySelector('.ei-vn-dialog');
    if (dlg) dlg.innerHTML = bodyHtml;
    const foot = overlay.querySelector('.sc-modal-foot--vn');
    if (foot && opts.noFoot) foot.style.display = 'none';
  }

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
    if (okBtn) { ev.preventDefault(); runFooter(opts.onOk, 'ok'); return; }
    const cancelBtn = ev.target.closest('[data-sc-cancel]');
    if (cancelBtn) { ev.preventDefault(); runFooter(opts.onCancel, 'cancel'); return; }
    const closeBtn = ev.target.closest('[data-sc-close],.sc-modal-x');
    if (closeBtn) { ev.preventDefault(); if (closable) popModal(overlay, 'button'); }
  });

  root.appendChild(overlay);
  modalStack.push({ overlay, closable, onClose: opts.onClose, prevFocus: document.activeElement });
  bindEsc();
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

/** 关闭全部模态框 */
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

/** 像素风浮动提示 */
export function toast(text, type = 'info') {
  const root = toastRoot();
  const kind = TOAST_TYPES[type] || 'info';
  const el = document.createElement('div');
  el.className = 'sc-toast sc-toast--' + kind;
  el.setAttribute('role', 'status');
  el.textContent = String(text == null ? '' : text);
  root.appendChild(el);
  while (root.children.length > 5) root.removeChild(root.firstChild);
  const t = setTimeout(() => {
    el.classList.add('sc-toast--out');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 200);
  }, 2600);
  el.addEventListener('click', () => {
    clearTimeout(t);
    el.style.opacity = '0';
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 180);
  });
  return el;
}

/** 像素风确认框（Promise<boolean>） */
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
      '<button type="button" class="btn btn-ghost" data-confirm-cancel="1">' + escapeHtml(opts.cancelText || '取消') + '</button>' +
      '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-confirm-ok="1">' +
      escapeHtml(opts.okText || '确认') + '</button>' +
      '</div>';
    const overlay = openModal(html, {
      title: opts.title || '请确认',
      noVN: true,
      className: 'sc-modal--confirm',
      onClose: () => finish(false)
    });
    overlay.addEventListener('click', ev => {
      if (!ev.target || !ev.target.closest) return;
      if (ev.target.closest('[data-confirm-ok]')) { ev.preventDefault(); finish(true); }
      else if (ev.target.closest('[data-confirm-cancel]')) { ev.preventDefault(); finish(false); }
    });
  });
}
