"use client";

import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  groupPartByType,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
  type AssistantState,
  type TextMessagePartComponent,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  StopIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  createContext,
  useContext,
  useState,
  type ComponentType,
  type FC,
  type PropsWithChildren,
} from "react";
import { MarkdownText } from "@fihub/ui/assistant-ui/elements/markdown-text";
import {
  ReasoningContent,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
  Reasoning,
} from "@fihub/ui/assistant-ui/elements/reasoning.aui";
import { ToolFallback } from "@fihub/ui/assistant-ui/elements/tool-fallback.aui";
import {
  ToolGroupContent,
  ToolGroupRoot,
  ToolGroupTrigger,
} from "@fihub/ui/assistant-ui/elements/tool-group.aui";
import { TooltipIconButton } from "@fihub/ui/assistant-ui/elements/tooltip-icon-button";
import { Skeleton } from "@fihub/ui/components/skeleton";

// fihub: the registry thread, cut down to what a Pi document agent does:
// markdown answers with reasoning and grouped tool calls, a copy action,
// errors and a composer. Voice, attachments, suggestions, branches, message
// editing and feedback are left out. The composer takes its input and the
// user message its text from `components`, and labels from `labels`.
// Like coding agents, the viewport follows the bottom while the reply
// streams, and reasoning stays a collapsed row that expands inline, without
// a scroll area of its own inside the thread.

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart;

const DefaultToolGroup: FC<PropsWithChildren<{ group: ThreadGroupPart }>> = ({
  group,
  children,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <ToolGroupRoot
      variant="ghost"
      open={open || group.counts.requiresAction > 0}
      onOpenChange={setOpen}
    >
      <ToolGroupTrigger
        count={group.indices.length}
        active={group.status.type === "running"}
      />
      <ToolGroupContent>{children}</ToolGroupContent>
    </ToolGroupRoot>
  );
};

const reasoningDuration = (timing: ThreadGroupPart["timing"]) =>
  timing?.completedAt === undefined
    ? undefined
    : Math.round((timing.completedAt - timing.startedAt) / 1000);

/** The labels of the thread's controls, for translation. */
export type ThreadLabels = {
  copy: string;
  send: string;
  stop: string;
  scrollToBottom: string;
  loading: string;
};

/**
 * Component overrides for the thread. `ComposerInput` renders the message
 * input, `ComposerExtra` the controls beside the send button, `UserText` the
 * text of user messages, `Welcome` the empty state and `Footer` content below
 * the messages. `ComposerArea` replaces the docked composer, for example with
 * a notice while sending is not possible; it can render `Composer`.
 */
export type ThreadComponents = {
  Welcome?: ComponentType | undefined;
  Footer?: ComponentType | undefined;
  ToolFallback?: ToolCallMessagePartComponent | undefined;
  UserText?: TextMessagePartComponent | undefined;
  ComposerInput: ComponentType;
  ComposerExtra?: ComponentType | undefined;
  ComposerArea?: ComponentType | undefined;
};

const messageGroupBy = groupPartByType({
  reasoning: ["group-chainOfThought", "group-reasoning"],
  "tool-call": ["group-chainOfThought", "group-tool"],
  "standalone-tool-call": [],
});

export type ThreadProps = {
  components: ThreadComponents;
  labels: ThreadLabels;
};

const ThreadComponentsContext = createContext<ThreadProps | undefined>(
  undefined
);

const useThreadProps = () => {
  const props = useContext(ThreadComponentsContext);
  if (!props) {
    throw new Error("Thread parts render inside a Thread.");
  }
  return props;
};

const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  (!s.thread.isLoading || s.threads.isLoading);

// A switched thread that is still fetching its history: skeleton, not welcome.
const isHistoryLoadingView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  s.thread.isLoading &&
  !s.thread.isDisabled &&
  !s.threads.isLoading;

const ThreadHistorySkeleton: FC = () => {
  const { labels } = useThreadProps();
  return (
    <div
      data-slot="aui_thread-history-skeleton"
      role="status"
      className="animate-in fade-in fill-mode-both flex flex-col gap-y-6 [animation-delay:150ms] [animation-duration:200ms]"
    >
      <span className="sr-only">{labels.loading}</span>
      <Skeleton className="ml-auto h-9 w-2/5 rounded-xl motion-reduce:animate-none" />
      <div className="flex flex-col gap-y-2">
        <Skeleton className="h-4 w-11/12 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-3/5 motion-reduce:animate-none" />
      </div>
    </div>
  );
};

