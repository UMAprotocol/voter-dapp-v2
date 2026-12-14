import type {
  PolymarketV2OutcomeChange,
  PolymarketV2VoteWarning,
} from "lib/polymarket-v2-rule-updates";
import styled from "styled-components";

export function describeOutcomeChange({
  code,
  value,
  label,
  originalLabel,
  status,
}: PolymarketV2OutcomeChange) {
  const outcome = `${code.toUpperCase()} (${value})`;
  switch (status) {
    case "relabeled":
      return `${outcome}: ${label} — originally ${originalLabel ?? ""}`;
    case "removed":
      return `${outcome}: ${label} (removed by update)`;
    case "added":
      return `${outcome}: ${label} (added by update)`;
    default:
      return `${outcome}: ${label}`;
  }
}

/**
 * Shown next to vote inputs when Polymarket's rule updates may have changed
 * what the options mean. The inputs keep the original labels and values; this
 * only tells voters how the updated rules differ, so they can map the label
 * they read in the rules to a value.
 */
export function OutcomeLabelWarning({
  warning,
}: {
  warning: PolymarketV2VoteWarning;
}) {
  switch (warning.kind) {
    case "outcomes":
      return (
        <Warning role="alert">
          <strong>Outcome labels differ from the updated rules.</strong> These
          options use the original labels. In the updated rules,{" "}
          {warning.changes
            .filter(({ status }) => status !== "unchanged")
            .map(describeOutcomeChange)
            .join("; ")}
          . Match options by P-code; the value each option sends is unchanged.
        </Warning>
      );
    case "resolution":
      return (
        <Warning role="alert">
          <strong>Outcome text changed in a rule update.</strong> These options
          use the original rules. Check the updated outcomes in Details before
          voting; the value each option sends is unchanged.
        </Warning>
      );
    case "unreadable":
      return (
        <Warning role="alert">
          <strong>A rule update could not be read.</strong> These options use
          the original rules. Review the updates in Details before voting.
        </Warning>
      );
  }
}

const Warning = styled.p`
  margin-top: 6px;
  max-width: 320px;
  font: var(--text-xs);
  color: var(--red-600);
  white-space: normal;
`;
