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
  if ((a.length + 1) * (b.length + 1) > MAX_CELLS) {
    if (a.length) push(segments, "removed", a.join(""));
    if (b.length) push(segments, "added", b.join(""));
    return separated(segments);
  }
  const width = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i * width + j] =
        aKeys[i] === bKeys[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && aKeys[i] === bKeys[j]) {
      push(segments, "same", a[i]);
      i += 1;
      j += 1;
    } else if (
      j >= b.length ||
      (i < a.length && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])
    ) {
      push(segments, "removed", a[i]);
      i += 1;
    } else {
      push(segments, "added", b[j]);
      j += 1;
    }
  }
  return separated(segments);
};
