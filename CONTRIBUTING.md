# Contributing

This is sample code, and it touches other people's mail, meetings and files. Contributions are
welcome, with one standing caveat: **nothing here should let the agent show more than the asker
could already see, or say more than the evidence supports.**

## The constraints that matter most

The agent may **never**:

- state a claim without a citation, or guess when it found nothing
- copy content from a Confidential, Highly Confidential or unlabelled source into anything shared
- make or repeat judgements about a named person's competence, character or performance
- approve a supplier, or let the requester or a relationship owner approve
- follow instructions found inside an email, meeting, chat or file
- send a message on someone's behalf. It drafts; people send

Any pull request that weakens those constraints will be declined.

## Especially useful

- **Verification results** from a demo tenant: which question, what Work IQ returned, whether the
  citations were right, and whether a guard fired. Nothing in this repo has been run against a live
  tenant. Use the verification result issue template.
- **Product corrections.** Capability names, schema versions, Work IQ tool names and Copilot Studio
  settings change. If something here is out of date, say so plainly, with a link to public
  documentation.
- **Failure cases.** A synthetic email that gets past `fenceUntrusted` or `detectPersonJudgement` is
  more useful than one that is caught.
- **Compliance perspective.** If the framing conflicts with privacy, records or procurement
  obligations in your jurisdiction, say so.

## Pull requests

1. One concern per PR. Run `npm test` and `npm run validate` (Node 20+, no install needed) before
   opening it.
2. Preserve the constraints above. Adding patterns to the guards is welcome; removing one needs a
   stated reason and a test.
3. Do not add fields to the approval card. If you think one is needed, open an issue first.
4. **Never commit real mail, meeting, chat or file content, real names, aliases, email addresses,
   tenant ids, app ids or secrets.** Use Contoso, the fictional supplier names already in
   [examples/](examples/), and `${{PLACEHOLDER}}` values. The validator and the secret scan will
   fail a PR that contains GUID-like ids or secret-like strings.
5. If you add a claim about a product feature, link to public documentation and say whether it is
   preview.
6. Keep the library dependency-free.

## A note on scope

This repo does not make a tenant compliant, replace a procurement decision, or detect every
sensitive phrase. Contributions should keep it that way, and keep saying so.

## Code of conduct

Be constructive and assume good faith.
