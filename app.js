'use strict';

// ---------- Utilidades ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (iso, lang = 'es') => {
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

// ---------- Base de datos local (IndexedDB) ----------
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

// ---------- Fotos ----------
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
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

// Reduce la foto para que no ocupe tanto espacio en el teléfono.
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

// ---------- Modelo ----------
let cur = null; // inspección abierta
let saveTimer = null;
const openItems = new Set();

function areaName(area, lang = 'es') {
  if (area.customName) return area.customName;
  const t = AREA_TYPES[area.type] || AREA_TYPES.otro;
  if (t.numbered) {
    if (area.num === 1) return lang === 'en' ? t.firstEn : t.firstEs;
    return `${t[lang]} ${area.num}`;
  }
  return t[lang];
}

function itemLabel(item, lang = 'es') {
  if (item.custom) return item.label;
  const tr = ITEMS[item.key];
  return tr ? tr[lang === 'en' ? 1 : 0] : item.label || item.key;
}

function makeArea(type, num, customName) {
  const t = AREA_TYPES[type] || AREA_TYPES.otro;
  return {
    id: uid(), type, num: num || 1, customName: customName || '', notes: '',
    items: t.items.map((key) => ({
      id: uid(), key, custom: false, label: '', status: 'pending', problem: '', action: '', photos: [],
    })),
  };
}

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
  saveTimer = setTimeout(() => DB.put('inspections', snapshot).catch((e) => alert('Error al guardar: ' + e.message)), 300);
}

async function flushSave() {
  if (!cur) return;
  clearTimeout(saveTimer);
  await DB.put('inspections', cur);
}

async function loadInspection(id) {
  if (cur && cur.id === id) return cur;
  await flushSave();
  cur = await DB.get('inspections', id);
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
      const insp = await loadInspection(parts[1]);
      if (!insp) { location.hash = '#/'; return; }
      if (parts[2] === 'info') return renderForm(insp);
      if (parts[2] === 'a' && parts[3]) return await renderArea(insp, parts[3]);
      return renderInspection(insp);
    }
    location.hash = '#/';
  } catch (e) {
    console.error(e);
    app().innerHTML = `<div class="card error">Ocurrió un error: ${esc(e.message)}</div>`;
  }
}

// ---------- Pantalla: lista de inspecciones ----------
async function renderHome() {
  await flushSave();
  cur = null;
  const list = (await DB.all('inspections')).sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
  setTitle('Inspecciones');
  app().innerHTML = `
    <a class="btn primary block big" href="#/nueva">+ Nueva inspección</a>
    ${list.length ? '' : '<p class="muted center">Todavía no hay inspecciones. Toca "Nueva inspección" para empezar.</p>'}
    <div class="list">
      ${list.map((i) => {
        const s = inspStats(i);
        const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
        return `<a class="card link" href="#/i/${i.id}">
          <div class="card-title">${esc(i.address || 'Sin dirección')}</div>
          <div class="muted">${esc(fmtDate(i.date))}${i.client ? ' · ' + esc(i.client) : ''}</div>
          <div class="chips">
            <span class="chip">${pct}% revisado</span>
            ${s.repair ? `<span class="chip repair">${s.repair} reparar</span>` : ''}
            ${s.replace ? `<span class="chip replace">${s.replace} reemplazar</span>` : ''}
          </div>
        </a>`;
      }).join('')}
    </div>
    <div class="footer-actions">
      <label class="btn ghost">Importar respaldo
        <input type="file" accept=".json,application/json" data-act="import" hidden>
      </label>
    </div>`;
}

