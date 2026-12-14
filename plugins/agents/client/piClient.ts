import {
  createPiThreadState,
  reducePiThreadState,
  type PiClient,
  type PiClientEvent,
  type PiClientEventBody,
  type PiModelInfo,
  type PiRuntimeReadiness,
  type PiThreadMetadata,
  type PiThreadSnapshot,
  type PiThreadState,
  type PiThinkingLevel,
} from "@assistant-ui/react-pi";
import { t } from "i18next";
import { createContext, useContext } from "react";
import { CSRF } from "@shared/constants";
import Storage from "@shared/utils/Storage";
import { client } from "~/utils/ApiClient";
import { getCSRFToken } from "~/utils/csrf";
import {
  isThinkingLevel,
  resolveThinkingLevel,
  type AgentSettings,
  type AgentStreamEvent,
  type Chat,
  type ChatSummary,
  type ThinkingLevel,
} from "../shared/types";
import { getConnectedModelGroups, getModelThinkingLevels } from "./models";

/** What the panel shows about a chat beyond its transcript. */
export interface ChatExtras {
  /** Whether the edits of the last turn can be undone. */
  canUndo: boolean;
  /** An edit that waits for approval, from chats of earlier versions. */
  patch?: Chat["patch"];
  /** A prompt that did not get an answer, to put back into the composer. */
  returnedPrompt?: string;
}

/** The assistant-ui react-pi client for Outline's private document chats. */
export interface AgentClient extends PiClient {
  /**
   * Returns the loaded settings, or undefined before they load.
   *
   * @returns the settings.
   */
  getSettings: () => AgentSettings | undefined;
  /**
   * Loads the settings again.
   *
   * @returns the settings.
   */
  loadSettings: () => Promise<AgentSettings>;
  /**
   * Returns what the panel shows about a chat beyond its transcript.
   *
   * @param threadId the chat ID.
   * @returns the extras, or undefined for chats that are not loaded.
   */
  getExtras: (threadId: string) => ChatExtras | undefined;
  /**
   * Forgets a returned prompt once the composer holds it.
   *
   * @param threadId the chat ID.
   */
  takeReturnedPrompt: (threadId: string) => void;
  /**
   * Undoes the edits of the last turn.
   *
   * @param threadId the chat ID.
   */
  undo: (threadId: string) => Promise<void>;
  /**
   * Applies the edit that waits for approval.
   *
   * @param threadId the chat ID.
   */
  apply: (threadId: string) => Promise<void>;
  /**
   * Calls the listener whenever settings or chat extras change.
   *
   * @param listener the listener.
   * @returns a function that removes the listener.
   */
  subscribeStore: (listener: () => void) => () => void;
}

interface Run {
  controller: AbortController;
  state: PiThreadState;
  prompt: string;
}

const thinkingKey = "agents-thinking-level";

/**
 * Creates the client that connects assistant-ui's Pi runtime to the agents
 * API. Chats are threads and a document is a workspace. A run lasts as long as
 * its request: cancelling it, or a failure, returns to the saved chat and puts
 * the prompt back into the composer.
 *
 * @returns the client.
 */
