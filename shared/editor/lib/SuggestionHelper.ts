import { Fragment } from "prosemirror-model";
import type { Mark, MarkType, Node } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import type { ProsemirrorData } from "../../types";

/** The names of the marks of a suggested change. */
export const SuggestionMarkName = {
  /** Text that a suggestion adds. */
  Insertion: "suggestion_insertion",
  /** Text that a suggestion removes. */
  Deletion: "suggestion_deletion",
} as const;

/**
 * Why a change cannot be made while a suggestion is pending, or cannot be
 * suggested, written for the agents that make changes.
 */
export const SuggestionMessage = {
  /** The text to change has a pending suggestion. */
  PendingText:
    "The text has a pending suggestion. Ask the user to accept or reject it before changing this text.",
  /** The document to replace has a pending suggestion. */
  PendingDocument:
    "The document has a pending suggestion. Ask the user to accept or reject it before replacing the whole document.",
  /** The change adds or removes a block that has no text to mark. */
  Unsupported:
    "This change cannot be suggested, as it adds or removes a block without text, such as a divider, an image block or an embed. Suggest the other changes separately.",
} as const;

/** Why a change cannot be shown as a suggestion. */
export type SuggestionErrorReason = "overlap" | "unsupported";

/**
 * Thrown when a change cannot be shown as a suggestion: it changes text that
 * already has a pending suggestion, or a block without text, such as a
 * divider or an embed.
 */
export class SuggestionError extends Error {
  public reason: SuggestionErrorReason;

  constructor(reason: SuggestionErrorReason) {
    super(
      reason === "overlap"
        ? "The change overlaps a pending suggestion"
        : "The change includes a block without text"
    );
    this.reason = reason;
  }
}

/**
 * Suggested changes are kept in the document: the text a suggestion removes
 * stays, with a deletion mark, and the text it adds follows, with an insertion
 * mark. A block that a suggestion adds or removes has the mark on all of its
 * text, since collaborative editing keeps marks on text only.
 */
export class SuggestionHelper {
  /**
   * Builds the document that suggests changing one document into another.
   *
   * @param before the current document, which may have other suggestions.
   * @param after the changed document.
   * @param id the id of the suggestion.
   * @param color the color of the author of the suggestion.
   * @returns the current document with the change as a suggestion, or the
   * current document when nothing changed.
   * @throws SuggestionError if the change cannot be shown as a suggestion.
   */
  public static build(
    before: Node,
    after: Node,
    id: string,
    color: string | null = null
  ): Node {
    if (before.eq(after)) {
      return before;
    }
    const { schema } = before.type;
    const insertion = schema.marks[SuggestionMarkName.Insertion];
    const deletion = schema.marks[SuggestionMarkName.Deletion];
    if (!insertion || !deletion) {
      throw new SuggestionError("unsupported");
    }
    const merger = new Merger(
      insertion.create({ id, color }),
      deletion.create({ id, color })
    );
    const content = merger.mergeContent(before.content, after.content);
    if (!before.type.validContent(content)) {
      throw new SuggestionError("unsupported");
    }
    return before.copy(content);
  }

  /**
   * Diffs two versions of inline content word by word. Changes with only
   * whitespace between them are joined, so they read as a replaced phrase
   * rather than a list of replaced words.
   *
   * @param before the old inline content.
   * @param after the new inline content.
   * @returns the runs that stay and that change, as inline nodes, in order.
   */
  public static diffInline(before: Fragment, after: Fragment) {
    const runs = diff(tokenize(before), tokenize(after), (a, b) => a.eq(b));
    const joined: InlineRun[] = [];
    runs.forEach((run, index) => {
      const previous = joined[joined.length - 1];
      const next = runs[index + 1];
      if (
        run.equal &&
        previous &&
        !previous.equal &&
        next &&
        !next.equal &&
        run.before.every((node) => !node.text?.trim())
      ) {
        previous.before.push(...run.before);
        previous.after.push(...run.before);
      } else if (!run.equal && previous && !previous.equal) {
        previous.before.push(...run.before);
        previous.after.push(...run.after);
      } else {
        joined.push(
          run.equal
            ? { equal: true, before: [...run.before] }
            : { equal: false, before: [...run.before], after: [...run.after] }
        );
      }
    });
    return joined;
  }

