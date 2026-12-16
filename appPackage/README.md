# appPackage

The Microsoft 365 Copilot declarative agent package for the **Supplier Relationship Advisor**.

| File | Purpose |
|---|---|
| `manifest.json` | Microsoft 365 app manifest (schema 1.19). Declares the declarative agent. |
| `declarativeAgent.json` | Declarative agent manifest (schema v1.5): instructions, capabilities, conversation starters, the case API action. |
| `instructions.md` | The agent's instructions, loaded with `$[file('instructions.md')]`. Under 8,000 characters. |
| `ai-plugin.json` | API plugin manifest (schema v2.2) for the Supplier case API. |
| `openapi.yaml` | OpenAPI 3.0 description of the case API: three operations only. |

## Add icons before packaging

This repo contains no binary files. Before you package the app, add two icons here:

- `color.png`: 192 x 192, full colour
- `outline.png`: 32 x 32, white on transparent

Check the current icon requirements in the Microsoft 365 app manifest documentation.

## Placeholders

Every identifier is a `${{NAME}}` placeholder resolved by the Microsoft 365 Agents Toolkit from
`env/.env.<environment>`. Never replace them with real values in source control.

| Placeholder | Where | What |
|---|---|---|
| `TEAMS_APP_ID` | `manifest.json` | Written by the toolkit at provision time |
| `OAUTH_REFERENCE_ID` | `ai-plugin.json` | The OAuth / Entra SSO registration for the case API |
| `OPENAPI_SERVER_URL` | `openapi.yaml` | Base URL of the case API you host |
| `CASE_API_SCOPE` | `openapi.yaml` | Delegated scope exposed by the case API's Entra app registration |
| `AAD_APP_TENANT_ID` | `openapi.yaml` | Your tenant, set in your local env file only |

## Capabilities

The agent uses the `OneDriveAndSharePoint`, `Email`, `TeamsMessages`, `People` and `Meetings`
capabilities. These are how the declarative agent reaches Work IQ grounding. They are unscoped here;
in a real deployment, scope `OneDriveAndSharePoint` to the procurement sites and libraries that
matter, and check which scoping options your schema version supports.

Capability names, schema versions and fields change. **Verify against the current declarative agent
schema and your Agents Toolkit version before packaging.** `npm run validate` checks shape only.

## Licensing

Declarative agents grounded in a user's Microsoft 365 work data require a Microsoft 365 Copilot
licence for that user. Check current licensing for your organisation.
