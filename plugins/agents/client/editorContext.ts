import { action, observable } from "mobx";
import type { Node } from "prosemirror-model";
import type { Editor } from "~/editor";
import type { EditorContext } from "../shared/types";

/** The longest excerpt sent to the agent, matching the API limit. */
const maxLength = 20_000;

/** The most excerpts pinned to the composer at once. */
const maxQuotes = 5;

/**
 * Reads the part of the document the user is pointing at: the selected text,
 * or the block containing the cursor. This is the only editor-specific code
 * for agent context.
 *
 * @param editor the document editor.
 * @returns the selection or cursor context, or undefined if there is none.
 */
export function readEditorContext(editor: Editor): EditorContext | undefined {
  const { doc, selection } = editor.view.state;
  const heading = sectionHeading(doc, selection.from);

  if (!selection.empty) {
    const text =
      editor.serializer
        .serialize(doc.cut(selection.from, selection.to))
        .trim() || doc.textBetween(selection.from, selection.to, "\n").trim();
    return text ? excerpt("selection", text, heading) : undefined;
  }

  // An empty block, such as a new line, is described by the block before it.
  let block: Node | undefined;
  let offset = 0;
  doc.forEach((node, nodeOffset) => {
    if (nodeOffset <= selection.from && (node.textContent || !block)) {
      block = node;
      offset = nodeOffset;
    }
  });
  if (!block?.textContent.trim()) {
    return undefined;
  }
  const text = editor.serializer
    .serialize(doc.cut(offset, offset + block.nodeSize))
    .trim();
  return text ? excerpt("cursor", text, heading) : undefined;
}

function excerpt(
  kind: EditorContext["kind"],
  text: string,
  heading: string | undefined
): EditorContext {
  return {
    kind,
    text: text.slice(0, maxLength),
    ...(heading ? { heading: heading.slice(0, 500) } : {}),
  };
}

function sectionHeading(doc: Node, position: number) {
  let heading: string | undefined;
  doc.forEach((node, offset) => {
    if (offset < position && node.type.name === "heading") {
      heading = node.textContent.trim() || heading;
    }
  });
  return heading;
}

/**
 * Excerpts the user pinned for the agent, and requests to focus its composer,
 * per document. Kept outside the panel so the editor toolbar can pin before
 * the panel has opened.
 */
class AgentContextStore {
  /**
   * Returns the pinned excerpts for a document.
   *
   * @param documentId the document.
   * @returns the pinned excerpts, oldest first.
   */
  quotes(documentId: string): EditorContext[] {
    return this.pinned.get(documentId) ?? emptyQuotes;
  }

  /**
   * Pins an excerpt for the next message, ignoring duplicates.
   *
   * @param documentId the document.
   * @param quote the excerpt.
   */
  pin = action((documentId: string, quote: EditorContext) => {
    const quotes = this.quotes(documentId);
    if (!quotes.some((existing) => existing.text === quote.text)) {
      this.pinned.set(documentId, [...quotes, quote].slice(-maxQuotes));
    }
  });

  /**
   * Removes one pinned excerpt.
   *
   * @param documentId the document.
   * @param quote the excerpt to remove.
   */
  unpin = action((documentId: string, quote: EditorContext) => {
    this.pinned.set(
      documentId,
      this.quotes(documentId).filter((existing) => existing !== quote)
    );
  });

  /**
   * Removes all pinned excerpts, after they were sent.
   *
   * @param documentId the document.
   */
  clear = action((documentId: string) => {
    this.pinned.delete(documentId);
  });

  /**
   * Asks the agent panel of a document to focus its composer.
   *
   * @param documentId the document.
   */
  requestFocus = action((documentId: string) => {
    this.focusRequests.set(documentId, true);
  });

  /**
   * Whether the composer was asked to take focus.
   *
   * @param documentId the document.
   * @returns true if a focus request is pending.
   */
  wantsFocus(documentId: string) {
    return this.focusRequests.get(documentId) ?? false;
  }

  /**
   * Marks a focus request as handled.
   *
   * @param documentId the document.
   */
  consumeFocus = action((documentId: string) => {
    this.focusRequests.delete(documentId);
  });

  private pinned = observable.map<string, EditorContext[]>();

  private focusRequests = observable.map<string, boolean>();
}

const emptyQuotes: EditorContext[] = [];

export const agentContext = new AgentContextStore();
