import { parsePolymarketV2AncillaryData } from "lib/polymarket-v2";
import {
  diffWords,
  normalizeWord,
  sameWords,
  tokenizeWords,
  type DiffSegment,
} from "lib/text-diff";

/*
 * Polymarket V2 rule updates replace the rules JSON: supplied fields replace
 * the previous values, omitted fields keep them, and updates apply in chain
 * order. Polymarket usually copies the whole description and appends a
 * clarification, so each update is compared with the version before it to
 * show only what changed.
 *
 * Display only: the original ancillary data stays the source of truth for
 * commit/reveal, vote hashing, vote values and the getRequestRulesUpdates key.
 */

const ruleFields = ["title", "description", "res_data", "product_spec"];

// An edit plus a trailing addendum is only recognised when at least this many
// words before the addendum (or the whole previous text, if shorter) still
// match the end of the previous description.
const anchorWords = 8;

type ParsedRules = NonNullable<
  ReturnType<typeof parsePolymarketV2AncillaryData>
>;

export type PolymarketV2RulesVersion = {
  title: string;
  /** The `description` field alone, without resolution data or product spec. */
  description: string;
  resData: string;
  productSpec: string;
  outcomes: ParsedRules["outcomes"];
};

export type PolymarketV2FieldChange = { previous: string; next: string };

export type PolymarketV2DescriptionChange =
  | { kind: "unchanged" }
  | { kind: "appended"; addendum: string }
  // `addendum` is set when the previous ending still matches and new text
  // follows it; `diff` then covers only the text before the addendum.
  | { kind: "edited"; diff: DiffSegment[]; addendum?: string };

export type PolymarketV2RuleUpdate =
  | {
      status: "applied";
      description: PolymarketV2DescriptionChange;
      title?: PolymarketV2FieldChange;
      resolution?: PolymarketV2FieldChange;
      productSpec?: PolymarketV2FieldChange;
      /**
       * Published fields this update changed that the readable view cannot
       * show, such as `type` or non-text `res_data`. When set, the update is
       * also shown as published.
       */
      unshownFields?: string[];
    }
  // Not valid rules JSON: shown as published and stops derivation.
  | { status: "unreadable" }
  // Readable, but follows an unreadable update, so the previous version is
  // unknown and only the fields it supplies can be shown.
  | {
      status: "unverified";
      title?: string;
      description?: string;
      resolution?: string;
      productSpec?: string;
      /** Fields other than the rule fields; when set, shown as published. */
      unshownFields?: string[];
    };

export type PolymarketV2RuleHistory = {
  original: PolymarketV2RulesVersion;
  /** Rules after the last update applied before any unreadable one. */
  effective: PolymarketV2RulesVersion;
  /** False when an update could not be read; show the original rules then. */
  complete: boolean;
  updates: PolymarketV2RuleUpdate[];
  /**
   * Effective description with appended clarifications removed, since those
   * are already shown as separate updates.
   */
  baseDescription: string;
  /** Effective text in the same shape as the original Details description. */
  displayDescription: string;
  /** At least one applied update changed a field; false if all were no-ops. */
  hasChanges: boolean;
  titleChanged: boolean;
  descriptionChanged: boolean;
  outcomesChanged: boolean;
};

export type PolymarketV2OutcomeChange = {
  code: string;
  value: string;
  label: string;
  /** Set when the update changed or removed this outcome's label. */
  originalLabel?: string;
  status: "unchanged" | "relabeled" | "removed" | "added";
};

type Fields = Record<string, unknown>;

function asObject(value: unknown): Fields | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
}

function parseJson(text: string): Fields | undefined {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return undefined;
  }
}

// JSON with object keys sorted, so key order alone never counts as a change.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const object = asObject(value);
  if (object)
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}

// Fields whose published value changed but whose change is not rendered.
// Text rule fields are always rendered (as a diff or as unchanged when only
// whitespace or typography differs). Type 1 outcomes are rendered through their
// formatted mapping, which ignores tuple order, as the parser does. Other
// non-text res_data is rendered only through its formatted text, and any other
// field is never applied or rendered.
function findUnshownFields(
  update: Fields,
  previous: Fields,
  resolutionShown: boolean
) {
  const fields = Object.keys(update).filter((field) => {
    if (canonicalJson(update[field]) === canonicalJson(previous[field]))
      return false;
    if (!ruleFields.includes(field)) return true;
    if (
      typeof update[field] === "string" &&
      typeof previous[field] === "string"
    )
      return false;
    return field === "res_data" && !resolutionShown;
  });
  return fields.length ? fields : undefined;
}

