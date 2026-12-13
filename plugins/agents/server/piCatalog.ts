import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type {
  getSupportedThinkingLevels,
  InMemoryCredentialStore,
  isModelType,
} from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type {
  ApiKeyProviderInfo,
  ModelOption,
  ThinkingLevel,
} from "../shared/types";

export interface PiCatalog {
  providers: ApiKeyProviderInfo[];
  hasProvider: (providerId: string) => boolean;
  getModels: (providerId: string) => ModelOption[];
  hasModel: (providerId: string, modelId: string) => boolean;
  getThinkingLevels: (
    providerId: string,
    modelId: string
  ) => ThinkingLevel[] | undefined;
  validateApiKey: (providerId: string, apiKey: string) => string | undefined;
}

/**
 * Returns the cached catalog of single-API-key providers and models supported by Pi.
 *
 * @returns the Pi provider and model catalog.
 */
export function getPiCatalog(): Promise<PiCatalog> {
  if (!catalogPromise) {
    catalogPromise = loadPiCatalog();
  }
  return catalogPromise;
}

const featuredOrder = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "xai",
  "deepseek",
  "mistral",
  "groq",
  "together",
  "fireworks",
  "vercel-ai-gateway",
  "cerebras",
  "nvidia",
  "huggingface",
  "moonshotai",
  "minimax",
  "amazon-bedrock",
];

const preferredDefaults: Record<string, string> = {
  anthropic: "claude-sonnet-4-6",
  openai: "gpt-5.4-mini",
  google: "gemini-2.5-flash",
  deepseek: "deepseek-v4-pro",
  xai: "grok-4.7",
  mistral: "mistral-large-4",
};

// Printable ASCII token without whitespace, never starting with Pi's command prefix "!".
const genericApiKeyPattern = /^(?!!)[!-~]{8,512}$/;

let catalogPromise: Promise<PiCatalog> | undefined;

