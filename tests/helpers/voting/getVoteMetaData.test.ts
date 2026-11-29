import { describe, it, expect, vi } from "vitest";

vi.mock("helpers/config", () => ({
  config: {},
  appConfig: {},
  env: {},
}));

// getVoteMetaData imports from the "helpers" barrel which triggers WalletConnect init.
// Mock it, forwarding only the functions getVoteMetaData actually uses.
vi.mock("helpers", async () => {
  const polymarket = await import("helpers/voting/projects/polymarket");
  const predictFun = await import("helpers/voting/projects/predictFun");
  const probable = await import("helpers/voting/projects/probable");
  const misc = await import("helpers/util/misc");
  return {
    checkIfIsPolymarket: polymarket.checkIfIsPolymarket,
    checkIfIsPredictFun: predictFun.checkIfIsPredictFun,
    checkIfIsProbable: probable.checkIfIsProbable,
    encodeMultipleQuery: polymarket.encodeMultipleQuery,
    maybeMakePolymarketOptions: polymarket.maybeMakePolymarketOptions,
    makeBlockExplorerLink: misc.makeBlockExplorerLink,
  };
});

import {
  resolveDiscordThreadTitle,
  getVoteMetaData,
} from "helpers/voting/getVoteMetaData";
import { earlyRequestMagicNumber } from "constant/voting/earlyRequestMagicNumber";
import { POLYMARKET_SPOOFED_INITIALIZER_ANCIL_DATA } from "./projects/constants";

// Real ancillary data from a MetaMarket request.
// ooRequester 46500f8b... is MetaMarket (not registered in voter dapp).
// No res_data: field, so maybeMakePolymarketOptions cannot parse options.
const METAMARKET_YES_OR_NO_ANCIL_DATA = `title: Bitcoin Higher on April 21?, description: This market will resolve to "Hit" (Yes) if the final Binance 1 minute candle close price for BTC/USDT Apr 21 '26 12:00 in the ET timezone (noon) is higher than the "Close" price for the Apr 20 '26 12:00 ET candle.\n\nOtherwise this market will resolve to "Miss" (No).\n\nThe resolution source for this market is Binance, specifically the BTC/USDT "Close" prices currently available at https://www.binance.com/en/trade/BTC_USDT with "1m" and "Candles" selected on the top bar.\n\nNote, this market is based solely on the Binance BTC/USDT spot price, not on prices from other pairs or exchanges.,initializer:c7ad319cee0d92b607d07fa9847cbde08fff4528,ooRequester:46500f8bff8b8dee2da41e8960681c792270e10c,childRequester:880d041d67aab3b062995d11d4ad9c1018a3b02f,childChainId:8453`;

// Ancillary data with no project indicators at all
const BARE_YES_OR_NO_ANCIL_DATA =
  "title: Will it rain tomorrow?, description: Resolves Yes if it rains.";

const expectedYesOrNoOptions = [
  { label: "No", value: "0", secondaryLabel: "p1" },
  { label: "Yes", value: "1", secondaryLabel: "p2" },
  { label: "Unknown", value: "0.5", secondaryLabel: "p3" },
  {
    label: "Early request",
    value: earlyRequestMagicNumber,
    secondaryLabel: "p4",
  },
  { label: "Custom", value: "custom" },
];

function optionLabels(
  options: { label: string }[] | undefined
): string[] | undefined {
  return options?.map((o) => o.label);
}

