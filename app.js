'use strict';

// ---------- Utilities ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (iso, lang = 'en') => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lang === 'en' ? 'en-US' : 'es-US',
    { year: 'numeric', month: 'long', day: 'numeric' });
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Local database (IndexedDB) ----------
const DB = {
  db: null,
  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('inspecciones', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('inspections', { keyPath: 'id' });
        const photos = db.createObjectStore('photos', { keyPath: 'id' });
        photos.createIndex('inspectionId', 'inspectionId');
      };
      req.onsuccess = () => { this.db = req.result; resolve(); };
      req.onerror = () => reject(req.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction(store, mode);
      let out;
      const req = fn(t.objectStore(store));
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  },
  all: (store) => DB.tx(store, 'readonly', (s) => s.getAll()),
  get: (store, id) => DB.tx(store, 'readonly', (s) => s.get(id)),
  put: (store, v) => DB.tx(store, 'readwrite', (s) => s.put(v)),
  del: (store, id) => DB.tx(store, 'readwrite', (s) => s.delete(id)),
  photosOf: (inspectionId) => DB.tx('photos', 'readonly', (s) => s.index('inspectionId').getAll(inspectionId)),
};

// ---------- Photos ----------
const photoUrls = new Map();

async function photoUrl(id) {
  if (photoUrls.has(id)) return photoUrls.get(id);
  const p = await DB.get('photos', id);
  if (!p) return '';
  const url = URL.createObjectURL(new Blob([p.data], { type: p.type || 'image/jpeg' }));
  photoUrls.set(id, url);
  return url;
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the image')); };
    img.src = url;
  });
}

// Shrinks the photo so it doesn't take too much space on the phone.
async function compressImage(blob, maxSide = 1600, quality = 0.78) {
  const img = await loadImage(blob);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  const out = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  return { blob: out, width: w, height: h };
}

async function savePhoto(inspectionId, file) {
  const { blob, width, height } = await compressImage(file);
  const id = uid();
  await DB.put('photos', {
    id, inspectionId, type: 'image/jpeg', width, height,
    data: await blob.arrayBuffer(), createdAt: Date.now(),
  });
  return id;
}

async function deletePhoto(id) {
  await DB.del('photos', id);
  if (photoUrls.has(id)) { URL.revokeObjectURL(photoUrls.get(id)); photoUrls.delete(id); }
}

// ---------- Model ----------
let cur = null; // open inspection
let saveTimer = null;
const openItems = new Set();

function areaName(area, lang = 'en') {
  if (area.customName) return area.customName;
  const t = AREA_TYPES[area.type] || AREA_TYPES.otro;
  if (t.numbered) {
    if (area.num === 1) return lang === 'en' ? t.firstEn : t.firstEs;
    return `${t[lang]} ${area.num}`;
  }
  return t[lang];
}

function itemLabel(item, lang = 'en') {
  if (item.custom) return item.label;
  const tr = ITEMS[item.key];
  return tr ? tr[lang === 'en' ? 1 : 0] : item.label || item.key;
}

function makeArea(type, num, customName) {
  const t = AREA_TYPES[type] || AREA_TYPES.otro;
  return {
    id: uid(), type, num: num || 1, customName: customName || '', notes: '', smells: [],
    items: t.items.map((key) => ({
      id: uid(), key, custom: false, label: '', status: 'pending', problem: '', action: '', photos: [], photoNotes: {},
    })),
  };
}

// Brings inspections saved by older versions of the app up to date (nothing is lost).
function normalizeInspection(insp) {
  if (!insp) return insp;
  if (!Array.isArray(insp.ancillary)) insp.ancillary = [];
  for (const a of insp.areas || []) {
    if (!Array.isArray(a.smells)) a.smells = [];
    for (const it of a.items || []) {
      if (!Array.isArray(it.photos)) it.photos = [];
      if (!it.photoNotes || typeof it.photoNotes !== 'object') it.photoNotes = {};
      if (it.problem == null) it.problem = '';
      if (it.action == null) it.action = '';
    }
  }
  if (insp.bedrooms == null) insp.bedrooms = insp.areas.filter((a) => a.type === 'habitacion').length;
  if (insp.bathrooms == null) insp.bathrooms = insp.areas.filter((a) => a.type === 'bano').length;
  return insp;
}

