/* Shared UI helpers: theme, toasts, modals, escaping, icons */
(function () {
  const UI = {};
  const THEME_KEY = 'nc_theme';

  UI.getTheme = () => localStorage.getItem(THEME_KEY) ||
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  UI.applyTheme = (t) => {
    document.documentElement.dataset.theme = t;
    localStorage.setItem(THEME_KEY, t);
  };
  UI.toggleTheme = () => UI.applyTheme(UI.getTheme() === 'dark' ? 'light' : 'dark');
  UI.applyTheme(UI.getTheme());

  // Wire every #theme-btn present on the page
  document.querySelectorAll('#theme-btn').forEach(btn =>
    btn.addEventListener('click', UI.toggleTheme));

  UI.esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  UI.timeAgo = (iso) => {
    const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 604800) return Math.floor(s / 86400) + 'd ago';
    return new Date(iso).toLocaleDateString();
  };

  UI.toast = (msg, type = '') => {
    const root = document.getElementById('toast-root');
    if (!root) { alert(msg); return; }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  };

  UI.confirm = (title, message) => new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-t">
      <h3 id="m-t"></h3><p></p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-a="cancel">Cancel</button>
        <button class="btn btn-danger" data-a="ok">Confirm</button>
      </div></div>`;
    back.querySelector('h3').textContent = title;
    back.querySelector('p').textContent = message;
    const done = (v) => { back.remove(); resolve(v); };
    back.querySelector('[data-a="ok"]').onclick = () => done(true);
    back.querySelector('[data-a="cancel"]').onclick = () => done(false);
    back.addEventListener('click', e => { if (e.target === back) done(false); });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { done(false); document.removeEventListener('keydown', esc); }
    });
    root.appendChild(back);
    back.querySelector('[data-a="ok"]').focus();
  });

  UI.modal = (title, bodyHTML) => {
    const root = document.getElementById('modal-root');
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <h3></h3><div class="modal-body"></div>
      <div class="modal-actions"><button class="btn btn-primary" data-close>Close</button></div></div>`;
    back.querySelector('h3').textContent = title;
    back.querySelector('.modal-body').innerHTML = bodyHTML;
    const close = () => back.remove();
    back.querySelector('[data-close]').onclick = close;
    back.addEventListener('click', e => { if (e.target === back) close(); });
    root.appendChild(back);
    return { el: back, close };
  };

  UI.emptyState = (icon, title, text) => `
    <div class="empty"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${icon}</svg>
    <p><strong>${UI.esc(title)}</strong><br>${UI.esc(text)}</p></div>`;

  UI.spinner = () => '<div class="skeleton" aria-hidden="true"></div>';

  UI.avatar = (url, name, size = 40) => {
    const initial = (name || '?').trim().charAt(0).toUpperCase();
    const src = url || '';
    return `<img class="avatar" src="${UI.esc(src)}" alt="" width="${size}" height="${size}"
      onerror="this.style.display='none'" data-initial="${UI.esc(initial)}"
      style="width:${size}px;height:${size}px;${src ? '' : `background:var(--primary);color:#fff;display:grid;place-items:center;font-weight:700;content:'x'`}">${src ? '' : ''}`;
  };

  // Fallback avatar with initial letter (used everywhere)
  UI.av = (user, size = 40) => {
    const initial = (user && user.name ? user.name : '?').charAt(0).toUpperCase();
    if (user && user.avatar) {
      return `<img class="avatar" src="${UI.esc(user.avatar)}" alt="${UI.esc(user.name)}" width="${size}" height="${size}"
        onerror="this.replaceWith(document.createTextNode('${UI.esc(initial)}'))" style="width:${size}px;height:${size}px">`;
    }
    return `<span class="avatar" aria-hidden="true" style="width:${size}px;height:${size}px;display:inline-grid;place-items:center;background:var(--primary);color:#fff;font-weight:700;font-size:${Math.round(size * .45)}px">${UI.esc(initial)}</span>`;
  };

  UI.qs = (sel, el = document) => el.querySelector(sel);
  UI.qsa = (sel, el = document) => [...el.querySelectorAll(sel)];

  window.UI = UI;
})();