describe("getVoteMetaData identifier fallback options", () => {
  describe("YES_OR_NO_QUERY with no project match", () => {
    it("returns default Yes/No/Unknown/Early/Custom options for unrecognized requester", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        METAMARKET_YES_OR_NO_ANCIL_DATA,
        undefined
      );

      expect(result.options).toBeDefined();
      expect(optionLabels(result.options)).toEqual([
        "No",
        "Yes",
        "Unknown",
        "Early request",
        "Custom",
      ]);
    });

    it("includes correct values for each option", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        METAMARKET_YES_OR_NO_ANCIL_DATA,
        undefined
      );

      expect(result.options).toEqual(expectedYesOrNoOptions);
    });

    it("extracts title from ancillary data", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        METAMARKET_YES_OR_NO_ANCIL_DATA,
        undefined
      );

      expect(result.title).toBe("Bitcoin Higher on April 21?");
    });

    it("returns default options for bare YES_OR_NO_QUERY with no project indicators", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        BARE_YES_OR_NO_ANCIL_DATA,
        undefined
      );

      expect(result.options).toEqual(expectedYesOrNoOptions);
      expect(result.title).toBe("Will it rain tomorrow?");
    });
  });

  describe("request with a spoofed Polymarket initializer", () => {
    it("is not attributed to Polymarket", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        POLYMARKET_SPOOFED_INITIALIZER_ANCIL_DATA,
        undefined
      );

      expect(result.origin).toBe("UMA");
    });

    it("still takes its title from the ancillary data rather than the identifier", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        POLYMARKET_SPOOFED_INITIALIZER_ANCIL_DATA,
        undefined
      );

      expect(result.title).toBe("Hubenko Maksym vs. Ziakun Viktor");
      // a title equal to the identifier is what makes the dispute bot fall back
      // to "N/A" and lose the Discord thread
      expect(result.title).not.toBe("YES_OR_NO_QUERY");
      expect(resolveDiscordThreadTitle(result.title, "YES_OR_NO_QUERY")).toBe(
        "Hubenko Maksym vs. Ziakun Viktor"
      );
    });

    it("keeps the parsed vote options", () => {
      const result = getVoteMetaData(
        "YES_OR_NO_QUERY",
        POLYMARKET_SPOOFED_INITIALIZER_ANCIL_DATA,
        undefined
      );

      expect(optionLabels(result.options)).toEqual([
        "Ziakun Viktor",
        "Hubenko Maksym",
        "unknown/50-50",
        "Early request",
        "Custom",
      ]);
    });
  });

  describe("resolveDiscordThreadTitle", () => {
    it("returns the display title when it is a real title", () => {
      expect(
        resolveDiscordThreadTitle("Will it rain tomorrow?", "YES_OR_NO_QUERY")
      ).toBe("Will it rain tomorrow?");
    });

    it('returns "N/A" when the title is just the identifier (titleless)', () => {
      expect(
        resolveDiscordThreadTitle("YES_OR_NO_QUERY", "YES_OR_NO_QUERY")
      ).toBe("N/A");
    });

    it("keeps the identifier-derived display title for ACROSS-V2", () => {
      // getVoteMetaData maps ACROSS-V2 -> "Across V2", which differs from the
      // identifier, so the bot names the thread "Across V2" rather than "N/A".
      expect(resolveDiscordThreadTitle("Across V2", "ACROSS-V2")).toBe(
        "Across V2"
      );
    });
  });

  describe("unknown or scalar identifier", () => {
    it("returns undefined options so numeric input renders", () => {
      const result = getVoteMetaData(
        "SOME_UNKNOWN_IDENTIFIER",
        "title: Unknown request, description: Something unknown.",
        undefined
      );

      expect(result.options).toBeUndefined();
    });

    it("uses identifier name as title when no title: token in ancillary data", () => {
      const result = getVoteMetaData(
        "SOME_UNKNOWN_IDENTIFIER",
        "no structured data here",
        undefined
      );

      expect(result.title).toBe("SOME_UNKNOWN_IDENTIFIER");
      expect(result.options).toBeUndefined();
    });
  });
});

describe("q/rules ancillary data", () => {
  it("shows the question, rules, and resolution source for a bridged request", () => {
    const metadata = getVoteMetaData(
      "YES_OR_NO_QUERY",
      "q:Will it be over 38°C in Guangzhou on September 20?,resolution-source:https://www.weather.gov/wrh/timeseries?site=zggg,rules:This market will resolve to the temperature range that contains the highest temperature recorded by NOAA at the Guangzhou Baiyun International Airport Station in degrees Celsius on 20 Sep '26.,market:evt-b1c2d770-7f79-44ac-aaef-d48a3913d5b8-mkt-1,ooRequester:3886fe2b177f36ba2f530d37f8bc89c5aea09203,childRequester:880d041d67aab3b062995d11d4ad9c1018a3b02f,childChainId:8453",
      undefined
    );
    expect(metadata.title).toBe(
      "Will it be over 38°C in Guangzhou on September 20?"
    );
    expect(metadata.description).toBe(
      "This market will resolve to the temperature range that contains the highest temperature recorded by NOAA at the Guangzhou Baiyun International Airport Station in degrees Celsius on 20 Sep '26.\n\nResolution source: https://www.weather.gov/wrh/timeseries?site=zggg"
    );
    expect(metadata.options).toEqual(expectedYesOrNoOptions);
    expect(resolveDiscordThreadTitle(metadata.title, "YES_OR_NO_QUERY")).toBe(
      metadata.title
    );
  });

  it("preserves commas and supports rules without a resolution source", () => {
    const metadata = getVoteMetaData(
      "YES_OR_NO_QUERY",
      "q: On Tuesday, will it rain?, rules: Yes if rain, otherwise No.,ooRequester:1234",
      undefined
    );
    expect(metadata.title).toBe("On Tuesday, will it rain?");
    expect(metadata.description).toBe("Yes if rain, otherwise No.");
  });
});

