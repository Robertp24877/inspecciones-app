'use strict';
// Genera el reporte PDF de una inspección con jsPDF.

const REPORT_TEXT = {
  es: {
    title: 'Reporte de Inspección', property: 'Propiedad', client: 'Cliente', tenant: 'Inquilino', date: 'Fecha',
    type: 'Tipo', inspectors: 'Inspector(es)', summary: 'Resumen de trabajos', area: 'Área', item: 'Punto',
    action: 'Acción', todo: 'Qué hacer', problem: 'Problema', detail: 'Detalle por área',
    noIssues: 'Sin problemas encontrados.', areaNotReviewed: 'Área no revisada.', good: 'En buen estado', notReviewed: 'No revisado', na: 'No aplica',
    notes: 'Notas', generalNotes: 'Notas generales', page: 'Página', of: 'de',
    noWork: 'No se encontraron trabajos pendientes.',
    counts: (s) => `${s.done} de ${s.total} puntos revisados  ·  ${s.repair} para reparar  ·  ${s.replace} para reemplazar`,
    file: 'Reporte',
  },
  en: {
    title: 'Inspection Report', property: 'Property', client: 'Client', tenant: 'Tenant', date: 'Date',
    type: 'Type', inspectors: 'Inspector(s)', summary: 'Work summary', area: 'Area', item: 'Item',
    action: 'Action', todo: 'Work needed', problem: 'Issue', detail: 'Details by area',
    noIssues: 'No issues found.', areaNotReviewed: 'Area not reviewed.', good: 'Good condition', notReviewed: 'Not reviewed', na: 'Not applicable',
    notes: 'Notes', generalNotes: 'General notes', page: 'Page', of: 'of',
    noWork: 'No work items found.',
    counts: (s) => `${s.done} of ${s.total} items reviewed  ·  ${s.repair} to repair  ·  ${s.replace} to replace`,
    file: 'Inspection-Report',
  },
};

const COLORS = {
  brand: [30, 64, 120], text: [33, 37, 41], muted: [108, 117, 125], line: [222, 226, 230], head: [241, 243, 245],
  repair: [214, 120, 0], replace: [200, 35, 51], ok: [25, 135, 84], na: [108, 117, 125],
};

// Las fuentes estándar del PDF solo tienen caracteres latinos básicos.
function pdfText(s) {
  return String(s ?? '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
    .replace(/\r/g, '')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '');
}

async function photoForPdf(id) {
  const p = await DB.get('photos', id);
  if (!p) return null;
  const { blob, width, height } = await compressImage(new Blob([p.data], { type: p.type }), 1100, 0.72);
  return { data: new Uint8Array(await blob.arrayBuffer()), width, height };
}

