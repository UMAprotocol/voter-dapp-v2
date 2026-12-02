import { useQuery } from "@tanstack/react-query";
import { voteDiscussionKey } from "constant";
import { warnOnce } from "helpers/util/log";
import { L1Request } from "types";
import { getVoteDiscussion } from "web3";

export function useVoteDiscussion({
  identifier,
  time,
  title,
  requestId,
}: L1Request) {
  return useQuery({
    queryKey: [voteDiscussionKey, identifier, time, title, requestId],
    queryFn: () => getVoteDiscussion({ identifier, time, title, requestId }),
    onError: (err) =>
      warnOnce(
        `vote-discussion:${identifier}:${time}`,
        "Failed to fetch vote discussion",
        err
      ),
    refetchOnWindowFocus: true,
    refetchInterval: 20_000,
  });
}
