import childProcess, { type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Minute } from "@shared/utils/time";
import { withinTimeLimit } from "@shared/utils/timers";
import env from "@server/env";
import { AuthorizationError, ValidationError } from "@server/errors";
import type { AntigravityLoginState, ModelOption } from "../shared/types";
import type {
  AntigravityWorkerInput,
  AntigravityWorkerMessage,
  AntigravityWorkerRequest,
} from "./antigravityWorker";
import {
  antigravityExtensionPath,
  buildLocalWorkerEnv,
  getLocalAgentDir,
} from "./piExtensions";

export interface AntigravitySession {
  type: "antigravity_acp";
  marker: string;
  models: ModelOption[];
}

/**
 * Thrown when the local Antigravity profile no longer has a saved Google login.
 */
export class AntigravityReconnectError extends Error {
  constructor() {
    super(
      "Your Antigravity session expired. Reconnect Antigravity in AI settings."
    );
    this.name = "AntigravityReconnectError";
  }
}

/**
 * Returns whether Antigravity Google login is available for the workspace.
 *
 * @param teamId the Outline workspace ID.
 * @returns true on self-hosted installations with the Antigravity extension installed in the workspace.
 */
export function localAntigravity(teamId: string): boolean {
  return !env.isCloudHosted && Boolean(antigravityExtensionPath(teamId));
}

/**
 * Checks whether the user's isolated Outline Pi profile holds a refreshable Antigravity Google token.
 *
 * @param userId the signed-in Outline user ID.
 * @returns true when acp_token.json exists with a non-empty refresh token.
 */
export function hasAntigravityToken(userId: string): boolean {
  try {
    const tokenPath = path.join(antigravityAcpDir(userId), "acp_token.json");
    const parsed: unknown = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      "refresh_token" in parsed &&
      typeof parsed.refresh_token === "string" &&
      parsed.refresh_token.length > 0
    );
  } catch {
    return false;
  }
}

/**
 * Returns the user's current Antigravity login progress or recent error.
 *
 * @param userId the signed-in Outline user ID.
 * @returns the pending login state or undefined when idle.
 */
export function getAntigravityLoginState(
  userId: string
): AntigravityLoginState | undefined {
  const entry = loginStates.get(userId);
  if (!entry) {
    return undefined;
  }
  if (!entry.pending && entry.expiresAt && entry.expiresAt <= Date.now()) {
    loginStates.delete(userId);
    return undefined;
  }
  return entry.error
    ? { pending: entry.pending, error: entry.error }
    : { pending: entry.pending };
}

/**
 * Starts an Antigravity Google OAuth login in an isolated worker and resolves with the Google URL.
 *
 * @param userId the signed-in Outline user ID.
 * @param teamId the user's workspace ID where the Antigravity extension is installed.
 * @param onComplete persists the discovered Antigravity session once Google redirects back.
 * @returns the Google authorization URL to open in the user's browser.
 */
export async function beginAntigravity(
  userId: string,
  teamId: string,
  onComplete: (session: AntigravitySession) => Promise<void>
): Promise<string> {
  const extensionPath = antigravityExtensionPath(teamId);
  if (env.isCloudHosted || !extensionPath) {
    throw AuthorizationError();
  }
  cancelPendingAntigravityLogin(userId);
  const agentDir = getLocalAgentDir(userId);
  const child = childProcess.fork(
    path.join(__dirname, "antigravityWorker.js"),
    [],
    {
      cwd: agentDir,
      env: buildLocalWorkerEnv(agentDir, {
        PI_ANTIGRAVITY_ACP_OAUTH_MODE: "manual",
      }),

      // SWC emits require() but Pi only publishes the import export condition.
      execArgv: ["--conditions=import"],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      timeout: 5 * Minute.ms,
      killSignal: "SIGTERM",
    }
  );

  let resolveDone: (() => void) | undefined;
  let rejectDone: ((error: Error) => void) | undefined;
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  // Prevent unhandled rejection if the user never calls submitAntigravityCallback.
  done.catch(() => undefined);

  const state: LoginEntry = {
    pending: true,
    child,
    done,
    resolveDone,
    rejectDone,
  };
  loginStates.set(userId, state);

  return new Promise<string>((resolve, reject) => {
    let settledUrl = false;
    const urlTimer = setTimeout(() => {
      if (settledUrl) {
        return;
      }
      settledUrl = true;
      failLogin(
        userId,
        state,
        "Antigravity did not provide a Google sign-in link in time."
      );
      reject(
        ValidationError("Could not start Antigravity login. Please try again.")
      );
    }, 30_000);
    urlTimer.unref?.();

    const finishUrl = (fn: () => void) => {
      if (settledUrl) {
        return;
      }
      settledUrl = true;
      clearTimeout(urlTimer);
      fn();
    };

    child.on("message", (message: AntigravityWorkerMessage) => {
      if (loginStates.get(userId) !== state) {
        return;
      }
      if (message.type === "auth_url") {
        finishUrl(() => resolve(message.url));
        return;
      }
      if (message.type === "complete") {
        state.completing = true;
        const session: AntigravitySession = {
          type: "antigravity_acp",
          marker: message.marker,
          models: message.models,
        };
        void onComplete(session).then(
          () => {
            if (loginStates.get(userId) === state) {
              loginStates.delete(userId);
            }
            state.resolveDone?.();
          },
          () => {
            failLogin(userId, state, "Could not save Antigravity connection.");
          }
        );
        finishUrl(() =>
          reject(
            ValidationError("Antigravity login ended before authorization.")
          )
        );
        return;
      }
      if (message.type === "error") {
        failLogin(
          userId,
          state,
          "Could not connect Antigravity. Please try again."
        );
        finishUrl(() =>
          reject(
            ValidationError(
              "Could not start Antigravity login. Please try again."
            )
          )
        );
      }
    });

    child.once("error", () => {
      if (loginStates.get(userId) !== state) {
        return;
      }
      failLogin(
        userId,
        state,
        "Could not connect Antigravity. Please try again."
      );
      finishUrl(() =>
        reject(
          ValidationError(
            "Could not start Antigravity login. Please try again."
          )
        )
      );
    });

    child.once("exit", () => {
      if (loginStates.get(userId) !== state) {
        return;
      }
      if (state.pending && !state.completing) {
        failLogin(
          userId,
          state,
          "Antigravity sign-in did not complete. Please try again."
        );
      }
      finishUrl(() =>
        reject(
          ValidationError(
            "Could not start Antigravity login. Please try again."
          )
        )
      );
    });

    const request: AntigravityWorkerRequest = { agentDir, extensionPath };
    child.send(request);
  });
}

