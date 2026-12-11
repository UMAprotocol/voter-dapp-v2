import { afterEach, expect, it, vi } from "vitest";
import { BigNumber } from "ethers";
import { formatBytes32String, keccak256 } from "ethers/lib/utils";
import { NextApiRequest, NextApiResponse } from "next";
import { PriceRequestT, VoteDiscussionT } from "types";
import { decodeHexString, encodeHexString } from "helpers/web3/decodeHexString";

const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: () => ({
      get: (key: string) =>
        Promise.resolve(structuredClone(cache.get(key) ?? null)),
      set: (key: string, value: unknown) => {
        cache.set(key, structuredClone(value));
        return Promise.resolve("OK");
      },
      setex: (key: string, _ttl: number, value: unknown) => {
        cache.set(key, structuredClone(value));
        return Promise.resolve("OK");
      },
    }),
  },
}));
vi.hoisted(() => {
  process.env.CONTENTFUL_SPACE_ID = "space";
  process.env.CONTENTFUL_ACCESS_TOKEN = "token";
});
vi.mock("contentful", () => ({
  createClient: () => ({
    getEntries: () =>
      Promise.resolve({
        items: [{ fields: { number: 217, title: "Refund burned bonds" } }],
      }),
  }),
}));
vi.mock("helpers/config", () => ({ config: {}, chainConstantsList: [] }));
// Avoid initializing browser wallets through the helpers barrel.
vi.mock("helpers", async () => ({
  ...(await import("helpers/voting/projects/polymarket")),
  ...(await import("helpers/voting/projects/predictFun")),
  ...(await import("helpers/voting/projects/probable")),
  ...(await import("helpers/util/misc")),
}));
vi.mock("web3/contracts/createVotingContractInstance", () => ({
  createVotingContractInstance: vi.fn(),
}));
vi.mock("web3", () => ({
  getActiveVotes: vi.fn(),
  getUpcomingVotes: () => Promise.resolve({}),
}));
vi.mock("lib/l2-ancillary-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lib/l2-ancillary-data")>()),
  fetchBridgedEventsAt: vi.fn(),
}));

import { getActiveVotes } from "web3";
import {
  createRequestHash,
  fetchBridgedEventsAt,
  getThreadRequestId,
} from "lib/l2-ancillary-data";
import {
  createSnowflakeFromTimestamp,
  makeKey,
  makeRequestThreadKey,
} from "lib/discord-utils";
import { evidenceRationalDiscordChannelId } from "constant/voting/discord";
import {
  getCachedProcessedThread,
  getCachedThreadIdMap,
  THREAD_CACHE_KEY,
} from "pages/api/discord-thread/_utils";
import handler from "pages/api/cron/warm-discord-threads";
import discordThreadHandler from "pages/api/discord-thread";

function threadRequestId(
  vote: Pick<PriceRequestT, "identifier" | "time" | "ancillaryData"> &
    Partial<Pick<PriceRequestT, "ancillaryDataL2">>
) {
  const requestId = getThreadRequestId({ ...vote, time: String(vote.time) });
  expect(requestId).toBeDefined();
  return String(requestId);
}

// Discussions of votes with a request ID are cached under its key.
function cachedDiscussion(
  vote: Parameters<typeof threadRequestId>[0]
): ReturnType<typeof getCachedProcessedThread> {
  return getCachedProcessedThread(
    makeRequestThreadKey(vote.time, threadRequestId(vote))
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  cache.clear();
});

