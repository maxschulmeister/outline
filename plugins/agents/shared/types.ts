import type { PiAssistantMessage, PiUserMessage } from "@assistant-ui/react-pi";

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

export type OAuthProvider = "chatgpt" | "claude" | "antigravity";

export type Provider = string;

export type PiProvider = string;

export interface ModelOption {
  label: string;
  value: string;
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

export interface AgentInput {
  provider: PiProvider;
  model: string;
  apiKey: string;
  document: string;
  history: (PiUserMessage | PiAssistantMessage)[];
  prompt: string;
  editable: boolean;
  agentDir?: string;
  extensions?: string[];
}

export interface AgentResult {
  message: PiAssistantMessage;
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
}

export interface Chat extends ChatSummary {
  messages: AgentInput["history"];
  patch?: NonNullable<AgentResult["patch"]> & { lastRevision: number };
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
