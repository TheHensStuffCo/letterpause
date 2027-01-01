'use strict';

const FRAUD_SIGN_MESSAGES = Object.freeze({
  giftCards: 'Scammers often ask for gift cards. Stop and ask someone you trust.',
  crypto: 'Scammers often ask for cryptocurrency. Stop and ask someone you trust.',
  cashCourier: 'Scammers often send someone to collect cash. Stop and ask someone you trust.',
  safeAccount: 'Scammers often say to move your money to keep it safe. Stop and ask someone you trust.',
  computer: 'Scammers often ask to get into your computer. Stop and ask someone you trust.'
});

const CATEGORY_ORDER = ['giftCards', 'crypto', 'cashCourier', 'safeAccount', 'computer'];

const REQUEST_VERB_START = /^(?:please\s+|kindly\s+)?(?:buy|purchase|pay|get|obtain|load|send|give|bring|take|pick\s+up|read|tell|text|enter|type|confirm|reply|provide|supply|need|move|transfer|put|deposit|wire|shift|let|allow|grant|connect|install|download|open|run|control|access|keep|treat|share|ask|call|contact|hand|leave|deliver|go|start)\b/i;
const REQUEST_CUE = /\b(?:please|kindly|must|should|need\s+to|needs\s+to|have\s+to|has\s+to|can\s+you|could\s+you|will\s+you|would\s+you|we\s+need\s+you\s+to|i\s+need\s+you\s+to|you\s+must|you\s+should|required\s+to)\b/i;
const EXHORTATION = /\b(?:do\s+not|don't|never)\s+(?:delay|wait|hesitate|hold\s+off|forget|miss)\b/gi;
const NEGATION = /\b(?:never|not|no\s+one|nobody|won't|will\s+not|would\s+not|should\s+not|shouldn't|must\s+not|mustn't|cannot|can't|don't|do\s+not|does\s+not|doesn't|did\s+not|didn't|isn't|aren't|avoid|refuse)\b/i;
const WARNING_FRAME = /\b(?:watch\s+out|beware|be\s+careful|warning|warns?|scam(?:s|mers?)?|fraud(?:ulent)?|phishing|fake|hang\s+up|report\s+it)\b/i;

const GIFT_TERM = /\b(?:gift\s+cards?|prepaid\s+cards?|google\s+play\s+(?:gift\s*)?cards?|steam\s+(?:gift\s*)?cards?|apple\s+(?:gift\s*)?cards?|amazon\s+(?:gift\s*)?cards?|visa\s+(?:gift\s*)?cards?|mastercard\s+(?:gift\s*)?cards?)\b/i;
const GIFT_ACTION = /\b(?:buy|buying|purchase|purchasing|pay|paying|paid|get|getting|obtain|obtaining|load|loading|send|sending|give|giving|bring|bringing|take|taking|pick\s+up|read|reading|email|text|scratch|scratch\s+off)\b/i;
const GIFT_PAYMENT = /\b(?:pay|paying|paid)\b[^.!?]{0,35}\b(?:gift\s+cards?|prepaid\s+cards?|google\s+play\s+(?:gift\s*)?cards?|steam\s+(?:gift\s*)?cards?|apple\s+(?:gift\s*)?cards?|amazon\s+(?:gift\s*)?cards?|visa\s+(?:gift\s*)?cards?|mastercard\s+(?:gift\s*)?cards?)\b/i;
const GIFT_CONTEXT = /\b(?:prepaid|send|sending|read|reading|email|text|texting|photos?|pictures?|numbers?|scratch|scratch\s+off|load|loading|back\s+of|card\s+numbers?|google\s+play|apple|steam|amazon|visa|mastercard)\b|\$\s?\d/i;
const GIFT_POSSESSIVE_CARD = /\b(?:your|my|our|his|her|their)\s+(?:google\s+play|apple|steam|amazon|visa|mastercard)\s+(?:gift\s*)?cards?\b/i;
const GIFT_BRAND_WITHOUT_GIFT = /\b(?:apple|amazon|visa|mastercard)\s+cards?\b/i;
const GIFT_WORD = /\bgifts?\b/i;

const CRYPTO_TERM = /\b(?:bitcoin|btc|cryptocurrency|crypto|ethereum|ether|litecoin|usdt|dogecoin|bitcoin\s+machine|crypto\s+machine|coin\s+machine)\b/i;
const CRYPTO_ACTION = /\b(?:buy|buying|purchase|purchasing|pay|paying|paid|send|sending|transfer|transferring|invest|investing|put|putting|insert|inserting|deposit|depositing|get|getting|obtain|load|loading|use|using)\b/i;

const SAFE_TERM = /\b(?:safe|secure|protected)['"]?\s+account\b/i;
const SAFE_ACTION = /\b(?:move|moving|transfer|transferring|send|sending|put|putting|deposit|depositing|wire|wiring|shift|shifting|pay|paying|take)\b/i;
const MONEY_TERM = /\b(?:money|balance|funds?|savings?|cash|rent|deposit|payment|paycheck|income|pension|retirement|checking|salary|wages)\b/i;

const COURIER_TERM = '(?:driver|courier|messenger|volunteer|someone|somebody|person)';
const COURIER_COLLECT = new RegExp('\\b' + COURIER_TERM + '\\b[^.!?]{0,60}\\b(?:collect|collects|collecting|pick\\s+up|picks\\s+up|pick|come\\s+for|come\\s+to|get)\\b[^.!?]{0,30}\\bcash\\b', 'i');
const COURIER_HAND = /\b(?:give|giving|hand|handing|send|sending|pay|paying|take|taking|bring|bringing|deliver|delivering|leave|leaving)\b[^.!?]{0,35}\bcash\b[^.!?]{0,30}\b(?:to|with|for)\b[^.!?]{0,20}\b(?:driver|courier|messenger|volunteer)\b/i;

const COMPUTER_TERM = /(?:\b(?:computer|pc|laptop|device)\b|(?<!tv )(?<!tv-)(?<!television )\bscreen\b)/i;
const COMPUTER_LET = /\b(?:let|lets|allow|allows|allowing|give|giving|grant|granting)\b[^.!?]{0,35}\b(?:me|us|him|her|them|someone|somebody|our\s+[a-z]+|the\s+[a-z]+|your\s+[a-z]+|engineer|technician|agent)\b[^.!?]{0,35}\b(?:into|in|access\s+to|control\s+of|remote\s+(?:access|support|desktop|control)|connect\s+to|get\s+into|get\s+in|take\s+control\s+of|to\s+(?:connect|access|control|view|see|enter|join|share|get\s+into)|control|connect|access)\b[^.!?]{0,35}\b(?:computer|pc|laptop|device|(?<!tv )(?<!tv-)(?<!television )screen)\b/i;
const COMPUTER_CONNECT = /\b(?:connect|connecting|access|accessing|control|controlling|get\s+into|get\s+in|take\s+control\s+of|log\s+in\s+to|sign\s+in\s+to|remote\s+into)\b[^.!?]{0,35}\b(?:computer|pc|laptop|device|(?<!tv )(?<!tv-)(?<!television )screen)\b/i;
const COMPUTER_REMOTE_TOOL = /\b(?:install|download|run|open|add)\b[^.!?]{0,45}\b(?:anydesk|teamviewer|logmein|remote\s+(?:access|support|desktop))\b/i;
const COMPUTER_HELP_INSTALL = /\b(?:install|download|run)\b[^.!?]{0,35}\b(?:program|software|app|application|tool)\b[^.!?]{0,45}\bso\s+(?:we|i|they|he|she)\s+can\b[^.!?]{0,30}\b(?:fix|check|repair|access|control|connect|see|help)\b[^.!?]{0,30}\b(?:computer|pc|laptop|device|(?<!tv )(?<!tv-)(?<!television )screen)\b/i;
function normalizeSentence(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isWarningFrame(sentence) {
  if (WARNING_FRAME.test(sentence)) return true;
  if (/^if\s+(?:someone|anyone|a\s+(?:caller|stranger|scammer)|you\s+(?:get|receive|are))\b/i.test(sentence)) return true;
  return false;
}

function isNegatedRequest(sentence) {
  const cleaned = sentence.replace(EXHORTATION, ' ');
  return NEGATION.test(cleaned);
}

function hasRequestCue(sentence) {
  const trimmed = sentence.trim().replace(EXHORTATION, ' ').trim();
  if (REQUEST_VERB_START.test(trimmed)) return true;
  if (REQUEST_CUE.test(trimmed)) return true;
  if (/(?:^|[,;:]\s*)(?:please\s+|kindly\s+)?(?:buy|purchase|pay|get|obtain|load|send|give|bring|take|pick\s+up|read|tell|text|enter|type|confirm|reply|provide|supply|move|transfer|put|deposit|wire|shift|let|allow|grant|connect|install|download|open|run|control|access|keep|treat|share|ask|call|contact|hand|leave|deliver|go)\b/i.test(trimmed)) return true;
  return false;
}

function matchesGiftCards(sentence) {
  if (GIFT_POSSESSIVE_CARD.test(sentence)) return false;
  if (!GIFT_TERM.test(sentence) || !GIFT_ACTION.test(sentence)) return false;
  if (GIFT_BRAND_WITHOUT_GIFT.test(sentence) && !GIFT_WORD.test(sentence)) return false;
  if (!hasRequestCue(sentence)) return false;
  if (GIFT_PAYMENT.test(sentence)) return true;
  if (GIFT_CONTEXT.test(sentence)) return true;
  return false;
}

function matchesCrypto(sentence) {
  if (!CRYPTO_TERM.test(sentence) || !CRYPTO_ACTION.test(sentence)) return false;
  return hasRequestCue(sentence);
}

function matchesSafeAccount(sentence) {
  if (!SAFE_TERM.test(sentence) || !SAFE_ACTION.test(sentence) || !MONEY_TERM.test(sentence)) return false;
  return hasRequestCue(sentence);
}

function matchesCashCourier(sentence) {
  return COURIER_COLLECT.test(sentence) || COURIER_HAND.test(sentence);
}

function matchesComputer(sentence) {
  if (!COMPUTER_TERM.test(sentence)) return false;
  if (!hasRequestCue(sentence)) return false;
  if (COMPUTER_LET.test(sentence)) return true;
  if (COMPUTER_CONNECT.test(sentence)) return true;
  if (COMPUTER_REMOTE_TOOL.test(sentence)) return true;
  if (COMPUTER_HELP_INSTALL.test(sentence)) return true;
  return false;
}

function sentenceHasSign(category, sentence) {
  if (isWarningFrame(sentence) || isNegatedRequest(sentence)) return false;
  if (category === 'giftCards') return matchesGiftCards(sentence);
  if (category === 'crypto') return matchesCrypto(sentence);
  if (category === 'cashCourier') return matchesCashCourier(sentence);
  if (category === 'safeAccount') return matchesSafeAccount(sentence);
  if (category === 'computer') return matchesComputer(sentence);
  return false;
}

function splitSentences(source) {
  return String(source || '')
    .replace(/([.!?]["')]?)\s+(?=["'(]?[A-Z0-9])/g, '$1\n')
    .split(/\n+/)
    .map(function (item) { return item.trim(); })
    .filter(Boolean);
}

function findFraudSignLine(text) {
  const source = normalizeSentence(text);
  if (!source) return '';
  const sentences = splitSentences(source);
  if (!sentences.length) sentences.push(source);
  for (const sentence of sentences) {
    for (const category of CATEGORY_ORDER) {
      if (sentenceHasSign(category, sentence)) return FRAUD_SIGN_MESSAGES[category];
    }
  }
  return '';
}

module.exports = {
  FRAUD_SIGN_MESSAGES,
  findFraudSignLine,
  sentenceHasSign
};