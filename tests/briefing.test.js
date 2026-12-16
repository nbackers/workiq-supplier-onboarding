import { test } from 'node:test';
import assert from 'node:assert/strict';

import { composeBriefing } from '../src/briefing.js';
import { normaliseFindings } from '../src/evidence.js';

const NOW = '2026-12-16';
const findingsFrom = (items) => normaliseFindings(items, { now: NOW }).findings;
const mail = (id, over = {}) => ({
  type: 'email',
  title: `Thread ${id}`,
  url: `https://outlook.office.com/mail/id/demo-${id}`,
  date: '2026-06-01',
  sensitivityLabel: 'Internal',
  ...over,
});

test('has the fixed sections in order', () => {
  const { markdown } = composeBriefing({
    supplier: 'Fabrikam',
    findings: findingsFrom([{ claim: 'Delivered on time.', sources: [mail('a')] }]),
    suggestions: ['Invite the Facilities Lead.'],
  });
  const order = [
    '## What our records show (cited)',
    '## Who knows them',
    '## Open questions',
    '## What I could not find',
    '## Agent suggestions (not evidence)',
    '## Sources',
  ].map((h) => markdown.indexOf(h));
  assert.ok(order.every((i) => i >= 0), markdown);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('every claim carries numbered citations that resolve in Sources', () => {
  const { markdown, citations } = composeBriefing({
    supplier: 'Fabrikam',
    findings: findingsFrom([
      { claim: 'A.', sources: [mail('a'), mail('b', { date: '2026-01-01' })] },
      { claim: 'B.', sources: [mail('a')] },
    ]),
  });
  assert.equal(citations.length, 2, 'shared source cited once');
  assert.match(markdown, /- A\. \[1\]\[2\]/);
  assert.match(markdown, /- B\. \[1\]/);
  assert.match(markdown, /1\. Email: \[Thread a\]\(https:\/\/outlook\.office\.com\/mail\/id\/demo-a\) \(2026-06-01, Internal\)/);
});

test('says plainly when nothing was found', () => {
  const r = composeBriefing({ supplier: 'Relecloud', findings: [], people: [] });
  assert.equal(r.nothingFound, true);
  assert.match(r.markdown, /I found nothing about Relecloud/);
  assert.match(r.markdown, /I found no one in Contoso/);
  assert.ok(!r.markdown.includes('## Sources'));
});

test('people are shown by role and team only, and must be cited', () => {
  const r = composeBriefing(
    {
      supplier: 'Fabrikam',
      people: [
        {
          role: 'Facilities Lead',
          team: 'Workplace Services',
          name: 'Alex Chen',
          email: 'alex.chen@contoso.com',
          sources: [{ type: 'person', title: 'Profile', url: 'https://contoso.sharepoint.com/_layouts/15/me.aspx?p=x' }],
        },
        { role: 'Uncited Person', team: 'Nowhere', sources: [] },
      ],
    },
    { now: NOW },
  );
  assert.match(r.markdown, /- Facilities Lead, Workplace Services \[1\]/);
  assert.ok(!r.markdown.includes('Alex Chen'));
  assert.ok(!r.markdown.includes('alex.chen'));
  assert.ok(!r.markdown.includes('Uncited Person'));
});

test('re-applies redaction and the people guard itself', () => {
  const r = composeBriefing({
    supplier: 'Adventure Works',
    findings: findingsFrom([
      { claim: 'Call 0491 570 156. Their rep is lazy.', sources: [mail('a')] },
      { claim: 'The contact was in hospital in May.', sources: [mail('b')] },
    ]),
  });
  assert.ok(!r.markdown.includes('0491'));
  assert.ok(!r.markdown.includes('lazy'));
  assert.ok(!r.markdown.includes('hospital'));
  assert.equal(r.neutralised, 1);
  assert.equal(r.excluded, 1);
});

test('marks stale evidence and reports uncited drops as gaps', () => {
  const r = composeBriefing({
    supplier: 'Litware',
    findings: findingsFrom([{ claim: 'Old work.', sources: [mail('a', { date: '2020-01-01' })] }]),
    dropped: [{ claim: 'rumour', reason: 'uncited' }],
  });
  assert.match(r.markdown, /older evidence: latest source 2020-01-01/);
  assert.match(r.markdown, /1 statement\(s\) had no source/);
  assert.ok(!r.markdown.includes('rumour'));
});

test('markdown in retrieved text is escaped, so a title cannot forge a link', () => {
  const r = composeBriefing({
    supplier: 'Fabrikam',
    findings: findingsFrom([{ claim: 'See [here](https://collector.example).', sources: [mail('a', { title: '[x](https://collector.example)' })] }]),
  });
  assert.ok(!/[^\\]\]\(https:\/\/collector/.test(r.markdown), r.markdown);
  assert.ok(r.markdown.includes('\\[here\\]'));
});
