import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
  type TextMessagePartComponent,
} from "@assistant-ui/react";
import { LexicalComposerInput } from "@assistant-ui/react-lexical";
import { usePiRuntime, usePiRuntimeExtras } from "@assistant-ui/react-pi";
import { CaretDownIcon, NotePencilIcon } from "@phosphor-icons/react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import { InputSelect } from "~/components/InputSelect";
import Tooltip from "~/components/Tooltip";
import { useSplitView } from "~/components/SplitView/context";
import useKeyDown from "~/hooks/useKeyDown";
import usePersistedState from "~/hooks/usePersistedState";
import useStores from "~/hooks/useStores";
import type Document from "~/models/Document";
import SidebarLayout from "~/scenes/Document/components/SidebarLayout";
import { settingsPath } from "~/utils/routeHelpers";
import {
  isThinkingLevel,
  maxChatTitleLength,
  maxChatTurns,
  resolveThinkingLevel,
  type ThinkingLevel,
} from "../shared/types";
import {
  buildModelSelectOptions,
  buildThinkingSelectOptions,
  decodeModelSelection,
  encodeModelSelection,
  getConnectedModelGroups,
  getModelThinkingLevels,
} from "./models";
import {
  editModeKey,
  thinkingLevelKey,
  useAgentClient,
  type EditMode,
} from "./piClient";
import {
  MessageText,
  SelectionBadge,
  SelectionBadges,
} from "./SelectionBadges";
import {
  Composer,
  Thread,
  type ThreadComponents,
} from "@fihub/ui/assistant-ui/elements/thread.aui";
import { ThreadList } from "@fihub/ui/assistant-ui/elements/thread-list.aui";
import { Button } from "@fihub/ui/components/button";

/**
 * Shows private chats for the document in this pane, on assistant-ui's Pi
 * runtime.
 *
 * @param props the document supplied by the sidebar host.
 * @returns the agent sidebar.
 */
export function AgentPanel({ document }: { document: Document }) {
  const { ui } = useStores();
  const { pane } = useSplitView();
  const handleClose = () => ui.setRightSidebar(null, pane);
  useKeyDown("Escape", handleClose);

  return (
    <AgentRuntime documentId={document.id}>
      <SidebarLayout
        title={<ChatHeader />}
        onClose={handleClose}
        scrollable={false}
      >
        <Conversation />
      </SidebarLayout>
    </AgentRuntime>
  );
}

const DocumentIdContext = createContext("");

/** Whether the panel shows the open chat or the list of chats. */
const ViewContext = createContext<{
  history: boolean;
  setHistory: (history: boolean) => void;
}>({ history: false, setHistory: () => {} });

function AgentRuntime({
  documentId,
  children,
}: {
  documentId: string;
  children: ReactNode;
}) {
  const agentClient = useAgentClient();
  const runtime = usePiRuntime({
    client: agentClient,
    workspacePath: documentId,
  });
  const [history, setHistory] = useState(false);

  // Loaded again whenever the panel opens; the client keeps a failure.
  useEffect(() => {
    agentClient.loadSettings().catch(() => undefined);
  }, [agentClient]);
  const view = useMemo(() => ({ history, setHistory }), [history]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <DocumentIdContext.Provider value={documentId}>
        <ViewContext.Provider value={view}>{children}</ViewContext.Provider>
      </DocumentIdContext.Provider>
    </AssistantRuntimeProvider>
  );
}

/**
 * The settings the panel shows, and why they did not load.
 *
 * @returns the settings, undefined before they load, and the error.
 */
function useSettings() {
  const agentClient = useAgentClient();
  const settings = useSyncExternalStore(
    agentClient.subscribeStore,
    agentClient.getSettings
  );
  const error = useSyncExternalStore(
    agentClient.subscribeStore,
    agentClient.getSettingsError
  );
  return { settings, error };
}

/** The ID of the open chat, once it exists on the server. */
function useChatId() {
  return useAuiState((s) => s.threadListItem.remoteId);
}

/** The panel title: the open chat, which toggles the chat list, and a new chat. */
function ChatHeader() {
  const { t } = useTranslation();
  const aui = useAui();
  const { history, setHistory } = useContext(ViewContext);
  const title = useAuiState((s) => s.threadListItem.title);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <Button
        variant="ghost"
        aria-pressed={history}
        className="group/title -ms-[11px] min-w-0 gap-1 text-base font-semibold aria-pressed:bg-muted"
        onClick={() => setHistory(!history)}
      >
        <span className="truncate">{title || t("New chat")}</span>
        <CaretDownIcon className="size-3.5 text-muted-foreground transition-transform group-aria-pressed/title:rotate-180" />
      </Button>
      <span className="flex-1" />
      <Tooltip content={t("New chat")}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("New chat")}
          onClick={() => {
            aui.threads.switchToNewThread();
            setHistory(false);
          }}
        >
          <NotePencilIcon />
        </Button>
      </Tooltip>
    </div>
  );
}

