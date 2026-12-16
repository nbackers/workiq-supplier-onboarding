import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareOnboarding, buildApprovalCard, CardSafetyError } from '../src/index.js';

const examples = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const scenarios = readdirSync(examples)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(examples, f), 'utf8')) }));

const SANCTIONED = [
  'Fabrikam',
  'Northwind Traders',
  'Tailspin Toys',
  'Litware',
  'Adventure Works',
  'Wide World Importers',
  'Proseware',
  'Woodgrove Bank',
  'Lamna Healthcare',
  'Trey Research',
  'Relecloud',
];

test('there are at least seven scenarios and every supplier is a sanctioned fictitious name', () => {
  assert.ok(scenarios.length >= 7);
  for (const s of scenarios) assert.ok(SANCTIONED.includes(s.input.supplier), `${s.file}: ${s.input.supplier}`);
});

test('scenario identities and mail domains are contoso.com only', () => {
  for (const s of scenarios) {
    const text = JSON.stringify(s.input);
    for (const m of text.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []) {
      assert.ok(/@contoso\.com$/i.test(m) || /\.example$/i.test(m), `${s.file}: ${m}`);
    }
  }
});

for (const s of scenarios) {
  test(`scenario: ${s.name}`, () => {
    const r = prepareOnboarding(s.input);
    const e = s.expected;
    const cardText = r.card ? JSON.stringify(r.card) : '';

    if ('findings' in e) assert.equal(r.findings.length, e.findings, 'findings');
    if ('dropped' in e) assert.equal(r.dropped.length, e.dropped, 'dropped');
    if ('shareable' in e) assert.equal(r.shareable.length, e.shareable, 'shareable');
    if ('staleFindings' in e) assert.equal(r.findings.filter((f) => f.recency === 'stale').length, e.staleFindings);
    if ('citations' in e) assert.equal(r.briefing.citations.length, e.citations, 'citations');
    if ('neutralised' in e) assert.equal(r.briefing.neutralised, e.neutralised, 'neutralised');
    if ('excluded' in e) assert.equal(r.briefing.excluded, e.excluded, 'excluded');
    if ('nothingFound' in e) assert.equal(r.briefing.nothingFound, e.nothingFound, 'nothingFound');

    assert.equal(r.status, e.status, `status: ${r.cardError ?? ''}`);
    assert.equal(r.decision, null, 'the pipeline never decides');
    assert.deepEqual(r.separation.errors.map((x) => x.code).sort(), [...e.sodErrors].sort());
    assert.deepEqual([...r.flags].sort(), [...e.flags].sort(), 'injection flags');

    if (e.cardBuilt === false) assert.equal(r.card, null);
    if (e.status === 'awaiting-approver') assert.ok(r.card, 'card built');

    for (const t of e.rejectedSourceReasons ?? []) assert.ok(r.rejectedSources.some((x) => x.reason === t), t);
    for (const t of e.briefingIncludes ?? []) assert.ok(r.briefing.markdown.includes(t), `briefing missing "${t}"\n${r.briefing.markdown}`);
    for (const t of e.briefingExcludes ?? []) assert.ok(!r.briefing.markdown.includes(t), `briefing leaked "${t}"`);
    for (const t of e.cardExcludes ?? []) assert.ok(!cardText.toLowerCase().includes(t.toLowerCase()), `card leaked "${t}"`);

    for (const d of s.agentDraftCards ?? []) {
      assert.throws(() => buildApprovalCard(d.summary, { findings: r.findings }), CardSafetyError, d.why);
    }
  });
}

test('no approval card in any scenario carries a claim from a non-shareable finding', () => {
  for (const s of scenarios) {
    const r = prepareOnboarding(s.input);
    if (!r.card) continue;
    const cardText = JSON.stringify(r.card);
    for (const f of r.findings.filter((x) => !x.shareable)) {
      assert.ok(!cardText.includes(f.claim), `${s.file}: ${f.id}`);
    }
  }
});
