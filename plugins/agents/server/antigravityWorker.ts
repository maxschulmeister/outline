import {
  getSupportedThinkingLevels,
  InMemoryCredentialStore,
  isModelType,
  type AuthEvent,
  type AuthPrompt,
} from "@earendil-works/pi-ai";
import {
  createAgentSessionFromServices,
  createAgentSessionServices,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { ModelOption } from "../shared/types";

export interface AntigravityWorkerRequest {
  agentDir: string;
  extensionPath: string;
}

export type AntigravityWorkerInput =
  | AntigravityWorkerRequest
  | { type: "submit_callback"; input: string };

export type AntigravityWorkerMessage =
  | { type: "auth_url"; url: string }
  | { type: "complete"; marker: string; models: ModelOption[] }
  | { type: "error"; message: string };

/**
 * Runs one isolated Antigravity Google OAuth login and model discovery pass.
 *
 * @param request the isolated profile directory and extension path.
 * @param signal aborts the login attempt when cancelled.
 * @param onUrl invoked once the Google authorization URL is captured.
 * @param onPrompt registers a resolver for manual callback input submitted over IPC.
 * @returns the saved Google login marker and available models.
 */
export async function runAntigravityLogin(
  request: AntigravityWorkerRequest,
  signal: AbortSignal,
  onUrl: (url: string) => void,
  onPrompt?: (resolve: (value: string) => void) => () => void
): Promise<{ marker: string; models: ModelOption[] }> {
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsPath: null,
    refreshOnCreate: false,
  });
  const settingsManager = SettingsManager.inMemory({
    compaction: { enabled: false },
    retry: { enabled: false, provider: { maxRetries: 0 } },
    cacheWarming: "off",
  });
  const services = await createAgentSessionServices({
    cwd: request.agentDir,
    agentDir: request.agentDir,
    modelRuntime,
    settingsManager,
    resourceLoaderOptions: {
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      additionalExtensionPaths: [request.extensionPath],
    },
  });
  const { session } = await createAgentSessionFromServices({
    services,
    sessionManager: SessionManager.inMemory(request.agentDir),
    noTools: "all",
  });

  try {
    const provider = modelRuntime.getProvider("antigravity-acp");
    if (!provider?.auth.oauth) {
      throw new Error("Antigravity Google login is unavailable.");
    }
    const credential = await modelRuntime.login("antigravity-acp", "oauth", {
      signal,
      notify(event: AuthEvent) {
        const url =
          event.type === "auth_url"
            ? event.url
            : event.type === "info"
              ? event.links?.[0]?.url
              : undefined;
        if (url) {
          onUrl(url);
        }
      },
      prompt(promptRequest: AuthPrompt) {
        return new Promise<string>((resolve, reject) => {
          const combined = promptRequest.signal
            ? AbortSignal.any([signal, promptRequest.signal])
            : signal;
          let unregister: (() => void) | undefined;
          const cleanup = () => {
            combined.removeEventListener("abort", onAbort);
            unregister?.();
          };
          const onAbort = () => {
            cleanup();
            reject(
              combined.reason instanceof Error
                ? combined.reason
                : new Error("Login cancelled.")
            );
          };
          if (combined.aborted) {
            onAbort();
            return;
          }
          combined.addEventListener("abort", onAbort, { once: true });
          unregister = onPrompt?.((value) => {
            cleanup();
            resolve(value);
          });
        });
      },
    });
    if (credential.type !== "oauth") {
      throw new Error("Antigravity login did not return an OAuth marker.");
    }
    await modelRuntime
      .refresh({
        allowNetwork: true,
        providers: ["antigravity-acp"],
        signal,
      })
      .catch(() => undefined);
    const catalog = modelRuntime.getAllModels().flatMap((entry) => {
      if (entry.provider !== "antigravity-acp" || !isModelType(entry, "chat")) {
        return [];
      }
      return [
        {
          value: entry.id,
          label: entry.name || entry.id,
          thinkingLevels: getSupportedThinkingLevels(entry),
        },
      ];
    });
    if (!catalog.length) {
      throw new Error("No Antigravity models are available.");
    }
    return { marker: credential.access, models: catalog };
  } finally {
    await session.extensionRunner
      .emit({ type: "session_shutdown", reason: "quit" })
      .catch(() => undefined);
    session.dispose();
  }
}

if (require.main === module) {
  const controller = new AbortController();
  let pendingPrompt: ((value: string) => void) | undefined;
  let queuedCallback: string | undefined;

  process.once("disconnect", () => {
    controller.abort(new Error("Disconnected"));
  });
  process.once("SIGTERM", () => {
    controller.abort(new Error("Terminated"));
  });
  process.on("message", (message: AntigravityWorkerInput) => {
    if ("type" in message && message.type === "submit_callback") {
      if (pendingPrompt) {
        const resolve = pendingPrompt;
        pendingPrompt = undefined;
        resolve(message.input);
      } else {
        queuedCallback = message.input;
      }
      return;
    }
    if (!("agentDir" in message)) {
      return;
    }
    void runAntigravityLogin(
      message,
      controller.signal,
      (url) => {
        const response: AntigravityWorkerMessage = { type: "auth_url", url };
        process.send?.(response);
      },
      (resolve) => {
        if (queuedCallback !== undefined) {
          const input = queuedCallback;
          queuedCallback = undefined;
          resolve(input);
          return () => undefined;
        }
        pendingPrompt = resolve;
        return () => {
          if (pendingPrompt === resolve) {
            pendingPrompt = undefined;
          }
        };
      }
    )
      .then((result) => {
        const response: AntigravityWorkerMessage = {
          type: "complete",
          ...result,
        };
        process.send?.(response);
        process.exit(0);
      })
      .catch((err) => {
        const response: AntigravityWorkerMessage = {
          type: "error",
          message:
            err instanceof Error ? err.message : "Antigravity login failed.",
        };
        process.send?.(response);
        process.exit(1);
      });
  });
}
