import { Provider } from "mobx-react";
import { TextSelection, type EditorState } from "prosemirror-state";
import { act, Activity, Suspense, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { ThemeProvider } from "styled-components";
import { light } from "@shared/styles/theme";
import { createEditorState, parser, serializer } from "@shared/test/editor";
import { AgentPanel } from "plugins/agents/client/AgentPanel";
import {
  AgentClientContext,
  createAgentClient,
  type AgentClient,
} from "plugins/agents/client/piClient";
import "plugins/agents/client";
import { readSelection } from "plugins/agents/client/editorContext";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from "lexical";
import { selectionsForModel } from "plugins/agents/shared/selectionBadges";
import {
  DocumentContextProvider,
  useDocumentContext,
} from "~/components/DocumentContext";
import type { Editor } from "~/editor";
import SettingsRoutes from "~/routes/settings";
import { ActionContextProvider } from "~/hooks/useActionContext";
import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import { Hook, PluginManager } from "~/utils/PluginManager";

const policy = vi.hoisted(() => ({ update: false }));
vi.mock("~/hooks/usePolicy", () => ({ default: () => policy }));
vi.mock("~/hooks/useCurrentTeam", () => ({
  default: () => ({ getPreference: () => true }),
}));
vi.mock("~/hooks/useCurrentUser", () => ({ default: () => ({}) }));
vi.mock("./components/SidebarLayout", () => ({
  default: ({
    title,
    children,
  }: React.PropsWithChildren<{ title: React.ReactNode }>) => (
    <>
      {title}
      {children}
    </>
  ),
}));
vi.mock("~/components/Scene", () => ({
  default: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("~/hooks/useMobile", () => ({ default: () => false }));

const settings = {
  enabled: true,
  canConnectChatGPT: true,
  connected: ["anthropic"],
  provider: "anthropic",
  model: "claude-sonnet-4-6",
};
const chat = {
  id: "chat",
  documentId: "doc",
  title: "Edit",
  messages: [
    { role: "user", content: "Edit", timestamp: 1 },
    {
      role: "assistant",
      content: [{ type: "text", text: "![image](https://example.com/image)" }],
      stopReason: "stop",
      timestamp: 2,
    },
  ],
  patch: { findText: "First\n  line", text: "New line" },
};

const markdown = "# Intro\n\nFirst paragraph.\n\nSecond paragraph.";

/** Selects the first occurrence of a text, or places the cursor after it. */
function stateWith(text: string, cursor = false): EditorState {
  const state = createEditorState(parser.parse(markdown));
  let from = 0;
  state.doc.descendants((node, pos) => {
    const index = node.isText ? (node.text ?? "").indexOf(text) : -1;
    if (!from && index >= 0) {
      from = pos + index;
    }
  });
  const to = from + text.length;
  return state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, cursor ? to : from, to)
    )
  );
}

/** A stand-in for the editor, with the parts that agent context reads. */
function fakeEditor(state: EditorState, focused = true) {
  const view = { state, hasFocus: () => focused };
  const editor = {
    props: { id: "doc" },
    view,
    serializer,
    getHeadings: () => [],
    getTasks: () => [],
  };
  return {
    editor: editor as unknown as Editor,
    update: (next: EditorState, hasFocus: boolean) => {
      view.state = next;
      focused = hasFocus;
    },
  };
}

let documentContext: ReturnType<typeof useDocumentContext> | undefined;

function CaptureDocumentContext() {
  const context = useDocumentContext();
  useEffect(() => {
    documentContext = context;
  }, [context]);
  return null;
}

describe("readSelection", () => {
  it("reads the selected Markdown, and nothing for a cursor", () => {
    expect(
      readSelection(fakeEditor(stateWith("Second paragraph.")).editor)
    ).toBe("Second paragraph.");
    expect(
      readSelection(fakeEditor(stateWith("First", true)).editor)
    ).toBeUndefined();
  });
});

/** The Lexical editor of the agent composer. */
function composerEditor(container: HTMLElement): LexicalEditor {
  const root = container.querySelector('[contenteditable="true"]');
  const editor: unknown = root && Reflect.get(root, "__lexicalEditor");
  assert(editor && typeof editor === "object" && "update" in editor);
  return editor as LexicalEditor;
}

/** An assistant message as the server streams and stores it. */
function assistant(text: string) {
  return {
    role: "assistant" as const,
    content: [{ type: "text" as const, text }],
    api: "anthropic-messages",
    provider: "anthropic",
    model: "claude-sonnet-4-6",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop" as const,
    timestamp: 3,
  };
}

/** A line of the agents.send stream. */
const line = (data: unknown) => `${JSON.stringify(data)}\n`;

describe("Agents", () => {
  const doc = stores.documents.add({ id: "doc" });
  let root: Root;
  let container: HTMLDivElement;
  let agentClient: AgentClient;

  /**
   * Answers the agents API like the server: new chats are empty, saved ones
   * come from `chats`, and other calls return the settings.
   */
  const api = (
    chats: Record<string, unknown> = {},
    answers: Record<string, () => unknown> = {}
  ) =>
    vi.mocked(client.post).mockImplementation(async (path, body) => {
      const answer = answers[path];
      if (answer) {
        return answer();
      }
      const id =
        body &&
        typeof body === "object" &&
        "id" in body &&
        typeof body.id === "string"
          ? body.id
          : "";
      switch (path) {
        case "/agents.list":
          return {
            data: Object.values(chats).map((saved) => {
              assert(saved && typeof saved === "object" && "id" in saved);
              return { id: saved.id, title: chat.title };
            }),
          };
        case "/agents.create":
          return {
            data: { id: "new", documentId: doc.id, title: "", messages: [] },
          };
        case "/agents.info":
          return {
            data: chats[id] ?? {
              id,
              documentId: doc.id,
              title: "",
              messages: [],
            },
          };
        case "/agents.delete":
          return { success: true };
        default:
          return { data: settings };
      }
    });

  beforeAll(() => {
    // jsdom does not lay out text, which Lexical measures to scroll to the caret.
    if (!("getBoundingClientRect" in Range.prototype)) {
      Object.assign(Range.prototype, {
        getBoundingClientRect: () => new DOMRect(),
        getClientRects: () => [],
      });
    }
  });

  beforeEach(() => {
    // jsdom does not scroll; menus scroll their highlighted item into view.
    if (!("scrollIntoView" in Element.prototype)) {
      Object.assign(Element.prototype, { scrollIntoView: () => {} });
    }
  });

  beforeEach(() => {
    vi.spyOn(stores.integrations.fetchAll, "ifNeeded").mockResolvedValue(
      undefined
    );
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // Reduced motion turns off the streaming text animation of replies.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
    );
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    agentClient = createAgentClient();
    api();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  const render = async (
    mode: "visible" | "hidden" = "visible",
    account = false
  ) => {
    await act(async () => {
      root.render(
        <Provider rootStore={stores}>
          <MemoryRouter initialEntries={["/settings/ai"]}>
            <ActionContextProvider>
              <ThemeProvider theme={light}>
                <DocumentContextProvider>
                  <CaptureDocumentContext />
                  <Activity mode={mode}>
                    {account ? (
                      <Suspense>
                        <SettingsRoutes />
                      </Suspense>
                    ) : (
                      <AgentClientContext.Provider value={agentClient}>
                        <AgentPanel document={doc} />
                      </AgentClientContext.Provider>
                    )}
                  </Activity>
                </DocumentContextProvider>
              </ThemeProvider>
            </ActionContextProvider>
          </MemoryRouter>
        </Provider>
      );
    });
    if (account) {
      await act(() => vi.dynamicImportSettled());
      await act(() => vi.dynamicImportSettled());
    }
  };

  const getButton = (name: string) => {
    const button = [...container.querySelectorAll("button")].find(
      (element) =>
        (element.getAttribute("aria-label") || element.textContent) === name
    );
    if (!button) {
      throw new Error(`Missing button: ${name}`);
    }
    return button;
  };

  const click = (name: string) =>
    act(async () => {
      const button = getButton(name);
      expect(button.disabled).toBe(false);
      button.click();
    });

  /** Replaces the message with a text. */
  const type = (value: string) =>
    act(() => {
      composerEditor(container).update(
        () => {
          const paragraph = $createParagraphNode();
          paragraph.append($createTextNode(value));
          $getRoot().clear().append(paragraph);
          paragraph.selectEnd();
        },
        { discrete: true }
      );
    });

  /** Types at the end of the message. */
  const append = (value: string) =>
    act(() => {
      composerEditor(container).update(
        () => {
          $getRoot().selectEnd().insertText(value);
        },
        { discrete: true }
      );
    });

  /** The plain text of the message. */
  const draft = () =>
    composerEditor(container)
      .getEditorState()
      .read(() => $getRoot().getTextContent());

  /** Lets the runtime show streamed messages, which it batches per frame. */
  const nextFrame = () =>
    act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    );

  /** Opens a chat from the history view. */
  const openChat = async (title: string) => {
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>("button[aria-pressed]")
        ?.click();
    });
    await click(title);
  };

  const badges = () =>
    [...container.querySelectorAll(".selection-badge")].map(
      (badge) => badge.textContent
    );

  it("keeps drafts and running replies across panel switches and requires explicit approval of the exact edit", async () => {
    document.cookie = "csrfToken=token";
    const stream = new TransformStream();
    const writer = stream.writable.getWriter();
    const fetch = vi
      .fn()
      .mockImplementation(async (url: string) =>
        url === "/api/agents.send"
          ? new Response(stream.readable)
          : new Response("{}")
      );
    vi.stubGlobal("fetch", fetch);
    await render();
    type("Edit");
    await render("hidden");
    await render();
    expect(draft()).toBe("Edit");
    await click("Send");
    expect(client.post).toHaveBeenCalledWith("/agents.create", {
      documentId: doc.id,
    });
    expect(fetch).toHaveBeenCalledWith(
      "/api/agents.send",
      expect.objectContaining({
        credentials: "same-origin",
        body: expect.any(String),
      })
    );
    const request = fetch.mock.calls.find(
      ([url]) => url === "/api/agents.send"
    )?.[1];
    expect(new Headers(request.headers).get("x-csrf-token")).toBe("token");
    expect(JSON.parse(request.body)).toEqual({
      documentId: doc.id,
      id: "new",
      prompt: "Edit",
      provider: settings.provider,
      model: settings.model,
      messageCount: 0,
      suggest: true,
    });
    expect(container.textContent).toContain("Edit");
    const bytes = new TextEncoder().encode(
      line({ event: { type: "message_update", message: assistant("Café") } })
    );
    await act(async () => {
      await writer.write(bytes.slice(0, -4));
      await writer.write(bytes.slice(-4));
    });
    await nextFrame();
    expect(container.textContent).toContain("Café");
    type("Next question");
    await render("hidden");
    expect(request.signal.aborted).toBe(false);
    // The server saves the chat before it sends it.
    const saved = { ...chat, id: "new" };
    api({ new: saved });
    await act(async () => {
      await writer.write(new TextEncoder().encode(line({ chat: saved })));
      await writer.close();
    });
    await render();
    expect(draft()).toBe("Next question");
    // Replies are markdown, and remote images wait for a click to load.
    expect(container.textContent).not.toContain("![image]");
    expect(container.textContent).toContain("Load from example.com");
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain(chat.patch.findText);
    expect(container.textContent).toContain(chat.patch.text);
    expect(client.post).not.toHaveBeenCalledWith(
      "/agents.apply",
      expect.anything()
    );
    api(
      { new: saved },
      { "/agents.apply": () => ({ data: { ...saved, patch: undefined } }) }
    );
    await click("Apply edit");
    expect(client.post).toHaveBeenCalledWith("/agents.apply", {
      id: "new",
      messageCount: 2,
    });
    expect(container.textContent).not.toContain(chat.patch.findText);
  });

  it("shows the agent's reasoning and tool calls as they stream and once saved", async () => {
    const stream = new TransformStream();
    const writer = stream.writable.getWriter();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(stream.readable))
    );
    await render();
    type("Add a summary");
    await click("Send");
    const working = {
      ...assistant(""),
      content: [
        { type: "thinking" as const, thinking: "Reading the intro" },
        {
          type: "toolCall" as const,
          id: "call",
          name: "edit_document",
          arguments: { mode: "append", text: "Summary." },
        },
      ],
      stopReason: "toolUse" as const,
    };
    const send = (data: unknown) =>
      act(async () => {
        await writer.write(new TextEncoder().encode(line(data)));
      });
    await send({ event: { type: "message_update", message: working } });
    await send({
      event: {
        type: "tool_execution_start",
        toolCallId: "call",
        toolName: "edit_document",
        args: working.content[1].arguments,
      },
    });
    await nextFrame();
    expect(container.textContent).toContain("Reasoning");
    expect(container.textContent).toContain("1 tool call");

    const result = {
      role: "toolResult" as const,
      toolCallId: "call",
      toolName: "edit_document",
      content: [
        { type: "text" as const, text: "Applied edit to the document." },
      ],
      isError: false,
      timestamp: 3,
    };
    const saved = {
      ...chat,
      id: "new",
      patch: undefined,
      canUndo: true,
      messages: [
        { role: "user", content: "Add a summary", timestamp: 1 },
        working,
        result,
        assistant("Added a summary."),
      ],
    };
    api({ new: saved });
    await send({ chat: saved });
    await writer.close();
    await nextFrame();
    expect(container.textContent).toContain("Added a summary.");
    await click("1 tool call");
    expect(container.textContent).toContain("edit_document");
    expect(container.textContent).toContain("Used tool");
    expect(getButton("Undo").disabled).toBe(false);
  });

  it("restores the prompt on cancellation and reports stream errors without saving a partial reply", async () => {
    let sendCount = 0;
    const fetch = vi
      .fn<typeof window.fetch>()
      .mockImplementation((url, init) => {
        if (url !== "/api/agents.send") {
          return Promise.resolve(new Response("{}"));
        }
        sendCount++;
        if (sendCount === 1) {
          return new Promise((_resolve, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(new Error("Aborted"))
            )
          );
        }
        return Promise.resolve(
          new Response(
            line({
              event: { type: "message_update", message: assistant("Partial") },
            }) + line({ error: "Provider failed" })
          )
        );
      });
    vi.stubGlobal("fetch", fetch);
    await render();
    type("Question");
    await click("Send");
    await click("Stop");
    const sendCall = fetch.mock.calls.find(
      ([url]) => url === "/api/agents.send"
    );
    expect(sendCall?.[1]?.signal?.aborted).toBe(true);
    expect(draft()).toBe("Question");
    await click("Send");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Provider failed"
    );
    expect(container.textContent).not.toContain("Partial");
    expect(draft()).toBe("Question");
  });

  it("keeps the last edit's undo and review when the next prompt is stopped", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof window.fetch>().mockImplementation((_url, init) => {
        // The server accepts the prompt and streams until the request stops.
        const stream = new TransformStream();
        init?.signal?.addEventListener("abort", () => {
          void stream.writable.abort(new Error("Aborted"));
        });
        return Promise.resolve(new Response(stream.readable));
      })
    );
    api({ [chat.id]: { ...chat, canUndo: true } });
    await render();
    await openChat(chat.title);
    expect(getButton("Undo").disabled).toBe(false);
    type("More");
    await click("Send");
    await click("Stop");
    await nextFrame();
    expect(draft()).toBe("More");
    expect(getButton("Undo").disabled).toBe(false);
    expect(container.textContent).toContain(chat.patch.findText);
  });

  it("loads the settings once when the panel opens, also across the chat list", async () => {
    await render();
    await openChat("New chat");
    const settingsCalls = () =>
      vi
        .mocked(client.post)
        .mock.calls.filter(([path]) => path === "/agents.settings");
    expect(settingsCalls()).toHaveLength(1);
  });

  it("recovers from a failed settings request without reopening the panel", async () => {
    let failures = 1;
    api(
      { [chat.id]: chat },
      {
        "/agents.settings": () => {
          if (failures-- > 0) {
            throw new Error("Offline");
          }
          return { data: settings };
        },
      }
    );
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Offline"
    );
    await openChat(chat.title);
    expect(container.textContent).toContain(chat.patch.findText);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("resumes a saved chat from the history, sends its version, and deletes it", async () => {
    const fetch = vi
      .fn<typeof window.fetch>()
      .mockResolvedValue(
        Response.json({ message: "Start a new chat." }, { status: 400 })
      );
    vi.stubGlobal("fetch", fetch);
    api({ [chat.id]: chat });
    await render();
    await openChat(chat.title);
    expect(client.post).toHaveBeenCalledWith("/agents.list", {
      documentId: doc.id,
    });
    expect(client.post).toHaveBeenCalledWith("/agents.info", { id: chat.id });
    expect(container.textContent).toContain(chat.patch.findText);
    type("Continue");
    await click("Send");
    const body = fetch.mock.calls[0][1]?.body;
    assert(typeof body === "string");
    expect(JSON.parse(body)).toEqual({
      documentId: doc.id,
      id: chat.id,
      messageCount: 2,
      provider: settings.provider,
      prompt: "Continue",
      model: settings.model,
      suggest: true,
    });
    expect(container.textContent).toContain("Start a new chat.");

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>("button[aria-pressed]")
        ?.click();
    });
    await click("More options");
    const remove = [
      ...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
    ].find((item) => item.textContent === "Delete");
    assert(remove);
    await act(async () => remove.click());
    expect(client.post).toHaveBeenCalledWith("/agents.delete", { id: chat.id });
  });

  const sendBodies = () => {
    const fetch = vi
      .fn<typeof window.fetch>()
      .mockImplementation(async () =>
        Response.json({ chat: { ...chat, patch: undefined } })
      );
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await fetch(url, init);
      return new Response(`${JSON.stringify(await response.json())}\n`);
    });
    return () =>
      fetch.mock.calls.map(([, init]) => {
        assert(typeof init?.body === "string");
        return JSON.parse(init.body);
      });
  };

  it("adds the same badge from the toolbar, and a long selection as quote lines", async () => {
    const bodies = sendBodies();
    await render();
    const action = PluginManager.getHooks(Hook.SelectionAction).find(
      ({ id }) => id === "agents"
    );
    assert(action);
    await act(async () => {
      action.value.onSelect(fakeEditor(stateWith("First paragraph.")).editor);
    });
    expect(stores.ui.getRightSidebar("primary")).toBe("plugin:agents");
    expect(badges()).toEqual(["First paragraph."]);
    append("Too long.");
    const long = "Long ".repeat(200).trim();
    await act(async () => {
      action.value.onSelect({
        props: { id: "doc" },
        view: { state: stateWith("Second paragraph.") },
        serializer: { serialize: () => long },
      } as unknown as Editor);
    });
    append("Shorten it.");
    await click("Send");
    expect(selectionsForModel(bodies()[0].prompt)).toBe(
      `> First paragraph.\n\nToo long.\n> ${long}\n\nShorten it.`
    );
  });

  it("follows the editor selection with a badge at the caret, as in FigPal", async () => {
    const bodies = sendBodies();
    const { editor, update } = fakeEditor(stateWith("First paragraph."));
    await render();
    // Selecting in the document moves the DOM selection out of the composer.
    const page = container.appendChild(document.createElement("p"));
    page.textContent = markdown;
    const select = (state: EditorState, focused = true) =>
      act(async () => {
        update(state, focused);
        window.getSelection()?.selectAllChildren(page);
        document.dispatchEvent(new Event("selectionchange"));
      });
    await act(async () => {
      documentContext?.setEditor(editor);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(badges()).toEqual(["First paragraph."]);

    // Until the user types, the next selection replaces the badge.
    await select(stateWith("Second paragraph."));
    expect(badges()).toEqual(["Second paragraph."]);
    append("Too long.");
    await select(stateWith("First paragraph."));
    expect(badges()).toEqual(["Second paragraph.", "First paragraph."]);

    // A cursor removes the badge it would replace, and the composer's own
    // focus leaves the badges alone.
    await select(stateWith("First", true));
    expect(badges()).toEqual(["Second paragraph."]);
    await select(stateWith("First paragraph."), false);
    expect(badges()).toEqual(["Second paragraph."]);

    await select(stateWith("First paragraph."));
    append("Typo");
    await click("Send");
    expect(selectionsForModel(bodies()[0].prompt)).toBe(
      "> Second paragraph.\n\nToo long.\n> First paragraph.\n\nTypo"
    );
  });

  it("shows quotes in messages and undoes the agent’s last edit", async () => {
    const quotedChat = {
      ...chat,
      patch: undefined,
      canUndo: true,
      messages: [
        {
          role: "user",
          content: `:selection{label="Quoted passage." name=${JSON.stringify(
            JSON.stringify({ quote: "Quoted passage." })
          )}} Feedback`,
          timestamp: 1,
        },
        chat.messages[1],
      ],
    };
    api(
      { [chat.id]: quotedChat },
      { "/agents.undo": () => ({ data: { ...quotedChat, canUndo: false } }) }
    );
    await render();
    await openChat(chat.title);
    expect(
      container.querySelector('[title="Quoted passage."]')?.textContent
    ).toBe("Quoted passage.");
    expect(container.textContent).toContain("Feedback");
    await click("Undo");
    expect(client.post).toHaveBeenCalledWith("/agents.undo", {
      id: chat.id,
      messageCount: 2,
    });
    expect(() => getButton("Undo")).toThrow();
  });

  it.each([false, true])(
    "shows personal providers in AI and restricts workspace controls (admin: %s)",
    async (admin) => {
      policy.update = admin;
      await render("visible", true);
      expect(container.textContent).toContain("Anthropic");
      expect(container.textContent?.includes("MCP server")).toBe(admin);
      expect(container.textContent?.includes("AI answers")).toBe(admin);
    }
  );

  it("offers ChatGPT separately from API keys and reports a failed authorization start", async () => {
    await render("visible", true);
    vi.mocked(client.post).mockRejectedValueOnce(new Error("Cannot connect"));
    await click("Continue with ChatGPT");
    expect(client.post).toHaveBeenLastCalledWith("/agents.connect", {});
    expect(container.textContent).toContain("Cannot connect");
  });

  it("offers Claude, ChatGPT, and Antigravity login in AI settings", async () => {
    const localSettings = {
      ...settings,
      canConnectClaude: true,
      canConnectAntigravity: true,
    };
    vi.mocked(client.post).mockImplementation(async (path) => {
      if (path === "/agents.connect") {
        return {
          data: {
            url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test",
            pending: true,
          },
        };
      }
      return { data: localSettings };
    });
    const open = vi.fn();
    vi.stubGlobal("open", open);

    await render("visible", true);
    expect(getButton("Continue with Claude")).toBeTruthy();
    expect(getButton("Continue with ChatGPT")).toBeTruthy();
    expect(getButton("Continue with Google")).toBeTruthy();

    await click("Continue with Google");
    expect(client.post).toHaveBeenCalledWith("/agents.connect", {
      provider: "antigravity",
    });
    expect(open).toHaveBeenCalledWith(
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=test",
      "_blank",
      "noopener,noreferrer"
    );
    expect(container.textContent).toContain("Waiting for Google sign-in…");
    expect(container.textContent).toContain("Open Google sign-in");
  });

  it("installs npm/git Pi extensions, uploads files, removes extensions, and completes VPS manual OAuth", async () => {
    let currentSettings: {
      enabled: boolean;
      canConnectChatGPT: boolean;
      canConnectClaude: boolean;
      connected: string[];
      provider: string;
      model: string;
      canConfigureExtensions: boolean;
      extensions: {
        id: string;
        kind: "file" | "npm" | "git";
        name: string;
        source: string;
      }[];
      canConnectAntigravity?: boolean;
      claude?: { models: { value: string; label: string }[] };
    } = {
      ...settings,
      canConnectClaude: true,
      canConfigureExtensions: true,
      extensions: [],
    };
    const open = vi.fn();
    vi.stubGlobal("open", open);

    vi.mocked(client.post).mockImplementation(async (path, body) => {
      if (
        path === "/agents.extensions.install" &&
        typeof body === "object" &&
        body !== null &&
        "source" in body &&
        typeof body.source === "string"
      ) {
        currentSettings = {
          ...currentSettings,
          extensions: [
            ...currentSettings.extensions,
            {
              id: `npm:${body.source}`,
              kind: "npm",
              name: "pi-antigravity-acp-provider",
              source: body.source,
            },
          ],
          canConnectAntigravity: true,
        };
      }
      if (path === "/agents.extensions.upload" && body instanceof FormData) {
        currentSettings = {
          ...currentSettings,
          extensions: [
            ...currentSettings.extensions,
            {
              id: "file:web.ts",
              kind: "file",
              name: "web.ts",
              source: "web.ts",
            },
          ],
        };
      }
      if (
        path === "/agents.extensions.remove" &&
        typeof body === "object" &&
        body !== null &&
        "id" in body &&
        typeof body.id === "string"
      ) {
        const next = currentSettings.extensions.filter(
          (entry) => entry.id !== body.id
        );
        currentSettings = {
          ...currentSettings,
          extensions: next,
          canConnectAntigravity: next.some(
            (entry) => entry.name === "pi-antigravity-acp-provider"
          )
            ? true
            : undefined,
        };
      }
      if (path === "/agents.connect") {
        return {
          data: {
            url: "https://claude.ai/oauth/authorize?state=vps-state",
            manual: true,
          },
        };
      }
      if (path === "/agents.connect.complete") {
        currentSettings = {
          ...currentSettings,
          connected: [...currentSettings.connected, "claude"],
          claude: {
            models: [
              { value: "claude-sonnet-4-6", label: "claude-sonnet-4-6" },
            ],
          },
        };
      }
      return { data: currentSettings };
    });

    await render("visible", true);
    expect(container.textContent).toContain("Pi extensions");
    expect(container.textContent).toContain(
      "builtin:mcp, builtin:codemode, builtin:tool-search"
    );
    expect(container.textContent).not.toContain("Continue with Google");

    const sourceInput = container.querySelector<HTMLInputElement>(
      "#pi-extension-source"
    );
    if (!sourceInput) {
      throw new Error("Missing extension source input");
    }
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(sourceInput, "npm:pi-antigravity-acp-provider");
      sourceInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Install");
    expect(client.post).toHaveBeenCalledWith("/agents.extensions.install", {
      source: "npm:pi-antigravity-acp-provider",
    });
    expect(sourceInput.value).toBe("");
    expect(container.textContent).toContain("pi-antigravity-acp-provider");
    expect(getButton("Continue with Google")).toBeTruthy();

    const fileInput =
      container.querySelector<HTMLInputElement>("#pi-extension-file");
    if (!fileInput) {
      throw new Error("Missing extension file input");
    }
    const file = new File(["export default () => {};\n"], "web.ts", {
      type: "text/plain",
    });
    await act(async () => {
      Object.defineProperty(fileInput, "files", {
        value: [file],
        configurable: true,
      });
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(client.post).toHaveBeenCalledWith(
      "/agents.extensions.upload",
      expect.any(FormData)
    );
    expect(container.textContent).toContain("web.ts");

    await click("Remove pi-antigravity-acp-provider");
    expect(client.post).toHaveBeenCalledWith("/agents.extensions.remove", {
      id: "npm:npm:pi-antigravity-acp-provider",
    });
    expect(container.textContent).not.toContain("Continue with Google");

    // Manual VPS OAuth completion for Claude.
    await click("Continue with Claude");
    expect(open).toHaveBeenCalledWith(
      "https://claude.ai/oauth/authorize?state=vps-state",
      "_blank",
      "noopener,noreferrer"
    );
    const callbackInput = container.querySelector<HTMLInputElement>(
      "#claude-oauth-callback"
    );
    if (!callbackInput) {
      throw new Error("Missing manual OAuth callback input");
    }
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(callbackInput, "code123#vps-state");
      callbackInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Complete sign-in");
    expect(client.post).toHaveBeenCalledWith("/agents.connect.complete", {
      provider: "claude",
      input: "code123#vps-state",
    });
  });

  it("connects a personal key, clears the password field and disconnects without resending the key", async () => {
    const empty = { ...settings, connected: [], provider: null, model: null };
    vi.mocked(client.post).mockResolvedValueOnce({ data: empty });
    await render("visible", true);
    const input = container.querySelector<HTMLInputElement>(
      'input[type="password"]'
    );
    if (!input) {
      throw new Error("Missing API key input");
    }
    input.value = "sk-ant-api-example123456";
    await click("Connect");
    expect(client.post).toHaveBeenLastCalledWith("/agents.configure", {
      provider: "anthropic",
      model: settings.model,
      apiKey: "sk-ant-api-example123456",
    });
    expect(container.contains(input)).toBe(false);
    vi.mocked(client.post).mockResolvedValueOnce({ data: empty });
    await click("Disconnect");
    expect(client.post).toHaveBeenLastCalledWith("/agents.configure", {
      provider: "anthropic",
      disconnect: true,
    });
    expect(
      container.querySelector<HTMLInputElement>('input[type="password"]')?.value
    ).toBe("");
  });

  const selectRadixOption = async (
    trigger: HTMLButtonElement,
    optionLabel: string
  ) => {
    // Radix Select scrolls the highlighted item into view when opening.
    const originalScrollIntoView = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollIntoView"
    );
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
    try {
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
      });

      const option = [
        ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
      ].find((el) => el.textContent?.includes(optionLabel));
      if (!option) {
        throw new Error(`Missing option: ${optionLabel}`);
      }

      await act(async () => {
        option.click();
      });
    } finally {
      if (originalScrollIntoView) {
        Object.defineProperty(
          Element.prototype,
          "scrollIntoView",
          originalScrollIntoView
        );
      } else {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      }
    }
  };

  it("switches models inline in the agent panel", async () => {
    const initial = {
      ...settings,
      connected: ["chatgpt"],
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      chatgpt: {
        email: "me@example.com",
        models: [
          { value: "gpt-6.1-sol", label: "GPT-6.1-Sol" },
          { value: "gpt-6.3-astra", label: "GPT-6.3-Astra" },
        ],
      },
    };
    const updated = { ...initial, model: "gpt-6.3-astra" };
    vi.mocked(client.post).mockImplementation(async (path) => {
      if (path === "/agents.list") {
        return { data: [] };
      }
      if (path === "/agents.configure") {
        return { data: updated };
      }
      return { data: initial };
    });

    await render();
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Model"]'
    );
    if (!trigger) {
      throw new Error("Missing model selector");
    }
    expect(trigger.textContent).toContain("GPT-6.1-Sol");

    await selectRadixOption(trigger, "GPT-6.3-Astra");

    expect(client.post).toHaveBeenCalledWith("/agents.configure", {
      provider: "chatgpt",
      model: "gpt-6.3-astra",
    });
    expect(trigger.textContent).toContain("GPT-6.3-Astra");
  });

  it("reports a model change that fails and keeps the current model", async () => {
    const initial = {
      ...settings,
      connected: ["chatgpt"],
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      chatgpt: {
        email: "me@example.com",
        models: [
          { value: "gpt-6.1-sol", label: "GPT-6.1-Sol" },
          { value: "gpt-6.3-astra", label: "GPT-6.3-Astra" },
        ],
      },
    };
    const error = vi.spyOn(toast, "error");
    api(
      {},
      {
        "/agents.settings": () => ({ data: initial }),
        "/agents.configure": () => {
          throw new Error("Too many requests");
        },
      }
    );
    await render();
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Model"]'
    );
    assert(trigger);

    await selectRadixOption(trigger, "GPT-6.3-Astra");

    expect(error).toHaveBeenCalledWith("Too many requests");
    expect(
      container.querySelector('button[aria-label="Model"]')?.textContent
    ).toContain("GPT-6.1-Sol");
  });

  it("suggests edits by default, and edits directly once chosen", async () => {
    document.cookie = "csrfToken=token";
    api({}, { "/agents.settings": () => ({ data: settings }) });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(`${JSON.stringify({ chat })}\n`, { status: 200 })
      );
    vi.stubGlobal("fetch", fetchMock);

    await render();
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Edits"]'
    );
    if (!trigger) {
      throw new Error("Missing edit mode selector");
    }
    expect(trigger.textContent).toContain("Suggest edits");

    await selectRadixOption(trigger, "Edit directly");
    type("Fix it");
    await click("Send");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      prompt: "Fix it",
      suggest: false,
    });
  });

  it("selects reasoning level inline and sends it with the prompt", async () => {
    document.cookie = "csrfToken=token";
    const initial = {
      ...settings,
      connected: ["chatgpt"],
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      chatgpt: {
        email: "me@example.com",
        models: [
          {
            value: "gpt-6.1-sol",
            label: "GPT-6.1-Sol",
            thinkingLevels: ["low", "medium", "high", "xhigh", "max"] as const,
          },
          {
            value: "gpt-4o",
            label: "GPT-4o",
            thinkingLevels: ["off"] as const,
          },
        ],
      },
    };
    const nonReasoning = { ...initial, model: "gpt-4o" };
    api(
      {},
      {
        "/agents.settings": () => ({ data: initial }),
        "/agents.configure": () => ({ data: nonReasoning }),
      }
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(`${JSON.stringify({ chat })}\n`, {
        status: 200,
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    await render();
    const reasoningTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Reasoning"]'
    );
    if (!reasoningTrigger) {
      throw new Error("Missing reasoning selector");
    }
    expect(reasoningTrigger.textContent).toContain("Medium");

    await selectRadixOption(reasoningTrigger, "Extra high");
    expect(reasoningTrigger.textContent).toContain("Extra high");

    type("Analyze this");
    await click("Send");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      documentId: doc.id,
      id: "new",
      prompt: "Analyze this",
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      thinkingLevel: "xhigh",
      suggest: true,
      messageCount: 0,
    });

    // Switching to a non-reasoning model hides the reasoning selector.
    const modelTrigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Model"]'
    );
    if (!modelTrigger) {
      throw new Error("Missing model selector");
    }
    await selectRadixOption(modelTrigger, "GPT-4o");
    expect(
      container.querySelector('button[aria-label="Reasoning"]')
    ).toBeNull();
  });

  it("keeps already uploaded extensions visible when a later file in a batch fails", async () => {
    const baseSettings = {
      ...settings,
      canConfigureExtensions: true,
      builtinExtensions: ["builtin:mcp"],
      extensions: [],
    };
    const afterFirstUpload = {
      ...baseSettings,
      extensions: [
        {
          id: "file:first.ts",
          kind: "file" as const,
          name: "first.ts",
          source: "first.ts",
        },
      ],
    };
    let uploadCalls = 0;
    vi.mocked(client.post).mockImplementation(async (path) => {
      if (path === "/agents.extensions.upload") {
        uploadCalls += 1;
        if (uploadCalls === 1) {
          return { data: afterFirstUpload };
        }
        throw new Error("Unsupported extension file.");
      }
      return { data: baseSettings };
    });

    await render("visible", true);
    const fileInput =
      container.querySelector<HTMLInputElement>("#pi-extension-file");
    if (!fileInput) {
      throw new Error("Missing extension file input");
    }

    const first = new File(["export default () => {};\n"], "first.ts", {
      type: "text/plain",
    });
    const second = new File(["#!/bin/sh\n"], "second.sh", {
      type: "text/plain",
    });
    await act(async () => {
      Object.defineProperty(fileInput, "files", {
        value: [first, second],
        configurable: true,
      });
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("first.ts");
    expect(container.textContent).toContain("Unsupported extension file.");
  });

  it("refreshes ChatGPT models in AI settings", async () => {
    const connected = {
      ...settings,
      connected: ["chatgpt"],
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      chatgpt: {
        email: "me@example.com",
        models: [{ value: "gpt-6.1-sol", label: "GPT-6.1-Sol" }],
      },
    };
    const refreshed = {
      ...connected,
      chatgpt: {
        email: "me@example.com",
        models: [
          { value: "gpt-6.3-astra", label: "GPT-6.3-Astra" },
          { value: "gpt-6.1-sol", label: "GPT-6.1-Sol" },
        ],
      },
    };
    vi.mocked(client.post).mockImplementation(async (path) => {
      if (path === "/agents.models.refresh") {
        return { data: refreshed };
      }
      return { data: connected };
    });

    await render("visible", true);
    expect(container.textContent).toContain("me@example.com");
    expect(container.textContent).not.toContain("Using ChatGPT");
    await click("Refresh models");
    expect(client.post).toHaveBeenCalledWith("/agents.models.refresh", {});
  });
});