function toVersion(parsed: ParsedRules, fields: Fields) {
  return {
    title: parsed.title,
    description: fields.description as string,
    resData: parsed.resData,
    productSpec:
      typeof fields.product_spec === "string" ? fields.product_spec : "",
    outcomes: parsed.outcomes,
  };
}

function hasValidRuleFields(update: Fields) {
  if (!ruleFields.some((field) => field in update)) return false;
  if (
    "title" in update &&
    (typeof update.title !== "string" || !update.title.trim())
  )
    return false;
  if (
    "description" in update &&
    (typeof update.description !== "string" || !update.description.trim())
  )
    return false;
  return !("product_spec" in update && typeof update.product_spec !== "string");
}

function compareDescriptions(
  previous: string,
  next: string
): PolymarketV2DescriptionChange {
  if (sameWords(previous, next)) return { kind: "unchanged" };

  const previousKeys = tokenizeWords(previous).map(normalizeWord);
  const nextTokens = tokenizeWords(next);
  if (
    nextTokens.length > previousKeys.length &&
    previousKeys.every((key, index) => normalizeWord(nextTokens[index]) === key)
  ) {
    return {
      kind: "appended",
      addendum: nextTokens.slice(previousKeys.length).join("").trim(),
    };
  }

  const diff = diffWords(previous, next);
  const last = diff.at(-1);
  const anchor = diff.at(-2);
  if (
    diff.length > 2 &&
    last?.kind === "added" &&
    anchor?.kind === "same" &&
    tokenizeWords(anchor.text).length >=
      Math.min(anchorWords, previousKeys.length)
  ) {
    return {
      kind: "edited",
      diff: diff.slice(0, -1),
      addendum: last.text.trim(),
    };
  }
  return { kind: "edited", diff };
}

// Removes earlier clarifications that still end the description word for word,
// newest first, so they are not shown both in the description and as updates.
// A clarification that was edited or removed no longer matches and is kept.
function stripAddenda(text: string, addenda: string[]) {
  let tokens: string[] = tokenizeWords(text);
  for (let index = addenda.length - 1; index >= 0; index -= 1) {
    const addendum = tokenizeWords(addenda[index]).map(normalizeWord);
    const start = tokens.length - addendum.length;
    if (
      start <= 0 ||
      !addendum.every(
        (key, offset) => normalizeWord(tokens[start + offset]) === key
      )
    )
      continue;
    tokens = tokens.slice(0, start);
  }
  return tokens.join("").trim();
}

function fieldChange(previous: string, next: string) {
  return sameWords(previous, next) ? undefined : { previous, next };
}

function readUnverified(text: string): PolymarketV2RuleUpdate {
  const update = parseJson(text);
  if (!update || !hasValidRuleFields(update)) return { status: "unreadable" };
  const resolution = update.res_data;
  return {
    status: "unverified",
    title: update.title as string | undefined,
    description: update.description as string | undefined,
    resolution:
      resolution === undefined
        ? undefined
        : typeof resolution === "string"
        ? resolution
        : JSON.stringify(resolution),
    productSpec: update.product_spec as string | undefined,
    unshownFields: (() => {
      const other = Object.keys(update).filter(
        (field) => !ruleFields.includes(field)
      );
      return other.length ? other : undefined;
    })(),
  };
}

/**
 * Applies V2 rule updates in order to the original rules in
 * `decodedAncillaryData` and describes what each update changed. Returns
 * undefined for anything that is not a canonical V2 request.
 */
