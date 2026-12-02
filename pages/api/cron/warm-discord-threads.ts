import { NextApiRequest, NextApiResponse } from "next";
import { VoteDiscussionT, PriceRequestT, ThreadIdMap } from "types";
import { createVotingContractInstance } from "web3/contracts/createVotingContractInstance";
import { getActiveVotes, getUpcomingVotes } from "web3";
import {
  getVoteMetaData,
  resolveDiscordThreadTitle,
  MISSING_DISCORD_TITLE_FALLBACK,
} from "helpers/voting/getVoteMetaData";
import { computeRoundId } from "helpers/voting/voteTiming";
import { getUmipDataByIdentifier } from "lib/contentful";
import { makeKey, makeRequestThreadKey } from "lib/discord-utils";
import { getThreadRequestId } from "lib/l2-ancillary-data";
import { parseQuestionAncillaryData } from "lib/question-ancillary-data";
import { matchesLegacyQuestionThread } from "lib/legacy-question-thread";
import {
  buildThreadIdMap,
  getCachedThreadIdMap,
  setCachedThreadIdMap,
  getDiscordMessagesPaginated,
  setCachedProcessedThread,
  shouldDoFullRebuild,
  FULL_REBUILD_LOOKBACK_MS,
} from "../discord-thread/_utils";
import { processRawMessages } from "../discord-thread/_message-processing";

const log = (msg: string) => console.log(`[warm-discord-threads] ${msg}`);
const logError = (msg: string, err?: unknown) =>
  console.error(`[warm-discord-threads] ${msg}`, err ?? "");

interface VoteInfo {
  requestKey: string;
  requestThreadKey?: string;
  identifier: string;
  time: number;
  legacyQuestion?: PriceRequestT;
}

interface ThreadMapRefreshResult {
  threadIdMap: ThreadIdMap;
  isFullRebuild: boolean;
  cachedThreadCount: number;
  newThreadCount: number;
}

interface ProcessingResult {
  processed: number;
  skipped: number;
  errors: string[];
}

async function fetchAllVotes(): Promise<PriceRequestT[]> {
  const voting = createVotingContractInstance();
  const roundId = computeRoundId();

  const [activeVotesMap, upcomingVotesMap] = await Promise.all([
    getActiveVotes(voting),
    getUpcomingVotes(voting, roundId),
  ]);

  return [...Object.values(activeVotesMap), ...Object.values(upcomingVotesMap)];
}

async function buildVoteInfos(votes: PriceRequestT[]): Promise<VoteInfo[]> {
  const umipData = await getUmipDataByIdentifier(
    votes.map((vote) => vote.decodedIdentifier)
  );
  return votes.map((vote) => {
    const { title } = getVoteMetaData(
      vote.decodedIdentifier,
      vote.decodedAncillaryData,
      umipData.get(vote.decodedIdentifier)
    );
    const discordTitle = resolveDiscordThreadTitle(
      title,
      vote.decodedIdentifier
    );
    const threadRequestId = getThreadRequestId({
      ...vote,
      time: String(vote.time),
    });
    return {
      requestKey: makeKey(discordTitle, vote.time),
      requestThreadKey:
        threadRequestId && makeRequestThreadKey(vote.time, threadRequestId),
      identifier: vote.identifier,
      time: vote.time,
      legacyQuestion: parseQuestionAncillaryData(vote.decodedAncillaryData)
        ? vote
        : undefined,
    };
  });
}

async function refreshThreadIdMap(
  voteInfos: VoteInfo[]
): Promise<ThreadMapRefreshResult> {
  const cached = await getCachedThreadIdMap();
  const isFullRebuild = shouldDoFullRebuild(cached);
  const cachedThreadCount = Object.keys(cached?.threadIdMap ?? {}).length;

  // Log cache state
  if (cached?.lastFullRebuildAt) {
    const ageMinutes = Math.round(
      (Date.now() - cached.lastFullRebuildAt) / 60000
    );
    log(
      `cache: ${cachedThreadCount} threads, ${ageMinutes}m old` +
        (isFullRebuild ? " (stale, rebuilding)" : "")
    );
  } else {
    log("cache: empty, doing full rebuild");
  }

  const existingMap = isFullRebuild ? {} : cached?.threadIdMap ?? {};
  const afterMessageId = isFullRebuild
    ? undefined
    : cached?.latestThreadId ?? undefined;

  // Disputes relayed late (e.g. oversize Polygon proofs) reach the DVM long
  // after their thread was posted, so look back to the oldest vote's request.
  const oldestTimestamp = Math.min(
    Date.now() - FULL_REBUILD_LOOKBACK_MS,
    ...voteInfos.map((vote) => vote.time * 1000)
  );
  const { threadIdMap: newThreads, latestMessageId } = await buildThreadIdMap(
    afterMessageId,
    oldestTimestamp
  );

  const newThreadCount = Object.keys(newThreads).length;
  const threadIdMap = { ...existingMap };
  for (const [key, ids] of Object.entries(newThreads)) {
    threadIdMap[key] = [...new Set([...(threadIdMap[key] ?? []), ...ids])];
  }

  await setCachedThreadIdMap(
    threadIdMap,
    latestMessageId ?? afterMessageId ?? null,
    isFullRebuild ? Date.now() : cached?.lastFullRebuildAt
  );

  log(
    `cache updated: ${newThreadCount} ${
      isFullRebuild ? "total" : "new"
    } threads fetched, ${Object.keys(threadIdMap).length} total cached`
  );

  return { threadIdMap, isFullRebuild, cachedThreadCount, newThreadCount };
}