/**
 * A chat thread in a side panel: the messages, then a composer docked at the
 * bottom.
 *
 * @param props the component overrides and labels.
 * @returns the thread.
 */
export const Thread: FC<ThreadProps> = (props) => (
  <ThreadComponentsContext.Provider value={props}>
    <ThreadRoot />
  </ThreadComponentsContext.Provider>
);

const ThreadRoot: FC = () => {
  const { components } = useThreadProps();
  const { Welcome, Footer, ComposerArea = Composer } = components;

  return (
    <ThreadPrimitive.Root
      className="aui-root aui-thread-root @container flex min-h-0 flex-1 flex-col"
      style={{
        ["--composer-bg" as string]:
          "color-mix(in oklab, var(--color-muted) 30%, transparent)",
        ["--composer-radius" as string]: "1rem",
        ["--composer-padding" as string]: "8px",
      }}
    >
      <ThreadPrimitive.Viewport
        data-slot="aui_thread-viewport"
        className="relative flex flex-1 flex-col overflow-x-auto overflow-y-scroll overscroll-contain scroll-smooth"
      >
        <div className="flex w-full flex-1 flex-col px-4 pt-2">
          <AuiIf condition={isNewChatView}>{Welcome && <Welcome />}</AuiIf>
          <AuiIf condition={isHistoryLoadingView}>
            <ThreadHistorySkeleton />
          </AuiIf>

          <div
            data-slot="aui_message-group"
            className="mb-6 flex flex-col gap-y-6 empty:hidden"
          >
            <ThreadPrimitive.Messages>
              {() => <ThreadMessage />}
            </ThreadPrimitive.Messages>
          </div>
          {Footer && <Footer />}

          <ThreadPrimitive.ViewportFooter className="aui-thread-viewport-footer bg-background sticky bottom-0 mt-auto flex flex-col gap-4 overflow-visible pb-4">
            <ThreadScrollToBottom />
            <ComposerArea />
          </ThreadPrimitive.ViewportFooter>
        </div>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
};

const ThreadMessage: FC = () => {
  const role = useAuiState((s) => s.message.role);
  if (role === "user") {
    return <UserMessage />;
  }
  return <AssistantMessage />;
};

const ThreadScrollToBottom: FC = () => {
  const { labels } = useThreadProps();
  return (
    <ThreadPrimitive.ScrollToBottom asChild>
      <TooltipIconButton
        tooltip={labels.scrollToBottom}
        variant="outline"
        className="aui-thread-scroll-to-bottom dark:border-border dark:bg-background dark:hover:bg-accent absolute -top-12 z-10 size-8 self-center rounded-full disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
};

/** The thread's composer: the input, extra controls and send or stop. */
export const Composer: FC = () => {
  const { components } = useThreadProps();
  const { ComposerInput } = components;

  return (
    <ComposerPrimitive.Root className="aui-composer-root relative flex w-full flex-col">
      <div
        data-slot="aui_composer-shell"
        className="border-foreground/10 focus-within:border-foreground/25 flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) transition-[border-color]"
      >
        <div className="px-1.5 pt-1">
          <ComposerInput />
        </div>
        <ComposerAction />
      </div>
    </ComposerPrimitive.Root>
  );
};

const ComposerAction: FC = () => {
  const { components, labels } = useThreadProps();
  const { ComposerExtra } = components;

  return (
    <div className="aui-composer-action-wrapper relative flex items-end justify-between gap-2">
      <div className="aui-composer-action-start flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {ComposerExtra && <ComposerExtra />}
      </div>
      <AuiIf condition={(s) => !s.composer.canCancel}>
        <ComposerPrimitive.Send asChild>
          <TooltipIconButton
            tooltip={labels.send}
            side="bottom"
            type="button"
            variant="default"
            className="aui-composer-send size-7 shrink-0 rounded-full"
          >
            <ArrowUpIcon className="aui-composer-send-icon size-4" />
          </TooltipIconButton>
        </ComposerPrimitive.Send>
      </AuiIf>
      <AuiIf condition={(s) => s.composer.canCancel}>
        <ComposerPrimitive.Cancel asChild>
          <TooltipIconButton
            tooltip={labels.stop}
            side="bottom"
            type="button"
            variant="default"
            className="aui-composer-cancel size-7 shrink-0 rounded-full"
          >
            <StopIcon
              weight="fill"
              className="aui-composer-cancel-icon size-3.5"
            />
          </TooltipIconButton>
        </ComposerPrimitive.Cancel>
      </AuiIf>
    </div>
  );
};

const MessageError: FC = () => (
  <MessagePrimitive.Error>
    <ErrorPrimitive.Root className="aui-message-error-root border-destructive bg-destructive/10 text-destructive dark:bg-destructive/5 mt-2 flex items-center gap-2 rounded-md border p-3 text-sm">
      <WarningCircleIcon className="size-4 shrink-0" />
      <ErrorPrimitive.Message className="aui-message-error-message line-clamp-2 min-w-0 flex-1" />
    </ErrorPrimitive.Root>
  </MessagePrimitive.Error>
);

const AssistantMessage: FC = () => {
  const { components } = useThreadProps();
  const { ToolFallback: ToolFallbackComponent = ToolFallback } = components;

  return (
    <MessagePrimitive.Root
      data-slot="aui_assistant-message-root"
      data-role="assistant"
      className="fade-in slide-in-from-bottom-1 animate-in relative duration-150 motion-reduce:animate-none"
    >
      <div
        data-slot="aui_assistant-message-content"
        className="text-foreground leading-relaxed wrap-break-word"
      >
        <MessagePrimitive.GroupedParts groupBy={messageGroupBy}>
          {({ part, children }) => {
            switch (part.type) {
              case "group-chainOfThought":
                return <div data-slot="aui_chain-of-thought">{children}</div>;
              case "group-tool":
                return (
                  <DefaultToolGroup group={part}>{children}</DefaultToolGroup>
                );
              case "group-reasoning": {
                const running = part.status.type === "running";
                return (
                  <ReasoningRoot variant="ghost">
                    <ReasoningTrigger
                      active={running}
                      duration={reasoningDuration(part.timing)}
                    />
                    <ReasoningContent aria-busy={running}>
                      <ReasoningText>{children}</ReasoningText>
                    </ReasoningContent>
                  </ReasoningRoot>
                );
              }
              case "text":
                return <MarkdownText />;
              case "reasoning":
                return <Reasoning {...part} />;
              case "tool-call":
                return part.toolUI ?? <ToolFallbackComponent {...part} />;
              case "indicator":
                return (
                  <span
                    data-slot="aui_assistant-message-indicator"
                    className="animate-pulse font-sans motion-reduce:animate-none"
                    aria-hidden
                  >
                    {"●"}
                  </span>
                );
              default:
                return null;
            }
          }}
        </MessagePrimitive.GroupedParts>
        <MessageError />
      </div>

      <div
        data-slot="aui_assistant-message-footer"
        className="flex min-h-7.5 items-center pt-1.5"
      >
        <AssistantActionBar />
      </div>
    </MessagePrimitive.Root>
  );
};

const AssistantActionBar: FC = () => {
  const { labels } = useThreadProps();
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide="not-last"
      className="aui-assistant-action-bar-root text-muted-foreground animate-in fade-in -ms-1 flex gap-1 duration-200 motion-reduce:animate-none"
    >
      <ActionBarPrimitive.Copy asChild>
        <TooltipIconButton tooltip={labels.copy}>
          <AuiIf condition={(s) => s.message.isCopied}>
            <CheckIcon className="animate-in zoom-in-50 fade-in duration-200 ease-out motion-reduce:animate-none" />
          </AuiIf>
          <AuiIf condition={(s) => !s.message.isCopied}>
            <CopyIcon className="animate-in zoom-in-75 fade-in duration-150 motion-reduce:animate-none" />
          </AuiIf>
        </TooltipIconButton>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  );
};

const UserMessage: FC = () => {
  const { components } = useThreadProps();
  const { UserText } = components;

  return (
    <MessagePrimitive.Root
      data-slot="aui_user-message-root"
      className="fade-in slide-in-from-bottom-1 animate-in grid auto-rows-auto grid-cols-[minmax(72px,1fr)_auto] content-start duration-150 motion-reduce:animate-none [&:where(>*)]:col-start-2"
      data-role="user"
    >
      <div className="aui-user-message-content-wrapper relative col-start-2 min-w-0">
        <div
          className={cn(
            "aui-user-message-content bg-muted text-foreground rounded-(--composer-radius) px-4 py-2 whitespace-pre-wrap wrap-break-word empty:hidden"
          )}
        >
          <MessagePrimitive.Parts
            {...(UserText ? { components: { Text: UserText } } : {})}
          />
        </div>
      </div>
    </MessagePrimitive.Root>
  );
};
