# Architecture

How the pieces fit, who acts as whom, where data lives, and what leaves Microsoft 365.

> A design reference. Nothing here has been deployed or run against a live tenant.

## Logical architecture

```mermaid
flowchart LR
    subgraph People["People"]
        RQ["Requester<br/><small>procurement</small>"]
        AP["Approver"]
    end

    subgraph M365["Microsoft 365 (your tenant boundary)"]
        direction TB
        TEAMS["Teams / Microsoft 365 Copilot"]
        DA["Declarative agent<br/><small>Supplier Relationship Advisor</small>"]
        CS["Copilot Studio agent<br/><small>Onboarding Coordinator</small>"]
        WIQ["Work IQ<br/><small>mail, meetings, chats, files, people<br/>permission-trimmed, label-aware</small>"]
        PA["Power Automate<br/><small>approval flow</small>"]
        DV[("Dataverse<br/><small>case + decision</small>")]
        PV["Purview<br/><small>labels, DLP, audit, retention</small>"]
    end

    subgraph Yours["Services you host (Azure)"]
        API["Case API<br/><small>guard library runs here</small>"]
        FDY["Foundry due diligence<br/><small>MCP server + orchestrator</small>"]
    end

    subgraph Gov["Identity and governance"]
        ENTRA["Microsoft Entra<br/><small>SSO, OBO, Agent ID</small>"]
        A365["Agent 365<br/><small>registry, governance</small>"]
    end

    RQ --> TEAMS --> DA
    TEAMS --> CS
    DA -->|as the user| WIQ
    CS -->|as the user| WIQ
    DA -->|plugin, OBO| API
    CS -->|connector, OBO| API
    CS -->|MCP, optional| FDY
    CS --> PA
    PA --> API
    PA --> DV
    API --> DV
    PA -->|card, 1:1| AP
    PV -.-> WIQ
    PV -.-> DV
    ENTRA -.-> DA
    ENTRA -.-> CS
    A365 -.-> CS
    A365 -.-> DA

    style WIQ fill:#0F6CBD,stroke:#0A4E8A,color:#fff
    style API fill:#742774,stroke:#4A184A,color:#fff
    style DV fill:#0078D4,stroke:#005A9E,color:#fff
```

**Two agents, on purpose.** The declarative agent is for questions: it lives inside Microsoft 365
Copilot, uses Copilot's orchestration and Work IQ grounding, and needs no hosting. The Copilot Studio
agent is for the process: multi-step, with tools, a topic, and a flow. You can deploy either alone.
See [decisions.md](decisions.md).

**Where the guard library runs.** In the case API, and anywhere else retrieved content passes
through code you own (a flow calling the API, a Foundry agent using the Work IQ tool). It does
**not** run inside the declarative agent's conversation: Microsoft 365 Copilot generates that
answer, and you cannot post-process it. There, the instructions carry the rules, and the hard
guards apply at the boundary where anything leaves the private conversation: the case API
(`requestDueDiligence`), the approval card (`buildApprovalCard`) and separation of duties
(`checkSeparationOfDuties`). Private conversation: instructions plus Copilot's own protections.
Anything shared: code.

## Identity and data flow

Every read of work data is **on behalf of the signed-in user**. The only non-user identity that
writes is the approval flow, and it writes case metadata only.

```mermaid
sequenceDiagram
    autonumber
    actor U as Requester
    participant C as M365 Copilot / Copilot Studio
    participant E as Microsoft Entra
    participant W as Work IQ
    participant A as Case API
    participant F as Approval flow
    participant D as Dataverse
    actor P as Approver

    U->>C: Sign in (Entra SSO)
    C->>W: Query mail, meetings, chats, files, people<br/>as U (delegated)
    W-->>C: Results U can already open,<br/>with labels and citations
    Note over C: Briefing stays in U's<br/>private conversation
    C->>E: Token for case API on behalf of U
    E-->>C: Delegated token (U's identity, API scope)
    C->>A: getSupplierCase / requestDueDiligence as U
    A->>A: Authorise U for this case
    C->>F: Request approval (caseId, approver)
    F->>A: Separation of duties + card (app role)
    A-->>F: Card with case metadata only, or refusal
    F->>P: Card in 1:1 chat
    P-->>F: Approve / Reject (P's identity)
    F->>D: Decision row: approver = P
```

## Where data is stored

| Data | Stored in | Who can read it |
|---|---|---|
| Mail, meetings, chats, files, people data | Where it already is: Exchange, Teams, SharePoint, OneDrive, Entra | Unchanged. Work IQ reads in place; there is no second copy |
| The requester's briefing | Their Copilot conversation history | The requester. Subject to Purview retention and audit for Copilot interactions |
| Case metadata (supplier, category, tier, band, status) | Dataverse `sob_suppliercase` | Roles defined in [dataverse/README.md](../dataverse/README.md) |
| Approval decisions | Dataverse `sob_approvaldecision` | Same |
| Approval card | Teams 1:1 chat with the approver | The approver |
| Due diligence results | The Foundry service's own store (see that repo) | As defined there |

There is no vector index of mail, no export of meetings, and no copy of files.

## What leaves Microsoft 365

**Nothing, except calls to the case API you control**, which you host in your own Azure
subscription, and, if you use it, the Foundry due diligence service, also yours. Those calls carry a
case id, a supplier name and case metadata. They never carry email, meeting, chat or file content.
Work IQ processing itself happens within the Microsoft 365 service boundary under Microsoft's terms
for Microsoft 365 Copilot; check current data residency commitments for your tenant.

## Integration with the Foundry repo

[foundry-supplier-onboarding](https://github.com/nbackers/foundry-supplier-onboarding) does the
systematic due diligence: company register lookup, sanctions screening, supplier history, a policy
engine where agents propose and code decides. It exposes a read-only MCP server (behind API
Management) and an orchestrator.

| From here | To there | How |
|---|---|---|
| Copilot Studio agent | MCP server tools (`lookup_company_register`, `screen_sanctions`, `get_supplier_history`) | Add the MCP server as a tool, Entra OAuth through API Management, end-user credentials |
| Case API `requestDueDiligence` | The orchestrator | Server-to-server, case id only |
| A Foundry agent | Work IQ | The Foundry Work IQ tool, in preview (`WorkIQPreviewTool(project_connection_id=...)` in the `azure-ai-projects` 2.12 SDK). Verify the current SDK surface |

The split is deliberate. Due diligence is systematic, repeatable and evaluable: pro-code, in
Foundry. Relationship knowledge lives in people's work and is only reachable as them: Work IQ, in
the flow of work. The Foundry Work IQ tool means a pro-code agent can reach the same knowledge,
under the same user context, when that suits the design better.
[agentic-reference-architecture](https://github.com/nbackers/agentic-reference-architecture)
shows the whole picture.

## Alternatives considered

| Alternative | Why not here |
|---|---|
| Copy mail and meetings into a vector index (Azure AI Search) | A second copy of sensitive data, permissions and labels re-implemented by you, stale the moment it is built. See [decisions.md](decisions.md) |
| One Copilot Studio agent for everything | Works, but questions are better served inside Microsoft 365 Copilot with no extra hosting |
| Everything in Foundry, including the conversation | Possible with the Work IQ tool. Loses the flow-of-work surface for procurement users; better for the systematic part |
| Agent approves low-risk suppliers automatically | Removes the person from a decision with financial and legal effect. Not offered |
| Approvals by email | Harder to restrict to the assigned approver, easier to forward with context attached |
