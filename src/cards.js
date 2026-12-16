/**
 * Approval card builder.
 *
 * The approval card goes into Teams, where it can be read by the approver, forwarded, and kept
 * in chat history. It therefore carries only case metadata: supplier, category, risk tier,
 * spend band, who asked, due diligence status, and a link to the case. It never carries
 * relationship evidence. The approver opens the case, under their own permissions, if they
 * want more.
 *
 * buildApprovalCard refuses (throws) rather than degrade:
 *   - a field that is not on the allow-list
 *   - a value that was derived from a finding not marked shareable
 *   - a value that repeats wording from a non-shareable finding
 *   - a case link that is not https
 *
 * Throwing is deliberate. A card that silently drops a field is a card nobody notices is wrong.
 */

export const APPROVAL_CARD_FIELDS = Object.freeze([
  'caseId',
  'supplierName',
  'category',
  'riskTier',
  'spendBand',
  'requestedBy',
  'dueDiligenceStatus',
  'caseUrl',
]);

export const RISK_TIERS = Object.freeze(['low', 'medium', 'high', 'not assessed']);
export const DUE_DILIGENCE_STATUSES = Object.freeze([
  'not requested',
  'requested',
  'in progress',
  'complete',
  'referred to a person',
]);

export const VERBS = Object.freeze({ approve: 'sob.approve', reject: 'sob.reject' });

const MAX_LENGTH = Object.freeze({
  caseId: 40,
  supplierName: 120,
  category: 80,
  spendBand: 40,
  requestedBy: 120,
});

export class CardSafetyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CardSafetyError';
  }
}

/** Escape Adaptive Card markdown and templating, strip control characters, cap length. */
export function sanitiseCardText(value, maxLength = 120) {
  let s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u2060-\u2064\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\$\{/g, '$ {')
    .replace(/([\\*_[\]()~`>#|!])/g, '\\$1');
  if (s.length > maxLength) s = `${s.slice(0, maxLength - 1).trimEnd()}\u2026`;
  return s;
}

function words(text) {
  return String(text ?? '').toLowerCase().match(/[a-z0-9']+/g) ?? [];
}

/** True when `value` contains any run of `n` consecutive words from `claim`. */
function repeatsWording(value, claim, n = 5) {
  const v = ` ${words(value).join(' ')} `;
  const c = words(claim);
  if (c.length < n) return c.length > 0 && v.includes(` ${c.join(' ')} `) && c.length >= 3;
  for (let i = 0; i + n <= c.length; i++) {
    if (v.includes(` ${c.slice(i, i + n).join(' ')} `)) return true;
  }
  return false;
}

function oneOf(value, allowed, field) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!allowed.includes(v)) {
    throw new CardSafetyError(`${field} must be one of: ${allowed.join(', ')}.`);
  }
  return v;
}

/**
 * @param {object} caseSummary  Only APPROVAL_CARD_FIELDS, plus optional `derivedFrom`: the
 *   findings (from splitForAudience) any field was derived from.
 * @param {{ findings?: object[] }} [options]  All findings for the case, so wording from
 *   non-shareable ones can be detected even if `derivedFrom` was not filled in.
 * @returns {object} Adaptive Card 1.5 JSON
 */
export function buildApprovalCard(caseSummary, { findings = [] } = {}) {
  if (!caseSummary || typeof caseSummary !== 'object') {
    throw new CardSafetyError('A case summary is required.');
  }

  for (const key of Object.keys(caseSummary)) {
    if (key !== 'derivedFrom' && !APPROVAL_CARD_FIELDS.includes(key)) {
      throw new CardSafetyError(`Field "${key}" is not allowed on the approval card.`);
    }
  }

  for (const f of caseSummary.derivedFrom ?? []) {
    if (f?.shareable !== true) {
      throw new CardSafetyError(
        `The card uses content derived from finding ${f?.id ?? '(unknown)'}, which is not shareable.`,
      );
    }
  }

  const textFields = ['caseId', 'supplierName', 'category', 'spendBand', 'requestedBy'];
  for (const f of findings.filter((x) => x?.shareable !== true)) {
    for (const field of textFields) {
      if (caseSummary[field] && repeatsWording(caseSummary[field], f.claim)) {
        throw new CardSafetyError(`Field "${field}" repeats wording from non-shareable finding ${f.id}.`);
      }
    }
  }

  for (const field of ['caseId', 'supplierName', 'requestedBy', 'caseUrl']) {
    if (!String(caseSummary[field] ?? '').trim()) {
      throw new CardSafetyError(`Field "${field}" is required.`);
    }
  }

  let caseUrl;
  try {
    caseUrl = new URL(caseSummary.caseUrl);
  } catch {
    throw new CardSafetyError('caseUrl is not a valid URL.');
  }
  if (caseUrl.protocol !== 'https:') throw new CardSafetyError('caseUrl must be https.');

  const riskTier = oneOf(caseSummary.riskTier ?? 'not assessed', RISK_TIERS, 'riskTier');
  const dd = oneOf(caseSummary.dueDiligenceStatus ?? 'not requested', DUE_DILIGENCE_STATUSES, 'dueDiligenceStatus');
  const t = (field) => sanitiseCardText(caseSummary[field], MAX_LENGTH[field]);
  const caseId = String(caseSummary.caseId).trim().slice(0, MAX_LENGTH.caseId);

  return {
    type: 'AdaptiveCard',
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    version: '1.5',
    body: [
      { type: 'TextBlock', text: 'Supplier onboarding approval', weight: 'Bolder', size: 'Medium', wrap: true },
      { type: 'TextBlock', text: t('supplierName'), size: 'Large', wrap: true },
      {
        type: 'FactSet',
        facts: [
          { title: 'Case', value: sanitiseCardText(caseId, MAX_LENGTH.caseId) },
          { title: 'Category', value: t('category') || 'Not stated' },
          { title: 'Risk tier', value: riskTier },
          { title: 'Spend band', value: t('spendBand') || 'Not stated' },
          { title: 'Requested by', value: t('requestedBy') },
          { title: 'Due diligence', value: dd },
        ],
      },
      {
        type: 'TextBlock',
        text: 'Relationship evidence is in the requester\'s private briefing and the case record. It is not shown on this card.',
        isSubtle: true,
        wrap: true,
        size: 'Small',
      },
      {
        type: 'Input.Text',
        id: 'reason',
        label: 'Reason (optional, recorded on the case)',
        isMultiline: true,
        maxLength: 500,
      },
    ],
    actions: [
      { type: 'Action.Execute', title: 'Approve', verb: VERBS.approve, data: { caseId }, style: 'positive' },
      { type: 'Action.Execute', title: 'Reject', verb: VERBS.reject, data: { caseId }, style: 'destructive' },
      { type: 'Action.OpenUrl', title: 'Open case', url: caseUrl.href },
    ],
  };
}
