import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import {
  SUPABASE_URL,
  SUPABASE_KEY,
  PHOTO_BUCKET,
  CAT_COLORS,
  CAT_ICONS,
  CONDITIONS,
  KINDS,
  REASONS,
} from './config.js';
import { svgIcon, catIconSvg } from './icons.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const SORTS = [
  { id: 'name', label: 'Nume' },
  { id: 'recent', label: 'Recente' },
  { id: 'quantity', label: 'Cantitate' },
  { id: 'code', label: 'Cod' },
];

// ── State ─────────────────────────────────────────────────────────────────────

const state = {
  user: null,
  authTab: 'login', // 'login' | 'register' | 'reset'
  authBusy: false,
  authError: '',
  authMessage: '',
  showPassword: false,

  theme: localStorage.getItem('zbor-web-theme') === 'dark' ? 'dark' : 'light',
  route: 'home', // 'home' | 'inventory' | 'loans' | 'activity' | 'catalog'
  loading: true,
  loadError: '',

  categories: [],
  locations: [],
  items: [],
  loans: [],
  movements: [],

  // Filters
  invSearch: '',
  invFilter: 'all', // 'all' | 'low' | 'on_loan' | 'consumables' | 'broken' | 'archived'
  invCategory: '',
  invLocation: '',
  invSort: 'name', // 'name' | 'recent' | 'quantity' | 'code'
  loansTab: 'active', // 'active' | 'overdue' | 'returned'
  loansSearch: '',

  modal: null, // { type, ... }
  modalBusy: false,
  modalError: '',
  showPastLoans: false,
  zoomPhotoUrl: '',
  deepLinkHandled: false,
};

document.documentElement.dataset.theme = state.theme;

// ── Helpers ───────────────────────────────────────────────────────────────────

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function displayName(user = state.user) {
  if (!user) return '';
  const m = user.user_metadata || {};
  return m.username || m.full_name || m.name || (user.email ? user.email.split('@')[0] : 'Voluntar');
}

function avatarUrl(user = state.user) {
  const m = user?.user_metadata || {};
  return m.avatar_url || m.picture || '';
}

function fmtQty(n) {
  const num = Number(n ?? 0);
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
}

function fmtQtyUnit(n, unit) {
  const u = (unit || '').trim();
  return `${fmtQty(n)}${!u || u === 'buc' ? '' : ` ${u}`}`;
}

function fmtMoney(n) {
  const num = Number(n ?? 0);
  if (!num) return '0 lei';
  return `${new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 }).format(num)} lei`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
}

function monthDay(iso) {
  if (!iso) return { month: '—', day: '—' };
  const d = new Date(iso);
  const mon = d.toLocaleDateString('ro-RO', { month: 'short' }).replace('.', '');
  return {
    month: mon.charAt(0).toUpperCase() + mon.slice(1),
    day: String(d.getDate()),
  };
}

function dayGroupLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Azi';
  if (d.toDateString() === yest.toDateString()) return 'Ieri';
  return d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' });
}

function mapAuthError(err) {
  const msg = err?.message || String(err || '');
  if (/Invalid login credentials/i.test(msg)) return 'Email sau parolă incorectă.';
  if (/User already registered/i.test(msg)) return 'Există deja un cont cu acest email.';
  if (/Email not confirmed/i.test(msg)) return 'Confirmă mai întâi adresa de email din inbox.';
  if (/Password should be at least/i.test(msg)) return 'Parola trebuie să aibă cel puțin 6 caractere.';
  if (/rate limit|429/i.test(msg)) return 'Prea multe încercări. Așteaptă puțin și încearcă din nou.';
  return msg || 'A apărut o eroare.';
}

function toast(message, isError = false) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  let stack = root.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    root.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
    if (!stack.children.length) stack.remove();
  }, 3400);
}

function catColors(colorKey) {
  const c = CAT_COLORS[colorKey] || CAT_COLORS.grey;
  return state.theme === 'dark'
    ? { bg: c.darkBg, text: c.darkText }
    : { bg: c.bg, text: c.text };
}

function makeQrSvg(code) {
  if (typeof window.qrcode !== 'function') return '';
  const qr = window.qrcode(0, 'M');
  qr.addData(`zbor://item/${code}`);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// ── Reusable Phone Building Blocks (InventoryComponents.kt) ──────────────────

function zborLogo(size = 'md') {
  return `<div class="zbor-logo-circle zbor-logo-${size}" aria-hidden="true"><span>zbor</span></div>`;
}

function softPill(label, fg, bg, { icon = '', small = false, extraCls = '' } = {}) {
  return `<span class="soft-pill ${small ? 'soft-pill-sm' : ''} ${extraCls}" style="color:${fg};background:${bg}">
    ${icon ? svgIcon(icon, small ? 11 : 13) : ''}
    <span>${esc(label)}</span>
  </span>`;
}

function categoryPill(cat, { small = false, extraCls = '' } = {}) {
  if (!cat) {
    return softPill('Fără categorie', 'var(--text-muted)', 'rgba(110,115,119,0.12)', { small, extraCls });
  }
  const c = catColors(cat.color);
  return `<span class="soft-pill ${small ? 'soft-pill-sm' : ''} ${extraCls}" style="color:${c.text};background:${c.bg}">
    ${catIconSvg(cat.icon, small ? 11 : 13)}
    <span>${esc(cat.name)}</span>
  </span>`;
}

function iconTile(iconName, fg, bg, size = 42, isCategory = false) {
  const iconSize = Math.round(size * 0.52);
  const svg = isCategory ? catIconSvg(iconName, iconSize) : svgIcon(iconName, iconSize);
  return `<div class="icon-tile icon-tile-${size}" style="color:${fg};background:${bg}">${svg}</div>`;
}

function itemThumb(item, cat, small48 = false) {
  const cls = `item-thumb ${small48 ? 'item-thumb-48' : ''}`;
  if (item.photo_url) {
    return `<div class="${cls}" style="background:var(--surface-alt)"><img src="${esc(item.photo_url)}" alt="${esc(item.name)}" loading="lazy" /></div>`;
  }
  const c = catColors(cat?.color);
  return `<div class="${cls}" style="color:${c.text};background:${c.bg}">${catIconSvg(cat?.icon, small48 ? 22 : 26)}</div>`;
}

function emptyState(iconName, title, sub, actionHtml = '') {
  return `
    <div class="zbor-card empty-state">
      ${iconTile(iconName, 'var(--primary)', 'var(--primary-soft)', 56)}
      <div class="empty-title">${esc(title)}</div>
      ${sub ? `<div class="empty-sub">${esc(sub)}</div>` : ''}
      ${actionHtml}
    </div>
  `;
}

// ── Derived Snapshot (matching InventoryModels.kt) ────────────────────────────

function derived() {
  const now = Date.now();
  const catById = new Map(state.categories.map((c) => [c.id, c]));
  const locById = new Map(state.locations.map((l) => [l.id, l]));
  const itemById = new Map(state.items.map((i) => [i.id, i]));

  const onLoanMap = new Map();
  for (const loan of state.loans) {
    if (!loan.returned_at) {
      onLoanMap.set(loan.item_id, (onLoanMap.get(loan.item_id) || 0) + Number(loan.quantity || 0));
    }
  }
  const onLoan = (itemId) => onLoanMap.get(itemId) || 0;
  const available = (item) => Math.max(0, Number(item.quantity || 0) - onLoan(item.id));
  const isOverdue = (loan) => !loan.returned_at && loan.due_at && new Date(loan.due_at).getTime() < now;
  const isLow = (item) =>
    !item.archived &&
    Number(item.quantity) > 0 &&
    item.min_quantity != null &&
    Number(item.quantity) <= Number(item.min_quantity);
  const isOut = (item) =>
    !item.archived &&
    Number(item.quantity) <= 0 &&
    (!item.snoozed_until || new Date(item.snoozed_until).getTime() < now);

  const activeItems = state.items.filter((i) => !i.archived);
  const outOfStock = activeItems.filter(isOut);
  const lowStock = activeItems.filter(isLow);
  const activeLoans = state.loans.filter((l) => !l.returned_at);
  const overdueLoans = activeLoans.filter(isOverdue);
  const returnedLoans = state.loans.filter((l) => !!l.returned_at);
  const totalValue = activeItems.reduce(
    (sum, i) => sum + Number(i.quantity || 0) * Number(i.value_ron || 0),
    0,
  );
  const totalUnits = activeItems.reduce((sum, i) => sum + Number(i.quantity || 0), 0);

  return {
    catById,
    locById,
    itemById,
    onLoan,
    available,
    isOverdue,
    isLow,
    isOut,
    activeItems,
    outOfStock,
    lowStock,
    activeLoans,
    overdueLoans,
    returnedLoans,
    totalValue,
    totalUnits,
  };
}

// ── Supabase Data Loading & Writes ────────────────────────────────────────────

async function loadAll(showSpinner = false) {
  if (showSpinner) {
    state.loading = true;
    render();
  }
  try {
    const [cats, locs, items, loans, moves] = await Promise.all([
      supabase.from('zbor_inv_categories').select('*').order('sort').order('name'),
      supabase.from('zbor_inv_locations').select('*').order('name'),
      supabase.from('zbor_inv_items').select('*').order('name'),
      supabase.from('zbor_inv_loans').select('*').order('out_at', { ascending: false }).limit(500),
      supabase.from('zbor_inv_movements').select('*').order('created_at', { ascending: false }).limit(500),
    ]);
    for (const r of [cats, locs, items, loans, moves]) {
      if (r.error) throw r.error;
    }
    state.categories = cats.data || [];
    state.locations = locs.data || [];
    state.items = items.data || [];
    state.loans = loans.data || [];
    state.movements = moves.data || [];
    state.loadError = '';

    if (!state.deepLinkHandled) {
      state.deepLinkHandled = true;
      const params = new URLSearchParams(window.location.search);
      const codeParam = params.get('item');
      const idParam = params.get('id');
      const match = idParam
        ? state.items.find((i) => i.id === idParam)
        : codeParam
          ? state.items.find((i) => i.code.toLowerCase() === codeParam.trim().toLowerCase())
          : null;
      if (match) {
        state.modal = { type: 'item_detail', itemId: match.id };
      }
    }
  } catch (err) {
    state.loadError = err?.message || 'Nu am putut încărca inventarul.';
  } finally {
    state.loading = false;
    render();
  }
}

async function compressImage(file) {
  const MAX_SIDE = 1280;
  const bitmap = await createImageBitmap(file);
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > MAX_SIDE ? MAX_SIDE / longest : 1;
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Nu am putut procesa imaginea.'))),
      'image/jpeg',
      0.82,
    );
  });
}

