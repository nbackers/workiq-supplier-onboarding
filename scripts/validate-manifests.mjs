#!/usr/bin/env node
/**
 * Zero-dependency checks for the app package, card templates and repository hygiene.
 *
 * These check shape and consistency only. They do not validate against the published JSON
 * schemas, do not package the app, and do not prove anything works in a tenant.
 *
 *   - every JSON file parses
 *   - manifest and declarative agent use the expected schema versions and placeholder ids
 *   - declarative agent capabilities are from the known list, with no duplicates
 *   - the instructions file exists and is under 8,000 characters
 *   - at most 6 conversation starters
 *   - every plugin function maps to an operationId in openapi.yaml, and the reverse
 *   - side-effecting operations (POST/PUT/PATCH/DELETE) have an Adaptive Card confirmation
 *   - the approval card template only uses allow-listed fields and the known verbs
 *   - no GUID-looking ids, secrets, or email addresses outside contoso.com / reserved domains
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { APPROVAL_CARD_FIELDS, VERBS } from '../src/cards.js';

export const KNOWN_CAPABILITIES = Object.freeze([
  'WebSearch',
  'OneDriveAndSharePoint',
  'GraphConnectors',
  'GraphicArt',
  'CodeInterpreter',
  'Dataverse',
  'TeamsMessages',
  'Email',
  'People',
  'Meetings',
  'ScenarioModels',
  'EmbeddedKnowledge',
]);

export const MAX_INSTRUCTIONS = 8000;
export const MAX_STARTERS = 6;

const PLACEHOLDER = /^\$\{\{[A-Z0-9_]+\}\}$/;
const GUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /AccountKey=[A-Za-z0-9+/=]{20,}/,
  /\b(?:client_?secret|password|api[_-]?key)\s*[:=]\s*["']?(?!\$\{\{)[A-Za-z0-9._~+/=-]{12,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /[?&]sig=[A-Za-z0-9%]{20,}/,
];
const EMAIL = /\b[A-Z0-9._%+-]+@((?:[A-Z0-9-]+\.)+[A-Z]{2,})\b/gi;
const ALLOWED_EMAIL_DOMAIN =
  /(?:^|\.)contoso\.com$|^contoso(?:-my)?\.sharepoint\.com$|\.example$|^example\.(?:com|net|org)$|\.invalid$|^users\.noreply\.github\.com$/i;
const TEXT_EXT = new Set(['.js', '.mjs', '.json', '.md', '.yml', '.yaml', '.sample', '.txt', '']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'build']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name) && !name.startsWith('.scratch-')) walk(p, out);
    } else {
      out.push(p);
    }
  }
  return out;
}

/** Map operationId -> HTTP method from a simple line scan of an OpenAPI YAML file. */
export function parseOperations(yaml) {
  const ops = new Map();
  let method = null;
  for (const line of yaml.split(/\r?\n/)) {
    const m = line.match(/^\s{4}(get|put|post|patch|delete|head|options):\s*$/i);
    if (m) {
      method = m[1].toUpperCase();
      continue;
    }
    const o = line.match(/^\s+operationId:\s*['"]?([A-Za-z0-9_]+)['"]?\s*$/);
    if (o && method) ops.set(o[1], method);
  }
  return ops;
}

/** Collect ${...} template expressions from a card template. */
export function templateFields(text) {
  return [...text.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1].trim());
}

export function validateRepo(root) {
  const errors = [];
  const checks = [];
  const fail = (msg) => errors.push(msg);
  const pass = (msg) => checks.push(msg);
  const read = (...p) => readFileSync(join(root, ...p), 'utf8');
  const json = (...p) => {
    try {
      return JSON.parse(read(...p));
    } catch (e) {
      fail(`${p.join('/')}: does not parse (${e.message})`);
      return null;
    }
  };

  const files = walk(root);
  const self = resolve(fileURLToPath(import.meta.url));

  // 1. JSON parses
  let jsonCount = 0;
  for (const f of files.filter((x) => extname(x) === '.json')) {
    jsonCount++;
    try {
      JSON.parse(readFileSync(f, 'utf8'));
    } catch (e) {
      fail(`${relative(root, f)}: does not parse (${e.message})`);
    }
  }
  pass(`${jsonCount} JSON files parse`);

  // 2. App manifest
  const manifest = json('appPackage', 'manifest.json');
  if (manifest) {
    if (!/\/teams\/v1\.19\/MicrosoftTeams\.schema\.json$/.test(manifest.$schema ?? '')) fail('manifest.json: expected schema v1.19');
    if (manifest.manifestVersion !== '1.19') fail('manifest.json: manifestVersion must be "1.19"');
    if (!PLACEHOLDER.test(manifest.id ?? '')) fail('manifest.json: id must be a ${{...}} placeholder');
    const agents = manifest.copilotAgents?.declarativeAgents ?? [];
    if (agents.length !== 1) fail('manifest.json: expected exactly one declarative agent');
    for (const a of agents) {
      if (!existsSync(join(root, 'appPackage', a.file))) fail(`manifest.json: ${a.file} not found`);
    }
    for (const icon of Object.values(manifest.icons ?? {})) {
      if (!existsSync(join(root, 'appPackage', icon))) checks.push(`note: icon ${icon} not present (add before packaging)`);
    }
    pass('manifest.json shape');
  }

  // 3. Declarative agent
  const da = json('appPackage', 'declarativeAgent.json');
  if (da) {
    if (!/\/declarative-agent\/v1\.5\/schema\.json$/.test(da.$schema ?? '')) fail('declarativeAgent.json: expected schema v1.5');
    if (da.version !== 'v1.5') fail('declarativeAgent.json: version must be "v1.5"');
    if (!da.name) fail('declarativeAgent.json: name is required');
    const caps = (da.capabilities ?? []).map((c) => c.name);
    for (const c of caps) if (!KNOWN_CAPABILITIES.includes(c)) fail(`declarativeAgent.json: unknown capability "${c}"`);
    if (new Set(caps).size !== caps.length) fail('declarativeAgent.json: duplicate capability');
    const fileRef = String(da.instructions ?? '').match(/^\$\[file\('([^']+)'\)\]$/);
    const instructions = fileRef
      ? existsSync(join(root, 'appPackage', fileRef[1]))
        ? read('appPackage', fileRef[1])
        : (fail(`declarativeAgent.json: instructions file ${fileRef[1]} not found`), '')
      : String(da.instructions ?? '');
    if (!instructions.trim()) fail('declarativeAgent.json: instructions are empty');
    if (instructions.length >= MAX_INSTRUCTIONS) {
      fail(`instructions: ${instructions.length} characters, must be under ${MAX_INSTRUCTIONS}`);
    }
    const starters = da.conversation_starters ?? [];
    if (starters.length > MAX_STARTERS) fail(`declarativeAgent.json: ${starters.length} conversation starters, max ${MAX_STARTERS}`);
    for (const a of da.actions ?? []) {
      if (!existsSync(join(root, 'appPackage', a.file))) fail(`declarativeAgent.json: action file ${a.file} not found`);
    }
    pass(`declarative agent: ${caps.length} capabilities, ${starters.length} starters, instructions ${instructions.length} chars`);
  }

  // 4. Plugin vs OpenAPI
  const plugin = json('appPackage', 'ai-plugin.json');
  if (plugin && existsSync(join(root, 'appPackage', 'openapi.yaml'))) {
    const ops = parseOperations(read('appPackage', 'openapi.yaml'));
    if (plugin.schema_version !== 'v2.2') fail('ai-plugin.json: schema_version must be "v2.2"');
    const fnNames = (plugin.functions ?? []).map((f) => f.name);
    for (const f of plugin.functions ?? []) {
      if (!ops.has(f.name)) {
        fail(`ai-plugin.json: function ${f.name} has no matching operationId in openapi.yaml`);
        continue;
      }
      const sideEffect = !['GET', 'HEAD', 'OPTIONS'].includes(ops.get(f.name));
      if (sideEffect && f.capabilities?.confirmation?.type !== 'AdaptiveCard') {
        fail(`ai-plugin.json: ${f.name} has side effects (${ops.get(f.name)}) but no AdaptiveCard confirmation`);
      }
    }
    for (const op of ops.keys()) if (!fnNames.includes(op)) fail(`openapi.yaml: ${op} is not exposed as a plugin function`);
    for (const rt of plugin.runtimes ?? []) {
      for (const n of rt.run_for_functions ?? []) if (!fnNames.includes(n)) fail(`ai-plugin.json: runtime lists unknown function ${n}`);
      if (rt.auth?.type && rt.auth.type !== 'None' && !PLACEHOLDER.test(rt.auth.reference_id ?? '')) {
        fail('ai-plugin.json: auth reference_id must be a ${{...}} placeholder');
      }
    }
    pass(`plugin: ${fnNames.length} functions map to ${ops.size} operations`);
  }

  // 5. Approval card template
  if (existsSync(join(root, 'flows', 'cards', 'approval-request.json'))) {
    const text = read('flows', 'cards', 'approval-request.json');
    const card = json('flows', 'cards', 'approval-request.json');
    for (const field of templateFields(text)) {
      if (!APPROVAL_CARD_FIELDS.includes(field)) fail(`approval-request.json: template field "${field}" is not allow-listed`);
    }
    if (card) {
      if (card.version !== '1.5') fail('approval-request.json: version must be "1.5"');
      const verbs = (card.actions ?? []).filter((a) => a.type === 'Action.Execute').map((a) => a.verb);
      if (verbs.join() !== [VERBS.approve, VERBS.reject].join()) fail('approval-request.json: expected approve and reject verbs');
    }
    pass('approval card template uses allow-listed fields only');
  }

  // 6. Hygiene: GUIDs, secrets, email domains
  let scanned = 0;
  for (const f of files) {
    if (resolve(f) === self || !TEXT_EXT.has(extname(f))) continue;
    const rel = relative(root, f);
    if (rel === 'LICENSE') continue;
    const text = readFileSync(f, 'utf8');
    scanned++;
    for (const g of text.match(GUID) ?? []) {
      if (!/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(g)) fail(`${rel}: GUID-looking value ${g.slice(0, 8)}... (use a \${{...}} placeholder)`);
    }
    for (const p of SECRET_PATTERNS) if (p.test(text)) fail(`${rel}: looks like a secret (${p.source.slice(0, 30)}...)`);
    for (const m of text.matchAll(EMAIL)) {
      if (!ALLOWED_EMAIL_DOMAIN.test(m[1])) fail(`${rel}: email address on a non-fictional domain (${m[1]})`);
    }
  }
  pass(`${scanned} text files scanned for ids, secrets and email domains`);

  return { errors, checks };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { errors, checks } = validateRepo(root);
  for (const c of checks) console.log(`ok  ${c}`);
  for (const e of errors) console.error(`ERR ${e}`);
  if (errors.length) {
    console.error(`\n${errors.length} problem(s).`);
    process.exit(1);
  }
  console.log('\nAll manifest and hygiene checks passed. Shape only: not a tenant test.');
}
