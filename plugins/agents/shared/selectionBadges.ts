// Selection badges: text selected in the document goes into the message as a
// badge. The message keeps each badge as an assistant-ui directive,
// `:selection{label="…" name="{\"quote\":\"…\"}"}`. The model gets each badge as
// Markdown quote lines.

/** The directive type of a selection badge. */
export const SELECTION_TYPE = "selection";

/**
 * The longest selection kept as a badge. assistant-ui reads at most 1,024
 * characters of a directive's name, so a longer selection is quoted as text.
 */
export const MAX_BADGE_TEXT = 900;

const MAX_LABEL = 40;

/** A directive of the composer, as assistant-ui's formatter takes it. */
export interface SelectionBadgeItem {
  id: string;
  type: typeof SELECTION_TYPE;
  label: string;
}

export type SelectionSegment =
  | { kind: "text"; text: string }
  | { kind: "selection"; label: string; text: string };

/**
 * Returns the badge of a selection, or undefined when it is too long for one.
 * The ID is JSON, so it contains "}" and assistant-ui always writes the quoted
 * form that {@link selectionSegments} reads.
 *
 * @param text the Markdown of the selection.
 * @returns the directive item, or undefined.
 */
export function selectionBadgeItem(
  text: string
): SelectionBadgeItem | undefined {
  if (!text.trim() || text.length > MAX_BADGE_TEXT) {
    return undefined;
  }
  return {
    id: JSON.stringify({ quote: text }),
    type: SELECTION_TYPE,
    label: badgeLabel(text),
  };
}

/**
 * Returns the short label of a badge.
 *
 * @param text the selected text.
 * @returns the first characters on one line.
 */
export function badgeLabel(text: string) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL - 1)}…` : line;
}

/**
 * Formats text as Markdown quote lines.
 *
 * @param text the quoted text.
 * @returns the quote lines.
 */
export function quoteLines(text: string) {
  return text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

const quoted = String.raw`"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"`;
const badgePattern = new RegExp(
  `:${SELECTION_TYPE}\\{label=(${quoted}) name=(${quoted})\\}`,
  "gu"
);

/**
 * Splits a message into text and selection badges, in order.
 *
 * @param text the message, as the composer writes it.
 * @returns the segments.
 */
export function selectionSegments(text: string): SelectionSegment[] {
  const segments: SelectionSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(badgePattern)) {
    const quote = readQuote(match[2]);
    if (quote === undefined) {
      continue;
    }
    if (match.index > lastIndex) {
      segments.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }
    segments.push({
      kind: "selection",
      label: JSON.parse(match[1]),
      text: quote,
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ kind: "text", text: text.slice(lastIndex) });
  }
  return segments;
}

/**
 * Returns the message for the model: each badge becomes Markdown quote lines
 * on their own lines, followed by the text written after it.
 *
 * @param text the message, as the composer writes it.
 * @returns the message with quotes in place of badges.
 */
export function selectionsForModel(text: string) {
  return selectionSegments(text)
    .map((segment, index, all) => {
      const previous = all[index - 1];
      if (segment.kind === "text") {
        // The spaces around a badge separate it, they are not part of the text.
        let value = segment.text;
        if (previous?.kind === "selection") {
          value = value.replace(/^ +/, "");
        }
        if (all[index + 1]?.kind === "selection") {
          value = value.replace(/ +$/, "");
        }
        return value;
      }
      const before =
        !previous ||
        previous.kind === "selection" ||
        previous.text.endsWith("\n")
          ? ""
          : "\n";
      return `${before}${quoteLines(segment.text)}\n\n`;
    })
    .join("")
    .trimEnd();
}

/**
 * Returns the message with the labels of its badges, such as for a title.
 *
 * @param text the message, as the composer writes it.
 * @returns the message with quoted labels in place of badges.
 */
export function selectionLabels(text: string) {
  return selectionSegments(text)
    .map((segment) =>
      segment.kind === "text" ? segment.text : `“${segment.label}”`
    )
    .join("");
}

function readQuote(name: string) {
  try {
    const value: unknown = JSON.parse(JSON.parse(name));
    if (
      typeof value === "object" &&
      value !== null &&
      "quote" in value &&
      typeof value.quote === "string"
    ) {
      return value.quote;
    }
  } catch {
    // Not a badge, such as a directive the user typed.
  }
  return undefined;
}
