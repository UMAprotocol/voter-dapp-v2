import { green } from "constant/styles/colors";
import { addOpacityToHsl } from "helpers/util/addOpacityToHsl";
import type { DiffSegment } from "lib/text-diff";
import styled from "styled-components";

/** Word diff with removed text struck through and added text highlighted. */
export const TextDiff = ({ segments }: { segments: DiffSegment[] }) => (
  <DiffText>
    {segments.map(({ kind, text }, index) =>
      kind === "removed" ? (
        <Removed key={index}>{text}</Removed>
      ) : kind === "added" ? (
        <Added key={index}>{text}</Added>
      ) : (
        <span key={index}>{text}</span>
      )
    )}
  </DiffText>
);

const DiffText = styled.p`
  margin-top: 10px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

const Removed = styled.del`
  color: var(--red-500);
  text-decoration: line-through;
`;

const Added = styled.ins`
  background: ${addOpacityToHsl(green, 0.18)};
  text-decoration: none;
`;