// Quick damage words for the Comments field.
const QUICK_COMMENTS = ['Dirty', 'Damaged', 'Broken', 'Missing', 'Stained', 'Scuffs', 'Holes', 'Nails', 'Cracked',
  'Leaking', 'Loose', 'Not working', 'Discolored', 'Worn', 'Mold', 'Items left', 'Needs inspection by professional technician'];

function nextNum(insp, type) {
  const nums = insp.areas.filter((a) => a.type === type).map((a) => a.num || 1);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

function areaStats(area) {
  const total = area.items.length;
  const done = area.items.filter((i) => i.status !== 'pending').length;
  const issues = area.items.filter((i) => i.status === 'repair' || i.status === 'replace').length;
  return { total, done, issues };
}

function inspStats(insp) {
  let total = 0, done = 0, repair = 0, replace = 0;
  for (const a of insp.areas) for (const i of a.items) {
    total++;
    if (i.status !== 'pending') done++;
    if (i.status === 'repair') repair++;
    if (i.status === 'replace') replace++;
  }
  return { total, done, repair, replace, issues: repair + replace };
}

function scheduleSave() {
  if (!cur) return;
  cur.updatedAt = Date.now();
  clearTimeout(saveTimer);
  const snapshot = cur;
  saveTimer = setTimeout(() => DB.put('inspections', snapshot).catch((e) => alert('Error saving: ' + e.message)), 300);
}

async function flushSave() {
  if (!cur) return;
  clearTimeout(saveTimer);
  await DB.put('inspections', cur);
}

async function loadInspection(id) {
  if (cur && cur.id === id) return cur;
  await flushSave();
  cur = normalizeInspection(await DB.get('inspections', id));
  openItems.clear();
  return cur;
}

// ---------- Router ----------
const app = () => $('#app');

async function route() {
  const hash = location.hash.slice(1) || '/';
  const parts = hash.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (parts.length === 0) return await renderHome();
    if (parts[0] === 'nueva') return renderForm(null);
    if (parts[0] === 'i' && parts[1]) {
      const insp = normalizeInspection(await loadInspection(parts[1]));
      if (!insp) { location.hash = '#/'; return; }
      if (parts[2] === 'info') return renderForm(insp);
      if (parts[2] === 'a' && parts[3]) return await renderArea(insp, parts[3]);
      return await renderInspection(insp);
    }
    location.hash = '#/';
  } catch (e) {
    console.error(e);
    app().innerHTML = `<div class="card error">Something went wrong: ${esc(e.message)}</div>`;
  }
}

// ---------- Screen: inspection list ----------
async function renderHome() {
  await flushSave();
  cur = null;
  const list = (await DB.all('inspections')).sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
  setTitle('Inspections');
  app().innerHTML = `
    <a class="btn primary block big" href="#/nueva">+ New inspection</a>
    ${list.length ? '' : '<p class="muted center">No inspections yet. Tap "New inspection" to start.</p>'}
    <div class="list">
      ${list.map((i) => {
        const s = inspStats(i);
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        return `<a class="card link" href="#/i/${i.id}">
          <div class="card-title">${esc(i.address || 'No address')}</div>
          <div class="muted">${esc(fmtDate(i.date))}${i.client ? ' · ' + esc(i.client) : ''}</div>
          <div class="chips">
            <span class="chip">${pct}% reviewed</span>
            ${s.repair ? `<span class="chip repair">${s.repair} repair</span>` : ''}
            ${s.replace ? `<span class="chip replace">${s.replace} replace</span>` : ''}
          </div>
        </a>`;
      }).join('')}
    </div>
    <div class="footer-actions">
      <label class="btn ghost">Import backup
        <input type="file" accept=".json,application/json" data-act="import" hidden>
      </label>
    </div>`;
}