  /**
   * Accepts a suggestion: removes the text it removes and keeps the text it
   * adds.
   *
   * @param tr the transform to add the steps to.
   * @param id the suggestion, or all suggestions when not given.
   * @returns the transform.
   */
  public static accept(tr: Transform, id?: string) {
    return resolve(tr, true, id);
  }

  /**
   * Rejects a suggestion: keeps the text it removes and removes the text it
   * adds.
   *
   * @param tr the transform to add the steps to.
   * @param id the suggestion, or all suggestions when not given.
   * @returns the transform.
   */
  public static reject(tr: Transform, id?: string) {
    return resolve(tr, false, id);
  }

  /**
   * Returns the ids of the pending suggestions in a document.
   *
   * @param doc the document.
   * @returns the ids, in document order.
   */
  public static ids(doc: Node) {
    const ids = new Set<string>();
    doc.descendants((node) => {
      node.marks.forEach((mark) => {
        if (isSuggestion(mark)) {
          ids.add(mark.attrs.id);
        }
      });
    });
    return [...ids];
  }

  /**
   * Returns a document as it is without its pending suggestions.
   *
   * @param doc the document.
   * @returns the document with every suggestion rejected.
   */
  public static withoutSuggestions(doc: Node) {
    return SuggestionHelper.ids(doc).length
      ? SuggestionHelper.reject(new Transform(doc)).doc
      : doc;
  }

  /**
   * Describes the change of a suggestion as a preview: the text it removes
   * above the text it adds, with their suggestion marks. Separate parts of the
   * change are joined with an ellipsis, and long text is shortened.
   *
   * @param doc the document with the suggestion.
   * @param id the suggestion.
   * @returns the description, as a document.
   */
  public static excerpt(doc: Node, id: string): ProsemirrorData {
    // The parts of each side of the change, in order, and the mark of a side.
    const sides = new Map<string, { parts: string[]; mark: Mark }>();
    let previous: { name: string; end: number } | undefined;

    doc.descendants((node, pos) => {
      if (!node.isInline) {
        return true;
      }
      const mark = node.marks.find(
        (item) => isSuggestion(item) && item.attrs.id === id
      );
      const text = node.isText ? node.text : node.textContent;
      if (!mark || !text) {
        return false;
      }
      const side = sides.get(mark.type.name) ?? { parts: [], mark };
      sides.set(mark.type.name, side);

      // Text that continues the previous part of the same side joins it.
      if (previous?.name === mark.type.name && previous.end === pos) {
        side.parts[side.parts.length - 1] += text;
      } else {
        side.parts.push(text);
      }
      previous = { name: mark.type.name, end: pos + node.nodeSize };
      return false;
    });

    const content: ProsemirrorData[] = [];
    for (const name of [
      SuggestionMarkName.Deletion,
      SuggestionMarkName.Insertion,
    ]) {
      // A side that only changes whitespace has no text to show.
      const side = sides.get(name);
      const text = side?.parts
        .map((part) => part.trim())
        .filter(Boolean)
        .join(" \u2026 ");
      if (!side || !text) {
        continue;
      }
      content.push({
        type: "paragraph",
        content: [
          {
            type: "text",
            text:
              text.length > excerptLength
                ? `${text.slice(0, excerptLength).trimEnd()}\u2026`
                : text,
            marks: [side.mark.toJSON()],
          },
        ],
      });
    }
    return { type: "doc", content };
  }

  /**
   * Returns whether a range of a document has a pending suggestion.
   *
   * @param doc the document.
   * @param from the start of the range.
   * @param to the end of the range.
   * @returns true if text in the range is part of a suggestion.
   */
  public static isPending(doc: Node, from: number, to: number) {
    let pending = false;
    doc.nodesBetween(from, to, (node) => {
      pending ||= node.marks.some(isSuggestion);
      return !pending;
    });
    return pending;
  }
}

