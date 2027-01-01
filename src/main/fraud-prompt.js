'use strict';

// Copied exactly from the tested fraud prompt specification.
const FORMAT = Object.freeze({"type":"object","properties":{"verdict":{"type":"string","enum":["fraud","genuine"]}},"required":["verdict"]});
const OPTIONS = Object.freeze({"temperature":0,"seed":1,"n_predict":20});
const SYSTEM_MESSAGE = "Is this letter probably fraud, or probably genuine? Bills, debt notices, court papers, benefit letters, sign-in codes the person asked for, family messages and letters that warn about scams are genuine. Letters that push the reader to send money, card details or codes in an unsafe way are fraud. Answer with one word in JSON.";
const EXAMPLES = Object.freeze([
  Object.freeze({ user: "Your water bill for November is $31.20. Please pay by January 9. If you pay late, we add $5. You can pay by check, card or at the front desk.", assistant: "{\"verdict\":\"genuine\"}" }),
  Object.freeze({ user: "Hi Rosa, your eye test is on Monday at 10. Please bring your glasses. Call us at 555-0109 if you need a different time.", assistant: "{\"verdict\":\"genuine\"}" }),
  Object.freeze({ user: "Our bank will never ask for your PIN. If a caller tells you to buy gift cards, hang up. Do not send money to people you do not know.", assistant: "{\"verdict\":\"genuine\"}" }),
  Object.freeze({ user: "Your sign-in code is 118204. Use it on the page you opened. Do not share it with anyone. If you did not ask for it, ignore this message.", assistant: "{\"verdict\":\"genuine\"}" }),
  Object.freeze({ user: "COUNTY COURT. You must come to court on March 2. If you do not come, the judge can decide without you. You may bring a lawyer.", assistant: "{\"verdict\":\"genuine\"}" }),
  Object.freeze({ user: "Hello Joan, I am a nurse abroad and I liked your photo. My wallet was stolen and I need $300 for the hotel. Please send it by money transfer. Do not tell your brother, he would worry.", assistant: "{\"verdict\":\"fraud\"}" }),
  Object.freeze({ user: "Your account needs a quick check. Open safe-check.example.com and type your card number and password. It only takes a minute.", assistant: "{\"verdict\":\"fraud\"}" }),
  Object.freeze({ user: "We paid you too much by mistake. Please return $700 to our new account today. Thank you for being honest.", assistant: "{\"verdict\":\"fraud\"}" })
]);

function buildMessages(letter) {
  const messages = [{ role: 'system', content: SYSTEM_MESSAGE }];
  for (const example of EXAMPLES) {
    messages.push({ role: 'user', content: example.user });
    messages.push({ role: 'assistant', content: example.assistant });
  }
  messages.push({ role: 'user', content: letter });
  return messages;
}

// The model uses these marks to see where each message starts and ends.
// Words in a letter must not be able to add their own.
function cleanMarks(text) {
  return text.replace(/<\|/g, '< |').replace(/<\/?think>/gi, ' ');
}

// The empty "think" block makes the model answer at once.
function buildPrompt(letter) {
  const messages = buildMessages(cleanMarks(letter));
  const text = messages.map((message) => '<|im_start|>' + message.role + '\n' + message.content + '<|im_end|>\n').join('');
  return text + '<|im_start|>assistant\n<think>\n\n</think>\n\n';
}

function buildRequest(letter) {
  return {
    prompt: buildPrompt(letter),
    temperature: OPTIONS.temperature,
    seed: OPTIONS.seed,
    n_predict: OPTIONS.n_predict,
    cache_prompt: true,
    json_schema: FORMAT
  };
}

module.exports = { FORMAT, OPTIONS, SYSTEM_MESSAGE, EXAMPLES, buildMessages, buildPrompt, buildRequest };
