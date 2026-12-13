import { action, observable } from "mobx";
import type { Node } from "prosemirror-model";
import type { Editor } from "~/editor";
import type { EditorContext } from "../shared/types";

/** The longest excerpt sent to the agent, matching the API limit. */
const maxLength = 20_000;

/**
 * Reads the text selected in the document editor. This is the only
 * editor-specific code for agent context.
 *
 * @param editor the document editor.
 * @returns the selection, or undefined if nothing is selected.
 */
export function readEditorContext(editor: Editor): EditorContext | undefined {
  const { doc, selection } = editor.view.state;
  if (selection.empty) {
    return undefined;
  }
  const text = (
    editor.serializer.serialize(doc.cut(selection.from, selection.to)).trim() ||
    doc.textBetween(selection.from, selection.to, "\n").trim()
  ).slice(0, maxLength);
  if (!text) {
    return undefined;
  }
  const heading = sectionHeading(doc, selection.from);
  return heading ? { text, heading: heading.slice(0, 500) } : { text };
}

/**
 * Formats a passage as a Markdown quote, for feedback written below it.
 *
 * @param text the passage.
 * @returns the quoted passage.
 */
export function toQuote(text: string) {
  return text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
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
 * Passages to quote in the agent composer, per document. Kept outside the
 * panel so the editor toolbar can quote before the panel has opened.
 */
class AgentContextStore {
  /**
   * Asks the agent panel of a document to focus its composer, and to quote a passage.
   *
   * @param documentId the document.
   * @param quote the passage to quote, if any.
   */
  request = action((documentId: string, quote?: string) => {
    const quotes = this.requests.get(documentId) ?? [];
    this.requests.set(documentId, quote ? [...quotes, quote] : quotes);
  });

  /**
   * Returns the pending request for a document.
   *
   * @param documentId the document.
   * @returns the passages to quote, or undefined if there is no request.
   */
  pending(documentId: string): string[] | undefined {
    return this.requests.get(documentId);
  }

  /**
   * Marks the request for a document as handled.
   *
   * @param documentId the document.
   */
  take = action((documentId: string) => {
    this.requests.delete(documentId);
  });

  private requests = observable.map<string, string[]>();
}

export const agentContext = new AgentContextStore();