/** The most characters of a change that its excerpt shows. */
const excerptLength = 280;

/** The most pairs that are compared when two sequences are diffed. */
const maxDiffSize = 4_000_000;

/** Splits text into words, runs of whitespace and single punctuation marks. */
const tokenPattern = /\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_]/gu;

/** A run of a diff: items that stay, or items that are replaced. */
type DiffRun<T> =
  | { equal: true; before: T[] }
  | { equal: false; before: T[]; after: T[] };

/** A run of an inline diff: inline nodes that stay, or that are replaced. */
export type InlineRun = DiffRun<Node>;

/**
 * Diffs two sequences by their longest common subsequence.
 *
 * @param before the old sequence.
 * @param after the new sequence.
 * @param eq whether two items are the same.
 * @returns the runs that stay and that change, in order.
 */
function diff<T>(before: T[], after: T[], eq: (a: T, b: T) => boolean) {
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    eq(before[start], after[start])
  ) {
    start++;
  }
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    eq(before[before.length - 1 - end], after[after.length - 1 - end])
  ) {
    end++;
  }
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);

  // Pairs of indexes that stay, from the longest common subsequence, or none
  // when the sequences are too long to compare.
  const kept: [number, number][] = [];
  if (a.length && b.length && a.length * b.length <= maxDiffSize) {
    const lengths = Array.from(
      { length: a.length + 1 },
      () => new Uint32Array(b.length + 1)
    );
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        lengths[i][j] = eq(a[i], b[j])
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (eq(a[i], b[j])) {
        kept.push([i, j]);
        i++;
        j++;
      } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
        i++;
      } else {
        j++;
      }
    }
  }

  const runs: DiffRun<T>[] = [];
  const pushEqual = (items: T[]) => {
    const last = runs[runs.length - 1];
    if (last?.equal) {
      last.before.push(...items);
    } else if (items.length) {
      runs.push({ equal: true, before: items });
    }
  };
  const pushChange = (removed: T[], added: T[]) => {
    if (removed.length || added.length) {
      runs.push({ equal: false, before: removed, after: added });
    }
  };

  pushEqual(before.slice(0, start));
  let i = 0;
  let j = 0;
  for (const [ki, kj] of kept) {
    pushChange(a.slice(i, ki), b.slice(j, kj));
    pushEqual([a[ki]]);
    i = ki + 1;
    j = kj + 1;
  }
  pushChange(a.slice(i), b.slice(j));
  pushEqual(before.slice(before.length - end));
  return runs;
}

/**
 * Returns whether a mark is part of a suggestion.
 *
 * @param mark the mark.
 * @returns true for insertion and deletion marks.
 */
function isSuggestion(mark: Mark) {
  return (
    mark.type.name === SuggestionMarkName.Insertion ||
    mark.type.name === SuggestionMarkName.Deletion
  );
}

/**
 * Returns the children of a fragment.
 *
 * @param fragment the fragment.
 * @returns the child nodes.
 */
function childrenOf(fragment: Fragment) {
  const children: Node[] = [];
  fragment.forEach((child) => children.push(child));
  return children;
}

/** Merges an old and a new version of content into one with suggestion marks. */
class Merger {
  constructor(
    private insertion: Mark,
    private deletion: Mark
  ) {}

