'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_PAGES = 10;
const MAX_CHARS = 20000;
const PDF_TOTAL_MEMORY_MB = 400;

function overMemoryLimit(limitMb) {
  const limit = Number.isFinite(limitMb) && limitMb > 0 ? limitMb : PDF_TOTAL_MEMORY_MB;
  return process.memoryUsage().rss > limit * 1024 * 1024;
}

function itemInfo(item) {
  const str = typeof item.str === 'string' ? item.str : '';
  const transform = Array.isArray(item.transform) ? item.transform : null;
  const x = transform && Number.isFinite(transform[4]) ? transform[4] : null;
  const y = transform && Number.isFinite(transform[5]) ? transform[5] : null;
  const fontHeight = transform && Number.isFinite(transform[3]) ? Math.abs(transform[3]) : 12;
  const width = Number.isFinite(item.width) ? Math.abs(item.width) : Math.max(0, str.length * fontHeight * 0.5);
  return { str: str, x: x, y: y, width: width, fontHeight: fontHeight || 12 };
}

function joinSegments(segments) {
  let line = '';
  let lastEnd = null;
  for (const seg of segments) {
    const text = seg.str;
    if (!text.trim()) continue;
    if (!line) {
      line = text.trimStart();
      lastEnd = seg.x !== null ? seg.x + seg.width : null;
      continue;
    }
    let needSpace = !/\s$/.test(line) && !/^\s/.test(text);
    if (needSpace && seg.x !== null && lastEnd !== null) {
      const gap = seg.x - lastEnd;
      if (gap < seg.fontHeight * 0.35) needSpace = false;
    }
    if (needSpace) line += ' ';
    line += text.trim();
    lastEnd = seg.x !== null ? seg.x + seg.width : lastEnd;
  }
  return line.replace(/\s+/g, ' ').trim();
}

function pageLayoutFromItems(items) {
  const segments = [];
  let unclear = false;
  for (const item of items || []) {
    const info = itemInfo(item);
    if (!info.str.trim()) continue;
    if (info.x === null || info.y === null) {
      unclear = true;
      segments.push({ str: info.str, x: segments.length * 100, y: 0, width: info.width, fontHeight: info.fontHeight, unplaced: true });
    } else {
      segments.push(info);
    }
  }
  if (!segments.length) return { text: '', layoutUnclear: unclear };
  if (unclear) return { text: segments.map((s) => s.str.trim()).filter(Boolean).join('\n'), layoutUnclear: true };

  const sortedY = segments.slice().sort((a, b) => b.y - a.y);
  const buckets = [];
  for (const seg of sortedY) {
    const bucket = buckets.find((b) => Math.abs(b.y - seg.y) <= 3);
    if (bucket) bucket.segments.push(seg);
    else buckets.push({ y: seg.y, segments: [seg] });
  }
  buckets.sort((a, b) => b.y - a.y);
  for (const bucket of buckets) {
    bucket.segments.sort((a, b) => a.x - b.x);
    for (let i = 1; i < bucket.segments.length; i += 1) {
      const prev = bucket.segments[i - 1];
      const curr = bucket.segments[i];
      if (curr.x < prev.x + prev.width - 2) unclear = true;
    }
  }

  const starts = Array.from(new Set(segments.map((s) => Math.round(s.x)))).sort((a, b) => a - b);
  const bands = [];
  for (const x of starts) {
    if (!bands.length || x - bands[bands.length - 1] > 45) bands.push([x]);
    else bands[bands.length - 1].push(x);
  }
  function bandOf(seg) {
    let chosen = 0;
    let best = Infinity;
    bands.forEach(function (band, index) {
      for (const x of band) {
        const distance = Math.abs(seg.x - x);
        if (distance < best) { best = distance; chosen = index; }
      }
    });
    return chosen;
  }
  for (const bucket of buckets) {
    bucket.bands = Array.from(new Set(bucket.segments.map(bandOf))).sort((a, b) => a - b);
  }
  const multiBuckets = buckets.filter((b) => b.bands.length >= 2).length;
  const lines = [];

  if (bands.length >= 2 && multiBuckets >= 2) {
    const avgLength = segments.reduce((sum, s) => sum + s.str.trim().length, 0) / segments.length;
    const sentenceLike = segments.some((s) => /[.!?]$/.test(s.str.trim()) || s.str.trim().split(/\s+/).length >= 4);
    const article = bands.length === 2 && (avgLength >= 18 || sentenceLike) && !segments.every((s) => /^[$\d.,%-]+$/.test(s.str.trim()));
    if (article) {
      for (let bandIndex = 0; bandIndex < bands.length; bandIndex += 1) {
        for (const bucket of buckets) {
          const parts = bucket.segments.filter((s) => bandOf(s) === bandIndex);
          if (!parts.length) continue;
          const line = joinSegments(parts);
          if (line) lines.push(line);
        }
      }
    } else {
      for (const bucket of buckets) {
        const line = joinSegments(bucket.segments);
        if (line) lines.push(line);
      }
    }
    if (multiBuckets < buckets.length && multiBuckets / buckets.length < 0.6) unclear = true;
  } else {
    if (bands.length >= 2 && multiBuckets > 0) unclear = true;
    for (const bucket of buckets) {
      const line = joinSegments(bucket.segments);
      if (line) lines.push(line);
    }
  }
  return { text: lines.join('\n'), layoutUnclear: unclear };
}