// ---------- Screen: new inspection / edit details ----------
function renderForm(insp) {
  const isNew = !insp;
  const v = insp || { address: '', client: '', tenant: '', date: today(), inspectors: localStorageGet('inspectors') || '', type: 'moveout', notes: '' };
  setTitle(isNew ? 'New inspection' : 'Inspection details', isNew ? '#/' : `#/i/${insp.id}`);
  app().innerHTML = `
    <form id="inspForm" class="card form">
      <label>Property address *
        <input name="address" required value="${esc(v.address)}" placeholder="123 Main St, City" autocomplete="off">
      </label>
      <label>Client / company
        <input name="client" value="${esc(v.client)}" placeholder="Real estate company">
      </label>
      <label>Tenant (optional)
        <input name="tenant" value="${esc(v.tenant)}">
      </label>
      <div class="row2">
        <label>Date
          <input type="date" name="date" value="${esc(v.date)}">
        </label>
        <label>Type
          <select name="type">
            ${Object.entries(INSPECTION_TYPES).map(([k, t]) => `<option value="${k}" ${v.type === k ? 'selected' : ''}>${t.en}</option>`).join('')}
          </select>
        </label>
      </div>
      <label>Inspector(s)
        <input name="inspectors" value="${esc(v.inspectors)}" placeholder="Names">
      </label>
      <label>Technician's comments (general)
        <textarea name="notes" rows="2" placeholder="E.g. Musty smell in bathroom 1">${esc(v.notes)}</textarea>
      </label>
      <div class="row2">
        <label>Bedrooms <input type="number" name="bedrooms" value="${esc(v.bedrooms ?? 3)}" min="0" max="10" inputmode="numeric"></label>
        <label>Bathrooms <input type="number" name="bathrooms" value="${esc(v.bathrooms ?? 2)}" min="0" max="10" inputmode="numeric"></label>
      </div>
      ${isNew ? `
        <h3>Areas of the house</h3>
        <div class="checks">
          ${[['exterior', 1], ['entrada', 1], ['sala', 1], ['comedor', 1], ['cocina', 1], ['pasillo', 1],
             ['lavanderia', 1], ['garaje', 1], ['atico', 1], ['sotano', 0], ['sistemas', 1]]
            .map(([k, on]) => `<label class="check"><input type="checkbox" name="area_${k}" ${on ? 'checked' : ''}> ${AREA_TYPES[k].en}</label>`).join('')}
        </div>
        <p class="muted small">You can add or remove areas later.</p>` : ''}
      <button class="btn primary block big" type="submit">${isNew ? 'Create inspection' : 'Save'}</button>
    </form>`;

  $('#inspForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const data = {
      address: f.get('address').trim(), client: f.get('client').trim(), tenant: f.get('tenant').trim(),
      date: f.get('date') || today(), type: f.get('type'), inspectors: f.get('inspectors').trim(),
      notes: f.get('notes').trim(),
      bedrooms: Math.min(10, Math.max(0, parseInt(f.get('bedrooms'), 10) || 0)),
      bathrooms: Math.min(10, Math.max(0, parseInt(f.get('bathrooms'), 10) || 0)),
    };
    localStorageSet('inspectors', data.inspectors);
    if (isNew) {
      const areas = [];
      const add = (k) => { if (f.get('area_' + k)) areas.push(makeArea(k)); };
      add('exterior'); add('entrada'); add('sala'); add('comedor'); add('cocina'); add('pasillo');
      for (let n = 1; n <= data.bedrooms; n++) areas.push(makeArea('habitacion', n));
      for (let n = 1; n <= data.bathrooms; n++) areas.push(makeArea('bano', n));
      add('lavanderia'); add('garaje'); add('atico'); add('sotano'); add('sistemas');
      cur = { id: uid(), ...data, areas, createdAt: Date.now(), updatedAt: Date.now() };
      await DB.put('inspections', cur);
      location.hash = `#/i/${cur.id}`;
    } else {
      Object.assign(insp, data);
      await flushSave();
      location.hash = `#/i/${insp.id}`;
    }
  };
}

