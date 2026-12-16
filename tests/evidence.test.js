import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normaliseFindings, checkSourceUrl, classifyRecency } from '../src/evidence.js';

const NOW = '2026-12-16';
const src = (over = {}) => ({
  type: 'email',
  title: 'Thread',
  url: 'https://outlook.office.com/mail/id/demo-1',
  date: '2026-06-01',
  sensitivityLabel: 'General',
  ...over,
});

test('a claim with no sources is dropped as uncited', () => {
  const r = normaliseFindings([{ claim: 'They are great', sources: [] }, { claim: 'No sources key' }], { now: NOW });
  assert.equal(r.findings.length, 0);
  assert.deepEqual(r.dropped.map((d) => d.reason), ['uncited', 'uncited']);
  assert.equal(r.dropped[0].claim, 'They are great');
});

test('an empty claim is dropped, not shown', () => {
  const r = normaliseFindings([{ claim: '   ', sources: [src()] }], { now: NOW });
  assert.equal(r.findings.length, 0);
  assert.equal(r.dropped[0].reason, 'empty-claim');
});

test('a claim whose only source is rejected becomes uncited', () => {
  const r = normaliseFindings([{ claim: 'X', sources: [src({ url: 'http://outlook.office.com/mail/id/1' })] }], { now: NOW });
  assert.equal(r.findings.length, 0);
  assert.equal(r.dropped[0].reason, 'uncited');
  assert.equal(r.rejectedSources[0].reason, 'not-https');
});

test('sources off the allow-listed hosts are rejected', () => {
  assert.equal(checkSourceUrl('https://contoso.sharepoint.com/sites/a'), null);
  assert.equal(checkSourceUrl('https://teams.microsoft.com/l/message/1'), null);
  assert.equal(checkSourceUrl('https://evil.example/contoso.sharepoint.com'), 'host-not-allowed');
  assert.equal(checkSourceUrl('https://contoso.sharepoint.com.evil.example/x'), 'host-not-allowed');
  assert.equal(checkSourceUrl('ftp://contoso.sharepoint.com/x'), 'not-https');
  assert.equal(checkSourceUrl('not a url'), 'invalid-url');
  assert.equal(checkSourceUrl('https://user:pw@contoso.sharepoint.com/x'), 'invalid-url');
});

test('the allow-list is configurable', () => {
  const r = normaliseFindings([{ claim: 'X', sources: [src({ url: 'https://intranet.contoso.com/a' })] }], {
    now: NOW,
    allowedHosts: [/^intranet\.contoso\.com$/],
  });
  assert.equal(r.findings.length, 1);
});

test('unknown source types are rejected', () => {
  const r = normaliseFindings([{ claim: 'X', sources: [src({ type: 'rumour' })] }], { now: NOW });
  assert.equal(r.findings.length, 0);
  assert.equal(r.rejectedSources[0].reason, 'unknown-type');
});

test('duplicate sources are collapsed, ignoring fragment and trailing slash', () => {
  const r = normaliseFindings(
    [
      {
        claim: 'X',
        sources: [
          src({ type: 'file', url: 'https://contoso.sharepoint.com/sites/a/doc.docx' }),
          src({ type: 'file', url: 'https://CONTOSO.sharepoint.com/sites/a/doc.docx#p2' }),
          src({ type: 'file', url: 'https://contoso.sharepoint.com/sites/a/doc.docx/' }),
        ],
      },
    ],
    { now: NOW },
  );
  assert.equal(r.findings[0].sources.length, 1);
});

test('sources and findings are sorted newest first, undated last', () => {
  const r = normaliseFindings(
    [
      { claim: 'old', sources: [src({ url: 'https://outlook.office.com/mail/id/a', date: '2024-01-01' })] },
      { claim: 'undated', sources: [src({ url: 'https://outlook.office.com/mail/id/b', date: undefined })] },
      {
        claim: 'new',
        sources: [
          src({ url: 'https://outlook.office.com/mail/id/c', date: '2025-01-01' }),
          src({ url: 'https://outlook.office.com/mail/id/d', date: '2026-11-30' }),
        ],
      },
    ],
    { now: NOW },
  );
  assert.deepEqual(r.findings.map((f) => f.claim), ['new', 'old', 'undated']);
  assert.equal(r.findings[0].sources[0].date, '2026-11-30');
  assert.deepEqual(r.findings.map((f) => f.id), ['F1', 'F2', 'F3']);
});

test('evidence older than 24 months is stale', () => {
  assert.equal(classifyRecency('2024-12-17', { now: new Date(NOW) }), 'current');
  assert.equal(classifyRecency('2024-12-16', { now: new Date(NOW) }), 'stale');
  assert.equal(classifyRecency('2019-05-01', { now: new Date(NOW) }), 'stale');
  assert.equal(classifyRecency(null, { now: new Date(NOW) }), 'undated');
  assert.equal(classifyRecency('not a date', { now: new Date(NOW) }), 'undated');
});

test('the stale threshold is configurable', () => {
  const r = normaliseFindings([{ claim: 'X', sources: [src({ date: '2026-01-01' })] }], { now: NOW, staleAfterMonths: 6 });
  assert.equal(r.findings[0].recency, 'stale');
});

test('non-array input gives an empty result rather than throwing', () => {
  const r = normaliseFindings(undefined);
  assert.deepEqual(r, { findings: [], dropped: [], rejectedSources: [] });
});
