import type { Option } from "~/components/InputSelect";
import {
  models,
  providerLabel,
  type AgentSettings,
  type ApiKeyProviderInfo,
  type ModelOption,
  type Provider,
  type ThinkingLevel,
} from "../shared/types";

export interface ProviderModelGroup {
  provider: Provider;
  label: string;
  models: ModelOption[];
}

const fallbackApiKeyProviders: ApiKeyProviderInfo[] = [
  { id: "anthropic", name: "Anthropic", defaultModel: models.anthropic[0] },
  { id: "openai", name: "OpenAI", defaultModel: models.openai[0] },
];

/**
 * Returns the list of API-key providers supported by the server.
 *
 * @param settings the loaded agent settings.
 * @returns supported API-key providers in display order.
 */
export function getApiKeyProviders(
  settings: AgentSettings
): ApiKeyProviderInfo[] {
  return settings.apiKeyProviders?.length
    ? settings.apiKeyProviders
    : fallbackApiKeyProviders;
}

/**
 * Returns the selectable models for a single provider from current settings.
 *
 * @param provider the provider identifier.
 * @param settings the loaded agent settings.
 * @returns the selectable model options for that provider.
 */
export function getProviderModels(
  provider: Provider,
  settings: AgentSettings
): ModelOption[] {
  if (provider === "chatgpt") {
    return settings.chatgpt?.models ?? [];
  }
  if (provider === "claude") {
    return settings.claude?.models ?? [];
  }
  if (provider === "antigravity") {
    return settings.antigravity?.models ?? [];
  }
  const dynamic = settings.providerModels?.[provider];
  if (dynamic?.length) {
    return dynamic;
  }
  if (provider === "anthropic" || provider === "openai") {
    return models[provider].map((value) => ({ value, label: value }));
  }
  return [];
}

/**
 * Returns the supported thinking levels for the active provider and model.
 *
 * @param provider the active provider identifier.
 * @param model the active model identifier.
 * @param settings the loaded agent settings.
 * @returns the supported thinking levels, or an empty array when unavailable.
 */
export function getModelThinkingLevels(
  provider: Provider | null,
  model: string | null,
  settings: AgentSettings | undefined
): ThinkingLevel[] {
  if (!provider || !model || !settings) {
    return [];
  }
  const match = getProviderModels(provider, settings).find(
    (entry) => entry.value === model
  );
  return match?.thinkingLevels ?? [];
}

/**
 * Groups available models across all connected providers for selection menus.
 *
 * @param settings the loaded agent settings.
 * @returns non-empty provider model groups in connection order.
 */
export function getConnectedModelGroups(
  settings: AgentSettings
): ProviderModelGroup[] {
  const groups: ProviderModelGroup[] = [];
  for (const provider of settings.connected) {
    const base = getProviderModels(provider, settings);
    const items = [...base];
    if (
      settings.provider === provider &&
      settings.model &&
      !items.some((item) => item.value === settings.model)
    ) {
      items.unshift({ value: settings.model, label: settings.model });
    }
    if (items.length > 0) {
      groups.push({
        provider,
        label: providerLabel(provider, settings.apiKeyProviders),
        models: items,
      });
    }
  }
  return groups;
}

/**
 * Encodes a provider and model ID into a single select option value.
 *
 * @param provider the provider identifier.
 * @param model the model identifier.
 * @returns the encoded option value.
 */
export function encodeModelSelection(
  provider: Provider,
  model: string
): string {
  return `${provider}:${model}`;
}

/**
 * Decodes a combined provider and model select value.
 *
 * @param value the encoded option value.
 * @returns the parsed provider and model, or undefined if invalid.
 */
export function decodeModelSelection(
  value: string
): { provider: Provider; model: string } | undefined {
  const separator = value.indexOf(":");
  if (separator <= 0) {
    return undefined;
  }
  const provider = value.slice(0, separator);
  const model = value.slice(separator + 1);
  if (!model || !providerSlugPattern.test(provider)) {
    return undefined;
  }
  return { provider, model };
}

/**
 * Converts grouped provider models into InputSelect options with headings and separators.
 *
 * @param groups connected provider model groups.
 * @returns flat InputSelect option entries.
 */
export function buildModelSelectOptions(
  groups: ProviderModelGroup[]
): Option[] {
  const options: Option[] = [];
  groups.forEach((group, index) => {
    if (index > 0) {
      options.push({ type: "separator" });
    }
    options.push({ type: "heading", label: group.label });
    for (const choice of group.models) {
      options.push({
        type: "item",
        value: encodeModelSelection(group.provider, choice.value),
        label: choice.label,
      });
    }
  });
  return options;
}

/**
 * Converts supported thinking levels into InputSelect options under a heading.
 *
 * @param levels the thinking levels supported by the active model.
 * @param labels display labels for each thinking level.
 * @param heading menu heading text.
 * @returns flat InputSelect option entries.
 */
export function buildThinkingSelectOptions(
  levels: readonly ThinkingLevel[],
  labels: Record<ThinkingLevel, string>,
  heading: string
): Option[] {
  if (levels.length <= 1) {
    return [];
  }
  return [
    { type: "heading", label: heading },
    ...levels.map((level) => ({
      type: "item" as const,
      value: level,
      label: labels[level],
    })),
  ];
}

const providerSlugPattern = /^[a-z0-9-]+$/;
