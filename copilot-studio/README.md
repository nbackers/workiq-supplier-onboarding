# Copilot Studio: Supplier Onboarding Coordinator

The declarative agent in [appPackage/](../appPackage/) answers questions. This Copilot Studio agent
**runs the process**: it takes an onboarding request, gathers relationship context through Work IQ
on behalf of the person asking, opens the case, can ask the Foundry due diligence service to run,
and hands the approval to a Power Automate flow that puts a card in front of a person in Teams.

> **Not built or exported here.** This is a design you build in Copilot Studio. Tool names,
> settings labels and preview status are as at December 2026 and change often. **Verify the current
> names in your tenant.** Nothing here has been run against a live tenant.

| File | Purpose |
|---|---|
| [agent-instructions.md](agent-instructions.md) | The agent's instructions, to paste into the agent's Instructions field |
| [topics/approval-request.md](topics/approval-request.md) | Plain-English design of the approval topic |

## What it does

1. A requester asks, in Teams or Microsoft 365 Copilot: "I want to onboard Tailspin Toys for
   promotional merchandise, medium spend."
2. The agent confirms the supplier name, category and spend band, and who the approver should be.
3. It uses Work IQ tools, as the requester, to find prior engagement, people and recent meetings.
4. It writes a private briefing for the requester only (1:1 chat), cited, using the rules in the
   [guard library](../src/).
5. It creates or updates the case (Dataverse row, through the case API).
6. Optionally, it asks the Foundry due diligence service to run
   ([foundry-supplier-onboarding](https://github.com/nbackers/foundry-supplier-onboarding)).
7. It calls the approval flow ([flows/](../flows/)). The flow checks separation of duties and sends
   the approver a card with case metadata only.

## Work IQ tools

Add only the **read** tools the agent needs. Names as at December 2026, preview, **verify in your
tenant**:

| Tool (verify name) | Used for | Notes |
|---|---|---|
| Work IQ Mail | Prior correspondence with the supplier | Read and search only. Do not add send tools |
| Work IQ Calendar (meetings) | Recent and upcoming meetings, recaps | Read only |
| Work IQ Teams | Chats and channel messages mentioning the supplier | Read only. Do not add post tools |
| Work IQ SharePoint and OneDrive (files) | Contracts, close-out reports, rate cards | Read only |
| Work IQ User (people) | Who in Contoso has worked with the supplier | Role and team only in output |

Work IQ results are **permission-trimmed** to the signed-in user and respect sensitivity labels. The
agent never widens that, and it never writes Work IQ content anywhere shared. If a tool in the list
offers write operations (send mail, post message, create event), leave them disabled. The agent
drafts; people send.

## Other tools and connections

| Tool | Connector / type | Credentials |
|---|---|---|
| Supplier case API | Custom connector over [openapi.yaml](../appPackage/openapi.yaml), Entra OAuth | End user |
| Due diligence (optional) | MCP server from the Foundry repo, behind API Management, Entra OAuth | End user |
| Request approval | Agent flow / Power Automate flow ([flows/](../flows/)) | Flow connection references |

The Foundry MCP server exposes read-only tools (`lookup_company_register`, `screen_sanctions`,
`get_supplier_history`) and an orchestrator. See that repo for the current tool list and contract.

## Authentication

- **Authenticate with Microsoft** (Entra ID). Users must sign in. No anonymous channel.
- **Every tool that reads work data uses end-user credentials.** Work IQ then acts on behalf of
  the signed-in user and sees only what they can see. **Never use maker-provided credentials** for
  Work IQ, mail, Teams, SharePoint or the case API. A maker credential turns the agent into a window
  onto the maker's mailbox for everyone who talks to it.
- The approval flow writes the decision with its own connection reference. That is the one place a
  non-user identity writes, and it writes case metadata only.

## Triggers

- **Conversational** (default): the requester starts the conversation in Teams or Microsoft 365
  Copilot.
- **Event trigger (optional, autonomous)**: for example, "a case row changed to awaiting approval"
  to send a reminder. Event-triggered runs do not have a signed-in user, so **they must not use
  Work IQ tools**. Keep triggered runs to case metadata only.

## Approval workflow

See [topics/approval-request.md](topics/approval-request.md) and [flows/README.md](../flows/README.md).
In short: the agent proposes the approver; code decides whether that is allowed
(`checkSeparationOfDuties`); a person decides the outcome.

## Publish channels

- **Microsoft Teams** and **Microsoft 365 Copilot** only.
- Do not publish to a public website or anonymous channels. Block them in environment DLP.

## Agent identity and governance

- **Microsoft Entra Agent ID** (preview at the time of writing): register the agent so it has its
  own identity in Entra, with an accountable owner and sponsor, and can be covered by access reviews
  and Conditional Access for agents where available.
- **Microsoft Agent 365**: register the agent in the Agent 365 registry so it is inventoried,
  governed and observable alongside other agents. Check availability and licensing for your tenant.
- The agent's own identity is not used to read work data. Work data is read on behalf of the user.

## Environment DLP requirements

Use a dedicated Power Platform environment with a data policy that:

- allows only the connectors in the tables above (Dataverse, Approvals, Teams, the case API custom
  connector, the Foundry MCP connector, Work IQ tools) in the same group
- blocks all other connectors, including generic HTTP, unless explicitly approved
- requires authentication for Copilot Studio agents and blocks unauthenticated channels
- blocks public website knowledge sources
- restricts which channels agents can publish to

Data policy settings for Copilot Studio features have changed names more than once. **Verify the
current settings in the Power Platform admin centre.**

## Licensing

Copilot Studio usage is metered in Copilot credits. Work IQ grounding for users in Microsoft 365
Copilot requires Microsoft 365 Copilot licences. Check current licensing terms; no prices are given
here on purpose.
