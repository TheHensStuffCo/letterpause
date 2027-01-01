'use strict';

// Only entries left after the audit: safe phrases and one-meaning words, all using can mean.
const HARD_WORDS = Object.freeze([
  {
    "word": "accrue",
    "forms": [
      "accrue",
      "accrues",
      "accrued",
      "accruing"
    ],
    "meanings": [
      "to add up over time"
    ]
  },
  {
    "word": "anesthesia",
    "forms": [
      "anesthesia"
    ],
    "meanings": [
      "medicine that stops pain during a procedure"
    ]
  },
  {
    "word": "arrears",
    "forms": [
      "arrears"
    ],
    "meanings": [
      "payments that are late"
    ]
  },
  {
    "word": "beneficiary",
    "forms": [
      "beneficiary",
      "beneficiaries"
    ],
    "meanings": [
      "the person named to receive money or help"
    ]
  },
  {
    "word": "coinsurance",
    "forms": [
      "coinsurance",
      "co-insurance"
    ],
    "meanings": [
      "a share of the cost you pay after the deductible"
    ]
  },
  {
    "word": "copay",
    "forms": [
      "copay",
      "copays",
      "co-pay"
    ],
    "meanings": [
      "a fixed amount you pay when you get care"
    ]
  },
  {
    "word": "credit union",
    "forms": [
      "credit union",
      "credit unions"
    ],
    "meanings": [
      "a member-owned bank-like business"
    ]
  },
  {
    "word": "default judgment",
    "forms": [
      "default judgment",
      "default judgments"
    ],
    "meanings": [
      "the court decides against you because you did not answer"
    ]
  },
  {
    "word": "defendant",
    "forms": [
      "defendant",
      "defendants"
    ],
    "meanings": [
      "the person or group a court case is brought against"
    ]
  },
  {
    "word": "effective date",
    "forms": [
      "effective date",
      "effective dates"
    ],
    "meanings": [
      "the day a plan or change starts"
    ]
  },
  {
    "word": "escrow",
    "forms": [
      "escrow"
    ],
    "meanings": [
      "money held by a third party until a condition is met"
    ]
  },
  {
    "word": "eviction",
    "forms": [
      "eviction",
      "evictions",
      "evict",
      "evicted"
    ],
    "meanings": [
      "the process of making a tenant leave a home"
    ]
  },
  {
    "word": "explanation of benefits",
    "forms": [
      "explanation of benefits"
    ],
    "meanings": [
      "a statement showing what a plan paid and what was charged"
    ]
  },
  {
    "word": "file a motion",
    "forms": [
      "file a motion",
      "files a motion",
      "filed a motion",
      "filing a motion"
    ],
    "meanings": [
      "ask a judge to decide something"
    ]
  },
  {
    "word": "file an appeal",
    "forms": [
      "file an appeal",
      "files an appeal",
      "filed an appeal",
      "filing an appeal"
    ],
    "meanings": [
      "ask for a decision to be reviewed"
    ]
  },
  {
    "word": "grace period",
    "forms": [
      "grace period",
      "grace periods"
    ],
    "meanings": [
      "extra time to pay without an extra charge"
    ]
  },
  {
    "word": "insufficient funds",
    "forms": [
      "insufficient funds"
    ],
    "meanings": [
      "not enough money in an account for a payment"
    ]
  },
  {
    "word": "insurance premium",
    "forms": [
      "insurance premium",
      "insurance premiums"
    ],
    "meanings": [
      "the money you pay for insurance"
    ]
  },
  {
    "word": "insurer",
    "forms": [
      "insurer",
      "insurers"
    ],
    "meanings": [
      "the company that provides insurance"
    ]
  },
  {
    "word": "jury duty",
    "forms": [
      "jury duty"
    ],
    "meanings": [
      "the duty to serve on a jury in court"
    ]
  },
  {
    "word": "late fee",
    "forms": [
      "late fee",
      "late fees"
    ],
    "meanings": [
      "an extra charge for paying after the due date"
    ]
  },
  {
    "word": "minimum payment",
    "forms": [
      "minimum payment",
      "minimum payments"
    ],
    "meanings": [
      "the smallest payment the bill asks for now"
    ]
  },
  {
    "word": "notarized",
    "forms": [
      "notarized",
      "notarize",
      "notarizes"
    ],
    "meanings": [
      "signed in front of a person who can verify identities"
    ]
  },
  {
    "word": "out-of-network",
    "forms": [
      "out-of-network"
    ],
    "meanings": [
      "not part of the insurance plan’s chosen group"
    ]
  },
  {
    "word": "out-of-pocket",
    "forms": [
      "out-of-pocket"
    ],
    "meanings": [
      "money you pay yourself"
    ]
  },
  {
    "word": "past due balance",
    "forms": [
      "past due balance",
      "past due balances"
    ],
    "meanings": [
      "money still owed from an earlier bill"
    ]
  },
  {
    "word": "physical therapy",
    "forms": [
      "physical therapy"
    ],
    "meanings": [
      "treatment that uses movement and exercise"
    ]
  },
  {
    "word": "plaintiff",
    "forms": [
      "plaintiff",
      "plaintiffs"
    ],
    "meanings": [
      "the person or group that starts a court case"
    ]
  },
  {
    "word": "pursuant to",
    "forms": [
      "pursuant to"
    ],
    "meanings": [
      "under or following a rule or law"
    ]
  },
  {
    "word": "renters insurance",
    "forms": [
      "renters insurance"
    ],
    "meanings": [
      "insurance that covers a tenant’s belongings and some losses"
    ]
  },
  {
    "word": "security deposit",
    "forms": [
      "security deposit",
      "security deposits"
    ],
    "meanings": [
      "money held to cover damage or unpaid rent"
    ]
  },
  {
    "word": "subpoena",
    "forms": [
      "subpoena",
      "subpoenas"
    ],
    "meanings": [
      "a court order to give evidence or appear"
    ]
  },
  {
    "word": "vaccination",
    "forms": [
      "vaccination",
      "vaccinations",
      "vaccine",
      "vaccines",
      "immunization"
    ],
    "meanings": [
      "a shot that helps protect against illness"
    ]
  },
  {
    "word": "verification code",
    "forms": [
      "verification code",
      "verification codes"
    ],
    "meanings": [
      "a code used to check who you are"
    ]
  },
  {
    "word": "verify your identity",
    "forms": [
      "verify your identity"
    ],
    "meanings": [
      "prove who you are"
    ]
  }
]);

module.exports = { HARD_WORDS };