  /**
   * Merges the content of two versions of a node. Blocks that stay are kept,
   * and blocks of the same kind are merged into each other.
   *
   * @param before the old content.
   * @param after the new content.
   * @returns the merged content.
   */
  public mergeContent(before: Fragment, after: Fragment) {
    const result: Node[] = [];
    for (const run of diff(childrenOf(before), childrenOf(after), (a, b) =>
      a.eq(b)
    )) {
      if (run.equal) {
        result.push(...run.before);
        continue;
      }

      // Blocks of the same kind at the start and the end of a change are
      // merged, so only their changed text is marked.
      const removed = run.before;
      const added = run.after;
      const head: Node[] = [];
      const tail: Node[] = [];
      while (head.length < Math.min(removed.length, added.length)) {
        const merged = this.mergeNode(removed[head.length], added[head.length]);
        if (!merged) {
          break;
        }
        head.push(merged);
      }
      while (
        head.length + tail.length <
        Math.min(removed.length, added.length)
      ) {
        const merged = this.mergeNode(
          removed[removed.length - 1 - tail.length],
          added[added.length - 1 - tail.length]
        );
        if (!merged) {
          break;
        }
        tail.unshift(merged);
      }

      result.push(...head);
      const changed = [
        ...removed
          .slice(head.length, removed.length - tail.length)
          .map((node) => this.markBlock(node, this.deletion)),
        ...added
          .slice(head.length, added.length - tail.length)
          .map((node) => this.markBlock(node, this.insertion)),
      ];
      changed.forEach((node) => {
        if (node) {
          result.push(node);
        }
      });
      result.push(...tail);
    }
    return Fragment.fromArray(result);
  }

  /**
   * Merges two versions of a block of the same kind.
   *
   * @param before the old block.
   * @param after the new block.
   * @returns the merged block, or undefined if the blocks differ in kind.
   */
  private mergeNode(before: Node, after: Node): Node | undefined {
    if (!before.sameMarkup(after) || before.isLeaf || before.isAtom) {
      return undefined;
    }
    if (before.isTextblock) {
      return before.copy(this.mergeInline(before, after));
    }
    const content = this.mergeContent(before.content, after.content);
    return before.type.validContent(content) ? before.copy(content) : undefined;
  }

  /**
   * Merges the text of two versions of a textblock word by word.
   *
   * @param before the old textblock.
   * @param after the new textblock.
   * @returns the merged inline content.
   */
  private mergeInline(before: Node, after: Node) {
    const result: Node[] = [];
    for (const run of SuggestionHelper.diffInline(
      before.content,
      after.content
    )) {
      if (run.equal) {
        result.push(...run.before);
      } else {
        run.before.forEach((node) =>
          result.push(this.markInline(before, node, this.deletion))
        );
        run.after.forEach((node) =>
          result.push(this.markInline(before, node, this.insertion))
        );
      }
    }
    return Fragment.fromArray(result);
  }

  /**
   * Adds a suggestion mark to an inline node.
   *
   * @param parent the textblock of the node.
   * @param node the inline node.
   * @param mark the suggestion mark.
   * @returns the marked node.
   * @throws SuggestionError if the node has a suggestion or cannot be marked.
   */
  private markInline(parent: Node, node: Node, mark: Mark) {
    if (node.marks.some(isSuggestion)) {
      throw new SuggestionError("overlap");
    }
    if (!parent.type.allowsMarkType(mark.type)) {
      throw new SuggestionError("unsupported");
    }
    return node.mark(mark.addToSet(node.marks));
  }

  /**
   * Adds a suggestion mark to all text of a block. Empty textblocks have no
   * text to mark: they stay when removed, and are left out when added.
   *
   * @param node the block.
   * @param mark the suggestion mark.
   * @returns the marked block, or undefined for an added block without text.
   * @throws SuggestionError if the block has a suggestion or cannot be marked.
   */
  private markBlock(node: Node, mark: Mark): Node | undefined {
    const keepEmpty = mark === this.deletion;
    if (node.isLeaf || node.isAtom) {
      throw new SuggestionError("unsupported");
    }
    if (node.isTextblock) {
      if (!node.childCount) {
        return keepEmpty ? node : undefined;
      }
      const marked: Node[] = [];
      node.forEach((child) => marked.push(this.markInline(node, child, mark)));
      return node.copy(Fragment.fromArray(marked));
    }
    const children: Node[] = [];
    node.forEach((child) => {
      const marked = this.markBlock(child, mark);
      if (marked) {
        children.push(marked);
      }
    });
    if (!children.length) {
      return keepEmpty ? node : undefined;
    }
    const content = Fragment.fromArray(children);
    if (!node.type.validContent(content)) {
      throw new SuggestionError("unsupported");
    }
    return node.copy(content);
  }
}

