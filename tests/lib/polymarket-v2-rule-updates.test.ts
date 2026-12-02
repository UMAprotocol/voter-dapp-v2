import { describe, expect, it } from "vitest";
import kju from "./fixtures/polymarket-v2-kju-rule-update.json";
import { derivePolymarketV2RuleHistory } from "lib/polymarket-v2-rule-updates";
import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import { diffWords } from "lib/text-diff";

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

  it("returns undefined for non-V2 ancillary data", () => {
    expect(
      derivePolymarketV2RuleHistory("q: title: Old style", ["x"])
    ).toBeUndefined();
  });
});
