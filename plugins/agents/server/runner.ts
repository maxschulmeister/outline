import childProcess from "node:child_process";
import path from "node:path";
import type {
  AgentInput,
  AgentResult,
  AgentStreamEvent,
} from "../shared/types";
import { ProviderLimitError } from "./errors";
import { buildLocalWorkerEnv } from "./piExtensions";
import type {
  DocumentEditHandler,
  WorkerInputMessage,
  WorkerOutputMessage,
  WorkspaceToolHandler,
} from "./worker";

/**
 * Runs one document assistant turn outside the server process.
 *
 * @param input the authorized document snapshot, conversation and model credentials.
 * @param signal cancels the worker when the request ends.
 * @param onEvent receives the turn's session events as they arrive.
 * @param onEdit applies document edits requested by the worker in the host process.
 * @param onTool runs Outline tools requested by the worker in the host process.
 * @returns the assistant message.
 * @throws if cancelled, timed out or the worker fails.
 */
export async function runAgent(
  input: AgentInput,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void,
  onEdit?: DocumentEditHandler,
  onTool?: WorkspaceToolHandler
): Promise<AgentResult> {
  signal.throwIfAborted();
  const hasLocalExtensions = Boolean(
    input.extensions?.length && input.agentDir
  );
  const child = childProcess.fork(path.join(__dirname, "worker.js"), [], {
    cwd: hasLocalExtensions && input.agentDir ? input.agentDir : "/",
    env:
      hasLocalExtensions && input.agentDir
        ? buildLocalWorkerEnv(input.agentDir)
        : { HOME: "/dev/null", PI_CODING_AGENT_DIR: "/dev/null" },

    // SWC emits require() but Pi only publishes the import export condition.
    execArgv: ["--conditions=import"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    signal,
    timeout: hasLocalExtensions ? 180_000 : 120_000,
    killSignal: "SIGKILL",
  });

  const sendToChild = (message: WorkerInputMessage) => {
    if (child.connected && !signal.aborted) {
      child.send(message);
    }
  };

  try {
    return await new Promise<AgentResult>((resolve, reject) => {
      const fail = () => reject(new Error("Agent failed"));
      child.on("error", fail);
      child.once("exit", fail);
      child.on("message", (message: WorkerOutputMessage) => {
        if (message.type === "result") {
          resolve(message.result);
          return;
        }
        if (message.type === "limit") {
          reject(new ProviderLimitError(message.retryInMinutes));
          return;
        }
        if (message.type === "event") {
          try {
            onEvent(message.event);
          } catch {
            fail();
          }
          return;
        }
        if (message.type === "tool") {
          const { callId, name, args } = message;
          const failed = (text: string) =>
            sendToChild({
              type: "tool_result",
              callId,
              result: { text, isError: true },
            });
          if (!onTool) {
            failed("Outline tools are unavailable.");
            return;
          }
          void onTool(name, args).then(
            (result) => sendToChild({ type: "tool_result", callId, result }),
            (err) =>
              failed(
                err instanceof Error && err.message
                  ? err.message
                  : "Outline tool failed."
              )
          );
          return;
        }
        if (message.type === "edit") {
          if (!input.editable || !onEdit) {
            sendToChild({
              type: "edit_result",
              callId: message.callId,
              ok: false,
              error: "The document is read-only.",
            });
            return;
          }
          void onEdit(message.edit).then(
            (document) => {
              sendToChild({
                type: "edit_result",
                callId: message.callId,
                ok: true,
                ...(typeof document === "string" ? { document } : {}),
              });
            },
            (err) => {
              sendToChild({
                type: "edit_result",
                callId: message.callId,
                ok: false,
                error:
                  err instanceof Error && err.message
                    ? err.message
                    : "Could not update the document.",
              });
            }
          );
        }
      });
      sendToChild({ type: "start", input });
    });
  } finally {
    child.removeAllListeners("message");
    child.kill("SIGKILL");
  }
}
