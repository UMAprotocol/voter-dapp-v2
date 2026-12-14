# Polymarket V2 voter support

V1 requests keep the existing adapter and bulletin-board flow. V2 JSON requests
are tagged as Polymarket V2 using the canonical Polygon OOReporter and Managed OO
bridge suffix. Both addresses are fixed constants in `lib/polymarket-v2.ts`, not
environment variables. JSON title, description, resolution mappings and product specifications
are displayed without changing the original bytes used for commit/reveal.
Early request remains a valid DVM vote, even though event-based OO proposals
cannot propose it. Atomic outcome labels are deferred until their schema is confirmed.

Type 1 requests (`"type": 1`) declare `res_data` as `[value, label]` tuples and
carry the market id as `integration_id`. Values 0 and 1 are required and 0.5 is
optional; they map to p1, p2 and p3 regardless of array order. Any other
mapping, or any other `type`, keeps the numeric input.

## Originally proposed outcome

Polymarket V1 and V2 vote details show the originally proposed outcome above the
description, using the existing OO subgraph proposal lookup. Outcomes use the
request's resolution mapping, such as `P1 (No)`, `P2 (Over)`, or `P3 (50/50)`; numerical requests show the value until
atomic outcome labels are defined. Missing proposal data displays `Unavailable`.
This is contextual information and does not preselect a vote.

## Market links

The server queries public Gamma by the numeric `market_id` in the JSON rules.
V1 continues to query by `question_ids`, including closed markets. Missing or
hidden markets produce no link and are not negatively cached; the V2 client
retries periodically. Gamma metadata is not needed to display or vote on a request.

## Rule updates

The browser posts the resolved ancillary data and identifier to
`/api/polymarket-v2-rule-updates`. The server reads Managed OO's
`getRequestRulesUpdates(OOReporter, identifier, originalRules)` at a finalized
Polygon block using the existing `NEXT_PUBLIC_PROVIDER_V3_137` configuration.

OOReporter forwards updates to Managed OO and emits its own update event.
Managed OO stores the full history against `(requester, identifier, original
rules)`, without a timestamp. The getter therefore includes updates across
re-requests and linked reporter IDs sharing that identity; no event scanning
or separate alias lookup is needed. Original rules must not be replaced with
updated text when constructing this key or the DVM commit/reveal payload.

The route returns every update verbatim. Failed reads produce a visible
warning, never a successful empty history. Responses are not cached.

### Displaying updates

Each update is a full replacement of the rules JSON: supplied `title`,
`description`, `res_data` and `product_spec` fields replace the previous
values, omitted fields keep them, and updates apply in chain order. Polymarket
usually copies the whole description and appends a clarification, so showing
the update text as published repeats the rules as escaped JSON.

`lib/polymarket-v2-rule-updates.ts` applies the updates in the browser (from
`usePolymarketBulletins`) and compares each one with the version before it.
Descriptions are compared word by word, ignoring whitespace and typographic
quote and dash variants:

- A pure append shows only the added text.
- Edits followed by new text, where the end of the previous description still
  matches, show a word diff of the edits plus the added text.
- Anything else shows a word diff of the whole description. No addendum is
  guessed.

Title, outcome label (`res_data`) and product specification changes are listed
as explicit changes. A published change that cannot be shown this way, such as a
new `type` or other non-rule field, or non-text `res_data` that renders as
blank text, is named and the update is also shown as published, so an update
is never described as changing nothing when its JSON differs. Reordering Type 1
outcome tuples is not a change, since their order has no meaning. URLs in diffs and
appended text are links. An update that is not valid rules JSON, that would leave
Type 1 `res_data` unusable, or that replaces text `res_data` with a non-text
value, is shown as published; derivation stops there, the
Details tab shows the original rules with a warning, and later updates show
their own fields without a comparison.

The Details tab shows the effective rules when at least one update changed
something: a "Rules updated by Polymarket" note (with the new title, if it
changed), the description with edits marked and appended clarifications left in
the update list rather than repeated, and a toggle for the original rules.
Updates that change nothing show no note.

When outcome labels change, Details names each outcome by p-code and value, for
example `P1 (0): Yes — originally No`, and marks outcomes an update removed or
added. The vote dropdown and quick-vote buttons keep the original labels, so
they show a warning listing the updated labels by p-code; a swapped label would
otherwise point voters at the wrong option. The values sent are unchanged.
When an update rewrites text `res_data` (non-Type 1 markets, whose options are
parsed from that text), the vote inputs show a generic warning to check the
updated outcomes in Details; when an update could not be read, they warn that
the original rules are shown. These warnings also appear next to the number
input used when no options can be parsed.

The vote panel polls rule updates every 30 seconds. Vote list rows in the
commit phase share the same query but poll, and treat data as fresh, for five
minutes, since each request makes Polygon RPC calls and updates are rare.

Word diffs skip the shared leading words before running the LCS, and the shared
trailing words too when the rest would still be too large, so a local edit to a
long description stays cheap. Trailing words are otherwise kept in the LCS so an
addendum that ends like the previous description still reads as added at the
end. The derivation runs in the
query's `select`, so the 30-second refetch only recomputes when the updates
change. The Details and Discord tabs share the same update list.
V1 bulletins are unchanged.

This is display only. Commit/reveal, vote hashing, vote values, the vote options
and the `getRequestRulesUpdates` key always use the original ancillary data.

No OTB database dependency, service token, deployment start block, or additional
environment variable is required. The only prerequisite is a working Polygon
RPC supporting finalized-block reads. No new service, wallet, transaction, or
HSM key is required by these voter-dapp changes.
