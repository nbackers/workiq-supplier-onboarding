/**
 * The order the guards run in, end to end, for one onboarding request.
 *
 * This is what the case API (or a Copilot Studio flow calling it) does with whatever Work IQ
 * returned. It is a reference for ordering, not a service:
 *
 *   1. fence every retrieved excerpt (prompt injection floor)
 *   2. normalise findings (cited or it didn't happen)
 *   3. split by audience (sensitivity labels decide what may be shared)
 *   4. compose the private briefing (people guard and redaction re-applied)
 *   5. check separation of duties
 *   6. build the approval card from case metadata only
 *
 * The result never contains a decision. The agent prepares; a person approves.
 */

import { fenceUntrusted } from './fence.js';
import { normaliseFindings } from './evidence.js';
import { splitForAudience } from './privacy.js';
import { composeBriefing } from './briefing.js';
import { checkSeparationOfDuties } from './separation.js';
import { buildApprovalCard, CardSafetyError } from './cards.js';

/**
 * @param {object} request  See examples/*.json `input` for the shape.
 * @param {object} [options]  Passed through to normaliseFindings and composeBriefing.
 */
export function prepareOnboarding(request, options = {}) {
  const opts = { now: request.now, ...options };

  const flags = new Set();
  const fencedItems = (request.rawFindings ?? []).map((item) => {
    const itemFlags = new Set();
    const sources = (item.sources ?? []).map((s) => {
      if (typeof s.excerpt !== 'string') return s;
      const r = fenceUntrusted(s.excerpt, { source: s.type });
      r.flags.forEach((f) => (itemFlags.add(f), flags.add(f)));
      return { ...s, excerpt: r.sanitised };
    });
    const claimCheck = fenceUntrusted(item.claim);
    claimCheck.flags.forEach((f) => (itemFlags.add(f), flags.add(f)));
    return { ...item, claim: claimCheck.sanitised, sources, flags: [...itemFlags] };
  });

  const { findings, dropped, rejectedSources } = normaliseFindings(fencedItems, opts);
  const { privateBriefing, shareable } = splitForAudience(findings, opts);

  const briefing = composeBriefing(
    {
      supplier: request.supplier,
      findings: privateBriefing,
      people: request.people,
      openQuestions: request.openQuestions,
      notFound: request.notFound,
      suggestions: request.suggestions,
      dropped,
    },
    opts,
  );

  const separation = checkSeparationOfDuties({
    requester: request.requester,
    relationshipOwners: request.relationshipOwners,
    approver: request.approver,
    approvers: request.approvers,
    spendBand: request.spendBand,
  });

  let card = null;
  let cardError = null;
  if (separation.ok) {
    try {
      card = buildApprovalCard(
        {
          caseId: request.caseId,
          supplierName: request.supplier,
          category: request.category,
          riskTier: request.riskTier,
          spendBand: request.spendBand,
          requestedBy: request.requestedByDisplay,
          dueDiligenceStatus: request.dueDiligenceStatus,
          caseUrl: request.caseUrl,
        },
        { findings: privateBriefing },
      );
    } catch (err) {
      if (!(err instanceof CardSafetyError)) throw err;
      cardError = err.message;
    }
  }

  return {
    briefing,
    findings: privateBriefing,
    shareable,
    dropped,
    rejectedSources,
    flags: [...flags],
    separation,
    card,
    cardError,
    status: !separation.ok ? 'blocked-separation-of-duties' : card ? 'awaiting-approver' : 'blocked-card-safety',
    decision: null,
  };
}
