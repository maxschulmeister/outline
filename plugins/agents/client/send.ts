import { CSRF } from "@shared/constants";
import { getCSRFToken } from "~/utils/csrf";
import type { Chat, Provider, ThinkingLevel } from "../shared/types";

interface SendInput {
  documentId: string;
  model: string;
  provider: Provider;
  thinkingLevel?: ThinkingLevel;
  id?: string;
  messageCount: number;
  prompt: string;
}

/**
 * Sends a prompt and decodes the agent’s newline-delimited response.
 *
 * @param input the document, chat version and prompt.
 * @param signal the signal for stopping the request.
 * @param onDelta receives successive fragments of the reply.
 * @returns the saved chat, including any suggested edit.
 * @throws if the request fails or ends without a saved chat.
 */
export async function send(
  input: SendInput,
  signal: AbortSignal,
  onDelta: (delta: string) => void
): Promise<Chat> {
  const response = await fetch("/api/agents.send", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      [CSRF.headerName]: getCSRFToken(),
    },
    body: JSON.stringify(input),
    signal,
  });

  if (!response.ok) {
    const { message } = await response.json();
    throw new Error(message);
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (reader) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      const event: { delta: string } | { error: string } | { chat: Chat } =
        JSON.parse(line);
      if ("error" in event) {
        throw new Error(event.error);
      }
      if ("chat" in event) {
        return event.chat;
      }
      onDelta(event.delta);
    }
    if (done) {
      break;
    }
  }
  throw new Error("The response ended unexpectedly. Please try again.");
}
