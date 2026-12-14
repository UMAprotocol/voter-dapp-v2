import { describe, expect, it } from "vitest";
import kju from "./fixtures/polymarket-v2-kju-rule-update.json";
import {
  comparePolymarketV2Outcomes,
  derivePolymarketV2RuleHistory,
  getPolymarketV2VoteWarning,
} from "lib/polymarket-v2-rule-updates";
import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import { diffWords, type DiffSegment } from "lib/text-diff";

const stamp =
  ",ooRequester:53703dd6129d723066b6362510e5ae2fecd48218,childRequester:2c0367a9db231ddebd88a94b4f6461a6e47c58b1,childChainId:137";
const description =
  "This market resolves Yes if the team wins the final on June 1, 2026. Otherwise, it resolves No.\n\nThe primary resolution source is the official league website.";
const rules = {
  type: 1,
  title: "Will the team win the final?",
  description,
  integration_id: "123",
  res_data: [
    [0, "No"],
    [1, "Yes"],
    [0.5, "cancel"],
  ],
  product_spec: "",
};
const ancillary = JSON.stringify(rules) + stamp;
const update = (fields: Record<string, unknown>) => JSON.stringify(fields);
const derive = (...updates: string[]) =>
  derivePolymarketV2RuleHistory(ancillary, updates);