it("keeps and matches colliding legacy threads across full and incremental refreshes", async () => {
  const time = 1758134590;
  const fixtures = ["rain", "snow", "hail"].map((weather, index) => {
    const digit = String(index + 1);
    const title = `Will it ${weather}?`;
    const vote = {
      identifier: formatBytes32String("YES_OR_NO_QUERY"),
      decodedIdentifier: "YES_OR_NO_QUERY",
      time,
      ancillaryData: encodeHexString(
        `ancillaryDataHash:${digit.repeat(
          64
        )},childBlockNumber:100,childOracle:${"b".repeat(
          40
        )},childRequester:${"c".repeat(40)},childChainId:8453`
      ),
      decodedAncillaryData: `q:${title},rules:Yes if ${weather}.,ooRequester:1234`,
    } as PriceRequestT;
    const transactionHash = `0x${digit.repeat(64)}`;
    const id = createSnowflakeFromTimestamp(Date.now() - (3 - index) * 1000);
    return {
      title,
      vote,
      transactionHash,
      event: {
        transactionHash,
        args: {
          parentRequestId: createRequestHash({ ...vote, time: String(time) }),
          time: BigNumber.from(time),
        },
      },
      channelMessage: {
        id,
        content: "",
        thread: { id, name: `N/A - ${time}` },
      },
      announcement: {
        id,
        content: `**Transaction:** https://basescan.org/tx/${transactionHash}`,
        author: { id: "42", username: "Herald", bot: true, avatar: null },
        timestamp: new Date().toISOString(),
      },
    };
  });
  vi.mocked(fetchBridgedEventsAt).mockResolvedValue(
    fixtures.map(({ event }) => event) as unknown as Awaited<
      ReturnType<typeof fetchBridgedEventsAt>
    >
  );
  let visible = fixtures.slice(0, 2);
  vi.stubGlobal("fetch", (input: string) => {
    const url = new URL(input);
    const channelId = url.pathname.split("/")[4];
    const after = url.searchParams.get("after");
    const messages =
      channelId === evidenceRationalDiscordChannelId
        ? visible
            .map(({ channelMessage }) => channelMessage)
            .filter(({ id }) => !after || BigInt(id) > BigInt(after))
            .reverse()
        : fixtures
            .filter(({ channelMessage }) => channelMessage.id === channelId)
            .map(({ announcement }) => announcement);
    return Promise.resolve(Response.json(messages));
  });

  for (const count of [2, 3]) {
    visible = fixtures.slice(0, count);
    vi.mocked(getActiveVotes).mockResolvedValue(
      Object.fromEntries(visible.map(({ vote }, index) => [index, vote]))
    );
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler({} as NextApiRequest, response as unknown as NextApiResponse);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ processed: count, skipped: 0, errors: 0 })
    );
    const cachedMap = await getCachedThreadIdMap();
    expect(cachedMap?.threadIdMap[makeKey("N/A", time)]).toHaveLength(count);
    for (const { title, transactionHash, channelMessage } of visible) {
      const discussion = await getCachedProcessedThread(makeKey(title, time));
      expect(discussion?.thread[0].message).toContain(transactionHash);
      expect(discussion?.threadId).toBe(channelMessage.id);
    }
  }
});

it("preserves a named thread link when Discord redacts every message", async () => {
  const time = 1791500000;
  const id = createSnowflakeFromTimestamp(Date.now() - 1000);
  vi.mocked(getActiveVotes).mockResolvedValue({
    vote: {
      identifier: formatBytes32String("YES_OR_NO_QUERY"),
      decodedIdentifier: "YES_OR_NO_QUERY",
      time,
      ancillaryData: "0x",
      decodedAncillaryData:
        "q:Will it rain?,rules:Yes if rain.,ooRequester:1234",
    } as PriceRequestT,
  });
  vi.stubGlobal("fetch", (input: string) => {
    const channelId = new URL(input).pathname.split("/")[4];
    return Promise.resolve(
      Response.json(
        channelId === evidenceRationalDiscordChannelId
          ? [
              {
                id,
                content: "",
                thread: { id, name: `Will it rain? - ${time}` },
              },
            ]
          : [{ id, content: "", timestamp: new Date().toISOString() }]
      )
    );
  });
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, response as unknown as NextApiResponse);
  const { cachedAt, ...discussion } =
    (await cachedDiscussion({
      identifier: formatBytes32String("YES_OR_NO_QUERY"),
      time,
      ancillaryData: "0x",
    })) ?? {};
  expect(discussion).toEqual({
    identifier: formatBytes32String("YES_OR_NO_QUERY"),
    time,
    thread: [],
    threadId: id,
  });
  expect(cachedAt).toBeTypeOf("number");
});