function pageTextFromItems(items) {
  return pageLayoutFromItems(items).text;
}
function annotationText(annotation) {
  if (!annotation) return '';
  if (annotation.contentsObj && typeof annotation.contentsObj.str === 'string' && annotation.contentsObj.str.trim()) {
    return annotation.contentsObj.str.trim();
  }
  if (typeof annotation.contents === 'string' && annotation.contents.trim()) return annotation.contents.trim();
  if (Array.isArray(annotation.textContent) && annotation.textContent.join(' ').trim()) return annotation.textContent.join(' ').trim();
  return '';
}

function extrasFromAnnotations(annotations, pageNumber) {
  const filled = [];
  const notes = [];
  const pieces = [];
  let unreadable = false;
  for (const annotation of annotations || []) {
    const subtype = String(annotation && annotation.subtype || '');
    if (subtype === 'Widget') {
      const label = String(annotation.alternativeText || annotation.alternativeName || annotation.fieldName || '').trim();
      const fieldType = String(annotation.fieldType || '').trim();
      if (fieldType === 'Btn') {
        const value = annotation.fieldValue;
        const checked = Boolean(value && value !== 'Off' && value !== 'No' && value !== 'False' && value !== false);
        const text = 'Filled in on page ' + pageNumber + ': ' + (label || 'Checkbox') + ': ' + (checked ? 'checked' : 'not checked');
        filled.push({ kind: 'filled', text: text });
        if (label) pieces.push(label);
      } else if (fieldType === 'Tx' || fieldType === 'Ch') {
        const value = annotation.fieldValue !== null && annotation.fieldValue !== undefined ? String(annotation.fieldValue).trim() : '';
        if (value) {
          const text = 'Filled in on page ' + pageNumber + ': ' + (label ? label + ': ' : '') + value;
          filled.push({ kind: 'filled', text: text });
          if (label) pieces.push(label);
          pieces.push(value);
        }
      } else {
        unreadable = true;
        const text = 'Filled in on page ' + pageNumber + ': ' + (label || 'Field') + ': could not be read';
        filled.push({ kind: 'filled', text: text });
        if (label) pieces.push(label);
      }
      continue;
    }
    if (subtype === 'FreeText' || subtype === 'Text') {
      const content = annotationText(annotation);
      if (content) {
        notes.push({ kind: 'note', text: 'Note on page ' + pageNumber + ': ' + content });
        pieces.push(content);
      } else {
        unreadable = true;
      }
    }
  }
  return { extras: filled.concat(notes), pieces: pieces, unreadable: unreadable };
}