async function uploadPhoto(file) {
  const blob = await compressImage(file);
  const path = `items/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: true,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

async function addMovement(itemId, delta, reason, note) {
  if (!delta) return;
  if (delta > 0) {
    await supabase.from('zbor_inv_items').update({ snoozed_until: null }).eq('id', itemId);
  }
  const { error } = await supabase.from('zbor_inv_movements').insert({
    item_id: itemId,
    delta,
    reason,
    note: note?.trim() || null,
    user_id: state.user?.id || null,
    user_name: displayName(),
  });
  if (error) throw error;
}

async function exportCsv() {
  const snap = derived();
  const headers = [
    'Cod', 'Nume', 'Tip', 'Categorie', 'Locație', 'Cantitate', 'Unitate',
    'Împrumutate', 'Disponibile', 'Stoc minim', 'Stare', 'Valoare (RON)', 'Serie', 'Arhivat',
  ];
  const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [headers.map(csvCell).join(',')];
  for (const item of state.items) {
    const cat = snap.catById.get(item.category_id)?.name || '';
    const loc = snap.locById.get(item.location_id)?.name || '';
    const cond = CONDITIONS[item.condition]?.label || item.condition;
    const kind = KINDS[item.kind] || item.kind;
    rows.push(
      [
        item.code,
        item.name,
        kind,
        cat,
        loc,
        fmtQty(item.quantity),
        item.unit,
        fmtQty(snap.onLoan(item.id)),
        fmtQty(snap.available(item)),
        item.min_quantity ?? '',
        cond,
        item.value_ron ?? '',
        item.serial ?? '',
        item.archived ? 'Da' : 'Nu',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `zbor-inventar-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast('CSV exportat.');
}

function printQrLabels(items) {
  const list = items.filter((i) => !i.archived);
  if (!list.length) {
    toast('Nu există obiecte active pentru printare.', true);
    return;
  }
  const printRoot = document.getElementById('print-root');
  printRoot.innerHTML = `
    <div class="print-grid">
      ${list
        .map(
          (i) => `
        <div class="print-label">
          ${makeQrSvg(i.code)}
          <div class="print-code">${esc(i.code)}</div>
          <div class="print-name">${esc(i.name)}</div>
          <div class="print-hub">Zbor Hub Politehnica</div>
        </div>`,
        )
        .join('')}
    </div>
  `;
  setTimeout(() => window.print(), 80);
}

function downloadQrPng(item) {
  const svgStr = makeQrSvg(item.code);
  if (!svgStr) return;
  const img = new Image();
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 580;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 50, 36, 380, 380);
    ctx.fillStyle = '#141416';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.code, 240, 464);
    ctx.font = '600 22px sans-serif';
    ctx.fillText(item.name.slice(0, 30), 240, 504);
    ctx.fillStyle = '#6E7377';
    ctx.font = '18px sans-serif';
    ctx.fillText('Zbor Hub Politehnica', 240, 540);
    URL.revokeObjectURL(url);
    const link = document.createElement('a');
    link.download = `${item.code}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };
  img.src = url;
}

// ── Rendering ─────────────────────────────────────────────────────────────────

function render() {
  const app = document.getElementById('app');
  if (!state.user) {
    app.innerHTML = renderAuth();
    bindAuthEvents();
    renderModal();
    return;
  }

  const snap = derived();
  const attentionCount = snap.outOfStock.length + snap.overdueLoans.length;

  const navItems = [
    { id: 'home',      label: 'Acasă',       icon: 'home',      badge: attentionCount || 0, dot: attentionCount > 0 },
    { id: 'inventory', label: 'Inventar',    icon: 'inventory', badge: 0 },
    { id: 'loans',     label: 'Împrumuturi', icon: 'loans',     badge: snap.activeLoans.length || 0 },
    { id: 'activity',  label: 'Activitate',  icon: 'activity',  badge: 0 },
    { id: 'catalog',   label: 'Catalog',     icon: 'catalog',   badge: 0 },
  ];

  const activeIdx = Math.max(0, navItems.findIndex((n) => n.id === state.route));
  const av = avatarUrl();
  const uname = displayName();

  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand-row">
          ${zborLogo('sm')}
          <div>
            <div class="brand-title">Zbor Hub</div>
            <div class="brand-sub">Inventar Politehnica</div>
          </div>
        </div>
        <nav class="nav-list">
          ${navItems
            .map(
              (n) => `
            <button class="nav-btn ${state.route === n.id ? 'active' : ''}" data-route="${n.id}">
              ${svgIcon(n.icon, 20)}
              <span>${n.label}</span>
              ${n.badge ? `<span class="nav-badge ${n.id === 'loans' ? 'nav-badge-blue' : ''}">${n.badge}</span>` : ''}
            </button>`,
            )
            .join('')}
        </nav>
        <div class="sidebar-footer">
          <div class="user-chip">
            <div class="avatar">${av ? `<img src="${esc(av)}" alt="" />` : esc(uname.slice(0, 1).toUpperCase())}</div>
            <div class="user-meta">
              <div class="user-name">${esc(uname)}</div>
              <div class="user-email">${esc(state.user.email || '')}</div>
            </div>
          </div>
          <div class="sidebar-actions">
            <button class="z-pill-btn z-pill-outline z-pill-btn-sm" id="btn-theme" style="flex:1">
              ${svgIcon(state.theme === 'dark' ? 'sun' : 'moon', 15)}
              <span>${state.theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button class="z-pill-btn z-pill-soft-coral z-pill-btn-sm" id="btn-logout">
              ${svgIcon('logout', 15)}
              <span>Ieși</span>
            </button>
          </div>
        </div>
      </aside>

      <div class="main-wrap">
        <main class="main-container">
          ${state.loadError ? `<div class="form-error">${esc(state.loadError)} <button class="z-pill-btn z-pill-outline z-pill-btn-sm" id="btn-retry-load" style="margin-left:8px">Reîncearcă</button></div>` : ''}
          ${
            state.loading
              ? `<div class="zbor-card empty-state"><div class="zbor-logo-circle zbor-logo-md"><span>zbor</span></div><div class="empty-sub">Se încarcă inventarul din Supabase…</div></div>`
              : renderRoute(snap)
          }
        </main>
      </div>

      ${
        state.route === 'inventory'
          ? `<button class="fab-add" id="fab-main" aria-label="Adaugă obiect">${svgIcon('add', 26)}</button>`
          : state.route === 'loans'
            ? `<button class="fab-add" id="fab-main" aria-label="Împrumută">${svgIcon('loans', 24)}</button>`
            : ''
      }

      <nav class="floating-dock" aria-label="Navigare principală">
        <div class="dock-track" style="--active-idx:${activeIdx}">
          <div class="dock-indicator" aria-hidden="true"></div>
          ${navItems
            .map(
              (n) => `
            <button class="dock-btn ${state.route === n.id ? 'active' : ''}" data-route="${n.id}">
              ${svgIcon(n.icon, 21)}
              ${n.dot ? '<span class="dock-dot" aria-hidden="true"></span>' : ''}
              <span>${n.label}</span>
            </button>`,
            )
            .join('')}
        </div>
      </nav>
    </div>
  `;

  bindShellEvents();
  bindRouteEvents(snap);
  renderModal();
}

function renderAuth() {
  const isReg = state.authTab === 'register';
  const isReset = state.authTab === 'reset';
  const title = isReset ? 'Resetare parolă' : isReg ? 'Creează cont' : 'Intră în cont';
  return `
    <div class="auth-page">
      <div class="auth-stamp">
        ${zborLogo('lg')}
        <div class="auth-stamp-sub">Zbor Hub Politehnica</div>
      </div>

      <div class="auth-card">
        <div class="auth-header">
          <h1>${title}</h1>
          <div class="auth-rule"></div>
          <p>Inventarul hub-ului, sincronizat cu aplicația de pe telefon.</p>
        </div>

        ${
          isReset
            ? ''
            : `
          <div class="segmented">
            <button type="button" class="${!isReg ? 'active' : ''}" data-auth-tab="login">Autentificare</button>
            <button type="button" class="${isReg ? 'active' : ''}" data-auth-tab="register">Creează cont</button>
          </div>`
        }

        ${state.authError ? `<div class="form-error">${esc(state.authError)}</div>` : ''}
        ${state.authMessage ? `<div class="form-success">${esc(state.authMessage)}</div>` : ''}

        <form id="auth-form">
          ${
            isReg
              ? `
            <div class="field">
              <label>Nume / poreclă</label>
              <div class="field-icon-wrap">
                <span class="field-icon-left">${svgIcon('user', 18)}</span>
                <input class="input" name="username" required placeholder="ex. Andrei" autocomplete="name" />
              </div>
            </div>`
              : ''
          }
          <div class="field">
            <label>Email</label>
            <div class="field-icon-wrap">
              <span class="field-icon-left">${svgIcon('mail', 18)}</span>
              <input class="input" type="email" name="email" required placeholder="nume@email.com" autocomplete="email" />
            </div>
          </div>
          ${
            isReset
              ? ''
              : `
            <div class="field">
              <label>Parolă</label>
              <div class="field-icon-wrap has-toggle">
                <span class="field-icon-left">${svgIcon('lock', 18)}</span>
                <input class="input" id="auth-password-input" type="${state.showPassword ? 'text' : 'password'}" name="password" required minlength="6" placeholder="Minim 6 caractere" autocomplete="${isReg ? 'new-password' : 'current-password'}" />
                <button type="button" class="field-toggle-btn" id="btn-toggle-pw" aria-label="Arată sau ascunde parola">
                  ${svgIcon(state.showPassword ? 'eyeOff' : 'eye', 18)}
                </button>
              </div>
            </div>`
          }
          <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" style="margin-top:6px" ${state.authBusy ? 'disabled' : ''}>
            ${
              state.authBusy
                ? 'Se procesează…'
                : isReset
                  ? 'Trimite link de resetare'
                  : isReg
                    ? 'Creează cont'
                    : 'Intră în cont'
            }
          </button>
        </form>

        ${
          isReset
            ? `<button class="z-pill-btn z-pill-outline z-pill-btn-block" style="margin-top:12px" data-auth-tab="login">${svgIcon('arrowBack', 16)}<span>Înapoi la autentificare</span></button>`
            : `
          <div class="divider-text">sau continuă cu</div>
          <button class="btn-google" id="btn-google" type="button" ${state.authBusy ? 'disabled' : ''}>
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.4 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.1c1-2.9 3.7-4.9 6.8-4.9z"/></svg>
            <span>Continuă cu Google</span>
          </button>
          <div class="text-link-row">
            <button type="button" class="text-link" data-auth-tab="reset">Ai uitat parola?</button>
          </div>`
        }
      </div>
    </div>
  `;
}

function renderRoute(snap) {
  if (state.route === 'home') return renderHome(snap);
  if (state.route === 'inventory') return renderInventory(snap);
  if (state.route === 'loans') return renderLoans(snap);
  if (state.route === 'activity') return renderActivity(snap);
  return renderCatalog(snap);
}

// ── Acasă (InventoryHomeScreen.kt) ────────────────────────────────────────────

