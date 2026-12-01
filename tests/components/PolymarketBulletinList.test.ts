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
