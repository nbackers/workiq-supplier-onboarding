import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildApprovalCard, sanitiseCardText, CardSafetyError, VERBS, APPROVAL_CARD_FIELDS } from '../src/cards.js';

const summary = (over = {}) => ({
  caseId: 'SOB-2026-0001',
  supplierName: 'Fabrikam',
  category: 'Facilities services',
  riskTier: 'low',
  spendBand: 'medium',
  requestedBy: 'Category Manager, Facilities Procurement',
  dueDiligenceStatus: 'in progress',
  caseUrl: 'https://contoso.crm.dynamics.com/main.aspx?id=SOB-2026-0001',
  ...over,
});

test('builds an Adaptive Card 1.5 with Approve and Reject Action.Execute verbs', () => {
  const card = buildApprovalCard(summary());
  assert.equal(card.type, 'AdaptiveCard');
  assert.equal(card.version, '1.5');
  const exec = card.actions.filter((a) => a.type === 'Action.Execute');
  assert.deepEqual(exec.map((a) => a.verb), [VERBS.approve, VERBS.reject]);
  assert.ok(exec.every((a) => a.data.caseId === 'SOB-2026-0001'));
  assert.equal(card.actions.find((a) => a.type === 'Action.OpenUrl').url, summary().caseUrl);
});

test('the card shows only allow-listed facts', () => {
  const card = buildApprovalCard(summary());
  const facts = card.body.find((b) => b.type === 'FactSet').facts.map((f) => f.title);
  assert.deepEqual(facts, ['Case', 'Category', 'Risk tier', 'Spend band', 'Requested by', 'Due diligence']);
  assert.ok(APPROVAL_CARD_FIELDS.length <= 8);
});

test('refuses any field that is not on the allow-list', () => {
  for (const extra of ['evidence', 'notes', 'findings', 'relationshipHistory']) {
    assert.throws(() => buildApprovalCard(summary({ [extra]: 'x' })), CardSafetyError, extra);
  }
});

test('refuses content derived from a non-shareable finding', () => {
  const derivedFrom = [{ id: 'F1', shareable: false }];
  assert.throws(() => buildApprovalCard(summary({ derivedFrom })), /not shareable/);
  assert.throws(() => buildApprovalCard(summary({ derivedFrom: [{ id: 'F2' }] })), /not shareable/, 'missing flag fails closed');
  assert.doesNotThrow(() => buildApprovalCard(summary({ derivedFrom: [{ id: 'F3', shareable: true }] })));
});

test('refuses a field that repeats wording from a non-shareable finding', () => {
  const findings = [{ id: 'F1', shareable: false, claim: 'Fabrikam disputed late-delivery penalties on the 2025 contract' }];
  assert.throws(
    () => buildApprovalCard(summary({ category: 'Services: disputed late-delivery penalties on the 2025 contract' }), { findings }),
    /repeats wording/,
  );
  assert.doesNotThrow(() => buildApprovalCard(summary(), { findings }), 'supplier name alone is not leakage');
});

test('refuses a non-https case link and missing required fields', () => {
  assert.throws(() => buildApprovalCard(summary({ caseUrl: 'http://contoso.example/case' })), /https/);
  assert.throws(() => buildApprovalCard(summary({ caseUrl: 'javascript:alert(1)' })), /https/);
  assert.throws(() => buildApprovalCard(summary({ supplierName: '  ' })), /supplierName/);
  assert.throws(() => buildApprovalCard(null), CardSafetyError);
});

test('risk tier and due diligence status must be from fixed lists', () => {
  assert.throws(() => buildApprovalCard(summary({ riskTier: 'fine, trust me' })), /riskTier/);
  assert.throws(() => buildApprovalCard(summary({ dueDiligenceStatus: 'approved by agent' })), /dueDiligenceStatus/);
  assert.equal(buildApprovalCard(summary({ riskTier: 'HIGH' })).body[2].facts[2].value, 'high');
});

test('text is escaped, templating is neutralised and length is capped', () => {
  assert.equal(sanitiseCardText('**bold** [link](x)'), '\\*\\*bold\\*\\* \\[link\\]\\(x\\)');
  assert.ok(!sanitiseCardText('${secret}').includes('${'));
  assert.equal(sanitiseCardText('a\u200Bb\nc'), 'a b c');
  const long = sanitiseCardText('x'.repeat(500), 120);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('\u2026'));
});
