'use strict';

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'drs', 'st', 'ave', 'rd', 'blvd', 'ln', 'no', 'nos',
  'vs', 'etc', 'inc', 'ltd', 'co', 'corp', 'llc', 'jr', 'sr', 'phd', 'md', 'dds',
  'dmd', 'ext', 'apt', 'ste', 'dept', 'univ', 'assn', 'fig', 'ref', 'vol', 'al',
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun',
  'appt', 'apt', 'mg', 'ml', 'kg', 'mcg', 'lb', 'lbs', 'oz', 'ft', 'yd', 'sec', 'mo', 'temp',
  'qty', 'amt', 'bal', 'acct', 'approx', 'min', 'hr', 'hrs', 'attention',
  'rev', 'hon', 'lt', 'prof', 'sgt', 'capt', 'gov', 'attn', 'hosp', 'mt',
  'esq', 'messrs', 'gen', 'col', 'maj', 'cmdr', 'adm', 'sen', 'rep', 'supt',
  'est', 'bldg', 'fl', 'rm', 'pg', 'ph', 'incl', 'tabs', 'cap', 'art', 'rte',
  'hwy', 'dist', 'atty', 'par', 'sta', 'pk', 'pvt', 'wash', 'calif', 'orig',
  'misc', 'mdm', 'fr', 'pt', 'ex', 'assoc', 'q.d', 'b.i.d', 'npo', 'prn',
  'u.s', 'u.k', 'e.g', 'i.e', 'a.m', 'p.m', 'p.o'
]);

const COMMON_SHORT_END_WORDS = new Set([
  'it','us','you','me','now','day','bill','call','fee','due','paid','home','this','that','week','year','form','mail','care','help','i','a','am','an','as','at','be','by','do','go','he','if','in','is','my','no','of','oh','ok','on','or','so','to','up','we','act','add','age','air','all','and','any','are','ask','bad','bag','bed','big','bit','box','boy','bus','but','buy','can','car','cut','did','die','dog','dry','end','far','few','fix','fly','for','fun','get','got','had','has','hat','her','hey','him','his','hit','hot','how','its','job','joy','key','kid','law','lay','led','let','lie','lot','low','man','map','may','men','met','mum','new','not','off','oil','old','one','our','out','own','pay','pen','per','pet','put','ran','red','run','sad','saw','say','see','set','she','sit','six','son','sum','sun','tag','tax','tea','ten','the','tie','tip','told','too','top','try','two','use','van','was','way','wet','who','why','win','won','yes','yet','zip'
]);

function normalizeForMatch(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00A0/g, ' ');
}

function isAbbreviationAt(text, dotIndex) {
  const before = text.slice(0, dotIndex + 1);
  const dotted = before.match(/(?:^|[\s(>])([A-Za-z](?:\.[A-Za-z])+\.|[A-Za-z]+\.)$/);
  if (dotted) {
    const token = dotted[1].toLowerCase().replace(/\.$/, '');
    if (/^[a-z]\.[a-z]$/.test(token)) return true;
    if (token === 'u.s' || token === 'u.k' || token === 'e.g' || token === 'i.e' || token === 'a.m' || token === 'p.m' || token === 'p.o') return true;
    if (ABBREVIATIONS.has(token)) return true;
  }
  const word = before.match(/([A-Za-z]+)\.$/);
  if (!word) return false;
  const token = word[1].toLowerCase();
  if (ABBREVIATIONS.has(token)) return true;
  if (token.length === 1 && /[A-Z]/.test(word[1])) return true;
  return false;
}

function endsSentenceAtPeriod(source, i) {
  const beforeDot = source.slice(0, i);
  const after = source.slice(i + 1);
  const nextWord = /^\s*(?:>\s*)*["“']?([A-Za-z0-9])/.exec(after);
  if (!nextWord) return true;
  if (/^[0-9]/.test(nextWord[1])) return false;
  if (/^[a-z]/.test(nextWord[1])) return false;
  if (isAbbreviationAt(source, i)) return false;
  const word = /([A-Za-z]+)$/.exec(beforeDot);
  if (!word) return true;
  const token = word[1].toLowerCase();
  if (token.length === 1) return false;
  if (token.length <= 4 && !COMMON_SHORT_END_WORDS.has(token)) return false;
  return true;
}

function splitSentenceText(text) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  const results = [];
  let start = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    if (i + 1 < source.length && !/\s/.test(source[i + 1])) continue;
    if (ch === '.') {
      if (i > 0 && /[0-9]/.test(source[i - 1]) && i + 1 < source.length && /[0-9]/.test(source[i + 1])) continue;
      if (source[i + 1] === '.' || source[i - 1] === '.') continue;
      if (/^\(?(?:\d{1,3}|[A-Za-z])\)?$/.test(source.slice(0, i).replace(/^\s*(?:>\s*)*/, '').trim())) continue;
      if (!endsSentenceAtPeriod(source, i)) continue;
    } else if (i + 1 < source.length && !/^\s+["“']?[A-Z0-9]/.test(source.slice(i + 1))) {
      continue;
    }
    const piece = source.slice(start, i + 1).trim();
    if (piece) results.push(piece);
    start = i + 1;
  }
  const tail = source.slice(start).trim();
  if (tail) results.push(tail);
  return results;
}

function endsWithSentenceEnd(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  const last = trimmed[trimmed.length - 1];
  if (last === '!' || last === '?') return true;
  if (last !== '.') return false;
  if (/\.\.\.$/.test(trimmed)) return true;
  if (isAbbreviationAt(trimmed, trimmed.length - 1)) return false;
  const word = /([A-Za-z]+)\.$/.exec(trimmed);
  if (word) {
    const token = word[1].toLowerCase();
    if (token.length === 1) return false;
    if (token.length <= 4 && !COMMON_SHORT_END_WORDS.has(token)) return false;
  }
  return true;
}

module.exports = { normalizeForMatch, splitSentenceText, endsWithSentenceEnd, isAbbreviationAt, COMMON_SHORT_END_WORDS };