function renderHome(snap) {
  const uname = displayName();
  const recent = [...snap.activeItems]
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    .slice(0, 10);

  return `
    <div class="screen-header-row">
      <h1 class="greeting-title">Hei, ${esc(uname)} 👋</h1>
      <div class="header-actions">
        <button class="round-action round-action-ghost" id="btn-theme-mobile" aria-label="Schimbă tema">
          ${svgIcon(state.theme === 'dark' ? 'sun' : 'moon', 20)}
        </button>
        <button class="round-action" id="btn-print-all" title="Printează etichete QR" aria-label="Printează etichete QR">
          ${svgIcon('qr', 21)}
        </button>
      </div>
    </div>

    <div class="zbor-card hub-card">
      <div class="hub-card-left">
        ${zborLogo('md')}
        <div>
          <div class="hub-eyebrow-label">Hub-ul meu</div>
          <div class="hub-name">Zbor Hub Politehnica</div>
        </div>
      </div>
      <div class="header-actions desktop-only">
        <button class="z-pill-btn z-pill-outline z-pill-btn-sm" id="btn-export-home">
          ${svgIcon('download', 15)}<span>Export CSV</span>
        </button>
      </div>
    </div>

    <div class="stats-grid">
      <button class="zbor-card card-clickable stat-tile" data-go-inv="all">
        ${iconTile('inventory', 'var(--primary)', 'var(--primary-soft)', 34)}
        <div class="stat-value">${snap.activeItems.length}</div>
        <div class="eyebrow">Obiecte</div>
      </button>
      <button class="zbor-card card-clickable stat-tile" data-go-route="loans">
        ${iconTile('loans', 'var(--amber)', 'var(--amber-soft)', 34)}
        <div class="stat-value">${snap.activeLoans.length}</div>
        <div class="eyebrow">Împrumutate</div>
      </button>
      <button class="zbor-card card-clickable stat-tile" data-go-inv="low">
        ${iconTile('warning', 'var(--alert)', 'var(--alert-soft)', 34)}
        <div class="stat-value">${snap.lowStock.length + snap.outOfStock.length}</div>
        <div class="eyebrow">Stoc mic</div>
      </button>
      <div class="zbor-card stat-tile">
        ${iconTile('payments', 'var(--green)', 'var(--green-soft)', 34)}
        <div class="stat-value">${esc(fmtMoney(snap.totalValue))}</div>
        <div class="eyebrow">Valoare</div>
      </div>
    </div>

    <div class="quick-actions-row">
      <button class="z-pill-btn z-pill-filled" id="btn-add-home">
        ${svgIcon('add', 18)}<span>Adaugă obiect</span>
      </button>
      <button class="z-pill-btn z-pill-soft" id="btn-lend-home">
        ${svgIcon('loans', 18)}<span>Împrumută</span>
      </button>
    </div>

    ${
      snap.outOfStock.length
        ? `
      <div class="section-row">
        <h2 class="section-row-title">Epuizate · ${snap.outOfStock.length}</h2>
      </div>
      <div class="stack">
        ${snap.outOfStock
          .map((item) => {
            const cat = snap.catById.get(item.category_id);
            const loc = snap.locById.get(item.location_id);
            return `
              <div class="zbor-card out-stock-card">
                <div class="out-stock-top" data-open-item="${item.id}">
                  ${itemThumb(item, cat, true)}
                  <div class="attention-body">
                    <div class="row-title">${esc(item.name)}</div>
                    <div class="row-sub">${esc([item.code, loc?.name].filter(Boolean).join(' · '))}</div>
                  </div>
                  ${softPill('Epuizat', 'var(--alert)', 'var(--alert-soft)', { small: true })}
                </div>
                <div class="out-stock-actions">
                  <button class="z-pill-btn z-pill-filled z-pill-btn-sm" data-refill="${item.id}">
                    ${svgIcon('cartAdd', 15)}<span>Reumple</span>
                  </button>
                  <button class="z-pill-btn z-pill-soft z-pill-btn-sm" data-snooze="${item.id}">
                    ${svgIcon('snooze', 15)}<span>Amână</span>
                  </button>
                  <button class="z-pill-btn z-pill-soft-coral z-pill-btn-sm" data-archive="${item.id}">
                    ${svgIcon('trash', 15)}<span>Șterge</span>
                  </button>
                </div>
              </div>`;
          })
          .join('')}
      </div>`
        : ''
    }

    <div class="section-row">
      <h2 class="section-row-title">Necesită atenție</h2>
    </div>
    ${
      snap.overdueLoans.length + snap.lowStock.length + snap.outOfStock.length === 0
        ? `
      <div class="zbor-card attention-row">
        ${iconTile('checkCircle', 'var(--green)', 'var(--green-soft)', 42)}
        <div class="attention-body">
          <div class="row-title">Totul e în ordine</div>
          <div class="row-sub">Niciun împrumut întârziat și niciun stoc sub limită.</div>
        </div>
      </div>`
        : `<div class="stack">
            ${snap.overdueLoans
              .slice(0, 4)
              .map((loan) => {
                const item = snap.itemById.get(loan.item_id);
                return `
                  <div class="zbor-card card-clickable attention-row" data-open-item="${loan.item_id}">
                    ${iconTile('eventBusy', 'var(--alert)', 'var(--alert-soft)', 38)}
                    <div class="attention-body">
                      <div class="row-title">${esc(item?.name || 'Obiect')}</div>
                      <div class="row-sub">${esc(loan.borrower_name)} · termen depășit ${esc(fmtDate(loan.due_at))}</div>
                    </div>
                    <span style="color:var(--text-muted)">${svgIcon('chevronRight', 20)}</span>
                  </div>`;
              })
              .join('')}
            ${snap.lowStock
              .slice(0, 5)
              .map(
                (item) => `
                  <div class="zbor-card card-clickable attention-row" data-open-item="${item.id}">
                    ${iconTile('warning', 'var(--amber)', 'var(--amber-soft)', 38)}
                    <div class="attention-body">
                      <div class="row-title">${esc(item.name)}</div>
                      <div class="row-sub">Mai sunt ${esc(fmtQtyUnit(snap.available(item), item.unit))} · minim ${esc(fmtQty(item.min_quantity))}</div>
                    </div>
                    <span style="color:var(--text-muted)">${svgIcon('chevronRight', 20)}</span>
                  </div>`,
              )
              .join('')}
          </div>`
    }

    ${
      snap.activeLoans.length
        ? `
      <div class="section-row">
        <h2 class="section-row-title">Împrumuturi active</h2>
        <button class="section-arrow-btn" data-go-route="loans" aria-label="Vezi toate împrumuturile">${svgIcon('arrowForward', 20)}</button>
      </div>
      <div class="h-scroll">
        ${snap.activeLoans.slice(0, 10).map((l) => renderLoanCard(l, snap, false)).join('')}
      </div>`
        : ''
    }

    ${
      recent.length
        ? `
      <div class="section-row">
        <h2 class="section-row-title">Adăugate recent</h2>
        <button class="section-arrow-btn" data-go-route="inventory" aria-label="Vezi tot inventarul">${svgIcon('arrowForward', 20)}</button>
      </div>
      <div class="h-scroll">
        ${recent
          .map((item) => {
            const cat = snap.catById.get(item.category_id);
            const c = catColors(cat?.color);
            return `
              <div class="zbor-card card-clickable recent-card" data-open-item="${item.id}">
                <div class="recent-cover" style="background:${item.photo_url ? 'var(--surface-alt)' : c.bg};color:${c.text}">
                  ${
                    item.photo_url
                      ? `<img src="${esc(item.photo_url)}" alt="${esc(item.name)}" loading="lazy" />`
                      : catIconSvg(cat?.icon, 44)
                  }
                  ${categoryPill(cat, { small: true, extraCls: 'recent-pill-corner' })}
                </div>
                <div class="recent-body">
                  <div class="row-title">${esc(item.name)}</div>
                  <div class="row-sub">${esc(item.code)} · ${esc(fmtQtyUnit(item.quantity, item.unit))}</div>
                </div>
              </div>`;
          })
          .join('')}
      </div>`
        : ''
    }

    ${
      state.movements.length
        ? `
      <div class="section-row">
        <h2 class="section-row-title">Activitate recentă</h2>
        <button class="section-arrow-btn" data-go-route="activity" aria-label="Vezi toată activitatea">${svgIcon('arrowForward', 20)}</button>
      </div>
      <div class="zbor-card zbor-card-flush">
        ${state.movements.slice(0, 5).map((m) => renderMovementLine(m, snap, true)).join('')}
      </div>`
        : ''
    }

    ${
      snap.activeItems.length === 0
        ? `<div style="margin-top:14px">${emptyState('inventory', 'Inventarul e gol', 'Adaugă primul obiect al hub-ului ca să începi.', `<button class="z-pill-btn z-pill-filled" id="btn-add-empty">${svgIcon('add', 18)}<span>Adaugă obiect</span></button>`)}</div>`
        : ''
    }
  `;
}

// ── Inventar (InventoryListScreen.kt + ItemCard) ──────────────────────────────

