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

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// ── State ─────────────────────────────────────────────────────────────────────

const state = {
  user: null,
  authTab: 'login', // 'login' | 'register' | 'reset'
  authBusy: false,
  authError: '',
  authMessage: '',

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

function fmtMoney(n) {
  const num = Number(n ?? 0);
  if (!num) return '0 lei';
  return `${new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(num)} lei`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function monthDay(iso) {
  if (!iso) return { month: '—', day: '—' };
  const d = new Date(iso);
  return {
    month: d.toLocaleDateString('ro-RO', { month: 'short' }).replace('.', ''),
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
  return d.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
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

function catColorStyle(colorKey) {
  const c = CAT_COLORS[colorKey] || CAT_COLORS.blue;
  return state.theme === 'dark'
    ? `background:${c.darkBg};color:${c.darkText}`
    : `background:${c.bg};color:${c.text}`;
}

function catEmoji(iconKey) {
  return (CAT_ICONS[iconKey] || CAT_ICONS.box).emoji;
}

function makeQrSvg(code) {
  if (typeof window.qrcode !== 'function') return '';
  const qr = window.qrcode(0, 'M');
  qr.addData(`zbor://item/${code}`);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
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
    { id: 'home',      label: 'Acasă',       icon: '🏠', badge: attentionCount || 0 },
    { id: 'inventory', label: 'Inventar',    icon: '📦', badge: 0 },
    { id: 'loans',     label: 'Împrumuturi', icon: '🤝', badge: snap.activeLoans.length || 0 },
    { id: 'activity',  label: 'Activitate',  icon: '🕒', badge: 0 },
    { id: 'catalog',   label: 'Catalog',     icon: '⚙️', badge: 0 },
  ];

  const av = avatarUrl();
  const uname = displayName();

  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand-row">
          <img src="./zbor-logo.jpg" alt="Zbor" />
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
              <span>${n.icon}</span>
              <span>${n.label}</span>
              ${n.badge ? `<span class="nav-badge">${n.badge}</span>` : ''}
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
            <button class="btn btn-outline btn-sm" id="btn-theme" style="flex:1">${state.theme === 'dark' ? '☀️ Light' : '🌙 Dark'}</button>
            <button class="btn btn-danger-soft btn-sm" id="btn-logout">Ieși</button>
          </div>
        </div>
      </aside>

      <div class="main-wrap">
        <header class="mobile-topbar">
          <div class="mobile-brand">
            <img src="./zbor-logo.jpg" alt="Zbor" />
            <span>Zbor Hub</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <button class="btn btn-outline btn-sm" id="btn-theme-mobile">${state.theme === 'dark' ? '☀️' : '🌙'}</button>
            <button class="btn btn-primary btn-sm" id="btn-add-mobile">+ Adaugă</button>
          </div>
        </header>

        <main class="main-container">
          ${state.loadError ? `<div class="form-error">${esc(state.loadError)} <button class="btn btn-sm btn-outline" id="btn-retry-load" style="margin-left:8px">Reîncearcă</button></div>` : ''}
          ${state.loading ? `<div class="card empty-state"><p>Se încarcă datele din Supabase…</p></div>` : renderRoute(snap)}
        </main>
      </div>

      <nav class="bottom-nav">
        ${navItems
          .map(
            (n) => `
          <button class="${state.route === n.id ? 'active' : ''}" data-route="${n.id}">
            <span>${n.icon}</span>
            <span>${n.label}</span>
          </button>`,
          )
          .join('')}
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
  return `
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <img src="./zbor-logo.jpg" alt="Zbor" class="auth-logo" />
          <h1>Inventarul Zbor Hub</h1>
          <p>Tot ce are hub-ul de la Poli, sincronizat cu aplicația.</p>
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
              <input class="input" name="username" required placeholder="ex. Andrei" autocomplete="name" />
            </div>`
              : ''
          }
          <div class="field">
            <label>Email</label>
            <input class="input" type="email" name="email" required placeholder="nume@email.com" autocomplete="email" />
          </div>
          ${
            isReset
              ? ''
              : `
            <div class="field">
              <label>Parolă</label>
              <input class="input" type="password" name="password" required minlength="6" placeholder="Minim 6 caractere" autocomplete="${isReg ? 'new-password' : 'current-password'}" />
            </div>`
          }
          <button class="btn btn-primary btn-block" type="submit" ${state.authBusy ? 'disabled' : ''}>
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
            ? `<button class="btn btn-outline btn-block" style="margin-top:12px" data-auth-tab="login">← Înapoi la autentificare</button>`
            : `
          <div class="divider-text">sau</div>
          <button class="btn btn-google" id="btn-google" type="button" ${state.authBusy ? 'disabled' : ''}>
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.4 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.6 1.2 6.6l4 3.1c1-2.9 3.7-4.9 6.8-4.9z"/></svg>
            Continuă cu Google
          </button>
          <div style="text-align:center;margin-top:14px">
            <button type="button" class="section-link" data-auth-tab="reset">Ai uitat parola?</button>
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

function renderHome(snap) {
  const uname = displayName();
  const attention = [
    ...snap.overdueLoans.map((l) => ({ type: 'overdue', loan: l, item: snap.itemById.get(l.item_id) })),
    ...snap.lowStock.map((i) => ({ type: 'low', item: i })),
  ];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Hei, ${esc(uname)} 👋</h1>
        <p class="page-sub">Privire de ansamblu asupra inventarului Zbor Hub Politehnica</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-outline" id="btn-export-home">⬇ Export CSV</button>
        <button class="btn btn-soft" id="btn-lend-home">🤝 Împrumută</button>
        <button class="btn btn-primary" id="btn-add-home">+ Adaugă obiect</button>
      </div>
    </div>

    <div class="card hub-banner">
      <div class="hub-banner-left">
        <img src="./zbor-logo.jpg" alt="Zbor" />
        <div>
          <div class="hub-banner-title">Zbor Hub Politehnica</div>
          <div class="hub-banner-sub">${snap.activeItems.length} obiecte active · ${snap.categories.length} categorii · ${snap.locations.length} locații</div>
        </div>
      </div>
      <button class="btn btn-outline btn-sm" id="btn-print-all">🖨 Printează etichete QR</button>
    </div>

    <div class="stats-grid">
      <button class="stat-card" data-go-inv="all">
        <div class="stat-icon" style="background:var(--primary-soft);color:var(--primary)">📦</div>
        <div class="stat-value">${snap.activeItems.length}</div>
        <div class="stat-label">Obiecte</div>
      </button>
      <button class="stat-card" data-go-route="loans">
        <div class="stat-icon" style="background:var(--amber-soft);color:var(--amber)">🤝</div>
        <div class="stat-value">${snap.activeLoans.length}</div>
        <div class="stat-label">Împrumutate</div>
      </button>
      <button class="stat-card" data-go-inv="low">
        <div class="stat-icon" style="background:var(--danger-soft);color:var(--danger)">⚠️</div>
        <div class="stat-value">${snap.lowStock.length + snap.outOfStock.length}</div>
        <div class="stat-label">Stoc mic / epuizat</div>
      </button>
      <div class="stat-card">
        <div class="stat-icon" style="background:var(--green-soft);color:var(--green)">💰</div>
        <div class="stat-value">${esc(fmtMoney(snap.totalValue))}</div>
        <div class="stat-label">Valoare totală</div>
      </div>
    </div>

    ${
      snap.outOfStock.length
        ? `
      <div class="section-header">
        <h2 class="section-title">Epuizate (${snap.outOfStock.length})</h2>
      </div>
      <div class="stack">
        ${snap.outOfStock
          .map(
            (item) => `
          <div class="card out-card">
            <div style="cursor:pointer" data-open-item="${item.id}">
              <div class="loan-title">${esc(item.name)} <span class="pill pill-danger">Epuizat</span></div>
              <div class="loan-sub">${esc(item.code)} · ${esc(snap.locById.get(item.location_id)?.name || 'Fără locație')}</div>
            </div>
            <div class="header-actions">
              <button class="btn btn-primary btn-sm" data-refill="${item.id}">Reumple</button>
              <button class="btn btn-outline btn-sm" data-snooze="${item.id}">Amână</button>
              <button class="btn btn-danger-soft btn-sm" data-archive="${item.id}">Arhivează</button>
            </div>
          </div>`,
          )
          .join('')}
      </div>`
        : ''
    }

    <div class="section-header">
      <h2 class="section-title">Necesită atenție</h2>
    </div>
    ${
      attention.length
        ? `<div class="stack">
            ${attention
              .map((entry) =>
                entry.type === 'overdue'
                  ? `
                <div class="card loan-card">
                  <div class="date-box overdue">
                    <span class="month">${esc(monthDay(entry.loan.due_at).month)}</span>
                    <span class="day">${esc(monthDay(entry.loan.due_at).day)}</span>
                  </div>
                  <div class="loan-info" style="cursor:pointer" data-open-item="${entry.loan.item_id}">
                    <div class="loan-title">${esc(entry.item?.name || 'Obiect')} <span class="pill pill-danger">Întârziat</span></div>
                    <div class="loan-sub">${esc(entry.loan.borrower_name)} · trebuia returnat pe ${esc(fmtDate(entry.loan.due_at))}</div>
                  </div>
                  <button class="btn btn-soft btn-sm" data-return-loan="${entry.loan.id}">Returnează</button>
                </div>`
                  : `
                <div class="card out-card" style="cursor:pointer" data-open-item="${entry.item.id}">
                  <div>
                    <div class="loan-title">${esc(entry.item.name)} <span class="pill pill-amber">Stoc mic</span></div>
                    <div class="loan-sub">Au mai rămas ${fmtQty(entry.item.quantity)} ${esc(entry.item.unit)} · minim ${fmtQty(entry.item.min_quantity)}</div>
                  </div>
                  <button class="btn btn-soft btn-sm" data-refill="${entry.item.id}">Reumple</button>
                </div>`,
              )
              .join('')}
          </div>`
        : `<div class="card"><div class="loan-title">Totul e în ordine ✅</div><div class="loan-sub">Niciun împrumut întârziat, niciun stoc mic.</div></div>`
    }

    <div class="section-header">
      <h2 class="section-title">Împrumuturi active (${snap.activeLoans.length})</h2>
      <button class="section-link" data-go-route="loans">Vezi tot →</button>
    </div>
    ${
      snap.activeLoans.length
        ? `<div class="stack">${snap.activeLoans.slice(0, 5).map((l) => renderLoanCard(l, snap)).join('')}</div>`
        : `<div class="card"><div class="loan-sub">Nu există împrumuturi active acum.</div></div>`
    }

    <div class="section-header">
      <h2 class="section-title">Activitate recentă</h2>
      <button class="section-link" data-go-route="activity">Vezi tot →</button>
    </div>
    <div class="card">
      ${
        state.movements.length
          ? state.movements
              .slice(0, 6)
              .map((m) => renderMovementRow(m, snap))
              .join('')
          : `<div class="loan-sub">Încă nu există modificări de stoc.</div>`
      }
    </div>
  `;
}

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
      const hay = `${item.name} ${item.code} ${item.serial || ''} ${item.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = [...list].sort((a, b) => {
    if (state.invSort === 'recent') return new Date(b.created_at) - new Date(a.created_at);
    if (state.invSort === 'quantity') return Number(b.quantity) - Number(a.quantity);
    if (state.invSort === 'code') return a.code.localeCompare(b.code);
    return a.name.localeCompare(b.name, 'ro');
  });

  const totalUnits = list.reduce((s, i) => s + Number(i.quantity || 0), 0);
  const filters = [
    ['all', 'Toate'],
    ['low', 'Stoc mic'],
    ['on_loan', 'Împrumutate'],
    ['consumables', 'Consumabile'],
    ['broken', 'Defecte'],
    ['archived', 'Arhivate'],
  ];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Inventar</h1>
        <p class="page-sub">${list.length} obiecte · ${fmtQty(totalUnits)} bucăți</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-outline" id="btn-export-inv">⬇ CSV</button>
        <button class="btn btn-soft" id="btn-print-filtered">🖨 Etichete QR</button>
        <button class="btn btn-primary" id="btn-add-inv">+ Adaugă obiect</button>
      </div>
    </div>

    <div class="toolbar">
      <div class="search-input-wrap">
        <span class="search-icon">🔍</span>
        <input class="input" id="inv-search" value="${esc(state.invSearch)}" placeholder="Caută după nume, cod (ZB-0001), serie…" />
      </div>
      <select class="input" id="inv-cat" style="width:auto;min-width:165px">
        <option value="">Toate categoriile</option>
        ${state.categories.map((c) => `<option value="${c.id}" ${state.invCategory === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      </select>
      <select class="input" id="inv-loc" style="width:auto;min-width:155px">
        <option value="">Toate locațiile</option>
        ${state.locations.map((l) => `<option value="${l.id}" ${state.invLocation === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
      </select>
      <select class="input" id="inv-sort" style="width:auto;min-width:140px">
        <option value="name" ${state.invSort === 'name' ? 'selected' : ''}>Sortare: Nume</option>
        <option value="recent" ${state.invSort === 'recent' ? 'selected' : ''}>Sortare: Cele mai noi</option>
        <option value="quantity" ${state.invSort === 'quantity' ? 'selected' : ''}>Sortare: Cantitate</option>
        <option value="code" ${state.invSort === 'code' ? 'selected' : ''}>Sortare: Cod</option>
      </select>
    </div>

    <div class="filter-pills">
      ${filters.map(([id, lbl]) => `<button class="chip ${state.invFilter === id ? 'active' : ''}" data-inv-filter="${id}">${lbl}</button>`).join('')}
    </div>

    ${
      list.length
        ? `<div class="items-grid">${list.map((item) => renderItemCard(item, snap)).join('')}</div>`
        : `<div class="card empty-state"><div class="emoji">📦</div><strong>Nu am găsit niciun obiect</strong><p>Încearcă alt filtru sau adaugă un obiect nou.</p></div>`
    }
  `;
}

function renderItemCard(item, snap) {
  const cat = snap.catById.get(item.category_id);
  const loc = snap.locById.get(item.location_id);
  const avail = snap.available(item);
  const loaned = snap.onLoan(item.id);
  const statusPill = item.archived
    ? `<span class="pill pill-muted item-cover-pill">Arhivat</span>`
    : Number(item.quantity) <= 0
      ? `<span class="pill pill-danger item-cover-pill">Epuizat</span>`
      : snap.isLow(item)
        ? `<span class="pill pill-amber item-cover-pill">Stoc mic</span>`
        : cat
          ? `<span class="pill item-cover-pill" style="${catColorStyle(cat.color)}">${catEmoji(cat.icon)} ${esc(cat.name)}</span>`
          : '';

  return `
    <div class="item-card" data-open-item="${item.id}">
      <div class="item-cover">
        ${
          item.photo_url
            ? `<img src="${esc(item.photo_url)}" alt="${esc(item.name)}" loading="lazy" />`
            : `<div class="item-cover-placeholder">${cat ? catEmoji(cat.icon) : '📦'}</div>`
        }
        <span class="item-code-pill">${esc(item.code)}</span>
        ${statusPill}
      </div>
      <div class="item-body">
        <div class="item-title">${esc(item.name)}</div>
        <div class="item-meta">
          <span>${esc(loc?.name || 'Fără locație')}</span>
          <span>${esc(CONDITIONS[item.condition]?.label || item.condition)}</span>
        </div>
        <div class="item-stock-row">
          <span><strong>${fmtQty(avail)}</strong> / ${fmtQty(item.quantity)} ${esc(item.unit)} disponibile</span>
          ${loaned > 0 ? `<span class="pill pill-blue">${fmtQty(loaned)} împrumutate</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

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
    <div class="page-header">
      <div>
        <h1 class="page-title">Împrumuturi</h1>
        <p class="page-sub">${snap.activeLoans.length} active · ${snap.overdueLoans.length} întârziate</p>
      </div>
      <button class="btn btn-primary" id="btn-lend-loans">+ Împrumută</button>
    </div>

    <div class="toolbar">
      <div class="search-input-wrap">
        <span class="search-icon">🔍</span>
        <input class="input" id="loans-search" value="${esc(state.loansSearch)}" placeholder="Caută după persoană, scop sau obiect…" />
      </div>
    </div>

    <div class="filter-pills">
      <button class="chip ${state.loansTab === 'active' ? 'active' : ''}" data-loans-tab="active">Active (${snap.activeLoans.length})</button>
      <button class="chip ${state.loansTab === 'overdue' ? 'active' : ''}" data-loans-tab="overdue">Întârziate (${snap.overdueLoans.length})</button>
      <button class="chip ${state.loansTab === 'returned' ? 'active' : ''}" data-loans-tab="returned">Returnate (${snap.returnedLoans.length})</button>
    </div>

    ${
      list.length
        ? `<div class="stack">${list.map((l) => renderLoanCard(l, snap, true)).join('')}</div>`
        : `<div class="card empty-state"><div class="emoji">🤝</div><strong>Niciun împrumut aici</strong><p>Poți înregistra un împrumut nou cu butonul de sus.</p></div>`
    }
  `;
}

function renderLoanCard(loan, snap, showDelete = false) {
  const item = snap.itemById.get(loan.item_id);
  const overdue = snap.isOverdue(loan);
  const md = monthDay(loan.returned_at || loan.due_at || loan.out_at);
  return `
    <div class="card loan-card">
      <div class="date-box ${loan.returned_at ? 'returned' : overdue ? 'overdue' : ''}">
        <span class="month">${esc(md.month)}</span>
        <span class="day">${esc(md.day)}</span>
      </div>
      <div class="loan-info" style="cursor:pointer" data-open-item="${loan.item_id}">
        <div class="loan-title">
          ${esc(item?.name || 'Obiect')} · ${fmtQty(loan.quantity)} ${esc(item?.unit || 'buc')}
          ${overdue ? `<span class="pill pill-danger">Întârziat</span>` : ''}
          ${loan.returned_at ? `<span class="pill pill-green">Returnat</span>` : ''}
        </div>
        <div class="loan-sub">
          <strong>${esc(loan.borrower_name)}</strong>${loan.borrower_contact ? ` (${esc(loan.borrower_contact)})` : ''}
          ${loan.purpose ? ` · ${esc(loan.purpose)}` : ''}
          · ${loan.returned_at ? `returnat pe ${fmtDate(loan.returned_at)}` : loan.due_at ? `termen ${fmtDate(loan.due_at)}` : 'fără termen'}
        </div>
      </div>
      <div class="header-actions">
        ${!loan.returned_at ? `<button class="btn btn-soft btn-sm" data-return-loan="${loan.id}">Returnează</button>` : ''}
        ${showDelete ? `<button class="btn btn-outline btn-sm" data-del-loan="${loan.id}">Șterge</button>` : ''}
      </div>
    </div>
  `;
}

function renderMovementRow(m, snap) {
  const item = snap.itemById.get(m.item_id);
  const pos = Number(m.delta) > 0;
  return `
    <div class="activity-row" style="cursor:pointer" data-open-item="${m.item_id}">
      <div class="activity-dot" style="background:${pos ? 'var(--green-soft)' : 'var(--danger-soft)'};color:${pos ? 'var(--green)' : 'var(--danger)'}">
        ${pos ? '+' : '−'}
      </div>
      <div style="flex:1;min-width:0">
        <div class="loan-title">${esc(item?.name || 'Obiect')} (${pos ? '+' : ''}${fmtQty(m.delta)} ${esc(item?.unit || '')})</div>
        <div class="loan-sub">${esc(REASONS[m.reason] || m.reason)}${m.note ? ` · ${esc(m.note)}` : ''}${m.user_name ? ` · de ${esc(m.user_name)}` : ''}</div>
      </div>
      <div class="loan-sub">${esc(fmtDateTime(m.created_at))}</div>
    </div>
  `;
}

function renderActivity(snap) {
  const events = [
    ...state.movements.map((m) => ({ ts: m.created_at, kind: 'move', m })),
    ...state.loans.map((l) => ({ ts: l.out_at, kind: 'lend', l })),
    ...state.loans.filter((l) => l.returned_at).map((l) => ({ ts: l.returned_at, kind: 'return', l })),
  ].sort((a, b) => new Date(b.ts) - new Date(a.ts));

  const groups = [];
  let curLabel = null;
  for (const ev of events) {
    const label = dayGroupLabel(ev.ts);
    if (label !== curLabel) {
      curLabel = label;
      groups.push({ label, items: [] });
    }
    groups[groups.length - 1].items.push(ev);
  }

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Activitate</h1>
        <p class="page-sub">Cronologia mișcărilor de stoc și a împrumuturilor</p>
      </div>
    </div>

    ${
      groups.length
        ? groups
            .map(
              (g) => `
          <div class="section-header"><h2 class="section-title" style="text-transform:capitalize">${esc(g.label)}</h2></div>
          <div class="card">
            ${g.items
              .map((ev) => {
                if (ev.kind === 'move') return renderMovementRow(ev.m, snap);
                const item = snap.itemById.get(ev.l.item_id);
                const ret = ev.kind === 'return';
                return `
                  <div class="activity-row" style="cursor:pointer" data-open-item="${ev.l.item_id}">
                    <div class="activity-dot" style="background:${ret ? 'var(--primary-soft)' : 'var(--amber-soft)'};color:${ret ? 'var(--primary)' : 'var(--amber)'}">🤝</div>
                    <div style="flex:1;min-width:0">
                      <div class="loan-title">${esc(item?.name || 'Obiect')} — ${ret ? 'returnat de' : 'împrumutat lui'} ${esc(ev.l.borrower_name)}</div>
                      <div class="loan-sub">${fmtQty(ev.l.quantity)} ${esc(item?.unit || 'buc')}${ev.l.lent_by_name ? ` · prin ${esc(ev.l.lent_by_name)}` : ''}</div>
                    </div>
                    <div class="loan-sub">${esc(fmtDateTime(ev.ts))}</div>
                  </div>`;
              })
              .join('')}
          </div>`,
            )
            .join('')
        : `<div class="card empty-state"><div class="emoji">🕒</div><strong>Încă nu s-a întâmplat nimic</strong></div>`
    }
  `;
}

function renderCatalog(snap) {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Catalog & Setări</h1>
        <p class="page-sub">Categorii, locații, etichete QR și contul tău Zbor</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-outline" id="btn-export-cat">⬇ Export CSV</button>
        <button class="btn btn-primary" id="btn-print-cat">🖨 Printează toate QR</button>
      </div>
    </div>

    <div class="catalog-grid">
      <div class="card">
        <div class="section-header" style="margin-top:0">
          <h2 class="section-title">Categorii (${state.categories.length})</h2>
          <button class="btn btn-soft btn-sm" id="btn-add-cat">+ Adaugă</button>
        </div>
        ${state.categories
          .map((c) => {
            const count = snap.activeItems.filter((i) => i.category_id === c.id).length;
            return `
              <div class="catalog-row">
                <div style="display:flex;align-items:center;gap:10px">
                  <span class="pill" style="${catColorStyle(c.color)}">${catEmoji(c.icon)} ${esc(c.name)}</span>
                  <span class="loan-sub">${count} obiecte</span>
                </div>
                <div class="header-actions">
                  <button class="btn btn-outline btn-sm" data-edit-cat="${c.id}">Editează</button>
                  <button class="btn btn-danger-soft btn-sm" data-del-cat="${c.id}">Șterge</button>
                </div>
              </div>`;
          })
          .join('') || '<p class="loan-sub">Nicio categorie.</p>'}
      </div>

      <div class="card">
        <div class="section-header" style="margin-top:0">
          <h2 class="section-title">Locații (${state.locations.length})</h2>
          <button class="btn btn-soft btn-sm" id="btn-add-loc">+ Adaugă</button>
        </div>
        ${state.locations
          .map((l) => {
            const count = snap.activeItems.filter((i) => i.location_id === l.id).length;
            return `
              <div class="catalog-row">
                <div>
                  <div class="loan-title">${esc(l.name)}</div>
                  <div class="loan-sub">${l.description ? `${esc(l.description)} · ` : ''}${count} obiecte</div>
                </div>
                <div class="header-actions">
                  <button class="btn btn-outline btn-sm" data-edit-loc="${l.id}">Editează</button>
                  <button class="btn btn-danger-soft btn-sm" data-del-loc="${l.id}">Șterge</button>
                </div>
              </div>`;
          })
          .join('') || '<p class="loan-sub">Nicio locație.</p>'}
      </div>
    </div>

    <div class="section-header"><h2 class="section-title">Contul meu</h2></div>
    <div class="card">
      <form id="profile-form" class="form-grid-2">
        <div class="field">
          <label>Nume afișat</label>
          <input class="input" name="username" value="${esc(displayName())}" required />
        </div>
        <div class="field">
          <label>Parolă nouă (opțional)</label>
          <input class="input" type="password" name="password" minlength="6" placeholder="Lasă gol ca să rămână neschimbată" />
        </div>
        <div style="grid-column:1 / -1;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap">
          <button class="btn btn-primary" type="submit">Salvează contul</button>
          <button class="btn btn-danger-soft" type="button" id="btn-logout-cat">Deconectare (${esc(state.user.email || '')})</button>
        </div>
      </form>
    </div>
  `;
}

// ── Modals ────────────────────────────────────────────────────────────────────

function renderModal() {
  const root = document.getElementById('modal-root');
  if (!state.modal) {
    root.innerHTML = '';
    return;
  }
  const snap = derived();
  const m = state.modal;
  let title = '';
  let body = '';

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
    const itemLoans = state.loans.filter((l) => l.item_id === item.id);
    const itemMoves = state.movements.filter((mv) => mv.item_id === item.id);
    title = item.name;
    body = `
      ${item.photo_url ? `<img src="${esc(item.photo_url)}" alt="${esc(item.name)}" class="detail-photo" />` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <span class="pill pill-blue">${esc(item.code)}</span>
        ${cat ? `<span class="pill" style="${catColorStyle(cat.color)}">${catEmoji(cat.icon)} ${esc(cat.name)}</span>` : ''}
        <span class="pill pill-muted">${esc(KINDS[item.kind] || item.kind)}</span>
        ${item.archived ? `<span class="pill pill-danger">Arhivat</span>` : ''}
      </div>
      ${item.description ? `<p style="margin:0 0 12px;color:var(--text-secondary)">${esc(item.description)}</p>` : ''}

      <div class="detail-meta-grid">
        <div class="meta-box"><span>Disponibile acum</span><strong>${fmtQty(avail)} / ${fmtQty(item.quantity)} ${esc(item.unit)}</strong></div>
        <div class="meta-box"><span>Împrumutate</span><strong>${fmtQty(loaned)} ${esc(item.unit)}</strong></div>
        <div class="meta-box"><span>Locație</span><strong>${esc(loc?.name || 'Nesetată')}</strong></div>
        <div class="meta-box"><span>Stare</span><strong>${esc(CONDITIONS[item.condition]?.label || item.condition)}</strong></div>
        <div class="meta-box"><span>Valoare / buc</span><strong>${item.value_ron != null ? esc(fmtMoney(item.value_ron)) : 'Nesetată'}</strong></div>
        <div class="meta-box"><span>Serie</span><strong>${esc(item.serial || '—')}</strong></div>
      </div>
      ${item.notes ? `<div class="meta-box" style="margin-bottom:14px"><span>Note</span><strong>${esc(item.notes)}</strong></div>` : ''}

      <div class="header-actions" style="margin-bottom:16px">
        ${avail > 0 && !item.archived ? `<button class="btn btn-primary btn-sm" id="d-lend">🤝 Împrumută</button>` : ''}
        <button class="btn btn-soft btn-sm" id="d-in">+ Intrare</button>
        <button class="btn btn-outline btn-sm" id="d-out">− Ieșire</button>
        <button class="btn btn-outline btn-sm" id="d-count">✓ Numărare</button>
        <button class="btn btn-outline btn-sm" id="d-qr">QR</button>
        <button class="btn btn-outline btn-sm" id="d-edit">Editează</button>
        <button class="btn btn-danger-soft btn-sm" id="d-archive">${item.archived ? 'Restaurează' : 'Arhivează'}</button>
      </div>

      <div class="section-header" style="margin-top:8px"><h3 class="section-title">Împrumuturi (${itemLoans.length})</h3></div>
      ${
        itemLoans.length
          ? `<div class="stack" style="margin-bottom:14px">${itemLoans.map((l) => renderLoanCard(l, snap)).join('')}</div>`
          : `<p class="loan-sub">Nu e împrumutat acum.</p>`
      }

      <div class="section-header"><h3 class="section-title">Istoric stoc (${itemMoves.length})</h3></div>
      ${
        itemMoves.length
          ? itemMoves.slice(0, 20).map((mv) => renderMovementRow(mv, snap)).join('')
          : `<p class="loan-sub">Încă nu există modificări de stoc.</p>`
      }
    `;
  } else if (m.type === 'item_form') {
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
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Salvează'}</button>
      </form>
    `;
  } else if (m.type === 'move') {
    const item = snap.itemById.get(m.itemId);
    const isCount = m.mode === 'count';
    const isIn = m.mode === 'in';
    title = isCount ? `Numărare: ${item.name}` : isIn ? `Intrare stoc: ${item.name}` : `Ieșire stoc: ${item.name}`;
    body = `
      <form id="move-form">
        <p class="loan-sub">În stoc acum: <strong>${fmtQty(item.quantity)} ${esc(item.unit)}</strong></p>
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
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Confirmă'}</button>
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
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Confirmă împrumutul'}</button>
      </form>`
      : `<p class="loan-sub">Nu există obiecte disponibile pentru împrumut.</p>`;
  } else if (m.type === 'return') {
    const loan = state.loans.find((l) => l.id === m.loanId);
    const item = snap.itemById.get(loan?.item_id);
    title = `Returnare: ${item?.name || 'Obiect'}`;
    body = `
      <form id="return-form">
        <p class="loan-sub">Împrumutat lui <strong>${esc(loan?.borrower_name || '')}</strong> (${fmtQty(loan?.quantity || 1)} ${esc(item?.unit || 'buc')})</p>
        <div class="field">
          <label>În ce stare s-a întors?</label>
          <select class="input" name="return_condition">
            <option value="">Neschimbată</option>
            ${Object.entries(CONDITIONS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>${state.modalBusy ? 'Se salvează…' : 'Marchează ca returnat'}</button>
      </form>
    `;
  } else if (m.type === 'snooze') {
    const item = snap.itemById.get(m.itemId);
    title = `Amână reamintirea: ${item?.name || ''}`;
    body = `
      <p class="loan-sub">Nu mai apare la Epuizate până la termenul ales (comun pentru tot hub-ul).</p>
      <div class="stack">
        <button class="btn btn-outline" data-snooze-days="1">1 zi</button>
        <button class="btn btn-outline" data-snooze-days="3">3 zile</button>
        <button class="btn btn-outline" data-snooze-days="7">1 săptămână</button>
        <button class="btn btn-outline" data-snooze-days="30">1 lună</button>
      </div>
    `;
  } else if (m.type === 'qr') {
    const item = snap.itemById.get(m.itemId);
    title = `Etichetă QR — ${item.code}`;
    body = `
      <div class="qr-preview-box">
        ${makeQrSvg(item.code)}
        <strong>${esc(item.code)}</strong>
        <div>${esc(item.name)}</div>
        <small style="color:#6E7377">Zbor Hub Politehnica</small>
      </div>
      <div class="header-actions">
        <button class="btn btn-outline" id="btn-qr-png" style="flex:1">⬇ Descarcă PNG</button>
        <button class="btn btn-primary" id="btn-qr-print" style="flex:1">🖨 Printează</button>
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
              ${Object.entries(CAT_ICONS).map(([k, v]) => `<option value="${k}" ${(cat?.icon || 'box') === k ? 'selected' : ''}>${v.emoji} ${v.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>Salvează</button>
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
        <button class="btn btn-primary btn-block" type="submit" ${state.modalBusy ? 'disabled' : ''}>Salvează</button>
      </form>
    `;
  }

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <h2>${esc(title)}</h2>
          <button class="icon-btn" id="modal-close" type="button">✕</button>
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
  document.getElementById('btn-add-mobile')?.addEventListener('click', () => openModal({ type: 'item_form' }));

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
      render();
    };
  });
  document.querySelectorAll('[data-go-inv]').forEach((el) => {
    el.onclick = () => {
      state.invFilter = el.dataset.goInv;
      state.route = 'inventory';
      render();
    };
  });
  document.querySelectorAll('[data-open-item]').forEach((el) => {
    el.onclick = () => openModal({ type: 'item_detail', itemId: el.dataset.openItem });
  });
  document.querySelectorAll('[data-refill]').forEach((el) => {
    el.onclick = () => openModal({ type: 'move', itemId: el.dataset.refill, mode: 'in' });
  });
  document.querySelectorAll('[data-snooze]').forEach((el) => {
    el.onclick = () => openModal({ type: 'snooze', itemId: el.dataset.snooze });
  });
  document.querySelectorAll('[data-archive]').forEach((el) => {
    el.onclick = async () => {
      if (!confirm('Arhivezi acest obiect? Istoricul rămâne salvat.')) return;
      const { error } = await supabase.from('zbor_inv_items').update({ archived: true }).eq('id', el.dataset.archive);
      if (error) return toast(error.message, true);
      toast('Obiect arhivat.');
      await loadAll();
    };
  });
  document.querySelectorAll('[data-return-loan]').forEach((el) => {
    el.onclick = () => openModal({ type: 'return', loanId: el.dataset.returnLoan });
  });
  document.querySelectorAll('[data-del-loan]').forEach((el) => {
    el.onclick = async () => {
      if (!confirm('Ștergi acest împrumut din istoric?')) return;
      const { error } = await supabase.from('zbor_inv_loans').delete().eq('id', el.dataset.delLoan);
      if (error) return toast(error.message, true);
      toast('Împrumut șters.');
      await loadAll();
    };
  });

  ['btn-add-home', 'btn-add-inv'].forEach((id) =>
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

  // Inventory search & filters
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
  document.getElementById('inv-cat')?.addEventListener('change', (e) => {
    state.invCategory = e.target.value;
    render();
  });
  document.getElementById('inv-loc')?.addEventListener('change', (e) => {
    state.invLocation = e.target.value;
    render();
  });
  document.getElementById('inv-sort')?.addEventListener('change', (e) => {
    state.invSort = e.target.value;
    render();
  });
  document.querySelectorAll('[data-inv-filter]').forEach((el) => {
    el.onclick = () => {
      state.invFilter = el.dataset.invFilter;
      render();
    };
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
    el.onclick = async () => {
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
    el.onclick = async () => {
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
