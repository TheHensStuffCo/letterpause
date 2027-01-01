'use strict';

const { readLetterFile } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');
const { parseIsoDate } = require('../src/main/date-utils');

const USAGE = 'Use: npm run explain -- <file> --today YYYY-MM-DD';

function parseArgs(argv) {
  let file = null;
  let today = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--today') {
      today = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--today=')) {
      today = arg.slice('--today='.length);
    } else if (arg.startsWith('-')) {
      return { ok: false };
    } else if (!file) {
      file = arg;
    } else {
      return { ok: false };
    }
  }
  if (!file || !today || !parseIsoDate(today)) return { ok: false };
  return { ok: true, file: file, today: today };
}

function formatPart(part) {
  return {
    number: part.number,
    text: part.text,
    kind: part.kind,
    marks: (part.marks || []).map(function (mark) {
      return { id: mark.id, label: mark.label };
    }),
    help: (part.help || []).slice(),
    moreHelp: (part.moreHelp || []).slice(),
    careful: Boolean(part.careful)
  };
}

function secondsSince(started) {
  return Math.round(((Date.now() - started) / 1000) * 100) / 100;
}

async function explainFile(options) {
  const started = Date.now();
  const input = await readLetterFile(options.file);
  if (!input.ok) {
    return {
      ok: false,
      error: { code: input.code, message: input.message },
      timing: { totalSeconds: secondsSince(started) }
    };
  }
  const result = buildGuide(input, { today: options.today });
  return {
    ok: true,
    today: result.today,
    summary: {
      pageCount: result.pageCount,
      pagesWithoutText: result.pagesWithoutText,
      readSummary: result.readSummary,
      totalParts: result.totalParts
    },
    warnings: result.warnings,
    pdfNotice: result.pdfNotice,
    careful: result.careful,
    parts: result.parts.map(formatPart),
    timing: { totalSeconds: secondsSince(started) }
  };
}

function writeJson(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.ok) {
    process.stderr.write(JSON.stringify({ error: { code: 'usage', message: USAGE } }) + '\n');
    process.exitCode = 2;
    return;
  }
  writeJson(await explainFile(args));
}

if (require.main === module) {
  main().catch(function () {
    process.stderr.write(JSON.stringify({ error: { code: 'internal', message: 'The letter could not be read.' } }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { USAGE, parseArgs, formatPart, explainFile };