// ---------- Screen: inspection ----------
async function renderInspection(insp) {
  const s = inspStats(insp);
  const cover = insp.coverPhoto ? await photoUrl(insp.coverPhoto) : '';
  setTitle(insp.address || 'Inspection', '#/');
  app().innerHTML = `
    <div class="card">
      ${cover
        ? `<label class="cover" style="background-image:url('${cover}')"><span>Change front photo</span>
             <input type="file" accept="image/*" data-act="coverPhoto" hidden></label>`
        : `<label class="cover empty">📷 Add front photo of the house (report cover)
             <input type="file" accept="image/*" data-act="coverPhoto" hidden></label>`}
      <div class="card-title">${esc(insp.address)}</div>
      <div class="muted">${esc(fmtDate(insp.date))} · ${esc(INSPECTION_TYPES[insp.type]?.en || '')}</div>
      ${insp.client ? `<div class="muted">Client: ${esc(insp.client)}</div>` : ''}
      ${insp.inspectors ? `<div class="muted">Inspector(s): ${esc(insp.inspectors)}</div>` : ''}
      <div class="chips">
        <span class="chip">${s.done}/${s.total} reviewed</span>
        <span class="chip repair">${s.repair} repair</span>
        <span class="chip replace">${s.replace} replace</span>
      </div>
      <a class="small-link" href="#/i/${insp.id}/info">Edit details</a>
    </div>

    <h3>Areas</h3>
    <div class="list">
      ${insp.areas.map((a) => {
        const st = areaStats(a);
        const cls = st.done === st.total ? 'complete' : st.done ? 'partial' : '';
        return `<a class="card link area-row ${cls}" href="#/i/${insp.id}/a/${a.id}">
          <div>
            <div class="card-title">${esc(areaName(a))}</div>
            <div class="muted small">${st.done}/${st.total} reviewed</div>
          </div>
          ${st.issues ? `<span class="badge">${st.issues}</span>` : (st.done === st.total ? '<span class="done-mark">✓</span>' : '')}
        </a>`;
      }).join('')}
    </div>

    <div class="card form">
      <h3>Key ancillary items</h3>
      <p class="muted small">Air filters, smoke / CO alarms and fire extinguishers.</p>
      <div id="ancList">${insp.ancillary.map((e) => ancillaryHtml(insp, e)).join('')}</div>
      <button class="btn block" data-act="addAnc">+ Add filter / alarm</button>
    </div>

    <div class="card form">
      <h3>Add area</h3>
      <div class="row2">
        <select id="newAreaType">
          ${Object.entries(AREA_TYPES).map(([k, t]) => `<option value="${k}">${t.en}</option>`).join('')}
        </select>
        <input id="newAreaName" placeholder="Name (optional)">
      </div>
      <button class="btn block" data-act="addArea">+ Add area</button>
    </div>

    <div class="card form">
      <h3>Report</h3>
      <label class="check"><input type="checkbox" id="reportOk" ${localStorageGet('reportOk') === '0' ? '' : 'checked'}> Include list of items in good condition</label>
      <button class="btn primary block big" data-act="report">Download PDF report</button>
    </div>

    <div class="footer-actions">
      <button class="btn ghost" data-act="backup">Download backup</button>
      <button class="btn ghost danger" data-act="deleteInsp">Delete inspection</button>
    </div>`;
}

