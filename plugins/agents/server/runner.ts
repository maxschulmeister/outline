import childProcess from "node:child_process";
import path from "node:path";
import type { AgentInput, AgentResult } from "../shared/types";
import { buildLocalWorkerEnv } from "./piExtensions";

/**
 * Runs one document assistant turn outside the server process.
 *
 * @param input the authorized document snapshot, conversation and model credentials.
 * @param signal cancels the worker when the request ends.
 * @param onText receives visible assistant text as it arrives.
 * @returns the assistant message and optional proposal for review.
 * @throws if cancelled, timed out or the worker fails.
 */
export async function runAgent(
  input: AgentInput,
  signal: AbortSignal,
  onText: (delta: string) => void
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

  try {
    return await new Promise<AgentResult>((resolve, reject) => {
      const fail = () => reject(new Error("Agent failed"));
      child.on("error", fail);
      child.once("exit", fail);
      child.on("message", (message: string | AgentResult) => {
        if (typeof message !== "string") {
          resolve(message);
          return;
        }
        try {
          onText(message);
        } catch {
          fail();
        }
      });
      child.send(input);
    });
  } finally {
    child.removeAllListeners("message");
    child.kill("SIGKILL");
  }
}
