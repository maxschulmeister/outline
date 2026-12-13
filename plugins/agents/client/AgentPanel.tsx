import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { projectPiThreadMessages } from "@assistant-ui/react-pi";
import { LexicalComposerInput } from "@assistant-ui/react-lexical";
import { PlusIcon, TrashIcon } from "outline-icons";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import { InputSelect } from "~/components/InputSelect";
import { useSplitView } from "~/components/SplitView/context";
import Text from "~/components/Text";
import useKeyDown from "~/hooks/useKeyDown";
import usePersistedState from "~/hooks/usePersistedState";
import useRequest from "~/hooks/useRequest";
import useStores from "~/hooks/useStores";
import type Document from "~/models/Document";
import SidebarLayout from "~/scenes/Document/components/SidebarLayout";
import { client } from "~/utils/ApiClient";
import { settingsPath } from "~/utils/routeHelpers";
import {
  isThinkingLevel,
  providerLabel,
  resolveThinkingLevel,
  type AgentSettings,
  type Chat,
  type ChatSummary,
  type ThinkingLevel,
} from "../shared/types";
import {
  MessageText,
  SelectionBadge,
  SelectionBadges,
} from "./SelectionBadges";
import {
  buildModelSelectOptions,
  buildThinkingSelectOptions,
  decodeModelSelection,
  encodeModelSelection,
  getConnectedModelGroups,
  getModelThinkingLevels,
} from "./models";
import { send } from "./send";
import { useAgentSettings } from "./useAgentSettings";

/**
 * Shows private chats for the document in this pane.
 *
 * @param props the document supplied by the sidebar host.
 * @returns the agent sidebar.
 */
export function AgentPanel({ document }: { document: Document }) {
  const { t } = useTranslation();
  const { ui } = useStores();
  const { pane } = useSplitView();
  const handleClose = () => ui.setRightSidebar(null, pane);
  useKeyDown("Escape", handleClose);

  return (
    <SidebarLayout title={t("Agents")} onClose={handleClose} scrollable={false}>
      <Conversation documentId={document.id} />
    </SidebarLayout>
  );
}

interface Run {
  controller: AbortController;
  prompt: string;
  reply: string;
}

