/**
 * Evidence normalisation: "cited or it didn't happen".
 *
 * Work IQ returns answers grounded in a user's mail, meetings, chats, files and people. Whatever
 * shapes those answers into findings (a Copilot Studio flow, a Foundry agent, the case API) passes
 * them through here before anything is shown or stored:
 *
 *   - a claim with no usable source is dropped, and the drop is reported, never hidden
 *   - a source must be https and on an allow-listed Microsoft 365 host
 *   - duplicate sources are collapsed
 *   - sources and findings are sorted newest first
 *   - old evidence is marked stale, so a five-year-old success is not read as current
 *
 * This does not check that a source says what the claim says. It bounds what an uncited or
 * badly cited answer can do.
 */

export const SOURCE_TYPES = Object.freeze(['email', 'meeting', 'chat', 'file', 'person']);

/**
 * Hosts a Work IQ citation is expected to point at. Configurable: pass `allowedHosts` to
 * normaliseFindings. Verify the hosts your tenant actually uses; vanity and sovereign-cloud
 * hosts differ.
 */
export const DEFAULT_ALLOWED_HOSTS = Object.freeze([
  /^[a-z0-9-]+\.sharepoint\.com$/i,
  /^outlook\.office\.com$/i,
  /^outlook\.office365\.com$/i,
  /^outlook\.cloud\.microsoft$/i,
  /^teams\.microsoft\.com$/i,
  /^teams\.cloud\.microsoft$/i,
]);

export const DEFAULT_STALE_AFTER_MONTHS = 24;

/** Check a citation URL. Returns null when acceptable, or the reason it was rejected. */
export function checkSourceUrl(url, allowedHosts = DEFAULT_ALLOWED_HOSTS) {
  let parsed;
  try {
    parsed = new URL(String(url ?? ''));
  } catch {
    return 'invalid-url';
  }
  if (parsed.protocol !== 'https:') return 'not-https';
  if (parsed.username || parsed.password) return 'invalid-url';
  if (!allowedHosts.some((p) => p.test(parsed.hostname))) return 'host-not-allowed';
  return null;
}

function sourceKey(url) {
  const u = new URL(url);
  u.hash = '';
  return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
}

function parseDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function monthsBetween(earlier, later) {
  return (
    (later.getUTCFullYear() - earlier.getUTCFullYear()) * 12 +
    (later.getUTCMonth() - earlier.getUTCMonth()) -
    (later.getUTCDate() < earlier.getUTCDate() ? 1 : 0)
  );
}

/**
 * Classify how current a date is.
 * @returns {'current'|'stale'|'undated'}
 */
export function classifyRecency(date, { now = new Date(), staleAfterMonths = DEFAULT_STALE_AFTER_MONTHS } = {}) {
  const d = date instanceof Date ? date : parseDate(date);
  if (!d) return 'undated';
  return monthsBetween(d, new Date(now)) >= staleAfterMonths ? 'stale' : 'current';
}

function byDateDesc(a, b) {
  if (a.date === b.date) return 0;
  if (!a.date) return 1;
  if (!b.date) return -1;
  return a.date < b.date ? 1 : -1;
}

/**
 * Normalise raw findings.
 *
 * @param {Array<{claim: string, sources?: Array<{type: string, title?: string, url: string,
 *   date?: string, sensitivityLabel?: string, excerpt?: string}>}>} rawItems
 * @param {{ now?: Date|string, staleAfterMonths?: number, allowedHosts?: RegExp[] }} [options]
 * @returns {{ findings: object[], dropped: object[], rejectedSources: object[] }}
 */
export function normaliseFindings(rawItems, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const staleAfterMonths = options.staleAfterMonths ?? DEFAULT_STALE_AFTER_MONTHS;
  const allowedHosts = options.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;

  const findings = [];
  const dropped = [];
  const rejectedSources = [];

  for (const item of Array.isArray(rawItems) ? rawItems : []) {
    const claim = typeof item?.claim === 'string' ? item.claim.trim().replace(/\s+/g, ' ') : '';
    if (!claim) {
      dropped.push({ claim: '', reason: 'empty-claim' });
      continue;
    }

    const seen = new Set();
    const sources = [];
    for (const s of Array.isArray(item.sources) ? item.sources : []) {
      const type = String(s?.type ?? '').toLowerCase();
      if (!SOURCE_TYPES.includes(type)) {
        rejectedSources.push({ claim, url: s?.url, reason: 'unknown-type' });
        continue;
      }
      const reason = checkSourceUrl(s.url, allowedHosts);
      if (reason) {
        rejectedSources.push({ claim, url: s.url, reason });
        continue;
      }
      const key = sourceKey(s.url);
      if (seen.has(key)) continue;
      seen.add(key);
      const date = parseDate(s.date);
      sources.push({
        type,
        title: String(s.title ?? '').trim() || '(untitled)',
        url: s.url,
        date: date ? date.toISOString().slice(0, 10) : null,
        sensitivityLabel: s.sensitivityLabel ? String(s.sensitivityLabel).trim() : null,
        ...(typeof s.excerpt === 'string' ? { excerpt: s.excerpt } : {}),
      });
    }

    if (sources.length === 0) {
      dropped.push({ claim, reason: 'uncited' });
      continue;
    }

    sources.sort(byDateDesc);
    const latestDate = sources[0].date;
    findings.push({
      ...(item.kind ? { kind: String(item.kind) } : {}),
      ...(Array.isArray(item.flags) && item.flags.length ? { flags: item.flags.map(String) } : {}),
      claim,
      sources,
      latestDate,
      recency: classifyRecency(latestDate, { now, staleAfterMonths }),
    });
  }

  findings.sort((a, b) => byDateDesc({ date: a.latestDate }, { date: b.latestDate }));
  findings.forEach((f, i) => (f.id = `F${i + 1}`));
  return { findings, dropped, rejectedSources };
}
