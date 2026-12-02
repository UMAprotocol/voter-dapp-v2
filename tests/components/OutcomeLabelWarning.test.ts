import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  comparePolymarketV2Outcomes,
  derivePolymarketV2RuleHistory,
} from "lib/polymarket-v2-rule-updates";
import { maybeMakePolymarketOptions } from "helpers/voting/projects/polymarket";
import { VotePanelVoteInput } from "components/Panel/VotePanel/VotePanelVoteInput";
import type { VoteT } from "types";

vi.mock("public/assets/icons/polymarket.svg", () => ({ default: () => null }));
vi.mock("public/assets/icons/pin.svg", () => ({ default: () => null }));
vi.mock("helpers/config", () => ({
  config: {},
  appConfig: {},
  env: {},
  chainConstantsList: [],
}));

const ancillary =
  JSON.stringify({
    type: 1,
    title: "Will it happen?",
    description: "Resolves Yes if it happens.",
    res_data: [
      [0, "No"],
      [1, "Yes"],
      [0.5, "cancel"],
    ],
  }) +
  ",ooRequester:53703dd6129d723066b6362510e5ae2fecd48218,childRequester:2c0367a9db231ddebd88a94b4f6461a6e47c58b1,childChainId:137";
const swap = JSON.stringify({
  res_data: [
    [0, "Yes"],
    [1, "No"],
  ],
});
const decode = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

describe("swapped Polymarket V2 outcome labels", () => {
  it("keeps the original options and values but warns at the vote input", () => {
    const options = maybeMakePolymarketOptions(ancillary);
    const changes = comparePolymarketV2Outcomes(
      derivePolymarketV2RuleHistory(ancillary, [swap])
    );
    const onSelectVote = vi.fn();
    const text = decode(
      renderToStaticMarkup(
        React.createElement(VotePanelVoteInput, {
          vote: { options } as VoteT,
          selectedValue: undefined,
          onSelectVote,
          outcomeChanges: changes,
        })
      )
    );
    // Vote inputs keep the original labels and values.
    expect(options?.slice(0, 2)).toEqual([
      { label: "No", value: "0", secondaryLabel: "p1" },
      { label: "Yes", value: "1", secondaryLabel: "p2" },
    ]);
    expect(text).toContain("P1 = No");
    expect(text).toContain("Outcome labels differ from the updated rules.");
    expect(text).toContain("P1 (0): Yes — originally No");
    expect(text).toContain("P2 (1): No — originally Yes");
    expect(text).toContain("P3 (0.5): cancel (removed by update)");
  });

  it("shows no warning when labels are unchanged", () => {
    const text = renderToStaticMarkup(
      React.createElement(VotePanelVoteInput, {
        vote: { options: maybeMakePolymarketOptions(ancillary) } as VoteT,
        selectedValue: undefined,
        onSelectVote: vi.fn(),
        outcomeChanges: comparePolymarketV2Outcomes(
          derivePolymarketV2RuleHistory(ancillary, [
            JSON.stringify({ title: "Renamed?" }),
          ])
        ),
      })
    );
    expect(text).not.toContain("Outcome labels differ");
  });
});