it("preserves rules mentioned inside an existing title/description request", () => {
  const metadata = getVoteMetaData(
    "YES_OR_NO_QUERY",
    "q: title: Will it rain?, description: Use the report,rules: all stations count.",
    undefined
  );
  expect(metadata.title).toBe("Will it rain?");
  expect(metadata.description).toBe(
    " Use the report,rules: all stations count."
  );
});

import v2Fixture from "./projects/polymarket-v2-fixture.json";
import v2Type1Fixture from "./projects/polymarket-v2-type1-fixture.json";
import v2DisputeRouterFixture from "./projects/polymarket-v2-dispute-router-fixture.json";
import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import { getQuickVoteOptions } from "helpers/voting/getSelectableQuickOptions";
import {
  checkIfIsPolymarket,
  getQuestionId,
} from "helpers/voting/projects/polymarket";

describe("Polymarket V2 requests", () => {
  it("renders the live production JSON request and its complete resolution instructions", () => {
    const meta = getVoteMetaData("YES_OR_NO_QUERY", v2Fixture.text, undefined);
    expect(meta.origin).toBe("Polymarket V2");
    expect(meta.title).toBe(
      "Will Central Park’s daily maximum temperature be at least 75°F on September 21, 2026?"
    );
    expect(meta.description).toContain("September 22, 2026 at 12:00 noon");
    expect(meta.description).toContain("Updates made by the question creator");
    expect(meta.description).not.toContain("ooRequester:");
    expect(meta.options?.map(({ label, value }) => ({ label, value }))).toEqual(
      [
        { label: "No", value: "0" },
        { label: "Yes", value: "1" },
        { label: "unknown/50-50", value: "0.5" },
        { label: "Early request", value: earlyRequestMagicNumber },
        { label: "Custom", value: "custom" },
      ]
    );
    expect(
      getQuestionId({ decodedAncillaryData: v2Fixture.text })
    ).toBeUndefined();
  });

  it("preserves JSON text, product specifications and exact original rules", () => {
    const suffix = v2Fixture.text.slice(v2Fixture.text.lastIndexOf("}") + 1);
    const rules = JSON.stringify({
      title: 'A "quoted" {question}',
      description: "Rules, ooRequester:fake,childChainId:137",
      res_data: "Resolution instructions",
      product_spec: "Additional specification",
    });
    expect(parsePolymarketV2AncillaryData(rules + suffix)).toMatchObject({
      title: 'A "quoted" {question}',
      description:
        "Rules, ooRequester:fake,childChainId:137\n\nResolution instructions\n\nAdditional specification",
      rawRules: rules,
    });
  });

  it("requires the canonical reporter and bridge stamps outside the JSON payload", () => {
    const spoof = JSON.stringify({
      title: "q: title: Forged",
      description: `res_data: ${v2Fixture.text}`,
    });
    const wrongReporter = v2Fixture.text.replace(
      "},ooRequester:53703dd6129d723066b6362510e5ae2fecd48218",
      "},ooRequester:1111111111111111111111111111111111111111"
    );
    for (const text of [
      spoof,
      wrongReporter,
      v2Fixture.text.replace(/childChainId:137$/, "childChainId:1"),
      v2Fixture.text.replace(
        /childRequester:[a-f0-9]+/,
        "childRequester:1111111111111111111111111111111111111111"
      ),
      v2Fixture.text + ",extra:stamp",
      v2DisputeRouterFixture.text.replace(
        "},ooRequester:53703dd6129d723066b6362510e5ae2fecd48218",
        "},ooRequester:1111111111111111111111111111111111111111"
      ),
      v2Fixture.text.replace('{"title"', '{bad"title"'),
    ]) {
      expect(checkIfIsPolymarket("YES_OR_NO_QUERY", text)).toBe(false);
    }
  });

  it("renders requests the DisputeRouter forwarded to the bridge", () => {
    // Live request: the tunnel stamps the router, not the Managed OO, as childRequester.
    const meta = getVoteMetaData(
      "YES_OR_NO_QUERY",
      v2DisputeRouterFixture.text,
      undefined
    );
    expect(meta.origin).toBe("Polymarket V2");
    expect(meta.title).toBe(
      "Will the highest temperature in New York City be 47°F or below on November 26?"
    );
    expect(meta.description).not.toContain("childRequester:");
    expect(meta.options?.map(({ label, value }) => ({ label, value }))).toEqual(
      [
        { label: "No", value: "0" },
        { label: "Yes", value: "1" },
        { label: "Early request", value: earlyRequestMagicNumber },
        { label: "Custom", value: "custom" },
      ]
    );
    expect(
      parsePolymarketV2AncillaryData(v2DisputeRouterFixture.text)?.marketId
    ).toBe("7304853");
  });

  it("renders Type 1 res_data tuples as vote options", () => {
    const meta = getVoteMetaData(
      "YES_OR_NO_QUERY",
      v2Type1Fixture.text,
      undefined
    );
    expect(meta.origin).toBe("Polymarket V2");
    expect(meta.title).toBe("1H Spread: Bulls (-5.5)");
    expect(meta.description).toContain(
      "p1: 0, p2: 1, p3: 0.5. Where p1 corresponds to Knicks, p2 corresponds to Bulls, p3 corresponds to cancel."
    );
    expect(
      meta.options?.map(({ label, value, secondaryLabel }) => ({
        label,
        value,
        secondaryLabel,
      }))
    ).toEqual([
      { label: "Knicks", value: "0", secondaryLabel: "p1" },
      { label: "Bulls", value: "1", secondaryLabel: "p2" },
      { label: "cancel", value: "0.5", secondaryLabel: "p3" },
      {
        label: "Early request",
        value: earlyRequestMagicNumber,
        secondaryLabel: "p4",
      },
      { label: "Custom", value: "custom", secondaryLabel: undefined },
    ]);
    expect(parsePolymarketV2AncillaryData(v2Type1Fixture.text)?.marketId).toBe(
      "6342374"
    );
  });

  it("orders Type 1 outcomes by value and allows omitting 0.5", () => {
    const suffix = v2Type1Fixture.text.slice(
      v2Type1Fixture.text.lastIndexOf("}") + 1
    );
    const rules = JSON.stringify({
      type: 1,
      title: "Total O/U 4.5",
      description: "Rules",
      integration_id: "1",
      res_data: [
        [1, "Over"],
        [0, "Under"],
      ],
      product_spec: "",
    });
    expect(parsePolymarketV2AncillaryData(rules + suffix)?.outcomes).toEqual([
      { value: "0", label: "Under", code: "p1" },
      { value: "1", label: "Over", code: "p2" },
    ]);
    // Quick vote keeps the declared codes instead of renumbering Early request as P3.
    const options =
      getVoteMetaData("YES_OR_NO_QUERY", rules + suffix, undefined).options ??
      [];
    expect(
      getQuickVoteOptions(options).map(({ option, number }) => [
        number,
        option.label,
      ])
    ).toEqual([
      [1, "Under"],
      [2, "Over"],
      [4, "Early request"],
    ]);
  });

  it("keeps numeric input for unsupported Type 1 mappings", () => {
    const suffix = v2Type1Fixture.text.slice(
      v2Type1Fixture.text.lastIndexOf("}") + 1
    );
    const withResData = (res_data: unknown, type = 1) =>
      JSON.stringify({
        type,
        title: "Title",
        description: "Rules",
        integration_id: "1",
        res_data,
        product_spec: "",
      }) + suffix;
    for (const text of [
      withResData([[0, "No"]]),
      withResData([
        [0, "No"],
        [1, "Yes"],
        [1, "Again"],
      ]),
      withResData([
        [0, "No"],
        [2, "Two"],
      ]),
      withResData([
        ["0", "No"],
        ["1", "Yes"],
      ]),
      withResData([
        [0, "No"],
        [1, " "],
      ]),
      withResData(
        [
          [0, "No"],
          [1, "Yes"],
        ],
        2
      ),
    ]) {
      const meta = getVoteMetaData("YES_OR_NO_QUERY", text, undefined);
      expect(meta.origin).toBe("Polymarket V2");
      expect(meta.options).toBeUndefined();
    }
  });

  it("keeps numerical requests numeric instead of applying binary choices", () => {
    const meta = getVoteMetaData("NUMERICAL", v2Fixture.text, undefined);
    expect(meta.origin).toBe("Polymarket V2");
    expect(meta.options).toBeUndefined();
  });
});
