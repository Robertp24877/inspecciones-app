'use strict';
// Builds the PDF inspection report with jsPDF.
// Layout: cover page (photo + property info) -> Observations table -> Photos -> items in good condition.

const COLORS = {
  brand: [30, 64, 120], text: [33, 37, 41], muted: [108, 117, 125], line: [222, 226, 230], head: [241, 243, 245],
  repair: [214, 120, 0], replace: [200, 35, 51], ok: [25, 135, 84], na: [108, 117, 125], pending: [108, 117, 125],
};

// Standard PDF fonts only include basic Latin characters.
function pdfText(s) {
  return String(s ?? '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
    .replace(/\r/g, '')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '');
}

async function photoForPdf(id, maxSide = 1100) {
  const p = await DB.get('photos', id);
  if (!p) return null;
  const { blob, width, height } = await compressImage(new Blob([p.data], { type: p.type }), maxSide, 0.72);
  return { data: new Uint8Array(await blob.arrayBuffer()), width, height };
}

const isIssue = (it) => it.status === 'repair' || it.status === 'replace';
const hasComment = (it) => Boolean((it.problem || '').trim());

async function generateReport(insp, { includeOk = true } = {}) {
  normalizeInspection(insp);
  const lang = 'en';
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

  function sectionBar(title) {
    ensure(70);
    doc.setFillColor(...COLORS.brand);
    doc.roundedRect(M, y, CW, 26, 4, 4, 'F');
    font(14, 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text(title, M + 10, y + 18);
    font(9, 'bold');
    doc.text(pdfText(insp.address), M + CW - 10, y + 17, { align: 'right', maxWidth: CW / 2 });
    y += 38;
  }

  function areaHeading(str) {
    ensure(60);
    font(12, 'bold');
    color(COLORS.brand);
    doc.text(pdfText(str), M, y + 12);
    y += 17;
    doc.setDrawColor(...COLORS.brand);
    doc.setLineWidth(0.8);
    doc.line(M, y, M + CW, y);
    y += 8;
  }

  const stats = inspStats(insp);
  const typeLabel = INSPECTION_TYPES[insp.type]?.en || 'Inspection';
  const beds = insp.bedrooms ?? insp.areas.filter((a) => a.type === 'habitacion').length;
  const baths = insp.bathrooms ?? insp.areas.filter((a) => a.type === 'bano').length;

  // ---------- Cover ----------
  doc.setFillColor(...COLORS.brand);
  doc.rect(0, 0, W, 64, 'F');
  font(20, 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(pdfText(`${typeLabel} Inspection Report`), M, 40);
  font(11);
  doc.text(pdfText(fmtDate(insp.date, lang)), W - M, 40, { align: 'right' });
  y = 84;
  if (insp.client) {
    para(`Prepared for ${insp.client}`, { size: 12, c: COLORS.text, gap: 10 });
  }

  const top = y;
  const photoW = 250;
  let leftBottom = top;
  let textX = M;
  if (insp.coverPhoto) {
    const cp = await photoForPdf(insp.coverPhoto, 1400);
    if (cp) {
      const s = Math.min(photoW / cp.width, 200 / cp.height);
      const w = cp.width * s, h = cp.height * s;
      doc.addImage(cp.data, 'JPEG', M, top, w, h, undefined, 'FAST');
      doc.setDrawColor(...COLORS.line);
      doc.rect(M, top, w, h);
      leftBottom = top + h;
      textX = M + photoW + 20;
    }
  }
  const textW = M + CW - textX;
  y = top;
  para(insp.address, { size: 17, style: 'bold', x: textX, width: textW, gap: 2 });
  if (beds || baths) para(`${beds} bed / ${baths} bath`, { size: 11, x: textX, width: textW, gap: 8 });
  const info = [
    ['Date', fmtDate(insp.date, lang)], ['Type', typeLabel], ['Client', insp.client],
    ['Tenant', insp.tenant], ['Inspector(s)', insp.inspectors],
  ].filter(([, v]) => v);
  for (const [k, v] of info) {
    para(k, { size: 8, style: 'bold', c: COLORS.muted, x: textX, width: textW, gap: 0 });
    para(v, { size: 10, x: textX, width: textW, gap: 3 });
  }
  y = Math.max(y, leftBottom) + 14;

  para("Technician's comments:", { size: 11, style: 'bold', gap: 1 });
  para(insp.notes || 'None.', { size: 10, gap: 10 });

  const smellLines = [];
  for (const a of insp.areas) {
    const found = (a.smells || []).filter((s) => s !== 'No odor');
    if (found.length) {
      const words = found.map((s, i) => (i === 0 ? s : s.toLowerCase()));
      smellLines.push(`${words.join(' and ')} smell in ${areaName(a, lang)}.`);
    }
  }
  const smellChecked = insp.areas.some((a) => (a.smells || []).length);
  if (smellChecked) {
    para('Smell test:', { size: 11, style: 'bold', gap: 1 });
    para(smellLines.length ? smellLines.join(' ') : 'No odors noted.', { size: 10, gap: 1 });
    para('Smell tests are subjective and influenced by factors such as individual sensitivity, environmental conditions and recent activities.',
      { size: 7, c: COLORS.muted, gap: 10 });
  }

  // Summary boxes
  ensure(60);
  const boxes = [
    ['Items reviewed', `${stats.done} / ${stats.total}`, COLORS.brand],
    ['Repair', String(stats.repair), COLORS.repair],
    ['Replace', String(stats.replace), COLORS.replace],
  ];
  const bw = (CW - 20) / 3;
  boxes.forEach(([label, val, c], i) => {
    const x = M + i * (bw + 10);
    doc.setDrawColor(...COLORS.line);
    doc.setLineWidth(1);
    doc.roundedRect(x, y, bw, 48, 4, 4, 'S');
    font(18, 'bold'); color(c);
    doc.text(val, x + bw / 2, y + 24, { align: 'center' });
    font(9); color(COLORS.muted);
    doc.text(label, x + bw / 2, y + 39, { align: 'center' });
  });
  y += 64;

  // ---------- Key ancillary items ----------
  const anc = insp.ancillary || [];
  if (anc.length) {
    sectionBar('Key ancillary items');
    const cols = [{ w: 170, h: 'ITEM' }, { w: 130, h: 'LOCATION' }, { w: 130, h: 'DETAIL' }, { w: CW - 430, h: 'STATUS' }];
    font(8, 'bold'); color(COLORS.text);
    let x = M;
    for (const c of cols) { doc.text(c.h, x + 4, y + 10); x += c.w; }
    y += 15;
    doc.setDrawColor(...COLORS.text);
    doc.setLineWidth(1);
    doc.line(M, y, M + CW, y);
    y += 2;
    for (const e of anc) {
      const t = ANCILLARY_TYPES[e.type] || ANCILLARY_TYPES.smokeWired;
      const st = e.status || 'Not tested';
      const c = ANCILLARY_GOOD.includes(st) ? COLORS.ok : ANCILLARY_NEUTRAL.includes(st) ? COLORS.muted : COLORS.replace;
      const cells = [t.en, e.location || '-', e.detail || '-', st.toUpperCase()];
      ensure(20);
      x = M;
      cells.forEach((v, i) => {
        if (i === 0) { font(9, 'bold'); color(COLORS.text); }
        else if (i === 3) { font(9, 'bold'); color(c); }
        else { font(9); color(COLORS.muted); }
        doc.text(doc.splitTextToSize(pdfText(v), cols[i].w - 8)[0] || '', x + 4, y + 13);
        x += cols[i].w;
      });
      y += 19;
      doc.setDrawColor(...COLORS.line);
      doc.setLineWidth(0.5);
      doc.line(M, y, M + CW, y);
    }
    y += 14;
  }

  // ---------- Observations table ----------
  const rows = [];
  for (const a of insp.areas) {
    for (const it of a.items) if (isIssue(it) || hasComment(it)) rows.push({ a, it });
  }
  const order = { replace: 0, repair: 1, ok: 2, na: 3, pending: 4 };

  sectionBar('Observations');
  if (!rows.length) {
    para('No observations.', { c: COLORS.muted });
  } else {
    const cols = [{ w: 110, h: 'AREA' }, { w: 130, h: 'ITEM' }, { w: 62, h: 'STATUS' }, { w: CW - 302, h: 'COMMENTS' }];
    const pad = 4;
    const drawHeader = () => {
      font(8, 'bold'); color(COLORS.text);
      let x = M;
      for (const c of cols) { doc.text(c.h, x + pad, y + 10); x += c.w; }
      y += 15;
      doc.setDrawColor(...COLORS.text);
      doc.setLineWidth(1);
      doc.line(M, y, M + CW, y);
      y += 2;
    };
    drawHeader();
    let lastArea = null;
    for (const a of insp.areas) {
      const areaRows = rows.filter((r) => r.a === a).sort((p, q) => order[p.it.status] - order[q.it.status]);
      for (const { it } of areaRows) {
        font(9);
        const showArea = lastArea !== a;
        const cells = [
          showArea ? doc.splitTextToSize(pdfText(areaName(a, lang)), cols[0].w - 2 * pad) : [''],
          doc.splitTextToSize(pdfText(itemLabel(it, lang)), cols[1].w - 2 * pad),
          [it.status === 'pending' ? '' : STATUS[it.status].en],
          doc.splitTextToSize(pdfText(it.problem || '-'), cols[3].w - 2 * pad),
        ];
        const rowH = Math.max(...cells.map((c) => c.length)) * lh(9) + 2 * pad;
        if (y + rowH > BOTTOM) { newPage(); drawHeader(); cells[0] = doc.splitTextToSize(pdfText(areaName(a, lang)), cols[0].w - 2 * pad); }
        let x = M;
        cells.forEach((lines, i) => {
          if (i === 0) { font(9, 'bold'); color(COLORS.text); }
          else if (i === 2) { font(9, 'bold'); color(COLORS[it.status]); }
          else { font(9); color(COLORS.text); }
          doc.text(lines, x + pad, y + pad + 8);
          x += cols[i].w;
        });
        y += rowH;
        doc.setDrawColor(...COLORS.line);
        doc.setLineWidth(0.5);
        doc.line(M + cols[0].w, y, M + CW, y);
        lastArea = a;
      }
    }
    y += 12;
  }

  // ---------- Photos ----------
  const GAP = 14;
  const PW = (CW - GAP) / 2;
  const PH_MAX = 200;
  const areasWithPhotos = insp.areas.filter((a) => a.items.some((it) => it.photos.length));
  if (areasWithPhotos.length) {
    newPage();
    sectionBar('Photos');
    for (const a of areasWithPhotos) {
      areaHeading(areaName(a, lang));
      const shots = [];
      const items = [...a.items].filter((it) => it.photos.length).sort((p, q) => order[p.status] - order[q.status]);
      for (const it of items) {
        for (const pid of it.photos) {
          shots.push({ it, pid, caption: (it.photoNotes?.[pid] || '').trim() || (it.problem || '').trim() });
        }
      }
      for (let i = 0; i < shots.length; i += 2) {
        const pair = shots.slice(i, i + 2);
        const imgs = await Promise.all(pair.map((s) => photoForPdf(s.pid)));
        const cells = pair.map((s, j) => {
          const img = imgs[j];
          const sc = img ? Math.min(PW / img.width, PH_MAX / img.height) : 0;
          font(9, 'bold');
          const titleLines = doc.splitTextToSize(pdfText(itemLabel(s.it, lang)), PW);
          font(9);
          const capLines = s.caption ? doc.splitTextToSize(pdfText(s.caption), PW) : [];
          return { s, img, w: img ? img.width * sc : 0, h: img ? img.height * sc : 0, titleLines, capLines };
        });
        const imgH = Math.max(...cells.map((c) => c.h));
        const capH = Math.max(...cells.map((c) => (c.titleLines.length + c.capLines.length) * lh(9)));
        ensure(imgH + capH + 16);
        cells.forEach((c, j) => {
          const x0 = M + j * (PW + GAP);
          if (c.img) {
            const x = x0 + (PW - c.w) / 2;
            doc.addImage(c.img.data, 'JPEG', x, y + (imgH - c.h), c.w, c.h, undefined, 'FAST');
            doc.setDrawColor(...COLORS.line);
            doc.rect(x, y + (imgH - c.h), c.w, c.h);
          }
          let ty = y + imgH + 4;
          font(9, 'bold'); color(COLORS.text);
          doc.text(c.titleLines, x0, ty + 9);
          ty += c.titleLines.length * lh(9);
          if (c.s.it.status === 'repair' || c.s.it.status === 'replace') {
            const tw = doc.getTextWidth(c.titleLines[c.titleLines.length - 1]);
            font(7, 'bold'); color(COLORS[c.s.it.status]);
            doc.text(STATUS[c.s.it.status].en.toUpperCase(), x0 + tw + 6, ty - 2.5);
          }
          if (c.capLines.length) {
            font(9); color(COLORS.text);
            doc.text(c.capLines, x0, ty + 9);
          }
        });
        y += imgH + capH + 16;
      }
      y += 4;
    }
  }

  // ---------- Items in good condition / not reviewed ----------
  const tail = insp.areas.map((a) => {
    const pick = (st) => a.items.filter((it) => it.status === st && !hasComment(it) && !it.photos.length).map((it) => itemLabel(it, lang));
    return { a, ok: includeOk ? pick('ok') : [], na: includeOk ? pick('na') : [], pend: a.items.filter((it) => it.status === 'pending').map((it) => itemLabel(it, lang)) };
  }).filter((t) => t.ok.length || t.na.length || t.pend.length || t.a.notes);
  if (tail.length) {
    newPage();
    sectionBar(includeOk ? 'Area summary' : 'Not reviewed');
    for (const t of tail) {
      ensure(50);
      para(areaName(t.a, lang), { size: 10, style: 'bold', gap: 1 });
      if (t.pend.length === t.a.items.length) {
        para('Area not reviewed.', { size: 9, c: COLORS.muted });
      } else {
        if (t.ok.length) para(`Good condition: ${t.ok.join(', ')}`, { size: 9, c: COLORS.muted, gap: 1 });
        if (t.na.length) para(`Not applicable: ${t.na.join(', ')}`, { size: 9, c: COLORS.muted, gap: 1 });
        if (t.pend.length) para(`Not reviewed: ${t.pend.join(', ')}`, { size: 9, c: COLORS.muted, gap: 1 });
      }
      if (t.a.notes) para(`Notes: ${t.a.notes}`, { size: 9, gap: 1 });
      y += 6;
    }
  }

  // ---------- Footer ----------
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.line);
    doc.setLineWidth(0.5);
    doc.line(M, H - 34, W - M, H - 34);
    font(8); color(COLORS.muted);
    doc.text(pdfText(`${insp.address}  |  ${typeLabel} Inspection Report`), M, H - 22, { maxWidth: CW - 100 });
    doc.text(`Page ${p} of ${n}`, W - M, H - 22, { align: 'right' });
  }

  const blob = doc.output('blob');
  downloadFile(blob, `Inspection-Report-${safeFileName(insp.address)}-${insp.date}.pdf`);
}
