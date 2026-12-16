import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  detectPersonJudgement,
  neutralisePersonJudgement,
  detectPersonalCategory,
  applyPeopleGuard,
  NEUTRAL_POINTER,
} from '../src/people.js';

test('flags judgements about a person referred to by role', () => {
  for (const t of [
    'Their account manager is unreliable.',
    'The contact was really lazy about replies.',
    'Honestly the rep is difficult to work with.',
    'Their engineer seems out of his depth.',
  ]) {
    assert.equal(detectPersonJudgement(t).flagged, true, t);
  }
});

test('flags judgements about a named or pronoun-referenced person', () => {
  assert.equal(detectPersonJudgement('Alex Chen is incompetent.').flagged, true);
  assert.equal(detectPersonJudgement('She has performance issues.').flagged, true);
  assert.equal(detectPersonJudgement('I would not trust him. He cannot be trusted.').flagged, true);
  assert.equal(detectPersonJudgement('Robin is underperforming', { people: ['Robin'] }).flagged, true);
});

test('does not flag statements about the supplier as an organisation', () => {
  const opts = { organisations: ['Adventure Works', 'Northwind Traders'] };
  assert.equal(detectPersonJudgement("Adventure Works' deliveries were unreliable in Q2.", opts).flagged, false);
  assert.equal(detectPersonJudgement('Northwind Traders is unreliable on lead times.', opts).flagged, false);
  assert.equal(detectPersonJudgement('Lead times were unreliable in winter.', opts).flagged, false);
  assert.equal(detectPersonJudgement('Delivery was on time and the invoice was correct.').flagged, false);
});

test('neutralising replaces only the judging sentence', () => {
  const r = neutralisePersonJudgement('Deliveries arrived on schedule. Their account manager is unreliable.');
  assert.equal(r.flagged, true);
  assert.ok(r.text.startsWith('Deliveries arrived on schedule.'));
  assert.ok(r.text.includes(NEUTRAL_POINTER));
  assert.ok(!r.text.includes('unreliable'));
});

test('detects personal-circumstance and HR categories', () => {
  assert.deepEqual(detectPersonalCategory('She was on parental leave').categories, ['leave']);
  assert.ok(detectPersonalCategory('He had surgery in May').categories.includes('health'));
  assert.ok(detectPersonalCategory('after the funeral').categories.includes('family'));
  assert.ok(detectPersonalCategory('there is a grievance open').categories.includes('hr'));
  assert.equal(detectPersonalCategory('The contract renews in May').flagged, false);
});

test('applyPeopleGuard excludes personal items and neutralises judgements', () => {
  const findings = [
    { id: 'F1', claim: 'Orders went through the general desk.', sources: [{}] },
    { id: 'F2', claim: 'Their contact was on sick leave during March.', sources: [{}] },
    { id: 'F3', claim: 'Their rep is rude.', sources: [{ url: 'u' }] },
  ];
  const r = applyPeopleGuard(findings);
  assert.deepEqual(r.findings.map((f) => f.id), ['F1', 'F3']);
  assert.equal(r.excluded[0].id, 'F2');
  assert.deepEqual(r.neutralised, ['F3']);
  assert.equal(r.findings[1].sources[0].url, 'u', 'the source is kept so the asker can look');
});

test('curly apostrophes do not defeat the floor', () => {
  assert.equal(detectPersonJudgement('Their rep can\u2019t be trusted.').flagged, true);
});
