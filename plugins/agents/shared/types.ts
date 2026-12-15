import type {
  PiAssistantMessage,
  PiToolResultMessage,
  PiUserMessage,
} from "@assistant-ui/react-pi";

export const models = {
  anthropic: [
    "claude-sonnet-4-6",
    "claude-opus-4-6",
    "claude-haiku-4-5",
    "claude-opus-4-7",
    "claude-opus-4-8",
    "claude-sonnet-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-haiku-5-5",
  ],
  openai: [
    "gpt-5.4-mini",
    "gpt-5.4",
    "gpt-5.3-codex",
    "gpt-5.5",
    "gpt-5.6-luna",
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-6-luna",
    "gpt-6-sol",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6.1-terra",
    "gpt-6.2-sol",
    "gpt-6.2-astra",
  ],
};

export const BUILTIN_PI_EXTENSIONS = [
  "builtin:mcp",
  "builtin:codemode",
  "builtin:tool-search",
] as const;

export const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export type OAuthProvider = "chatgpt" | "claude" | "antigravity";

export type Provider = string;

export type PiProvider = string;

export interface ModelOption {
  label: string;
  value: string;
  thinkingLevels?: ThinkingLevel[];
}

export interface ApiKeyProviderInfo {
  id: string;
  name: string;
  defaultModel: string;
}

export interface ChatGPTAccount {
  email: string;
  models: ModelOption[];
}

export interface ClaudeAccount {
  models: ModelOption[];
}

export interface AntigravityAccount {
  models: ModelOption[];
}

export interface AntigravityLoginState {
  pending: boolean;
  error?: string;
}

/** A message of a stored turn: the prompt, the agent's answers and tool results. */
export type AgentMessage =
  | PiUserMessage
  | PiAssistantMessage
  | PiToolResultMessage;

/**
 * The Pi session events of a turn as the worker forwards them, with provider
 * signatures, response IDs and error messages removed. The client turns them
 * into assistant-ui react-pi events.
 */
export type AgentStreamEvent =
  | { type: "agent_start" }
  | { type: "agent_end" }
  | { type: "message_start" | "message_end"; message: AgentMessage }
  | { type: "message_update"; message: PiAssistantMessage }
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      args: unknown;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      partialResult: unknown;
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      result: unknown;
      isError: boolean;
    };

export interface AgentInput {
  provider: PiProvider;
  model: string;
  apiKey: string;
  document: string;
  history: AgentMessage[];
  prompt: string;
  editable: boolean;
  /** Whether edits are suggested for the user to review, not applied. */
  suggest?: boolean;
  thinkingLevel?: ThinkingLevel;
  agentDir?: string;
  extensions?: string[];
  workspace?: Workspace;
}

/** The Outline tools of a turn and the document the agent was opened on. */
export interface Workspace {
  documentId: string;
  tools: WorkspaceTool[];
  /** How to use the tools, from the Outline MCP server. */
  instructions?: string;
}

/** An Outline MCP tool the agent calls with the user’s permissions. */
export interface WorkspaceTool {
  name: string;
  label: string;
  description: string;
  /** The JSON Schema of the tool’s arguments. */
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
}

export interface WorkspaceToolResult {
  text: string;
  isError: boolean;
  /** The current document after a write, when it can still be read. */
  document?: string;
}

export type DocumentEdit =
  | {
      editMode: "patch";
      findText: string;
      text: string;
    }
  | {
      editMode: "append" | "prepend" | "replace";
      text: string;
    };

export interface AgentResult {
  /** The turn: the prompt, the agent's messages and tool results. */
  messages: AgentMessage[];
  patch?: { findText: string; text: string };
}

export type PiExtensionKind = "file" | "npm" | "git";

export interface InstalledPiExtension {
  id: string;
  kind: PiExtensionKind;
  name: string;
  source: string;
}

export interface AgentSettings {
  chatgpt?: ChatGPTAccount;
  claude?: ClaudeAccount;
  antigravity?: AntigravityAccount;
  antigravityLogin?: AntigravityLoginState;
  canConnectChatGPT: boolean;
  canConnectClaude?: boolean;
  canConnectAntigravity?: boolean;
  canConfigureExtensions?: boolean;
  extensions?: InstalledPiExtension[];
  apiKeyProviders?: ApiKeyProviderInfo[];
  providerModels?: Record<string, ModelOption[]>;
  connected: Provider[];
  provider: Provider | null;
  model: string | null;
  enabled: boolean;
}

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt?: string;
}

/** The number of prompts after which a chat is full. */
export const maxChatTurns = 50;

/** The longest chat title, in characters. */
export const maxChatTitleLength = 80;

export interface Chat extends ChatSummary {
  documentId: string;
  messages: AgentMessage[];
  patch?: NonNullable<AgentResult["patch"]> & { lastRevision: number };
  /** Whether the edits made in the last turn can be undone. */
  canUndo?: boolean;
  /** How many suggestions the last turn made to the document. */
  suggestionCount?: number;
}

/**
 * Checks whether a string is a valid Pi thinking level.
 *
 * @param value the candidate thinking level string.
 * @returns true when value is a supported ThinkingLevel.
 */
export function isThinkingLevel(value: string): value is ThinkingLevel {
  return THINKING_LEVELS.some((level) => level === value);
}

/**
 * Clamps a preferred thinking level to the closest level supported by a model.
 *
 * @param supported the ordered thinking levels supported by the active model.
 * @param preferred the user's preferred thinking level.
 * @returns the effective thinking level for the model.
 */
export function resolveThinkingLevel(
  supported: readonly ThinkingLevel[],
  preferred: ThinkingLevel
): ThinkingLevel {
  if (supported.includes(preferred)) {
    return preferred;
  }
  const index = THINKING_LEVELS.indexOf(preferred);
  if (index === -1) {
    return supported[0] ?? "off";
  }
  for (let i = index; i < THINKING_LEVELS.length; i++) {
    const candidate = THINKING_LEVELS[i];
    if (supported.includes(candidate)) {
      return candidate;
    }
  }
  for (let i = index - 1; i >= 0; i--) {
    const candidate = THINKING_LEVELS[i];
    if (supported.includes(candidate)) {
      return candidate;
    }
  }
  return supported[0] ?? "off";
}

/**
 * Checks whether a provider ID represents an OAuth account connection.
 *
 * @param provider the provider identifier.
 * @returns true when the provider authenticates via OAuth.
 */
export function isOAuthProvider(provider: string): provider is OAuthProvider {
  return (
    provider === "chatgpt" ||
    provider === "claude" ||
    provider === "antigravity"
  );
}

/**
 * Returns the display label for an agent provider.
 *
 * @param provider the configured provider identifier.
 * @param apiKeyProviders optional Pi provider metadata from settings.
 * @returns the user-facing provider name.
 */
export function providerLabel(
  provider: Provider,
  apiKeyProviders?: ApiKeyProviderInfo[]
): string {
  switch (provider) {
    case "claude":
      return "Claude";
    case "chatgpt":
      return "ChatGPT";
    case "antigravity":
      return "Antigravity";
    case "anthropic":
      return "Anthropic";
    case "openai":
      return "OpenAI";
    default:
      return (
        apiKeyProviders?.find((entry) => entry.id === provider)?.name ??
        provider
      );
  }
}