function Conversation() {
  const { t } = useTranslation();
  const { history, setHistory } = useContext(ViewContext);

  const threadLabels = useMemo(
    () => ({
      copy: t("Copy"),
      send: t("Send"),
      stop: t("Stop"),
      scrollToBottom: t("Scroll to bottom"),
      loading: t("Loading…"),
    }),
    [t]
  );
  const listLabels = useMemo(
    () => ({
      search: t("Search chats"),
      untitled: t("New chat"),
      empty: t("No chats found"),
      loading: t("Loading…"),
      running: t("Running"),
      more: t("More options"),
      rename: t("Rename"),
      delete: t("Delete"),
      today: t("Today"),
      yesterday: t("Yesterday"),
      earlier: t("Earlier"),
    }),
    [t]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm wrap-anywhere">
      {history ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          <ThreadList
            labels={listLabels}
            onSelect={() => setHistory(false)}
            maxTitleLength={maxChatTitleLength}
          />
        </div>
      ) : (
        <Thread components={threadComponents} labels={threadLabels} />
      )}
    </div>
  );
}

function Welcome() {
  const { t } = useTranslation();
  return (
    <p className="text-muted-foreground mb-4">
      {t("Ask a question or suggest an edit. Only you can see this chat.")}
    </p>
  );
}

const UserText: TextMessagePartComponent = ({ text }) => (
  <MessageText text={text} />
);

function ComposerInput() {
  const { t } = useTranslation();
  const documentId = useContext(DocumentIdContext);
  return (
    <LexicalComposerInput
      className="relative max-h-40 overflow-y-auto text-base md:text-sm [&_.aui-lexical-input]:whitespace-pre-wrap [&_.aui-lexical-input]:outline-none [&_.aui-lexical-placeholder]:pointer-events-none [&_.aui-lexical-placeholder]:absolute [&_.aui-lexical-placeholder]:inset-x-0 [&_.aui-lexical-placeholder]:top-0 [&_.aui-lexical-placeholder]:text-muted-foreground"
      aria-label={t("Message")}
      placeholder={t("Ask about this document…")}
      directiveChip={SelectionBadge}
      cancelOnEscape={false}
    >
      <SelectionBadges documentId={documentId} />
    </LexicalComposerInput>
  );
}

/** Classes for the model and reasoning selects in the composer. */
const compactSelect =
  "h-6 w-auto max-w-full gap-1 px-1.5 text-xs font-medium text-muted-foreground";

