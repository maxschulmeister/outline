import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import type { JSONObject } from "@shared/types";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import { InputSelect, type Option } from "~/components/InputSelect";
import Text from "~/components/Text";
import useQuery from "~/hooks/useQuery";
import SettingRow from "~/scenes/Settings/components/SettingRow";
import { SettingsSection } from "~/scenes/Settings/components/SettingsSection";
import { client } from "~/utils/ApiClient";
import {
  isOAuthProvider,
  providerLabel,
  type AgentSettings,
  type ApiKeyProviderInfo,
  type InstalledPiExtension,
  type OAuthProvider,
  type Provider,
} from "../shared/types";
import {
  decodeModelSelection,
  encodeModelSelection,
  getApiKeyProviders,
  getConnectedModelGroups,
} from "./models";
import { useAgentSettings } from "./useAgentSettings";

/**
 * Manages the signed-in user’s model, accounts, API keys, and Pi extensions for document chats.
 *
 * @returns the personal AI settings screen.
 */
export function Settings() {
  const { t } = useTranslation();
  const { settings, setSettings, error } = useAgentSettings();
  const [saving, setSaving] = useState(false);
  const [manualAuth, setManualAuth] = useState<ManualAuthState | undefined>();
  const [antigravityUrl, setAntigravityUrl] = useState<string | undefined>();
  const [antigravityWaiting, setAntigravityWaiting] = useState(false);
  const query = useQuery();
  const [saveError, setSaveError] = useState<string | undefined>(() => {
    if (query.get("chatgpt") === "failed") {
      return t(
        "Could not connect your ChatGPT plan. Check your permissions and try again."
      );
    }
    if (query.get("claude") === "failed") {
      return t("Could not connect your Claude account. Please try again.");
    }
    return undefined;
  });

  const isAntigravityPending =
    !settings?.antigravity &&
    (antigravityWaiting || Boolean(settings?.antigravityLogin?.pending));

  useEffect(() => {
    if (!isAntigravityPending) {
      return;
    }
    let active = true;
    const poll = async () => {
      try {
        const { data } = await client.post<{ data: AgentSettings }>(
          "/agents.settings",
          {}
        );
        if (!active) {
          return;
        }
        setSettings(data);
        if (data.antigravity || !data.antigravityLogin?.pending) {
          setAntigravityWaiting(false);
          setAntigravityUrl(undefined);
          setManualAuth((current) =>
            current?.provider === "antigravity" ? undefined : current
          );
          if (data.antigravityLogin?.error) {
            setSaveError(data.antigravityLogin.error);
          }
        }
      } catch (err) {
        if (active) {
          setSaveError(errToString(err));
          setAntigravityWaiting(false);
        }
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAntigravityPending, setSettings]);

  const modelGroups = useMemo(
    () => (settings ? getConnectedModelGroups(settings) : []),
    [settings]
  );

  const modelOptions = useMemo<Option[]>(() => {
    const options: Option[] = [];
    modelGroups.forEach((group, index) => {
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
  }, [modelGroups]);

  const activeModelValue =
    settings?.provider && settings.model
      ? encodeModelSelection(settings.provider, settings.model)
      : undefined;

  const apiKeyProviders = useMemo(
    () => (settings ? getApiKeyProviders(settings) : []),
    [settings]
  );

  const connectedApiKeyProviders = useMemo(
    () =>
      settings
        ? settings.connected.filter((provider) => !isOAuthProvider(provider))
        : [],
    [settings]
  );

  const availableApiKeyProviders = useMemo(
    () =>
      apiKeyProviders.filter(
        (provider) => !settings?.connected.includes(provider.id)
      ),
    [apiKeyProviders, settings]
  );

  const handleConnect = async (provider: OAuthProvider) => {
    setSaving(true);
    setSaveError(undefined);
    try {
      const payload = provider === "chatgpt" ? {} : { provider };
      const { data } = await client.post<{
        data: { url: string; pending?: boolean; manual?: boolean };
      }>("/agents.connect", payload);
      if (provider === "antigravity" || data.pending) {
        setAntigravityUrl(data.url);
        setAntigravityWaiting(true);
        if (data.manual) {
          setManualAuth({ provider: "antigravity", url: data.url });
        }
        setSaving(false);
        window.open(data.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (data.manual) {
        setManualAuth({ provider, url: data.url });
        setSaving(false);
        window.open(data.url, "_blank", "noopener,noreferrer");
        return;
      }
      window.location.assign(data.url);
    } catch (err) {
      setSaveError(errToString(err));
      setSaving(false);
    }
  };

  const handleCompleteConnect = async (
    provider: OAuthProvider,
    input: string
  ) => {
    setSaving(true);
    setSaveError(undefined);
    try {
      const { data } = await client.post<{ data: AgentSettings }>(
        "/agents.connect.complete",
        { provider, input }
      );
      setSettings(data);
      setManualAuth(undefined);
      if (provider === "antigravity") {
        setAntigravityWaiting(false);
        setAntigravityUrl(undefined);
      }
      toast.success(
        t("Connected {{provider}}", { provider: providerLabel(provider) })
      );
      return true;
    } catch (err) {
      setSaveError(errToString(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const mutateSettings = async (
    endpoint: string,
    body: JSONObject,
    successMessage?: string
  ): Promise<boolean> => {
    setSaving(true);
    setSaveError(undefined);
    try {
      const { data } = await client.post<{ data: AgentSettings }>(
        endpoint,
        body
      );
      setSettings(data);
      if (successMessage) {
        toast.success(successMessage);
      }
      return true;
    } catch (err) {
      setSaveError(errToString(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (input: Configuration, successMessage?: string) => {
    await mutateSettings("/agents.configure", input, successMessage);
  };

  const handleModelChange = (encoded: string) => {
    const parsed = decodeModelSelection(encoded);
    if (!parsed) {
      return;
    }
    if (
      settings?.provider === parsed.provider &&
      settings.model === parsed.model
    ) {
      return;
    }
    void handleSave(parsed, t("Model updated"));
  };

  const handleRefreshChatGPTModels = async () => {
    await mutateSettings("/agents.models.refresh", {}, t("Models updated"));
  };

  const handleInstallExtension = (source: string) =>
    mutateSettings(
      "/agents.extensions.install",
      { source },
      t("Extension installed")
    );

  const handleUploadExtensions = async (files: File[]) => {
    setSaving(true);
    setSaveError(undefined);
    try {
      let latest: AgentSettings | undefined;
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const { data } = await client.post<{ data: AgentSettings }>(
          "/agents.extensions.upload",
          formData
        );
        latest = data;
      }
      if (latest) {
        setSettings(latest);
        toast.success(t("Extension uploaded"));
      }
      return true;
    } catch (err) {
      setSaveError(errToString(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveExtension = async (id: string) => {
    await mutateSettings(
      "/agents.extensions.remove",
      { id },
      t("Extension removed")
    );
  };

  const displayError =
    error ||
    saveError ||
    (!settings?.antigravity ? settings?.antigravityLogin?.error : undefined);

  const showAccountsSection = Boolean(
    settings &&
    (settings.canConnectClaude ||
      settings.claude ||
      settings.canConnectChatGPT ||
      settings.chatgpt ||
      settings.canConnectAntigravity ||
      settings.antigravity ||
      settings.canConfigureExtensions)
  );

  return (
    <>
      {settings && !settings.enabled && (
        <Text as="p">
          {t("An admin must enable MCP in this workspace before you can chat.")}
        </Text>
      )}
      {displayError && (
        <Text role="alert" type="danger">
          {displayError}
        </Text>
      )}
      {settings && (
        <>
          <SettingsSection
            title={t("Model")}
            description={t(
              "Messages include the current document and recent chat history."
            )}
          >
            <SettingRow
              name="active-model"
              label={t("Default model")}
              compact={modelOptions.length > 0}
              description={
                modelOptions.length === 0
                  ? t("Connect an account or API key below.")
                  : undefined
              }
            >
              {modelOptions.length > 0 && (
                <InputSelect
                  id="active-model"
                  label={t("Default model")}
                  labelHidden
                  options={modelOptions}
                  value={activeModelValue}
                  disabled={saving}
                  onChange={handleModelChange}
                />
              )}
            </SettingRow>
          </SettingsSection>

          {showAccountsSection && (
            <SettingsSection title={t("Accounts")}>
              {(settings.canConnectClaude || settings.claude) && (
                <SettingRow
                  name="claude"
                  label="Claude"
                  compact={Boolean(settings.claude)}
                  description={
                    !settings.claude && manualAuth?.provider === "claude"
                      ? t(
                          "Finish signing in, then paste the code shown by Claude below."
                        )
                      : undefined
                  }
                >
                  {settings.claude ? (
                    <Button
                      neutral
                      disabled={saving}
                      onClick={() =>
                        void handleSave({
                          provider: "claude",
                          disconnect: true,
                        })
                      }
                    >
                      {t("Disconnect")}
                    </Button>
                  ) : (
                    <Flex column gap={8} align="flex-end">
                      <Button
                        onClick={() => void handleConnect("claude")}
                        disabled={saving}
                      >
                        {t("Continue with Claude")}
                      </Button>
                      {manualAuth?.provider === "claude" && (
                        <ManualCallbackForm
                          provider="claude"
                          url={manualAuth.url}
                          linkLabel={t("Open Claude sign-in")}
                          placeholder={t("Paste code#state")}
                          disabled={saving}
                          onComplete={handleCompleteConnect}
                        />
                      )}
                    </Flex>
                  )}
                </SettingRow>
              )}

              {(settings.canConnectChatGPT || settings.chatgpt) && (
                <SettingRow
                  name="chatgpt"
                  label="ChatGPT"
                  compact={
                    !settings.chatgpt && manualAuth?.provider !== "chatgpt"
                  }
                  description={
                    settings.chatgpt ? (
                      <>
                        {settings.chatgpt.email} ·{" "}
                        <a
                          href="https://chatgpt.com/settings/usage"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t("Plan usage")}
                        </a>
                      </>
                    ) : manualAuth?.provider === "chatgpt" ? (
                      t(
                        "Finish signing in, then paste the final callback URL from your browser address bar."
                      )
                    ) : undefined
                  }
                >
                  {settings.chatgpt ? (
                    <Flex gap={8} align="center" wrap>
                      <Button
                        neutral
                        disabled={saving}
                        onClick={() => void handleRefreshChatGPTModels()}
                      >
                        {t("Refresh models")}
                      </Button>
                      <Button
                        neutral
                        disabled={saving}
                        onClick={() =>
                          void handleSave({
                            provider: "chatgpt",
                            disconnect: true,
                          })
                        }
                      >
                        {t("Disconnect")}
                      </Button>
                    </Flex>
                  ) : (
                    <Flex column gap={8} align="flex-end">
                      <Button
                        onClick={() => void handleConnect("chatgpt")}
                        disabled={saving}
                      >
                        {t("Continue with ChatGPT")}
                      </Button>
                      {manualAuth?.provider === "chatgpt" && (
                        <ManualCallbackForm
                          provider="chatgpt"
                          url={manualAuth.url}
                          linkLabel={t("Open ChatGPT sign-in")}
                          placeholder="http://127.0.0.1:1455/auth/callback?…"
                          disabled={saving}
                          onComplete={handleCompleteConnect}
                        />
                      )}
                    </Flex>
                  )}
                </SettingRow>
              )}

              {(settings.canConnectAntigravity ||
                settings.antigravity ||
                settings.canConfigureExtensions) && (
                <SettingRow
                  name="antigravity"
                  label="Antigravity"
                  compact={Boolean(
                    settings.antigravity ||
                    (settings.canConnectAntigravity &&
                      !isAntigravityPending &&
                      manualAuth?.provider !== "antigravity")
                  )}
                  description={
                    settings.antigravity
                      ? undefined
                      : settings.canConnectAntigravity
                        ? manualAuth?.provider === "antigravity"
                          ? t(
                              "Complete Google sign-in, then paste the final localhost callback URL from your browser address bar."
                            )
                          : isAntigravityPending
                            ? t(
                                "Complete Google sign-in in the opened browser tab."
                              )
                            : undefined
                        : t("Requires pi-antigravity-acp-provider.")
                  }
                >
                  {settings.antigravity ? (
                    <Button
                      neutral
                      disabled={saving}
                      onClick={() =>
                        void handleSave({
                          provider: "antigravity",
                          disconnect: true,
                        })
                      }
                    >
                      {t("Disconnect")}
                    </Button>
                  ) : settings.canConnectAntigravity ? (
                    <Flex column gap={8} align="flex-end">
                      <Button
                        onClick={() => void handleConnect("antigravity")}
                        disabled={saving || isAntigravityPending}
                      >
                        {isAntigravityPending
                          ? t("Waiting for Google sign-in…")
                          : t("Continue with Google")}
                      </Button>
                      {manualAuth?.provider === "antigravity" ? (
                        <ManualCallbackForm
                          provider="antigravity"
                          url={manualAuth.url}
                          linkLabel={t("Open Google sign-in")}
                          placeholder="http://localhost:…/callback?code=…"
                          disabled={saving}
                          onComplete={handleCompleteConnect}
                        />
                      ) : (
                        isAntigravityPending &&
                        antigravityUrl && (
                          <a
                            href={antigravityUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t("Open Google sign-in")}
                          </a>
                        )
                      )}
                    </Flex>
                  ) : (
                    <Button
                      neutral
                      disabled={saving}
                      onClick={() =>
                        void handleInstallExtension(
                          "npm:pi-antigravity-acp-provider"
                        )
                      }
                    >
                      {t("Install extension")}
                    </Button>
                  )}
                </SettingRow>
              )}
            </SettingsSection>
          )}

          <SettingsSection title={t("API keys")}>
            {connectedApiKeyProviders.map((provider) => {
              const label = providerLabel(provider, apiKeyProviders);
              return (
                <SettingRow
                  key={provider}
                  name={`api-key-${provider}`}
                  label={label}
                  compact
                >
                  <Button
                    neutral
                    disabled={saving}
                    aria-label={
                      connectedApiKeyProviders.length === 1
                        ? t("Disconnect")
                        : t("Disconnect {{provider}}", { provider: label })
                    }
                    onClick={() =>
                      void handleSave({ provider, disconnect: true })
                    }
                  >
                    {t("Disconnect")}
                  </Button>
                </SettingRow>
              );
            })}
            {availableApiKeyProviders.length > 0 && (
              <AddApiKeyRow
                providers={availableApiKeyProviders}
                disabled={saving}
                onSave={handleSave}
              />
            )}
          </SettingsSection>
        </>
      )}
      {settings?.canConfigureExtensions && (
        <ExtensionsSection
          extensions={settings.extensions ?? []}
          disabled={saving}
          onInstall={handleInstallExtension}
          onUpload={handleUploadExtensions}
          onRemove={handleRemoveExtension}
        />
      )}
    </>
  );
}

interface ManualAuthState {
  provider: OAuthProvider;
  url: string;
}

type Configuration =
  | { provider: Provider; model: string; apiKey?: string }
  | { provider: Provider; disconnect: true };

interface ManualCallbackFormProps {
  provider: OAuthProvider;
  url: string;
  linkLabel: string;
  placeholder: string;
  disabled: boolean;
  onComplete: (provider: OAuthProvider, input: string) => Promise<boolean>;
}

function ManualCallbackForm({
  provider,
  url,
  linkLabel,
  placeholder,
  disabled,
  onComplete,
}: ManualCallbackFormProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setValue(event.target.value);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    const ok = await onComplete(provider, trimmed);
    if (ok) {
      setValue("");
    }
  };

  return (
    <FullWidthForm onSubmit={handleSubmit}>
      <Flex column gap={8}>
        <a href={url} target="_blank" rel="noopener noreferrer">
          {linkLabel}
        </a>
        <Input
          id={`${provider}-oauth-callback`}
          name="callback"
          label={t("Sign-in code or callback URL")}
          labelHidden
          value={value}
          onChange={handleChange}
          placeholder={placeholder}
          autoComplete="off"
          margin={0}
          maxLength={4096}
          disabled={disabled}
        />
        <Flex justify="flex-end">
          <Button type="submit" disabled={disabled || !value.trim()}>
            {t("Complete sign-in")}
          </Button>
        </Flex>
      </Flex>
    </FullWidthForm>
  );
}

interface AddApiKeyRowProps {
  providers: ApiKeyProviderInfo[];
  disabled: boolean;
  onSave: (input: Configuration, successMessage?: string) => Promise<void>;
}

function AddApiKeyRow({ providers, disabled, onSave }: AddApiKeyRowProps) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState(() => providers[0]?.id ?? "");

  const activeProvider =
    providers.find((entry) => entry.id === selectedId) ?? providers[0];

  const options = useMemo<Option[]>(
    () =>
      providers.map((entry) => ({
        type: "item",
        value: entry.id,
        label: entry.name,
      })),
    [providers]
  );

  if (!activeProvider) {
    return null;
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const apiKey = new FormData(event.currentTarget).get("apiKey");
    if (typeof apiKey !== "string" || !apiKey.trim()) {
      return;
    }
    void onSave(
      {
        provider: activeProvider.id,
        model: activeProvider.defaultModel,
        apiKey: apiKey.trim(),
      },
      t("Connected {{provider}}", { provider: activeProvider.name })
    );
  };

  return (
    <SettingRow name="api-key-value" label={t("Add API key")}>
      <FullWidthForm key={activeProvider.id} onSubmit={handleSubmit}>
        <Flex column gap={8}>
          <InputSelect
            id="api-key-provider"
            label={t("Provider")}
            labelHidden
            options={options}
            value={activeProvider.id}
            disabled={disabled}
            onChange={setSelectedId}
          />
          <Flex gap={8} align="center">
            <InputField
              id="api-key-value"
              name="apiKey"
              type="password"
              label={t("{{name}} API key", { name: activeProvider.name })}
              labelHidden
              placeholder={keyPlaceholder(activeProvider.id, t("API key"))}
              autoComplete="off"
              margin={0}
              maxLength={512}
              disabled={disabled}
              required
            />
            <Button type="submit" disabled={disabled}>
              {t("Connect")}
            </Button>
          </Flex>
        </Flex>
      </FullWidthForm>
    </SettingRow>
  );
}

function keyPlaceholder(providerId: string, fallback: string): string {
  switch (providerId) {
    case "anthropic":
      return "sk-ant-api…";
    case "openai":
      return "sk-…";
    case "openrouter":
      return "sk-or-…";
    case "google":
      return "AIza…";
    case "xai":
      return "xai-…";
    case "groq":
      return "gsk_…";
    case "huggingface":
      return "hf_…";
    case "fireworks":
      return "fw_…";
    default:
      return fallback;
  }
}

interface ExtensionsSectionProps {
  extensions: InstalledPiExtension[];
  disabled: boolean;
  onInstall: (source: string) => Promise<boolean>;
  onUpload: (files: File[]) => Promise<boolean>;
  onRemove: (id: string) => Promise<void>;
}

function ExtensionsSection({
  extensions,
  disabled,
  onInstall,
  onUpload,
  onRemove,
}: ExtensionsSectionProps) {
  const { t } = useTranslation();
  const [source, setSource] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSourceChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSource(event.target.value);
  };

  const handleInstallSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    const value = source.trim();
    if (!value) {
      return;
    }
    const ok = await onInstall(value);
    if (ok) {
      setSource("");
    }
  };

  const handlePickFile = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!selected.length) {
      return;
    }
    await onUpload(selected);
  };

  return (
    <SettingsSection
      title={t("Pi extensions")}
      description={t(
        "Shared across this workspace. Always enabled: builtin:mcp, builtin:codemode, builtin:tool-search."
      )}
    >
      <SettingRow
        name="pi-extension-source"
        label={t("Add extension")}
        description={t(
          "Install an npm package, git repository, or upload .ts/.js files."
        )}
      >
        <FullWidthForm onSubmit={handleInstallSubmit}>
          <Flex column gap={8}>
            <Input
              id="pi-extension-source"
              name="source"
              label={t("Package or repository")}
              labelHidden
              value={source}
              onChange={handleSourceChange}
              placeholder="npm:package or https://github.com/user/repo"
              autoComplete="off"
              margin={0}
              maxLength={512}
              disabled={disabled}
            />
            <Flex gap={8} justify="flex-end">
              <input
                ref={fileInputRef}
                id="pi-extension-file"
                type="file"
                accept=".ts,.js,.mjs,.cjs"
                multiple
                hidden
                disabled={disabled}
                onChange={handleFileChange}
              />
              <Button
                neutral
                type="button"
                disabled={disabled}
                onClick={handlePickFile}
              >
                {t("Upload file")}
              </Button>
              <Button type="submit" disabled={disabled || !source.trim()}>
                {t("Install")}
              </Button>
            </Flex>
          </Flex>
        </FullWidthForm>
      </SettingRow>
      {extensions.map((ext) => (
        <SettingRow
          key={ext.id}
          name={ext.id}
          label={ext.name}
          description={
            ext.kind === "file"
              ? t("Uploaded file")
              : `${ext.kind} · ${ext.source}`
          }
        >
          <Button
            neutral
            disabled={disabled}
            aria-label={t("Remove {{extension}}", { extension: ext.name })}
            onClick={() => void onRemove(ext.id)}
          >
            {t("Remove")}
          </Button>
        </SettingRow>
      ))}
    </SettingsSection>
  );
}

const FullWidthForm = styled.form`
  width: 100%;
`;

const InputField = styled(Input)`
  flex: 1;
`;