export function derivePolymarketV2RuleHistory(
  decodedAncillaryData: string,
  updates: string[]
): PolymarketV2RuleHistory | undefined {
  const original = parsePolymarketV2AncillaryData(decodedAncillaryData);
  if (!original) return undefined;
  const originalFields = parseJson(original.rawRules);
  if (!originalFields) return undefined;
  const stamp = decodedAncillaryData.slice(original.rawRules.length);

  const originalVersion = toVersion(original, originalFields);
  let fields = originalFields;
  // Every published field as last set, including ones the merge ignores, so a
  // repeated unrendered value is not reported twice.
  let publishedFields = originalFields;
  let current = originalVersion;
  let baseDescription = originalVersion.description;
  const addenda: string[] = [];
  let complete = true;

  const results = updates.map((text): PolymarketV2RuleUpdate => {
    if (!complete) return readUnverified(text);

    const update = parseJson(text);
    const mergedFields = update && hasValidRuleFields(update) && { ...fields };
    if (update && mergedFields) {
      for (const field of ruleFields)
        if (field in update) mergedFields[field] = update[field];
    }
    const parsed =
      mergedFields &&
      parsePolymarketV2AncillaryData(JSON.stringify(mergedFields) + stamp);
    // Type 1 vote options come from res_data, so an update that breaks it
    // cannot be mapped onto the options being voted on. Text res_data must
    // stay text, or the resolution data would silently become blank; rules
    // without text res_data are left as they are.
    if (
      !update ||
      !mergedFields ||
      !parsed ||
      (original.outcomes
        ? !parsed.outcomes
        : typeof originalFields.res_data === "string" &&
          typeof mergedFields.res_data !== "string")
    ) {
      complete = false;
      return { status: "unreadable" };
    }

    const next = toVersion(parsed, mergedFields);
    const description = compareDescriptions(
      current.description,
      next.description
    );
    if (description.kind === "appended") addenda.push(description.addendum);
    if (description.kind === "edited") {
      const edited = description.addendum
        ? description.diff
            .filter(({ kind }) => kind !== "removed")
            .map(({ text }) => text)
            .join("")
        : next.description;
      baseDescription = stripAddenda(edited, addenda);
      if (description.addendum) addenda.push(description.addendum);
    }

    const resolution = fieldChange(current.resData, next.resData);
    const result: PolymarketV2RuleUpdate = {
      status: "applied",
      description,
      title: fieldChange(current.title, next.title),
      resolution,
      productSpec: fieldChange(current.productSpec, next.productSpec),
      unshownFields: findUnshownFields(
        update,
        publishedFields,
        Boolean(resolution || next.outcomes)
      ),
    };
    fields = mergedFields;
    publishedFields = { ...publishedFields, ...update };
    current = next;
    return result;
  });

  const displayDescription = [
    baseDescription,
    current.resData,
    current.productSpec,
  ]
    .filter((part) => part.trim())
    .join("\n\n");
  return {
    original: originalVersion,
    effective: current,
    complete,
    updates: results,
    baseDescription,
    displayDescription,
    hasChanges: results.some(
      (result) =>
        result.status === "applied" &&
        (result.description.kind !== "unchanged" ||
          Boolean(
            result.title ||
              result.resolution ||
              result.productSpec ||
              result.unshownFields
          ))
    ),
    titleChanged: !sameWords(originalVersion.title, current.title),
    descriptionChanged: !sameWords(original.description, displayDescription),
    outcomesChanged: !sameWords(originalVersion.resData, current.resData),
  };
}

/**
 * Compares Type 1 outcome labels before and after the updates, by p-code.
 * Returns undefined when there is nothing to compare or nothing changed.
 * Vote values never change; only the labels Polymarket attaches to them.
 */
export function comparePolymarketV2Outcomes(
  history: PolymarketV2RuleHistory | undefined
): PolymarketV2OutcomeChange[] | undefined {
  const before = history?.original.outcomes;
  const after = history?.effective.outcomes;
  if (!history?.complete || !before || !after) return undefined;
  const codes = [
    ...new Set([...before, ...after].map(({ code }) => code)),
  ].sort();
  const changes = codes.flatMap((code): PolymarketV2OutcomeChange[] => {
    const previous = before.find((outcome) => outcome.code === code);
    const next = after.find((outcome) => outcome.code === code);
    if (!next)
      return previous
        ? [{ ...previous, originalLabel: previous.label, status: "removed" }]
        : [];
    if (!previous) return [{ ...next, status: "added" }];
    return sameWords(previous.label, next.label)
      ? [{ ...next, status: "unchanged" }]
      : [{ ...next, originalLabel: previous.label, status: "relabeled" }];
  });
  return changes.some(({ status }) => status !== "unchanged")
    ? changes
    : undefined;
}

export type PolymarketV2VoteWarning =
  // Type 1 labels changed; each outcome can be named by p-code and value.
  | { kind: "outcomes"; changes: PolymarketV2OutcomeChange[] }
  // Text resolution data changed, so the options parsed from the original
  // text may no longer match the updated rules.
  | { kind: "resolution" }
  // An update could not be read, so the effective rules are unknown.
  | { kind: "unreadable" };

/**
 * The warning to show next to vote inputs, which always use the original
 * options. Undefined when the updates leave the outcomes as they were.
 */
export function getPolymarketV2VoteWarning(
  history: PolymarketV2RuleHistory | undefined
): PolymarketV2VoteWarning | undefined {
  if (!history) return undefined;
  if (!history.complete) return { kind: "unreadable" };
  const changes = comparePolymarketV2Outcomes(history);
  if (changes) return { kind: "outcomes", changes };
  return history.outcomesChanged ? { kind: "resolution" } : undefined;
}
