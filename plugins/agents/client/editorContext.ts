import { action, observable } from "mobx";
import type { Editor } from "~/editor";

/**
 * Reads the text selected in the document editor as Markdown. This is the
 * only editor-specific code of the agent panel.
 *
 * @param editor the document editor.
 * @returns the selection, or undefined if nothing is selected.
 */
export function readSelection(editor: Editor): string | undefined {
  const { doc, selection } = editor.view.state;
  if (selection.empty) {
    return undefined;
  }
  const text =
    editor.serializer.serialize(doc.cut(selection.from, selection.to)).trim() ||
    doc.textBetween(selection.from, selection.to, "\n").trim();
  return text || undefined;
}

/**
 * Selections that the editor toolbar sends to the agent composer, per
 * document. Kept outside the panel so they arrive before it has opened.
 */
class AgentContextStore {
  /**
   * Asks the agent panel of a document to focus its composer, and to add a selection.
   *
   * @param documentId the document.
   * @param quote the selected text, if any.
   */
  request = action((documentId: string, quote?: string) => {
    const quotes = this.requests.get(documentId) ?? [];
    this.requests.set(documentId, quote ? [...quotes, quote] : quotes);
  });

  /**
   * Returns the pending request for a document.
   *
   * @param documentId the document.
   * @returns the selections to add, or undefined if there is no request.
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
