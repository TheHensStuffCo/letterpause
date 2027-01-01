'use strict';

const { buildParts } = require('./parts');
const { findMarks } = require('./marks');
const { helpForPart, wordHelpForText } = require('./help');
const { extractDates } = require('./dates');
const { localDateIso } = require('./date-utils');
const { findFraudSignLine } = require('./fraud-signs');

function buildGuide(input, options) {
  const settings = options || {};
  const today = typeof settings.today === 'string' && settings.today ? settings.today : localDateIso();
  const rawLines = input && Array.isArray(input.rawLines) ? input.rawLines : [];
  const built = buildParts(rawLines, { copiedParagraphs: input && input.copiedParagraphs });
  const baseParts = built.parts;
  const parts = baseParts.map(function (part) {
    return {
      number: part.number,
      text: part.text,
      kind: part.kind,
      marks: findMarks(part.text, part.kind),
      help: helpForPart(part.text, { today: today }).slice(0, 3),
      moreHelp: helpForPart(part.text, { today: today }).slice(3),
      dateMentions: extractDates(part.text),
      wordHelp: wordHelpForText(part.text),
      fraudSign: findFraudSignLine(part.text)
    };
  });
  return {
    ok: true,
    today: today,
    totalParts: parts.length,
    parts: parts,
    warnings: Array.isArray(input && input.warnings) ? input.warnings.slice() : [],
    pdfNotice: input && input.isPdf ? 'Check this against your paper letter.' : '',
    readSummary: input && input.readSummary ? input.readSummary : '',
    pageCount: input && Number.isInteger(input.pageCount) ? input.pageCount : 1,
    pagesWithoutText: input && Array.isArray(input.pagesWithoutText) ? input.pagesWithoutText.slice() : [],
    coversLetter: Boolean(built.coversLetter),
    wholeText: rawLines.map(function (line) { return line && typeof line === 'object' ? String(line.text || '') : String(line || ''); }).join('\n')
  };
}

module.exports = { buildGuide };
