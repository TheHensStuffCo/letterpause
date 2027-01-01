'use strict';

function escapePdfText(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function textCommand(x, y, text) {
  return 'BT /F1 12 Tf 1 0 0 1 ' + x + ' ' + y + ' Tm (' + escapePdfText(text) + ') Tj ET';
}

function pageContent(page) {
  if (!page) return '';
  const parts = [];
  if (page.columns) {
    const left = Array.isArray(page.columns.left) ? page.columns.left : [];
    const right = Array.isArray(page.columns.right) ? page.columns.right : [];
    const rows = Math.max(left.length, right.length);
    for (let i = 0; i < rows; i += 1) {
      const y = 720 - i * 18;
      if (left[i]) parts.push(textCommand(72, y, left[i]));
      if (right[i]) parts.push(textCommand(342, y, right[i]));
    }
  }
  if (page.table) {
    let rowIndex = 0;
    if (Array.isArray(page.table.headers)) {
      page.table.headers.forEach(function (cell, index) {
        parts.push(textCommand(72 + index * 130, 720, cell));
      });
      rowIndex += 1;
    }
    for (const row of page.table.rows || []) {
      const y = 720 - rowIndex * 18;
      row.forEach(function (cell, index) {
        parts.push(textCommand(72 + index * 130, y, cell));
      });
      rowIndex += 1;
    }
  }
  if (Array.isArray(page.lines)) {
    page.lines.forEach(function (line, index) {
      parts.push(textCommand(72, 720 - index * 18, line));
    });
  }
  if (!parts.length && page.blank) return '0.92 g 72 620 220 120 re f';
  return parts.join('\n');
}

function makePdf(pages) {
  const pageList = pages && pages.length ? pages : [{ lines: [] }];
  const objects = [];
  function add(body) {
    objects.push(body);
    return objects.length;
  }
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  const fieldIds = [];

  for (const page of pageList) {
    const pageId = add('');
    const contentBody = pageContent(page);
    const contentId = add('<< /Length ' + Buffer.byteLength(contentBody, 'utf8') + ' >>\nstream\n' + contentBody + '\nendstream');
    const annots = [];
    const widgets = Array.isArray(page.formFields) ? page.formFields : [];
    let rectY = 560;
    widgets.forEach(function (field) {
      const label = String(field.label || field.name || '');
      const fieldName = String(field.name || label || 'field');
      const value = field.value === undefined ? '' : String(field.value);
      const rect = '[' + 72 + ' ' + rectY + ' ' + 300 + ' ' + (rectY + 20) + ']';
      let body = '<< /Type /Annot /Subtype /Widget /P ' + pageId + ' 0 R /Rect ' + rect + ' /F 4 /T (' + escapePdfText(fieldName) + ') /TU (' + escapePdfText(label) + ')';
      if (field.type === 'checkbox') {
        const state = field.checked ? 'Yes' : 'Off';
        const onId = add('<< /Length 0 >>\nstream\n\nendstream');
        const offId = add('<< /Length 0 >>\nstream\n\nendstream');
        body += ' /FT /Btn /V /' + state + ' /AS /' + state + ' /AP << /N << /Yes ' + onId + ' 0 R /Off ' + offId + ' 0 R >> >>';
      } else if (field.type === 'signature') {
        body += ' /FT /Sig /V (' + escapePdfText(value) + ')';
      } else {
        body += ' /FT /Tx /V (' + escapePdfText(value) + ') /DA (/Helvetica 12 Tf 0 g)';
      }
      body += ' >>';
      const annotId = add(body);
      annots.push(annotId);
      fieldIds.push(annotId);
      rectY -= 28;
    });
    const notes = Array.isArray(page.notes) ? page.notes : [];
    notes.forEach(function (note, index) {
      const annotId = add('<< /Type /Annot /Subtype /FreeText /P ' + pageId + ' 0 R /Rect [72 ' + (rectY - index * 24) + ' 360 ' + (rectY - index * 24 + 20) + '] /Contents (' + escapePdfText(note) + ') /DA (/Helvetica 12 Tf 0 g) /F 4 >>');
      annots.push(annotId);
    });
    const rotate = Number.isInteger(page.rotate) ? ' /Rotate ' + page.rotate : '';
    const annotsPart = annots.length ? ' /Annots [' + annots.map((id) => id + ' 0 R').join(' ') + ']' : '';
    objects[pageId - 1] = '<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontId + ' 0 R >> >> /Contents ' + contentId + ' 0 R' + annotsPart + rotate + ' >>';
    pageIds.push(pageId);
  }

  const acro = fieldIds.length ? ' /AcroForm << /Fields [' + fieldIds.map((id) => id + ' 0 R').join(' ') + '] /NeedAppearances true >>' : '';
  objects[catalogId - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R' + acro + ' >>';
  objects[pagesId - 1] = '<< /Type /Pages /Kids [' + pageIds.map((n) => n + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>';

  let pdf = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets = [];
  for (let n = 1; n <= objects.length; n += 1) {
    offsets[n] = Buffer.byteLength(pdf, 'utf8');
    pdf += n + ' 0 obj\n' + objects[n - 1] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n';
  pdf += '0000000000 65535 f \n';
  for (let n = 1; n <= objects.length; n += 1) {
    pdf += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(pdf, 'utf8');
}

module.exports = { makePdf };