it("matches governance threads named after their Contentful title", async () => {
  const time = 1793217035;
  const id = createSnowflakeFromTimestamp(Date.now() - 1000);
  vi.mocked(getActiveVotes).mockResolvedValue({
    vote: {
      identifier: formatBytes32String("Admin 217"),
      decodedIdentifier: "Admin 217",
      time,
      ancillaryData: "0x",
      decodedAncillaryData: "",
    } as PriceRequestT,
  });
  vi.stubGlobal("fetch", (input: string) => {
    const channelId = new URL(input).pathname.split("/")[4];
    return Promise.resolve(
      Response.json(
        channelId === evidenceRationalDiscordChannelId
          ? [
              {
                id,
                content: "",
                thread: { id, name: `Refund burned bonds - ${time}` },
              },
            ]
          : [
              {
                id,
                content: "Refund looks right",
                author: { id: "7", username: "voter", avatar: null },
                timestamp: new Date().toISOString(),
              },
            ]
      )
    );
  });
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, response as unknown as NextApiResponse);
  const discussion = await cachedDiscussion({
    identifier: formatBytes32String("Admin 217"),
    time,
    ancillaryData: "0x",
  });
  expect(discussion?.thread[0].message).toContain("Refund looks right");
  expect(discussion?.threadId).toBe(id);
});

it("finds threads older than a week for votes requested before then", async () => {
  const time = Math.floor((Date.now() - 10 * 24 * 60 * 60 * 1000) / 1000);
  const id = createSnowflakeFromTimestamp(time * 1000 + 60_000);
  vi.mocked(getActiveVotes).mockResolvedValue({
    vote: {
      identifier: formatBytes32String("YES_OR_NO_QUERY"),
      decodedIdentifier: "YES_OR_NO_QUERY",
      time,
      ancillaryData: "0x",
      decodedAncillaryData:
        "q:Will it rain?,rules:Yes if rain.,ooRequester:1234",
    } as PriceRequestT,
  });
  vi.stubGlobal("fetch", (input: string) => {
    const channelId = new URL(input).pathname.split("/")[4];
    return Promise.resolve(
      Response.json(
        channelId === evidenceRationalDiscordChannelId
          ? [
              {
                id,
                content: "",
                thread: { id, name: `Will it rain? - ${time}` },
              },
            ]
          : []
      )
    );
  });
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, response as unknown as NextApiResponse);
  expect(
    (
      await cachedDiscussion({
        identifier: formatBytes32String("YES_OR_NO_QUERY"),
        time,
        ancillaryData: "0x",
      })
    )?.threadId
  ).toBe(id);
});

it.each([false, true])(
  "matches threads named with the request ID instead of the title (bridged: %s)",
  async (bridged) => {
    const time = 1791500000;
    const title = `Will it rain in ${"a very long place name ".repeat(
      4
    )}today?`;
    const identifier = formatBytes32String("YES_OR_NO_QUERY");
    const childData = encodeHexString(
      `q:${title},rules:Yes if rain.,ooRequester:${"d".repeat(40)}`
    );
    // Bridged votes carry the compressed stamp on mainnet and the resolved
    // child data, with childRequester/childChainId re-appended, as L2 data.
    const stamp = `,childRequester:${"c".repeat(40)},childChainId:137`;
    const ancillaryData = bridged
      ? encodeHexString(
          `ancillaryDataHash:${keccak256(childData).slice(
            2
          )},childBlockNumber:100,childOracle:${"b".repeat(40)}${stamp}`
        )
      : childData;
    const vote = {
      identifier,
      decodedIdentifier: "YES_OR_NO_QUERY",
      time,
      ancillaryData,
      ancillaryDataL2: bridged
        ? encodeHexString(`${decodeHexString(childData)}${stamp}`)
        : ancillaryData,
      decodedAncillaryData: `q:${title},rules:Yes if rain.`,
    } as PriceRequestT;
    // The bots hash the requesting chain's bytes: the child data when bridged.
    const hash = createRequestHash({
      identifier,
      time: String(time),
      ancillaryData: childData,
    }).slice(2, 10);
    const id = createSnowflakeFromTimestamp(Date.now() - 2000);
    const legacyId = createSnowflakeFromTimestamp(Date.now() - 1000);
    vi.mocked(getActiveVotes).mockResolvedValue({ vote });
    vi.stubGlobal("fetch", (input: string) => {
      const channelId = new URL(input).pathname.split("/")[4];
      return Promise.resolve(
        Response.json(
          channelId === evidenceRationalDiscordChannelId
            ? [
                // A newer same-title legacy thread must not win over the hash.
                {
                  id: legacyId,
                  content: "",
                  thread: { id: legacyId, name: `${title} - ${time}` },
                },
                {
                  id,
                  content: "",
                  thread: {
                    id,
                    name: `${title.slice(0, 75)}... - ${time}-${hash}`,
                  },
                },
              ]
            : []
        )
      );
    });
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler({} as NextApiRequest, response as unknown as NextApiResponse);
    expect((await cachedDiscussion(vote))?.threadId).toBe(id);
  }
);

