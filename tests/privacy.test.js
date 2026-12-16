import { test } from 'node:test';
import assert from 'node:assert/strict';

import { redactPersonalData, isShareable, labelRank, splitForAudience, LABEL_RANKS } from '../src/privacy.js';

test('label ordering: Public < General < Internal < Confidential < Highly Confidential', () => {
  const ranks = ['Public', 'General', 'Internal', 'Confidential', 'Highly Confidential'].map(labelRank);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.equal(new Set(ranks).size, 5);
});

test('sub-labels take their parent rank', () => {
  assert.equal(labelRank('Highly Confidential\\Legal'), LABEL_RANKS['highly confidential']);
  assert.equal(labelRank('Confidential/Finance'), LABEL_RANKS.confidential);
  assert.equal(labelRank('General - Anyone'), LABEL_RANKS.general);
  assert.equal(labelRank('  general  '), LABEL_RANKS.general);
});

test('unlabelled is treated as Confidential and unknown labels as most restrictive', () => {
  assert.equal(labelRank(undefined), LABEL_RANKS.confidential);
  assert.equal(labelRank(''), LABEL_RANKS.confidential);
  assert.equal(labelRank('Project Bluebird'), LABEL_RANKS['highly confidential']);
});

test('shared audience allows only Public and General by default', () => {
  assert.equal(isShareable({ sensitivityLabel: 'Public' }, 'shared'), true);
  assert.equal(isShareable({ sensitivityLabel: 'General' }, 'shared'), true);
  assert.equal(isShareable({ sensitivityLabel: 'Internal' }, 'shared'), false);
  assert.equal(isShareable({ sensitivityLabel: 'Confidential' }, 'shared'), false);
  assert.equal(isShareable({ sensitivityLabel: 'Highly Confidential' }, 'shared'), false);
  assert.equal(isShareable({}, 'shared'), false, 'unlabelled fails closed');
});

test('private audience is always allowed; unknown audiences never are', () => {
  assert.equal(isShareable({ sensitivityLabel: 'Highly Confidential' }, 'private'), true);
  assert.equal(isShareable({ sensitivityLabel: 'Public' }, 'everyone'), false);
  assert.equal(isShareable({ sensitivityLabel: 'Public' }, undefined), false);
});

test('the shared ceiling can be raised to Internal deliberately', () => {
  assert.equal(isShareable({ sensitivityLabel: 'Internal' }, 'shared', { sharedMaxRank: LABEL_RANKS.internal }), true);
});

test('a finding is shareable only if every source is', () => {
  const findings = [
    { id: 'F1', claim: 'a', sources: [{ sensitivityLabel: 'General' }, { sensitivityLabel: 'Public' }] },
    { id: 'F2', claim: 'b', sources: [{ sensitivityLabel: 'General' }, { sensitivityLabel: 'Confidential' }] },
    { id: 'F3', claim: 'c', sources: [] },
  ];
  const { privateBriefing, shareable } = splitForAudience(findings);
  assert.equal(privateBriefing.length, 3);
  assert.deepEqual(shareable.map((f) => f.id), ['F1']);
  assert.equal(privateBriefing[1].effectiveLabel, 'Confidential');
  assert.equal(findings[0].shareable, undefined, 'input not mutated');
});

test('redacts phone numbers in common formats', () => {
  for (const phone of ['0491 570 156', '+61 2 5550 1234', '(02) 5550 1234', '+61 491 570 156']) {
    const r = redactPersonalData(`Call ${phone} today`);
    assert.ok(!r.text.includes(phone), `${phone} -> ${r.text}`);
    assert.ok(r.redactions.includes('phone'));
  }
});

test('keeps dates and short numbers', () => {
  const text = 'Meeting on 2026-03-14, 16/12/2026, PO 4471, 3 sites, 12 500 units';
  assert.equal(redactPersonalData(text).text, text);
});

test('redacts personal and external email addresses but keeps contoso.com', () => {
  const r = redactPersonalData('Mail sam@example.net, orders@fabrikam.example or buyer@contoso.com or a@eu.contoso.com');
  assert.ok(!r.text.includes('sam@example.net'));
  assert.ok(!r.text.includes('orders@fabrikam.example'));
  assert.ok(r.text.includes('buyer@contoso.com'));
  assert.ok(r.text.includes('a@eu.contoso.com'));
  assert.equal(r.redactions.filter((x) => x === 'email').length, 2);
});

test('redacts bank, card and tax file number-like values', () => {
  const r = redactPersonalData(
    'BSB 062-000, account no. 12345678, card 4111 1111 1111 1111, TFN 123 456 782, IBAN GB82 WEST 1234 5698 7654 32',
  );
  for (const s of ['062-000', '12345678', '4111 1111 1111 1111', '123 456 782', 'GB82 WEST']) {
    assert.ok(!r.text.includes(s), `${s} survived: ${r.text}`);
  }
  assert.ok(r.redactions.includes('bank details'));
  assert.ok(r.redactions.includes('card number'));
  assert.ok(r.redactions.includes('tax number'));
});

test('redaction reports types, never the values removed', () => {
  const r = redactPersonalData('Call 0491 570 156');
  assert.ok(!JSON.stringify(r.redactions).includes('0491'));
});
