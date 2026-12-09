import { hexString } from "helpers/validators";
import { NextApiRequest, NextApiResponse } from "next";
import {
  type,
  optional,
  pattern,
  string,
  array,
  unknown,
  is,
  Infer,
} from "superstruct";
import { buildSearchParams } from "helpers/util/buildSearchParams";
import { handleApiError, HttpError } from "./_utils/errors";
import { validateQueryParams } from "./_utils/validation";

const querySchema = type({
  questionId: optional(hexString()),
  marketId: optional(pattern(string(), /^\d+$/)),
});

const marketSchema = type({
  id: optional(unknown()),
  events: optional(array(type({ slug: optional(unknown()) }))),
});
type Market = Infer<typeof marketSchema>;

// eslint-disable-next-line @typescript-eslint/require-await
export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse
) {
  try {
    const query = validateQueryParams(request.query, querySchema);
    response.setHeader("Cache-Control", "no-store");
    const questionId = query?.questionId;
    const marketId = query?.marketId;

    if (Boolean(questionId) === Boolean(marketId)) {
      throw new HttpError({
        statusCode: 400,
        msg: "Supply exactly one questionId or marketId",
      });
    }

    const baseUrl = "https://gamma-api.polymarket.com/markets";

    async function fetchMarkets(params: Record<string, string>) {
      const res = await fetch(`${baseUrl}?${buildSearchParams(params)}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok)
        throw new HttpError({
          statusCode: 502,
          msg: "Unable to reach Polymarket gamma API",
        });
      const payload: unknown = await res.json();
      return Array.isArray(payload)
        ? payload.filter((m): m is Market => is(m, marketSchema))
        : [];
    }

    // the list endpoint omits closed markets unless asked for them explicitly
    async function fetchOpenAndClosedMarkets(params: Record<string, string>) {
      const results = await Promise.allSettled([
        fetchMarkets(params),
        fetchMarkets({ ...params, closed: "true" }),
      ]);
      if (results.every((r) => r.status === "rejected")) {
        throw new HttpError({
          statusCode: 502,
          msg: "Unable to reach Polymarket gamma API",
        });
      }
      return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    }

    if (marketId) {
      // `/markets/{id}` does not include `events`, so look the market up
      // through the list endpoint, which does
      const markets = await fetchOpenAndClosedMarkets({ id: marketId });
      const market = markets.find((m) => String(m.id) === marketId);
      if (markets.length > 0 && !market) {
        throw new HttpError({
          statusCode: 502,
          msg: "Polymarket market identity mismatch",
        });
      }
      const slug = market?.events?.[0]?.slug;
      if (typeof slug === "string" && slug) {
        response.setHeader("Cache-Control", "max-age=0, s-maxage=300");
        response.status(200).send({ slug });
      } else {
        response.status(200).send({});
      }
      return;
    }
    if (!questionId) return;

    const markets = await fetchOpenAndClosedMarkets({
      question_ids: questionId,
    });
    const slug = markets[0]?.events?.[0]?.slug;

    if (typeof slug === "string" && slug) {
      response.setHeader("Cache-Control", "max-age=0, s-maxage=2592000");
      response.status(200).send({ slug });
    } else {
      response.status(200).send({});
    }
  } catch (e) {
    return handleApiError(e, response);
  }
}