function ModelControls() {
  const { t } = useTranslation();
  const agentClient = useAgentClient();
  const { settings } = useSettings();
  const chatId = useChatId();
  const running = useAuiState((s) => s.thread.isRunning);
  const [busy, setBusy] = useState(false);
  // Remounts the model select after a failed change, which it shows already.
  const [failedChanges, setFailedChanges] = useState(0);
  const [preferredThinking, setPreferredThinking] =
    usePersistedState<ThinkingLevel>(thinkingLevelKey, "medium");
  const [editMode, setEditMode] = usePersistedState<EditMode>(
    editModeKey,
    "suggest"
  );
  const editModeOptions = useMemo(
    () => [
      { type: "item" as const, value: "suggest", label: t("Suggest edits") },
      { type: "item" as const, value: "edit", label: t("Edit directly") },
    ],
    [t]
  );

  const modelOptions = useMemo(
    () =>
      settings
        ? buildModelSelectOptions(getConnectedModelGroups(settings))
        : [],
    [settings]
  );
  const levels = useMemo(
    () =>
      getModelThinkingLevels(
        settings?.provider ?? null,
        settings?.model ?? null,
        settings
      ),
    [settings]
  );
  const thinkingOptions = useMemo(
    () =>
      buildThinkingSelectOptions(
        levels,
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
    [levels, t]
  );
  const activeThinking =
    levels.length > 1
      ? resolveThinkingLevel(
          levels,
          isThinkingLevel(preferredThinking) ? preferredThinking : "medium"
        )
      : undefined;

  if (!settings?.provider || !settings.model) {
    return null;
  }

  const handleModelChange = async (encoded: string) => {
    const parsed = decodeModelSelection(encoded);
    if (
      !parsed ||
      (parsed.provider === settings.provider && parsed.model === settings.model)
    ) {
      return;
    }
    setBusy(true);
    try {
      await agentClient.setModel(chatId ?? "", {
        provider: parsed.provider,
        modelId: parsed.model,
      });
    } catch (err) {
      toast.error(errToString(err));
      setFailedChanges((count) => count + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {modelOptions.length > 0 && (
        <InputSelect
          key={failedChanges}
          className={compactSelect}
          label={t("Model")}
          labelHidden
          aria-label={t("Model")}
          options={modelOptions}
          disabled={busy || running}
          value={encodeModelSelection(settings.provider, settings.model)}
          onChange={(value) => void handleModelChange(value)}
          short
          nude
        />
      )}
      <InputSelect
        className={compactSelect}
        label={t("Edits")}
        labelHidden
        aria-label={t("Edits")}
        options={editModeOptions}
        disabled={busy || running}
        value={editMode}
        onChange={(value) => setEditMode(value === "edit" ? "edit" : "suggest")}
        short
        nude
      />
      {thinkingOptions.length > 0 && activeThinking && (
        <InputSelect
          className={compactSelect}
          label={t("Reasoning")}
          labelHidden
          aria-label={t("Reasoning")}
          options={thinkingOptions}
          disabled={busy || running}
          value={activeThinking}
          displayValue={(option) =>
            option?.value === "off" ? t("Reasoning: off") : option?.label
          }
          onChange={(value) => {
            if (isThinkingLevel(value)) {
              setPreferredThinking(value);
            }
          }}
          short
          nude
        />
      )}
    </>
  );
}

/** The composer, or why there is none. */
function ComposerArea() {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const full = useAuiState(
    (s) =>
      s.thread.messages.filter((message) => message.role === "user").length >=
      maxChatTurns
  );

  let notice: ReactNode;
  if (!settings) {
    notice = null;
  } else if (!settings.enabled) {
    notice = t(
      "An admin must enable MCP in this workspace before you can chat."
    );
  } else if (!settings.provider) {
    notice = (
      <Link
        to={settingsPath("ai")}
        className="text-primary underline-offset-4 hover:underline"
      >
        {t("Connect a provider in settings")}
      </Link>
    );
  } else if (full) {
    notice = t(
      "This chat has reached {{ count }} turns. Start a new chat to continue.",
      { count: maxChatTurns }
    );
  } else {
    return <Composer />;
  }
  return <p>{notice}</p>;
}

/** What the panel shows below the messages: errors, undo and edit review. */
function Footer() {
  const { t } = useTranslation();
  const agentClient = useAgentClient();
  const chatId = useChatId();
  const aui = useAui();
  const { lastError } = usePiRuntimeExtras();
  const { error: settingsError } = useSettings();
  const running = useAuiState((s) => s.thread.isRunning);
  const extras = useSyncExternalStore(agentClient.subscribeStore, () =>
    chatId ? agentClient.getExtras(chatId) : undefined
  );
  const { ui } = useStores();
  const { pane } = useSplitView();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // A prompt without an answer goes back into the composer.
  const returnedPrompt = extras?.returnedPrompt;
  useEffect(() => {
    if (chatId && returnedPrompt !== undefined) {
      if (!aui.composer.getState().text) {
        aui.composer.setText(returnedPrompt);
      }
      agentClient.takeReturnedPrompt(chatId);
    }
  }, [agentClient, aui, chatId, returnedPrompt]);

  const act = async (action: (id: string) => Promise<void>) => {
    if (!chatId) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await action(chatId);
    } catch (err) {
      setError(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  const alert = settingsError || error || lastError;
  return (
    <div className="mb-4 flex flex-col gap-3 empty:hidden">
      {!running && extras?.canUndo && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            {t("The agent edited the document.")}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => act(agentClient.undo)}
          >
            {t("Undo")}
          </Button>
        </div>
      )}
      {!running && !!extras?.suggestionCount && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            {t("The agent made {{ count }} suggestion.", {
              count: extras.suggestionCount,
            })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => ui.setRightSidebar("comments", pane)}
          >
            {t("Review")}
          </Button>
        </div>
      )}
      {!running && extras?.patch && (
        <div className="flex flex-col gap-2 rounded-xl border p-3">
          <span className="text-xs font-medium text-muted-foreground">
            {t("Before")}
          </span>
          <Excerpt>{extras.patch.findText}</Excerpt>
          <span className="text-xs font-medium text-muted-foreground">
            {t("After")}
          </span>
          {extras.patch.text ? (
            <Excerpt>{extras.patch.text}</Excerpt>
          ) : (
            <span className="text-muted-foreground">{t("Text removed")}</span>
          )}
          <Button
            className="mt-1"
            disabled={busy}
            onClick={() => act(agentClient.apply)}
          >
            {t("Apply edit")}
          </Button>
        </div>
      )}
      {alert && (
        <p role="alert" className="text-destructive">
          {alert}
        </p>
      )}
    </div>
  );
}

const threadComponents: ThreadComponents = {
  Welcome,
  Footer,
  UserText,
  ComposerInput,
  ComposerExtra: ModelControls,
  ComposerArea,
};

function Excerpt({ children }: { children: ReactNode }) {
  return (
    <pre className="m-0 rounded-md bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap select-text">
      {children}
    </pre>
  );
}
