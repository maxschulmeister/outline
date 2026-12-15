import { t } from "i18next";
import { CSRF } from "@shared/constants";
import { getCSRFToken } from "~/utils/csrf";

interface RewriteOptions {
  /** The document of the passage, for context. */
  documentId: string;
  /** The passage, in Markdown. */
  text: string;
  /** The text before the passage in its block, which stays. */
  before: string;
  /** The text after the passage in its block, which stays. */
  after: string;
  /** How to rewrite it. */
  instruction: string;
  signal: AbortSignal;
  /** Receives the rewrite so far. */
  onText: (text: string) => void;
}

/** A line of the rewrite stream. */
type RewriteLine = { text: string } | { done: string } | { error: string };

/**
 * Streams a rewrite of a passage from the user's connected model.
 *
 * @param options the passage, the instruction and the stream callbacks.
 * @returns the rewrite, in Markdown.
 * @throws if the request or the model fails, with a message to show.
 */
export async function streamRewrite({
  documentId,
  text,
  before,
  after,
  instruction,
  signal,
  onText,
}: RewriteOptions): Promise<string> {
  const response = await fetch("/api/agents.rewrite", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      [CSRF.headerName]: getCSRFToken(),
    },
    body: JSON.stringify({ documentId, text, before, after, instruction }),
    signal,
  });
  const unexpected = t("The response ended unexpectedly. Please try again.");
  if (!response.ok || !response.body) {
    // A proxy in front of the server may answer with an HTML page.
    const body: { message?: string } = await response.json().catch(() => ({}));
    throw new Error(body.message ?? unexpected);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      const data: RewriteLine = JSON.parse(line);
      if ("error" in data) {
        throw new Error(data.error);
      }
      if ("done" in data) {
        return data.done;
      }
      onText(data.text);
    }
    if (done) {
      throw new Error(unexpected);
    }
  }
}
