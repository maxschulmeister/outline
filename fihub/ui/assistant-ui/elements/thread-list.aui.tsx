"use client";

import { Button } from "@fihub/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fihub/ui/components/dropdown-menu";
import { Input } from "@fihub/ui/components/input";
import { Skeleton } from "@fihub/ui/components/skeleton";
import { cn } from "cn";
import {
  AuiIf,
  ThreadListItemPrimitive,
  ThreadListPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import {
  CircleNotchIcon as Loader2Icon,
  DotsThreeIcon as MoreHorizontalIcon,
  PencilSimpleIcon as PencilIcon,
  PlusIcon,
  MagnifyingGlassIcon as SearchIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  createContext,
  forwardRef,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type FC,
} from "react";

// fihub: the registry thread list with translated labels, without archiving,
// and with a callback when a thread is chosen or a new one started.

/** The labels of the thread list, for translation. */
export type ThreadListLabels = {
  newThread: string;
  search: string;
  untitled: string;
  empty: string;
  loading: string;
  running: string;
  more: string;
  rename: string;
  delete: string;
  today: string;
  yesterday: string;
  earlier: string;
};

type ThreadListOptions = {
  labels: ThreadListLabels;
  /** Called when a thread is chosen or a new one is started. */
  onSelect?: () => void;
};

const ThreadListContext = createContext<ThreadListOptions | undefined>(
  undefined
);

const useThreadListOptions = () => {
  const options = useContext(ThreadListContext);
  if (!options) {
    throw new Error("Thread list parts render inside a ThreadList.");
  }
  return options;
};

/**
 * Searchable list of threads grouped by date. Item text lines up with the
 * list's edge, and item backgrounds reach past it.
 *
 * @param props the labels and the selection callback.
 * @returns the thread list.
 */
export const ThreadList: FC<ThreadListOptions> = (options) => {
  const [search, setSearch] = useState("");
  const hasThreads = useAuiState((s) => s.threads.threadIds.length > 0);

  return (
    <ThreadListContext.Provider value={options}>
      <ThreadListRoot>
        {hasThreads && (
          <ThreadListSearch value={search} onValueChange={setSearch} />
        )}
        <ThreadListItems
          className="-mx-2.5"
          searchQuery={hasThreads ? search : ""}
        />
      </ThreadListRoot>
    </ThreadListContext.Provider>
  );
};

export const ThreadListSearch = forwardRef<
  HTMLInputElement,
  Omit<ComponentPropsWithoutRef<typeof Input>, "value" | "onChange"> & {
    value: string;
    onValueChange: (value: string) => void;
  }
>(({ className, value, onValueChange, ...props }, ref) => {
  const { labels } = useThreadListOptions();
  return (
    <div data-slot="aui_thread-list-search" className="relative pb-1">
      <SearchIcon
        data-slot="aui_thread-list-search-icon"
        className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
      />
      <Input
        ref={ref}
        type="search"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        aria-label={labels.search}
        placeholder={labels.search}
        className={cn("h-8 ps-8 text-sm", className)}
        {...props}
      />
    </div>
  );
});

ThreadListSearch.displayName = "ThreadListSearch";

export const ThreadListRoot: FC<
  ComponentPropsWithoutRef<typeof ThreadListPrimitive.Root>
> = ({ className, ...props }) => (
  <ThreadListPrimitive.Root
    data-slot="aui_thread-list-root"
    className={cn("flex flex-col gap-0.5", className)}
    {...props}
  />
);

export const ThreadListItems: FC<
  ComponentPropsWithoutRef<"div"> & { searchQuery?: string }
> = ({ className, searchQuery = "", ...props }) => (
  <div
    data-slot="aui_thread-list-items"
    className={cn("flex flex-col gap-0.5 empty:hidden", className)}
    {...props}
  >
    <AuiIf condition={(s) => s.threads.isLoading}>
      <ThreadListSkeleton />
    </AuiIf>
    <AuiIf condition={(s) => !s.threads.isLoading}>
      <ThreadListItemGroups searchQuery={searchQuery} />
    </AuiIf>
  </div>
);

const dateGroupLabel = (
  labels: ThreadListLabels,
  date: Date | undefined,
  startOfToday: number,
  startOfYesterday: number
): string => {
  if (!date || date.getTime() >= startOfToday) {
    return labels.today;
  }
  if (date.getTime() >= startOfYesterday) {
    return labels.yesterday;
  }
  return labels.earlier;
};

const startOfLocalDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const subscribeToNextDay = (onDayChange: () => void) => {
  let timeout: number;
  const scheduleNextDay = () => {
    const now = new Date();
    const startOfTomorrow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1
    ).getTime();
    timeout = window.setTimeout(() => {
      onDayChange();
      scheduleNextDay();
    }, startOfTomorrow - now.getTime());
  };
  scheduleNextDay();
  return () => window.clearTimeout(timeout);
};