/**
 * Submits a pasted localhost callback URL or authorization code to a pending Antigravity login.
 *
 * @param userId the signed-in Outline user ID.
 * @param input the final callback URL or authorization code copied from the browser.
 * @throws ValidationError if there is no pending login or completion fails.
 */
export async function submitAntigravityCallback(
  userId: string,
  input: string
): Promise<void> {
  if (env.isCloudHosted) {
    throw AuthorizationError();
  }
  const state = loginStates.get(userId);
  if (!state?.pending || !state.child) {
    throw ValidationError(
      "No Antigravity sign-in is in progress. Click Continue with Google first."
    );
  }
  const payload: AntigravityWorkerInput = {
    type: "submit_callback",
    input: input.trim(),
  };
  state.child.send(payload);
  const completed = await withinTimeLimit(
    () => state.done.then(() => true),
    30_000,
    false
  );
  if (!completed) {
    throw ValidationError("Antigravity sign-in timed out. Please try again.");
  }
}

/**
 * Cancels any pending Antigravity login worker for the user without touching disk.
 *
 * @param userId the Outline user ID.
 */
export function cancelPendingAntigravityLogin(userId: string): void {
  const existing = loginStates.get(userId);
  if (!existing) {
    return;
  }
  loginStates.delete(userId);
  existing.rejectDone?.(ValidationError("Antigravity login was cancelled."));
  existing.child?.kill("SIGTERM");
}

/**
 * Cancels any pending login and deletes the user's local Antigravity token and sessions.
 *
 * @param userId the signed-in Outline user ID.
 */
export function disconnectAntigravity(userId: string): void {
  cancelPendingAntigravityLogin(userId);
  const providerRoot = path.join(
    getLocalAgentDir(userId),
    "antigravity-acp-provider"
  );
  fs.rmSync(path.join(antigravityAcpDir(userId), "acp_token.json"), {
    force: true,
  });
  fs.rmSync(path.join(antigravityAcpDir(userId), "conversations"), {
    recursive: true,
    force: true,
  });
  fs.rmSync(path.join(providerRoot, "sessions.json"), { force: true });
}

interface LoginEntry {
  pending: boolean;
  completing?: boolean;
  error?: string;
  expiresAt?: number;
  child?: ChildProcess;
  done: Promise<void>;
  resolveDone?: () => void;
  rejectDone?: (error: Error) => void;
}

const loginStates = new Map<string, LoginEntry>();

function antigravityAcpDir(userId: string): string {
  return path.join(
    getLocalAgentDir(userId),
    "antigravity-acp-provider",
    "gemini",
    "antigravity-acp"
  );
}

function failLogin(userId: string, state: LoginEntry, message: string): void {
  if (loginStates.get(userId) !== state) {
    return;
  }
  state.pending = false;
  state.error = message;
  state.expiresAt = Date.now() + Minute.ms;
  state.rejectDone?.(ValidationError(message));
  state.child?.kill("SIGTERM");
  state.child = undefined;
}