async function generateReport(insp, { lang = 'es', includeOk = true } = {}) {
  const T = REPORT_TEXT[lang] || REPORT_TEXT.es;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const CW = W - 2 * M;
  const BOTTOM = H - M - 16;
  let y = M;

  const color = (c) => doc.setTextColor(...c);
  const font = (size, style = 'normal') => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const lh = (size) => size * 1.25;
  const newPage = () => { doc.addPage(); y = M; };
  const ensure = (h) => { if (y + h > BOTTOM) newPage(); };

  // Escribe texto con salto de línea automático.
  function para(str, { size = 10, style = 'normal', c = COLORS.text, x = M, width = CW, gap = 4 } = {}) {
    const s = pdfText(str);
    if (!s.trim()) return;
    font(size, style);
    color(c);
    for (const line of doc.splitTextToSize(s, width)) {
      ensure(lh(size));
      doc.text(line, x, y + size);
      y += lh(size);
    }
    y += gap;
  }

  function badge(label, c, x, yTop) {
    font(8, 'bold');
    const w = doc.getTextWidth(label) + 10;
    doc.setFillColor(...c);
    doc.roundedRect(x, yTop, w, 13, 3, 3, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(label, x + 5, yTop + 9.5);
    return w;
  }

  function heading(str, size = 14) {
    ensure(lh(size) + 30);
    y += 6;
    font(size, 'bold');
    color(COLORS.brand);
    doc.text(pdfText(str), M, y + size);
    y += lh(size) + 2;
    doc.setDrawColor(...COLORS.brand);
    doc.setLineWidth(1);
    doc.line(M, y, M + CW, y);
    y += 8;
  }

  const stats = inspStats(insp);
  const statusLabel = (s) => STATUS[s][lang];

  // ---- Encabezado ----
  doc.setFillColor(...COLORS.brand);
  doc.rect(0, 0, W, 70, 'F');
  font(20, 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(T.title, M, 32);
  font(11);
  doc.text(pdfText(insp.address), M, 52, { maxWidth: CW });
  y = 88;

  const info = [
    [T.property, insp.address], [T.date, fmtDate(insp.date, lang)],
    [T.type, INSPECTION_TYPES[insp.type]?.[lang] || ''], [T.client, insp.client],
    [T.tenant, insp.tenant], [T.inspectors, insp.inspectors],
  ].filter(([, v]) => v);
  for (const [k, v] of info) {
    font(10, 'bold'); color(COLORS.muted);
    doc.text(pdfText(k), M, y + 10);
    font(10); color(COLORS.text);
    const lines = doc.splitTextToSize(pdfText(v), CW - 90);
    doc.text(lines, M + 90, y + 10);
    y += lh(10) * lines.length + 3;
  }
  y += 4;
  para(T.counts(stats), { size: 10, style: 'bold', c: COLORS.brand });
  if (insp.notes) {
    para(T.generalNotes, { size: 10, style: 'bold', gap: 0 });
    para(insp.notes, { size: 10 });
  }

  // ---- Resumen de trabajos (tabla) ----
  heading(T.summary);
  const work = [];
  for (const a of insp.areas) for (const it of a.items) {
    if (it.status === 'repair' || it.status === 'replace') work.push({ a, it });
  }
  if (!work.length) {
    para(T.noWork, { c: COLORS.muted });
  } else {
    const cols = [
      { w: 105, h: T.area }, { w: 125, h: T.item }, { w: 72, h: T.action }, { w: CW - 302, h: T.todo },
    ];
    const pad = 4;
    const drawHeader = () => {
      doc.setFillColor(...COLORS.head);
      doc.rect(M, y, CW, 18, 'F');
      font(9, 'bold'); color(COLORS.text);
      let x = M;
      for (const c of cols) { doc.text(c.h, x + pad, y + 12); x += c.w; }
      y += 18;
    };
    ensure(40);
    drawHeader();
    for (const { a, it } of work) {
      font(9);
      const cells = [
        doc.splitTextToSize(pdfText(areaName(a, lang)), cols[0].w - 2 * pad),
        doc.splitTextToSize(pdfText(itemLabel(it, lang)), cols[1].w - 2 * pad),
        [statusLabel(it.status)],
        doc.splitTextToSize(pdfText(it.action || it.problem || '-'), cols[3].w - 2 * pad),
      ];
      const rowH = Math.max(...cells.map((c) => c.length)) * lh(9) + 2 * pad;
      if (y + rowH > BOTTOM) { newPage(); drawHeader(); }
      let x = M;
      cells.forEach((lines, i) => {
        if (i === 2) { font(9, 'bold'); color(COLORS[it.status]); } else { font(9); color(COLORS.text); }
        doc.text(lines, x + pad, y + pad + 8);
        x += cols[i].w;
      });
      y += rowH;
      doc.setDrawColor(...COLORS.line);
      doc.setLineWidth(0.5);
      doc.line(M, y, M + CW, y);
    }
    y += 10;
  }

  // ---- Detalle por área ----
  newPage();
  font(16, 'bold'); color(COLORS.brand);
  doc.text(T.detail, M, y + 16);
  y += 28;

  const GAP = 10;
  const PW = (CW - GAP) / 2;
  const PH_MAX = 180;

  for (const a of insp.areas) {
    heading(areaName(a, lang), 13);
    const order = { replace: 0, repair: 1, ok: 2, na: 3, pending: 4 };
    const detailed = a.items
      .filter((it) => it.status === 'repair' || it.status === 'replace' || it.problem || it.action || it.photos.length)
      .sort((p, q) => order[p.status] - order[q.status]);

    const reviewed = a.items.some((it) => it.status !== 'pending');
    if (!reviewed) {
      para(T.areaNotReviewed, { c: COLORS.muted, style: 'bold' });
      if (a.notes) para(`${T.notes}: ${a.notes}`, { size: 9 });
      y += 6;
      continue;
    }
    if (!detailed.some((it) => it.status === 'repair' || it.status === 'replace')) {
      para(T.noIssues, { c: COLORS.ok, style: 'bold' });
    }

    for (const it of detailed) {
      ensure(60);
      // Título del punto + estado
      font(11, 'bold'); color(COLORS.text);
      const label = pdfText(itemLabel(it, lang));
      doc.text(label, M, y + 11);
      if (it.status !== 'pending') badge(statusLabel(it.status).toUpperCase(), COLORS[it.status], M + doc.getTextWidth(label) + 8, y + 1);
      y += 18;
      if (it.problem) {
        para(`${T.problem}: `, { size: 9, style: 'bold', c: COLORS.muted, gap: 0 });
        para(it.problem, { size: 10, x: M + 8, width: CW - 8, gap: 3 });
      }
      if (it.action) {
        para(`${T.todo}: `, { size: 9, style: 'bold', c: COLORS.muted, gap: 0 });
        para(it.action, { size: 10, x: M + 8, width: CW - 8, gap: 3 });
      }
      // Fotos en dos columnas
      for (let i = 0; i < it.photos.length; i += 2) {
        const pair = (await Promise.all(it.photos.slice(i, i + 2).map(photoForPdf))).filter(Boolean);
        if (!pair.length) continue;
        const dims = pair.map((p) => {
          const s = Math.min(PW / p.width, PH_MAX / p.height);
          return { w: p.width * s, h: p.height * s };
        });
        const rowH = Math.max(...dims.map((d) => d.h));
        ensure(rowH + 6);
        pair.forEach((p, j) => {
          const x = M + j * (PW + GAP) + (PW - dims[j].w) / 2;
          doc.addImage(p.data, 'JPEG', x, y, dims[j].w, dims[j].h, undefined, 'FAST');
          doc.setDrawColor(...COLORS.line);
          doc.rect(x, y, dims[j].w, dims[j].h);
        });
        y += rowH + 8;
      }
      y += 6;
      doc.setDrawColor(...COLORS.line);
      doc.setLineWidth(0.5);
      doc.line(M, y - 3, M + CW, y - 3);
      y += 4;
    }

    const detailedIds = new Set(detailed.map((it) => it.id));
    const list = (st) => a.items.filter((it) => it.status === st && !detailedIds.has(it.id)).map((it) => itemLabel(it, lang));
    if (includeOk) {
      const ok = list('ok');
      if (ok.length) para(`${T.good}: ${ok.join(', ')}`, { size: 9, c: COLORS.muted });
      const na = list('na');
      if (na.length) para(`${T.na}: ${na.join(', ')}`, { size: 9, c: COLORS.muted });
    }
    const pend = list('pending');
    if (pend.length) para(`${T.notReviewed}: ${pend.join(', ')}`, { size: 9, c: COLORS.muted });
    if (a.notes) para(`${T.notes}: ${a.notes}`, { size: 9 });
    y += 6;
  }

  // ---- Pie de página ----
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    font(8); color(COLORS.muted);
    doc.text(pdfText(insp.address), M, H - 22, { maxWidth: CW - 100 });
    doc.text(`${T.page} ${p} ${T.of} ${n}`, W - M, H - 22, { align: 'right' });
  }

  const blob = doc.output('blob');
  await shareOrDownload(blob, `${T.file}-${safeFileName(insp.address)}-${insp.date}.pdf`);
}