describe("derivePolymarketV2RuleHistory", () => {
  it("shows only the appended clarification for the Kim Jong Un update", () => {
    const history = derivePolymarketV2RuleHistory(
      kju.ancillaryData,
      kju.updates.map(({ update }) => update)
    );
    const original = parsePolymarketV2AncillaryData(kju.ancillaryData);
    expect(history?.complete).toBe(true);
    expect(history?.updates).toHaveLength(1);
    const [first] = history?.updates ?? [];
    expect(first).toMatchObject({
      status: "applied",
      title: undefined,
      resolution: undefined,
      productSpec: undefined,
      description: { kind: "appended" },
    });
    if (first?.status !== "applied" || first.description.kind !== "appended")
      throw new Error("expected an appended description");
    expect(first.description.addendum).toMatch(/^Per the rules, “If Supreme/);
    expect(first.description.addendum).toMatch(
      /does not constitute a qualifying visit\.$/
    );
    expect(first.description.addendum).not.toContain("credible reporting.\n");
    expect(first.description.addendum).toContain("\n\nKim Jong Un’s train");
    // The Details description stays the original; the clarification is shown
    // once, in the update list.
    expect(history?.descriptionChanged).toBe(false);
    expect(history?.displayDescription).toBe(original?.description);
    expect(history?.titleChanged).toBe(false);
    expect(history?.outcomesChanged).toBe(false);
  });

  it("separates edits from a trailing addendum when the previous ending still matches", () => {
    const history = derive(
      update({
        description:
          description.replace("June 1, 2026", "June 8, 2026") +
          "\n\nThe final was rescheduled to June 8.",
      })
    );
    const [first] = history?.updates ?? [];
    if (first?.status !== "applied" || first.description.kind !== "edited")
      throw new Error("expected an edited description");
    expect(first.description.addendum).toBe(
      "The final was rescheduled to June 8."
    );
    expect(first.description.diff).toContainEqual({
      kind: "removed",
      text: "1, ",
    });
    expect(first.description.diff).toContainEqual({
      kind: "added",
      text: "8, ",
    });
    expect(history?.baseDescription).toBe(
      description.replace("June 1, 2026", "June 8, 2026")
    );
    expect(history?.descriptionChanged).toBe(true);
  });

  it("keeps a trailing addendum that ends with the same words as the previous description", () => {
    const previous =
      "This market resolves Yes if the team wins on June 1, 2026. Otherwise, this market will resolve to No at the close of the period.";
    const edited = previous.replace("June 1", "June 8");
    const addendum =
      "Clarification: an official announcement is sufficient; if none is made, this market will resolve to No at the close of the period.";
    const history = derivePolymarketV2RuleHistory(
      JSON.stringify({ ...rules, description: previous }) + stamp,
      [update({ description: `${edited}\n\n${addendum}` })]
    );
    const [first] = history?.updates ?? [];
    if (first?.status !== "applied" || first.description.kind !== "edited")
      throw new Error("expected an edited description");
    expect(first.description.addendum).toBe(addendum);
    expect(first.description.diff.at(-1)).toEqual({
      kind: "same",
      text: "2026. Otherwise, this market will resolve to No at the close of the period. ",
    });
    expect(history?.baseDescription).toBe(edited);
  });

  it("reports an edit without guessing an addendum when the ending changed", () => {
    const edited = description.replace(
      "official league website.",
      "league's official results page, or credible reporting."
    );
    const history = derive(update({ description: edited }));
    const [first] = history?.updates ?? [];
    expect(first).toMatchObject({
      status: "applied",
      description: { kind: "edited", diff: diffWords(description, edited) },
    });
    if (first?.status === "applied" && first.description.kind === "edited")
      expect(first.description.addendum).toBeUndefined();
    expect(history?.baseDescription).toBe(edited);
  });

  it("ignores whitespace and typographic quote and dash changes", () => {
    const history = derive(
      update({
        description: description.replace("\n\n", "\n \n").replace(" ", "  "),
      })
    );
    expect(history?.updates).toEqual([
      expect.objectContaining({ description: { kind: "unchanged" } }),
    ]);
    const quoted = derive(
      update({ description: description.replace("league", "“league”") })
    );
    expect(quoted?.updates[0]).toMatchObject({
      description: { kind: "edited" },
    });
    const normalized = derivePolymarketV2RuleHistory(
      JSON.stringify({ ...rules, description: 'The "official" site - only.' }) +
        stamp,
      [update({ description: "The “official” site – only." })]
    );
    expect(normalized?.updates[0]).toMatchObject({
      description: { kind: "unchanged" },
    });
  });

  it("flags title, outcome label and product spec changes while keeping omitted fields", () => {
    const history = derive(
      update({
        title: "Will the team win the 2026 final?",
        res_data: [
          [0, "No"],
          [1, "Yes"],
          [0.5, "50-50"],
        ],
        product_spec: "Spec v2",
      })
    );
    expect(history?.updates[0]).toMatchObject({
      status: "applied",
      description: { kind: "unchanged" },
      title: {
        previous: "Will the team win the final?",
        next: "Will the team win the 2026 final?",
      },
      resolution: {
        previous: expect.stringContaining("p3 corresponds to cancel") as string,
        next: expect.stringContaining("p3 corresponds to 50-50") as string,
      },
      productSpec: { previous: "", next: "Spec v2" },
    });
    expect(history?.effective).toMatchObject({
      title: "Will the team win the 2026 final?",
      description,
      productSpec: "Spec v2",
    });
    expect(history?.effective.outcomes?.find((o) => o.code === "p3")).toEqual({
      code: "p3",
      value: "0.5",
      label: "50-50",
    });
    expect(history).toMatchObject({
      titleChanged: true,
      outcomesChanged: true,
      descriptionChanged: true,
    });
    expect(history?.displayDescription).toContain("Spec v2");
  });

  it("applies multiple updates in order, comparing each with the version before it", () => {
    const first = description + "\n\nClarification one.";
    const second = first + "\n\nClarification two.";
    const history = derive(
      update({ description: first }),
      update({ title: "Renamed?" }),
      update({ description: second })
    );
    expect(history?.updates).toEqual([
      expect.objectContaining({
        description: { kind: "appended", addendum: "Clarification one." },
      }),
      expect.objectContaining({
        description: { kind: "unchanged" },
        title: { previous: rules.title, next: "Renamed?" },
      }),
      expect.objectContaining({
        description: { kind: "appended", addendum: "Clarification two." },
      }),
    ]);
    expect(history?.effective.description).toBe(second);
    expect(history?.effective.title).toBe("Renamed?");
    expect(history?.baseDescription).toBe(description);
  });

  it("keeps earlier clarifications out of the description after a later edit", () => {
    const first = description + "\n\nClarification one.";
    const edited = first.replace("June 1, 2026", "June 8, 2026");
    const history = derive(
      update({ description: first }),
      update({ description: edited + "\n\nClarification two." }),
      update({ description: edited.replace("official", "league's") })
    );
    expect(history?.updates[1]).toMatchObject({
      description: { kind: "edited", addendum: "Clarification two." },
    });
    expect(history?.updates[2]).toMatchObject({
      description: { kind: "edited" },
    });
    expect(history?.baseDescription).toBe(
      description
        .replace("June 1, 2026", "June 8, 2026")
        .replace("official", "league's")
    );
  });

  it("keeps unreadable updates raw and stops deriving effective rules after them", () => {
    const history = derive(
      update({ description: description + "\n\nFirst." }),
      "not json",
      update({ description: "Replacement description." }),
      update({ res_data: "not tuples" }),
      "[]"
    );
    expect(history?.complete).toBe(false);
    expect(history?.updates).toEqual([
      expect.objectContaining({ status: "applied" }),
      { status: "unreadable" },
      expect.objectContaining({
        status: "unverified",
        description: "Replacement description.",
      }),
      expect.objectContaining({
        status: "unverified",
        resolution: "not tuples",
      }),
      { status: "unreadable" },
    ]);
    expect(history?.effective.description).toBe(description + "\n\nFirst.");
  });

  it("treats updates that would break the rules as unreadable", () => {
    for (const bad of [
      update({ title: "" }),
      update({ description: 42 }),
      update({ res_data: [[0, "No"]] }),
      update({ product_spec: null }),
      update({ other: "field" }),
    ]) {
      const history = derive(bad);
      expect(history?.complete).toBe(false);
      expect(history?.updates).toEqual([{ status: "unreadable" }]);
    }
  });

  it("treats a non-string res_data as unreadable when the original res_data is text", () => {
    const textRules = { ...rules, type: undefined, res_data: "p1: 0, p2: 1." };
    const history = derivePolymarketV2RuleHistory(
      JSON.stringify(textRules) + stamp,
      [
        update({
          res_data: [
            [0, "No"],
            [1, "Yes"],
          ],
        }),
      ]
    );
    expect(history?.complete).toBe(false);
    expect(history?.updates).toEqual([{ status: "unreadable" }]);
    expect(history?.effective.resData).toBe("p1: 0, p2: 1.");
    const stillText = derivePolymarketV2RuleHistory(
      JSON.stringify(textRules) + stamp,
      [update({ res_data: "p1: 0, p2: 1, p3: 0.5." })]
    );
    expect(stillText?.complete).toBe(true);
  });

  it("applies updates to V2 rules without text res_data", () => {
    const clarified = description + "\n\nClarification.";
    const { res_data: _omitted, ...withoutResData } = {
      ...rules,
      type: undefined,
    };
    const missing = derivePolymarketV2RuleHistory(
      JSON.stringify(withoutResData) + stamp,
      [update({ description: clarified })]
    );
    expect(missing?.complete).toBe(true);
    expect(missing?.updates).toEqual([
      expect.objectContaining({
        status: "applied",
        description: { kind: "appended", addendum: "Clarification." },
      }),
    ]);
    expect(missing?.effective.description).toBe(clarified);

    // Non-Type-1 rules whose res_data isn't text (unsupported shape).
    const nonText = derivePolymarketV2RuleHistory(
      JSON.stringify({ ...rules, type: 2 }) + stamp,
      [
        update({ description: clarified }),
        update({
          res_data: [
            [0, "No"],
            [1, "Yes"],
          ],
        }),
      ]
    );
    expect(nonText?.complete).toBe(true);
    expect(nonText?.updates.map(({ status }) => status)).toEqual([
      "applied",
      "applied",
    ]);
    expect(nonText?.effective.description).toBe(clarified);
  });

  it("reports published changes the readable view cannot show", () => {
    const kjuHistory = derivePolymarketV2RuleHistory(
      kju.ancillaryData,
      kju.updates.map(({ update }) => update)
    );
    expect(kjuHistory?.updates[0]).toMatchObject({ unshownFields: undefined });

    const typeChange = derive(update({ type: 2, title: rules.title }));
    expect(typeChange?.updates[0]).toMatchObject({
      status: "applied",
      description: { kind: "unchanged" },
      unshownFields: ["type"],
    });
    expect(typeChange?.hasChanges).toBe(true);
    // The same value again is not a change.
    expect(
      derive(
        update({ type: 2, title: rules.title }),
        update({ type: 2, title: rules.title })
      )?.updates[1]
    ).toMatchObject({ unshownFields: undefined });
    // Key order and unchanged extra fields are not changes.
    expect(
      derive(update({ title: rules.title, integration_id: "123" }))?.updates[0]
    ).toMatchObject({ unshownFields: undefined });

    // Non-text res_data on a non-Type-1 market renders as blank text on both
    // sides, so its change is reported as unshown.
    const nonText = derivePolymarketV2RuleHistory(
      JSON.stringify({ ...rules, type: 2 }) + stamp,
      [
        update({
          res_data: [
            [0, "No"],
            [1, "Yes"],
          ],
        }),
      ]
    );
    expect(nonText?.updates[0]).toMatchObject({
      resolution: undefined,
      unshownFields: ["res_data"],
    });
    expect(nonText?.hasChanges).toBe(true);
    // Reordered Type 1 tuples mean the same outcomes, so nothing changed.
    const reordered = derive(
      update({
        res_data: [
          [0.5, "cancel"],
          [1, "Yes"],
          [0, "No"],
        ],
      })
    );
    expect(reordered?.updates[0]).toMatchObject({
      resolution: undefined,
      unshownFields: undefined,
    });
    expect(reordered?.hasChanges).toBe(false);
    // A rendered Type 1 outcome change is not.
    expect(
      derive(
        update({
          res_data: [
            [0, "No"],
            [1, "Yes"],
            [0.5, "50-50"],
          ],
        })
      )?.updates[0]
    ).toMatchObject({ unshownFields: undefined });
  });

  it("reports whether any update changed something", () => {
    expect(derive(update({ description }))?.hasChanges).toBe(false);
    expect(
      derive(update({ title: rules.title }), update({ product_spec: "" }))
        ?.hasChanges
    ).toBe(false);
    expect(derive(update({ title: "New?" }))?.hasChanges).toBe(true);
  });

  it("compares outcome labels by p-code, including swaps and removals", () => {
    expect(
      comparePolymarketV2Outcomes(derive(update({ title: "New?" })))
    ).toBeUndefined();
    const swapped = comparePolymarketV2Outcomes(
      derive(
        update({
          res_data: [
            [0, "Yes"],
            [1, "No"],
          ],
        })
      )
    );
    expect(swapped).toEqual([
      {
        code: "p1",
        value: "0",
        label: "Yes",
        originalLabel: "No",
        status: "relabeled",
      },
      {
        code: "p2",
        value: "1",
        label: "No",
        originalLabel: "Yes",
        status: "relabeled",
      },
      {
        code: "p3",
        value: "0.5",
        label: "cancel",
        status: "removed",
        originalLabel: "cancel",
      },
    ]);
    const added = comparePolymarketV2Outcomes(
      derivePolymarketV2RuleHistory(
        JSON.stringify({ ...rules, res_data: rules.res_data.slice(0, 2) }) +
          stamp,
        [update({ res_data: rules.res_data })]
      )
    );
    expect(added?.find(({ code }) => code === "p3")?.status).toBe("added");
    // Incomplete histories never claim a label change.
    expect(
      comparePolymarketV2Outcomes(
        derive(
          update({
            res_data: [
              [0, "Yes"],
              [1, "No"],
            ],
          }),
          "bad"
        )
      )
    ).toBeUndefined();
  });

  it("chooses the vote-input warning for the kind of outcome change", () => {
    expect(getPolymarketV2VoteWarning(undefined)).toBeUndefined();
    expect(
      getPolymarketV2VoteWarning(derive(update({ title: "New?" })))
    ).toBeUndefined();
    expect(
      getPolymarketV2VoteWarning(
        derive(
          update({
            res_data: [
              [0, "Yes"],
              [1, "No"],
            ],
          })
        )
      )
    ).toMatchObject({ kind: "outcomes" });
    // Text res_data has no parsed outcomes, but options can still come from it.
    const textRules = {
      ...rules,
      type: undefined,
      res_data: "p1: 0, p2: 1. Where p1 corresponds to No, p2 to Yes.",
    };
    expect(
      getPolymarketV2VoteWarning(
        derivePolymarketV2RuleHistory(JSON.stringify(textRules) + stamp, [
          update({
            res_data: "p1: 0, p2: 1. Where p1 corresponds to Yes, p2 to No.",
          }),
        ])
      )
    ).toEqual({ kind: "resolution" });
    expect(
      getPolymarketV2VoteWarning(
        derivePolymarketV2RuleHistory(JSON.stringify(textRules) + stamp, [
          update({ description: description + "\n\nClarification." }),
        ])
      )
    ).toBeUndefined();
    expect(getPolymarketV2VoteWarning(derive("bad"))).toEqual({
      kind: "unreadable",
    });
  });

  it("returns undefined for non-V2 ancillary data", () => {
    expect(
      derivePolymarketV2RuleHistory("q: title: Old style", ["x"])
    ).toBeUndefined();
  });
});