// ---------- Pantalla: nueva inspección / editar datos ----------
function renderForm(insp) {
  const isNew = !insp;
  const v = insp || { address: '', client: '', tenant: '', date: today(), inspectors: localStorageGet('inspectors') || '', type: 'moveout', notes: '' };
  setTitle(isNew ? 'Nueva inspección' : 'Datos de la inspección', isNew ? '#/' : `#/i/${insp.id}`);
  app().innerHTML = `
    <form id="inspForm" class="card form">
      <label>Dirección de la propiedad *
        <input name="address" required value="${esc(v.address)}" placeholder="123 Main St, Ciudad" autocomplete="off">
      </label>
      <label>Cliente / compañía
        <input name="client" value="${esc(v.client)}" placeholder="Nombre del real estate">
      </label>
      <label>Inquilino (opcional)
        <input name="tenant" value="${esc(v.tenant)}">
      </label>
      <div class="row2">
        <label>Fecha
          <input type="date" name="date" value="${esc(v.date)}">
        </label>
        <label>Tipo
          <select name="type">
            ${Object.entries(INSPECTION_TYPES).map(([k, t]) => `<option value="${k}" ${v.type === k ? 'selected' : ''}>${t.es}</option>`).join('')}
          </select>
        </label>
      </div>
      <label>Inspector(es)
        <input name="inspectors" value="${esc(v.inspectors)}" placeholder="Nombres">
      </label>
      <label>Notas generales
        <textarea name="notes" rows="2">${esc(v.notes)}</textarea>
      </label>
      ${isNew ? `
        <h3>Áreas de la casa</h3>
        <div class="row2">
          <label>Habitaciones <input type="number" name="bedrooms" value="3" min="0" max="10" inputmode="numeric"></label>
          <label>Baños <input type="number" name="bathrooms" value="2" min="0" max="10" inputmode="numeric"></label>
        </div>
        <div class="checks">
          ${[['exterior', 1], ['entrada', 1], ['sala', 1], ['comedor', 1], ['cocina', 1], ['pasillo', 1],
             ['lavanderia', 1], ['garaje', 1], ['atico', 1], ['sotano', 0], ['sistemas', 1]]
            .map(([k, on]) => `<label class="check"><input type="checkbox" name="area_${k}" ${on ? 'checked' : ''}> ${AREA_TYPES[k].es}</label>`).join('')}
        </div>
        <p class="muted small">Después puedes agregar o quitar áreas.</p>` : ''}
      <button class="btn primary block big" type="submit">${isNew ? 'Crear inspección' : 'Guardar'}</button>
    </form>`;

  $('#inspForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const data = {
      address: f.get('address').trim(), client: f.get('client').trim(), tenant: f.get('tenant').trim(),
      date: f.get('date') || today(), type: f.get('type'), inspectors: f.get('inspectors').trim(),
      notes: f.get('notes').trim(),
    };
    localStorageSet('inspectors', data.inspectors);
    if (isNew) {
      const areas = [];
      const add = (k) => { if (f.get('area_' + k)) areas.push(makeArea(k)); };
      add('exterior'); add('entrada'); add('sala'); add('comedor'); add('cocina'); add('pasillo');
      const beds = Math.min(10, Math.max(0, parseInt(f.get('bedrooms'), 10) || 0));
      for (let n = 1; n <= beds; n++) areas.push(makeArea('habitacion', n));
      const baths = Math.min(10, Math.max(0, parseInt(f.get('bathrooms'), 10) || 0));
      for (let n = 1; n <= baths; n++) areas.push(makeArea('bano', n));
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

// ---------- Pantalla: inspección ----------
function renderInspection(insp) {
  const s = inspStats(insp);
  setTitle(insp.address || 'Inspección', '#/');
  app().innerHTML = `
    <div class="card">
      <div class="card-title">${esc(insp.address)}</div>
      <div class="muted">${esc(fmtDate(insp.date))} · ${esc(INSPECTION_TYPES[insp.type]?.es || '')}</div>
      ${insp.client ? `<div class="muted">Cliente: ${esc(insp.client)}</div>` : ''}
      ${insp.inspectors ? `<div class="muted">Inspector(es): ${esc(insp.inspectors)}</div>` : ''}
      <div class="chips">
        <span class="chip">${s.done}/${s.total} revisados</span>
        <span class="chip repair">${s.repair} reparar</span>
        <span class="chip replace">${s.replace} reemplazar</span>
      </div>
      <a class="small-link" href="#/i/${insp.id}/info">Editar datos</a>
    </div>

    <h3>Áreas</h3>
    <div class="list">
      ${insp.areas.map((a) => {
        const st = areaStats(a);
        const cls = st.done === st.total ? 'complete' : st.done ? 'partial' : '';
        return `<a class="card link area-row ${cls}" href="#/i/${insp.id}/a/${a.id}">
          <div>
            <div class="card-title">${esc(areaName(a))}</div>
            <div class="muted small">${st.done}/${st.total} revisados</div>
          </div>
          ${st.issues ? `<span class="badge">${st.issues}</span>` : (st.done === st.total ? '<span class="done-mark">✓</span>' : '')}
        </a>`;
      }).join('')}
    </div>

    <div class="card form">
      <h3>Agregar área</h3>
      <div class="row2">
        <select id="newAreaType">
          ${Object.entries(AREA_TYPES).map(([k, t]) => `<option value="${k}">${t.es}</option>`).join('')}
        </select>
        <input id="newAreaName" placeholder="Nombre (opcional)">
      </div>
      <button class="btn block" data-act="addArea">+ Agregar área</button>
    </div>

    <div class="card form">
      <h3>Reporte</h3>
      <label>Idioma del reporte
        <select id="reportLang">
          <option value="es" ${localStorageGet('reportLang') !== 'en' ? 'selected' : ''}>Español</option>
          <option value="en" ${localStorageGet('reportLang') === 'en' ? 'selected' : ''}>English</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" id="reportOk" ${localStorageGet('reportOk') === '0' ? '' : 'checked'}> Incluir lista de puntos en buen estado</label>
      <button class="btn primary block big" data-act="report">Generar reporte PDF</button>
    </div>

    <div class="footer-actions">
      <button class="btn ghost" data-act="backup">Guardar respaldo</button>
      <button class="btn ghost danger" data-act="deleteInsp">Eliminar inspección</button>
    </div>`;
}

// ---------- Pantalla: área ----------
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
      <button class="btn small" data-act="allOk">Marcar pendientes como OK</button>
    </div>
    <div id="items">${items.join('')}</div>
    <div class="card form">
      <div class="row2">
        <input id="newItem" placeholder="Agregar otro punto…">
        <button class="btn" data-act="addItem">Agregar</button>
      </div>
    </div>
    <div class="card form">
      <label>Notas del área
        <textarea data-area-field="notes" rows="2">${esc(area.notes)}</textarea>
      </label>
      <label>Nombre del área
        <input data-area-field="customName" value="${esc(area.customName)}" placeholder="${esc(areaName({ ...area, customName: '' }))}">
      </label>
    </div>
    <div class="nav-areas">
      ${prev ? `<a class="btn" href="#/i/${insp.id}/a/${prev.id}">‹ ${esc(areaName(prev))}</a>` : '<span></span>'}
      ${next ? `<a class="btn primary" href="#/i/${insp.id}/a/${next.id}">${esc(areaName(next))} ›</a>` : `<a class="btn primary" href="#/i/${insp.id}">Terminar ✓</a>`}
    </div>
    <div class="footer-actions">
      <button class="btn ghost danger" data-act="deleteArea">Eliminar esta área</button>
    </div>`;
  updateAreaProgress(area);
}

function updateAreaProgress(area) {
  const el = $('#areaProgress');
  if (!el) return;
  const st = areaStats(area);
  el.textContent = `${st.done}/${st.total} revisados${st.issues ? ` · ${st.issues} con trabajo` : ''}`;
}

async function itemHtml(item) {
  const issue = item.status === 'repair' || item.status === 'replace';
  const open = issue || openItems.has(item.id);
  const thumbs = await Promise.all(item.photos.map(async (pid) =>
    `<button class="thumb" data-act="viewPhoto" data-photo="${pid}" style="background-image:url('${await photoUrl(pid)}')"></button>`));
  return `<div class="item st-${item.status}" data-item="${item.id}">
    <div class="item-name">${esc(itemLabel(item))}${item.photos.length && !open ? ` <span class="muted small">📷${item.photos.length}</span>` : ''}</div>
    <div class="seg">
      ${['ok', 'repair', 'replace', 'na'].map((s) =>
        `<button class="seg-${s} ${item.status === s ? 'on' : ''}" data-act="status" data-v="${s}">${STATUS[s].es}</button>`).join('')}
    </div>
    ${open ? `
      <div class="details">
        <label>¿Qué problema tiene?
          <textarea data-field="problem" rows="2" placeholder="Ej: El grifo gotea y la base está oxidada">${esc(item.problem)}</textarea>
        </label>
        <label>¿Qué hay que hacer?
          <textarea data-field="action" rows="2" placeholder="Ej: Reemplazar grifo completo">${esc(item.action)}</textarea>
        </label>
        <div class="photos">
          ${thumbs.join('')}
          <label class="add-photo">📷 Foto
            <input type="file" accept="image/*" multiple data-act="addPhoto" hidden>
          </label>
        </div>
        ${item.custom ? '<button class="small-link danger" data-act="delItem">Quitar este punto</button>' : ''}
      </div>` : `<button class="small-link" data-act="openItem">+ nota / foto</button>`}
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

// ---------- Eventos ----------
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
      case 'delItem':
        if (!confirm('¿Quitar este punto?')) return;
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
        const it = { id: uid(), key: '', custom: true, label, status: 'pending', problem: '', action: '', photos: [] };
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
        if (!confirm(`¿Eliminar el área "${areaName(area)}" y todo lo que tiene?`)) return;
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
        const lang = $('#reportLang').value;
        const includeOk = $('#reportOk').checked;
        localStorageSet('reportLang', lang);
        localStorageSet('reportOk', includeOk ? '1' : '0');
        await flushSave();
        await withBusy('Generando reporte…', () => generateReport(cur, { lang, includeOk }));
        break;
      }
      case 'backup':
        await flushSave();
        await withBusy('Preparando respaldo…', () => exportBackup(cur));
        break;
      case 'deleteInsp':
        if (!confirm('¿Eliminar esta inspección completa con todas sus fotos? Esto no se puede deshacer.')) return;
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
  if (el.dataset.field && area) {
    const item = area.items.find((i) => i.id === el.closest('[data-item]').dataset.item);
    item[el.dataset.field] = el.value;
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
    await withBusy(`Guardando ${files.length > 1 ? files.length + ' fotos' : 'foto'}…`, async () => {
      for (const f of files) item.photos.push(await savePhoto(cur.id, f));
      await flushSave();
    }).catch((e) => alert('No se pudo guardar la foto: ' + e.message));
    openItems.add(item.id);
    await rerenderItem(item);
  } else if (el.dataset.act === 'import') {
    const file = el.files[0];
    if (!file) return;
    await withBusy('Importando…', () => importBackup(file)).catch((e) => alert('No se pudo importar: ' + e.message));
    el.value = '';
    await renderHome();
  }
});