/**
 * Splits inline content into words, whitespace, punctuation and inline nodes.
 *
 * @param content the inline content.
 * @returns the tokens, as inline nodes.
 */
function tokenize(content: Fragment) {
  const tokens: Node[] = [];
  content.forEach((child) => {
    if (!child.isText || !child.text) {
      tokens.push(child);
      return;
    }
    for (const [part] of child.text.matchAll(tokenPattern)) {
      tokens.push(child.type.schema.text(part, child.marks));
    }
  });
  return tokens;
}

/**
 * Accepts or rejects suggestions.
 *
 * @param tr the transform to add the steps to.
 * @param accept whether to accept rather than reject.
 * @param id the suggestion, or all suggestions when not given.
 * @returns the transform.
 */
function resolve(tr: Transform, accept: boolean, id?: string) {
  const { marks } = tr.doc.type.schema;
  const removedType =
    marks[accept ? SuggestionMarkName.Deletion : SuggestionMarkName.Insertion];
  const keptType =
    marks[accept ? SuggestionMarkName.Insertion : SuggestionMarkName.Deletion];
  if (!removedType || !keptType) {
    return tr;
  }
  const matches = (mark: Mark, type: MarkType) =>
    mark.type === type && (id === undefined || mark.attrs.id === id);
  const isRemoved = (node: Node) =>
    node.marks.some((mark) => matches(mark, removedType));

  // Text with the removed mark is deleted, and so are blocks whose text all
  // has it, as long as their parent stays valid without them.
  const ranges: [number, number][] = [];
  const collect = (parent: Node, contentStart: number) => {
    const covered: boolean[] = [];
    parent.forEach((child, _offset, index) => {
      covered[index] = !child.isInline && isCovered(child, isRemoved);
    });
    const remaining = () =>
      Fragment.fromArray(
        childrenOf(parent.content).filter((_child, index) => !covered[index])
      );
    if (covered.includes(true) && !parent.type.validContent(remaining())) {
      // One covered block stays, emptied of its text, so the parent keeps the
      // content it needs. A block of the parent's default type is preferred,
      // so an emptied document keeps an empty paragraph.
      const { defaultType } = parent.type.contentMatch;
      const kept = covered.findIndex(
        (isCovered, index) =>
          isCovered && parent.child(index).type === defaultType
      );
      covered[kept === -1 ? covered.indexOf(true) : kept] = false;
      if (!parent.type.validContent(remaining())) {
        covered.fill(false);
      }
    }
    parent.forEach((child, offset, index) => {
      const pos = contentStart + offset;
      if (covered[index] || (child.isInline && isRemoved(child))) {
        ranges.push([pos, pos + child.nodeSize]);
      } else if (!child.isInline && !child.isLeaf) {
        collect(child, pos + 1);
      }
    });
  };
  collect(tr.doc, 0);
  for (const [from, to] of ranges.reverse()) {
    tr.delete(from, to);
  }

  tr.doc.descendants((node, pos) => {
    if (!node.isInline) {
      return true;
    }
    node.marks.forEach((mark) => {
      if (matches(mark, keptType)) {
        tr.removeMark(pos, pos + node.nodeSize, mark);
      }
    });
    return false;
  });
  return tr;
}

/**
 * Returns whether all text of a block matches a test. Empty textblocks have no
 * text and do not count.
 *
 * @param node the block.
 * @param test the test for inline nodes.
 * @returns true if the block has text and all of it matches.
 */
function isCovered(node: Node, test: (inline: Node) => boolean) {
  let found = false;
  let covered = true;
  node.descendants((child) => {
    if (!covered) {
      return false;
    }
    if (child.isInline) {
      found = true;
      covered = test(child);
      return false;
    }
    if (child.isLeaf || child.isAtom) {
      covered = false;
    }
    return true;
  });
  return found && covered;
}
