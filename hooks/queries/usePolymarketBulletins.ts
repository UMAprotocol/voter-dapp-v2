import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import {
  derivePolymarketV2RuleHistory,
  type PolymarketV2RuleHistory,
} from "lib/polymarket-v2-rule-updates";
import { decodeHexString } from "helpers/web3/decodeHexString";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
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

function withV2Rules(
  decodedAncillaryData: string,
  bulletins: Bulletin[]
): PolymarketBulletins {
  const v2Rules = derivePolymarketV2RuleHistory(
    decodedAncillaryData,
    bulletins.map(({ update }) => update)
  );
  return {
    bulletins: bulletins.map((bulletin, index) => ({
      ...bulletin,
      v2: v2Rules?.updates[index],
    })),
    v2Rules,
  };
}

export function usePolymarketBulletins(
  ancillaryData?: string,
  identifier?: string,
  // Per observer: callers that share this query can poll less often.
  { refetchInterval = 30_000, staleTime = 0 } = {}
) {
  const decoded = ancillaryData ? decodeHexString(ancillaryData) : "";
  const isV2 = Boolean(decoded && parsePolymarketV2AncillaryData(decoded));
  // Structural sharing keeps the raw result's reference when a refetch returns
  // the same updates, so `select` (stable per request) skips re-deriving.
  const select = useCallback(
    (raw: { bulletins: Bulletin[]; isV2: boolean } | undefined) =>
      raw &&
      (raw.isV2
        ? withV2Rules(decoded, raw.bulletins)
        : { bulletins: raw.bulletins }),
    [decoded]
  );
  return useQuery({
    queryKey: ["polymarketBulletins", ancillaryData, identifier, isV2],
    queryFn: async () => {
      if (!ancillaryData) return;
      if (!isV2)
        return {
          bulletins: await getPolymarketBulletins(ancillaryData),
          isV2,
        };
      const response = await fetch("/api/polymarket-v2-rule-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, ancillaryData }),
      });
      if (!response.ok)
        throw new Error("Polymarket V2 rule updates are unavailable");
      return { ...s.create(await response.json(), updateResponse), isV2 };
    },
    select,
    enabled: !!ancillaryData && (!isV2 || !!identifier),
    refetchInterval,
    staleTime,
  });
}