// Visor de foto a pantalla completa
async function showPhoto(pid, item) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<img src="${await photoUrl(pid)}" alt="">
    <div class="overlay-bar">
      <button class="btn danger" data-ov="del">Borrar foto</button>
      <button class="btn primary" data-ov="close">Cerrar</button>
    </div>`;
  ov.addEventListener('click', async (e) => {
    const a = e.target.dataset.ov;
    if (a === 'del') {
      if (!confirm('¿Borrar esta foto?')) return;
      item.photos.splice(item.photos.indexOf(pid), 1);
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

// ---------- Respaldo (exportar / importar) ----------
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
  return String(s || 'inspeccion').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'inspeccion';
}

async function exportBackup(insp) {
  const photos = await DB.photosOf(insp.id);
  const payload = {
    app: 'inspecciones-app', version: 1, exportedAt: new Date().toISOString(), inspection: insp,
    photos: photos.map((p) => ({ ...p, data: bufToB64(p.data) })),
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  await shareOrDownload(blob, `respaldo-${safeFileName(insp.address)}-${insp.date}.json`);
}

async function importBackup(file) {
  const payload = JSON.parse(await file.text());
  if (payload.app !== 'inspecciones-app' || !payload.inspection) throw new Error('El archivo no es un respaldo de esta app');
  const insp = payload.inspection;
  const existing = await DB.get('inspections', insp.id);
  if (existing && !confirm(`Ya existe la inspección "${insp.address}" en este teléfono. ¿Reemplazarla con el respaldo?`)) return;
  if (existing) for (const p of await DB.photosOf(insp.id)) await deletePhoto(p.id);
  for (const p of payload.photos || []) await DB.put('photos', { ...p, data: b64ToBuf(p.data) });
  await DB.put('inspections', insp);
  toast('Respaldo importado');
}

async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
      // si falla compartir, se descarga
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- UI general ----------
function setTitle(text, backHref) {
  $('#title').textContent = text;
  const back = $('#back');
  if (backHref) { back.href = backHref; back.hidden = false; } else { back.hidden = true; }
  document.title = text === 'Inspecciones' ? 'Inspecciones' : `${text} · Inspecciones`;
}

async function withBusy(msg, fn) {
  const b = $('#busy');
  $('#busyMsg').textContent = msg;
  b.hidden = false;
  try { return await fn(); } finally { b.hidden = true; }
}

function localStorageGet(k) { try { return localStorage.getItem('insp_' + k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem('insp_' + k, v); } catch { /* sin almacenamiento */ } }

// Guardar antes de salir o pasar la app a segundo plano
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', () => flushSave());
window.addEventListener('hashchange', route);

(async function init() {
  try {
    await DB.open();
  } catch (e) {
    app().innerHTML = `<div class="card error">No se pudo abrir el almacenamiento del teléfono: ${esc(e.message)}</div>`;
    return;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  route();
})();
