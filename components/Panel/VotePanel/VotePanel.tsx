import removeMarkdown from "remove-markdown";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Tabs } from "components";
import { config, decodeHexString, getClaimTitle } from "helpers";
import { getOptimisticGovernorTitle } from "helpers/voting/optimisticGovernor";
import {
  usePanelContext,
  useVoteDiscussion,
  useAssertionClaim,
  useAugmentedVoteData,
  useVoteSelectionContext,
  useVotesContext,
  useVoteTimingContext,
  useVotePanelKeyboard,
  useVoteUrl,
} from "hooks";
import { useOptimisticGovernorData } from "hooks/queries/votes/useOptimisticGovernorData";
import { VoteT } from "types";
import { getThreadRequestId } from "lib/l2-ancillary-data";
import { PanelFooter } from "../PanelFooter";
import { PanelTitle } from "../PanelTitle";
import { Details } from "./Details";
import { Discussion } from "./Discussion";
import { Result } from "./Result";
import { VotePanelVoteInput } from "./VotePanelVoteInput";
import { comparePolymarketV2Outcomes } from "lib/polymarket-v2-rule-updates";
import { DiscussionSummary } from "components";
import { usePolymarketBulletins } from "hooks";
import { mobileAndUnder } from "constant";
import styled from "styled-components";
import LeftChevron from "public/assets/icons/left-chevron.svg";
import RightChevron from "public/assets/icons/right-chevron.svg";

interface Props {
  content: VoteT;
}
export function VotePanel({ content }: Props) {
  const {
    time,
    title,
    decodedIdentifier,
    resolvedPriceRequestIndex,
    origin,
    participation,
    results,
    isGovernance,
    options,
    decodedAncillaryData,
    assertionId,
    ancillaryDataL2,
  } = content;

  const {
    navigableVotes,
    currentVoteIndex,
    panelOpen,
    panelType,
    requestVoteScroll,
  } = usePanelContext();
  const { selectedVotes, selectVote } = useVoteSelectionContext();
  const { activeVoteList } = useVotesContext();
  const { switchVote } = useVoteUrl();

  const { phase } = useVoteTimingContext();
  const isCommitPhase = phase === "commit";

  const hasNavigation = navigableVotes.length > 1;
  const canGoPrev = currentVoteIndex > 0;
  const canGoNext = currentVoteIndex < navigableVotes.length - 1;

  // quick-vote controls only make sense for votes that are actually
  // committable right now, i.e. in the current round's active list
  const isActiveVote = activeVoteList?.some(
    (vote) => vote.uniqueKey === content.uniqueKey
  );
  const showVoteInput = isCommitPhase && isActiveVote;

  const handleSelectVote = useCallback(
    (value: string | undefined, vote: VoteT) => {
      selectVote(value, vote);
      requestVoteScroll(vote.uniqueKey);
    },
    [selectVote, requestVoteScroll]
  );

  const prevButtonRef = useRef<HTMLButtonElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  function flashButton(el: HTMLButtonElement | null) {
    if (!el) return;
    el.classList.remove("nav-flash");
    void el.offsetWidth;
    el.classList.add("nav-flash");
  }

  // the arrows navigate by rewriting `?vote=`; the deeplink handler swaps
  // the panel content in response. That round-trip means currentVoteIndex
  // lags behind rapid presses (key repeat, double click), so track the
  // in-flight target and advance from it — otherwise consecutive presses
  // recompute the same target and collapse into a single step
  const pendingNavKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (pendingNavKeyRef.current === content.uniqueKey) {
      pendingNavKeyRef.current = null;
    }
  }, [content.uniqueKey]);

  const navigateBy = useCallback(
    (offset: number) => {
      const pendingIndex = pendingNavKeyRef.current
        ? navigableVotes.findIndex(
            (vote) => vote.uniqueKey === pendingNavKeyRef.current
          )
        : -1;
      const baseIndex = pendingIndex >= 0 ? pendingIndex : currentVoteIndex;
      const target = navigableVotes[baseIndex + offset];
      if (!target) return false;
      pendingNavKeyRef.current = target.uniqueKey;
      switchVote(target.uniqueKey);
      return true;
    },
    [navigableVotes, currentVoteIndex, switchVote]
  );

  const handlePrev = useCallback(() => {
    if (navigateBy(-1)) flashButton(prevButtonRef.current);
  }, [navigateBy]);

  const handleNext = useCallback(() => {
    if (navigateBy(1)) flashButton(nextButtonRef.current);
  }, [navigateBy]);

  useVotePanelKeyboard({
    isActive: panelOpen && panelType === "vote",
    goToPrevVote: handlePrev,
    goToNextVote: handleNext,
    canGoPrev,
    canGoNext,
    options: content.options,
    currentVote: content,
    selectVote: showVoteInput ? handleSelectVote : undefined,
  });

  const [selectedTab, setSelectedTab] = useState<string | undefined>();

  const { isOptimisticGovernorVote, explanationText } =
    useOptimisticGovernorData(decodedAncillaryData);

  const bulletins = usePolymarketBulletins(ancillaryDataL2, decodedIdentifier);

  const optimisticGovernorTitle = isOptimisticGovernorVote
    ? getOptimisticGovernorTitle(explanationText)
    : "";

  const voteOrigin = isOptimisticGovernorVote ? "OSnap" : origin;
  const requestId = useMemo(
    () => getThreadRequestId({ ...content, time: String(time) }),
    [content, time]
  );
  const {
    data: discussion,
    isFetching: discussionLoading,
    isError: discussionError,
  } = useVoteDiscussion({
    identifier: decodedIdentifier,
    time,
    title,
    requestId,
  });
  const { data: claim } = useAssertionClaim({
    time,
    decodedIdentifier,
    ancillaryDataL2,
    assertionId,
  });
  const { data: augmentedVoteData } = useAugmentedVoteData({
    time,
    identifier: decodedIdentifier,
    ancillaryData: ancillaryDataL2,
  });

  const claimTitle = claim ? getClaimTitle(decodeHexString(claim)) : undefined;

  const titleOrClaimOrIdentifier =
    optimisticGovernorTitle ||
    removeMarkdown(claimTitle ?? claim ?? title ?? decodedIdentifier);

  const titleToShow =
    titleOrClaimOrIdentifier.length > 100
      ? titleOrClaimOrIdentifier.slice(0, 50) + "..."
      : titleOrClaimOrIdentifier;

  function makeTabs() {
    const hasResults = Boolean(results?.length);

    const tabsAllEnvironments = [
      {
        title: "Details",
        content: <Details {...content} />,
      },
      ...(content.origin === "Polymarket" || content.origin === "Polymarket V2"
        ? [
            {
              title: "Discord Summary",
              content: (
                <DiscussionSummary
                  query={content}
                  bulletins={bulletins.data?.bulletins}
                />
              ),
            },
          ]
        : []),
    ];

    const productionTabs = [
      {
        title: "Discord Comments",
        content: (
          <Discussion
            discussion={discussion}
            loading={Boolean(discussionLoading && !discussion)}
            bulletins={bulletins.data?.bulletins}
            error={discussionError}
          />
        ),
      },
    ];

    const tabs = config.isProduction
      ? tabsAllEnvironments.concat(productionTabs)
      : tabsAllEnvironments;

    // add result tab if there are results
    // and make it the first tab
    if (hasResults) {
      tabs.unshift({
        title: "Result",
        content: (
          <Result
            decodedIdentifier={decodedIdentifier}
            participation={participation}
            results={results}
            options={options}
            proposedPrice={augmentedVoteData?.proposedPrice}
          />
        ),
      });
    }

    // Check if selected tab exists in current tabs
    const tabTitles = tabs.map((tab) => tab.title);
    const defaultTab = hasResults ? "Result" : "Details";

    // If selectedTab doesn't exist in current tabs, use default
    const currentTab =
      selectedTab && tabTitles.includes(selectedTab) ? selectedTab : defaultTab;

    return (
      <Tabs
        tabs={tabs}
        defaultValue={defaultTab}
        value={currentTab}
        onValueChange={setSelectedTab}
      />
    );
  }

  return (
    <VotePanelWrapper>
      {hasNavigation && (
        <NavigationBar>
          <NavButtonsWrapper>
            <NavButton
              ref={prevButtonRef}
              onClick={handlePrev}
              disabled={!canGoPrev}
            >
              <LeftChevron />
            </NavButton>
            <NavCounter>
              {currentVoteIndex + 1} of {navigableVotes.length}
            </NavCounter>
            <NavButton
              ref={nextButtonRef}
              onClick={handleNext}
              disabled={!canGoNext}
            >
              <RightChevron />
            </NavButton>
          </NavButtonsWrapper>
          <SubText>
            Use <Arrows>←→</Arrows> to navigate
          </SubText>
        </NavigationBar>
      )}
      <PanelTitle
        title={titleToShow}
        origin={voteOrigin}
        isGovernance={isGovernance}
        voteNumber={resolvedPriceRequestIndex}
      />
      {showVoteInput && (
        <VotePanelVoteInput
          vote={content}
          selectedValue={selectedVotes[content.uniqueKey]}
          onSelectVote={handleSelectVote}
          outcomeChanges={comparePolymarketV2Outcomes(bulletins.data?.v2Rules)}
        />
      )}
      {makeTabs()}
      <PanelFooter />
    </VotePanelWrapper>
  );
}

