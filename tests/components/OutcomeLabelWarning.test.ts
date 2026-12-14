import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  derivePolymarketV2RuleHistory,
  getPolymarketV2VoteWarning,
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

const stamp =
  ",ooRequester:53703dd6129d723066b6362510e5ae2fecd48218,childRequester:2c0367a9db231ddebd88a94b4f6461a6e47c58b1,childChainId:137";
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
  }) + stamp;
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
    const voteWarning = getPolymarketV2VoteWarning(
      derivePolymarketV2RuleHistory(ancillary, [swap])
    );
    const onSelectVote = vi.fn();
    const text = decode(
      renderToStaticMarkup(
        React.createElement(VotePanelVoteInput, {
          vote: { options } as VoteT,
          selectedValue: undefined,
          onSelectVote,
          voteWarning,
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
        voteWarning: getPolymarketV2VoteWarning(
          derivePolymarketV2RuleHistory(ancillary, [
            JSON.stringify({ title: "Renamed?" }),
          ])
        ),
      })
    );
    expect(text).not.toContain("Outcome labels differ");
  });

  it("warns when an update rewrites text res_data that the options come from", () => {
    const textAncillary =
      JSON.stringify({
        title: "Will it happen?",
        description: "Resolves Yes if it happens.",
        res_data:
          "p1: 0, p2: 1, p3: 0.5. Where p1 corresponds to No, p2 to Yes, p3 to unknown.",
      }) + stamp;
    const options = maybeMakePolymarketOptions(textAncillary);
    const history = derivePolymarketV2RuleHistory(textAncillary, [
      JSON.stringify({
        res_data:
          "p1: 0, p2: 1, p3: 0.5. Where p1 corresponds to Yes, p2 to No, p3 to unknown.",
      }),
    ]);
    expect(history?.outcomesChanged).toBe(true);
    const voteWarning = getPolymarketV2VoteWarning(history);
    expect(voteWarning).toEqual({ kind: "resolution" });
    const text = decode(
      renderToStaticMarkup(
        React.createElement(VotePanelVoteInput, {
          vote: { options } as VoteT,
          selectedValue: undefined,
          onSelectVote: vi.fn(),
          voteWarning,
        })
      )
    );
    // The options still come from the original text.
    expect(options?.slice(0, 2)).toEqual([
      { label: "No", value: "0", secondaryLabel: "p1" },
      { label: "Yes", value: "1", secondaryLabel: "p2" },
    ]);
    expect(text).toContain("P1 = No");
    expect(text).toContain("Outcome text changed in a rule update.");
  });

  it("warns when a rule update could not be read", () => {
    const voteWarning = getPolymarketV2VoteWarning(
      derivePolymarketV2RuleHistory(ancillary, ["not json"])
    );
    expect(voteWarning).toEqual({ kind: "unreadable" });
    const text = decode(
      renderToStaticMarkup(
        React.createElement(VotePanelVoteInput, {
          vote: { options: maybeMakePolymarketOptions(ancillary) } as VoteT,
          selectedValue: undefined,
          onSelectVote: vi.fn(),
          voteWarning,
        })
      )
    );
    expect(text).toContain("A rule update could not be read.");
  });

  it("warns when the vote needs a custom value and has no options", () => {
    const text = decode(
      renderToStaticMarkup(
        React.createElement(VotePanelVoteInput, {
          vote: { options: undefined } as VoteT,
          selectedValue: undefined,
          onSelectVote: vi.fn(),
          voteWarning: { kind: "resolution" },
        })
      )
    );
    expect(text).toContain("This vote requires a custom value.");
    expect(text).toContain("Outcome text changed in a rule update.");
  });
});
