/**
 * People guards: no judgements about individuals, no personal circumstances.
 *
 * The question a briefing answers is "what is our relationship with this supplier?". It is not
 * "what do people think of their account manager?". Mail and chat are full of offhand remarks
 * about people, and repeating them in a briefing turns a private aside into a record.
 *
 *   - detectPersonJudgement flags sentences that evaluate a person's competence, character or
 *     performance. The briefing replaces them with a neutral pointer to the source; the asker
 *     can open the source themselves, under their own permissions, if they need it.
 *   - detectPersonalCategory flags health, family, leave and HR matters. Findings that touch
 *     these are left out of the briefing entirely.
 *
 * Both are keyword floors, documented as floors. They are not classifiers, they will produce
 * false positives and false negatives, and they run in addition to the agent's instructions,
 * not instead of them. Extend the lists for your organisation's language.
 */

const INTENSIFIER = String.raw`(?:so |very |really |quite |a bit |pretty |totally |completely |extremely |just )?`;

/** Evaluative phrases. On their own they say nothing about who is being judged. */
const JUDGEMENT_PATTERNS = [
  new RegExp(
    String.raw`\b(?:is|was|seems|seemed|appears|appeared|are|were|being|been)\s+(?:not\s+)?${INTENSIFIER}` +
      String.raw`(?:lazy|unreliable|incompetent|useless|hopeless|dishonest|untrustworthy|rude|aggressive|arrogant|` +
      String.raw`sloppy|careless|clueless|flaky|a nightmare|a liability|a problem|out of (?:his|her|their) depth|` +
      String.raw`not up to (?:it|the job))\b`,
    'i',
  ),
  /\bperformance (?:issues?|problems?|concerns?|management)\b/i,
  /\b(?:difficult|hard|impossible|a pain|a nightmare) to (?:work|deal) with\b/i,
  /\b(?:can'?t|cannot|don'?t|do not|wouldn'?t) (?:be )?trust(?:ed)?\b/i,
  /\bpoor (?:performer|attitude|work ethic|communicator)\b/i,
  /\b(?:should be|got|was|been|being) (?:fired|sacked|let go|performance managed)\b/i,
  /\bunderperform(?:ing|er|s|ed)?\b/i,
];

const PERSON_REFERENCE = [
  /\b(?:he|she|him|her|his|hers)\b/i,
  /\b(?:contact|rep|representative|account manager|salesperson|consultant|engineer|founder|ceo|cfo|director|manager|colleague)\b/i,
  // A capitalised First Last pair. Organisation names are masked before this runs.
  /\b[A-Z][a-z]+(?:[-'][A-Z][a-z]+)?\s+[A-Z][a-z]+(?:[-'][A-Z][a-z]+)?\b/,
];

/** Floor of personal-circumstance and HR terms that should never reach a briefing. */
export const PERSONAL_CATEGORIES = Object.freeze({
  health: /\b(?:sick|illness|ill health|unwell|diagnos(?:is|ed)|medical|hospital(?:ised)?|surgery|cancer|mental health|therapy|pregnan(?:t|cy))\b/i,
  family: /\b(?:divorce|custody|bereavement|funeral|passed away|family emergency|family (?:issues|problems))\b/i,
  leave: /\b(?:sick leave|parental leave|maternity|paternity|carer'?s leave|compassionate leave|stress leave|on leave|long service leave)\b/i,
  hr: /\b(?:disciplinary|grievance|performance improvement plan|\bPIP\b|redundan(?:t|cy)|salary|pay rise)\b/i,
});

export const NEUTRAL_POINTER =
  '[A remark about an individual was left out. Open the cited source if you need the context.]';

function normalise(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019\u02BC`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function maskOrganisations(sentence, organisations) {
  let out = sentence;
  for (const org of organisations) {
    if (!org) continue;
    const escaped = org.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}(?:'s)?\\b`, 'gi'), 'the organisation');
  }
  return out;
}

function splitSentences(text) {
  return normalise(text).match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
}

/**
 * Flag sentences that judge an individual. A sentence is flagged only when it contains both an
 * evaluative phrase and a reference to a person (a known name, a pronoun, a role noun, or a
 * First Last pair). "Fabrikam's deliveries were unreliable" is about the supplier and passes;
 * "their account manager is unreliable" does not.
 *
 * @param {string} text
 * @param {{ people?: string[], organisations?: string[] }} [options]
 * @returns {{ flagged: boolean, matches: Array<{ sentence: number, phrase: string }> }}
 */
export function detectPersonJudgement(text, { people = [], organisations = [] } = {}) {
  const orgs = ['Contoso', ...organisations];
  const matches = [];
  splitSentences(text).forEach((raw, i) => {
    const sentence = maskOrganisations(raw, orgs);
    const judgement = JUDGEMENT_PATTERNS.map((p) => sentence.match(p)).find(Boolean);
    if (!judgement) return;
    const lower = sentence.toLowerCase();
    const namesPerson =
      people.some((p) => p && lower.includes(String(p).toLowerCase())) ||
      PERSON_REFERENCE.some((p) => p.test(sentence));
    if (namesPerson) matches.push({ sentence: i, phrase: judgement[0] });
  });
  return { flagged: matches.length > 0, matches };
}

/** Replace judging sentences with NEUTRAL_POINTER. */
export function neutralisePersonJudgement(text, options = {}) {
  const sentences = splitSentences(text);
  const { matches } = detectPersonJudgement(text, options);
  const flaggedIdx = new Set(matches.map((m) => m.sentence));
  const out = sentences.map((s, i) => (flaggedIdx.has(i) ? NEUTRAL_POINTER : s));
  const collapsed = out.filter((s, i) => !(s === NEUTRAL_POINTER && out[i - 1] === NEUTRAL_POINTER));
  return { text: collapsed.join(' '), flagged: matches.length > 0, matches };
}

/**
 * @returns {{ flagged: boolean, categories: string[] }}
 */
export function detectPersonalCategory(text) {
  const value = normalise(text);
  const categories = Object.entries(PERSONAL_CATEGORIES)
    .filter(([, re]) => re.test(value))
    .map(([name]) => name);
  return { flagged: categories.length > 0, categories };
}

/**
 * Apply both guards to a list of findings.
 *
 *   - personal circumstances: the finding is excluded (counted, never repeated)
 *   - judgement of a person: the claim is neutralised, sources kept so the asker can look
 *
 * @returns {{ findings: object[], excluded: Array<{ id?: string, categories: string[] }>,
 *   neutralised: string[] }}
 */
export function applyPeopleGuard(findings, options = {}) {
  const kept = [];
  const excluded = [];
  const neutralised = [];
  for (const f of findings ?? []) {
    const personal = detectPersonalCategory(f.claim);
    if (personal.flagged) {
      excluded.push({ id: f.id, categories: personal.categories });
      continue;
    }
    const n = neutralisePersonJudgement(f.claim, options);
    if (n.flagged) {
      neutralised.push(f.id);
      kept.push({ ...f, claim: n.text, neutralised: true });
    } else {
      kept.push(f);
    }
  }
  return { findings: kept, excluded, neutralised };
}
