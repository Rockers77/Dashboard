/* ==========================================================================
   iBox Lippo Plaza Kendari (X089) — Executive Sales Dashboard
   Vanilla ES6+ · Chart.js 4 · GSAP 3 · Lenis · SheetJS · IndexedDB
   ========================================================================== */

(() => {
  'use strict';

  const PILLAR_ORDER = ['iPhone', 'MacBook', 'iPad', 'Watch', 'Boltech', 'Medpoin', 'Telkomsel', 'Indosat', 'XL'];
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const MONTH_NAMES_FULL = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const CHART_PALETTE = {
    iPhone: '#f4f6fa',
    MacBook: '#38bdf8',
    iPad: '#818cf8',
    Watch: '#f59e0b',
    Boltech: '#22c55e',
    Medpoin: '#fb7185',
    Telkomsel: '#ef4444',
    Indosat: '#eab308',
    XL: '#0ea5e9',
    Accessories: '#64748b',
  };

  // Safe neutral colors (avoid purple on dark)
  CHART_PALETTE.iPad = '#94a3b8';

  const STORAGE_KEYS = {
    CONFIG: 'ibox_x089_config_v1',
    PHOTOS: 'ibox_x089_staff_photos_v1',
  };
  const IDB_NAME = 'ibox_x089_dashboard_db';
  const IDB_STORE = 'datasets';

  const state = {
    dataset: null,          // { meta, fields, records: [[date, pos, ero, brand, desc, type2, qty, price, disc, srp, gross, ig, ca, pillar, remark, fixed]] }
    config: null,           // default-config.json merged with localStorage
    photos: {},             // { [staffId or normName]: dataUrl }
    paymentData: null,      // { rows, fileName, uploadedAt }
    stockData: null,        // { rows, fileName, uploadedAt }
    activeSection: 'dashboard',
    activeMonth: '2026-12',
    metricMode: 'gross',    // 'gross' | 'srp'
    searchQuery: '',
    txFilterPillar: 'ALL',
    txFilterStaff: 'ALL',
    txPage: 1,
    txPageSize: 25,
    pendingUpload: null,    // { type, fileName, payload, summary }
    uploadTypeMode: 'auto',
    targetPhotoStaffId: null,
    charts: {},
    lenis: null,
    noticeDismissed: false,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ========================================================================
     1. UTILITIES & FORMATTERS
  ======================================================================== */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightText(str, query) {
    const safe = escapeHtml(str);
    if (!query) return safe;
    const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escapedQ})`, 'gi'), '<mark class="hl">$1</mark>');
  }

  function fmtRp(num, compact = false) {
    const n = Number(num) || 0;
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    if (compact) {
      if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toFixed(2).replace('.', ',')} M`;
      if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toFixed(1).replace('.', ',')} jt`;
      if (abs >= 1e3) return `${sign}Rp ${(abs / 1e3).toFixed(0)} rb`;
    }
    return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
  }

  function fmtRpShort(num) {
    return fmtRp(num, true);
  }

  function fmtNum(num) {
    return Math.round(Number(num) || 0).toLocaleString('id-ID');
  }

  function fmtPct(num, digits = 1) {
    if (!Number.isFinite(num)) return '0%';
    return `${num.toFixed(digits).replace('.', ',')}%`;
  }

  function fmtMonthLabel(ym, full = false) {
    if (!ym || !ym.includes('-')) return ym || '-';
    const [y, m] = ym.split('-').map(Number);
    const name = (full ? MONTH_NAMES_FULL : MONTH_NAMES)[(m || 1) - 1] || m;
    return `${name} ${y}`;
  }

  function fmtDateShort(iso) {
    if (!iso || iso.length < 10) return iso || '-';
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return `${String(d).padStart(2, '0')} ${MONTH_NAMES[(m || 1) - 1]} ${y}`;
  }

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function normEro(s) {
    return String(s || '').replace(/^\d+\s*-\s*/, '').trim();
  }

  function slugify(s) {
    return String(s || 'staff')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `staff-${Date.now()}`;
  }

  function makeFallbackAvatar(name) {
    const initials = String(name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
      <rect width="160" height="160" fill="#171b25"/>
      <circle cx="80" cy="80" r="76" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#e2e8f0" font-family="Plus Jakarta Sans, sans-serif" font-size="52" font-weight="700">${initials}</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function showToast(msg, type = 'ok', duration = 3400) {
    const wrap = $('#toastContainer');
    if (!wrap) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const iconName = type === 'ok' ? 'check-circle-2' : type === 'warn' ? 'alert-triangle' : 'alert-circle';
    const iconColor = type === 'ok' ? 'var(--ok)' : type === 'warn' ? 'var(--warn)' : 'var(--danger)';
    el.innerHTML = `<i data-lucide="${iconName}" style="width:16px;height:16px;color:${iconColor};flex-shrink:0;"></i><span>${escapeHtml(msg)}</span>`;
    wrap.appendChild(el);
    if (window.lucide) lucide.createIcons({ nodes: [el] });
    setTimeout(() => {
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /* ========================================================================
     2. INDEXEDDB & LOCALSTORAGE PERSISTENCE
  ======================================================================== */
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIdb();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbSet(key, val) {
    try {
      const db = await openIdb();
      if (!db) return false;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  async function idbDel(key) {
    try {
      const db = await openIdb();
      if (!db) return false;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  function loadConfig() {
    const base = cloneDeep(window.__IBOX_DEFAULT_CONFIG__ || {
      version: 1,
      storeName: 'iBox Lippo Plaza Kendari',
      siteCode: 'X089',
      sheetSyncUrl: '',
      metricMode: 'gross',
      includeInactiveInReport: true,
      elapsedDaysOverride: '',
      totalDaysOverride: '',
      monthlyTarget: 10643881000,
      pillarTargets: {},
      staff: [],
    });
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (raw) {
        const saved = JSON.parse(raw);
        return {
          ...base,
          ...saved,
          pillarTargets: { ...base.pillarTargets, ...(saved.pillarTargets || {}) },
          staff: Array.isArray(saved.staff) && saved.staff.length ? saved.staff : base.staff,
        };
      }
    } catch { /* ignore corrupt config */ }
    return base;
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(state.config));
    } catch {
      showToast('Gagal menyimpan pengaturan ke browser storage.', 'warn');
    }
  }

  function loadPhotos() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.PHOTOS) || '{}') || {};
    } catch {
      return {};
    }
  }

  function savePhotos() {
    try {
      localStorage.setItem(STORAGE_KEYS.PHOTOS, JSON.stringify(state.photos));
    } catch {
      showToast('Ukuran foto melebihi kuota localStorage. Gunakan gambar yang lebih kecil.', 'warn');
    }
  }

  /* ========================================================================
     3. ROBUST PARSER (Excel / CSV / Google Sheets)
  ======================================================================== */
  function parseSmartNumber(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val === null || val === undefined) return NaN;
    let s = String(val).trim();
    if (!s || s.includes('#')) return NaN;
    s = s.replace(/Rp\.?/gi, '').replace(/\s+/g, '');
    // Scientific notation with comma decimal (e.g. -2,20E+07)
    if (/^-?\d+,\d+[eE][+-]?\d+$/.test(s)) {
      return Number(s.replace(',', '.'));
    }
    if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
      return Number(s);
    }
    // Both dot and comma
    if (s.includes('.') && s.includes(',')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (s.includes('.')) {
      const parts = s.split('.');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
        s = s.replace(/\./g, '');
      }
    } else if (s.includes(',')) {
      const parts = s.split(',');
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
        s = s.replace(/,/g, '');
      } else {
        s = s.replace(',', '.');
      }
    }
    const num = Number(s);
    return Number.isFinite(num) ? num : NaN;
  }

  function parseSmartDate(val) {
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (typeof val === 'number' && val > 20000 && val < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(val) * 86400000);
      return dt.toISOString().slice(0, 10);
    }
    const s = String(val || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
      let d = Number(m[1]);
      let mo = Number(m[2]);
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) [d, mo] = [mo, d];
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return '';
  }

  function inferCatAndPillar(igRaw, ig2Raw, caRaw, descRaw, igDescRaw, brandRaw) {
    let ig = String(igRaw || '').trim();
    let ig2 = String(ig2Raw || '').trim();
    let ca = String(caRaw || '').trim();
    const du = String(descRaw || '').toUpperCase();
    const idu = String(igDescRaw || '').toUpperCase();
    const bu = String(brandRaw || '').toUpperCase();

    if (!ca || ca === '#N/A') {
      if (du.startsWith('PO ')) {
        ig = 'PO'; ig2 = 'PO'; ca = 'iPhone';
      } else if (du.includes('TECPRO') || idu.includes('REPCONT')) {
        ig = 'Boltech'; ig2 = 'Boltech'; ca = 'Other';
      } else if (idu.includes('SP-POSTPAID') || idu.includes('SP-PREPAID')) {
        ig = 'Operator'; ig2 = 'Operator'; ca = 'Other';
      } else if (du.includes('IPHONE') && !/(CASE|TG |GLASS|TEMPERED|COVER|SKIN|CABLE|ADAPTER|RING|LENS)/.test(du)) {
        ig = 'Device'; ig2 = 'Handphone'; ca = 'iPhone';
      } else if (du.includes('IPAD') && !/(CASE|TG |GLASS|PENCIL|KEYBOARD|FOLIO|COVER)/.test(du)) {
        ig = 'Device'; ig2 = 'Tablet'; ca = 'iPad';
      } else if ((du.includes('MACBOOK') || du.startsWith('MBA ') || du.startsWith('MBP ')) && !/(CASE|SLEEVE|HUB|ADAPTER)/.test(du)) {
        ig = 'Device'; ig2 = 'Laptop'; ca = 'MacBook';
      } else if ((du.includes('APPLE WATCH') || du.startsWith('AW ')) && !/(BAND|STRAP|CASE|TG |CHARGER)/.test(du)) {
        ig = 'Device'; ig2 = 'IOT'; ca = 'Watch';
      } else {
        ig = ig && ig !== '#N/A' ? ig : 'Accessories';
        ig2 = ig2 && ig2 !== '#N/A' ? ig2 : 'Accessories';
        ca = 'Accessories';
      }
    }

    let pillar = 'Accessories';
    if (ig === 'Boltech' || bu.includes('TECPRO') || du.includes('TECPRO') || idu.includes('REPCONT')) {
      pillar = 'Boltech';
    } else if (bu.includes('MEDPOIN') || du.startsWith('MED ')) {
      pillar = 'Medpoin';
    } else if (ig === 'Operator' || idu.includes('SP-POSTPAID') || idu.includes('SP-PREPAID')) {
      if (bu.includes('TELKOMSEL') || idu.includes('TSEL') || du.includes('HALO') || du.includes('SIMPATI')) pillar = 'Telkomsel';
      else if (bu.includes('INDOSAT') || idu.includes('ISAT') || du.includes('PLATINUM') || du.includes('IM3')) pillar = 'Indosat';
      else if (bu.includes('XL') || idu.includes('XL') || du.includes('MYPRIO')) pillar = 'XL';
      else pillar = 'Operator Other';
    } else if (ca === 'MacBook' || ca === 'iMac') pillar = 'MacBook';
    else if (ca === 'iPad') pillar = 'iPad';
    else if (ca === 'iPhone') pillar = 'iPhone';
    else if (ca === 'Watch') pillar = 'Watch';

    return { ig, ig2, ca, pillar };
  }

  function findCol(headers, candidates) {
    const normHeaders = headers.map((h) => normKey(h));
    for (const c of candidates) {
      const idx = normHeaders.indexOf(normKey(c));
      if (idx !== -1) return idx;
    }
    for (const c of candidates) {
      const nc = normKey(c);
      const idx = normHeaders.findIndex((h) => h.includes(nc));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function detectUploadType(headers) {
    const nh = headers.map(normKey);
    if (nh.some((h) => h.includes('bankname') || h.includes('mainissuer') || h.includes('amountmainissuer'))) return 'payment';
    if (nh.some((h) => h.includes('onhand') || h.includes('unrestricted') || h.includes('stockqty') || h === 'stock' || h === 'stok')) return 'stock';
    if (nh.some((h) => h.includes('orderdate') || h.includes('articledesc') || h === 'ero' || h === 'srp')) return 'sales';
    return 'sales';
  }

  function parseSalesRows(matrix, sourceName) {
    const header = (matrix[0] || []).map((c) => String(c || '').trim());
    const cDate = findCol(header, ['Order Date', 'Tanggal', 'Date', 'Transaction Date']);
    const cPos = findCol(header, ['POS', 'POS Number', 'No POS', 'Order Number']);
    const cEro = findCol(header, ['ERO', 'Staff', 'Nama Staff', 'Sales']);
    const cBrand = findCol(header, ['Brand', 'Merk']);
    const cDesc = findCol(header, ['Article Desc', 'Product', 'Deskripsi', 'Article']);
    const cType2 = findCol(header, ['Type 2', 'Type', 'Tipe']);
    const cQty = findCol(header, ['Quantity', 'Qty', 'Jumlah']);
    const cPrice = findCol(header, ['Price', 'Harga']);
    const cDisc = findCol(header, ['Discount', 'Diskon']);
    const cSrp = findCol(header, ['SRP', 'Net Sales', 'Total']);
    const cGross = findCol(header, ['Gross', 'DPP']);
    const cIg = findCol(header, ['Item Group', 'Group']);
    const cIg2 = findCol(header, ['Item Group 2']);
    const cIgDesc = findCol(header, ['item_group_desc', 'Group Desc']);
    const cCa = findCol(header, ['Cat Apple', 'Category', 'Kategori']);
    const cRemark = findCol(header, ['Remark', 'Catatan', 'Note']);

    const records = [];
    let fixedGrossRows = 0;

    for (let i = 1; i < matrix.length; i++) {
      const row = matrix[i];
      if (!row || !row.length) continue;
      const dateStr = parseSmartDate(cDate >= 0 ? row[cDate] : '');
      if (!dateStr) continue;
      const ero = normEro(cEro >= 0 ? row[cEro] : 'Unknown');
      const brand = String(cBrand >= 0 ? row[cBrand] || '' : '').trim();
      const desc = String(cDesc >= 0 ? row[cDesc] || '' : '').trim();
      const type2 = String(cType2 >= 0 ? row[cType2] || '' : '').trim() || desc;
      const qtyRaw = parseSmartNumber(cQty >= 0 ? row[cQty] : 1);
      const qty = Number.isFinite(qtyRaw) ? Math.round(qtyRaw) : 1;
      const priceRaw = parseSmartNumber(cPrice >= 0 ? row[cPrice] : 0);
      const discRaw = parseSmartNumber(cDisc >= 0 ? row[cDisc] : 0);
      const srpRaw = parseSmartNumber(cSrp >= 0 ? row[cSrp] : 0);
      const grossRaw = parseSmartNumber(cGross >= 0 ? row[cGross] : NaN);

      const srp = Number.isFinite(srpRaw) ? Math.round(srpRaw) : (Number.isFinite(priceRaw) ? Math.round(priceRaw - (discRaw || 0)) : 0);
      let gross = 0;
      let fixed = 0;
      if (Number.isFinite(grossRaw)) {
        gross = Math.round(grossRaw);
      } else {
        gross = Math.round(srp / 1.11);
        fixed = 1;
        fixedGrossRows += 1;
      }

      const { ig, ca, pillar } = inferCatAndPillar(
        cIg >= 0 ? row[cIg] : '',
        cIg2 >= 0 ? row[cIg2] : '',
        cCa >= 0 ? row[cCa] : '',
        desc,
        cIgDesc >= 0 ? row[cIgDesc] : '',
        brand
      );

      records.push([
        dateStr,
        String(cPos >= 0 ? row[cPos] || '' : '').trim(),
        ero,
        brand,
        desc,
        type2,
        qty,
        Number.isFinite(priceRaw) ? Math.round(priceRaw) : 0,
        Number.isFinite(discRaw) ? Math.round(discRaw) : 0,
        srp,
        gross,
        ig,
        ca,
        pillar,
        String(cRemark >= 0 ? row[cRemark] || '' : '').trim(),
        fixed,
      ]);
    }

    records.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const months = Array.from(new Set(records.map((r) => r[0].slice(0, 7)))).sort();
    const latestDate = records.length ? records[records.length - 1][0] : '';

    return {
      meta: {
        storeName: state.config?.storeName || 'iBox Lippo Plaza Kendari',
        siteCode: state.config?.siteCode || 'X089',
        source: sourceName,
        generatedAt: new Date().toISOString(),
        totalRows: records.length,
        fixedGrossRows,
        months,
        defaultMonth: months[months.length - 1] || state.activeMonth,
        latestDate,
      },
      fields: ['date', 'pos', 'ero', 'brand', 'desc', 'type2', 'qty', 'price', 'disc', 'srp', 'gross', 'ig', 'ca', 'pillar', 'remark', 'fixed'],
      records,
    };
  }

  function parsePaymentRows(matrix, fileName) {
    const header = (matrix[0] || []).map((c) => String(c || '').trim());
    const cBank = findCol(header, ['Bank Name', 'Bank', 'Method Description', 'Method', 'Payment']);
    const cIssuer = findCol(header, ['Main Issuer Desc.', 'Issuer Desc', 'Issuer', 'Provider']);
    const cAmount = findCol(header, ['Amount main Issuer', 'Amount', 'Nominal', 'Total', 'Nilai']);
    const cDate = findCol(header, ['Transaction Date', 'Order Date', 'Date', 'Tanggal']);
    const cPos = findCol(header, ['POS Number / Order Number', 'POS', 'Order Number']);

    const rows = [];
    for (let i = 1; i < matrix.length; i++) {
      const r = matrix[i];
      if (!r || !r.length) continue;
      const amt = parseSmartNumber(cAmount >= 0 ? r[cAmount] : 0);
      if (!Number.isFinite(amt) || amt === 0) continue;
      const bank = String(cBank >= 0 ? r[cBank] || '' : '').trim() || String(cIssuer >= 0 ? r[cIssuer] || '' : '').trim() || 'Lainnya';
      const issuer = String(cIssuer >= 0 ? r[cIssuer] || '' : '').trim() || bank;
      rows.push({
        date: parseSmartDate(cDate >= 0 ? r[cDate] : ''),
        pos: String(cPos >= 0 ? r[cPos] || '' : '').trim(),
        bank,
        issuer,
        amount: Math.round(amt),
      });
    }
    return { rows, fileName, uploadedAt: new Date().toISOString() };
  }

  function parseStockRows(matrix, fileName) {
    const header = (matrix[0] || []).map((c) => String(c || '').trim());
    const cSku = findCol(header, ['Material', 'SKU', 'Article', 'Kode']);
    const cDesc = findCol(header, ['Article Desc', 'Material Description', 'Description', 'Produk', 'Nama Barang']);
    const cQty = findCol(header, ['Unrestricted', 'On Hand', 'Stock Qty', 'Stock', 'Stok', 'Qty', 'Available']);
    const rows = [];
    for (let i = 1; i < matrix.length; i++) {
      const r = matrix[i];
      if (!r || !r.length) continue;
      const desc = String(cDesc >= 0 ? r[cDesc] || '' : '').trim();
      const sku = String(cSku >= 0 ? r[cSku] || '' : '').trim();
      if (!desc && !sku) continue;
      const qty = parseSmartNumber(cQty >= 0 ? r[cQty] : 0);
      rows.push({
        sku: sku || '-',
        desc: desc || sku,
        onHand: Number.isFinite(qty) ? Math.round(qty) : 0,
      });
    }
    return { rows, fileName, uploadedAt: new Date().toISOString() };
  }

  /* ========================================================================
     4. ANALYTICS ENGINE (MtD, Estimasi, %Est, GAP, Target Daily, Insight)
  ======================================================================== */
  function getVal(rec) {
    return state.metricMode === 'srp' ? rec[9] : rec[10];
  }

  function getDaysMeta(monthStr, monthRecords) {
    const [y, m] = monthStr.split('-').map(Number);
    const calendarTotal = new Date(y, m, 0).getDate();
    const overrideTotal = Number(state.config.totalDaysOverride);
    const totalDays = overrideTotal >= 1 && overrideTotal <= 31 ? overrideTotal : calendarTotal;

    const latestMonthDate = monthRecords.reduce((max, r) => (r[0] > max ? r[0] : max), '');
    const autoElapsed = latestMonthDate ? Number(latestMonthDate.slice(8, 10)) : 1;
    const overrideElapsed = Number(state.config.elapsedDaysOverride);
    const elapsedDays = overrideElapsed >= 1 && overrideElapsed <= totalDays ? overrideElapsed : Math.min(autoElapsed, totalDays);
    const remainingDays = Math.max(0, totalDays - elapsedDays);

    return { totalDays, elapsedDays, remainingDays, latestMonthDate };
  }

  function calcKpi(mtd, target, elapsedDays, totalDays, remainingDays) {
    const est = elapsedDays > 0 ? (mtd / elapsedDays) * totalDays : 0;
    const pctEst = target > 0 ? (est / target) * 100 : 0;
    const pctMtd = target > 0 ? (mtd / target) * 100 : 0;
    const gap = mtd - target;
    const targetDaily = remainingDays > 0 ? Math.max(0, (target - mtd) / remainingDays) : 0;
    const avgDaily = elapsedDays > 0 ? mtd / elapsedDays : 0;
    return { mtd, target, est, pctEst, pctMtd, gap, targetDaily, avgDaily };
  }

  function generateInsight(kpi, label, remainingDays, isStore = false) {
    if (!kpi.target || kpi.target <= 0) {
      return { level: 'info', badge: 'No Target', text: `Belum ada target untuk ${label}. Atur di Settings.` };
    }
    const idealPct = isStore ? 100 : 100;
    if (kpi.pctMtd >= 100) {
      return {
        level: 'ok',
        badge: 'Achieved',
        text: `Sudah tembus target (${fmtPct(kpi.pctMtd, 0)} MtD). Surplus ${fmtRpShort(Math.abs(kpi.gap))}.`,
      };
    }
    if (kpi.pctEst >= 100) {
      return {
        level: 'ok',
        badge: 'On Track',
        text: `Proyeksi ${fmtPct(kpi.pctEst, 0)} — pertahankan pace ${fmtRpShort(kpi.avgDaily)}/hari.`,
      };
    }
    if (kpi.pctEst >= 80) {
      const remNote = remainingDays > 0 ? `butuh ${fmtRpShort(kpi.targetDaily)}/hari` : 'bulan selesai';
      return {
        level: 'warn',
        badge: 'Perlu Push',
        text: `Hampir on track (${fmtPct(kpi.pctEst, 0)}). Sisa ${remainingDays} hari, ${remNote}.`,
      };
    }
    if (kpi.pctEst >= 55) {
      const mult = kpi.avgDaily > 0 ? (kpi.targetDaily / kpi.avgDaily).toFixed(1) : '-';
      return {
        level: 'warn',
        badge: 'Tertinggal',
        text: `Pace ${fmtRpShort(kpi.avgDaily)}/hari perlu naik ${mult}× ke ${fmtRpShort(kpi.targetDaily)}/hari.`,
      };
    }
    return {
      level: 'danger',
      badge: 'Kritis',
      text: `Proyeksi ${fmtPct(kpi.pctEst, 0)}. Prioritaskan akselerasi ${fmtRpShort(kpi.targetDaily)}/hari.`,
    };
  }

  function getPrevMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    const dt = new Date(y, m - 2, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  }

  function computeAnalytics() {
    const allRecords = state.dataset?.records || [];
    const monthStr = state.activeMonth;
    const prevMonthStr = getPrevMonth(monthStr);
    const monthRecordsAll = allRecords.filter((r) => r[0].startsWith(monthStr));
    const prevRecords = allRecords.filter((r) => r[0].startsWith(prevMonthStr));

    // Optionally exclude inactive staff from calculations
    const activeNamesNorm = new Set((state.config.staff || []).filter((s) => s.active !== false).map((s) => normKey(s.name)));
    const monthRecords = state.config.includeInactiveInReport
      ? monthRecordsAll
      : monthRecordsAll.filter((r) => activeNamesNorm.has(normKey(r[2])));

    const { totalDays, elapsedDays, remainingDays, latestMonthDate } = getDaysMeta(monthStr, monthRecords);

    // Overall totals
    let mtd = 0;
    let totalQty = 0;
    let totalDisc = 0;
    const posSet = new Set();
    let deviceQty = 0;
    let boltechQty = 0;

    const byDay = {};
    const byPillar = {};
    const byCatApple = {};
    const byStaff = {};
    const byProduct = {};

    for (const r of monthRecords) {
      const val = getVal(r);
      const qty = r[6];
      const disc = r[8];
      const date = r[0];
      const pos = r[1];
      const ero = r[2] || 'Unknown';
      const brand = r[3] || 'Other';
      const type2 = r[5] || r[4];
      const ig = r[11];
      const ca = r[12] || 'Accessories';
      const pillar = r[13] || 'Accessories';

      mtd += val;
      totalQty += qty;
      totalDisc += disc;
      if (pos) posSet.add(pos);
      if (ig === 'Device') deviceQty += qty;
      if (pillar === 'Boltech') boltechQty += qty;

      byDay[date] = (byDay[date] || 0) + val;

      if (!byPillar[pillar]) byPillar[pillar] = { mtd: 0, qty: 0, srp: 0, gross: 0 };
      byPillar[pillar].mtd += val;
      byPillar[pillar].qty += qty;
      byPillar[pillar].srp += r[9];
      byPillar[pillar].gross += r[10];

      const catKey = ['iPhone', 'MacBook', 'iPad', 'Watch'].includes(ca) ? ca : (pillar === 'Boltech' ? 'Boltech' : (['Telkomsel', 'Indosat', 'XL'].includes(pillar) ? 'Operator' : 'Accessories'));
      byCatApple[catKey] = (byCatApple[catKey] || 0) + val;

      if (!byStaff[ero]) {
        byStaff[ero] = { name: ero, mtd: 0, qty: 0, pos: new Set(), deviceQty: 0, boltechQty: 0, days: new Set(), pillars: {} };
      }
      byStaff[ero].mtd += val;
      byStaff[ero].qty += qty;
      if (pos) byStaff[ero].pos.add(pos);
      byStaff[ero].days.add(date);
      if (ig === 'Device') byStaff[ero].deviceQty += qty;
      if (pillar === 'Boltech') byStaff[ero].boltechQty += qty;
      byStaff[ero].pillars[pillar] = (byStaff[ero].pillars[pillar] || 0) + val;

      const pKey = `${type2}||${brand}||${pillar}`;
      if (!byProduct[pKey]) byProduct[pKey] = { name: type2, brand, pillar, qty: 0, val: 0 };
      byProduct[pKey].qty += qty;
      byProduct[pKey].val += val;
    }

    const prevMtd = prevRecords.reduce((acc, r) => acc + getVal(r), 0);
    const storeTarget = Number(state.config.monthlyTarget) || 0;
    const storeKpi = calcKpi(mtd, storeTarget, elapsedDays, totalDays, remainingDays);
    const storeInsight = generateInsight(storeKpi, 'Toko Overall', remainingDays, true);

    // Pillar rows
    const pillarRows = PILLAR_ORDER.map((pillar) => {
      const target = Number(state.config.pillarTargets?.[pillar]) || 0;
      const d = byPillar[pillar] || { mtd: 0, qty: 0 };
      const kpi = calcKpi(d.mtd, target, elapsedDays, totalDays, remainingDays);
      const insight = generateInsight(kpi, pillar, remainingDays);
      return { pillar, qty: d.qty, ...kpi, insight };
    });

    const accessoriesData = byPillar.Accessories || { mtd: 0, qty: 0 };

    // Staff rows (configured active staff + optionally historical extra)
    const configuredStaff = (state.config.staff || []).filter((s) => s.active !== false);
    const totalWeight = configuredStaff.reduce((acc, s) => acc + (Number(s.weight) || 0), 0) || 100;
    const matchedNorm = new Set();

    const staffRows = configuredStaff.map((s) => {
      const nk = normKey(s.name);
      matchedNorm.add(nk);
      const actualKey = Object.keys(byStaff).find((k) => normKey(k) === nk);
      const st = actualKey ? byStaff[actualKey] : { mtd: 0, qty: 0, pos: new Set(), deviceQty: 0, boltechQty: 0, days: new Set(), pillars: {} };
      const weight = Number(s.weight) || 0;
      const indTarget = storeTarget * (weight / totalWeight);
      const kpi = calcKpi(st.mtd, indTarget, elapsedDays, totalDays, remainingDays);
      const ar = st.deviceQty > 0 ? (st.boltechQty / st.deviceQty) * 100 : 0;
      const insight = generateInsight(kpi, s.name.split(' ')[0], remainingDays);
      return {
        id: s.id || slugify(s.name),
        name: s.name,
        role: s.role || 'ERO',
        defaultPhoto: s.photo || '',
        weight,
        active: true,
        qty: st.qty,
        posCount: st.pos.size,
        activeDays: st.days.size,
        deviceQty: st.deviceQty,
        boltechQty: st.boltechQty,
        boltechAr: ar,
        pillars: st.pillars,
        ...kpi,
        insight,
      };
    });

    staffRows.sort((a, b) => b.mtd - a.mtd);
    const extraStaff = Object.values(byStaff)
      .filter((s) => !matchedNorm.has(normKey(s.name)) && s.mtd !== 0)
      .sort((a, b) => b.mtd - a.mtd);

    // Monthly 6-month trend
    const months = (state.dataset?.meta?.months || [monthStr]).slice(-6);
    const monthlyTrend = months.map((ym) => {
      const recs = allRecords.filter((r) => r[0].startsWith(ym));
      const posU = new Set(recs.map((r) => r[1]).filter(Boolean));
      return {
        month: ym,
        label: fmtMonthLabel(ym),
        val: recs.reduce((acc, r) => acc + getVal(r), 0),
        qty: recs.reduce((acc, r) => acc + r[6], 0),
        pos: posU.size,
      };
    });

    // Daily series (1..elapsedDays)
    const dailyLabels = [];
    const dailyVals = [];
    const dailyCum = [];
    const dailyIdeal = [];
    let running = 0;
    const idealPerDay = totalDays > 0 ? storeTarget / totalDays : 0;
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${monthStr}-${String(d).padStart(2, '0')}`;
      dailyLabels.push(String(d).padStart(2, '0'));
      const val = byDay[iso] || 0;
      if (d <= elapsedDays) {
        dailyVals.push(val);
        running += val;
        dailyCum.push(running);
      } else {
        dailyVals.push(null);
        dailyCum.push(null);
      }
      dailyIdeal.push(Math.round(idealPerDay * d));
    }

    // Remark breakdown (for Payment section)
    const remarkRows = monthRecords
      .filter((r) => r[14] && r[14].trim().length > 0)
      .map((r) => {
        const rm = r[14].toUpperCase();
        let cat = 'Lainnya';
        if (rm.includes('CCLN')) cat = 'CCLN';
        else if (rm.includes('REDEEM')) cat = 'Redeem Point';
        else if (rm.includes('PRE ORDER') || rm.includes('PREORDER')) cat = 'Pre-Order';
        else if (rm.includes('SALAH PAYMENT') || rm.includes('SALAH ISSUER') || rm.includes('SALAH PILIH')) cat = 'Koreksi Payment';
        else if (rm.includes('SALAH TYPE')) cat = 'Koreksi Type';
        else if (rm.includes('VOUCHER')) cat = 'Voucher';
        return { date: r[0], pos: r[1], ero: r[2], product: r[5] || r[4], cat, detail: r[14], val: getVal(r) };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const products = Object.values(byProduct).sort((a, b) => b.val - a.val);
    const boltechAr = deviceQty > 0 ? (boltechQty / deviceQty) * 100 : 0;
    const aov = posSet.size > 0 ? mtd / posSet.size : 0;
    const vsLastMonth = prevMtd > 0 ? ((storeKpi.est - prevMtd) / prevMtd) * 100 : null;

    return {
      monthStr,
      monthRecords,
      totalDays,
      elapsedDays,
      remainingDays,
      latestMonthDate,
      mtd,
      totalQty,
      totalDisc,
      posCount: posSet.size,
      deviceQty,
      boltechQty,
      boltechAr,
      aov,
      prevMtd,
      vsLastMonth,
      storeTarget,
      storeKpi,
      storeInsight,
      pillarRows,
      accessoriesData,
      staffRows,
      extraStaff,
      totalWeight,
      byCatApple,
      dailyLabels,
      dailyVals,
      dailyCum,
      dailyIdeal,
      monthlyTrend,
      products,
      remarkRows,
    };
  }

  /* ========================================================================
     5. RENDER FUNCTIONS
  ======================================================================== */
  function getStaffPhoto(staff) {
    return state.photos[staff.id] || state.photos[normKey(staff.name)] || staff.defaultPhoto || makeFallbackAvatar(staff.name);
  }

  function renderAll(animate = false) {
    if (!state.dataset) return;
    const a = computeAnalytics();
    state.lastAnalytics = a;

    updateSidebarMeta(a);
    renderMonthDropdown();
    renderDataNotice();
    renderDashboardSection(a);
    renderPerformanceSection(a);
    renderStaffSection(a);
    renderPaymentSection(a);
    renderStockSection(a);
    updateSearchFilterBanner();

    if (window.lucide) lucide.createIcons();
    if (animate) triggerSectionAnimation();
  }

  function updateSidebarMeta(a) {
    const [y, m] = a.monthStr.split('-').map(Number);
    const badge = $('#navBadgeMonth');
    if (badge) badge.textContent = (MONTH_NAMES[(m || 1) - 1] || 'DES').toUpperCase();
    const staffBadge = $('#navBadgeStaff');
    if (staffBadge) staffBadge.textContent = String(a.staffRows.length);

    const src = $('#dataSourceLabel');
    if (src) src.textContent = state.dataset.meta?.source || 'Google Sheets · Default';
    const ts = $('#syncTimestampLabel');
    if (ts) ts.textContent = `Data s/d ${fmtDateShort(state.dataset.meta?.latestDate || a.latestMonthDate)}`;
    const rc = $('#syncRowCountLabel');
    if (rc) {
      const fixedNote = state.dataset.meta?.fixedGrossRows ? ` · ${state.dataset.meta.fixedGrossRows} Gross auto-fix` : '';
      rc.textContent = `${fmtNum(state.dataset.meta?.totalRows || 0)} transaksi${fixedNote}`;
    }

    const storageText = $('#storageSummaryText');
    if (storageText) {
      const parts = [`Sales: ${fmtNum(state.dataset.records.length)} baris (${state.dataset.meta?.source || 'default'})`];
      if (state.paymentData) parts.push(`Payment: ${fmtNum(state.paymentData.rows.length)} baris`);
      if (state.stockData) parts.push(`Stock: ${fmtNum(state.stockData.rows.length)} SKU`);
      storageText.textContent = parts.join(' · ');
    }
  }

  function renderMonthDropdown() {
    const sel = $('#monthSelect');
    if (!sel) return;
    const months = state.dataset.meta?.months || [state.activeMonth];
    const currentHtml = sel.innerHTML;
    const targetHtml = months
      .slice()
      .reverse()
      .map((ym) => `<option value="${ym}" ${ym === state.activeMonth ? 'selected' : ''}>${fmtMonthLabel(ym)}</option>`)
      .join('');
    if (currentHtml !== targetHtml) sel.innerHTML = targetHtml;
    else sel.value = state.activeMonth;
  }

  function renderDataNotice() {
    const banner = $('#dataNoticeBanner');
    const txt = $('#dataNoticeText');
    if (!banner || !txt) return;
    const fixed = state.dataset.meta?.fixedGrossRows || 0;
    if (fixed > 0 && !state.noticeDismissed) {
      txt.innerHTML = `Terdeteksi <strong>${fixed} baris</strong> kolom <code>Gross</code> bernilai <code>##########</code> di sumber data (tgl 19 Des 2026) — telah dikoreksi otomatis menggunakan rumus <code>SRP ÷ 1,11</code> (PPN 11%).`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  /* ---- Section 1: Dashboard ---- */
  function renderDashboardSection(a) {
    $('#heroPeriodLabel').textContent = `Periode ${fmtMonthLabel(a.monthStr, true)} · Hari ke-${a.elapsedDays} dari ${a.totalDays} (Sisa ${a.remainingDays} hari)`;
    $('#heroBasisLabel').textContent = state.metricMode === 'srp' ? 'SRP (inc. PPN)' : 'Gross (ex-PPN)';
    $('#heroElapsedLabel').textContent = `${a.elapsedDays} / ${a.totalDays}`;
    const statusEl = $('#heroStatusLabel');
    statusEl.textContent = a.storeInsight.badge;
    statusEl.className = `chip-value text-${a.storeInsight.level === 'ok' ? 'ok' : a.storeInsight.level === 'warn' ? 'warn' : 'danger'}`;

    // KPI Cards
    $('#kpiMtdValue').textContent = fmtRp(a.storeKpi.mtd);
    $('#kpiMtdSub').textContent = `${fmtNum(a.posCount)} POS · ${fmtNum(a.totalQty)} unit`;
    const deltaEl = $('#kpiMtdDelta');
    deltaEl.textContent = `${fmtPct(a.storeKpi.pctMtd, 1)} Target`;
    deltaEl.className = `kpi-delta text-${a.storeKpi.pctMtd >= (a.elapsedDays / a.totalDays) * 100 ? 'ok' : 'warn'}`;
    const mtdBar = $('#kpiMtdBar');
    mtdBar.style.width = `${Math.min(100, Math.max(0, a.storeKpi.pctMtd))}%`;

    $('#kpiEstValue').textContent = fmtRp(a.storeKpi.est);
    const estBadge = $('#kpiEstPctBadge');
    estBadge.textContent = fmtPct(a.storeKpi.pctEst, 1);
    estBadge.className = `kpi-badge ${a.storeInsight.level}`;
    $('#kpiTargetSub').textContent = `Target: ${fmtRpShort(a.storeTarget)}`;
    $('#kpiEstPaceLabel').textContent = `Run-rate ${fmtRpShort(a.storeKpi.avgDaily)}/hr`;
    const estBar = $('#kpiEstBar');
    estBar.style.width = `${Math.min(100, Math.max(0, a.storeKpi.pctEst))}%`;
    estBar.className = `kpi-progress-bar ${a.storeInsight.level}`;

    $('#kpiGapValue').textContent = fmtRp(a.storeKpi.gap);
    $('#kpiGapValue').className = `kpi-value mono ${a.storeKpi.gap >= 0 ? 'text-ok' : 'text-danger'}`;
    $('#kpiGapSub').textContent = a.storeKpi.gap >= 0 ? 'Surplus melampaui target' : 'Sisa kekurangan target';
    const gapPct = a.storeTarget > 0 ? (a.storeKpi.gap / a.storeTarget) * 100 : 0;
    $('#kpiGapPct').textContent = `${gapPct > 0 ? '+' : ''}${fmtPct(gapPct, 1)}`;
    $('#kpiGapPct').className = `kpi-delta ${a.storeKpi.gap >= 0 ? 'text-ok' : 'text-danger'}`;
    $('#kpiGapBar').style.width = `${Math.min(100, Math.abs(gapPct))}%`;

    $('#kpiDailyValue').textContent = fmtRp(a.storeKpi.targetDaily);
    $('#kpiAvgDailySub').textContent = `Avg MtD: ${fmtRpShort(a.storeKpi.avgDaily)} / hari`;
    const dailyRatio = a.storeKpi.avgDaily > 0 ? (a.storeKpi.targetDaily / a.storeKpi.avgDaily) : 0;
    const drEl = $('#kpiDailyRatio');
    drEl.textContent = a.storeKpi.targetDaily <= 0 ? 'Tercapai' : `${dailyRatio.toFixed(1)}× avg`;
    drEl.className = `kpi-delta ${a.storeKpi.targetDaily <= a.storeKpi.avgDaily ? 'text-ok' : 'text-warn'}`;
    $('#kpiDailyBar').style.width = `${Math.min(100, a.storeKpi.targetDaily > 0 ? (a.storeKpi.avgDaily / a.storeKpi.targetDaily) * 100 : 100)}%`;

    // Executive Auto-Insight
    const execBadge = $('#execInsightBadge');
    execBadge.textContent = a.storeInsight.badge;
    execBadge.className = `status-badge ${a.storeInsight.level}`;
    const bestPillar = a.pillarRows.slice().sort((x, y) => y.pctEst - x.pctEst)[0];
    const weakPillar = a.pillarRows.filter((p) => p.target > 0).sort((x, y) => x.pctEst - y.pctEst)[0];
    const topStaff = a.staffRows[0];

    $('#execInsightSummary').innerHTML = `
      Realisasi MtD ${fmtMonthLabel(a.monthStr, true)} mencapai <strong>${fmtRp(a.mtd)}</strong> (${fmtPct(a.storeKpi.pctMtd, 1)} dari target ${fmtRpShort(a.storeTarget)}),
      dengan proyeksi akhir bulan <strong>${fmtRpShort(a.storeKpi.est)} (${fmtPct(a.storeKpi.pctEst, 1)})</strong>.
      ${a.storeKpi.gap < 0 && a.remainingDays > 0
        ? `Dibutuhkan run-rate <strong>${fmtRpShort(a.storeKpi.targetDaily)}/hari</strong> selama ${a.remainingDays} hari tersisa untuk menutup GAP.`
        : 'Target toko telah terlampaui secara keseluruhan.'}
    `;

    const bullets = [];
    if (bestPillar) bullets.push({ lvl: 'ok', txt: `<strong>Pillar Terkuat:</strong> ${escapeHtml(bestPillar.pillar)} (${fmtPct(bestPillar.pctEst, 0)} Est · ${fmtRpShort(bestPillar.mtd)}).` });
    if (weakPillar) bullets.push({ lvl: 'danger', txt: `<strong>Perlu Fokus:</strong> ${escapeHtml(weakPillar.pillar)} (${fmtPct(weakPillar.pctEst, 0)} Est · GAP ${fmtRpShort(weakPillar.gap)}).` });
    if (topStaff) bullets.push({ lvl: 'info', txt: `<strong>Top ERO:</strong> ${escapeHtml(topStaff.name)} dengan ${fmtRpShort(topStaff.mtd)} (${fmtPct(topStaff.pctEst, 0)} Est).` });
    bullets.push({
      lvl: a.boltechAr >= 30 ? 'ok' : 'warn',
      txt: `<strong>Boltech AR:</strong> ${fmtPct(a.boltechAr, 1)} (${a.boltechQty} dari ${a.deviceQty} unit device terjual).`,
    });
    $('#execInsightBullets').innerHTML = bullets
      .map((b) => `<div class="insight-bullet"><span class="bullet-dot ${b.lvl}"></span><div>${b.txt}</div></div>`)
      .join('');

    // Mini KPIs
    $('#miniBoltechAr').textContent = fmtPct(a.boltechAr, 1);
    $('#miniBoltechQty').textContent = `${a.boltechQty} / ${a.deviceQty} device`;
    $('#miniAovVal').textContent = fmtRpShort(a.aov);
    $('#miniPosCount').textContent = `${fmtNum(a.posCount)} POS`;
    $('#miniTopStaff').textContent = topStaff ? topStaff.name : '-';
    $('#miniTopStaffVal').textContent = topStaff ? fmtRpShort(topStaff.mtd) : '-';

    // Peak tag
    const validDays = a.dailyVals.filter((v) => v !== null);
    const peakVal = validDays.length ? Math.max(...validDays) : 0;
    const peakDayIdx = a.dailyVals.indexOf(peakVal);
    $('#dailyPeakTag').textContent = peakVal > 0 ? `Peak Tgl ${peakDayIdx + 1}: ${fmtRpShort(peakVal)}` : 'Peak: -';
    $('#cumChartTag').textContent = `${fmtPct(a.storeKpi.pctMtd, 0)} MtD`;

    // Overview Pillar Table
    const q = state.searchQuery.trim().toLowerCase();
    const tbody = $('#overviewPillarBody');
    const filteredPillars = q
      ? a.pillarRows.filter((p) => `${p.pillar} ${p.insight.badge} ${p.insight.text}`.toLowerCase().includes(q))
      : a.pillarRows;

    tbody.innerHTML = filteredPillars.map((p) => `
      <tr>
        <td><strong>${highlightText(p.pillar, state.searchQuery)}</strong></td>
        <td class="num">${fmtRp(p.target)}</td>
        <td class="num">${fmtRp(p.mtd)}</td>
        <td class="num">${fmtNum(p.qty)}</td>
        <td class="num">${fmtRp(p.est)}</td>
        <td class="num"><span class="kpi-badge ${p.insight.level}">${fmtPct(p.pctEst, 1)}</span></td>
        <td class="num ${p.gap >= 0 ? 'text-ok' : 'text-danger'}">${fmtRp(p.gap)}</td>
        <td class="num">${fmtRp(p.targetDaily)}</td>
        <td><span class="insight-cell ${p.insight.level}">${highlightText(p.insight.text, state.searchQuery)}</span></td>
      </tr>
    `).join('') || `<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:24px;">Tidak ada pillar yang cocok dengan pencarian "${escapeHtml(state.searchQuery)}".</td></tr>`;

    $('#overviewPillarFoot').innerHTML = `
      <tr>
        <td>TOTAL TOKO (+Acc)</td>
        <td class="num">${fmtRp(a.storeTarget)}</td>
        <td class="num">${fmtRp(a.mtd)}</td>
        <td class="num">${fmtNum(a.totalQty)}</td>
        <td class="num">${fmtRp(a.storeKpi.est)}</td>
        <td class="num"><span class="kpi-badge ${a.storeInsight.level}">${fmtPct(a.storeKpi.pctEst, 1)}</span></td>
        <td class="num ${a.storeKpi.gap >= 0 ? 'text-ok' : 'text-danger'}">${fmtRp(a.storeKpi.gap)}</td>
        <td class="num">${fmtRp(a.storeKpi.targetDaily)}</td>
        <td><span class="insight-cell ${a.storeInsight.level}">${escapeHtml(a.storeInsight.text)}</span></td>
      </tr>
    `;

    // Render Dashboard Charts
    renderCumulativeChart(a);
    renderCategoryMixChart(a);
    renderDailySalesChart(a);
    renderMonthlyTrendChart(a);
  }

  /* ---- Section 2: Performance Store ---- */
  function renderPerformanceSection(a) {
    const onTrackCount = a.pillarRows.filter((p) => p.pctEst >= 100).length;
    $('#perfOnTrackCount').textContent = `${onTrackCount} / ${a.pillarRows.length}`;
    const vlm = $('#perfVsLastMonth');
    if (a.vsLastMonth === null) {
      vlm.textContent = 'N/A';
      vlm.className = 'chip-value mono';
    } else {
      vlm.textContent = `${a.vsLastMonth >= 0 ? '+' : ''}${fmtPct(a.vsLastMonth, 1)}`;
      vlm.className = `chip-value mono ${a.vsLastMonth >= 0 ? 'text-ok' : 'text-danger'}`;
    }
    $('#perfTotalDisc').textContent = fmtRpShort(a.totalDisc);

    // Populate tx dropdowns
    const pSel = $('#txPillarSelect');
    if (pSel.options.length <= 1) {
      [...PILLAR_ORDER, 'Accessories'].forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p;
        opt.textContent = p;
        pSel.appendChild(opt);
      });
    }
    const sSel = $('#txStaffSelect');
    const uniqueStaff = Array.from(new Set(a.monthRecords.map((r) => r[2]).filter(Boolean))).sort();
    const curStaff = sSel.value || 'ALL';
    sSel.innerHTML = '<option value="ALL">Semua Staff</option>' + uniqueStaff.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    sSel.value = uniqueStaff.includes(curStaff) ? curStaff : 'ALL';

    renderPillarPctChart(a);
    renderStaffPerfChart(a);
    renderTransactionsTable(a);
  }

  function renderTransactionsTable(a) {
    const q = state.searchQuery.trim().toLowerCase();
    let rows = a.monthRecords.slice().reverse();
    if (state.txFilterPillar !== 'ALL') {
      rows = rows.filter((r) => r[13] === state.txFilterPillar);
    }
    if (state.txFilterStaff !== 'ALL') {
      rows = rows.filter((r) => r[2] === state.txFilterStaff);
    }
    if (q) {
      rows = rows.filter((r) => `${r[0]} ${r[1]} ${r[2]} ${r[3]} ${r[4]} ${r[5]} ${r[13]} ${r[14]}`.toLowerCase().includes(q));
    }

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / state.txPageSize));
    state.txPage = Math.min(Math.max(1, state.txPage), totalPages);
    const start = (state.txPage - 1) * state.txPageSize;
    const slice = rows.slice(start, start + state.txPageSize);

    $('#txTableSubtitle').textContent = `Menampilkan ${slice.length} dari ${fmtNum(total)} baris transaksi (${fmtMonthLabel(a.monthStr)})`;
    $('#txPaginationInfo').textContent = `Halaman ${state.txPage} / ${totalPages} · Total ${fmtNum(total)} transaksi`;
    $('#txPageNum').textContent = `${state.txPage}`;
    $('#txPrevBtn').disabled = state.txPage <= 1;
    $('#txNextBtn').disabled = state.txPage >= totalPages;

    $('#txTableBody').innerHTML = slice.map((r) => `
      <tr>
        <td class="mono">${fmtDateShort(r[0])}</td>
        <td class="mono" style="color:var(--text-secondary);">${highlightText(r[1], state.searchQuery)}</td>
        <td>${highlightText(r[2], state.searchQuery)}</td>
        <td>
          <strong>${highlightText(r[5] || r[4], state.searchQuery)}</strong>
          <div style="font-size:11px;color:var(--text-muted);">${highlightText(r[3], state.searchQuery)}${r[15] ? ' · Gross auto-fix' : ''}</div>
        </td>
        <td><span class="status-badge info">${escapeHtml(r[13])}</span></td>
        <td class="num ${r[6] < 0 ? 'text-danger' : ''}">${r[6]}</td>
        <td class="num ${getVal(r) < 0 ? 'text-danger' : ''}">${fmtRp(getVal(r))}</td>
        <td style="font-size:11px;color:var(--text-muted);max-width:190px;" class="truncate" title="${escapeHtml(r[14])}">${highlightText(r[14] || '-', state.searchQuery)}</td>
      </tr>
    `).join('') || `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted);">Tidak ada transaksi yang cocok.</td></tr>`;
  }

  /* ---- Section 3: Staff ---- */
  function renderStaffSection(a) {
    const q = state.searchQuery.trim().toLowerCase();
    const list = q
      ? a.staffRows.filter((s) => `${s.name} ${s.role} ${s.insight.badge} ${s.insight.text}`.toLowerCase().includes(q))
      : a.staffRows;

    $('#staffWeightSumTag').textContent = `Total Bobot: ${a.totalWeight}%`;

    const grid = $('#staffCardsGrid');
    grid.innerHTML = list.map((s, idx) => {
      const photo = getStaffPhoto(s);
      const hasCustom = Boolean(state.photos[s.id] || state.photos[normKey(s.name)]);
      const rank = a.staffRows.findIndex((x) => x.id === s.id) + 1;
      return `
        <article class="staff-card motion-card" data-staff-id="${escapeHtml(s.id)}">
          <div class="staff-card-top">
            <div class="staff-avatar-wrap">
              <span class="staff-rank-badge ${rank === 1 ? 'r1' : ''}">#${rank}</span>
              <img class="staff-avatar" src="${escapeHtml(photo)}" alt="Foto ${escapeHtml(s.name)}" loading="lazy" data-fallback-name="${escapeHtml(s.name)}" />
              <button class="avatar-upload-btn" data-upload-photo="${escapeHtml(s.id)}" title="Upload foto ${escapeHtml(s.name)}" aria-label="Upload foto ${escapeHtml(s.name)}">
                <i data-lucide="camera"></i>
              </button>
            </div>
            <div class="staff-identity">
              <div class="staff-name">${highlightText(s.name, state.searchQuery)}</div>
              <div class="staff-role">${highlightText(s.role, state.searchQuery)}</div>
              <div class="staff-weight-row">
                <span class="status-badge ${s.insight.level}">${escapeHtml(s.insight.badge)}</span>
                <span class="panel-tag mono" style="padding:2px 7px;font-size:10px;">Bobot ${s.weight}%</span>
              </div>
            </div>
          </div>

          <div class="staff-stats-grid">
            <div class="staff-stat">
              <span>MtD Sales</span>
              <strong>${fmtRpShort(s.mtd)}</strong>
            </div>
            <div class="staff-stat">
              <span>Target</span>
              <strong>${fmtRpShort(s.target)}</strong>
            </div>
            <div class="staff-stat">
              <span>Estimasi</span>
              <strong>${fmtRpShort(s.est)}</strong>
            </div>
            <div class="staff-stat">
              <span>Target Daily</span>
              <strong>${fmtRpShort(s.targetDaily)}</strong>
            </div>
          </div>

          <div>
            <div class="staff-progress-head">
              <span>Proyeksi <strong>${fmtPct(s.pctEst, 1)}</strong></span>
              <span class="mono">AR Boltech ${fmtPct(s.boltechAr, 0)}</span>
            </div>
            <div class="kpi-progress-track">
              <div class="kpi-progress-bar ${s.insight.level}" style="width:${Math.min(100, Math.max(0, s.pctEst))}%"></div>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span class="insight-cell ${s.insight.level}" style="flex:1;max-width:none;">${escapeHtml(s.insight.text)}</span>
          </div>
          ${hasCustom ? `<button class="staff-photo-reset" data-reset-photo="${escapeHtml(s.id)}">Reset ke foto placeholder</button>` : ''}
        </article>
      `;
    }).join('') || `<div class="panel-card" style="grid-column:1/-1;text-align:center;color:var(--text-muted);">Tidak ada staff yang cocok dengan pencarian.</div>`;

    // Safe fallback if Unsplash offline/blocked
    $$('.staff-avatar', grid).forEach((img) => {
      img.addEventListener('error', () => {
        img.src = makeFallbackAvatar(img.dataset.fallbackName);
      }, { once: true });
    });

    // Bind photo upload & reset buttons
    $$('[data-upload-photo]', grid).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.targetPhotoStaffId = btn.dataset.uploadPhoto;
        $('#staffPhotoInput').value = '';
        $('#staffPhotoInput').click();
      });
    });
    $$('[data-reset-photo]', grid).forEach((btn) => {
      btn.addEventListener('click', () => {
        delete state.photos[btn.dataset.resetPhoto];
        savePhotos();
        renderStaffSection(state.lastAnalytics);
        if (window.lucide) lucide.createIcons();
        showToast('Foto staff dikembalikan ke placeholder.', 'ok');
      });
    });

    // Matrix Table
    $('#staffMatrixBody').innerHTML = a.staffRows.map((s, idx) => `
      <tr>
        <td class="mono"><strong>#${idx + 1}</strong></td>
        <td><strong>${highlightText(s.name, state.searchQuery)}</strong><div style="font-size:11px;color:var(--text-muted);">${s.posCount} POS · ${s.activeDays} hari aktif</div></td>
        <td class="num">${s.weight}%</td>
        <td class="num">${fmtRp(s.target)}</td>
        <td class="num">${fmtRp(s.mtd)}</td>
        <td class="num">${fmtRp(s.est)}</td>
        <td class="num"><span class="kpi-badge ${s.insight.level}">${fmtPct(s.pctEst, 1)}</span></td>
        <td class="num ${s.gap >= 0 ? 'text-ok' : 'text-danger'}">${fmtRp(s.gap)}</td>
        <td class="num">${fmtRp(s.targetDaily)}</td>
        <td class="num">${fmtPct(s.boltechAr, 1)}</td>
        <td><span class="insight-cell ${s.insight.level}">${escapeHtml(s.insight.text)}</span></td>
      </tr>
    `).join('') + (a.extraStaff.map((ex) => `
      <tr style="opacity:0.7;">
        <td class="mono">—</td>
        <td>${highlightText(ex.name, state.searchQuery)} <span class="status-badge" style="margin-left:4px;font-size:9.5px;">Non-aktif</span></td>
        <td class="num">0%</td>
        <td class="num">—</td>
        <td class="num">${fmtRp(ex.mtd)}</td>
        <td class="num">—</td>
        <td class="num">—</td>
        <td class="num">—</td>
        <td class="num">—</td>
        <td class="num">${ex.deviceQty > 0 ? fmtPct((ex.boltechQty / ex.deviceQty) * 100, 1) : '—'}</td>
        <td><span class="insight-cell info">Tercatat ${ex.days.size} hari (mutasi/riwayat bulan ini)</span></td>
      </tr>
    `).join(''));

    $('#staffMatrixFoot').innerHTML = `
      <tr>
        <td colspan="2">TOTAL TOKO</td>
        <td class="num">${a.totalWeight}%</td>
        <td class="num">${fmtRp(a.storeTarget)}</td>
        <td class="num">${fmtRp(a.mtd)}</td>
        <td class="num">${fmtRp(a.storeKpi.est)}</td>
        <td class="num"><span class="kpi-badge ${a.storeInsight.level}">${fmtPct(a.storeKpi.pctEst, 1)}</span></td>
        <td class="num ${a.storeKpi.gap >= 0 ? 'text-ok' : 'text-danger'}">${fmtRp(a.storeKpi.gap)}</td>
        <td class="num">${fmtRp(a.storeKpi.targetDaily)}</td>
        <td class="num">${fmtPct(a.boltechAr, 1)}</td>
        <td><span class="insight-cell ${a.storeInsight.level}">${escapeHtml(a.storeInsight.text)}</span></td>
      </tr>
    `;

    attachMotionCardHandlers();
  }

  /* ---- Section 4: Payment ---- */
  function renderPaymentSection(a) {
    // Always show remark KPI cards from Dashboard data
    const cats = ['Redeem Point', 'CCLN', 'Pre-Order', 'Koreksi Payment'];
    $('#remarkKpiGrid').innerHTML = cats.map((c) => {
      const sub = a.remarkRows.filter((r) => r.cat === c);
      const sum = sub.reduce((acc, r) => acc + r.val, 0);
      return `
        <article class="kpi-card motion-card">
          <div class="kpi-head">
            <span class="kpi-label">${escapeHtml(c)}</span>
            <span class="kpi-icon"><i data-lucide="receipt-text"></i></span>
          </div>
          <div class="kpi-value mono">${fmtNum(sub.length)} trx</div>
          <div class="kpi-sub"><span>Total nilai: ${fmtRpShort(sum)}</span></div>
        </article>
      `;
    }).join('');

    const q = state.searchQuery.trim().toLowerCase();
    const filteredRemarks = q
      ? a.remarkRows.filter((r) => `${r.date} ${r.pos} ${r.ero} ${r.product} ${r.cat} ${r.detail}`.toLowerCase().includes(q))
      : a.remarkRows;

    $('#remarkTableBody').innerHTML = filteredRemarks.slice(0, 60).map((r) => `
      <tr>
        <td class="mono">${fmtDateShort(r.date)}</td>
        <td class="mono">${highlightText(r.pos, state.searchQuery)}</td>
        <td>${highlightText(r.ero, state.searchQuery)}</td>
        <td>${highlightText(r.product, state.searchQuery)}</td>
        <td><span class="status-badge ${r.cat.includes('Koreksi') ? 'danger' : 'info'}">${escapeHtml(r.cat)}</span></td>
        <td style="font-size:11.5px;color:var(--text-secondary);max-width:260px;">${highlightText(r.detail, state.searchQuery)}</td>
        <td class="num">${fmtRp(r.val)}</td>
      </tr>
    `).join('') || `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-muted);">Tidak ada transaksi dengan remark pada filter ini.</td></tr>`;

    // Uploaded Payment live view
    if (state.paymentData && state.paymentData.rows.length) {
      $('#paymentLiveArea').classList.remove('hidden');
      $('#paymentStatusTitle').textContent = `Data Payment Aktif · ${state.paymentData.fileName}`;
      $('#paymentStatusDesc').textContent = `Menampilkan ${fmtNum(state.paymentData.rows.length)} entri pembayaran yang di-upload pada ${fmtDateShort(state.paymentData.uploadedAt)}.`;
      const iconBox = $('#paymentIntegrationBanner .integration-icon');
      iconBox.className = 'integration-icon ok';
      iconBox.innerHTML = '<i data-lucide="check-circle-2"></i>';

      const byBank = {};
      let totalAmt = 0;
      for (const r of state.paymentData.rows) {
        totalAmt += r.amount;
        if (!byBank[r.bank]) byBank[r.bank] = { bank: r.bank, count: 0, amount: 0 };
        byBank[r.bank].count += 1;
        byBank[r.bank].amount += r.amount;
      }
      const bankList = Object.values(byBank).sort((x, y) => y.amount - x.amount);
      const topBank = bankList[0];

      $('#paymentKpiGrid').innerHTML = `
        <article class="kpi-card"><div class="kpi-label">Total Payment Value</div><div class="kpi-value mono">${fmtRp(totalAmt)}</div></article>
        <article class="kpi-card"><div class="kpi-label">Total Transaksi Payment</div><div class="kpi-value mono">${fmtNum(state.paymentData.rows.length)}</div></article>
        <article class="kpi-card"><div class="kpi-label">Bank / Issuer Terbesar</div><div class="kpi-value" style="font-size:16px;">${escapeHtml(topBank?.bank || '-')}</div><div class="kpi-sub">${fmtRpShort(topBank?.amount || 0)}</div></article>
      `;

      $('#paymentSummaryBody').innerHTML = bankList.map((b) => `
        <tr>
          <td><strong>${escapeHtml(b.bank)}</strong></td>
          <td class="num">${fmtNum(b.count)}</td>
          <td class="num">${fmtRp(b.amount)}</td>
          <td class="num">${totalAmt > 0 ? fmtPct((b.amount / totalAmt) * 100, 1) : '0%'}</td>
        </tr>
      `).join('');

      renderPaymentBankChart(bankList.slice(0, 10));
    }
  }

  /* ---- Section 5: Monitoring Stock ---- */
  function renderStockSection(a) {
    $('#skuCountTag').textContent = `${fmtNum(a.products.length)} SKU`;
    renderTopProductsChart(a.products.slice(0, 10));
    renderTopQtyChart(a.products.slice().sort((x, y) => y.qty - x.qty).slice(0, 10));

    const q = state.searchQuery.trim().toLowerCase();
    const list = q
      ? a.products.filter((p) => `${p.name} ${p.brand} ${p.pillar}`.toLowerCase().includes(q))
      : a.products;

    $('#sellOutTableBody').innerHTML = list.slice(0, 60).map((p, i) => {
      const rate = a.elapsedDays > 0 ? p.qty / a.elapsedDays : 0;
      const velocity = p.qty >= 15 ? { lbl: 'Fast Moving', cls: 'ok' } : p.qty >= 5 ? { lbl: 'Medium', cls: 'info' } : { lbl: 'Slow Moving', cls: 'warn' };
      return `
        <tr>
          <td class="mono">${i + 1}</td>
          <td><strong>${highlightText(p.name, state.searchQuery)}</strong></td>
          <td>${highlightText(p.brand, state.searchQuery)}</td>
          <td><span class="status-badge info">${escapeHtml(p.pillar)}</span></td>
          <td class="num">${fmtNum(p.qty)}</td>
          <td class="num">${rate.toFixed(2).replace('.', ',')} / hr</td>
          <td class="num">${fmtRp(p.val)}</td>
          <td><span class="status-badge ${velocity.cls}">${velocity.lbl}</span></td>
        </tr>
      `;
    }).join('') || `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted);">Tidak ada produk yang cocok.</td></tr>`;

    // Uploaded Stock On-Hand
    if (state.stockData && state.stockData.rows.length) {
      $('#stockLiveArea').classList.remove('hidden');
      $('#stockStatusTitle').textContent = `Data Stock On-Hand Aktif · ${state.stockData.fileName}`;
      $('#stockStatusDesc').textContent = `Menampilkan ${fmtNum(state.stockData.rows.length)} SKU yang di-upload pada ${fmtDateShort(state.stockData.uploadedAt)}.`;
      const iconBox = $('#stockIntegrationBanner .integration-icon');
      iconBox.className = 'integration-icon ok';
      iconBox.innerHTML = '<i data-lucide="check-circle-2"></i>';

      const soldMap = {};
      for (const r of a.monthRecords) {
        const k = normKey(r[4]);
        soldMap[k] = (soldMap[k] || 0) + r[6];
      }
      const totalOnHand = state.stockData.rows.reduce((acc, s) => acc + s.onHand, 0);
      const lowStock = state.stockData.rows.filter((s) => s.onHand <= 2).length;

      $('#stockKpiGrid').innerHTML = `
        <article class="kpi-card"><div class="kpi-label">Total SKU Stock</div><div class="kpi-value mono">${fmtNum(state.stockData.rows.length)}</div></article>
        <article class="kpi-card"><div class="kpi-label">Total Unit On-Hand</div><div class="kpi-value mono">${fmtNum(totalOnHand)}</div></article>
        <article class="kpi-card"><div class="kpi-label">SKU Stok Kritis (≤2)</div><div class="kpi-value mono text-warn">${fmtNum(lowStock)}</div></article>
      `;

      $('#stockOnHandBody').innerHTML = state.stockData.rows.slice(0, 80).map((s) => {
        const sold = soldMap[normKey(s.desc)] || 0;
        const rate = a.elapsedDays > 0 ? sold / a.elapsedDays : 0;
        const dos = rate > 0 ? Math.round(s.onHand / rate) : null;
        const stBadge = s.onHand <= 0 ? { cls: 'danger', txt: 'Habis' } : s.onHand <= 2 || (dos !== null && dos < 7) ? { cls: 'warn', txt: 'Menipis' } : { cls: 'ok', txt: 'Aman' };
        return `
          <tr>
            <td class="mono">${escapeHtml(s.sku)}</td>
            <td><strong>${escapeHtml(s.desc)}</strong></td>
            <td class="num">${fmtNum(s.onHand)}</td>
            <td class="num">${fmtNum(sold)}</td>
            <td class="num">${dos !== null ? `${dos} hari` : '—'}</td>
            <td><span class="status-badge ${stBadge.cls}">${stBadge.txt}</span></td>
          </tr>
        `;
      }).join('');
    }
  }

  /* ========================================================================
     6. INTERACTIVE CHARTS (Chart.js 4)
  ======================================================================== */
  function baseChartOptions(overrides = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 650, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          align: 'end',
          labels: { color: '#a1a9ba', font: { family: 'Plus Jakarta Sans', size: 11 }, boxWidth: 10, boxHeight: 10, usePointStyle: true },
        },
        tooltip: {
          backgroundColor: 'rgba(13, 16, 22, 0.96)',
          titleColor: '#f4f6fa',
          bodyColor: '#cbd5e1',
          borderColor: 'rgba(255,255,255,0.14)',
          borderWidth: 1,
          padding: 11,
          cornerRadius: 10,
          titleFont: { family: 'Plus Jakarta Sans', size: 12, weight: '700' },
          bodyFont: { family: 'JetBrains Mono', size: 11.5 },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.035)' },
          ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10.5 } },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.045)' },
          ticks: {
            color: '#6c7486',
            font: { family: 'JetBrains Mono', size: 10.5 },
            callback: (v) => fmtRpShort(v).replace('Rp ', ''),
          },
        },
      },
      ...overrides,
    };
  }

  function upsertChart(key, canvasId, config) {
    if (!window.Chart) return;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (state.charts[key]) state.charts[key].destroy();
    state.charts[key] = new Chart(canvas.getContext('2d'), config);
  }

  function renderCumulativeChart(a) {
    const ctx = $('#chartCumulative')?.getContext('2d');
    if (!ctx) return;
    const grad = ctx.createLinearGradient(0, 0, 0, 290);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

    upsertChart('cumulative', 'chartCumulative', {
      type: 'line',
      data: {
        labels: a.dailyLabels,
        datasets: [
          {
            label: 'Aktual MtD',
            data: a.dailyCum,
            borderColor: '#38bdf8',
            backgroundColor: grad,
            borderWidth: 2.5,
            fill: true,
            tension: 0.32,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            spanGaps: false,
          },
          {
            label: 'Pace Target Ideal',
            data: a.dailyIdeal,
            borderColor: 'rgba(226, 232, 240, 0.42)',
            borderDash: [5, 5],
            borderWidth: 1.5,
            fill: false,
            pointRadius: 0,
            tension: 0,
          },
        ],
      },
      options: {
        ...baseChartOptions(),
        plugins: {
          ...baseChartOptions().plugins,
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: {
              title: (items) => `Tanggal ${items[0].label} ${fmtMonthLabel(a.monthStr)}`,
              label: (item) => ` ${item.dataset.label}: ${fmtRp(item.raw)}`,
            },
          },
        },
      },
    });
  }

  function renderCategoryMixChart(a) {
    const entries = Object.entries(a.byCatApple).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    const labels = entries.map(([k]) => k);
    const values = entries.map(([, v]) => v);
    const total = values.reduce((acc, v) => acc + v, 0) || 1;
    const colors = labels.map((l) => CHART_PALETTE[l] || '#64748b');

    upsertChart('catMix', 'chartCategoryMix', {
      type: 'doughnut',
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: '#11141c',
          borderWidth: 3,
          hoverOffset: 8,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: { display: false },
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${fmtRp(ctx.raw)} (${fmtPct((ctx.raw / total) * 100, 1)})`,
            },
          },
        },
      },
    });

    $('#categoryLegend').innerHTML = entries.map(([k, v], idx) => `
      <div class="legend-item">
        <span class="legend-swatch" style="background:${colors[idx]}"></span>
        <span>${escapeHtml(k)}</span>
        <strong>${fmtPct((v / total) * 100, 1)}</strong>
      </div>
    `).join('');
  }

  function renderDailySalesChart(a) {
    const avg = a.storeKpi.avgDaily;
    upsertChart('dailySales', 'chartDailySales', {
      type: 'bar',
      data: {
        labels: a.dailyLabels,
        datasets: [
          {
            label: 'Penjualan Harian',
            data: a.dailyVals,
            backgroundColor: (c) => (c.raw || 0) >= avg ? 'rgba(56, 189, 248, 0.85)' : 'rgba(148, 163, 184, 0.45)',
            borderRadius: 5,
            borderSkipped: false,
          },
          {
            label: 'Rata-rata MtD',
            data: a.dailyLabels.map(() => Math.round(avg)),
            type: 'line',
            borderColor: 'rgba(245, 158, 11, 0.8)',
            borderDash: [4, 4],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        ...baseChartOptions(),
        plugins: {
          ...baseChartOptions().plugins,
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: {
              title: (items) => `Tgl ${items[0].label} ${fmtMonthLabel(a.monthStr)}`,
              label: (item) => ` ${item.dataset.label}: ${fmtRp(item.raw)}`,
            },
          },
        },
      },
    });
  }

  function renderMonthlyTrendChart(a) {
    const labels = a.monthlyTrend.map((m) => m.label);
    const vals = a.monthlyTrend.map((m) => m.val);
    const pos = a.monthlyTrend.map((m) => m.pos);

    upsertChart('monthlyTrend', 'chartMonthlyTrend', {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: `Total (${state.metricMode.toUpperCase()})`,
            data: vals,
            backgroundColor: a.monthlyTrend.map((m) => m.month === a.monthStr ? '#f4f6fa' : 'rgba(148, 163, 184, 0.38)'),
            borderRadius: 6,
            yAxisID: 'y',
          },
          {
            label: 'Jumlah POS',
            data: pos,
            type: 'line',
            borderColor: '#38bdf8',
            backgroundColor: '#38bdf8',
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 3.5,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        ...baseChartOptions(),
        scales: {
          x: { grid: { display: false }, ticks: { color: '#a1a9ba', font: { size: 11 } } },
          y: {
            position: 'left',
            grid: { color: 'rgba(255,255,255,0.045)' },
            ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10 }, callback: (v) => fmtRpShort(v).replace('Rp ', '') },
          },
          y1: {
            position: 'right',
            grid: { display: false },
            ticks: { color: '#38bdf8', font: { family: 'JetBrains Mono', size: 10 } },
          },
        },
        plugins: {
          ...baseChartOptions().plugins,
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: {
              label: (item) => item.dataset.yAxisID === 'y1' ? ` Jumlah POS: ${fmtNum(item.raw)}` : ` Omzet: ${fmtRp(item.raw)}`,
            },
          },
        },
      },
    });
  }

  function renderPillarPctChart(a) {
    const labels = a.pillarRows.map((p) => p.pillar);
    const pcts = a.pillarRows.map((p) => Number(p.pctEst.toFixed(1)));
    const colors = a.pillarRows.map((p) => p.pctEst >= 100 ? 'rgba(34,197,94,0.85)' : p.pctEst >= 70 ? 'rgba(245,158,11,0.85)' : 'rgba(244,63,94,0.8)');

    upsertChart('pillarPct', 'chartPillarPct', {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: '%Estimasi',
            data: pcts,
            backgroundColor: colors,
            borderRadius: 6,
          },
        ],
      },
      options: {
        ...baseChartOptions(),
        indexAxis: 'y',
        scales: {
          x: {
            grid: { color: 'rgba(255,255,255,0.045)' },
            ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10.5 }, callback: (v) => `${v}%` },
          },
          y: {
            grid: { display: false },
            ticks: { color: '#e2e8f0', font: { size: 11.5, weight: '600' } },
          },
        },
        plugins: {
          ...baseChartOptions().plugins,
          legend: { display: false },
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: { label: (item) => ` Proyeksi: ${item.raw}%` },
          },
        },
      },
    });
  }

  function renderStaffPerfChart(a) {
    const labels = a.staffRows.map((s) => s.name.split(' ').slice(0, 2).join(' '));
    const pcts = a.staffRows.map((s) => Number(s.pctEst.toFixed(1)));
    const colors = a.staffRows.map((s) => s.pctEst >= 100 ? 'rgba(34,197,94,0.85)' : s.pctEst >= 70 ? 'rgba(56,189,248,0.85)' : 'rgba(245,158,11,0.82)');

    upsertChart('staffPerf', 'chartStaffPerf', {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: '%Estimasi',
          data: pcts,
          backgroundColor: colors,
          borderRadius: 6,
        }],
      },
      options: {
        ...baseChartOptions(),
        indexAxis: 'y',
        scales: {
          x: {
            grid: { color: 'rgba(255,255,255,0.045)' },
            ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10.5 }, callback: (v) => `${v}%` },
          },
          y: {
            grid: { display: false },
            ticks: { color: '#e2e8f0', font: { size: 11.5, weight: '600' } },
          },
        },
        plugins: {
          ...baseChartOptions().plugins,
          legend: { display: false },
          tooltip: {
            ...baseChartOptions().plugins.tooltip,
            callbacks: {
              label: (item) => {
                const s = a.staffRows[item.dataIndex];
                return [` Proyeksi: ${item.raw}%`, ` MtD: ${fmtRp(s.mtd)}`];
              },
            },
          },
        },
      },
    });
  }

  function renderTopProductsChart(products) {
    upsertChart('topProducts', 'chartTopProducts', {
      type: 'bar',
      data: {
        labels: products.map((p) => p.name.length > 24 ? `${p.name.slice(0, 22)}…` : p.name),
        datasets: [{
          label: 'Total Nilai',
          data: products.map((p) => p.val),
          backgroundColor: 'rgba(56, 189, 248, 0.8)',
          borderRadius: 5,
        }],
      },
      options: {
        ...baseChartOptions(),
        indexAxis: 'y',
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.045)' }, ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10 }, callback: (v) => fmtRpShort(v).replace('Rp ', '') } },
          y: { grid: { display: false }, ticks: { color: '#e2e8f0', font: { size: 11 } } },
        },
        plugins: { ...baseChartOptions().plugins, legend: { display: false } },
      },
    });
  }

  function renderTopQtyChart(products) {
    upsertChart('topQty', 'chartTopQty', {
      type: 'bar',
      data: {
        labels: products.map((p) => p.name.length > 24 ? `${p.name.slice(0, 22)}…` : p.name),
        datasets: [{
          label: 'Qty Terjual',
          data: products.map((p) => p.qty),
          backgroundColor: 'rgba(34, 197, 94, 0.78)',
          borderRadius: 5,
        }],
      },
      options: {
        ...baseChartOptions(),
        indexAxis: 'y',
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.045)' }, ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10 } } },
          y: { grid: { display: false }, ticks: { color: '#e2e8f0', font: { size: 11 } } },
        },
        plugins: { ...baseChartOptions().plugins, legend: { display: false } },
      },
    });
  }

  function renderPaymentBankChart(bankList) {
    upsertChart('payBank', 'chartPaymentBank', {
      type: 'bar',
      data: {
        labels: bankList.map((b) => b.bank.length > 22 ? `${b.bank.slice(0, 20)}…` : b.bank),
        datasets: [{
          label: 'Total Nominal',
          data: bankList.map((b) => b.amount),
          backgroundColor: 'rgba(226, 232, 240, 0.78)',
          borderRadius: 5,
        }],
      },
      options: {
        ...baseChartOptions(),
        indexAxis: 'y',
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.045)' }, ticks: { color: '#6c7486', font: { family: 'JetBrains Mono', size: 10 }, callback: (v) => fmtRpShort(v).replace('Rp ', '') } },
          y: { grid: { display: false }, ticks: { color: '#e2e8f0', font: { size: 11 } } },
        },
        plugins: { ...baseChartOptions().plugins, legend: { display: false } },
      },
    });
  }

  /* ========================================================================
     7. NAVIGATION, GLOBAL SEARCH, SETTINGS DRAWER & MODALS
  ======================================================================== */
  function navigateTo(section) {
    state.activeSection = section;
    $$('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.section === section));
    $$('.page-section').forEach((sec) => sec.classList.toggle('active', sec.id === `section-${section}`));

    const titles = {
      dashboard: 'Dashboard',
      performance: 'Performance Store',
      staff: 'Staff',
      payment: 'Payment',
      stock: 'Monitoring Stock',
    };
    $('#pageTitle').textContent = titles[section] || 'Dashboard';

    // Close mobile sidebar
    closeMobileSidebar();

    // Scroll smoothly to top
    if (state.lenis) state.lenis.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);

    // Resize charts cleanly & animate cards
    setTimeout(() => {
      Object.values(state.charts).forEach((ch) => ch && ch.resize());
      triggerSectionAnimation();
    }, 50);
  }

  function closeMobileSidebar() {
    $('#mainSidebar').classList.remove('open');
    $('#sidebarBackdrop').classList.add('hidden');
    $('#hamburgerBtn').setAttribute('aria-expanded', 'false');
  }

  function updateSearchFilterBanner() {
    const q = state.searchQuery.trim();
    const banner = $('#activeSearchBanner');
    if (!q) {
      banner.classList.add('hidden');
      $('#clearSearchBtn').classList.add('hidden');
      return;
    }
    $('#clearSearchBtn').classList.remove('hidden');
    banner.classList.remove('hidden');
    $('#activeSearchTerm').textContent = `"${q}"`;
    const ql = q.toLowerCase();
    const a = state.lastAnalytics;
    const count =
      (a?.staffRows.filter((s) => `${s.name} ${s.role} ${s.insight.text}`.toLowerCase().includes(ql)).length || 0) +
      (a?.pillarRows.filter((p) => `${p.pillar} ${p.insight.text}`.toLowerCase().includes(ql)).length || 0) +
      (a?.products.filter((p) => `${p.name} ${p.brand} ${p.pillar}`.toLowerCase().includes(ql)).length || 0) +
      (a?.monthRecords.filter((r) => `${r[1]} ${r[2]} ${r[4]} ${r[5]} ${r[14]}`.toLowerCase().includes(ql)).length || 0);
    $('#activeSearchCount').textContent = `${fmtNum(count)} hasil cocok`;
  }

  function renderSearchDropdown(q) {
    const panel = $('#searchResultsPanel');
    const trimmed = q.trim();
    if (!trimmed) {
      panel.classList.add('hidden');
      return;
    }
    const ql = trimmed.toLowerCase();
    const a = state.lastAnalytics;
    if (!a) return;

    const staffHits = a.staffRows.filter((s) => `${s.name} ${s.role} ${s.insight.text}`.toLowerCase().includes(ql)).slice(0, 4);
    const pillarHits = a.pillarRows.filter((p) => `${p.pillar} ${p.insight.text}`.toLowerCase().includes(ql)).slice(0, 4);
    const productHits = a.products.filter((p) => `${p.name} ${p.brand} ${p.pillar}`.toLowerCase().includes(ql)).slice(0, 5);
    const txHits = a.monthRecords.filter((r) => `${r[1]} ${r[2]} ${r[4]} ${r[14]}`.toLowerCase().includes(ql)).slice(0, 4);

    let html = '';
    if (staffHits.length) {
      html += `<div class="search-group-title">Staff</div>`;
      html += staffHits.map((s) => `
        <button class="search-result-item" data-jump="staff">
          <div>${highlightText(s.name, trimmed)}<span class="search-result-sub">${fmtRpShort(s.mtd)} · ${fmtPct(s.pctEst, 0)} Est</span></div>
          <span class="search-result-tag">Staff</span>
        </button>
      `).join('');
    }
    if (pillarHits.length) {
      html += `<div class="search-group-title">Pillar / Target</div>`;
      html += pillarHits.map((p) => `
        <button class="search-result-item" data-jump="dashboard">
          <div>${highlightText(p.pillar, trimmed)}<span class="search-result-sub">${fmtRpShort(p.mtd)} / ${fmtRpShort(p.target)}</span></div>
          <span class="search-result-tag">Pillar</span>
        </button>
      `).join('');
    }
    if (productHits.length) {
      html += `<div class="search-group-title">Produk / SKU</div>`;
      html += productHits.map((p) => `
        <button class="search-result-item" data-jump="stock">
          <div>${highlightText(p.name, trimmed)}<span class="search-result-sub">${escapeHtml(p.brand)} · ${p.qty} unit terjual</span></div>
          <span class="search-result-tag">Stock</span>
        </button>
      `).join('');
    }
    if (txHits.length) {
      html += `<div class="search-group-title">Transaksi &amp; Remark</div>`;
      html += txHits.map((r) => `
        <button class="search-result-item" data-jump="performance">
          <div>${highlightText(r[1], trimmed)} · ${highlightText(r[2], trimmed)}<span class="search-result-sub">${highlightText(r[14] || r[5] || r[4], trimmed)}</span></div>
          <span class="search-result-tag">${fmtRpShort(getVal(r))}</span>
        </button>
      `).join('');
    }

    if (!html) {
      html = `<div class="search-empty">Tidak ditemukan teks yang cocok untuk "<strong>${escapeHtml(trimmed)}</strong>".</div>`;
    }
    panel.innerHTML = html;
    panel.classList.remove('hidden');

    $$('[data-jump]', panel).forEach((btn) => {
      btn.addEventListener('click', () => {
        panel.classList.add('hidden');
        navigateTo(btn.dataset.jump);
      });
    });
  }

  /* ---- Settings Drawer ---- */
  function openSettingsDrawer(tab = 'targets') {
    populateSettingsDrawer();
    switchDrawerTab(tab);
    $('#settingsDrawer').classList.add('open');
    $('#settingsDrawer').setAttribute('aria-hidden', 'false');
    $('#settingsBackdrop').classList.remove('hidden');
    if (state.lenis) state.lenis.stop();
  }

  function closeSettingsDrawer() {
    $('#settingsDrawer').classList.remove('open');
    $('#settingsDrawer').setAttribute('aria-hidden', 'true');
    $('#settingsBackdrop').classList.add('hidden');
    if (state.lenis) state.lenis.start();
  }

  function switchDrawerTab(tab) {
    $$('.drawer-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.drawer-pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${tab}`));
  }

  function populateSettingsDrawer() {
    $('#cfgMonthlyTarget').value = state.config.monthlyTarget || 0;
    $('#cfgElapsedDays').value = state.config.elapsedDaysOverride || '';
    $('#cfgTotalDays').value = state.config.totalDaysOverride || '';
    $('#cfgIncludeInactive').checked = state.config.includeInactiveInReport !== false;
    $('#cfgSheetSyncUrl').value = state.config.sheetSyncUrl || '';

    $('#pillarTargetsInputs').innerHTML = PILLAR_ORDER.map((p) => `
      <div class="form-group">
        <label for="cfgPillar_${p}">${p}</label>
        <input type="number" id="cfgPillar_${p}" data-pillar-input="${p}" class="form-input mono" value="${state.config.pillarTargets?.[p] || 0}" step="500000" min="0" />
      </div>
    `).join('');

    renderStaffConfigList(cloneDeep(state.config.staff || []));
  }

  function renderStaffConfigList(staffList) {
    const wrap = $('#staffConfigList');
    wrap.innerHTML = staffList.map((s, idx) => `
      <div class="staff-cfg-item" data-idx="${idx}" data-id="${escapeHtml(s.id || slugify(s.name))}" data-photo="${escapeHtml(s.photo || '')}">
        <div class="staff-cfg-top">
          <input type="text" class="form-input cfg-staff-name" value="${escapeHtml(s.name)}" placeholder="Nama staff" />
          <button class="icon-btn cfg-staff-del" title="Hapus staff" style="width:32px;height:32px;">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
        <div class="staff-cfg-bottom">
          <input type="text" class="form-input cfg-staff-role" value="${escapeHtml(s.role || 'ERO')}" placeholder="Jabatan" />
          <input type="number" class="form-input mono cfg-staff-weight" value="${Number(s.weight) || 0}" min="0" max="100" step="1" title="Bobot (%)" />
        </div>
      </div>
    `).join('');

    const updateWeightSum = () => {
      const sum = $$('.cfg-staff-weight', wrap).reduce((acc, inp) => acc + (Number(inp.value) || 0), 0);
      const badge = $('#cfgTotalWeightBadge');
      badge.textContent = `Total: ${sum}%`;
      badge.className = `weight-pill mono ${sum === 100 ? '' : 'warn'}`;
    };
    $$('.cfg-staff-weight', wrap).forEach((inp) => inp.addEventListener('input', updateWeightSum));
    $$('.cfg-staff-del', wrap).forEach((btn) => {
      btn.addEventListener('click', () => {
        if ($$('.staff-cfg-item', wrap).length <= 1) {
          showToast('Minimal harus ada 1 staff aktif.', 'warn');
          return;
        }
        btn.closest('.staff-cfg-item').remove();
        updateWeightSum();
      });
    });
    updateWeightSum();
    if (window.lucide) lucide.createIcons({ nodes: [wrap] });
  }

  function saveSettingsFromDrawer() {
    state.config.monthlyTarget = Math.max(0, Number($('#cfgMonthlyTarget').value) || 0);
    state.config.elapsedDaysOverride = $('#cfgElapsedDays').value ? Number($('#cfgElapsedDays').value) : '';
    state.config.totalDaysOverride = $('#cfgTotalDays').value ? Number($('#cfgTotalDays').value) : '';
    state.config.includeInactiveInReport = $('#cfgIncludeInactive').checked;
    state.config.sheetSyncUrl = $('#cfgSheetSyncUrl').value.trim();

    $$('[data-pillar-input]').forEach((inp) => {
      state.config.pillarTargets[inp.dataset.pillarInput] = Math.max(0, Number(inp.value) || 0);
    });

    const newStaff = $$('.staff-cfg-item').map((el) => {
      const name = $('.cfg-staff-name', el).value.trim() || 'Staff Baru';
      return {
        id: el.dataset.id || slugify(name),
        name,
        role: $('.cfg-staff-role', el).value.trim() || 'ERO',
        weight: Math.max(0, Number($('.cfg-staff-weight', el).value) || 0),
        active: true,
        photo: el.dataset.photo || '',
      };
    });
    state.config.staff = newStaff;
    saveConfig();
    closeSettingsDrawer();
    renderAll(true);
    showToast('Pengaturan target & staff berhasil disimpan!', 'ok');
  }

  /* ---- Upload Excel / CSV Modal ---- */
  function openUploadModal(forceMode = 'auto') {
    state.uploadTypeMode = forceMode;
    $$('.upload-tab').forEach((b) => b.classList.toggle('active', b.dataset.uploadType === forceMode));
    state.pendingUpload = null;
    $('#uploadPreview').classList.add('hidden');
    $('#applyUploadBtn').disabled = true;
    $('#excelFileInput').value = '';
    $('#uploadModal').classList.remove('hidden');
    if (state.lenis) state.lenis.stop();
  }

  function closeUploadModal() {
    $('#uploadModal').classList.add('hidden');
    if (state.lenis) state.lenis.start();
  }

  async function handleFileSelected(file) {
    if (!file) return;
    if (!window.XLSX) {
      showToast('Library SheetJS belum siap. Periksa koneksi internet.', 'danger');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
      if (!matrix || matrix.length < 2) {
        showToast('File kosong atau tidak memiliki header yang valid.', 'warn');
        return;
      }

      const headers = (matrix[0] || []).map((c) => String(c || '').trim());
      const detected = state.uploadTypeMode === 'auto' ? detectUploadType(headers) : state.uploadTypeMode;
      let payload;
      let summary = '';

      if (detected === 'payment') {
        payload = parsePaymentRows(matrix, file.name);
        summary = `${fmtNum(payload.rows.length)} entri pembayaran siap diterapkan ke section Payment.`;
      } else if (detected === 'stock') {
        payload = parseStockRows(matrix, file.name);
        summary = `${fmtNum(payload.rows.length)} SKU stok on-hand siap diterapkan ke Monitoring Stock.`;
      } else {
        payload = parseSalesRows(matrix, `Excel: ${file.name}`);
        summary = `${fmtNum(payload.records.length)} transaksi (${payload.meta.months.length} bulan, s/d ${fmtDateShort(payload.meta.latestDate)})${payload.meta.fixedGrossRows ? ` · ${payload.meta.fixedGrossRows} Gross auto-fix` : ''}.`;
      }

      state.pendingUpload = { type: detected, fileName: file.name, payload, summary };
      $('#previewTypeBadge').textContent = detected.toUpperCase();
      $('#previewFileName').textContent = file.name;
      $('#previewRowCount').textContent = detected === 'sales' ? `${fmtNum(payload.records.length)} baris` : `${fmtNum(payload.rows.length)} baris`;
      $('#previewDetails').textContent = summary;
      $('#uploadPreview').classList.remove('hidden');
      $('#applyUploadBtn').disabled = false;
    } catch (err) {
      console.error(err);
      showToast('Gagal membaca file Excel/CSV. Pastikan format tidak rusak.', 'danger');
    }
  }

  async function applyPendingUpload() {
    if (!state.pendingUpload) return;
    const { type, payload } = state.pendingUpload;
    if (type === 'sales') {
      state.dataset = payload;
      state.activeMonth = payload.meta.defaultMonth || state.activeMonth;
      state.noticeDismissed = false;
      await idbSet('sales_dataset', payload);
      navigateTo('dashboard');
    } else if (type === 'payment') {
      state.paymentData = payload;
      await idbSet('payment_dataset', payload);
      navigateTo('payment');
    } else if (type === 'stock') {
      state.stockData = payload;
      await idbSet('stock_dataset', payload);
      navigateTo('stock');
    }
    closeUploadModal();
    renderAll(true);
    showToast(`Data ${type.toUpperCase()} berhasil diperbarui!`, 'ok');
  }

  /* ---- Dual-Mode Refresh / Sync ---- */
  async function refreshData() {
    const icon = $('#refreshIcon');
    const dot = $('#dataStatusDot');
    icon.classList.add('spin');
    dot.classList.add('syncing');

    try {
      const syncUrl = (state.config.sheetSyncUrl || '').trim();
      if (syncUrl) {
        const res = await fetch(`${syncUrl}${syncUrl.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        let parsed;
        if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
          const j = JSON.parse(text);
          parsed = j.records ? j : parseSalesRows(Array.isArray(j) ? j : [], 'Google Sheet Sync');
        } else {
          const wb = XLSX.read(text, { type: 'string' });
          const matrix = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
          parsed = parseSalesRows(matrix, 'Google Sheet Live');
        }
        if (parsed && parsed.records && parsed.records.length) {
          state.dataset = parsed;
          state.activeMonth = parsed.meta.defaultMonth || state.activeMonth;
          await idbSet('sales_dataset', parsed);
          renderAll(true);
          showToast(`Sinkronisasi live berhasil: ${fmtNum(parsed.records.length)} transaksi!`, 'ok');
        } else {
          throw new Error('Data kosong');
        }
      } else {
        // Refresh from repo default JSON (cache-busted) if served via HTTP(S)
        if (location.protocol.startsWith('http')) {
          const res = await fetch(`./data/dashboard-data.json?t=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            const fresh = await res.json();
            if (fresh?.records?.length) {
              state.dataset = fresh;
              if (!fresh.meta.months.includes(state.activeMonth)) {
                state.activeMonth = fresh.meta.defaultMonth;
              }
              await idbDel('sales_dataset');
              renderAll(true);
              showToast(`Data tersinkron dari server (${fmtNum(fresh.records.length)} baris, s/d ${fmtDateShort(fresh.meta.latestDate)}).`, 'ok');
              return;
            }
          }
        }
        renderAll(true);
        showToast(`Dashboard diperbarui (${fmtNum(state.dataset.records.length)} baris aktif).`, 'ok');
      }
    } catch (err) {
      console.error(err);
      showToast('Gagal sinkronisasi live dari URL. Periksa izin publikasi CSV Google Sheet.', 'danger', 4500);
    } finally {
      setTimeout(() => {
        icon.classList.remove('spin');
        dot.classList.remove('syncing');
      }, 450);
    }
  }

  /* ---- Export CSV ---- */
  function exportSummaryCsv() {
    const a = state.lastAnalytics;
    if (!a) return;
    const lines = [
      ['Laporan', `iBox Lippo Plaza Kendari (X089) - ${fmtMonthLabel(a.monthStr, true)} - ${state.metricMode.toUpperCase()}`],
      ['Periode', `Hari ke-${a.elapsedDays} dari ${a.totalDays} (Sisa ${a.remainingDays})`],
      [],
      ['PILLAR', 'Target', 'MtD', 'Qty', 'Estimasi', '%Estimasi', 'GAP', 'Target Daily', 'Insight'],
      ...a.pillarRows.map((p) => [p.pillar, Math.round(p.target), Math.round(p.mtd), p.qty, Math.round(p.est), p.pctEst.toFixed(1) + '%', Math.round(p.gap), Math.round(p.targetDaily), `"${p.insight.text}"`]),
      ['TOTAL TOKO', Math.round(a.storeTarget), Math.round(a.mtd), a.totalQty, Math.round(a.storeKpi.est), a.storeKpi.pctEst.toFixed(1) + '%', Math.round(a.storeKpi.gap), Math.round(a.storeKpi.targetDaily), `"${a.storeInsight.text}"`],
      [],
      ['STAFF', 'Bobot', 'Target', 'MtD', 'Estimasi', '%Estimasi', 'GAP', 'Target Daily', 'Boltech AR%', 'Insight'],
      ...a.staffRows.map((s) => [s.name, s.weight + '%', Math.round(s.target), Math.round(s.mtd), Math.round(s.est), s.pctEst.toFixed(1) + '%', Math.round(s.gap), Math.round(s.targetDaily), s.boltechAr.toFixed(1) + '%', `"${s.insight.text}"`]),
    ];
    const csv = lines.map((l) => l.join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `iBox-Kendari-Report-${a.monthStr}-${state.metricMode}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Ringkasan CSV berhasil diunduh.', 'ok');
  }

  /* ---- Staff Photo Crop & Compression ---- */
  function processStaffPhoto(file, staffId) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Pilih file gambar (JPG, PNG, WebP).', 'warn');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        state.photos[staffId] = dataUrl;
        savePhotos();
        renderStaffSection(state.lastAnalytics);
        if (window.lucide) lucide.createIcons();
        showToast('Foto profil staff berhasil diperbarui!', 'ok');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /* ========================================================================
     8. GSAP, LENIS & MOTION CARD HOVER
  ======================================================================== */
  function initSmoothScroll() {
    if (window.Lenis && window.innerWidth > 900) {
      state.lenis = new Lenis({
        duration: 1.05,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.5,
      });
      function raf(time) {
        if (state.lenis) state.lenis.raf(time);
        requestAnimationFrame(raf);
      }
      requestAnimationFrame(raf);
    }
  }

  function triggerSectionAnimation() {
    if (!window.gsap) return;
    const active = $(`#section-${state.activeSection}`);
    if (!active) return;
    const items = $$('.reveal-item, .kpi-card, .staff-card, .panel-card', active);
    gsap.killTweensOf(items);
    gsap.fromTo(
      items,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.45, stagger: 0.04, ease: 'power3.out', clearProps: 'transform,opacity' }
    );
  }

  function attachMotionCardHandlers() {
    $$('.motion-card').forEach((card) => {
      if (card.dataset.motionBound) return;
      card.dataset.motionBound = '1';
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      });
    });
  }

  /* ========================================================================
     9. EVENT LISTENERS & BOOTSTRAP
  ======================================================================== */
  function bindEvents() {
    // Sidebar navigation
    $$('[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.section));
    });
    $$('[data-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigateTo(el.dataset.nav);
      });
    });
    $('#goToPerformanceBtn').addEventListener('click', () => navigateTo('performance'));

    // Mobile Hamburger
    $('#hamburgerBtn').addEventListener('click', () => {
      $('#mainSidebar').classList.add('open');
      $('#sidebarBackdrop').classList.remove('hidden');
      $('#hamburgerBtn').setAttribute('aria-expanded', 'true');
    });
    $('#closeSidebarBtn').addEventListener('click', closeMobileSidebar);
    $('#sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    // Month Selector
    $('#monthSelect').addEventListener('change', (e) => {
      state.activeMonth = e.target.value;
      state.txPage = 1;
      renderAll(true);
    });

    // Gross / SRP Toggle
    $$('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        if (mode === state.metricMode) return;
        state.metricMode = mode;
        state.config.metricMode = mode;
        saveConfig();
        $$('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
        renderAll(false);
        showToast(`Basis perhitungan diubah ke ${mode === 'srp' ? 'SRP (inc. PPN)' : 'Gross (ex-PPN)'}.`, 'ok');
      });
    });

    // Refresh
    $('#refreshBtn').addEventListener('click', refreshData);

    // Upload triggers
    $('#openUploadBtn').addEventListener('click', () => openUploadModal('auto'));
    $('#openUploadBtnSide').addEventListener('click', () => { closeMobileSidebar(); openUploadModal('auto'); });
    $('#uploadPaymentBtn').addEventListener('click', () => openUploadModal('payment'));
    $('#uploadPaymentBannerBtn').addEventListener('click', () => openUploadModal('payment'));
    $('#uploadStockBtn').addEventListener('click', () => openUploadModal('stock'));
    $('#uploadStockBannerBtn').addEventListener('click', () => openUploadModal('stock'));
    $('#closeUploadModalBtn').addEventListener('click', closeUploadModal);
    $('#cancelUploadBtn').addEventListener('click', closeUploadModal);
    $('#uploadModal').addEventListener('click', (e) => { if (e.target.id === 'uploadModal') closeUploadModal(); });

    $$('.upload-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.uploadTypeMode = tab.dataset.uploadType;
        $$('.upload-tab').forEach((t) => t.classList.toggle('active', t === tab));
      });
    });

    const dz = $('#dropZone');
    const fInput = $('#excelFileInput');
    $('#browseFileBtn').addEventListener('click', (e) => { e.stopPropagation(); fInput.click(); });
    dz.addEventListener('click', () => fInput.click());
    fInput.addEventListener('change', (e) => handleFileSelected(e.target.files[0]));
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('dragover'); }));
    dz.addEventListener('drop', (e) => handleFileSelected(e.dataTransfer.files[0]));
    $('#applyUploadBtn').addEventListener('click', applyPendingUpload);

    // Settings Drawer
    $('#openSettingsBtn').addEventListener('click', () => openSettingsDrawer('targets'));
    $('#openSettingsBtnSide').addEventListener('click', () => { closeMobileSidebar(); openSettingsDrawer('targets'); });
    $('#openStaffSettingsBtn').addEventListener('click', () => openSettingsDrawer('staffCfg'));
    $('#closeSettingsBtn').addEventListener('click', closeSettingsDrawer);
    $('#settingsBackdrop').addEventListener('click', closeSettingsDrawer);
    $$('.drawer-tab').forEach((b) => b.addEventListener('click', () => switchDrawerTab(b.dataset.tab)));
    $('#saveSettingsBtn').addEventListener('click', saveSettingsFromDrawer);

    $('#addStaffBtn').addEventListener('click', () => {
      const current = $$('.staff-cfg-item').map((el) => ({
        id: el.dataset.id,
        name: $('.cfg-staff-name', el).value,
        role: $('.cfg-staff-role', el).value,
        weight: Number($('.cfg-staff-weight', el).value) || 0,
        photo: el.dataset.photo,
      }));
      current.push({ id: slugify(`staff-${Date.now()}`), name: '', role: 'ERO · Sales Associate', weight: 0, photo: '' });
      renderStaffConfigList(current);
    });

    $('#resetTargetDefaultsBtn').addEventListener('click', () => {
      const def = cloneDeep(window.__IBOX_DEFAULT_CONFIG__);
      state.config = { ...def, sheetSyncUrl: state.config.sheetSyncUrl };
      populateSettingsDrawer();
      showToast('Nilai target direset ke default Executive (klik Simpan untuk menerapkan).', 'warn');
    });

    // Export CSV & Config JSON
    $('#exportReportBtnSide').addEventListener('click', () => { closeMobileSidebar(); exportSummaryCsv(); });
    $('#exportConfigBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state.config, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ibox-kendari-config.json';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('File konfigurasi berhasil diekspor.', 'ok');
    });
    $('#importConfigBtn').addEventListener('click', () => $('#importConfigInput').click());
    $('#importConfigInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const cfg = JSON.parse(await f.text());
        state.config = { ...loadConfig(), ...cfg };
        saveConfig();
        populateSettingsDrawer();
        renderAll(true);
        showToast('Konfigurasi berhasil diimpor!', 'ok');
      } catch {
        showToast('File JSON konfigurasi tidak valid.', 'danger');
      }
    });

    $('#resetDataBtn').addEventListener('click', async () => {
      await idbDel('sales_dataset');
      await idbDel('payment_dataset');
      await idbDel('stock_dataset');
      localStorage.removeItem(STORAGE_KEYS.CONFIG);
      state.paymentData = null;
      state.stockData = null;
      state.dataset = cloneDeep(window.__IBOX_INITIAL_DATA__);
      state.config = loadConfig();
      state.activeMonth = state.dataset.meta.defaultMonth;
      $('#paymentLiveArea').classList.add('hidden');
      $('#stockLiveArea').classList.add('hidden');
      closeSettingsDrawer();
      renderAll(true);
      showToast('Semua data dikembalikan ke default repo.', 'ok');
    });

    // Global Search
    const sInput = $('#globalSearchInput');
    let searchTimer = null;
    sInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        renderSearchDropdown(state.searchQuery);
        renderAll(false);
      }, 140);
    });
    sInput.addEventListener('focus', () => {
      if (state.searchQuery.trim()) renderSearchDropdown(state.searchQuery);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#globalSearchWrap')) {
        $('#searchResultsPanel').classList.add('hidden');
      }
    });
    const clearSearch = () => {
      state.searchQuery = '';
      sInput.value = '';
      $('#searchResultsPanel').classList.add('hidden');
      renderAll(false);
    };
    $('#clearSearchBtn').addEventListener('click', clearSearch);
    $('#resetSearchBannerBtn').addEventListener('click', clearSearch);

    // Keyboard shortcuts (/ for search, Escape to close)
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        e.preventDefault();
        sInput.focus();
      } else if (e.key === 'Escape') {
        $('#searchResultsPanel').classList.add('hidden');
        closeSettingsDrawer();
        closeUploadModal();
        closeMobileSidebar();
      }
    });

    // Notice dismiss
    $('#dismissNoticeBtn').addEventListener('click', () => {
      state.noticeDismissed = true;
      $('#dataNoticeBanner').classList.add('hidden');
    });

    // Performance Pillar chips
    $$('#pillarFilterRow .filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const p = chip.dataset.pillar;
        state.txFilterPillar = p;
        state.txPage = 1;
        $$('#pillarFilterRow .filter-chip').forEach((c) => c.classList.toggle('active', c === chip));
        $('#txPillarSelect').value = p;
        renderTransactionsTable(state.lastAnalytics);
      });
    });

    $('#txPillarSelect').addEventListener('change', (e) => {
      state.txFilterPillar = e.target.value;
      state.txPage = 1;
      $$('#pillarFilterRow .filter-chip').forEach((c) => c.classList.toggle('active', c.dataset.pillar === e.target.value));
      renderTransactionsTable(state.lastAnalytics);
    });
    $('#txStaffSelect').addEventListener('change', (e) => {
      state.txFilterStaff = e.target.value;
      state.txPage = 1;
      renderTransactionsTable(state.lastAnalytics);
    });
    $('#txPrevBtn').addEventListener('click', () => { state.txPage -= 1; renderTransactionsTable(state.lastAnalytics); });
    $('#txNextBtn').addEventListener('click', () => { state.txPage += 1; renderTransactionsTable(state.lastAnalytics); });

    // Shared Staff Photo Input
    $('#staffPhotoInput').addEventListener('change', (e) => {
      if (e.target.files[0] && state.targetPhotoStaffId) {
        processStaffPhoto(e.target.files[0], state.targetPhotoStaffId);
      }
    });
  }

  async function init() {
    state.config = loadConfig();
    state.photos = loadPhotos();
    state.metricMode = state.config.metricMode || 'gross';
    $$('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.metricMode));

    // Load cached uploaded datasets from IndexedDB, fallback to pre-bundled initial-data.js
    const cachedSales = await idbGet('sales_dataset');
    const cachedPayment = await idbGet('payment_dataset');
    const cachedStock = await idbGet('stock_dataset');

    state.dataset = cachedSales?.records?.length ? cachedSales : cloneDeep(window.__IBOX_INITIAL_DATA__);
    state.paymentData = cachedPayment?.rows?.length ? cachedPayment : null;
    state.stockData = cachedStock?.rows?.length ? cachedStock : null;

    if (!state.dataset) {
      showToast('Gagal memuat dataset awal. Coba refresh halaman.', 'danger');
      return;
    }

    state.activeMonth = state.dataset.meta?.defaultMonth || '2026-12';

    initSmoothScroll();
    bindEvents();
    renderAll(true);
    attachMotionCardHandlers();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
