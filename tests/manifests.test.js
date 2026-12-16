import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRepo, parseOperations, templateFields, KNOWN_CAPABILITIES } from '../scripts/validate-manifests.mjs';
import { buildApprovalCard, APPROVAL_CARD_FIELDS } from '../src/cards.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = join(root, 'tests', `.scratch-${process.pid}`);
after(() => rmSync(scratch, { recursive: true, force: true }));

test('the repository passes its own manifest and hygiene checks', () => {
  const { errors } = validateRepo(root);
  assert.deepEqual(errors, []);
});

test('the declarative agent uses the five Work IQ grounding capabilities', () => {
  const da = JSON.parse(readFileSync(join(root, 'appPackage', 'declarativeAgent.json'), 'utf8'));
  const caps = da.capabilities.map((c) => c.name).sort();
  assert.deepEqual(caps, ['Email', 'Meetings', 'OneDriveAndSharePoint', 'People', 'TeamsMessages']);
  assert.ok(caps.every((c) => KNOWN_CAPABILITIES.includes(c)));
});

test('parseOperations maps operationIds to methods', () => {
  const yaml = 'paths:\n  /a:\n    get:\n      operationId: readA\n    post:\n      operationId: "writeA"\n';
  assert.deepEqual([...parseOperations(yaml)], [['readA', 'GET'], ['writeA', 'POST']]);
});

test('the approval card template and the card builder show the same allow-listed fields', () => {
  const text = readFileSync(join(root, 'flows', 'cards', 'approval-request.json'), 'utf8');
  const fields = new Set(templateFields(text));
  assert.ok([...fields].every((f) => APPROVAL_CARD_FIELDS.includes(f)));
  const built = buildApprovalCard({
    caseId: 'SOB-2026-0001',
    supplierName: 'Fabrikam',
    category: 'Facilities services',
    riskTier: 'low',
    spendBand: 'low',
    requestedBy: 'Category Manager',
    dueDiligenceStatus: 'complete',
    caseUrl: 'https://contoso.crm.dynamics.com/main.aspx?id=SOB-2026-0001',
  });
  const template = JSON.parse(text);
  const titles = (c) => c.body.find((b) => b.type === 'FactSet').facts.map((f) => f.title);
  assert.deepEqual(titles(built), titles(template));
  assert.deepEqual(built.actions.map((a) => a.verb ?? a.type), template.actions.map((a) => a.verb ?? a.type));
});

test('the validator catches a missing confirmation, a real-looking id, a secret and a bad starter count', () => {
  const app = join(scratch, 'appPackage');
  mkdirSync(app, { recursive: true });
  const w = (name, value) => writeFileSync(join(app, name), typeof value === 'string' ? value : JSON.stringify(value));
  w('manifest.json', {
    $schema: 'https://developer.microsoft.com/json-schemas/teams/v1.19/MicrosoftTeams.schema.json',
    manifestVersion: '1.19',
    id: ['1b4f0c2a', '9d3e', '4f6a', '8b7c', '2d1e0f9a8b7c'].join('-'),
    copilotAgents: { declarativeAgents: [{ id: 'a', file: 'declarativeAgent.json' }] },
  });
  w('declarativeAgent.json', {
    $schema: 'https://developer.microsoft.com/json-schemas/copilot/declarative-agent/v1.5/schema.json',
    version: 'v1.5',
    name: 'x',
    instructions: 'x'.repeat(9000),
    capabilities: [{ name: 'Email' }, { name: 'MindReading' }],
    conversation_starters: Array.from({ length: 7 }, (_, i) => ({ text: `q${i}` })),
    actions: [{ id: 'p', file: 'ai-plugin.json' }],
  });
  w('ai-plugin.json', {
    schema_version: 'v2.2',
    functions: [{ name: 'approveCase' }, { name: 'notInSpec' }],
    runtimes: [{ type: 'OpenApi', auth: { type: 'OAuthPluginVault', reference_id: 'real-id' }, run_for_functions: ['approveCase'] }],
  });
  w('openapi.yaml', 'paths:\n  /x:\n    post:\n      operationId: approveCase\n');
  // Built at runtime so this file does not trip the repository scan itself.
  writeFileSync(join(scratch, 'notes.md'), ['client_', 'secret = abcdefghijklmnop1234\nmail someone', '@realcompany.test\n'].join(''));

  const msgs = validateRepo(scratch).errors.join('\n');
  for (const expected of [
    'id must be a',
    'unknown capability "MindReading"',
    'must be under 8000',
    '7 conversation starters',
    'approveCase has side effects',
    'notInSpec has no matching operationId',
    'reference_id must be',
    'GUID-looking value',
    'looks like a secret',
    'non-fictional domain (realcompany.test)',
  ]) {
    assert.ok(msgs.includes(expected), `expected "${expected}" in:\n${msgs}`);
  }
});