function loadEsmPackage<T>(pkg: string): T {
  // SWC emits CJS require(), but Pi only publishes the "import" export condition.
  // Resolving the package's ESM entry file directly lets Node's require(esm) load it.
  let dir = __dirname;
  for (;;) {
    const pkgJsonPath = path.join(
      dir,
      "node_modules",
      ...pkg.split("/"),
      "package.json"
    );
    if (fs.existsSync(pkgJsonPath)) {
      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as {
        exports?: Record<string, string | { import?: string }>;
        main?: string;
      };
      const rootExport = pkgJson.exports?.["."];
      const entry =
        typeof rootExport === "string"
          ? rootExport
          : (rootExport?.import ?? pkgJson.main);
      if (!entry) {
        throw new Error(`Missing package entry for ${pkg}`);
      }
      const entryPath = path.resolve(path.dirname(pkgJsonPath), entry);
      const localRequire = createRequire(pkgJsonPath);
      return localRequire(entryPath) as T;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Package not found: ${pkg}`);
    }
    dir = parent;
  }
}

async function loadPiCatalog(): Promise<PiCatalog> {
  const piAi = loadEsmPackage<{
    InMemoryCredentialStore: typeof InMemoryCredentialStore;
    getSupportedThinkingLevels: typeof getSupportedThinkingLevels;
    isModelType: typeof isModelType;
  }>("@earendil-works/pi-ai");
  const piAgent = loadEsmPackage<{
    ModelRuntime: typeof ModelRuntime;
  }>("@earendil-works/pi-coding-agent");
  const runtime = await piAgent.ModelRuntime.create({
    credentials: new piAi.InMemoryCredentialStore(),
    modelsPath: null,
    refreshOnCreate: false,
  });

  const modelsByProvider = new Map<
    string,
    {
      id: string;
      name: string;
      baseUrl?: string;
      thinkingLevels: ThinkingLevel[];
    }[]
  >();
  const thinkingLevelsByProvider = new Map<
    string,
    Map<string, ThinkingLevel[]>
  >();
  const seenByProvider = new Map<string, Set<string>>();
  for (const model of runtime.getAllModels()) {
    if (!piAi.isModelType(model, "chat")) {
      continue;
    }
    let seen = seenByProvider.get(model.provider);
    if (!seen) {
      seen = new Set<string>();
      seenByProvider.set(model.provider, seen);
    }
    if (seen.has(model.id)) {
      continue;
    }
    seen.add(model.id);
    const thinkingLevels = piAi.getSupportedThinkingLevels(model);
    let levelsForProvider = thinkingLevelsByProvider.get(model.provider);
    if (!levelsForProvider) {
      levelsForProvider = new Map<string, ThinkingLevel[]>();
      thinkingLevelsByProvider.set(model.provider, levelsForProvider);
    }
    levelsForProvider.set(model.id, thinkingLevels);
    const existing = modelsByProvider.get(model.provider);
    const entry = {
      id: model.id,
      name: model.name || model.id,
      baseUrl: model.baseUrl,
      thinkingLevels,
    };
    if (existing) {
      existing.push(entry);
    } else {
      modelsByProvider.set(model.provider, [entry]);
    }
  }

  const providers: ApiKeyProviderInfo[] = [];
  const optionsByProvider = new Map<string, ModelOption[]>();
  const modelSetsByProvider = new Map<string, Set<string>>();

  for (const provider of runtime.getProviders()) {
    if (!provider.auth?.apiKey) {
      continue;
    }
    const entries = modelsByProvider.get(provider.id);
    if (!entries?.length) {
      continue;
    }

    // Exclude providers whose base URL requires extra region/account/endpoint configuration.
    const endpoint = provider.baseUrl ?? entries[0]?.baseUrl ?? "";
    if (!endpoint || endpoint.includes("{")) {
      continue;
    }

    const ordered = orderModels(provider.id, entries);
    const options = ordered.map((m) => ({
      value: m.id,
      label: m.name,
      thinkingLevels: m.thinkingLevels,
    }));
    optionsByProvider.set(provider.id, options);
    modelSetsByProvider.set(provider.id, new Set(ordered.map((m) => m.id)));
    providers.push({
      id: provider.id,
      name: provider.name || provider.id,
      defaultModel: options[0].value,
    });
  }

  providers.sort(compareProviders);

  return {
    providers,
    hasProvider: (providerId) => optionsByProvider.has(providerId),
    getModels: (providerId) => optionsByProvider.get(providerId) ?? [],
    hasModel: (providerId, modelId) =>
      modelSetsByProvider.get(providerId)?.has(modelId) ?? false,
    getThinkingLevels: (providerId, modelId) =>
      thinkingLevelsByProvider.get(providerId)?.get(modelId),
    validateApiKey,
  };
}

function orderModels<T extends { id: string; name: string }>(
  providerId: string,
  entries: T[]
): T[] {
  const preferred = preferredDefaults[providerId];
  if (!preferred) {
    return entries;
  }
  const index = entries.findIndex((entry) => entry.id === preferred);
  if (index <= 0) {
    return entries;
  }
  return [
    entries[index],
    ...entries.slice(0, index),
    ...entries.slice(index + 1),
  ];
}

function compareProviders(a: ApiKeyProviderInfo, b: ApiKeyProviderInfo) {
  const aRank = featuredOrder.indexOf(a.id);
  const bRank = featuredOrder.indexOf(b.id);
  if (aRank !== -1 && bRank !== -1) {
    return aRank - bRank;
  }
  if (aRank !== -1) {
    return -1;
  }
  if (bRank !== -1) {
    return 1;
  }
  return a.name.localeCompare(b.name);
}

function validateApiKey(
  providerId: string,
  apiKey: string
): string | undefined {
  if (!genericApiKeyPattern.test(apiKey)) {
    return "Enter a valid API key.";
  }
  if (providerId === "anthropic") {
    if (!apiKey.startsWith("sk-ant-api") || apiKey.length < 20) {
      return "Use an API key from the selected provider.";
    }
    return undefined;
  }
  if (providerId === "openai") {
    if (
      !apiKey.startsWith("sk-") ||
      apiKey.startsWith("sk-ant-") ||
      apiKey.length < 20
    ) {
      return "Use an API key from the selected provider.";
    }
    return undefined;
  }
  return undefined;
}
