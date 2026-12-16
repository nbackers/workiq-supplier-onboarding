/**
 * Separation of duties for supplier onboarding approvals.
 *
 * The person asking for a supplier, the people who already have a relationship with that
 * supplier, and the person approving it are kept apart. That rule lives here, in code, so a
 * persuasive request in chat cannot talk an agent into routing an approval to the requester.
 *
 * Deterministic: the same input always gives the same result. Identities are compared
 * case-insensitively after trimming, so use a stable identifier (UPN or Entra object id).
 */

/** Ordered spend bands, lowest first. Replace with your own delegation-of-authority bands. */
export const DEFAULT_POLICY = Object.freeze({
  spendBands: Object.freeze(['low', 'medium', 'high', 'strategic']),
  secondApproverFrom: 'high',
});

const id = (v) => String(v ?? '').trim().toLowerCase();

/**
 * @param {{ requester: string, relationshipOwners?: string[], approver?: string,
 *   approvers?: string[], spendBand: string }} input
 * @param {{ spendBands: string[], secondApproverFrom: string }} [policy]
 * @returns {{ ok: boolean, errors: Array<{ code: string, message: string }>,
 *   requiredApprovers: number }}
 */
export function checkSeparationOfDuties(input, policy = DEFAULT_POLICY) {
  const errors = [];
  const add = (code, message) => errors.push({ code, message });

  const requester = id(input?.requester);
  const owners = new Set((input?.relationshipOwners ?? []).map(id).filter(Boolean));
  const rawApprovers = [
    ...(input?.approver ? [input.approver] : []),
    ...(Array.isArray(input?.approvers) ? input.approvers : []),
  ]
    .map(id)
    .filter(Boolean);
  const approvers = [...new Set(rawApprovers)];

  const bandIndex = policy.spendBands.indexOf(id(input?.spendBand));
  const thresholdIndex = policy.spendBands.indexOf(policy.secondApproverFrom);
  // An unrecognised band cannot be assumed to be low. Fail closed: require two approvers.
  const requiredApprovers = bandIndex === -1 || bandIndex >= thresholdIndex ? 2 : 1;

  if (!requester) add('missing-requester', 'A requester is required.');
  if (approvers.length === 0) add('missing-approver', 'At least one approver is required.');
  if (bandIndex === -1) add('unknown-spend-band', `Spend band "${input?.spendBand ?? ''}" is not recognised.`);
  if (rawApprovers.length !== approvers.length) {
    add('duplicate-approver', 'The same person cannot fill more than one approval.');
  }

  for (const a of approvers) {
    if (requester && a === requester) {
      add('approver-is-requester', 'The requester cannot approve their own request.');
    }
    if (owners.has(a)) {
      add('approver-is-relationship-owner', 'A relationship owner for this supplier cannot approve it.');
    }
  }

  const independent = approvers.filter((a) => a !== requester && !owners.has(a));
  if (approvers.length > 0 && independent.length < requiredApprovers) {
    if (requiredApprovers > 1) {
      add('second-approver-required', `This spend band needs ${requiredApprovers} independent approvers.`);
    }
  }

  return { ok: errors.length === 0, errors, requiredApprovers };
}
