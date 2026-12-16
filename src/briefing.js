/**
 * Briefing composer.
 *
 * Turns normalised, guarded findings into the requester's private pre-onboarding briefing.
 * The structure is fixed so a reader always knows what kind of statement they are looking at:
 *
 *   What our records show (cited)  - evidence, every line with numbered citations
 *   Who knows them                 - role and team only, cited; no names, contact details or opinions
 *   Open questions                 - things to raise on the call
 *   What I could not find          - gaps, and what was left out and why
 *   Agent suggestions (not evidence) - clearly the agent's, never mixed with evidence
 *   Sources                        - the numbered citation list
 *
 * The composer re-applies the people guard and personal-data redaction itself. It does not
 * trust that whoever called it already did.
 */

import { normaliseFindings } from './evidence.js';
import { redactPersonalData } from './privacy.js';
import { applyPeopleGuard } from './people.js';

const TYPE_LABEL = { email: 'Email', meeting: 'Meeting', chat: 'Teams chat', file: 'File', person: 'People' };

function md(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/([\\`*_[\]<>|])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function clean(text, options) {
  return redactPersonalData(text, options).text;
}

/**
 * @param {{ supplier: string, findings?: object[], people?: Array<{ role: string, team: string,
 *   sources: object[] }>, openQuestions?: string[], notFound?: string[], suggestions?: string[],
 *   dropped?: object[] }} input
 * @param {{ now?: Date|string, allowedHosts?: RegExp[], internalDomains?: string[],
 *   peopleNames?: string[] }} [options]
 * @returns {{ markdown: string, citations: object[], nothingFound: boolean,
 *   neutralised: number, excluded: number }}
 */
export function composeBriefing(input, options = {}) {
  const supplier = md(input?.supplier || 'this supplier');
  const guarded = applyPeopleGuard(input?.findings ?? [], {
    people: options.peopleNames ?? [],
    organisations: [input?.supplier].filter(Boolean),
  });

  const { findings: people } = normaliseFindings(
    (input?.people ?? []).map((p) => ({ claim: `${p.role ?? ''}, ${p.team ?? ''}`, sources: p.sources })),
    options,
  );

  const citations = [];
  const index = new Map();
  const cite = (sources) =>
    sources
      .map((s) => {
        if (!index.has(s.url)) {
          citations.push(s);
          index.set(s.url, citations.length);
        }
        return `[${index.get(s.url)}]`;
      })
      .join('');

  const lines = [];
  lines.push(`# Briefing: ${supplier}`, '');
  lines.push(
    '_Private to you. Built from Microsoft 365 content you can already open, via Work IQ. ' +
      'Every statement of fact is cited. Suggestions are marked as the agent\'s. Check the sources before you rely on any of it._',
    '',
  );

  lines.push('## What our records show (cited)', '');
  if (guarded.findings.length === 0) {
    lines.push(`I found nothing about ${supplier} in the mail, meetings, chats and files you can access.`);
  } else {
    for (const f of guarded.findings) {
      let line = `- ${md(clean(f.claim, options))} ${cite(f.sources)}`;
      if (f.recency === 'stale') line += ` _(older evidence: latest source ${f.latestDate})_`;
      if (f.recency === 'undated') line += ' _(undated source)_';
      if (f.flags?.length) line += ' _(a source contained instruction-like text; it was treated as data and not followed)_';
      lines.push(line);
    }
  }
  lines.push('');

  lines.push('## Who knows them', '');
  if (people.length === 0) {
    lines.push(`I found no one in Contoso with a recorded connection to ${supplier} in what you can access.`);
  } else {
    for (const p of people) lines.push(`- ${md(clean(p.claim, options))} ${cite(p.sources)}`);
  }
  lines.push('');

  lines.push('## Open questions', '');
  const questions = (input?.openQuestions ?? []).map((q) => md(clean(q, options))).filter(Boolean);
  lines.push(...(questions.length ? questions.map((q) => `- ${q}`) : ['- None raised in the sources I found.']));
  lines.push('');

  lines.push('## What I could not find', '');
  const gaps = (input?.notFound ?? []).map((g) => `- ${md(clean(g, options))}`);
  const uncited = (input?.dropped ?? []).filter((d) => d.reason === 'uncited').length;
  if (uncited) gaps.push(`- ${uncited} statement(s) had no source I could cite, so I left them out.`);
  if (guarded.excluded.length) {
    gaps.push(`- ${guarded.excluded.length} item(s) concerned someone's personal circumstances, so I left them out.`);
  }
  lines.push(...(gaps.length ? gaps : ['- Nothing specific.']));
  lines.push('');

  const suggestions = (input?.suggestions ?? []).map((s) => md(clean(s, options))).filter(Boolean);
  if (suggestions.length) {
    lines.push('## Agent suggestions (not evidence)', '');
    lines.push(...suggestions.map((s) => `- ${s}`), '');
  }

  if (citations.length) {
    lines.push('## Sources', '');
    citations.forEach((s, i) => {
      const meta = [s.date ?? 'undated', s.sensitivityLabel ?? 'Unlabelled'].join(', ');
      lines.push(`${i + 1}. ${TYPE_LABEL[s.type] ?? 'Source'}: [${md(clean(s.title, options))}](${s.url}) (${meta})`);
    });
    lines.push('');
  }

  return {
    markdown: lines.join('\n'),
    citations,
    nothingFound: guarded.findings.length === 0 && people.length === 0,
    neutralised: guarded.neutralised.length,
    excluded: guarded.excluded.length,
  };
}