describe("diffWords", () => {
  const join = (segments: DiffSegment[]) =>
    segments.map(({ kind, text }) => `${kind}:${text}`);

  it("diffs only the changed middle of long texts", () => {
    const words = Array.from({ length: 6000 }, (_, index) => `w${index}`);
    const before = words.join(" ");
    const after = before.replace("w3000 ", "changed inserted ");
    // 6001 x 6002 word pairs would exceed the LCS cell cap without trimming.
    const segments = diffWords(before, after);
    expect(segments.filter(({ kind }) => kind !== "same")).toEqual([
      { kind: "removed", text: "w3000 " },
      { kind: "added", text: "changed inserted " },
    ]);
    expect(
      segments
        .filter(({ kind }) => kind !== "removed")
        .map(({ text }) => text)
        .join("")
    ).toBe(after);
  });

  it("keeps separators between the trimmed prefix, middle and suffix", () => {
    expect(join(diffWords("a b c d", "a x c d"))).toEqual([
      "same:a ",
      "removed:b ",
      "added:x ",
      "same:c d",
    ]);
    expect(join(diffWords("a b", "a b c"))).toEqual(["same:a b ", "added:c"]);
    expect(join(diffWords("a b c", "b c"))).toEqual(["removed:a ", "same:b c"]);
  });

  it("keeps an addendum that repeats the previous ending after that ending", () => {
    expect(join(diffWords("a b end", "a x end y end"))).toEqual([
      "same:a ",
      "removed:b ",
      "added:x ",
      "same:end ",
      "added:y end",
    ]);
  });
});
