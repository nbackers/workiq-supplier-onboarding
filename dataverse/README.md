# Dataverse schema

Minimal schema for the supplier onboarding case and its approval decisions. Documented only: no
solution is exported. Publisher prefix `sob_`.

**Dataverse holds the decision, not the evidence.** Nothing retrieved through Work IQ is stored
here: no email text, meeting notes, chat messages, file excerpts, or even links to them. A link to a
Highly Confidential email in a shared record tells everyone who can read the record that the email
exists. Relationship evidence stays in the requester's private briefing, under their permissions.

## `sob_suppliercase`

One row per onboarding request.

| Column | Type | Notes |
|---|---|---|
| `sob_caseid` | Autonumber, primary name | Format `SOB-{YYYY}-{SEQNUM:4}` |
| `sob_suppliername` | Text (120) | Fictional names only in demos |
| `sob_category` | Choice | Your category taxonomy |
| `sob_risktier` | Choice | low, medium, high, not assessed |
| `sob_spendband` | Choice | low, medium, high, strategic (your delegation-of-authority bands) |
| `sob_status` | Choice | draft, awaiting approval, approved, rejected, withdrawn |
| `sob_duediligencestatus` | Choice | not requested, requested, in progress, complete, referred to a person |
| `sob_requestedby` | Lookup (User) | The requester |
| `sob_requesteddisplay` | Text (120) | Role and team, as shown on the card |
| `sob_duediligenceref` | Text (100) | Reference to the case in the Foundry due diligence service, if used |
| `sob_requiredapprovers` | Whole number | 1 or 2, from the separation-of-duties check |

## `sob_caserelationshipowner`

People who already own the relationship with the supplier. Used only for separation of duties.

| Column | Type | Notes |
|---|---|---|
| `sob_case` | Lookup (`sob_suppliercase`) | |
| `sob_owner` | Lookup (User) | |
| `sob_source` | Choice | declared by requester, confirmed by owner, supplier master data |

Entered or confirmed by people. The agent may suggest a relationship owner from Work IQ results,
but only the requester's confirmation creates the row, and the row records the person, not the
evidence.

## `sob_approvaldecision`

One row per approval response.

| Column | Type | Notes |
|---|---|---|
| `sob_case` | Lookup (`sob_suppliercase`) | |
| `sob_stage` | Choice | first, second |
| `sob_approver` | Lookup (User) | The person who responded, never the flow identity |
| `sob_decision` | Choice | approved, rejected |
| `sob_reason` | Text (500) | The approver's own words, optional |
| `sob_decidedon` | Date and time | |
| `sob_sodresult` | Text (2000) | JSON result of the separation-of-duties check at the time |
| `sob_channel` | Choice | approvals connector, teams card |

## Security

- Security roles: requesters can create and read their own cases; approvers can read cases assigned
  to them; the flow's application user can write decisions; procurement administrators can read all.
- Column security on `sob_reason` if your approvers write sensitive reasons.
- No column holds content retrieved through Work IQ.

## Audit approach

- Turn on Dataverse auditing for the environment and for all three tables, including column-level
  auditing on `sob_status`, `sob_decision` and `sob_approver`.
- Decision rows are append-only in practice: no update or delete privilege for anyone except a
  break-glass administrator role, and that role's use is reviewed.
- Microsoft Purview Audit records Microsoft 365 Copilot and Copilot Studio interactions. Together
  with Dataverse audit, you can reconstruct who asked, what was approved, by whom and when, without
  the case record ever holding the evidence.
- Retention: apply your records policy to the Dataverse tables; apply Purview retention to Copilot
  interactions separately.
