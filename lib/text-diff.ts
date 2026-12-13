export type DiffSegment = {
  kind: "same" | "removed" | "added";
  text: string;
};

// Above this many word pairs the LCS table gets slow; fall back to showing
// both texts as wholly replaced rather than blocking the render.
const MAX_CELLS = 4_000_000;

export const tokenizeWords = (text: string) =>
  text.trim().match(/\S+\s*/g) ?? [];

// Whitespace and typographic quote/dash variants are formatting, not rules.
export const normalizeWord = (word: string) =>
  word
    .trim()
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-");

export const sameWords = (a: string, b: string) => {
  const aKeys = tokenizeWords(a).map(normalizeWord);
  const bKeys = tokenizeWords(b).map(normalizeWord);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key, index) => key === bKeys[index])
  );
};

const push = (
  segments: DiffSegment[],
  kind: DiffSegment["kind"],
  text: string
) => {
  const last = segments.at(-1);
  if (last?.kind === kind) last.text += text;
  else segments.push({ kind, text });
};

// The final token of each text has no trailing space, so keep the next
// segment from running into it.
const separated = (segments: DiffSegment[]) => {
  segments.forEach((segment, index) => {
    if (index < segments.length - 1 && !/\s$/.test(segment.text)) {
      segment.text += " ";
    }
  });
  return segments;
};

/** Word-level diff from `before` to `after`, mirroring the Oracle Explorer. */
export const diffWords = (before: string, after: string): DiffSegment[] => {
  const a = tokenizeWords(before);
  const b = tokenizeWords(after);
  const aKeys = a.map(normalizeWord);
  const bKeys = b.map(normalizeWord);
  const segments: DiffSegment[] = [];
  if (
    aKeys.length === bKeys.length &&
    aKeys.every((key, index) => key === bKeys[index])
  ) {
    if (a.length) push(segments, "same", a.join(""));
    return segments;
  }
  // Shared leading words are unchanged, and the LCS walk below would match them
  // first anyway, so skipping them never changes the diff. Skipping shared
  // trailing words can: an addendum that ends like the previous text would be
  // spliced in before that ending instead of following it. Trim the suffix
  // only when the middle is otherwise too large for the LCS.
  let start = 0;
  while (start < a.length && start < b.length && aKeys[start] === bKeys[start])
    start += 1;
  let endA = a.length;
  let endB = b.length;
  if ((endA - start + 1) * (endB - start + 1) > MAX_CELLS) {
    while (
      endA > start &&
      endB > start &&
      aKeys[endA - 1] === bKeys[endB - 1]
    ) {
      endA -= 1;
      endB -= 1;
    }
  }
  if (start) push(segments, "same", a.slice(0, start).join(""));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const midAKeys = aKeys.slice(start, endA);
  const midBKeys = bKeys.slice(start, endB);
  if ((midA.length + 1) * (midB.length + 1) > MAX_CELLS) {
    if (midA.length) push(segments, "removed", midA.join(""));
    if (midB.length) push(segments, "added", midB.join(""));
  } else {
    const width = midB.length + 1;
    const lcs = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i -= 1) {
      for (let j = midB.length - 1; j >= 0; j -= 1) {
        lcs[i * width + j] =
          midAKeys[i] === midBKeys[j]
            ? lcs[(i + 1) * width + j + 1] + 1
            : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midAKeys[i] === midBKeys[j]) {
        push(segments, "same", midA[i]);
        i += 1;
        j += 1;
      } else if (
        j >= midB.length ||
        (i < midA.length && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])
      ) {
        push(segments, "removed", midA[i]);
        i += 1;
      } else {
        push(segments, "added", midB[j]);
        j += 1;
      }
    }
  }
  if (endA < a.length) push(segments, "same", a.slice(endA).join(""));
  return separated(segments);
};
