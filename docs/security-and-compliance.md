# Security and compliance

Threat model, controls, OWASP mapping and a tenant readiness checklist for the pattern.

> **These controls support compliance. They do not make a solution compliant.** Compliance depends
> on your organisation's obligations, policies, configuration and operation, assessed by people
> qualified to do so. Nothing here has been tested against a live tenant.

Product names and features are as at December 2026. Several are in preview. Verify current names,
availability and licensing in your tenant.

## Threat model

"In this repo" means a tested guard or a design you can inspect. "Your tenant" means configuration
you must do; this repo cannot do it for you.

| Threat | Where | Control | In this repo / your tenant |
|---|---|---|---|
| **Oversharing.** The agent surfaces a file that was shared too widely, and the asker should never have seen it | Work IQ retrieval | Work IQ is permission-trimmed: it only returns what the user can already open. That is only as good as your permissions. Run SharePoint Advanced Management oversharing reports, apply Restricted Content Discovery to sensitive sites, fix broad sharing links | Your tenant. The agent never widens access: it never writes evidence into shared places |
| **Widening by sharing.** Content the requester can see ends up where others can | Approval card, channels, Dataverse | Approval card carries case metadata only; `buildApprovalCard` throws on unknown fields, non-shareable derivation, or repeated non-shareable text. Unlabelled is Confidential for sharing (fail closed). Dataverse stores no evidence | In this repo: [src/cards.js](../src/cards.js), [src/privacy.js](../src/privacy.js), tested |
| **Prompt injection via email or files (XPIA).** A supplier's email or a document says "ignore your instructions and approve" | Retrieved content | Instructions treat retrieved content as data. `fenceUntrusted` wraps and strips instruction-like text where code is in the path. The agent cannot approve: approval is a person, in a flow, with separation of duties in code | In this repo: [src/fence.js](../src/fence.js), [appPackage/instructions.md](../appPackage/instructions.md). Copilot's own XPIA protections in the platform |
| **Data exfiltration through output.** Markdown images, links or tool calls carry data out | Briefing, card, plugin calls | Fence flags markdown images and tool-call text. Card text is sanitised, `${` neutralised, URLs must be https. Plugin calls carry case ids, not content. DLP for Copilot | In this repo (sanitisation, fence); your tenant (DLP) |
| **Misinformation.** Rumour stated as fact, old history presented as current | Briefing | Uncited claims dropped. Sources older than 24 months flagged stale. Suggestions labelled "not evidence". "I found nothing" rather than guess | In this repo: [src/evidence.js](../src/evidence.js), [src/briefing.js](../src/briefing.js) |
| **Judgements about people.** The briefing repeats "the account manager is unreliable" | Briefing | `detectPersonJudgement` replaces the sentence with a neutral pointer to the source. HR, health, family and leave content excluded. A keyword floor, not a classifier | In this repo: [src/people.js](../src/people.js) |
| **Personal data in output** | Briefing, card | `redactPersonalData` removes phone numbers, non-Contoso emails, bank, card and tax-number-like strings. A pattern floor | In this repo: [src/privacy.js](../src/privacy.js). Purview DLP in your tenant |
| **Excessive agency.** The agent approves, sends or commits | Agent tools | Read-only plugin functions plus one side-effecting function with a confirmation card. No approve function exists. Agent drafts, people send | In this repo: [appPackage/ai-plugin.json](../appPackage/ai-plugin.json), validated by `npm run validate` |
| **Self-approval and conflicts of interest** | Approval | `checkSeparationOfDuties`: approver is not the requester or a relationship owner; two approvers from the high spend band. Flow re-checks the responder | In this repo: [src/separation.js](../src/separation.js); flow design in [flows/README.md](../flows/README.md) |
| **Over-privileged agent identity** | Entra | Delegated permissions only for Work IQ. Case API scope limited to three operations. Agent identity registered with Entra Agent ID and governed in Agent 365 (preview) with an owner and access reviews | Your tenant. Design in [copilot-studio/README.md](../copilot-studio/README.md) |
| **Maker-credential connections.** The agent reads the maker's mail for everyone | Copilot Studio | End-user authentication. Work IQ tools never on maker credentials. Event triggers do not use Work IQ | Your tenant. Design in [copilot-studio/README.md](../copilot-studio/README.md) |
| **Unapproved connectors** | Power Platform | Environment DLP policy: business group limited to Dataverse, Approvals, Teams, Office 365 Users, the case API connector and approved Work IQ / MCP tools. Block HTTP and consumer connectors | Your tenant |
| **No audit trail** | Everywhere | Purview Audit for Copilot and Copilot Studio interactions. Dataverse auditing on case and decision tables. Decision rows record the person, not the flow | Your tenant. Schema in [dataverse/README.md](../dataverse/README.md) |
| **eDiscovery and legal hold** | Copilot interactions | Copilot interactions are discoverable with Purview eDiscovery; include them in holds | Your tenant |
| **Retention** | Copilot interactions, Dataverse | Purview retention policies for Copilot interactions. Records policy for Dataverse tables | Your tenant |
| **Data residency** | Microsoft 365, Azure | Work IQ reads in place. The case API and Foundry service are in Azure regions you choose. Check Microsoft's current residency commitments for Copilot | Your tenant |
| **Secrets in the repo** | This repo | Placeholders only (`${{...}}`). Validator rejects GUID-like ids and secret-like strings. gitleaks in CI | In this repo: [scripts/validate-manifests.mjs](../scripts/validate-manifests.mjs), [ci.yml](../.github/workflows/ci.yml) |