function Conversation({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
  const { settings, setSettings, error: settingsError } = useAgentSettings();
  const [chats, setChats] = useState<ChatSummary[]>();
  const [chat, setChat] = useState<Chat>();
  const [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string>();
  const [preferredThinking, setPreferredThinking] =
    usePersistedState<ThinkingLevel>("agents-thinking-level", "medium");
  const messageCount = chat?.messages.length ?? 0;
  const full = messageCount >= 100;
  const disabled = busy || !!run || !chats;

  const supportedThinkingLevels = useMemo(
    () =>
      getModelThinkingLevels(
        settings?.provider ?? null,
        settings?.model ?? null,
        settings
      ),
    [settings]
  );

  const activeThinkingLevel =
    supportedThinkingLevels.length > 1
      ? resolveThinkingLevel(
          supportedThinkingLevels,
          isThinkingLevel(preferredThinking) ? preferredThinking : "medium"
        )
      : undefined;

  const thinkingOptions = useMemo(
    () =>
      buildThinkingSelectOptions(
        supportedThinkingLevels,
        {
          off: t("Off"),
          minimal: t("Minimal"),
          low: t("Low"),
          medium: t("Medium"),
          high: t("High"),
          xhigh: t("Extra high"),
          max: t("Max"),
        },
        t("Reasoning")
      ),
    [supportedThinkingLevels, t]
  );

  const handleThinkingChange = (value: string) => {
    if (isThinkingLevel(value)) {
      setPreferredThinking(value);
    }
  };

  const { error: listError, request: reloadChats } = useRequest(async () => {
    if (!chats) {
      const { data } = await client.post<{ data: ChatSummary[] }>(
        "/agents.list",
        { documentId }
      );
      setChats(data);
    }
  }, true);

  const saved = useMemo(
    () =>
      projectPiThreadMessages({
        messages: chat?.messages ?? [],
        toolExecutions: {},
        hostUiRequests: [],
        runStatus: "idle",
      }),
    [chat]
  );
  const messages: ThreadMessageLike[] = run
    ? [
        ...saved,
        { role: "user", id: "prompt", content: run.prompt },
        { role: "assistant", id: "reply", content: run.reply },
      ]
    : saved;

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: (message) => message,
    isRunning: !!run,
    isDisabled: busy || confirmDelete,
    isSendDisabled:
      disabled || full || !settings?.enabled || !settings.provider,
    onCancel: async () => run?.controller.abort(),
    onNew: async ({ content }) => {
      const part = content[0];
      if (part?.type !== "text" || !settings?.model || !settings.provider) {
        return;
      }
      const prompt = part.text;

      // Own cancellation here, not in effect cleanup: Activity tears down
      // effects when the user switches to comments or history.
      const controller = new AbortController();
      setRun({ controller, prompt, reply: "" });
      setError(undefined);
      try {
        const result = await send(
          {
            documentId,
            id: chat?.id,
            model: settings.model,
            provider: settings.provider,
            ...(activeThinkingLevel
              ? { thinkingLevel: activeThinkingLevel }
              : {}),
            prompt,
            messageCount,
          },
          controller.signal,
          (delta) => {
            setRun(
              (current) =>
                current && { ...current, reply: current.reply + delta }
            );
          }
        );
        setChat(result);
        setChats((previous) => [
          { id: result.id, title: result.title },
          ...(previous ?? []).filter(({ id }) => id !== result.id),
        ]);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(errToString(err));
        }
        if (!runtime.thread.composer.getState().text) {
          runtime.thread.composer.setText(prompt);
        }
      } finally {
        setRun(undefined);
      }
    },
  });

  const handleSelect = async (id: string) => {
    setError(undefined);
    setBusy(true);
    try {
      const next = id
        ? (await client.post<{ data: Chat }>("/agents.info", { id })).data
        : undefined;
      setChat(next);
      runtime.thread.composer.setText("");
    } catch (err) {
      setError(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!chat) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await client.post("/agents.delete", { id: chat.id });
      setChats(chats?.filter(({ id }) => id !== chat.id));
      setChat(undefined);
      runtime.thread.composer.setText("");
    } catch (err) {
      setError(errToString(err));
    } finally {
      setConfirmDelete(false);
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!chat?.canUndo) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { data } = await client.post<{ data: Chat }>("/agents.undo", {
        id: chat.id,
        messageCount,
      });
      setChat(data);
    } catch (err) {
      setError(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!chat?.patch) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { data } = await client.post<{ data: Chat }>("/agents.apply", {
        id: chat.id,
        messageCount,
      });
      setChat(data);
    } catch (err) {
      setError(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  const modelGroups = useMemo(
    () => (settings ? getConnectedModelGroups(settings) : []),
    [settings]
  );

  const modelOptions = useMemo(
    () => buildModelSelectOptions(modelGroups),
    [modelGroups]
  );

  const handleModelChange = async (encoded: string) => {
    const parsed = decodeModelSelection(encoded);
    if (
      !parsed ||
      (settings?.provider === parsed.provider &&
        settings.model === parsed.model)
    ) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { data } = await client.post<{ data: AgentSettings }>(
        "/agents.configure",
        parsed
      );
      setSettings(data);
    } catch (err) {
      setError(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Panel column auto gap={12}>
        {confirmDelete ? (
          <Flex gap={8} align="center" wrap>
            <Text size="small">{t("Delete this chat?")}</Text>
            <Button
              neutral
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {t("Cancel")}
            </Button>
            <Button danger disabled={busy} onClick={handleDelete}>
              {t("Delete")}
            </Button>
          </Flex>
        ) : (
          !!chats?.length && (
            <Flex gap={4} align="center">
              <ChatSelect
                aria-label={t("Private chats")}
                disabled={disabled}
                value={chat?.id ?? ""}
                onChange={(event) => handleSelect(event.target.value)}
              >
                <option value="">{t("New chat")}</option>
                {chats.map(({ id, title }) => (
                  <option value={id} key={id}>
                    {title}
                  </option>
                ))}
              </ChatSelect>
              {chat && (
                <>
                  <Button
                    neutral
                    borderOnHover
                    disabled={disabled}
                    icon={<PlusIcon />}
                    aria-label={t("New chat")}
                    onClick={() => handleSelect("")}
                  />
                  <Button
                    neutral
                    borderOnHover
                    disabled={disabled}
                    icon={<TrashIcon />}
                    aria-label={t("Delete chat")}
                    onClick={() => setConfirmDelete(true)}
                  />
                </>
              )}
            </Flex>
          )
        )}
        <Viewport role="log" aria-label={t("Private chat")} aria-busy={!!run}>
          {!messages.length && settings?.enabled && settings.provider && (
            <Text type="secondary" size="small">
              {t(
                "Ask a question or suggest an edit. Only you can see this chat."
              )}
            </Text>
          )}
          <ThreadPrimitive.Messages>
            {({ message }) => (
              <Message $user={message.role === "user"} dir="auto">
                {message.content.map((part, index) =>
                  part.type !== "text" ? null : message.role === "user" ? (
                    <MessageText key={index} text={part.text} />
                  ) : (
                    part.text
                  )
                )}
              </Message>
            )}
          </ThreadPrimitive.Messages>
          {run && !run.reply && <Text type="secondary">{t("Thinking…")}</Text>}
          {!run && chat?.canUndo && (
            <Flex align="center" justify="space-between" gap={8}>
              <Text type="secondary" size="small">
                {t("The agent edited the document.")}
              </Text>
              <Button
                neutral
                borderOnHover
                disabled={disabled}
                onClick={handleUndo}
              >
                {t("Undo")}
              </Button>
            </Flex>
          )}
          {!run && chat?.patch && (
            <Review column gap={8}>
              <Text weight="xbold">{t("Before")}</Text>
              <Excerpt>{chat.patch.findText}</Excerpt>
              <Text weight="xbold">{t("After")}</Text>
              {chat.patch.text ? (
                <Excerpt>{chat.patch.text}</Excerpt>
              ) : (
                <Text type="secondary">{t("Text removed")}</Text>
              )}
              <Button
                disabled={disabled || confirmDelete || !settings?.enabled}
                onClick={handleApply}
              >
                {t("Apply edit")}
              </Button>
            </Review>
          )}
        </Viewport>
        {!!(settingsError || listError || error) && (
          <Text role="alert" type="danger" size="small">
            {settingsError || error || errToString(listError)}
          </Text>
        )}
        {!!listError && (
          <Button neutral onClick={reloadChats}>
            {t("Try again")}
          </Button>
        )}
        {settings &&
          (!settings.enabled ? (
            <Text size="small">
              {t(
                "An admin must enable MCP in this workspace before you can chat."
              )}
            </Text>
          ) : !settings.provider ? (
            <Link to={settingsPath("ai")}>
              {t("Connect a provider in settings")}
            </Link>
          ) : full ? (
            <Text size="small">
              {t(
                "This chat has reached 50 turns. Start a new chat to continue."
              )}
            </Text>
          ) : (
            <Composer>
              <Prompt
                aria-label={t("Message")}
                placeholder={t("Ask about this document…")}
                directiveChip={SelectionBadge}
                cancelOnEscape={false}
              >
                <SelectionBadges documentId={documentId} />
              </Prompt>
              <Flex align="flex-end" justify="space-between" gap={8}>
                <ModelControls align="center" gap={6} wrap>
                  {modelOptions.length > 0 &&
                    settings.provider &&
                    settings.model && (
                      <CompactSelect
                        label={t("Model")}
                        labelHidden
                        aria-label={t("Model")}
                        options={modelOptions}
                        disabled={busy || !!run}
                        value={encodeModelSelection(
                          settings.provider,
                          settings.model
                        )}
                        onChange={(value) => void handleModelChange(value)}
                        short
                        nude
                      />
                    )}
                  {thinkingOptions.length > 0 && activeThinkingLevel && (
                    <CompactSelect
                      label={t("Reasoning")}
                      labelHidden
                      aria-label={t("Reasoning")}
                      options={thinkingOptions}
                      disabled={busy || !!run}
                      value={activeThinkingLevel}
                      displayValue={(option) =>
                        option?.value === "off"
                          ? t("Reasoning: off")
                          : option?.label
                      }
                      onChange={handleThinkingChange}
                      short
                      nude
                    />
                  )}
                </ModelControls>
                {run ? (
                  <ComposerPrimitive.Cancel asChild>
                    <Button neutral>{t("Stop")}</Button>
                  </ComposerPrimitive.Cancel>
                ) : (
                  <ComposerPrimitive.Send asChild>
                    <Button>{t("Send")}</Button>
                  </ComposerPrimitive.Send>
                )}
              </Flex>
            </Composer>
          ))}
        {settings?.enabled && settings.provider && !full && (
          <Text size="xsmall" type="secondary">
            {t(
              "The document, your message, and recent chat history are sent to {{provider}}.",
              {
                provider: providerLabel(
                  settings.provider,
                  settings.apiKeyProviders
                ),
              }
            )}
          </Text>
        )}
      </Panel>
    </AssistantRuntimeProvider>
  );
}

const Panel = styled(Flex)`
  padding: 0 16px 16px;
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
`;

const ChatSelect = styled.select`
  flex: 1;
  min-width: 0;
  padding: 6px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 6px;
  background: ${s("background")};
  color: inherit;
`;

const ModelControls = styled(Flex)`
  flex: 1;
  min-width: 0;
  row-gap: 4px;
`;

const CompactSelect = styled(InputSelect)`
  color: ${s("textSecondary")};
  font-weight: 500;
  font-size: 12px;
  height: 24px;
  max-width: 100%;

  & > * {
    min-height: 24px;
    line-height: 24px !important;
  }
`;

const Viewport = styled(ThreadPrimitive.Viewport)`
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
`;

const Message = styled.div<{ $user: boolean }>`
  white-space: pre-wrap;
  user-select: text;
  margin-block-end: 16px;
  ${(props) =>
    props.$user &&
    `
    background: ${props.theme.backgroundSecondary};
    padding: 8px 12px;
    border-radius: 12px;
    width: fit-content;
    margin-inline-start: auto;
    max-width: 90%;
  `}
`;

const Review = styled(Flex)`
  border: 1px solid ${s("divider")};
  border-radius: 10px;
  padding: 12px;
`;

const Excerpt = styled.pre`
  white-space: pre-wrap;
  margin: 0;
  user-select: text;
  font-size: 13px;
`;

const Composer = styled(ComposerPrimitive.Root)`
  border: 1px solid ${s("inputBorder")};
  border-radius: 12px;
  padding: 8px 8px 8px 12px;
  &:focus-within {
    border-color: ${s("inputBorderFocused")};
  }
`;

const Prompt = styled(LexicalComposerInput)`
  position: relative;
  max-height: 160px;
  font-size: 16px;

  .aui-lexical-input {
    outline: none;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .aui-lexical-placeholder {
    position: absolute;
    inset: 0 0 auto;
    color: ${s("placeholder")};
    pointer-events: none;
  }
`;
