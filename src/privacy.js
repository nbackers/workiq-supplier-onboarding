/**
 * Privacy guards: personal data redaction and sensitivity-label-aware sharing.
 *
 * Two different questions, kept apart on purpose:
 *
 *   1. redactPersonalData - should this string contain a phone number, a personal email
 *      address, bank or card details, or a tax file number? In a briefing, no.
 *   2. isShareable / splitForAudience - may evidence from this source leave the requester's
 *      private briefing and go somewhere other people can read it, such as a Teams approval
 *      card or channel? Only if every source behind it is labelled General or Public.
 *
 * Work IQ already trims results to what the asking user can open. These guards never widen
 * that. They stop the agent from widening it itself by copying private evidence into a shared
 * place.
 *
 * Both are pattern floors, not classifiers. They will miss things and they will over-redact
 * some things. Purview DLP and sensitivity labels remain the real controls.
 */

/** Parent-label ranks. Sub-labels ("Confidential\Finance") take their parent's rank. */
export const LABEL_RANKS = Object.freeze({
  public: 0,
  general: 1,
  internal: 2,
  confidential: 3,
  personal: 3,
  'highly confidential': 4,
});

/** Unlabelled content is treated as Confidential when sharing. Fail closed. */
export const UNLABELLED_RANK = LABEL_RANKS.confidential;

/** A label this library does not recognise is treated as the most restrictive. */
export const UNKNOWN_LABEL_RANK = LABEL_RANKS['highly confidential'];

/** Highest rank that may appear in a shared place by default (General). */
export const DEFAULT_SHARED_MAX_RANK = LABEL_RANKS.general;

export const AUDIENCES = Object.freeze(['private', 'shared']);

/**
 * Rank a sensitivity label name.
 * @param {string|null|undefined} label
 * @returns {number}
 */
export function labelRank(label) {
  if (label === null || label === undefined || String(label).trim() === '') return UNLABELLED_RANK;
  const parent = String(label)
    .split(/[\\/]|\s+[-\u2013]\s+/)[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return parent in LABEL_RANKS ? LABEL_RANKS[parent] : UNKNOWN_LABEL_RANK;
}

/**
 * May content from this source be shown to this audience?
 *
 *   private - the requester's own briefing. Always true: Work IQ only returned what they can
 *             already open, and the briefing does not go anywhere else.
 *   shared  - anything other people can read (approval card, channel, Dataverse note).
 *             Only General or Public by default. Unlabelled and unknown labels fail closed.
 *
 * Any other audience returns false.
 */
export function isShareable(source, audience, { sharedMaxRank = DEFAULT_SHARED_MAX_RANK } = {}) {
  if (audience === 'private') return true;
  if (audience !== 'shared') return false;
  return labelRank(source?.sensitivityLabel) <= sharedMaxRank;
}

/** Highest-ranked label across a finding's sources, as a name. */
export function effectiveLabel(finding) {
  let best = null;
  let bestRank = -1;
  for (const s of finding?.sources ?? []) {
    const r = labelRank(s.sensitivityLabel);
    if (r > bestRank) {
      bestRank = r;
      best = s.sensitivityLabel || 'Unlabelled';
    }
  }
  return best ?? 'Unlabelled';
}

/**
 * Split findings by audience. Every finding goes into the private briefing, marked with a
 * `shareable` flag. Only findings whose every source is shareable go into `shareable`.
 * The input is not mutated.
 */
export function splitForAudience(findings, options = {}) {
  const privateBriefing = (findings ?? []).map((f) => {
    const sources = f.sources ?? [];
    const shareable = sources.length > 0 && sources.every((s) => isShareable(s, 'shared', options));
    return { ...f, shareable, effectiveLabel: effectiveLabel(f) };
  });
  return { privateBriefing, shareable: privateBriefing.filter((f) => f.shareable) };
}

const EMAIL = /\b[A-Z0-9._%+-]+@((?:[A-Z0-9-]+\.)+[A-Z]{2,})\b/gi;

/**
 * Ordered: the more specific, keyword-anchored patterns run first so a bank account is not
 * mislabelled as a phone number. The label matters less than the number being removed.
 */
const NUMBER_PATTERNS = [
  {
    type: 'tax number',
    re: /\b(?:TFN|tax file (?:number|no\.?))[\s:#-]*\d{3}[\s-]?\d{3}[\s-]?\d{2,3}\b/gi,
  },
  { type: 'bank details', re: /\bBSB[\s:#-]*\d{3}[\s-]?\d{3}\b/gi },
  {
    type: 'bank details',
    re: /\b(?:account|acct|a\/c)(?:\s*(?:no\.?|number|#))?[\s:#-]*\d{6,12}\b/gi,
  },
  { type: 'bank details', re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g },
  { type: 'card number', re: /\b\d(?:[\s-]?\d){12,18}\b/g },
  { type: 'bank details', re: /\b\d{3}-\d{3}\s+\d{6,10}\b/g },
  {
    type: 'phone',
    re: /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{1,4}(?:[\s.-]\d{2,4}){1,4}(?![\w])/g,
    accept: (m) => {
      const v = m.trim();
      const digits = v.replace(/\D/g, '').length;
      const looksLikeDate = /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v);
      return digits >= 8 && digits <= 15 && !looksLikeDate;
    },
  },
];

/**
 * Redact personal data from a string.
 *
 * Email addresses on an internal domain (default contoso.com and its subdomains) are kept;
 * everything else is redacted, including supplier contacts' addresses. The briefing points
 * to the source instead.
 *
 * @param {string} text
 * @param {{ internalDomains?: string[] }} [options]
 * @returns {{ text: string, redactions: string[] }}  redactions lists the types removed,
 *   never the values.
 */
export function redactPersonalData(text, { internalDomains = ['contoso.com'] } = {}) {
  const redactions = [];
  const domains = internalDomains.map((d) => d.toLowerCase());
  let out = String(text ?? '').replace(EMAIL, (m, domain) => {
    const d = domain.toLowerCase();
    if (domains.some((x) => d === x || d.endsWith(`.${x}`))) return m;
    redactions.push('email');
    return '[redacted email]';
  });
  for (const p of NUMBER_PATTERNS) {
    out = out.replace(p.re, (m) => {
      if (p.accept && !p.accept(m)) return m;
      redactions.push(p.type);
      return `[redacted ${p.type}]`;
    });
  }
  return { text: out, redactions };
}
