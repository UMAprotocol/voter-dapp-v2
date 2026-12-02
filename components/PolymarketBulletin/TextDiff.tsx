import { green } from "constant/styles/colors";
import { addOpacityToHsl } from "helpers/util/addOpacityToHsl";
import { tokenizeWords, type DiffSegment } from "lib/text-diff";
import styled from "styled-components";

// Unchanged runs longer than this are shortened when `collapse` is set.
const contextWords = 12;

function shorten(text: string, index: number, count: number) {
  const words = tokenizeWords(text);
  const keepStart = index > 0 ? contextWords : 0;
  const keepEnd = index < count - 1 ? contextWords : 0;
  if (words.length <= keepStart + keepEnd + contextWords) return text;
  const lead = /^\s*/.exec(text)?.[0] ?? "";
  const trail = /\s*$/.exec(text)?.[0] ?? "";
  const head = words.slice(0, keepStart).join("");
  const tail = words
    .slice(words.length - keepEnd)
    .join("")
    .trimEnd();
  return `${lead}${head}…${tail ? ` ${tail}` : ""}${trail}`;
}

/** Word diff with removed text struck through and added text highlighted. */
export const TextDiff = ({
  segments,
  collapse = false,
}: {
  segments: DiffSegment[];
  /** Shorten long unchanged text to the words around each change. */
  collapse?: boolean;
}) => (
  <DiffText>
    {segments.map(({ kind, text }, index) =>
      kind === "removed" ? (
        <Removed key={index}>{text}</Removed>
      ) : kind === "added" ? (
        <Added key={index}>{text}</Added>
      ) : (
        <span key={index}>
          {collapse ? shorten(text, index, segments.length) : text}
        </span>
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