function ancillaryHtml(insp, e) {
  const t = ANCILLARY_TYPES[e.type] || ANCILLARY_TYPES.smokeWired;
  const locations = [...new Set([...insp.areas.map((a) => areaName(a)), e.location].filter(Boolean))];
  const cls = (s) => (ANCILLARY_GOOD.includes(s) ? 'good' : ANCILLARY_NEUTRAL.includes(s) ? 'neutral' : 'bad');
  return `<div class="anc" data-anc="${e.id}">
    <div class="row2">
      <select data-anc-field="type">
        ${Object.entries(ANCILLARY_TYPES).map(([k, v]) => `<option value="${k}" ${e.type === k ? 'selected' : ''}>${v.en}</option>`).join('')}
      </select>
      <select data-anc-field="location">
        <option value="" ${e.location ? '' : 'selected'}>Location…</option>
        ${locations.map((l) => `<option value="${esc(l)}" ${e.location === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
      </select>
    </div>
    <input data-anc-field="detail" value="${esc(e.detail)}" placeholder="${esc(t.detail)}">
    <div class="anc-status">
      ${t.statuses.map((s) => `<button class="${cls(s)} ${e.status === s ? 'on' : ''}" data-act="ancStatus" data-v="${esc(s)}">${esc(s)}</button>`).join('')}
    </div>
    <button class="small-link danger" data-act="delAnc">Remove</button>
  </div>`;
}

// ---------- Screen: area ----------
async function renderArea(insp, areaId) {
  const area = insp.areas.find((a) => a.id === areaId);
  if (!area) { location.hash = `#/i/${insp.id}`; return; }
  setTitle(areaName(area), `#/i/${insp.id}`);
  const idx = insp.areas.indexOf(area);
  const prev = insp.areas[idx - 1];
  const next = insp.areas[idx + 1];
  const items = await Promise.all(area.items.map((it) => itemHtml(it)));
  app().innerHTML = `
    <div class="area-tools">
      <span class="muted" id="areaProgress"></span>
      <button class="btn small" data-act="allOk">Mark remaining as OK</button>
    </div>
    <div id="items">${items.join('')}</div>
    <div class="card form">
      <div class="row2">
        <input id="newItem" placeholder="Add another item…">
        <button class="btn" data-act="addItem">Add</button>
      </div>
    </div>
    <div class="card form">
      <h3>Smell test</h3>
      <div class="quick" id="smells">
        ${SMELLS.map((s) => `<button class="quick-chip ${area.smells.includes(s) ? 'on' : ''}" data-act="smell" data-v="${esc(s)}">${esc(s)}</button>`).join('')}
      </div>
    </div>
    <div class="card form">
      <label>Area notes
        <textarea data-area-field="notes" rows="2">${esc(area.notes)}</textarea>
      </label>
      <label>Area name
        <input data-area-field="customName" value="${esc(area.customName)}" placeholder="${esc(areaName({ ...area, customName: '' }))}">
      </label>
    </div>
    <div class="nav-areas">
      ${prev ? `<a class="btn" href="#/i/${insp.id}/a/${prev.id}">‹ ${esc(areaName(prev))}</a>` : '<span></span>'}
      ${next ? `<a class="btn primary" href="#/i/${insp.id}/a/${next.id}">${esc(areaName(next))} ›</a>` : `<a class="btn primary" href="#/i/${insp.id}">Finish ✓</a>`}
    </div>
    <div class="footer-actions">
      <button class="btn ghost danger" data-act="deleteArea">Delete this area</button>
    </div>`;
  updateAreaProgress(area);
}

function updateAreaProgress(area) {
  const el = $('#areaProgress');
  if (!el) return;
  const st = areaStats(area);
  el.textContent = `${st.done}/${st.total} reviewed${st.issues ? ` · ${st.issues} need work` : ''}`;
}

async function itemHtml(item) {
  const issue = item.status === 'repair' || item.status === 'replace';
  const open = issue || openItems.has(item.id);
  const photoRows = await Promise.all(item.photos.map(async (pid) =>
    `<div class="photo-row">
       <button class="thumb" data-act="viewPhoto" data-photo="${pid}" style="background-image:url('${await photoUrl(pid)}')"></button>
       <textarea data-photo-note="${pid}" rows="2" placeholder="Photo caption (damage only), e.g. Faucet leaking">${esc(item.photoNotes?.[pid] || '')}</textarea>
     </div>`));
  return `<div class="item st-${item.status}" data-item="${item.id}">
    <div class="item-name">${esc(itemLabel(item))}${item.photos.length && !open ? ` <span class="muted small">📷${item.photos.length}</span>` : ''}</div>
    <div class="seg">
      ${['ok', 'repair', 'replace', 'na'].map((s) =>
        `<button class="seg-${s} ${item.status === s ? 'on' : ''}" data-act="status" data-v="${s}">${STATUS[s].en}</button>`).join('')}
    </div>
    ${open ? `
      <div class="details">
        <label>Comments (damage only)
          <textarea data-field="problem" rows="2" placeholder="E.g. Dirty / Scuffs">${esc(item.problem)}</textarea>
        </label>
        <div class="quick">
          ${QUICK_COMMENTS.map((q) => `<button class="quick-chip" data-act="quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
        <div class="photo-list">
          ${photoRows.join('')}
          <label class="add-photo wide">📷 Add photo
            <input type="file" accept="image/*" multiple data-act="addPhoto" hidden>
          </label>
        </div>
        ${item.action ? `<label>Internal notes (not included in report)
          <textarea data-field="action" rows="2">${esc(item.action)}</textarea>
        </label>` : ''}
        ${item.custom ? '<button class="small-link danger" data-act="delItem">Remove this item</button>' : ''}
      </div>` : `<button class="small-link" data-act="openItem">+ note / photo</button>`}
  </div>`;
}

async function rerenderItem(item) {
  const el = document.querySelector(`[data-item="${item.id}"]`);
  if (!el) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = await itemHtml(item);
  el.replaceWith(tmp.firstElementChild);
}

function currentArea() {
  const parts = location.hash.slice(1).split('/').filter(Boolean);
  if (!cur || parts[2] !== 'a') return null;
  return cur.areas.find((a) => a.id === parts[3]) || null;
}

// ---------- Events ----------
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-act]');
  if (!btn || btn.tagName === 'INPUT') return;
  const act = btn.dataset.act;
  const area = currentArea();
  const itemEl = btn.closest('[data-item]');
  const item = area && itemEl ? area.items.find((i) => i.id === itemEl.dataset.item) : null;

  try {
    switch (act) {
      case 'status': {
        const v = btn.dataset.v;
        item.status = item.status === v ? 'pending' : v;
        if (v === 'repair' || v === 'replace') openItems.add(item.id);
        scheduleSave();
        await rerenderItem(item);
        updateAreaProgress(area);
        if (item.status === 'repair' || item.status === 'replace') {
          const ta = document.querySelector(`[data-item="${item.id}"] textarea`);
          if (ta && !item.problem) ta.focus();
        }
        break;
      }
      case 'openItem':
        openItems.add(item.id);
        await rerenderItem(item);
        break;
      case 'smell': {
        const v = btn.dataset.v;
        if (area.smells.includes(v)) area.smells = area.smells.filter((s) => s !== v);
        else if (v === 'No odor') area.smells = ['No odor'];
        else area.smells = [...area.smells.filter((s) => s !== 'No odor'), v];
        await flushSave();
        document.querySelectorAll('#smells .quick-chip').forEach((b) => b.classList.toggle('on', area.smells.includes(b.dataset.v)));
        break;
      }
      case 'addAnc':
        cur.ancillary.push({ id: uid(), type: 'smokeWired', location: '', detail: '', status: '' });
        await flushSave();
        await renderInspection(cur);
        break;
      case 'ancStatus':
      case 'delAnc': {
        const e = cur.ancillary.find((x) => x.id === btn.closest('[data-anc]').dataset.anc);
        if (act === 'delAnc') {
          if (!confirm('Remove this item?')) return;
          cur.ancillary.splice(cur.ancillary.indexOf(e), 1);
        } else {
          e.status = e.status === btn.dataset.v ? '' : btn.dataset.v;
        }
        await flushSave();
        await renderInspection(cur);
        break;
      }
      case 'quick': {
        const q = btn.dataset.q;
        const parts = (item.problem || '').split('/').map((p) => p.trim()).filter(Boolean);
        const i = parts.findIndex((p) => p.toLowerCase() === q.toLowerCase());
        if (i >= 0) parts.splice(i, 1); else parts.push(q);
        item.problem = parts.join(' / ');
        const ta = itemEl.querySelector('textarea[data-field="problem"]');
        if (ta) ta.value = item.problem;
        scheduleSave();
        break;
      }
      case 'delItem':
        if (!confirm('Remove this item?')) return;
        for (const pid of item.photos) await deletePhoto(pid);
        area.items.splice(area.items.indexOf(item), 1);
        scheduleSave();
        itemEl.remove();
        updateAreaProgress(area);
        break;
      case 'allOk':
        area.items.forEach((i) => { if (i.status === 'pending') i.status = 'ok'; });
        scheduleSave();
        await renderArea(cur, area.id);
        break;
      case 'addItem': {
        const input = $('#newItem');
        const label = input.value.trim();
        if (!label) { input.focus(); return; }
        const it = { id: uid(), key: '', custom: true, label, status: 'pending', problem: '', action: '', photos: [], photoNotes: {} };
        area.items.push(it);
        openItems.add(it.id);
        scheduleSave();
        const tmp = document.createElement('div');
        tmp.innerHTML = await itemHtml(it);
        $('#items').appendChild(tmp.firstElementChild);
        input.value = '';
        updateAreaProgress(area);
        break;
      }
      case 'deleteArea':
        if (!confirm(`Delete the area "${areaName(area)}" and everything in it?`)) return;
        for (const it of area.items) for (const pid of it.photos) await deletePhoto(pid);
        cur.areas.splice(cur.areas.indexOf(area), 1);
        await flushSave();
        location.hash = `#/i/${cur.id}`;
        break;
      case 'addArea': {
        const type = $('#newAreaType').value;
        const name = $('#newAreaName').value.trim();
        const t = AREA_TYPES[type];
        const a = makeArea(type, t.numbered ? nextNum(cur, type) : 1, name);
        cur.areas.push(a);
        await flushSave();
        location.hash = `#/i/${cur.id}/a/${a.id}`;
        break;
      }
      case 'viewPhoto':
        showPhoto(btn.dataset.photo, item);
        break;
      case 'report': {
        const includeOk = $('#reportOk').checked;
        localStorageSet('reportOk', includeOk ? '1' : '0');
        await flushSave();
        await withBusy('Creating report…', () => generateReport(cur, { includeOk }));
        break;
      }
      case 'backup':
        await flushSave();
        await withBusy('Preparing backup…', () => exportBackup(cur));
        break;
      case 'deleteInsp':
        if (!confirm('Delete this entire inspection and all its photos? This cannot be undone.')) return;
        for (const p of await DB.photosOf(cur.id)) await deletePhoto(p.id);
        await DB.del('inspections', cur.id);
        cur = null;
        location.hash = '#/';
        break;
    }
  } catch (e) {
    console.error(e);
    alert('Error: ' + e.message);
  }
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  const area = currentArea();
  if (el.dataset.ancField && cur) {
    const e = cur.ancillary.find((x) => x.id === el.closest('[data-anc]').dataset.anc);
    e[el.dataset.ancField] = el.value;
    if (el.dataset.ancField === 'type') {
      if (!ANCILLARY_TYPES[e.type].statuses.includes(e.status)) e.status = '';
      flushSave().then(() => renderInspection(cur));
    } else {
      scheduleSave();
    }
  } else if (el.dataset.field && area) {
    const item = area.items.find((i) => i.id === el.closest('[data-item]').dataset.item);
    item[el.dataset.field] = el.value;
    scheduleSave();
  } else if (el.dataset.photoNote && area) {
    const item = area.items.find((i) => i.id === el.closest('[data-item]').dataset.item);
    item.photoNotes[el.dataset.photoNote] = el.value;
    scheduleSave();
  } else if (el.dataset.areaField && area) {
    area[el.dataset.areaField] = el.value;
    if (el.dataset.areaField === 'customName') setTitle(areaName(area), `#/i/${cur.id}`);
    scheduleSave();
  }
});

