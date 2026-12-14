import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { projectPiThreadMessages } from "@assistant-ui/react-pi";
import { LexicalComposerInput } from "@assistant-ui/react-lexical";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  PlusIcon,
  StopIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { errToString } from "@shared/utils/error";
import { InputSelect } from "~/components/InputSelect";
import { useSplitView } from "~/components/SplitView/context";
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
import { MarkdownText } from "@fihub/ui/assistant-ui/elements/markdown-text";
import { TooltipIconButton } from "@fihub/ui/assistant-ui/elements/tooltip-icon-button";
import { Button } from "@fihub/ui/components/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@fihub/ui/components/native-select";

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
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 text-sm wrap-anywhere">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="me-auto">{t("Delete this chat?")}</span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={handleDelete}
            >
              {t("Delete")}
            </Button>
          </div>
        ) : (
          !!chats?.length && (
            <div className="flex items-center gap-1">
              <NativeSelect
                className="min-w-0 flex-1"
                aria-label={t("Private chats")}
                disabled={disabled}
                value={chat?.id ?? ""}
                onChange={(event) => handleSelect(event.target.value)}
              >
                <NativeSelectOption value="">
                  {t("New chat")}
                </NativeSelectOption>
                {chats.map(({ id, title }) => (
                  <NativeSelectOption value={id} key={id}>
                    {title}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {chat && (
                <>
                  <TooltipIconButton
                    tooltip={t("New chat")}
                    className="size-8"
                    disabled={disabled}
                    onClick={() => handleSelect("")}
                  >
                    <PlusIcon />
                  </TooltipIconButton>
                  <TooltipIconButton
                    tooltip={t("Delete chat")}
                    className="size-8"
                    disabled={disabled}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <TrashIcon />
                  </TooltipIconButton>
                </>
              )}
            </div>
          )
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ThreadPrimitive.Viewport
            role="log"
            aria-label={t("Private chat")}
            aria-busy={!!run}
            className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain"
          >
            {!messages.length && settings?.enabled && settings.provider && (
              <p className="text-muted-foreground">
                {t(
                  "Ask a question or suggest an edit. Only you can see this chat."
                )}
              </p>
            )}
            <ThreadPrimitive.Messages>
              {({ message }) =>
                message.role === "user" ? <UserMessage /> : <AssistantMessage />
              }
            </ThreadPrimitive.Messages>
            {run && !run.reply && (
              <p className="text-muted-foreground animate-pulse motion-reduce:animate-none">
                {t("Thinking…")}
              </p>
            )}
            {!run && chat?.canUndo && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  {t("The agent edited the document.")}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={handleUndo}
                >
                  {t("Undo")}
                </Button>
              </div>
            )}
            {!run && chat?.patch && (
              <div className="flex flex-col gap-2 rounded-xl border p-3">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("Before")}
                </span>
                <Excerpt>{chat.patch.findText}</Excerpt>
                <span className="text-xs font-medium text-muted-foreground">
                  {t("After")}
                </span>
                {chat.patch.text ? (
                  <Excerpt>{chat.patch.text}</Excerpt>
                ) : (
                  <span className="text-muted-foreground">
                    {t("Text removed")}
                  </span>
                )}
                <Button
                  className="mt-1"
                  disabled={disabled || confirmDelete || !settings?.enabled}
                  onClick={handleApply}
                >
                  {t("Apply edit")}
                </Button>
              </div>
            )}
          </ThreadPrimitive.Viewport>
          <ThreadPrimitive.ScrollToBottom asChild>
            <TooltipIconButton
              tooltip={t("Scroll to bottom")}
              variant="outline"
              className="absolute bottom-2 left-1/2 size-8 -translate-x-1/2 rounded-full disabled:invisible"
            >
              <ArrowDownIcon />
            </TooltipIconButton>
          </ThreadPrimitive.ScrollToBottom>
        </div>
        {!!(settingsError || listError || error) && (
          <p role="alert" className="text-destructive">
            {settingsError || error || errToString(listError)}
          </p>
        )}
        {!!listError && (
          <Button variant="outline" onClick={reloadChats}>
            {t("Try again")}
          </Button>
        )}
        {settings &&
          (!settings.enabled ? (
            <p>
              {t(
                "An admin must enable MCP in this workspace before you can chat."
              )}
            </p>
          ) : !settings.provider ? (
            <Link
              to={settingsPath("ai")}
              className="text-primary underline-offset-4 hover:underline"
            >
              {t("Connect a provider in settings")}
            </Link>
          ) : full ? (
            <p>
              {t(
                "This chat has reached 50 turns. Start a new chat to continue."
              )}
            </p>
          ) : (
            <ComposerPrimitive.Root className="flex w-full cursor-text flex-col gap-2 rounded-2xl border border-foreground/10 bg-muted/30 p-2 transition-[border-color] focus-within:border-foreground/25">
              <div className="px-1.5 pt-1">
                <LexicalComposerInput
                  className="relative max-h-40 overflow-y-auto text-base md:text-sm [&_.aui-lexical-input]:whitespace-pre-wrap [&_.aui-lexical-input]:outline-none [&_.aui-lexical-placeholder]:pointer-events-none [&_.aui-lexical-placeholder]:absolute [&_.aui-lexical-placeholder]:inset-x-0 [&_.aui-lexical-placeholder]:top-0 [&_.aui-lexical-placeholder]:text-muted-foreground"
                  aria-label={t("Message")}
                  placeholder={t("Ask about this document…")}
                  directiveChip={SelectionBadge}
                  cancelOnEscape={false}
                >
                  <SelectionBadges documentId={documentId} />
                </LexicalComposerInput>
              </div>
              <div className="flex items-end justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                  {modelOptions.length > 0 &&
                    settings.provider &&
                    settings.model && (
                      <InputSelect
                        className={compactSelect}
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
                    <InputSelect
                      className={compactSelect}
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
                </div>
                {run ? (
                  <ComposerPrimitive.Cancel asChild>
                    <TooltipIconButton
                      tooltip={t("Stop")}
                      variant="default"
                      className="size-7 rounded-full"
                    >
                      <StopIcon weight="fill" />
                    </TooltipIconButton>
                  </ComposerPrimitive.Cancel>
                ) : (
                  <ComposerPrimitive.Send asChild>
                    <TooltipIconButton
                      tooltip={t("Send")}
                      variant="default"
                      className="size-7 rounded-full"
                    >
                      <ArrowUpIcon />
                    </TooltipIconButton>
                  </ComposerPrimitive.Send>
                )}
              </div>
            </ComposerPrimitive.Root>
          ))}
        {settings?.enabled && settings.provider && !full && (
          <p className="text-xs text-muted-foreground">
            {t(
              "The document, your message, and recent chat history are sent to {{provider}}.",
              {
                provider: providerLabel(
                  settings.provider,
                  settings.apiKeyProviders
                ),
              }
            )}
          </p>
        )}
      </div>
    </AssistantRuntimeProvider>
  );
}

/** Classes for the model and reasoning selects in the composer. */
const compactSelect =
  "h-6 w-auto max-w-full gap-1 px-1.5 text-xs font-medium text-muted-foreground";

/** A user message, which shows quoted passages as badges. */
function UserMessage() {
  return (
    <MessagePrimitive.Root className="ms-auto w-fit max-w-[90%] rounded-2xl bg-muted px-3.5 py-2 whitespace-pre-wrap select-text">
      <MessagePrimitive.Parts components={{ Text: UserText }} />
    </MessagePrimitive.Root>
  );
}

function UserText({ text }: { text: string }) {
  return <MessageText text={text} />;
}

/** An assistant reply, rendered as markdown with a copy action. */
function AssistantMessage() {
  const { t } = useTranslation();

  return (
    <MessagePrimitive.Root className="group/message flex flex-col gap-1 leading-relaxed select-text">
      <MessagePrimitive.Parts components={{ Text: MarkdownText }} />
      <ActionBarPrimitive.Root
        hideWhenRunning
        autohide="not-last"
        className="-ms-1 flex gap-1 text-muted-foreground"
      >
        <ActionBarPrimitive.Copy asChild>
          <TooltipIconButton tooltip={t("Copy")}>
            <AuiIf condition={(state) => state.message.isCopied}>
              <CheckIcon />
            </AuiIf>
            <AuiIf condition={(state) => !state.message.isCopied}>
              <CopyIcon />
            </AuiIf>
          </TooltipIconButton>
        </ActionBarPrimitive.Copy>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function Excerpt({ children }: { children: ReactNode }) {
  return (
    <pre className="m-0 rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap select-text">
      {children}
    </pre>
  );
}