export function createAgentClient(): AgentClient {
  let settings: AgentSettings | undefined;
  let settingsRequest: Promise<AgentSettings> | undefined;
  const chats = new Map<string, Chat>();
  const extras = new Map<string, ChatExtras>();
  const runs = new Map<string, Run>();
  const listeners = new Map<string, Set<(event: PiClientEvent) => void>>();
  const sequences = new Map<string, number>();
  const storeListeners = new Set<() => void>();

  const notifyStore = () => storeListeners.forEach((listener) => listener());

  const loadSettings = () => {
    settingsRequest = client
      .post<{ data: AgentSettings }>("/agents.settings", {})
      .then(({ data }) => {
        settings = data;
        notifyStore();
        return data;
      });
    return settingsRequest;
  };

  const ensureSettings = () => settingsRequest ?? loadSettings();

  const preferredThinking = (): ThinkingLevel => {
    const stored = Storage.get(thinkingKey);
    return typeof stored === "string" && isThinkingLevel(stored)
      ? stored
      : "medium";
  };

  /** The reasoning level the active model uses, if it has levels. */
  const activeThinking = (current: AgentSettings) => {
    const levels = getModelThinkingLevels(
      current.provider,
      current.model,
      current
    );
    return levels.length > 1
      ? resolveThinkingLevel(levels, preferredThinking())
      : undefined;
  };

  const readiness = (current: AgentSettings): PiRuntimeReadiness => {
    if (!current.enabled) {
      return {
        state: "missing-credentials",
        message: t(
          "An admin must enable MCP in this workspace before you can chat."
        ),
      };
    }
    if (!current.provider || !current.model) {
      return {
        state: "missing-credentials",
        message: t("Connect a provider in settings"),
      };
    }
    return {
      state: "ready",
      selection: { provider: current.provider, modelId: current.model },
      source: "session",
    };
  };

  const metadata = (
    summary: ChatSummary & { documentId?: string },
    status: PiThreadMetadata["status"]
  ): PiThreadMetadata => ({
    id: summary.id,
    ...(summary.title ? { title: summary.title } : {}),
    ...(summary.documentId ? { workspacePath: summary.documentId } : {}),
    ...(summary.updatedAt ? { updatedAt: summary.updatedAt } : {}),
    status,
    ...(settings?.provider && settings.model
      ? {
          config: {
            provider: settings.provider,
            modelId: settings.model,
            thinkingLevel: activeThinking(settings) ?? "off",
          },
        }
      : {}),
  });

  const snapshotOf = (chat: Chat, lastError?: string): PiThreadSnapshot => ({
    metadata: metadata(chat, lastError ? "failed" : "idle"),
    messages: chat.messages,
    ...(settings ? { readiness: readiness(settings) } : {}),
    ...(lastError ? { lastError } : {}),
  });

  const emit = (threadId: string, body: PiClientEventBody) => {
    const seq = (sequences.get(threadId) ?? 0) + 1;
    sequences.set(threadId, seq);
    const event: PiClientEvent = { ...body, threadId, seq };
    const run = runs.get(threadId);
    if (run) {
      run.state = reducePiThreadState(run.state, event);
    }
    listeners.get(threadId)?.forEach((listener) => listener(event));
  };

  const saveChat = (chat: Chat) => {
    chats.set(chat.id, chat);
    extras.set(chat.id, {
      ...extras.get(chat.id),
      canUndo: !!chat.canUndo,
      patch: chat.patch,
    });
    notifyStore();
  };

  const loadChat = async (threadId: string) => {
    const { data } = await client.post<{ data: Chat }>("/agents.info", {
      id: threadId,
    });
    saveChat(data);
    return data;
  };

  /** Ends a run without an answer and returns its prompt to the composer. */
  const endRun = (threadId: string, lastError?: string) => {
    const run = runs.get(threadId);
    if (!run) {
      return;
    }
    runs.delete(threadId);
    extras.set(threadId, {
      canUndo: false,
      ...extras.get(threadId),
      returnedPrompt: run.prompt,
    });
    notifyStore();
    const chat = chats.get(threadId);
    if (chat) {
      emit(threadId, {
        type: "snapshot",
        snapshot: snapshotOf(chat, lastError),
      });
    }
    if (lastError) {
      emit(threadId, { type: "error", error: lastError });
    }
  };

  const toClientEvent = (
    event: AgentStreamEvent
  ): PiClientEventBody | undefined => {
    switch (event.type) {
      case "message_start":
      case "message_end":
        // The prompt is already shown from when the server accepted it.
        return event.message.role === "user" ? undefined : event;
      case "message_update":
        return {
          type: "message_update",
          message: event.message,
          assistantMessageEvent: { type: "start", partial: event.message },
        };
      case "agent_start":
        // Sent locally when the server accepts the prompt.
        return undefined;
      default:
        return event;
    }
  };

  const readStream = async (threadId: string, response: Response) => {
    const run = runs.get(threadId);
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (reader) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = done ? "" : (lines.pop() ?? "");
        for (const line of lines) {
          if (!line.trim()) {
            continue;
          }
          const data:
            | { event: AgentStreamEvent }
            | { chat: Chat }
            | { error: string } = JSON.parse(line);
          if ("error" in data) {
            endRun(threadId, data.error);
            return;
          }
          if ("chat" in data) {
            runs.delete(threadId);
            saveChat(data.chat);
            emit(threadId, {
              type: "snapshot",
              snapshot: snapshotOf(data.chat),
            });
            return;
          }
          const event = toClientEvent(data.event);
          if (event) {
            emit(threadId, event);
          }
        }
        if (done) {
          break;
        }
      }
      endRun(threadId, t("The response ended unexpectedly. Please try again."));
    } catch {
      endRun(
        threadId,
        run?.controller.signal.aborted
          ? undefined
          : t("The response ended unexpectedly. Please try again.")
      );
    }
  };

  return {
    getSettings: () => settings,
    loadSettings,
    getExtras: (threadId) => extras.get(threadId),
    takeReturnedPrompt: (threadId) => {
      const current = extras.get(threadId);
      if (current?.returnedPrompt !== undefined) {
        extras.set(threadId, { ...current, returnedPrompt: undefined });
        notifyStore();
      }
    },
    subscribeStore: (listener) => {
      storeListeners.add(listener);
      return () => storeListeners.delete(listener);
    },

    async listThreads(input) {
      if (!input?.workspacePath) {
        return [];
      }
      const { data } = await client.post<{ data: ChatSummary[] }>(
        "/agents.list",
        { documentId: input.workspacePath }
      );
      return data.map((summary) =>
        metadata(
          { ...summary, documentId: input.workspacePath },
          runs.has(summary.id) ? "running" : "idle"
        )
      );
    },

    async createThread(input) {
      await ensureSettings();
      const { data } = await client.post<{ data: Chat }>("/agents.create", {
        documentId: input?.workspacePath,
      });
      saveChat(data);
      if (input?.initialMessage) {
        await this.sendMessage(data.id, input.initialMessage);
      }
      return snapshotOf(data);
    },

    async getThread(threadId) {
      await ensureSettings();
      const run = runs.get(threadId);
      if (run) {
        return {
          metadata: { ...run.state.metadata, status: "running" },
          messages: [...run.state.messages],
          ...(settings ? { readiness: readiness(settings) } : {}),
          seq: sequences.get(threadId) ?? 0,
        };
      }
      return snapshotOf(await loadChat(threadId));
    },

    async sendMessage(threadId, input) {
      if (runs.has(threadId)) {
        throw new Error(t("Wait for the current response to finish."));
      }
      const current = await ensureSettings();
      const chat = chats.get(threadId) ?? (await loadChat(threadId));
      if (!current.provider || !current.model) {
        throw new Error(t("Connect a provider in settings"));
      }
      const thinkingLevel = activeThinking(current);

      // Registered before the request, so that stopping aborts it.
      const controller = new AbortController();
      const state = reducePiThreadState(createPiThreadState(threadId), {
        type: "snapshot",
        snapshot: snapshotOf(chat),
        threadId,
        seq: sequences.get(threadId) ?? 0,
      });
      runs.set(threadId, { controller, state, prompt: input.content });

      let response: Response;
      try {
        response = await fetch("/api/agents.send", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            [CSRF.headerName]: getCSRFToken(),
          },
          body: JSON.stringify({
            documentId: chat.documentId,
            id: chat.id,
            provider: current.provider,
            model: current.model,
            ...(thinkingLevel ? { thinkingLevel } : {}),
            prompt: input.content,
            messageCount: chat.messages.length,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const { message } = await response.json();
          throw new Error(message);
        }
      } catch (err) {
        runs.delete(threadId);
        if (controller.signal.aborted) {
          extras.set(threadId, {
            canUndo: false,
            ...extras.get(threadId),
            returnedPrompt: input.content,
          });
          notifyStore();
          emit(threadId, { type: "agent_end", cancelledBeforeStart: true });
          return;
        }
        throw err;
      }

      extras.set(threadId, {
        canUndo: false,
        patch: undefined,
        returnedPrompt: undefined,
      });
      notifyStore();
      emit(threadId, { type: "agent_start" });
      emit(threadId, {
        type: "message_start",
        message: {
          role: "user",
          content: input.content,
          timestamp: Date.now(),
        },
      });
      void readStream(threadId, response);
    },

    async cancelRun(threadId) {
      runs.get(threadId)?.controller.abort();
    },

    async clearQueue() {
      return { steering: [], followUp: [] };
    },

    async getAvailableModels() {
      const current = await ensureSettings();
      return getConnectedModelGroups(current).flatMap((group) =>
        group.models.map((model): PiModelInfo => ({
          provider: group.provider,
          modelId: model.value,
          name: model.label,
          availableThinkingLevels: getModelThinkingLevels(
            group.provider,
            model.value,
            current
          ).filter((level) => level !== "max"),
        }))
      );
    },

    async setModel(threadId, input) {
      const { data } = await client.post<{ data: AgentSettings }>(
        "/agents.configure",
        { provider: input.provider, model: input.modelId }
      );
      settings = data;
      settingsRequest = Promise.resolve(data);
      notifyStore();
      const chat = chats.get(threadId);
      if (chat && !runs.has(threadId)) {
        emit(threadId, { type: "snapshot", snapshot: snapshotOf(chat) });
      }
    },

    async setThinkingLevel(threadId, level: PiThinkingLevel) {
      Storage.set(thinkingKey, level);
      emit(threadId, { type: "thinking_level_changed", level });
    },

    async renameThread(threadId, title) {
      const { data } = await client.post<{ data: Chat }>("/agents.rename", {
        id: threadId,
        title,
      });
      saveChat(data);
    },

    async archiveThread() {
      throw new Error(t("Chats cannot be archived."));
    },

    async unarchiveThread() {
      throw new Error(t("Chats cannot be archived."));
    },

    async deleteThread(threadId) {
      runs.get(threadId)?.controller.abort();
      await client.post("/agents.delete", { id: threadId }).catch(() => {
        // A chat that is already gone is deleted.
      });
      chats.delete(threadId);
      extras.delete(threadId);
      notifyStore();
    },

    async respondToHostUiRequest() {
      throw new Error(t("Agents cannot ask for input yet."));
    },

    subscribe(threadId, listener, options) {
      const set = listeners.get(threadId) ?? new Set();
      set.add(listener);
      listeners.set(threadId, set);
      if (options?.includeSnapshot !== false && !runs.has(threadId)) {
        void this.getThread(threadId).then((snapshot) => {
          // A run that started meanwhile streams the newer state itself.
          if (set.has(listener) && !runs.has(threadId)) {
            listener({
              type: "snapshot",
              snapshot,
              threadId,
              seq: sequences.get(threadId) ?? 0,
            });
          }
        });
      }
      return () => {
        set.delete(listener);
      };
    },

    undo: async (threadId) => {
      const chat = chats.get(threadId);
      if (!chat) {
        return;
      }
      const { data } = await client.post<{ data: Chat }>("/agents.undo", {
        id: threadId,
        messageCount: chat.messages.length,
      });
      saveChat(data);
    },

    apply: async (threadId) => {
      const chat = chats.get(threadId);
      if (!chat) {
        return;
      }
      const { data } = await client.post<{ data: Chat }>("/agents.apply", {
        id: threadId,
        messageCount: chat.messages.length,
      });
      saveChat(data);
    },
  };
}

/** The client for the page, so that a run outlives the panel that started it. */
export const agentClient = createAgentClient();

/** Provides the client to the panel; tests give each panel its own. */
export const AgentClientContext = createContext<AgentClient>(agentClient);

/**
 * Returns the agent client of the panel.
 *
 * @returns the client.
 */
export function useAgentClient() {
  return useContext(AgentClientContext);
}