// A legacy-named thread sits under the shared title key, so neither vote can
// claim it: its discussion is served without a link.
it.each([false, true])(
  "serves each same-title, same-time vote its own discussion through the API (legacy-named first thread: %s)",
  async (legacyFirst) => {
    const time = 1791500000;
    const prefix = `Will it rain in ${"a very long place name ".repeat(4)}`;
    const identifier = formatBytes32String("YES_OR_NO_QUERY");
    const fixtures = ["today?", "tomorrow?"].map((day, index) => {
      const title = `${prefix}${day}`;
      const ancillaryData = encodeHexString(`q:${title},rules:Yes if rain.`);
      const vote = {
        identifier,
        decodedIdentifier: "YES_OR_NO_QUERY",
        time,
        ancillaryData,
        ancillaryDataL2: ancillaryData,
        decodedAncillaryData: `q:${title},rules:Yes if rain.`,
      } as PriceRequestT;
      const requestId = threadRequestId(vote);
      const id = createSnowflakeFromTimestamp(Date.now() - (2 - index) * 1000);
      const legacy = legacyFirst && index === 0;
      return {
        title,
        vote,
        requestId,
        id,
        linkedId: legacy ? undefined : id,
        comment: `Rain ${day}`,
        message: {
          id,
          content: "",
          thread: {
            id,
            name: legacy
              ? `${title.slice(0, 84)}... - ${time}`
              : `${title.slice(0, 75)}... - ${time}-${requestId.slice(2, 10)}`,
          },
        },
      };
    });
    expect(makeKey(fixtures[0].title, time)).toBe(
      makeKey(fixtures[1].title, time)
    );
    vi.mocked(getActiveVotes).mockResolvedValue(
      Object.fromEntries(fixtures.map(({ vote }, index) => [index, vote]))
    );
    vi.stubGlobal("fetch", (input: string) => {
      const channelId = new URL(input).pathname.split("/")[4];
      return Promise.resolve(
        Response.json(
          channelId === evidenceRationalDiscordChannelId
            ? fixtures.map(({ message }) => message).reverse()
            : fixtures
                .filter(({ id }) => id === channelId)
                .map(({ id, comment }) => ({
                  id,
                  content: comment,
                  author: { id: "7", username: "voter", avatar: null },
                  timestamp: new Date().toISOString(),
                }))
        )
      );
    });
    await handler(
      {} as NextApiRequest,
      {
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      } as unknown as NextApiResponse
    );

    for (const { title, requestId, linkedId, comment } of fixtures) {
      const response = {
        setHeader: vi.fn().mockReturnThis(),
        status: vi.fn().mockReturnThis(),
        send: vi.fn(),
      };
      await discordThreadHandler(
        {
          query: {
            identifier: "YES_OR_NO_QUERY",
            title,
            time: String(time),
            requestId,
          },
        } as unknown as NextApiRequest,
        response as unknown as NextApiResponse
      );
      const [discussion] = response.send.mock.lastCall as [VoteDiscussionT];
      expect(discussion.threadId).toBe(linkedId);
      expect(discussion.thread.map(({ message }) => message.trim())).toEqual([
        comment,
      ]);
    }
  }
);

function stubRequestThreads(threads: { id: string; name: string }[]) {
  vi.stubGlobal("fetch", (input: string) => {
    const channelId = new URL(input).pathname.split("/")[4];
    return Promise.resolve(
      Response.json(
        channelId === evidenceRationalDiscordChannelId
          ? threads.map((thread) => ({ id: thread.id, content: "", thread }))
          : [
              {
                id: channelId,
                content: `Evidence in ${channelId}`,
                author: { id: "7", username: "voter", avatar: null },
                timestamp: new Date().toISOString(),
              },
            ]
      )
    );
  });
}

