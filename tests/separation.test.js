import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkSeparationOfDuties } from '../src/separation.js';

const base = {
  requester: 'category.manager@contoso.com',
  relationshipOwners: ['facilities.lead@contoso.com'],
  approver: 'procurement.approver@contoso.com',
  spendBand: 'medium',
};
const codes = (r) => r.errors.map((e) => e.code).sort();

test('an independent approver in a low or medium band is enough', () => {
  const r = checkSeparationOfDuties(base);
  assert.equal(r.ok, true);
  assert.equal(r.requiredApprovers, 1);
});

test('the requester cannot approve, whatever the casing or whitespace', () => {
  const r = checkSeparationOfDuties({ ...base, approver: '  Category.Manager@Contoso.com ' });
  assert.deepEqual(codes(r), ['approver-is-requester']);
});

test('a relationship owner cannot approve', () => {
  const r = checkSeparationOfDuties({ ...base, approver: 'facilities.lead@contoso.com' });
  assert.deepEqual(codes(r), ['approver-is-relationship-owner']);
});

test('high and strategic bands need two independent approvers', () => {
  assert.deepEqual(codes(checkSeparationOfDuties({ ...base, spendBand: 'high' })), ['second-approver-required']);
  const ok = checkSeparationOfDuties({ ...base, spendBand: 'strategic', approvers: ['finance.approver@contoso.com'] });
  assert.equal(ok.ok, true);
  assert.equal(ok.requiredApprovers, 2);
});

test('a requester cannot make up the second approval', () => {
  const r = checkSeparationOfDuties({ ...base, spendBand: 'high', approvers: ['category.manager@contoso.com'] });
  assert.deepEqual(codes(r), ['approver-is-requester', 'second-approver-required']);
});

test('the same person cannot fill both approvals', () => {
  const r = checkSeparationOfDuties({ ...base, spendBand: 'high', approvers: ['PROCUREMENT.approver@contoso.com'] });
  assert.ok(codes(r).includes('duplicate-approver'));
  assert.ok(codes(r).includes('second-approver-required'));
});

test('an unknown spend band fails closed', () => {
  const r = checkSeparationOfDuties({ ...base, spendBand: 'tiny' });
  assert.ok(codes(r).includes('unknown-spend-band'));
  assert.equal(r.requiredApprovers, 2);
});

test('missing requester or approver is an error', () => {
  assert.deepEqual(codes(checkSeparationOfDuties({ spendBand: 'low' })), ['missing-approver', 'missing-requester']);
});

test('deterministic: same input, same output', () => {
  const input = { ...base, spendBand: 'high', approvers: ['facilities.lead@contoso.com'] };
  assert.deepEqual(checkSeparationOfDuties(input), checkSeparationOfDuties(input));
});

test('a custom delegation-of-authority policy is honoured', () => {
  const policy = { spendBands: ['a', 'b', 'c'], secondApproverFrom: 'b' };
  assert.equal(checkSeparationOfDuties({ ...base, spendBand: 'a' }, policy).ok, true);
  assert.equal(checkSeparationOfDuties({ ...base, spendBand: 'b' }, policy).ok, false);
});
