# Power Automate: approval flow

Design of the `SOB - Request approval` flow, called by the Copilot Studio agent's
[Approval request topic](../copilot-studio/topics/approval-request.md). Build it in Power Automate
(as an agent flow or a cloud flow); nothing is exported here. Action names are as at December 2026.
**Verify them in your environment.**

| File | Purpose |
|---|---|
| [cards/approval-request.json](cards/approval-request.json) | Adaptive Card 1.5 template for the approver. Case metadata only |
| [cards/briefing-summary.json](cards/briefing-summary.json) | Adaptive Card 1.5 template for the requester's private briefing, 1:1 only |

Both use [Adaptive Card templating](https://learn.microsoft.com/adaptive-cards/templating/)
`${...}` placeholders. `npm run validate` checks that the approval template uses only the
allow-listed fields from [src/cards.js](../src/cards.js).

## The flow

```mermaid
flowchart TD
    T["Trigger: called by the agent<br/><small>caseId, approver, secondApprover</small>"] --> G["Get case row<br/><small>Dataverse: sob_suppliercase</small>"]
    G --> O["Get relationship owners<br/><small>sob_caserelationshipowner</small>"]
    O --> S{"Separation of duties<br/><small>same rules as separation.js</small>"}
    S -->|fails| R1["Return blocked-separation-of-duties<br/>and the error codes"]
    S -->|passes| C["Build the approval card<br/><small>case metadata only</small>"]
    C --> A["Send to approver, 1:1<br/><small>Approvals, or Teams card and wait</small>"]
    A --> V{"Responder is the<br/>assigned approver?"}
    V -->|no| A
    V -->|yes| D["Write decision row<br/><small>sob_approvaldecision</small>"]
    D --> U["Update case status"]
    U --> N["Notify requester, 1:1<br/><small>decision and case link only</small>"]

    style S fill:#742774,stroke:#4A184A,color:#fff
    style V fill:#742774,stroke:#4A184A,color:#fff
    style R1 fill:#D93F0B,stroke:#9E2E08,color:#fff
```

### 1. Trigger

"When an agent calls the flow" (Copilot Studio). Inputs: `caseId` (text), `approver` (text, UPN or
Entra object id), `secondApprover` (text, optional). Returns `status` and `errors`.

### 2. Read the case

Dataverse "Get a row by ID" on `sob_suppliercase`, and "List rows" on `sob_caserelationshipowner`
for the case. Read supplier name, category, risk tier, spend band, requester and due diligence
status **from the case**, never from the agent's inputs.

### 3. Separation of duties

Two options, same rules:

- **Recommended:** call an internal endpoint on the case API (not part of the plugin surface in
  [openapi.yaml](../appPackage/openapi.yaml)) that runs `checkSeparationOfDuties` and
  `buildApprovalCard` from [src/](../src/) and returns the card or a refusal. The rules are then
  the tested code.
- **Low-code:** replicate the rules as flow conditions. Treat
  [tests/separation.test.js](../tests/separation.test.js) as the specification and test the flow
  against the same cases.

If the check fails, respond to the agent with `blocked-separation-of-duties` and the error codes,
and stop.

### 4. Send the approval

Choose one:

- **Approvals connector, "Start and wait for an approval".** Type "Approve/Reject - First to
  respond" for one approver; "Everyone must approve" when two are required. Title:
  `Supplier onboarding: <supplier> (<caseId>)`. Details: only the allow-listed fields. Item link:
  the case URL. The Approvals service restricts responses to the assigned approvers.
- **Teams, "Post adaptive card and wait for a response"**, posted by the Flow bot **in a 1:1 chat
  with the approver**, never to a channel, using [cards/approval-request.json](cards/approval-request.json).
  Check which action types the Teams action supports in your version; some versions expect
  `Action.Submit` rather than `Action.Execute`. The verbs and data are the same either way.

Set a timeout (for example, several working days) with a reminder and an escalation path, and
handle the timeout branch explicitly.

### 5. Check the responder

For the Teams card option, compare the responder's identity with the assigned approver, and
re-check that it is not the requester or a relationship owner. Cards can be forwarded; a response
from anyone else is ignored and logged.

### 6. Record the decision

Dataverse "Add a new row" on `sob_approvaldecision`: case, approver (the responder's identity, not
the flow's), decision, reason (approver's own words, 500 characters max), decided on, stage. Then
update the case status. See [dataverse/README.md](../dataverse/README.md).

### 7. Notify the requester

Teams 1:1 message from the Flow bot: supplier, decision, case link. No reason text unless the
approver chose to give one, and no evidence.

## Connection references

| Connector | Used for | Identity |
|---|---|---|
| Microsoft Dataverse | Read case, write decision | Flow connection (application user or service account), least privilege on `sob_` tables only |
| Approvals | Send approval and wait | Flow connection |
| Microsoft Teams | Card to approver, notification to requester | Flow connection (Flow bot) |
| Case API (custom connector) | Separation of duties and card builder | Flow connection, app role scoped to approval preparation only |

The flow never uses Work IQ and never reads mail, chats or files. It only handles case metadata.
That is why it can safely run under a non-user identity.

## What the flow must never do

- Put relationship evidence, excerpts or citations on the card, in approval details, or in the
  notification.
- Post to a channel or group chat.
- Record the flow's own identity as the approver.
