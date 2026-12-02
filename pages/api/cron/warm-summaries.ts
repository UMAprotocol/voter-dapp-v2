import { NextApiRequest, NextApiResponse } from "next";
import { createVotingContractInstance } from "web3/contracts/createVotingContractInstance";
import { getActiveVotes, getUpcomingVotes } from "web3";
import {
  getVoteMetaData,
  resolveDiscordThreadTitle,
} from "helpers/voting/getVoteMetaData";
import { computeRoundId } from "helpers/voting/voteTiming";
import { getUmipDataByIdentifier } from "lib/contentful";
import { makeKey, makeRequestThreadKey } from "lib/discord-utils";
import { getThreadRequestId } from "lib/l2-ancillary-data";
import { getCachedProcessedThread } from "../discord-thread/_utils";
import { getBaseUrl } from "helpers/util/http";
import { promiseAllWithConcurrency } from "helpers/util/promiseConcurrency";

const CONCURRENCY = 3;

interface VoteInfo {
  requestKey: string;
  requestId?: string;
  identifier: string;
  time: number;
  title: string;
}

interface UpdateSummaryResponse {
  updated: boolean;
  cached: boolean;
  generatedAt: string;
  commentsHash: string;
  promptVersion: string;
  processingTimeMs: number;
}

interface WarmSummariesResponse {
  success: boolean;
  processed: number;
  skipped: number;
  errors: number;
  total: number;
  duration: number;
  errorDetails?: string[];
}

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<WarmSummariesResponse | { error: string }>
) {
  const startTime = Date.now();
  console.log("[warm-summaries] Starting cron job...");

  try {
    // 1. Get voting contract and fetch votes (same approach as warm-discord-threads)
    const voting = createVotingContractInstance();
    const roundId = computeRoundId();

    console.log(`[warm-summaries] Current roundId: ${roundId}`);

    // Fetch active and upcoming votes in parallel
    const [activeVotesMap, upcomingVotesMap] = await Promise.all([
      getActiveVotes(voting),
      getUpcomingVotes(voting, roundId),
    ]);

    const activeVotes = Object.values(activeVotesMap);
    const upcomingVotes = Object.values(upcomingVotesMap);
    const allVotes = [...activeVotes, ...upcomingVotes];

    console.log(
      `[warm-summaries] Found ${activeVotes.length} active votes, ${upcomingVotes.length} upcoming votes`
    );

    if (allVotes.length === 0) {
      console.log("[warm-summaries] No votes to process");
      return response.status(200).json({
        success: true,
        processed: 0,
        skipped: 0,
        errors: 0,
        total: 0,
        duration: Date.now() - startTime,
      });
    }

    // `title` is forwarded to /api/update-summary and used in the summary cache
    // key, so it must be the resolved lookup title matching what the frontend sends.
    const umipData = await getUmipDataByIdentifier(
      allVotes.map((vote) => vote.decodedIdentifier)
    );
    const voteInfos: VoteInfo[] = allVotes.map((vote) => {
      const { title } = getVoteMetaData(
        vote.decodedIdentifier,
        vote.decodedAncillaryData,
        umipData.get(vote.decodedIdentifier)
      );
      const discordTitle = resolveDiscordThreadTitle(
        title,
        vote.decodedIdentifier
      );
      const requestId = getThreadRequestId({
        ...vote,
        time: String(vote.time),
      });
      // Same key warm-discord-threads writes: request-scoped when possible.
      const requestKey = requestId
        ? makeRequestThreadKey(vote.time, requestId)
        : makeKey(discordTitle, vote.time);
      return {
        requestKey,
        requestId,
        identifier: vote.identifier,
        time: vote.time,
        title: discordTitle,
      };
    });

    console.log(`[warm-summaries] Processing ${voteInfos.length} votes...`);

    // 3. Process votes in parallel batches
    const errors: string[] = [];
    const baseUrl = getBaseUrl();

    // Process a single vote and return its result
    const processVote = async (
      voteInfo: VoteInfo
    ): Promise<"processed" | "skipped" | "error"> => {
      try {
        // Read directly from the same cache that warm-discord-threads populates
        const cachedThread = await getCachedProcessedThread(
          voteInfo.requestKey
        );

        if (
          !cachedThread ||
          !cachedThread.thread ||
          cachedThread.thread.length === 0
        ) {
          console.log(
            `[warm-summaries] No cached thread data for requestKey=${voteInfo.requestKey}, skipping`
          );
          return "skipped";
        }

        console.log(
          `[warm-summaries] Found cached thread for requestKey=${voteInfo.requestKey}, messages=${cachedThread.thread.length}`
        );

        // Call update-summary endpoint with absolute URL
        const updateUrl = new URL(`${baseUrl}/api/update-summary`);
        updateUrl.searchParams.set("time", voteInfo.time.toString());
        updateUrl.searchParams.set("identifier", voteInfo.identifier);
        updateUrl.searchParams.set("title", voteInfo.title);
        if (voteInfo.requestId) {
          updateUrl.searchParams.set("requestId", voteInfo.requestId);
        }

        const updateResponse = await fetch(updateUrl.toString());

        if (!updateResponse.ok) {
          const errorText = await updateResponse.text();
          throw new Error(`HTTP ${updateResponse.status}: ${errorText}`);
        }

        const result = (await updateResponse.json()) as UpdateSummaryResponse;
        console.log(
          `[warm-summaries] Updated summary for requestKey=${
            voteInfo.requestKey
          }, updated=${String(result.updated)}, cached=${String(result.cached)}`
        );
        return "processed";
      } catch (error) {
        const errorMsg = `Failed to process ${voteInfo.requestKey}: ${
          error instanceof Error ? error.message : String(error)
        }`;
        console.error(`[warm-summaries] ${errorMsg}`);
        errors.push(errorMsg);
        return "error";
      }
    };

    // process in batches
    const results = await promiseAllWithConcurrency(
      voteInfos.map((voteInfo) => () => processVote(voteInfo)),
      CONCURRENCY
    );

    const processed = results.filter((r) => r === "processed").length;
    const skipped = results.filter((r) => r === "skipped").length;

    const duration = Date.now() - startTime;
    console.log(
      `[warm-summaries] Completed: processed=${processed}, skipped=${skipped}, errors=${errors.length}, duration=${duration}ms`
    );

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
    console.error("[warm-summaries] Cron job failed:", error);
    return response.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : String(error),
      duration,
    });
  }
}
