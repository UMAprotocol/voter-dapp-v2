import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import {
  derivePolymarketV2RuleHistory,
  type PolymarketV2RuleHistory,
} from "lib/polymarket-v2-rule-updates";
import { decodeHexString } from "helpers/web3/decodeHexString";
import { useQuery } from "@tanstack/react-query";
import {
  getPolymarketBulletins,
  type Bulletin,
} from "web3/queries/getPolymarketBulletins";
import * as s from "superstruct";

const updateResponse = s.type({
  bulletins: s.array(s.type({ timestamp: s.number(), update: s.string() })),
});

export type PolymarketBulletins = {
  bulletins: Bulletin[];
  /** Effective V2 rules; display only, never used for voting. */
  v2Rules?: PolymarketV2RuleHistory;
};

export function usePolymarketBulletins(
  ancillaryData?: string,
  identifier?: string
) {
  const isV2 = Boolean(
    ancillaryData &&
      parsePolymarketV2AncillaryData(decodeHexString(ancillaryData))
  );
  return useQuery({
    queryKey: ["polymarketBulletins", ancillaryData, identifier, isV2],
    queryFn: async (): Promise<PolymarketBulletins | undefined> => {
      if (!ancillaryData) return;
      if (!isV2)
        return { bulletins: await getPolymarketBulletins(ancillaryData) };
      const response = await fetch("/api/polymarket-v2-rule-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, ancillaryData }),
      });
      if (!response.ok)
        throw new Error("Polymarket V2 rule updates are unavailable");
      const { bulletins } = s.create(await response.json(), updateResponse);
      const v2Rules = derivePolymarketV2RuleHistory(
        decodeHexString(ancillaryData),
        bulletins.map(({ update }) => update)
      );
      return {
        bulletins: bulletins.map((bulletin, index) => ({
          ...bulletin,
          v2: v2Rules?.updates[index],
        })),
        v2Rules,
      };
    },
    enabled: !!ancillaryData && (!isV2 || !!identifier),
    refetchInterval: 30_000,
  });
}