const getStartOfToday = () => startOfLocalDay(new Date());

// A server render and hydration see no day start, so a prerender never reads
// the clock; a client-only mount groups on its first render.
const getServerStartOfToday = () => undefined;

const useStartOfToday = () =>
  useSyncExternalStore<number | undefined>(
    subscribeToNextDay,
    getStartOfToday,
    getServerStartOfToday
  );

export type ThreadListGroup = { label: string; indices: number[] };

/**
 * Filters the thread list by title and buckets the matches by last activity
 * (Today, Yesterday, Earlier). `groups` is null when no thread carries a date
 * or while the local day start is unknown during server render and hydration,
 * in which case `filteredIndices` keeps the runtime order.
 */
export const useThreadListGroups = (searchQuery = "") => {
  const { labels } = useThreadListOptions();
  const threadIds = useAuiState((s) => s.threads.threadIds);
  const threadItems = useAuiState((s) => s.threads.threadItems);

  const query = searchQuery.trim().toLowerCase();
  const startOfToday = useStartOfToday();

  return useMemo(() => {
    const itemsById = new Map(threadItems.map((item) => [item.id, item]));
    const dates = threadIds.map((id) => itemsById.get(id)?.lastMessageAt);
    const filteredIndices = threadIds
      .map((id, index) => ({ id, index }))
      .filter(
        ({ id }) =>
          !query ||
          (itemsById.get(id)?.title || labels.untitled)
            .toLowerCase()
            .includes(query)
      )
      .map(({ index }) => index);
    if (
      startOfToday === undefined ||
      !filteredIndices.some((index) => dates[index])
    ) {
      return { threadIds, filteredIndices, groups: null };
    }

    const yesterday = new Date(startOfToday);
    yesterday.setDate(yesterday.getDate() - 1);
    const startOfYesterday = yesterday.getTime();
    const time = (index: number) =>
      dates[index]?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const sorted = [...filteredIndices].sort((a, b) => time(b) - time(a));

    const result: ThreadListGroup[] = [];
    for (const index of sorted) {
      const label = dateGroupLabel(
        labels,
        dates[index],
        startOfToday,
        startOfYesterday
      );
      const lastGroup = result[result.length - 1];
      if (lastGroup?.label === label) {
        lastGroup.indices.push(index);
      } else {
        result.push({ label, indices: [index] });
      }
    }
    return { threadIds, filteredIndices, groups: result };
  }, [threadIds, threadItems, query, startOfToday, labels]);
};

const ThreadListItemGroups: FC<{ searchQuery?: string }> = ({
  searchQuery = "",
}) => {
  const { labels } = useThreadListOptions();
  const { threadIds, filteredIndices, groups } =
    useThreadListGroups(searchQuery);
  const query = searchQuery.trim();

  if (query && filteredIndices.length === 0) {
    return (
      <div
        data-slot="aui_thread-list-empty"
        className="text-muted-foreground px-2.5 py-4 text-sm"
      >
        {labels.empty}
      </div>
    );
  }

  if (!groups) {
    return filteredIndices.map((index) => (
      <ThreadListPrimitive.ItemByIndex
        key={threadIds[index]}
        index={index}
        components={{ ThreadListItem }}
      />
    ));
  }

  return groups.map((group) => (
    <Fragment key={group.label}>
      <div
        data-slot="aui_thread-list-group-label"
        className="text-muted-foreground px-2.5 pt-3 pb-1 text-xs font-medium"
      >
        {group.label}
      </div>
      {group.indices.map((index) => (
        <ThreadListPrimitive.ItemByIndex
          key={threadIds[index]}
          index={index}
          components={{ ThreadListItem }}
        />
      ))}
    </Fragment>
  ));
};

export const ThreadListNew = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<typeof Button> & { labelClassName?: string }
>(({ className, labelClassName, children, ...props }, ref) => {
  const { labels } = useThreadListOptions();
  return (
    <ThreadListPrimitive.New asChild>
      <Button
        ref={ref}
        variant="ghost"
        data-slot="aui_thread-list-new"
        className={cn(
          "hover:bg-muted data-active:bg-muted h-8 justify-start gap-2 rounded-md px-2.5 text-sm font-normal",
          className
        )}
        {...props}
      >
        {children ?? (
          <>
            <PlusIcon
              data-slot="aui_thread-list-new-icon"
              className="size-4 shrink-0"
            />
            <span
              data-slot="aui_thread-list-new-label"
              className={cn("whitespace-nowrap", labelClassName)}
            >
              {labels.newThread}
            </span>
          </>
        )}
      </Button>
    </ThreadListPrimitive.New>
  );
});

ThreadListNew.displayName = "ThreadListNew";