const VotePanelWrapper = styled.div`
  min-height: 100%;
  display: flex;
  flex-direction: column;

  & > *:last-child {
    margin-top: auto;
  }
`;

export const PanelContentWrapper = styled.div`
  margin-top: 20px;
  padding-inline: 30px;
  width: calc(var(--panel-width) - 15px);

  @media ${mobileAndUnder} {
    padding-inline: 10px;
  }
`;

const NavigationBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-block: 12px;
  padding-inline: 30px;
  border-bottom: 1px solid var(--grey-100);

  @media ${mobileAndUnder} {
    padding-inline: 10px;
  }
`;

const NavButtonsWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: start;
`;

const SubText = styled.span`
  font: var(--text-sm);
  color: var(--grey-800);
  opacity: 0.8;
`;

const Arrows = styled.span`
  font-family: monospace;
`;

const NavButton = styled.button`
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  transition: background 150ms;

  &:hover:not(:disabled) {
    background: var(--grey-100);
  }

  &:focus {
    outline: none;
  }

  &:disabled {
    opacity: 0.3;
    cursor: default;
  }

  &.nav-flash {
    animation: nav-button-flash 0.4s ease-out;
  }

  @keyframes nav-button-flash {
    0% {
      background: var(--red-500);
    }
    100% {
      background: transparent;
    }
  }
`;

const NavCounter = styled.span`
  font: var(--text-sm);
  color: var(--grey-800);
  min-width: 60px;
  text-align: center;
`;
