import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import kju from "../lib/fixtures/polymarket-v2-kju-rule-update.json";
import { derivePolymarketV2RuleHistory } from "lib/polymarket-v2-rule-updates";
import { BulletinList } from "components/PolymarketBulletin/PolymarketBulletinList";
import type { Bulletin } from "web3/queries/getPolymarketBulletins";

vi.mock("public/assets/icons/polymarket.svg", () => ({ default: () => null }));
vi.mock("public/assets/icons/pin.svg", () => ({ default: () => null }));

const render = (bulletins: Bulletin[]) =>
  renderToStaticMarkup(React.createElement(BulletinList, { bulletins }));
const decode = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

describe("BulletinList", () => {
  it("shows the Kim Jong Un clarification as text, not rules JSON", () => {
    const history = derivePolymarketV2RuleHistory(
      kju.ancillaryData,
      kju.updates.map(({ update }) => update)
    );
    const text = decode(
      render(kju.updates.map((b, i) => ({ ...b, v2: history?.updates[i] })))
    );
    expect(text).toContain("Per the rules, “If Supreme Leader");
    expect(text).toContain("does not constitute a qualifying visit.");
    expect(text).not.toContain('{"title"');
    expect(text).not.toContain("\\n");
    expect(text).not.toContain("The primary resolution source");
  });

  it("shows edits as a shortened word diff and lists outcome changes", () => {
    const rules = JSON.parse(
      kju.ancillaryData.slice(0, kju.ancillaryData.lastIndexOf("}") + 1)
    ) as { description: string };
    const edited = rules.description.replace("terrestrial", "land");
    const update = JSON.stringify({
      description: edited,
      res_data: [
        [0, "No"],
        [1, "Yes"],
        [0.5, "50-50"],
      ],
    });
    const history = derivePolymarketV2RuleHistory(kju.ancillaryData, [update]);
    const html = render([{ timestamp: 1, update, v2: history?.updates[0] }]);
    expect(html).toContain("<del");
    expect(html).toContain("terrestrial");
    expect(html).toContain("land");
    expect(html).toContain("…");
    expect(decode(html)).toContain("Outcomes changed:");
    expect(decode(html)).toContain("50-50");
    expect(decode(html)).not.toContain('"res_data"');
  });

  it("links URLs in appended clarifications and description diffs", () => {
    const history = derivePolymarketV2RuleHistory(
      kju.ancillaryData,
      kju.updates.map(({ update }) => update)
    );
    const html = render(
      kju.updates.map((b, i) => ({ ...b, v2: history?.updates[i] }))
    );
    expect(html).toContain(
      'href="https://www.france24.com/en/live-news/20261201-north-korea-s-kim-jong-un-in-china-for-state-visit-with-xi"'
    );
    expect(html).toContain('rel="noreferrer"');
    // The closing parenthesis is not part of the link.
    expect(html).toMatch(/xi<\/a>\)/);
  });

  it("shows the update as published when it changes a field it cannot render", () => {
    const rules = JSON.parse(
      kju.ancillaryData.slice(0, kju.ancillaryData.lastIndexOf("}") + 1)
    ) as { title: string };
    const update = JSON.stringify({ title: rules.title, type: 2 });
    const history = derivePolymarketV2RuleHistory(kju.ancillaryData, [update]);
    const text = decode(
      render([{ timestamp: 1, update, v2: history?.updates[0] }])
    );
    expect(text).toContain("This update also changed type");
    expect(text).toContain('"type":2');
    expect(text).not.toContain("did not change the rules");
  });

  it("shows unreadable V2 updates and V1 bulletins as published", () => {
    const text = decode(
      render([
        { timestamp: 1, update: "Plain V1 clarification" },
        { timestamp: 2, update: "{broken", v2: { status: "unreadable" } },
      ])
    );
    expect(text).toContain("Plain V1 clarification");
    expect(text).toContain("{broken");
    expect(text).toContain("could not be read as Polymarket rules");
  });
});
