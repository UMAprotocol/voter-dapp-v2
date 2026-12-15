import { useRef } from "react";
import styled from "styled-components";
import { VoteT } from "types";
import { mobileAndUnder } from "constant";
import { getQuickVoteOptions } from "helpers/voting/getSelectableQuickOptions";
import { OutcomeLabelWarning } from "components/PolymarketBulletin";
import type { PolymarketV2VoteWarning } from "lib/polymarket-v2-rule-updates";

interface Props {
  vote: VoteT;
  selectedValue: string | undefined;
  onSelectVote: (value: string | undefined, vote: VoteT) => void;
  /** Polymarket V2 rule-update warning; display only. */
  voteWarning?: PolymarketV2VoteWarning;
}

// Suppresses the synthesized `click` that some mobile browsers fire alongside
// the real tap on the same element. Scoped per-value so rapid switching
// between options (e.g. P1 → P2) is not dropped.
const DOUBLE_FIRE_WINDOW_MS = 300;

export function VotePanelVoteInput({
  vote,
  selectedValue,
  onSelectVote,
  voteWarning,
}: Props) {
  const options = vote.options;
  const lastTapRef = useRef<{ value: string; at: number } | null>(null);

  function handleSelect(value: string) {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.value === value && now - last.at < DOUBLE_FIRE_WINDOW_MS) {
      return;
    }
    lastTapRef.current = { value, at: now };
    onSelectVote(value, vote);
  }

  if (!options || options.length === 0) {
    return (
      <Wrapper>
        <HintText>
          This vote requires a custom value. Use the main vote list to enter
          your vote.
        </HintText>
        {voteWarning && <OutcomeLabelWarning warning={voteWarning} />}
      </Wrapper>
    );
  }

  const quickOptions = getQuickVoteOptions(options);
  return (
    <Wrapper>
      <VoteWrapper>
        <b>Quick vote:</b>
        <OptionsGrid>
          {quickOptions.map(({ option, number }) => (
            <OptionButton
              key={option.value.toString()}
              $isSelected={selectedValue === option.value.toString()}
              onClick={() => handleSelect(option.value.toString())}
            >
              P{number}
            </OptionButton>
          ))}
        </OptionsGrid>
      </VoteWrapper>
      <div>
        {quickOptions.map(({ option, number }, index) => (
          <SmallText key={option.value}>
            {index !== 0 && " · "}P{number} = {option.label}
          </SmallText>
        ))}
      </div>
      {voteWarning && <OutcomeLabelWarning warning={voteWarning} />}
    </Wrapper>
  );
}

const Wrapper = styled.div`
  padding-inline: 30px;
  padding-block: 16px;
  border-bottom: 1px solid var(--grey-100);
  display: flex;
  flex-direction: column;
  justify-content: left;

  @media ${mobileAndUnder} {
    padding-inline: 10px;
  }
`;

const VoteWrapper = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const HintText = styled.p`
  font: var(--text-sm);
  color: var(--grey-800);
`;

const SmallText = styled.span`
  font: var(--text-sm);
  color: var(--grey-800);
  opacity: 0.8;
`;

const OptionsGrid = styled.div`
  display: flex;
  justify-content: right;
  flex-wrap: wrap;
  gap: 8px;
`;

const OptionButton = styled.button<{ $isSelected: boolean }>`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 6px;
  font: var(--text-sm);
  border: 1px solid
    ${({ $isSelected }) => ($isSelected ? "var(--red-500)" : "var(--grey-500)")};
  background: ${({ $isSelected }) =>
    $isSelected ? "var(--red-500)" : "transparent"};
  color: ${({ $isSelected }) =>
    $isSelected ? "var(--white)" : "var(--black)"};
  cursor: pointer;
  transition: all 150ms;

  @media (hover: hover) {
    &:hover {
      border-color: var(--red-500);
    }
  }

  &:active {
    border-color: var(--red-500);
  }
`;
