import { green } from "constant/styles/colors";
import { addOpacityToHsl } from "helpers/util/addOpacityToHsl";
import { tokenizeWords, type DiffSegment } from "lib/text-diff";
import type { ReactNode } from "react";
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

// Plain http(s) URLs; trailing punctuation such as the ")" in "(see: url)" is
// left out of the link.
const urlPattern = /https?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]}]/g;

/** Renders text with http(s) URLs as links that open in a new tab. */
export function Linkified({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(urlPattern)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push(
      <Link key={index} href={match[0]} target="_blank" rel="noreferrer">
        {match[0]}
      </Link>
    );
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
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
        <Added key={index}>
          <Linkified text={text} />
        </Added>
      ) : (
        <span key={index}>
          <Linkified
            text={collapse ? shorten(text, index, segments.length) : text}
          />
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

const Link = styled.a`
  color: var(--red-500);
  text-decoration: none;
  &:hover {
    text-decoration: underline;
  }
`;