const ThreadListSkeleton: FC = () => {
  const { labels } = useThreadListOptions();
  return (
    <div
      role="status"
      aria-label={labels.loading}
      className="flex flex-col gap-0.5"
    >
      {Array.from({ length: 5 }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          data-slot="aui_thread-list-skeleton-wrapper"
          className="flex h-8 items-center px-2.5"
        >
          <Skeleton
            data-slot="aui_thread-list-skeleton"
            className="h-3.5 w-full motion-reduce:animate-none"
          />
        </div>
      ))}
    </div>
  );
};

export const ThreadListItem: FC = () => {
  const { labels, onSelect } = useThreadListOptions();
  const isRunning = useAuiState((s) => s.threadListItem.isRunning);
  const [isRenaming, setIsRenaming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    if (isRenaming || !restoreFocusRef.current) {
      return;
    }
    restoreFocusRef.current = false;
    triggerRef.current?.focus();
  }, [isRenaming]);

  return (
    <ThreadListItemPrimitive.Root
      data-slot="aui_thread-list-item"
      className="group hover:bg-muted focus-visible:bg-muted data-active:bg-muted has-focus-visible:bg-muted has-data-[state=open]:bg-muted relative flex h-8 items-center rounded-md transition-colors focus-visible:outline-none"
    >
      {isRenaming ? (
        <ThreadListItemRename
          onDone={(restoreFocus) => {
            restoreFocusRef.current = restoreFocus;
            setIsRenaming(false);
          }}
        />
      ) : (
        <ThreadListItemPrimitive.Trigger
          ref={triggerRef}
          onClick={onSelect}
          data-slot="aui_thread-list-item-trigger"
          className="focus-visible:ring-ring/50 flex h-full min-w-0 flex-1 items-center rounded-md px-2.5 text-start text-sm outline-none group-hover:pe-9 group-has-focus-visible:pe-9 group-has-data-[state=open]:pe-9 group-data-active:pe-9 focus-visible:ring-1"
        >
          {isRunning && (
            <Loader2Icon
              aria-hidden
              data-slot="aui_thread-list-item-running"
              className="text-muted-foreground me-1.5 size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
            />
          )}
          <span
            data-slot="aui_thread-list-item-title"
            className="min-w-0 flex-1 truncate"
          >
            <ThreadListItemPrimitive.Title fallback={labels.untitled} />
          </span>
          {isRunning && <span className="sr-only">{labels.running}</span>}
        </ThreadListItemPrimitive.Trigger>
      )}
      <ThreadListItemMore onRename={() => setIsRenaming(true)} />
    </ThreadListItemPrimitive.Root>
  );
};

const ThreadListItemRename: FC<{
  onDone: (restoreFocus: boolean) => void;
}> = ({ onDone }) => {
  const { labels } = useThreadListOptions();
  const aui = useAui();
  const title = useAuiState((s) => s.threadListItem.title) ?? "";
  const [value, setValue] = useState(title);
  const settledRef = useRef(false);
  const selectedRef = useRef(false);

  // Handlers read the input from their event because React 18 drops a `ref` passed to the function component `Input`.
  const commit = (input: HTMLInputElement | null) => {
    if (settledRef.current) {
      return;
    }
    settledRef.current = true;

    const next = value.trim();
    if (!next || next === title) {
      onDone(input !== null);
      return;
    }

    // Deferred so a synchronous throw lands on the rejection path too.
    Promise.resolve()
      .then(() => aui.threadListItem.rename(next))
      .then(
        () => {
          onDone(input?.matches(":focus") === true);
        },
        () => {
          settledRef.current = false;
        }
      );
  };

  const cancel = () => {
    if (settledRef.current) {
      return;
    }
    settledRef.current = true;
    onDone(true);
  };

  return (
    <Input
      autoFocus
      data-slot="aui_thread-list-item-rename"
      aria-label={labels.rename}
      value={value}
      className="h-7 min-w-0 flex-1 ps-2.5 pe-9 text-sm"
      onChange={(event) => setValue(event.target.value)}
      onFocus={(event) => {
        if (selectedRef.current) {
          return;
        }
        selectedRef.current = true;
        event.currentTarget.select();
      }}
      onBlur={() => commit(null)}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229
        ) {
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commit(event.currentTarget);
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      }}
    />
  );
};

// fihub: the item menu on the UI SDK dropdown menu. assistant-ui's own
// ThreadListItemMore primitive is built on Radix.
const ThreadListItemMore: FC<{ onRename: () => void }> = ({ onRename }) => {
  const { labels } = useThreadListOptions();
  const aui = useAui();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            data-slot="aui_thread-list-item-more"
            className="aria-expanded:bg-accent absolute end-1.5 top-1/2 size-6 -translate-y-1/2 p-0 opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 group-data-active:opacity-100 aria-expanded:opacity-100"
          />
        }
      >
        <MoreHorizontalIcon className="size-3.5" />
        <span className="sr-only">{labels.more}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={6}>
        <DropdownMenuItem onSelect={onRename}>
          <PencilIcon />
          {labels.rename}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => aui.threadListItem.delete()}
        >
          <TrashIcon />
          {labels.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
