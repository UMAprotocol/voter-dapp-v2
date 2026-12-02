import type { PolymarketV2OutcomeChange } from "lib/polymarket-v2-rule-updates";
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
 * Shown next to vote inputs when Polymarket changed the outcome labels. The
 * inputs keep the original labels and values; only the meaning shown here is
 * updated, so voters can map the label they read in the rules to a value.
 */
export function OutcomeLabelWarning({
  changes,
}: {
  changes: PolymarketV2OutcomeChange[];
}) {
  return (
    <Warning role="alert">
      <strong>Outcome labels differ from the updated rules.</strong> These
      options use the original labels. In the updated rules,{" "}
      {changes
        .filter(({ status }) => status !== "unchanged")
        .map(describeOutcomeChange)
        .join("; ")}
      . Match options by P-code; the value each option sends is unchanged.
    </Warning>
  );
}

const Warning = styled.p`
  margin-top: 6px;
  max-width: 320px;
  font: var(--text-xs);
  color: var(--red-600);
  white-space: normal;
`;