async function processVoteThread(
  voteInfo: VoteInfo,
  threadId: string,
  verifyLegacy = false,
  linkable = true
): Promise<number | null> {
  const { messages } = await getDiscordMessagesPaginated(threadId);
  if (
    verifyLegacy &&
    (!voteInfo.legacyQuestion ||
      !(await matchesLegacyQuestionThread(voteInfo.legacyQuestion, messages)))
  ) {
    return null;
  }
  const processedMessages = processRawMessages(messages);

  const voteDiscussion: VoteDiscussionT = {
    identifier: voteInfo.identifier,
    time: voteInfo.time,
    thread: processedMessages,
    threadId: linkable ? threadId : undefined,
  };

  // Request-scoped so sibling markets sharing a title and timestamp keep
  // their own discussions; votes without a request ID use the title key.
  await setCachedProcessedThread(
    voteInfo.requestThreadKey ?? voteInfo.requestKey,
    voteDiscussion
  );
  return processedMessages.length;
}

async function processAllVotes(
  voteInfos: VoteInfo[],
  threadIdMap: ThreadIdMap
): Promise<ProcessingResult> {
  const result: ProcessingResult = { processed: 0, skipped: 0, errors: [] };
  const skippedKeys: string[] = [];
  // Votes sharing a title key cannot tell its threads apart, and those
  // without a request ID also share its processed-cache entry.
  const sharedKeys = new Set(
    voteInfos
      .map(({ requestKey }) => requestKey)
      .filter((key, index, keys) => keys.indexOf(key) !== index)
  );

  for (const voteInfo of voteInfos) {
    const requestThreadIds = voteInfo.requestThreadKey
      ? threadIdMap[voteInfo.requestThreadKey]
      : undefined;
    const namedThreadIds = requestThreadIds ?? threadIdMap[voteInfo.requestKey];
    const currentThreadId = namedThreadIds?.at(-1);
    // Legacy matches are verified against their announcement. Ordinary title
    // collisions are not enough evidence to publish a specific link.
    const titleKeyShared = sharedKeys.has(voteInfo.requestKey);
    const linkable = requestThreadIds
      ? requestThreadIds.length === 1
      : currentThreadId
      ? !titleKeyShared &&
        namedThreadIds?.length === 1 &&
        voteInfo.requestKey !==
          makeKey(MISSING_DISCORD_TITLE_FALLBACK, voteInfo.time)
      : !(titleKeyShared && !voteInfo.requestThreadKey);
    const threadIds = currentThreadId
      ? [currentThreadId]
      : voteInfo.legacyQuestion
      ? threadIdMap[makeKey(MISSING_DISCORD_TITLE_FALLBACK, voteInfo.time)] ??
        []
      : [];

    if (threadIds.length === 0) {
      result.skipped++;
      skippedKeys.push(voteInfo.requestKey);
      continue;
    }

    try {
      let processed: number | null = null;
      for (const threadId of threadIds) {
        processed = await processVoteThread(
          voteInfo,
          threadId,
          !currentThreadId,
          linkable
        );
        if (processed !== null) break;
      }
      if (processed === null) {
        result.skipped++;
        skippedKeys.push(voteInfo.requestKey);
      } else {
        result.processed++;
      }
    } catch (error) {
      result.errors.push(
        `${voteInfo.requestKey}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  if (skippedKeys.length > 0) {
    log(`no thread found for: ${skippedKeys.join(", ")}`);
  }

  return result;
}

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse
) {
  const startTime = Date.now();
  log("starting");

  try {
    // Step 1: Fetch votes
    const votesStart = Date.now();
    const votes = await fetchAllVotes();
    log(`fetched ${votes.length} votes (${Date.now() - votesStart}ms)`);

    if (votes.length === 0) {
      return response.status(200).json({
        success: true,
        message: "No votes to process",
        processed: 0,
        duration: Date.now() - startTime,
      });
    }

    // Step 2: Build vote infos
    const voteInfos = await buildVoteInfos(votes);

    // Step 3: Refresh thread map
    const refreshStart = Date.now();
    const { threadIdMap, isFullRebuild } = await refreshThreadIdMap(voteInfos);
    log(`thread map refreshed (${Date.now() - refreshStart}ms)`);

    // Step 4: Process votes
    const processStart = Date.now();
    const { processed, skipped, errors } = await processAllVotes(
      voteInfos,
      threadIdMap
    );
    log(`processed ${processed} threads (${Date.now() - processStart}ms)`);

    // Summary
    const duration = Date.now() - startTime;
    log(
      `done: ${isFullRebuild ? "full rebuild" : "incremental"}, ` +
        `${processed} processed, ${skipped} skipped, ${errors.length} errors (${duration}ms total)`
    );

    if (errors.length > 0) {
      logError("errors:", errors);
    }

    return response.status(200).json({
      success: true,
      processed,
      skipped,
      errors: errors.length,
      total: voteInfos.length,
      duration,
      errorDetails: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    const duration = Date.now() - startTime;
    logError("failed:", error);
    return response.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
      duration,
    });
  }
}