document.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.act === 'addPhoto') {
    const area = currentArea();
    const item = area.items.find((i) => i.id === el.closest('[data-item]').dataset.item);
    const files = [...el.files];
    if (!files.length) return;
    await withBusy(`Saving ${files.length > 1 ? files.length + ' photos' : 'photo'}…`, async () => {
      for (const f of files) item.photos.push(await savePhoto(cur.id, f));
      await flushSave();
    }).catch((e) => alert('Could not save the photo: ' + e.message));
    openItems.add(item.id);
    await rerenderItem(item);
  } else if (el.dataset.act === 'coverPhoto') {
    const file = el.files[0];
    if (!file || !cur) return;
    await withBusy('Saving photo…', async () => {
      const old = cur.coverPhoto;
      cur.coverPhoto = await savePhoto(cur.id, file);
      await flushSave();
      if (old) await deletePhoto(old);
    }).catch((e) => alert('Could not save the photo: ' + e.message));
    await renderInspection(cur);
  } else if (el.dataset.act === 'import') {
    const file = el.files[0];
    if (!file) return;
    await withBusy('Importing…', () => importBackup(file)).catch((e) => alert('Could not import: ' + e.message));
    el.value = '';
    await renderHome();
  }
});

// Full-screen photo viewer
async function showPhoto(pid, item) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<img src="${await photoUrl(pid)}" alt="">
    <div class="overlay-bar">
      <button class="btn danger" data-ov="del">Delete photo</button>
      <button class="btn primary" data-ov="close">Close</button>
    </div>`;
  ov.addEventListener('click', async (e) => {
    const a = e.target.dataset.ov;
    if (a === 'del') {
      if (!confirm('Delete this photo?')) return;
      item.photos.splice(item.photos.indexOf(pid), 1);
      delete item.photoNotes[pid];
      await deletePhoto(pid);
      await flushSave();
      ov.remove();
      await rerenderItem(item);
    } else if (a === 'close' || e.target === ov) {
      ov.remove();
    }
  });
  document.body.appendChild(ov);
}

// ---------- Backup (export / import) ----------
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuf(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}

function safeFileName(s) {
  return String(s || 'inspection').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'inspection';
}

async function exportBackup(insp) {
  const photos = await DB.photosOf(insp.id);
  const payload = {
    app: 'inspecciones-app', version: 1, exportedAt: new Date().toISOString(), inspection: insp,
    photos: photos.map((p) => ({ ...p, data: bufToB64(p.data) })),
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  downloadFile(blob, `Backup-${safeFileName(insp.address)}-${insp.date}.json`);
}

async function importBackup(file) {
  const payload = JSON.parse(await file.text());
  if (payload.app !== 'inspecciones-app' || !payload.inspection) throw new Error('This file is not a backup from this app');
  const insp = normalizeInspection(payload.inspection);
  const existing = await DB.get('inspections', insp.id);
  if (existing && !confirm(`The inspection "${insp.address}" already exists on this phone. Replace it with the backup?`)) return;
  if (existing) for (const p of await DB.photosOf(insp.id)) await deletePhoto(p.id);
  for (const p of payload.photos || []) await DB.put('photos', { ...p, data: b64ToBuf(p.data) });
  await DB.put('inspections', insp);
  toast('Backup imported');
}

// Downloads a file to the device (on iPhone it goes to Files > Downloads).
function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`Downloaded: ${filename}`);
}

// ---------- General UI ----------
function setTitle(text, backHref) {
  $('#title').textContent = text;
  const back = $('#back');
  if (backHref) { back.href = backHref; back.hidden = false; } else { back.hidden = true; }
  document.title = text === 'Inspections' ? 'Inspections' : `${text} · Inspections`;
}

async function withBusy(msg, fn) {
  const b = $('#busy');
  $('#busyMsg').textContent = msg;
  b.hidden = false;
  try { return await fn(); } finally { b.hidden = true; }
}

function localStorageGet(k) { try { return localStorage.getItem('insp_' + k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem('insp_' + k, v); } catch { /* no storage */ } }

// Save before leaving or when the app goes to the background
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', () => flushSave());
window.addEventListener('hashchange', route);

(async function init() {
  try {
    await DB.open();
  } catch (e) {
    app().innerHTML = `<div class="card error">Could not open the phone's storage: ${esc(e.message)}</div>`;
    return;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  route();
})();