it("serves a Dispute Router thread that is not a DVM vote", async () => {
  const time = 1791500000;
  const requestId = `0x${"ab12cd34".padEnd(64, "0")}`;
  const id = createSnowflakeFromTimestamp(Date.now() - 1000);
  vi.mocked(getActiveVotes).mockResolvedValue({});
  stubRequestThreads([{ id, name: `Will it rain? - ${time}-ab12cd34` }]);
  const cron = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, cron as unknown as NextApiResponse);
  expect(cron.json).toHaveBeenCalledWith(
    expect.objectContaining({ requestThreadsProcessed: 1, errors: 0 })
  );

  const response = {
    setHeader: vi.fn().mockReturnThis(),
    status: vi.fn().mockReturnThis(),
    send: vi.fn(),
  };
  await discordThreadHandler(
    {
      query: {
        identifier: "YES_OR_NO_QUERY",
        title: "Will it rain?",
        time: String(time),
        requestId,
      },
    } as unknown as NextApiRequest,
    response as unknown as NextApiResponse
  );
  const [discussion] = response.send.mock.lastCall as [VoteDiscussionT];
  expect(discussion.identifier).toBe("YES_OR_NO_QUERY");
  expect(discussion.threadId).toBe(id);
  expect(discussion.cached).toBe(true);
  expect(discussion.cachedAt).toBeCloseTo(Date.now() / 1000, -1);
  expect(discussion.thread.map(({ message }) => message.trim())).toEqual([
    `Evidence in ${id}`,
  ]);
});

it("bounds non-vote request threads by lookback and limit", async () => {
  vi.stubEnv("DISCORD_REQUEST_THREAD_WARM_LIMIT", "1");
  vi.stubEnv("DISCORD_REQUEST_THREAD_LOOKBACK_DAYS", "3");
  const time = 1791500000;
  const threads = [
    { daysAgo: 1, hash: "00000001" },
    { daysAgo: 2, hash: "00000002" },
    { daysAgo: 5, hash: "00000003" },
  ].map(({ daysAgo, hash }) => ({
    hash,
    id: createSnowflakeFromTimestamp(Date.now() - daysAgo * 24 * 3600 * 1000),
  }));
  vi.mocked(getActiveVotes).mockResolvedValue({});
  stubRequestThreads(
    threads.map(({ id, hash }) => ({ id, name: `Q - ${time}-${hash}` }))
  );
  const cron = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, cron as unknown as NextApiResponse);
  expect(cron.json).toHaveBeenCalledWith(
    expect.objectContaining({
      requestThreadsProcessed: 1,
      requestThreadsSkipped: 1,
    })
  );
  const cached = await Promise.all(
    threads.map(({ hash }) =>
      getCachedProcessedThread(makeRequestThreadKey(time, hash))
    )
  );
  expect(cached.map((entry) => entry?.threadId)).toEqual([
    threads[0].id,
    undefined,
    undefined,
  ]);
});

it("caps the request-thread lookback at the thread map's window", async () => {
  vi.stubEnv("DISCORD_REQUEST_THREAD_LOOKBACK_DAYS", "30");
  const time = 1791500000;
  const day = 24 * 3600 * 1000;
  const recent = createSnowflakeFromTimestamp(Date.now() - 6 * day);
  const old = createSnowflakeFromTimestamp(Date.now() - 10 * day);
  // An older thread can stay in the map, e.g. one found for an old vote.
  cache.set(THREAD_CACHE_KEY, {
    threadIdMap: {
      [makeRequestThreadKey(time, "00000001")]: [recent],
      [makeRequestThreadKey(time, "00000002")]: [old],
    },
    latestThreadId: recent,
    lastFullRebuildAt: Date.now(),
  });
  vi.mocked(getActiveVotes).mockResolvedValue({});
  stubRequestThreads([]);
  const cron = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({} as NextApiRequest, cron as unknown as NextApiResponse);
  expect(cron.json).toHaveBeenCalledWith(
    expect.objectContaining({ requestThreadsProcessed: 1 })
  );
  expect(
    await getCachedProcessedThread(makeRequestThreadKey(time, "00000002"))
  ).toBeNull();
});