function renderInventory(snap) {
  const q = state.invSearch.trim().toLowerCase();
  let list = state.items.filter((item) => {
    if (state.invFilter === 'archived') {
      if (!item.archived) return false;
    } else if (item.archived) {
      return false;
    }
    if (state.invFilter === 'low' && !snap.isLow(item) && Number(item.quantity) > 0) return false;
    if (state.invFilter === 'on_loan' && snap.onLoan(item.id) <= 0) return false;
    if (state.invFilter === 'consumables' && item.kind !== 'consumable') return false;
    if (state.invFilter === 'broken' && item.condition !== 'broken') return false;

    if (state.invCategory && item.category_id !== state.invCategory) return false;
    if (state.invLocation && item.location_id !== state.invLocation) return false;
    if (q) {
      const catName = snap.catById.get(item.category_id)?.name || '';
      const hay = `${item.name} ${item.code} ${item.serial || ''} ${item.description || ''} ${catName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = [...list].sort((a, b) => {
    if (state.invSort === 'recent') return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    if (state.invSort === 'quantity') return snap.available(a) - snap.available(b);
    if (state.invSort === 'code') return a.code.localeCompare(b.code);
    return a.name.localeCompare(b.name, 'ro');
  });

  const lowCount = snap.lowStock.length;
  const loanCount = snap.activeItems.filter((i) => snap.onLoan(i.id) > 0).length;
  const filters = [
    ['all', 'Toate', null],
    ['low', 'Stoc mic', lowCount],
    ['on_loan', 'Împrumutate', loanCount],
    ['consumables', 'Consumabile', null],
    ['broken', 'Defecte', null],
    ['archived', 'Arhivate', null],
  ];
  const sortMeta = SORTS.find((s) => s.id === state.invSort) || SORTS[0];

  return `
    <div class="screen-header-row">
      <div>
        <h1 class="inv-title">Inventar</h1>
        <p class="inv-sub">${snap.activeItems.length} obiecte · ${fmtQty(snap.totalUnits)} bucăți în hub</p>
      </div>
      <div class="header-actions">
        <button class="z-pill-btn z-pill-outline z-pill-btn-sm desktop-only" id="btn-export-inv">${svgIcon('download', 15)}<span>CSV</span></button>
        <button class="z-pill-btn z-pill-filled z-pill-btn-sm desktop-only" id="btn-add-inv">${svgIcon('add', 16)}<span>Adaugă</span></button>
        <button class="round-action" id="btn-print-filtered" title="Printează etichete QR" aria-label="Printează etichete QR">${svgIcon('qr', 21)}</button>
      </div>
    </div>

    <div class="search-pill">
      <span class="search-pill-ico">${svgIcon('search', 19)}</span>
      <input id="inv-search" value="${esc(state.invSearch)}" placeholder="Caută după nume, cod (ZB-0001), serie…" />
      ${state.invSearch ? `<button class="search-clear-btn" id="btn-clear-inv-search" aria-label="Șterge căutarea">${svgIcon('close', 17)}</button>` : ''}
    </div>

    <div class="filter-row">
      ${filters
        .map(([id, lbl, count]) => {
          const txt = count && count > 0 ? `${lbl} · ${count}` : lbl;
          return `<button class="filter-pill ${state.invFilter === id ? 'selected' : ''}" data-inv-filter="${id}">${esc(txt)}</button>`;
        })
        .join('')}
    </div>

    ${
      state.categories.length
        ? `<div class="filter-row">
            <button class="filter-pill ${!state.invCategory ? 'selected' : ''}" data-inv-cat="">Toate categoriile</button>
            ${state.categories
              .map((c) => {
                const n = snap.activeItems.filter((i) => i.category_id === c.id).length;
                return `<button class="filter-pill ${state.invCategory === c.id ? 'selected' : ''}" data-inv-cat="${c.id}">${esc(c.name)} · ${n}</button>`;
              })
              .join('')}
          </div>`
        : ''
    }

    ${
      state.locations.length
        ? `<div class="filter-row">
            <button class="filter-pill ${!state.invLocation ? 'selected' : ''}" data-inv-loc="">
              ${svgIcon('place', 13)}<span>Toate locațiile</span>
            </button>
            ${state.locations
              .map(
                (l) =>
                  `<button class="filter-pill ${state.invLocation === l.id ? 'selected' : ''}" data-inv-loc="${l.id}">${esc(l.name)}</button>`,
              )
              .join('')}
          </div>`
        : ''
    }

    <div class="results-bar">
      <div class="results-count">${list.length} ${list.length === 1 ? 'rezultat' : 'rezultate'}</div>
      <button class="sort-btn" id="btn-cycle-sort" type="button">
        ${svgIcon('sort', 16)}
        <span>Sortare: ${esc(sortMeta.label)}</span>
      </button>
    </div>

    ${
      list.length
        ? `<div class="items-list">${list.map((item) => renderItemRowCard(item, snap)).join('')}</div>`
        : snap.activeItems.length === 0
          ? emptyState('inventory', 'Inventarul e gol', 'Adaugă primul obiect cu butonul albastru.', `<button class="z-pill-btn z-pill-filled" id="btn-add-empty-list">${svgIcon('add', 18)}<span>Adaugă obiect</span></button>`)
          : emptyState('search', 'Niciun rezultat', 'Încearcă să schimbi filtrele sau textul căutat.')
    }
  `;
}

function renderItemRowCard(item, snap) {
  const cat = snap.catById.get(item.category_id);
  const loc = snap.locById.get(item.location_id);
  const avail = snap.available(item);
  const loaned = snap.onLoan(item.id);
  const low = snap.isLow(item) || Number(item.quantity) <= 0;

  return `
    <div class="zbor-card card-clickable item-row-card" data-open-item="${item.id}">
      ${itemThumb(item, cat, false)}
      <div class="item-row-mid">
        <div class="item-row-name">${esc(item.name)}</div>
        <div class="item-row-meta">${esc([item.code, loc?.name].filter(Boolean).join(' · ') || 'Fără locație')}</div>
        <div class="item-row-pills">
          ${categoryPill(cat, { small: true })}
          ${item.condition === 'broken' ? softPill('Defect', 'var(--alert)', 'var(--alert-soft)', { small: true }) : ''}
        </div>
      </div>
      <div class="item-row-right">
        <div class="item-qty-num ${low ? 'low' : ''}">${fmtQty(avail)}</div>
        <div class="item-qty-unit">${esc(item.unit === 'buc' ? 'buc' : item.unit)}</div>
        ${
          low
            ? softPill('Stoc mic', 'var(--alert)', 'var(--alert-soft)', { small: true })
            : loaned > 0
              ? softPill(`${fmtQty(loaned)} împr.`, 'var(--amber)', 'var(--amber-soft)', { small: true })
              : ''
        }
      </div>
    </div>
  `;
}

// ── Împrumuturi (InventoryLoansScreen.kt) ─────────────────────────────────────

function renderLoans(snap) {
  const q = state.loansSearch.trim().toLowerCase();
  const base =
    state.loansTab === 'overdue'
      ? snap.overdueLoans
      : state.loansTab === 'returned'
        ? snap.returnedLoans
        : snap.activeLoans;

  const list = base.filter((l) => {
    if (!q) return true;
    const item = snap.itemById.get(l.item_id);
    return `${l.borrower_name} ${l.purpose || ''} ${item?.name || ''} ${item?.code || ''}`.toLowerCase().includes(q);
  });

  return `
    <div class="screen-header-row">
      <div>
        <h1 class="inv-title">Împrumuturi</h1>
        <p class="inv-sub" style="${snap.overdueLoans.length ? 'color:var(--alert);font-weight:600' : ''}">
          ${snap.activeLoans.length} active · ${snap.overdueLoans.length} întârziate
        </p>
      </div>
      <button class="z-pill-btn z-pill-filled z-pill-btn-sm desktop-only" id="btn-lend-loans">
        ${svgIcon('loans', 16)}<span>Împrumută</span>
      </button>
    </div>

    <div class="search-pill">
      <span class="search-pill-ico">${svgIcon('search', 19)}</span>
      <input id="loans-search" value="${esc(state.loansSearch)}" placeholder="Caută după persoană, scop sau obiect…" />
      ${state.loansSearch ? `<button class="search-clear-btn" id="btn-clear-loans-search" aria-label="Șterge căutarea">${svgIcon('close', 17)}</button>` : ''}
    </div>

    <div class="filter-row" style="margin-bottom:10px">
      <button class="filter-pill ${state.loansTab === 'active' ? 'selected' : ''}" data-loans-tab="active">Active · ${snap.activeLoans.length}</button>
      <button class="filter-pill ${state.loansTab === 'overdue' ? 'selected' : ''}" data-loans-tab="overdue">Întârziate · ${snap.overdueLoans.length}</button>
      <button class="filter-pill ${state.loansTab === 'returned' ? 'selected' : ''}" data-loans-tab="returned">Returnate · ${snap.returnedLoans.length}</button>
    </div>

    ${
      list.length
        ? `<div class="stack">${list.map((l) => renderLoanCard(l, snap, true)).join('')}</div>`
        : emptyState(
            'loans',
            state.loansTab === 'overdue' ? 'Niciun împrumut întârziat' : 'Niciun împrumut aici',
            'Înregistrează un împrumut nou când pleacă ceva din hub.',
          )
    }
  `;
}

function renderLoanCard(loan, snap, fullWidth = false) {
  const item = snap.itemById.get(loan.item_id);
  const overdue = snap.isOverdue(loan);
  const returned = !!loan.returned_at;
  const statusColor = returned ? 'var(--text-muted)' : overdue ? 'var(--alert)' : 'var(--primary)';
  const dayIso = (returned ? loan.returned_at : loan.due_at) || loan.out_at;
  const hasDate = dayIso && (returned || loan.due_at);
  const md = hasDate ? monthDay(dayIso) : null;
  const statusLabel = returned
    ? `Returnat pe ${fmtDate(loan.returned_at)}`
    : overdue
      ? 'Termen depășit'
      : loan.due_at
        ? 'Termen returnare'
        : 'Împrumutat activ';

  return `
    <div class="zbor-card card-clickable loan-card" style="${fullWidth ? 'width:100%' : ''}" data-open-item="${loan.item_id}">
      <div class="date-box ${returned ? 'returned' : overdue ? 'overdue' : ''}">
        ${
          md
            ? `<span class="date-box-mon">${esc(md.month)}</span><span class="date-box-day">${esc(md.day)}</span>`
            : svgIcon('infinity', 24)
        }
      </div>
      <div class="loan-body">
        <div class="loan-status" style="color:${statusColor}">${esc(statusLabel)}</div>
        <div class="loan-item-name">${esc(item?.name || 'Obiect')}${Number(loan.quantity) !== 1 ? ` ×${fmtQty(loan.quantity)}` : ''}</div>
        <div class="loan-borrower">${esc([loan.borrower_name, loan.purpose].filter(Boolean).join(' · '))}</div>
      </div>
      ${
        !returned
          ? `<button class="z-pill-btn z-pill-soft z-pill-btn-sm" data-return-loan="${loan.id}">Returnează</button>`
          : fullWidth
            ? `<button class="icon-btn-muted" data-del-loan="${loan.id}" title="Șterge din istoric" aria-label="Șterge">${svgIcon('trash', 17)}</button>`
            : ''
      }
    </div>
  `;
}

function renderMovementLine(m, snap, showItem = true) {
  const item = snap.itemById.get(m.item_id);
  const pos = Number(m.delta) > 0;
  const deltaTxt = `${pos ? '+' : '−'}${fmtQty(Math.abs(Number(m.delta)))}`;
  const detail = [showItem ? REASONS[m.reason] || m.reason : null, m.note, m.user_name, fmtDateTime(m.created_at)]
    .filter(Boolean)
    .join(' · ');

  return `
    <div class="movement-line" ${showItem ? `data-open-item="${m.item_id}"` : ''}>
      <div class="movement-badge" style="color:${pos ? 'var(--green)' : 'var(--coral)'};background:${pos ? 'var(--green-soft)' : 'var(--coral-soft)'}">
        ${esc(deltaTxt)}
      </div>
      <div class="movement-text">
        <div class="movement-title">${esc(showItem ? item?.name || 'Obiect' : REASONS[m.reason] || m.reason)}</div>
        <div class="movement-sub">${esc(detail)}</div>
      </div>
    </div>
  `;
}

// ── Activitate (InventoryActivityScreen.kt) ───────────────────────────────────

function renderActivity(snap) {
  const events = [
    ...state.movements.map((m) => {
      const pos = Number(m.delta) > 0;
      const item = snap.itemById.get(m.item_id);
      return {
        at: m.created_at,
        itemId: m.item_id,
        icon: pos ? 'addCircle' : 'removeCircle',
        color: pos ? 'var(--green)' : 'var(--coral)',
        bg: pos ? 'var(--green-soft)' : 'var(--coral-soft)',
        badge: `${pos ? '+' : '−'}${fmtQty(Math.abs(Number(m.delta)))}`,
        title: item?.name || 'Obiect',
        detail: [REASONS[m.reason] || m.reason, m.note, m.user_name].filter(Boolean).join(' · '),
      };
    }),
    ...state.loans.flatMap((l) => {
      const item = snap.itemById.get(l.item_id);
      const name = item?.name || 'Obiect';
      const arr = [];
      if (l.out_at) {
        arr.push({
          at: l.out_at,
          itemId: l.item_id,
          icon: 'loans',
          color: 'var(--amber)',
          bg: 'var(--amber-soft)',
          badge: null,
          title: name,
          detail: `Împrumutat lui ${l.borrower_name}${l.lent_by_name ? ` · ${l.lent_by_name}` : ''}`,
        });
      }
      if (l.returned_at) {
        arr.push({
          at: l.returned_at,
          itemId: l.item_id,
          icon: 'returnArrow',
          color: 'var(--primary)',
          bg: 'var(--primary-soft)',
          badge: null,
          title: name,
          detail: `Returnat de ${l.borrower_name}`,
        });
      }
      return arr;
    }),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));

  const groups = [];
  let curLabel = null;
  for (const ev of events) {
    const label = dayGroupLabel(ev.at);
    if (label !== curLabel) {
      curLabel = label;
      groups.push({ label, items: [] });
    }
    groups[groups.length - 1].items.push(ev);
  }

  return `
    <div class="screen-header-row">
      <h1 class="inv-title">Activitate</h1>
    </div>

    ${
      groups.length
        ? groups
            .map(
              (g) => `
          <div class="eyebrow" style="margin:16px 0 8px">${esc(g.label)}</div>
          <div class="zbor-card zbor-card-flush">
            ${g.items
              .map(
                (ev) => `
              <div class="movement-line" data-open-item="${ev.itemId}">
                <div class="movement-badge" style="color:${ev.color};background:${ev.bg}">
                  ${ev.badge ? esc(ev.badge) : svgIcon(ev.icon, 18)}
                </div>
                <div class="movement-text">
                  <div class="movement-title">${esc(ev.title)}</div>
                  <div class="movement-sub">${esc(ev.detail)}</div>
                </div>
                <div class="activity-time">${esc(fmtTime(ev.at))}</div>
              </div>`,
              )
              .join('')}
          </div>`,
            )
            .join('')
        : emptyState('activity', 'Încă nu există activitate', 'Mișcările de stoc și împrumuturile vor apărea aici.')
    }
  `;
}

// ── Catalog & Setări (InventoryCatalogScreen.kt) ──────────────────────────────

function renderCatalog(snap) {
  return `
    <div class="screen-header-row">
      <div>
        <h1 class="inv-title">Catalog & Setări</h1>
        <p class="inv-sub">Categorii, locații, etichete QR și contul tău Zbor</p>
      </div>
      <div class="header-actions">
        <button class="round-action round-action-ghost" id="btn-export-cat" title="Export CSV" aria-label="Export CSV">${svgIcon('download', 20)}</button>
        <button class="round-action" id="btn-print-cat" title="Printează toate QR" aria-label="Printează toate QR">${svgIcon('print', 20)}</button>
      </div>
    </div>

    <div class="catalog-sections">
      <div>
        <div class="section-row" style="margin-top:6px">
          <h2 class="section-row-title">Categorii (${state.categories.length})</h2>
          <button class="z-pill-btn z-pill-soft z-pill-btn-sm" id="btn-add-cat">${svgIcon('add', 15)}<span>Nou</span></button>
        </div>
        <div class="stack">
          ${state.categories
            .map((c) => {
              const count = snap.activeItems.filter((i) => i.category_id === c.id).length;
              const col = catColors(c.color);
              return `
                <div class="zbor-card card-clickable catalog-row-card" data-edit-cat="${c.id}">
                  ${iconTile(c.icon, col.text, col.bg, 38, true)}
                  <div class="catalog-row-info">
                    <div class="row-title">${esc(c.name)}</div>
                    <div class="row-sub">${count} ${count === 1 ? 'obiect' : 'obiecte'}</div>
                  </div>
                  <button class="icon-btn-muted" data-del-cat="${c.id}" aria-label="Șterge">${svgIcon('trash', 18)}</button>
                </div>`;
            })
            .join('') || emptyState('box', 'Nicio categorie', 'Adaugă prima categorie pentru inventar.')}
        </div>
      </div>

      <div>
        <div class="section-row" style="margin-top:6px">
          <h2 class="section-row-title">Locații (${state.locations.length})</h2>
          <button class="z-pill-btn z-pill-soft z-pill-btn-sm" id="btn-add-loc">${svgIcon('add', 15)}<span>Nou</span></button>
        </div>
        <div class="stack">
          ${state.locations
            .map((l) => {
              const count = snap.activeItems.filter((i) => i.location_id === l.id).length;
              return `
                <div class="zbor-card card-clickable catalog-row-card" data-edit-loc="${l.id}">
                  ${iconTile('place', 'var(--primary)', 'var(--primary-soft)', 38)}
                  <div class="catalog-row-info">
                    <div class="row-title">${esc(l.name)}</div>
                    <div class="row-sub">${esc([l.description, `${count} ${count === 1 ? 'obiect' : 'obiecte'}`].filter(Boolean).join(' · '))}</div>
                  </div>
                  <button class="icon-btn-muted" data-del-loc="${l.id}" aria-label="Șterge">${svgIcon('trash', 18)}</button>
                </div>`;
            })
            .join('') || emptyState('place', 'Nicio locație', 'Adaugă rafturile sau dulapurile din hub.')}
        </div>
      </div>
    </div>

    <div class="section-row" style="margin-top:26px">
      <h2 class="section-row-title">Contul meu & Aspect</h2>
    </div>
    <div class="zbor-card zbor-card-pad">
      <form id="profile-form" class="form-grid-2">
        <div class="field">
          <label>Nume afișat</label>
          <input class="input" name="username" value="${esc(displayName())}" required />
        </div>
        <div class="field">
          <label>Parolă nouă (opțional)</label>
          <input class="input" type="password" name="password" minlength="6" placeholder="Lasă gol ca să rămână neschimbată" />
        </div>
        <div style="grid-column:1 / -1;display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;align-items:center">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="z-pill-btn z-pill-filled z-pill-btn-sm" type="submit">Salvează contul</button>
            <button class="z-pill-btn z-pill-outline z-pill-btn-sm" type="button" id="btn-theme-cat">
              ${svgIcon(state.theme === 'dark' ? 'sun' : 'moon', 15)}
              <span>Temă: ${state.theme === 'dark' ? 'Dark' : 'Light'}</span>
            </button>
          </div>
          <button class="z-pill-btn z-pill-soft-coral z-pill-btn-sm" type="button" id="btn-logout-cat">
            ${svgIcon('logout', 15)}
            <span>Deconectare (${esc(state.user.email || '')})</span>
          </button>
        </div>
      </form>
    </div>
  `;
}

// ── Modals & Phone Item Detail Sheet (InventoryItemScreen.kt) ──────────────────

function renderModal() {
  const root = document.getElementById('modal-root');
  if (state.zoomPhotoUrl) {
    root.innerHTML = `
      <div class="photo-zoom-backdrop" id="photo-zoom-backdrop">
        <img src="${esc(state.zoomPhotoUrl)}" alt="Fotografie obiect" />
      </div>
    `;
    document.getElementById('photo-zoom-backdrop')?.addEventListener('click', () => {
      state.zoomPhotoUrl = '';
      renderModal();
    });
    return;
  }

  if (!state.modal) {
    root.innerHTML = '';
    return;
  }
  const snap = derived();
  const m = state.modal;

  if (m.type === 'item_detail') {
    const item = snap.itemById.get(m.itemId);
    if (!item) {
      state.modal = null;
      root.innerHTML = '';
      return;
    }
    const cat = snap.catById.get(item.category_id);
    const loc = snap.locById.get(item.location_id);
    const avail = snap.available(item);
    const loaned = snap.onLoan(item.id);
    const low = snap.isLow(item) || Number(item.quantity) <= 0;
    const itemLoans = state.loans.filter((l) => l.item_id === item.id);
    const activeLoans = itemLoans.filter((l) => !l.returned_at);
    const pastLoans = itemLoans.filter((l) => !!l.returned_at);
    const itemMoves = state.movements.filter((mv) => mv.item_id === item.id);
    const col = catColors(cat?.color);
    const cond = CONDITIONS[item.condition] || CONDITIONS.good;

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card">
          <div class="modal-topbar">
            <button class="floating-action-pill" id="modal-close" type="button" aria-label="Înapoi" style="padding:8px">
              ${svgIcon('arrowBack', 20)}
            </button>
            <div class="floating-action-pill">
              <button class="floating-icon-btn" id="d-qr" type="button" title="Etichetă QR" aria-label="Etichetă QR">${svgIcon('qr', 19)}</button>
              <button class="floating-icon-btn" id="d-edit" type="button" title="Editează" aria-label="Editează">${svgIcon('edit', 18)}</button>
              <button class="floating-icon-btn" id="d-archive" type="button" title="${item.archived ? 'Restaurează' : 'Arhivează'}" aria-label="Arhivează">
                ${svgIcon(item.archived ? 'unarchive' : 'archive', 18)}
              </button>
            </div>
          </div>

          <div class="item-hero-box" style="background:${item.photo_url ? 'var(--surface-alt)' : col.bg};color:${col.text}">
            ${
              item.photo_url
                ? `<img id="hero-zoom-img" src="${esc(item.photo_url)}" alt="${esc(item.name)}" />`
                : catIconSvg(cat?.icon, 72)
            }
            ${categoryPill(cat, { extraCls: 'item-hero-pill-tr' })}
            ${
              item.archived
                ? softPill('Arhivat', '#FFFFFF', 'rgba(20,20,22,0.72)', { icon: 'archive', extraCls: 'item-hero-pill-tl' })
                : ''
            }
          </div>

          <h2 class="item-detail-title">${esc(item.name)}</h2>
          <p class="item-detail-sub">${esc([item.code, KINDS[item.kind] || item.kind, item.created_by_name ? `adăugat de ${item.created_by_name}` : null].filter(Boolean).join(' · '))}</p>

          <div class="zbor-card stock-card">
            <div class="stock-card-top">
              <div>
                <div class="row-sub" style="font-weight:600">Disponibile acum</div>
                <div class="stock-big-row">
                  <span class="stock-big-num ${low ? 'low' : ''}">${fmtQty(avail)}</span>
                  <span style="font-size:15px;color:var(--text-muted)">${esc(item.unit === 'buc' ? 'bucăți' : item.unit)}</span>
                </div>
                <div class="row-sub">${fmtQty(item.quantity)} total · ${fmtQty(loaned)} împrumutate</div>
              </div>
              ${low ? softPill('Stoc mic', 'var(--alert)', 'var(--alert-soft)', { icon: 'warning' }) : ''}
            </div>

            ${
              avail > 0 && !item.archived
                ? `<button class="z-pill-btn z-pill-filled z-pill-btn-block" id="d-lend">${svgIcon('loans', 18)}<span>Împrumută</span></button>`
                : ''
            }

            <div class="stock-3-grid">
              <button class="z-pill-btn z-pill-soft-green z-pill-btn-sm" id="d-in">${svgIcon('add', 16)}<span>Intrare</span></button>
              <button class="z-pill-btn z-pill-soft-coral z-pill-btn-sm" id="d-out" ${Number(item.quantity) <= 0 ? 'disabled' : ''}>${svgIcon('remove', 16)}<span>Ieșire</span></button>
              <button class="z-pill-btn z-pill-soft z-pill-btn-sm" id="d-count">${svgIcon('checklist', 16)}<span>Numărare</span></button>
            </div>
          </div>

          <div class="zbor-card detail-list-card">
            <div class="detail-row">
              <span style="color:var(--text-muted)">${svgIcon('place', 19)}</span>
              <span class="detail-row-label">Locație</span>
              <span class="detail-row-val">${esc(loc?.name || 'Nesetată')}</span>
            </div>
            <div class="detail-row">
              <span style="color:var(--text-muted)">${svgIcon('health', 19)}</span>
              <span class="detail-row-label">Stare</span>
              <span class="detail-row-val" style="color:${cond.color}">${esc(cond.label)}</span>
            </div>
            ${
              item.min_quantity != null
                ? `<div class="detail-row">
                    <span style="color:var(--text-muted)">${svgIcon('bell', 19)}</span>
                    <span class="detail-row-label">Stoc minim</span>
                    <span class="detail-row-val">${esc(fmtQtyUnit(item.min_quantity, item.unit))}</span>
                  </div>`
                : ''
            }
            ${
              item.value_ron != null
                ? `<div class="detail-row">
                    <span style="color:var(--text-muted)">${svgIcon('payments', 19)}</span>
                    <span class="detail-row-label">Valoare</span>
                    <span class="detail-row-val">${esc(fmtMoney(item.value_ron))}${Number(item.quantity) > 1 ? ` · total ${esc(fmtMoney(Number(item.value_ron) * Number(item.quantity)))}` : ''}</span>
                  </div>`
                : ''
            }
            ${
              item.serial
                ? `<div class="detail-row">
                    <span style="color:var(--text-muted)">${svgIcon('tag', 19)}</span>
                    <span class="detail-row-label">Serie</span>
                    <span class="detail-row-val">${esc(item.serial)}</span>
                  </div>`
                : ''
            }
            <div class="detail-row">
              <span style="color:var(--text-muted)">${svgIcon('update', 19)}</span>
              <span class="detail-row-label">Actualizat</span>
              <span class="detail-row-val">${esc(fmtDateTime(item.updated_at))}</span>
            </div>
          </div>

          ${
            item.description || item.notes
              ? `<div class="zbor-card zbor-card-pad" style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px">
                  ${item.description ? `<div style="font-size:14px;line-height:1.45">${esc(item.description)}</div>` : ''}
                  ${
                    item.notes
                      ? `<div style="display:flex;gap:8px;align-items:flex-start;color:var(--text-secondary);font-size:13px">
                          <span style="color:var(--amber);margin-top:1px">${svgIcon('note', 17)}</span>
                          <span>${esc(item.notes)}</span>
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }

          <div class="section-row">
            <h3 class="section-row-title">Împrumuturi${activeLoans.length ? ` · ${activeLoans.length}` : ''}</h3>
          </div>
          ${
            activeLoans.length
              ? `<div class="stack">${activeLoans.map((l) => renderLoanCard(l, snap, false)).join('')}</div>`
              : `<div class="row-sub">Nu există împrumuturi active pentru acest obiect.</div>`
          }
          ${
            pastLoans.length
              ? `<button class="text-link" id="toggle-past-loans" type="button" style="margin-top:10px;font-size:13px">
                  ${state.showPastLoans ? '▾' : '▸'} Istoric împrumuturi (${pastLoans.length})
                </button>
                ${
                  state.showPastLoans
                    ? `<div class="stack" style="margin-top:8px">${pastLoans.map((l) => renderLoanCard(l, snap, false)).join('')}</div>`
                    : ''
                }`
              : ''
          }

          <div class="section-row">
            <h3 class="section-row-title">Istoric stoc</h3>
          </div>
          ${
            itemMoves.length
              ? `<div class="zbor-card zbor-card-flush">${itemMoves.slice(0, 30).map((mv) => renderMovementLine(mv, snap, false)).join('')}</div>`
              : `<div class="row-sub">Încă nu există modificări de stoc.</div>`
          }

          <div class="zbor-card qr-card">
            <div class="qr-thumb-box">${makeQrSvg(item.code)}</div>
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
              <div class="serif" style="font-size:22px;font-weight:700">${esc(item.code)}</div>
              <div class="row-sub" style="white-space:normal">Lipește eticheta pe obiect sau raft pentru scanare rapidă.</div>
              <div class="header-actions">
                <button class="z-pill-btn z-pill-soft z-pill-btn-sm" id="btn-qr-png" type="button">${svgIcon('download', 15)}<span>PNG</span></button>
                <button class="z-pill-btn z-pill-filled z-pill-btn-sm" id="btn-qr-print" type="button">${svgIcon('print', 15)}<span>Printează</span></button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    bindModalEvents();
    return;
  }

  let title = '';
  let body = '';

  if (m.type === 'item_form') {
    const item = m.itemId ? snap.itemById.get(m.itemId) : null;
    title = item ? `Editează: ${item.name}` : 'Obiect nou';
    body = `
      <form id="item-form">
        <div class="field">
          <label>Nume *</label>
          <input class="input" name="name" value="${esc(item?.name || '')}" required />
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label>Tip</label>
            <select class="input" name="kind">
              <option value="asset" ${(item?.kind || 'asset') === 'asset' ? 'selected' : ''}>Echipament (se împrumută)</option>
              <option value="consumable" ${item?.kind === 'consumable' ? 'selected' : ''}>Consumabil</option>
            </select>
          </div>
          <div class="field">
            <label>Stare</label>
            <select class="input" name="condition">
              ${Object.entries(CONDITIONS).map(([k, v]) => `<option value="${k}" ${(item?.condition || 'good') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Categorie</label>
            <select class="input" name="category_id">
              <option value="">Fără categorie</option>
              ${state.categories.map((c) => `<option value="${c.id}" ${item?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Locație</label>
            <select class="input" name="location_id">
              <option value="">Nesetată</option>
              ${state.locations.map((l) => `<option value="${l.id}" ${item?.location_id === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
            </select>
          </div>
          ${
            item
              ? `<div class="field"><label>Cantitate actuală</label><input class="input" value="${fmtQty(item.quantity)} (modifică din Intrare/Ieșire)" disabled /></div>`
              : `<div class="field"><label>Cantitate inițială</label><input class="input" type="number" step="any" min="0" name="initial_qty" value="1" /></div>`
          }
          <div class="field">
            <label>Unitate</label>
            <input class="input" name="unit" value="${esc(item?.unit || 'buc')}" />
          </div>
          <div class="field">
            <label>Stoc minim (alertă)</label>
            <input class="input" type="number" step="any" min="0" name="min_quantity" value="${item?.min_quantity ?? ''}" />
          </div>
          <div class="field">
            <label>Valoare pe bucată (RON)</label>
            <input class="input" type="number" step="any" min="0" name="value_ron" value="${item?.value_ron ?? ''}" />
          </div>
        </div>
        <div class="field">
          <label>Număr de serie</label>
          <input class="input" name="serial" value="${esc(item?.serial || '')}" />
        </div>
        <div class="field">
          <label>Descriere</label>
          <textarea class="input" name="description">${esc(item?.description || '')}</textarea>
        </div>
        <div class="field">
          <label>Note</label>
          <textarea class="input" name="notes">${esc(item?.notes || '')}</textarea>
        </div>
        <div class="field">
          <label>Poză ${item?.photo_url ? '(lasă gol pentru a o păstra pe cea actuală)' : ''}</label>
          <input class="input" type="file" name="photo" accept="image/*" />
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Salvează'}</button>
      </form>
    `;
  } else if (m.type === 'move') {
    const item = snap.itemById.get(m.itemId);
    const isCount = m.mode === 'count';
    const isIn = m.mode === 'in';
    title = isCount ? `Numărare: ${item.name}` : isIn ? `Intrare stoc: ${item.name}` : `Ieșire stoc: ${item.name}`;
    body = `
      <form id="move-form">
        <p class="row-sub" style="margin-bottom:14px">În stoc acum: <strong>${fmtQtyUnit(item.quantity, item.unit)}</strong></p>
        <div class="field">
          <label>${isCount ? 'Cantitate numărată' : 'Cantitate'}</label>
          <input class="input" type="number" step="any" min="${isCount ? '0' : '0.01'}" name="qty" value="${isCount ? fmtQty(item.quantity) : '1'}" required />
        </div>
        ${
          isCount
            ? ''
            : `
          <div class="field">
            <label>Motiv</label>
            <select class="input" name="reason">
              ${(isIn ? ['purchase', 'donation', 'correction'] : ['consumed', 'lost', 'broken', 'correction'])
                .map((r) => `<option value="${r}">${REASONS[r]}</option>`)
                .join('')}
            </select>
          </div>`
        }
        <div class="field">
          <label>Notă (opțional)</label>
          <input class="input" name="note" />
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Confirmă'}</button>
      </form>
    `;
  } else if (m.type === 'lend') {
    const availItems = snap.activeItems.filter((i) => snap.available(i) > 0);
    const selectedId = m.itemId || availItems[0]?.id || '';
    title = 'Împrumută un obiect';
    body = availItems.length
      ? `
      <form id="lend-form">
        <div class="field">
          <label>Obiect *</label>
          <select class="input" name="item_id" required>
            ${availItems.map((i) => `<option value="${i.id}" ${i.id === selectedId ? 'selected' : ''}>${esc(i.name)} (${fmtQty(snap.available(i))} ${esc(i.unit)} disp.)</option>`).join('')}
          </select>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label>Cantitate</label>
            <input class="input" type="number" step="any" min="0.01" name="quantity" value="1" required />
          </div>
          <div class="field">
            <label>Returnare până la</label>
            <input class="input" type="date" name="due_at" />
          </div>
        </div>
        <div class="field">
          <label>Cine îl împrumută? *</label>
          <input class="input" name="borrower_name" required placeholder="Nume persoană" />
        </div>
        <div class="field">
          <label>Telefon sau email</label>
          <input class="input" name="borrower_contact" />
        </div>
        <div class="field">
          <label>Scop (eveniment, proiect…)</label>
          <input class="input" name="purpose" />
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Confirmă împrumutul'}</button>
      </form>`
      : `<p class="row-sub">Nu există obiecte disponibile pentru împrumut.</p>`;
  } else if (m.type === 'return') {
    const loan = state.loans.find((l) => l.id === m.loanId);
    const item = snap.itemById.get(loan?.item_id);
    title = `Returnare: ${item?.name || 'Obiect'}`;
    body = `
      <form id="return-form">
        <p class="row-sub" style="margin-bottom:14px">Împrumutat lui <strong>${esc(loan?.borrower_name || '')}</strong> (${fmtQtyUnit(loan?.quantity || 1, item?.unit || 'buc')})</p>
        <div class="field">
          <label>În ce stare s-a întors?</label>
          <select class="input" name="return_condition">
            <option value="">Neschimbată</option>
            ${Object.entries(CONDITIONS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}
          </select>
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Marchează ca returnat'}</button>
      </form>
    `;
  } else if (m.type === 'snooze') {
    const item = snap.itemById.get(m.itemId);
    title = `Amână reamintirea: ${item?.name || ''}`;
    body = `
      <p class="row-sub" style="margin-bottom:14px;white-space:normal">Nu mai apare la Epuizate până la termenul ales (comun pentru tot hub-ul).</p>
      <div class="stack">
        <button class="z-pill-btn z-pill-outline z-pill-btn-block" data-snooze-days="1">1 zi</button>
        <button class="z-pill-btn z-pill-outline z-pill-btn-block" data-snooze-days="3">3 zile</button>
        <button class="z-pill-btn z-pill-outline z-pill-btn-block" data-snooze-days="7">1 săptămână</button>
        <button class="z-pill-btn z-pill-outline z-pill-btn-block" data-snooze-days="30">1 lună</button>
      </div>
    `;
  } else if (m.type === 'qr') {
    const item = snap.itemById.get(m.itemId);
    title = `Etichetă QR — ${item.code}`;
    body = `
      <div class="zbor-card zbor-card-pad" style="display:flex;flex-direction:column;align-items:center;gap:10px;background:#FFFFFF;color:#141416;margin-bottom:14px">
        <div style="width:184px;height:184px">${makeQrSvg(item.code)}</div>
        <strong class="serif" style="font-size:20px">${esc(item.code)}</strong>
        <div>${esc(item.name)}</div>
        <small style="color:#6E7377">Zbor Hub Politehnica</small>
      </div>
      <div class="quick-actions-row" style="margin-bottom:0">
        <button class="z-pill-btn z-pill-outline" id="btn-qr-png" type="button">${svgIcon('download', 17)}<span>Descarcă PNG</span></button>
        <button class="z-pill-btn z-pill-filled" id="btn-qr-print" type="button">${svgIcon('print', 17)}<span>Printează</span></button>
      </div>
    `;
  } else if (m.type === 'cat_form') {
    const cat = m.catId ? snap.catById.get(m.catId) : null;
    title = cat ? 'Editează categoria' : 'Categorie nouă';
    body = `
      <form id="cat-form">
        <div class="field">
          <label>Nume *</label>
          <input class="input" name="name" value="${esc(cat?.name || '')}" required />
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label>Culoare</label>
            <select class="input" name="color">
              ${Object.entries(CAT_COLORS).map(([k, v]) => `<option value="${k}" ${(cat?.color || 'blue') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Iconiță</label>
            <select class="input" name="icon">
              ${Object.entries(CAT_ICONS).map(([k, v]) => `<option value="${k}" ${(cat?.icon || 'box') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>Salvează</button>
      </form>
    `;
  } else if (m.type === 'loc_form') {
    const loc = m.locId ? snap.locById.get(m.locId) : null;
    title = loc ? 'Editează locația' : 'Locație nouă';
    body = `
      <form id="loc-form">
        <div class="field">
          <label>Nume *</label>
          <input class="input" name="name" value="${esc(loc?.name || '')}" required />
        </div>
        <div class="field">
          <label>Detalii (raft, dulap…)</label>
          <input class="input" name="description" value="${esc(loc?.description || '')}" />
        </div>
        <button class="z-pill-btn z-pill-filled z-pill-btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>Salvează</button>
      </form>
    `;
  }

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card">
        <div class="modal-topbar">
          <h2>${esc(title)}</h2>
          <button class="floating-action-pill" id="modal-close" type="button" aria-label="Închide" style="padding:8px">
            ${svgIcon('close', 19)}
          </button>
        </div>
        ${state.modalError ? `<div class="form-error">${esc(state.modalError)}</div>` : ''}
        ${body}
      </div>
    </div>
  `;

  bindModalEvents();
}

// ── Event Bindings ────────────────────────────────────────────────────────────

function bindAuthEvents() {
  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.onclick = () => {
      state.authTab = btn.dataset.authTab;
      state.authError = '';
      state.authMessage = '';
      render();
    };
  });

  document.getElementById('btn-toggle-pw')?.addEventListener('click', () => {
    const input = document.getElementById('auth-password-input');
    const curVal = input ? input.value : '';
    state.showPassword = !state.showPassword;
    render();
    const next = document.getElementById('auth-password-input');
    if (next) {
      next.value = curVal;
      next.focus();
    }
  });

  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const email = String(fd.get('email') || '').trim();
    const password = String(fd.get('password') || '');
    const username = String(fd.get('username') || '').trim();
    state.authBusy = true;
    state.authError = '';
    state.authMessage = '';
    render();
    try {
      if (state.authTab === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + window.location.pathname,
        });
        if (error) throw error;
        state.authMessage = 'Dacă există un cont pe acest email, am trimis un link de resetare.';
      } else if (state.authTab === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username, full_name: username } },
        });
        if (error) throw error;
        if (!data.session) {
          state.authMessage = 'Cont creat! Verifică emailul pentru confirmare.';
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      state.authError = mapAuthError(err);
    } finally {
      state.authBusy = false;
      render();
    }
  });

  document.getElementById('btn-google')?.addEventListener('click', async () => {
    state.authBusy = true;
    state.authError = '';
    render();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) {
      state.authBusy = false;
      state.authError = mapAuthError(error);
      render();
    }
  });
}

function bindShellEvents() {
  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.onclick = () => {
      state.route = btn.dataset.route;
      window.scrollTo({ top: 0, behavior: 'instant' });
      render();
    };
  });

  const toggleTheme = () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('zbor-web-theme', state.theme);
    document.documentElement.dataset.theme = state.theme;
    render();
  };
  document.getElementById('btn-theme')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-theme-mobile')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-theme-cat')?.addEventListener('click', toggleTheme);

  document.getElementById('fab-main')?.addEventListener('click', () => {
    if (state.route === 'loans') openModal({ type: 'lend' });
    else openModal({ type: 'item_form' });
  });

  const doLogout = async () => {
    await supabase.auth.signOut();
    state.user = null;
    state.modal = null;
    render();
  };
  document.getElementById('btn-logout')?.addEventListener('click', doLogout);
  document.getElementById('btn-logout-cat')?.addEventListener('click', doLogout);
  document.getElementById('btn-retry-load')?.addEventListener('click', () => loadAll(true));
}

function bindRouteEvents(snap) {
  document.querySelectorAll('[data-go-route]').forEach((el) => {
    el.onclick = () => {
      state.route = el.dataset.goRoute;
      window.scrollTo({ top: 0, behavior: 'instant' });
      render();
    };
  });
  document.querySelectorAll('[data-go-inv]').forEach((el) => {
    el.onclick = () => {
      state.invFilter = el.dataset.goInv;
      state.route = 'inventory';
      window.scrollTo({ top: 0, behavior: 'instant' });
      render();
    };
  });
  document.querySelectorAll('[data-open-item]').forEach((el) => {
    el.onclick = () => openModal({ type: 'item_detail', itemId: el.dataset.openItem });
  });
  document.querySelectorAll('[data-refill]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      openModal({ type: 'move', itemId: el.dataset.refill, mode: 'in' });
    };
  });
  document.querySelectorAll('[data-snooze]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      openModal({ type: 'snooze', itemId: el.dataset.snooze });
    };
  });
  document.querySelectorAll('[data-archive]').forEach((el) => {
    el.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Arhivezi acest obiect? Istoricul rămâne salvat.')) return;
      const { error } = await supabase.from('zbor_inv_items').update({ archived: true }).eq('id', el.dataset.archive);
      if (error) return toast(error.message, true);
      toast('Obiect arhivat.');
      await loadAll();
    };
  });
  document.querySelectorAll('[data-return-loan]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      openModal({ type: 'return', loanId: el.dataset.returnLoan });
    };
  });
  document.querySelectorAll('[data-del-loan]').forEach((el) => {
    el.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Ștergi acest împrumut din istoric?')) return;
      const { error } = await supabase.from('zbor_inv_loans').delete().eq('id', el.dataset.delLoan);
      if (error) return toast(error.message, true);
      toast('Împrumut șters.');
      await loadAll();
    };
  });

  ['btn-add-home', 'btn-add-inv', 'btn-add-empty', 'btn-add-empty-list'].forEach((id) =>
    document.getElementById(id)?.addEventListener('click', () => openModal({ type: 'item_form' })),
  );
  ['btn-lend-home', 'btn-lend-loans'].forEach((id) =>
    document.getElementById(id)?.addEventListener('click', () => openModal({ type: 'lend' })),
  );
  ['btn-export-home', 'btn-export-inv', 'btn-export-cat'].forEach((id) =>
    document.getElementById(id)?.addEventListener('click', exportCsv),
  );
  ['btn-print-all', 'btn-print-cat', 'btn-print-filtered'].forEach((id) =>
    document.getElementById(id)?.addEventListener('click', () => printQrLabels(snap.activeItems)),
  );

  // Inventory search & FilterPills
  const invSearch = document.getElementById('inv-search');
  if (invSearch) {
    invSearch.oninput = (e) => {
      const pos = e.target.selectionStart;
      state.invSearch = e.target.value;
      render();
      const next = document.getElementById('inv-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    };
  }
  document.getElementById('btn-clear-inv-search')?.addEventListener('click', () => {
    state.invSearch = '';
    render();
  });
  document.querySelectorAll('[data-inv-filter]').forEach((el) => {
    el.onclick = () => {
      state.invFilter = el.dataset.invFilter;
      render();
    };
  });
  document.querySelectorAll('[data-inv-cat]').forEach((el) => {
    el.onclick = () => {
      const val = el.dataset.invCat;
      state.invCategory = state.invCategory === val ? '' : val;
      render();
    };
  });
  document.querySelectorAll('[data-inv-loc]').forEach((el) => {
    el.onclick = () => {
      const val = el.dataset.invLoc;
      state.invLocation = state.invLocation === val ? '' : val;
      render();
    };
  });
  document.getElementById('btn-cycle-sort')?.addEventListener('click', () => {
    const idx = SORTS.findIndex((s) => s.id === state.invSort);
    state.invSort = SORTS[(idx + 1) % SORTS.length].id;
    render();
  });

  // Loans search & tabs
  const loansSearch = document.getElementById('loans-search');
  if (loansSearch) {
    loansSearch.oninput = (e) => {
      const pos = e.target.selectionStart;
      state.loansSearch = e.target.value;
      render();
      const next = document.getElementById('loans-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    };
  }
  document.getElementById('btn-clear-loans-search')?.addEventListener('click', () => {
    state.loansSearch = '';
    render();
  });
  document.querySelectorAll('[data-loans-tab]').forEach((el) => {
    el.onclick = () => {
      state.loansTab = el.dataset.loansTab;
      render();
    };
  });

  // Catalog CRUD + account settings
  document.getElementById('btn-add-cat')?.addEventListener('click', () => openModal({ type: 'cat_form' }));
  document.querySelectorAll('[data-edit-cat]').forEach((el) => {
    el.onclick = () => openModal({ type: 'cat_form', catId: el.dataset.editCat });
  });
  document.querySelectorAll('[data-del-cat]').forEach((el) => {
    el.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Ștergi această categorie? Obiectele rămân în inventar.')) return;
      const { error } = await supabase.from('zbor_inv_categories').delete().eq('id', el.dataset.delCat);
      if (error) return toast(error.message, true);
      toast('Categorie ștearsă.');
      await loadAll();
    };
  });

  document.getElementById('btn-add-loc')?.addEventListener('click', () => openModal({ type: 'loc_form' }));
  document.querySelectorAll('[data-edit-loc]').forEach((el) => {
    el.onclick = () => openModal({ type: 'loc_form', locId: el.dataset.editLoc });
  });
  document.querySelectorAll('[data-del-loc]').forEach((el) => {
    el.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Ștergi această locație? Obiectele rămân în inventar.')) return;
      const { error } = await supabase.from('zbor_inv_locations').delete().eq('id', el.dataset.delLoc);
      if (error) return toast(error.message, true);
      toast('Locație ștearsă.');
      await loadAll();
    };
  });

  document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    const payload = { data: { username, full_name: username } };
    if (password) payload.password = password;
    const { data, error } = await supabase.auth.updateUser(payload);
    if (error) return toast(mapAuthError(error), true);
    state.user = data.user;
    toast('Cont actualizat.');
    render();
  });
}

function openModal(modal) {
  state.modal = modal;
  state.modalBusy = false;
  state.modalError = '';
  state.showPastLoans = false;
  renderModal();
}

function closeModal() {
  state.modal = null;
  state.modalBusy = false;
  state.modalError = '';
  renderModal();
}

function bindModalEvents() {
  document.getElementById('modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  const m = state.modal;
  const snap = derived();

  if (m?.type === 'item_detail') {
    const item = snap.itemById.get(m.itemId);
    document.getElementById('hero-zoom-img')?.addEventListener('click', () => {
      if (item.photo_url) {
        state.zoomPhotoUrl = item.photo_url;
        renderModal();
      }
    });
    document.getElementById('toggle-past-loans')?.addEventListener('click', () => {
      state.showPastLoans = !state.showPastLoans;
      renderModal();
    });
    document.getElementById('d-lend')?.addEventListener('click', () => openModal({ type: 'lend', itemId: item.id }));
    document.getElementById('d-in')?.addEventListener('click', () => openModal({ type: 'move', itemId: item.id, mode: 'in' }));
    document.getElementById('d-out')?.addEventListener('click', () => openModal({ type: 'move', itemId: item.id, mode: 'out' }));
    document.getElementById('d-count')?.addEventListener('click', () => openModal({ type: 'move', itemId: item.id, mode: 'count' }));
    document.getElementById('d-qr')?.addEventListener('click', () => openModal({ type: 'qr', itemId: item.id }));
    document.getElementById('d-edit')?.addEventListener('click', () => openModal({ type: 'item_form', itemId: item.id }));
    document.getElementById('d-archive')?.addEventListener('click', async () => {
      const { error } = await supabase.from('zbor_inv_items').update({ archived: !item.archived }).eq('id', item.id);
      if (error) return toast(error.message, true);
      toast(item.archived ? 'Obiect restaurat.' : 'Obiect arhivat.');
      closeModal();
      await loadAll();
    });
    document.getElementById('btn-qr-png')?.addEventListener('click', () => downloadQrPng(item));
    document.getElementById('btn-qr-print')?.addEventListener('click', () => printQrLabels([item]));
    document.querySelectorAll('#modal-root [data-return-loan]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        openModal({ type: 'return', loanId: el.dataset.returnLoan });
      };
    });
  }

  document.getElementById('item-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const existing = m.itemId ? snap.itemById.get(m.itemId) : null;
    state.modalBusy = true;
    state.modalError = '';
    renderModal();
    try {
      const file = fd.get('photo');
      let photoUrl = existing?.photo_url || null;
      if (file && file.size > 0) {
        photoUrl = await uploadPhoto(file);
      }
      const numOrNull = (val) => {
        const s = String(val || '').trim();
        return s === '' ? null : Number(s);
      };
      const payload = {
        name: String(fd.get('name') || '').trim(),
        description: String(fd.get('description') || '').trim() || null,
        category_id: String(fd.get('category_id') || '') || null,
        location_id: String(fd.get('location_id') || '') || null,
        kind: String(fd.get('kind') || 'asset'),
        unit: String(fd.get('unit') || 'buc').trim() || 'buc',
        min_quantity: numOrNull(fd.get('min_quantity')),
        condition: String(fd.get('condition') || 'good'),
        value_ron: numOrNull(fd.get('value_ron')),
        photo_url: photoUrl,
        serial: String(fd.get('serial') || '').trim() || null,
        notes: String(fd.get('notes') || '').trim() || null,
      };
      if (existing) {
        const { error } = await supabase.from('zbor_inv_items').update(payload).eq('id', existing.id);
        if (error) throw error;
        toast('Obiect actualizat.');
        state.modal = { type: 'item_detail', itemId: existing.id };
      } else {
        const initQty = Number(fd.get('initial_qty') || 0);
        const { data, error } = await supabase
          .from('zbor_inv_items')
          .insert({
            ...payload,
            created_by: state.user?.id || null,
            created_by_name: displayName(),
          })
          .select('id')
          .single();
        if (error) throw error;
        if (initQty > 0) {
          await addMovement(data.id, initQty, 'initial', null);
        }
        toast('Obiect adăugat.');
        state.modal = { type: 'item_detail', itemId: data.id };
      }
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la salvare.';
      state.modalBusy = false;
      renderModal();
    }
  });

  document.getElementById('move-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const item = snap.itemById.get(m.itemId);
    const qty = Number(fd.get('qty') || 0);
    const note = String(fd.get('note') || '');
    const delta = m.mode === 'count' ? qty - Number(item.quantity) : m.mode === 'in' ? qty : -qty;
    const reason = m.mode === 'count' ? 'count' : String(fd.get('reason') || 'correction');
    state.modalBusy = true;
    state.modalError = '';
    renderModal();
    try {
      await addMovement(item.id, delta, reason, note);
      toast('Stoc actualizat.');
      state.modal = { type: 'item_detail', itemId: item.id };
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la actualizare stoc.';
      state.modalBusy = false;
      renderModal();
    }
  });

  document.getElementById('lend-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const itemId = String(fd.get('item_id'));
    const dueStr = String(fd.get('due_at') || '').trim();
    state.modalBusy = true;
    state.modalError = '';
    renderModal();
    try {
      const { error } = await supabase.from('zbor_inv_loans').insert({
        item_id: itemId,
        quantity: Number(fd.get('quantity') || 1),
        borrower_name: String(fd.get('borrower_name') || '').trim(),
        borrower_contact: String(fd.get('borrower_contact') || '').trim() || null,
        purpose: String(fd.get('purpose') || '').trim() || null,
        due_at: dueStr ? new Date(`${dueStr}T23:59:59`).toISOString() : null,
        lent_by: state.user?.id || null,
        lent_by_name: displayName(),
      });
      if (error) throw error;
      toast('Împrumut înregistrat.');
      closeModal();
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la salvare.';
      state.modalBusy = false;
      renderModal();
    }
  });

  document.getElementById('return-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const cond = String(fd.get('return_condition') || '') || null;
    const loan = state.loans.find((l) => l.id === m.loanId);
    state.modalBusy = true;
    state.modalError = '';
    renderModal();
    try {
      const { error } = await supabase
        .from('zbor_inv_loans')
        .update({ returned_at: new Date().toISOString(), return_condition: cond })
        .eq('id', loan.id);
      if (error) throw error;
      if (cond) {
        const { error: itemErr } = await supabase.from('zbor_inv_items').update({ condition: cond }).eq('id', loan.item_id);
        if (itemErr) throw itemErr;
      }
      toast('Obiect marcat ca returnat.');
      closeModal();
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la returnare.';
      state.modalBusy = false;
      renderModal();
    }
  });

  document.querySelectorAll('[data-snooze-days]').forEach((btn) => {
    btn.onclick = async () => {
      const days = Number(btn.dataset.snoozeDays);
      const until = new Date(Date.now() + days * 86400 * 1000).toISOString();
      const { error } = await supabase.from('zbor_inv_items').update({ snoozed_until: until }).eq('id', m.itemId);
      if (error) return toast(error.message, true);
      toast(`Amânat pentru ${days} zile.`);
      closeModal();
      await loadAll();
    };
  });

  if (m?.type === 'qr') {
    const item = snap.itemById.get(m.itemId);
    document.getElementById('btn-qr-png')?.addEventListener('click', () => downloadQrPng(item));
    document.getElementById('btn-qr-print')?.addEventListener('click', () => printQrLabels([item]));
  }

  document.getElementById('cat-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      color: String(fd.get('color') || 'blue'),
      icon: String(fd.get('icon') || 'box'),
    };
    state.modalBusy = true;
    renderModal();
    try {
      const q = m.catId
        ? supabase.from('zbor_inv_categories').update(payload).eq('id', m.catId)
        : supabase.from('zbor_inv_categories').insert({ ...payload, sort: state.categories.length + 1 });
      const { error } = await q;
      if (error) throw error;
      toast('Categorie salvată.');
      closeModal();
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la salvare.';
      state.modalBusy = false;
      renderModal();
    }
  });

  document.getElementById('loc-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      description: String(fd.get('description') || '').trim() || null,
    };
    state.modalBusy = true;
    renderModal();
    try {
      const q = m.locId
        ? supabase.from('zbor_inv_locations').update(payload).eq('id', m.locId)
        : supabase.from('zbor_inv_locations').insert(payload);
      const { error } = await q;
      if (error) throw error;
      toast('Locație salvată.');
      closeModal();
      await loadAll();
    } catch (err) {
      state.modalError = err?.message || 'Eroare la salvare.';
      state.modalBusy = false;
      renderModal();
    }
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────

supabase.auth.onAuthStateChange((_event, session) => {
  const prevId = state.user?.id || null;
  const nextUser = session?.user || null;
  state.user = nextUser;
  if (!nextUser) {
    state.loading = false;
    render();
    return;
  }
  if (prevId !== nextUser.id) {
    loadAll(true);
  } else {
    render();
  }
});

(async () => {
  const { data } = await supabase.auth.getSession();
  state.user = data.session?.user || null;
  if (state.user) {
    await loadAll(true);
  } else {
    state.loading = false;
    render();
  }
})();