async function extract(filePath, options) {
  const settings = options || {};
  const checkMemory = typeof settings.checkMemory === 'function'
    ? settings.checkMemory
    : function () { return overMemoryLimit(settings.memoryLimitMb); };
  if (checkMemory()) return { ok: false, code: 'pdf_memory' };
  let pdfjs;
  try {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  } catch (_error) {
    return { ok: false, code: 'pdf_failed' };
  }

  let data;
  try {
    data = new Uint8Array(fs.readFileSync(filePath));
  } catch (_error) {
    return { ok: false, code: 'file_read' };
  }

  if (checkMemory()) return { ok: false, code: 'pdf_memory' };
  let loadingTask = null;
  let document = null;

  try {
    loadingTask = pdfjs.getDocument({
      data: data,
      useSystemFonts: false,
      isEvalSupported: false,
      disableFontFace: true,
      disableAutoFetch: true,
      disableStream: true,
      stopAtErrors: false,
      verbosity: 0
    });
    document = await loadingTask.promise;
    if (checkMemory()) return { ok: false, code: 'pdf_memory' };
    const pageCount = document.numPages;
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      return { ok: false, code: 'pdf_failed' };
    }
    if (pageCount > MAX_PAGES) {
      return { ok: false, code: 'page_limit', pageCount: pageCount };
    }

    const pages = [];
    let chars = 0;

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      if (checkMemory()) return { ok: false, code: 'pdf_memory' };
      const page = await document.getPage(pageNumber);
      if (checkMemory()) return { ok: false, code: 'pdf_memory' };
      const content = await page.getTextContent();
      if (checkMemory()) return { ok: false, code: 'pdf_memory' };
      const layout = pageLayoutFromItems(content.items);
      let annotationInfo = { extras: [], pieces: [], unreadable: false };
      try {
        const annotations = await page.getAnnotations({ intent: 'display' });
        annotationInfo = extrasFromAnnotations(annotations, pageNumber);
      } catch (_annotationError) {
        annotationInfo.unreadable = true;
      }
      chars += layout.text.length + annotationInfo.extras.map((e) => e.text).join('').length;
      if (chars > MAX_CHARS) {
        try { page.cleanup(); } catch (_error) {}
        return { ok: false, code: 'char_limit' };
      }
      const pagePieces = (content.items || []).map((item) => (typeof item.str === 'string' ? item.str.trim() : '')).filter(Boolean);
      pages.push({
        pageNumber: pageNumber,
        text: layout.text,
        layoutUnclear: layout.layoutUnclear,
        extras: annotationInfo.extras,
        unreadable: annotationInfo.unreadable,
        pieces: pagePieces.concat(annotationInfo.pieces)
      });
      try { page.cleanup(); } catch (_error) {}
    }

    return { ok: true, pages: pages, pageCount: pageCount, pid: process.pid };
  } catch (_error) {
    return { ok: false, code: 'pdf_failed' };
  } finally {
    if (document) {
      try { await document.destroy(); } catch (_error) {}
    } else if (loadingTask) {
      try { await loadingTask.destroy(); } catch (_error) {}
    }
  }
}

if (require.main === module) {
  process.on('message', async (message) => {
    const filePath = message && typeof message.filePath === 'string' ? message.filePath : '';
    const memoryLimitMb = message && Number.isFinite(message.memoryLimitMb) && message.memoryLimitMb > 0
      ? message.memoryLimitMb
      : PDF_TOTAL_MEMORY_MB;
    let finished = false;
    const monitor = setInterval(function () {
      if (finished) return;
      if (overMemoryLimit(memoryLimitMb)) {
        finished = true;
        try { if (process.send) process.send({ ok: false, code: 'pdf_memory' }); } catch (_error) {}
        process.exit(0);
      }
    }, 25);
    let result;
    if (!filePath) {
      result = { ok: false, code: 'file_read' };
    } else {
      result = await extract(path.resolve(filePath), {
        memoryLimitMb: memoryLimitMb,
        checkMemory: function () { return overMemoryLimit(memoryLimitMb); }
      });
    }
    finished = true;
    clearInterval(monitor);
    if (process.send) process.send(result);
    setImmediate(() => process.exit(0));
  });
  process.on('disconnect', () => process.exit(0));
}

module.exports = {
  pageTextFromItems,
  pageLayoutFromItems,
  extrasFromAnnotations,
  extract,
  overMemoryLimit,
  PDF_TOTAL_MEMORY_MB
};