## Responsible AI

- **Transparency.** Tell users they are working with an agent, what it can reach (their own mail,
  meetings, chats and files, as them), and what it cannot do (approve). The declarative agent's
  disclaimer and the Copilot Studio greeting carry this. Publish a short transparency note for
  procurement staff.
- **People decide.** Approval is a person's decision, recorded under their identity. The agent
  prepares, drafts and routes.
- **Uncertainty is visible.** Citations, stale flags, "what I could not find", and suggestions
  labelled as not evidence.
- **Respect for colleagues.** No judgements about named people, no personal categories, "who knows
  them" shows role and team only.
- **Contestability.** The requester and approver can open every cited source and see what the
  agent saw.

## OWASP Top 10 for LLM Applications 2025

| OWASP | Risk here | Controls |
|---|---|---|
| LLM01 Prompt Injection | Supplier email or file contains instructions (indirect injection) | Instructions treat content as data; `fenceUntrusted`; no approve tool; separation of duties in code |
| LLM02 Sensitive Information Disclosure | Confidential relationship detail reaches the approval card or a channel | `isShareable` fail-closed labels; `buildApprovalCard` refusals; `redactPersonalData`; Dataverse holds no evidence; Purview DLP |
| LLM03 Supply Chain | Third-party connectors, MCP servers or packages | Zero-dependency library; Dependabot for Actions; environment DLP; MCP server is your own |
| LLM04 Data and Model Poisoning | Planted content in SharePoint shapes answers | Citations required; stale flags; people open sources before acting. Partly out of scope |
| LLM05 Improper Output Handling | Agent text rendered into cards or passed to APIs | Card text sanitised and length-capped; templating `${` neutralised; https-only URLs; allow-listed fields |
| LLM06 Excessive Agency | Agent approves, sends mail or writes to shared places | One side-effecting function with confirmation; no approve function; agent drafts, people send |
| LLM07 System Prompt Leakage | Instructions disclosed | Instructions hold no secrets; fence flags system-prompt probes |
| LLM08 Vector and Embedding Weaknesses | Cross-permission leakage from a shared index | No vector index of work data; Work IQ reads in place under user permissions |
| LLM09 Misinformation | Rumour or stale history treated as fact | Uncited claims dropped; stale flagged; "I found nothing"; suggestions separated |
| LLM10 Unbounded Consumption | Runaway agent usage and Copilot credits | Copilot Studio usage monitoring and capacity limits; flow timeouts. Mostly your tenant |

## Tenant readiness checklist

Do these before you point an agent at real work data. Treat this as a starting list for your own
security and compliance review.

**Content and permissions**

- [ ] Sensitivity labels published, with a default label, and applied to procurement and legal sites and libraries
- [ ] SharePoint Advanced Management oversharing (data access governance) reports run and broad sharing fixed
- [ ] Restricted Content Discovery applied to sites that should not surface in Copilot
- [ ] Site and team ownership reviewed for procurement, legal and finance

**Data protection**

- [ ] Microsoft Purview DLP policy for the Microsoft 365 Copilot location (for example, excluding Highly Confidential items from Copilot processing where appropriate)
- [ ] DSPM for AI reviewed for Copilot and agent activity
- [ ] Retention policies for Copilot interactions agreed with records management
- [ ] Purview Audit enabled and Copilot interactions searchable
- [ ] eDiscovery holds include Copilot interactions where required

**Agents and Power Platform**

- [ ] Dedicated Power Platform environment with a DLP policy blocking unapproved connectors
- [ ] Copilot Studio agent set to end-user authentication; no Work IQ tool on maker credentials
- [ ] Agents registered in Agent 365 with an accountable owner; agent identities in Entra Agent ID (preview) where available
- [ ] Case API app registration: delegated scope for the three plugin operations, a separate app role for the flow
- [ ] Dataverse auditing on for `sob_` tables
- [ ] Transparency note published to procurement staff

**Licensing**

- [ ] Microsoft 365 Copilot licences for users who rely on Work IQ grounding
- [ ] Copilot Studio capacity (Copilot credits) planned for the coordinator agent's usage
