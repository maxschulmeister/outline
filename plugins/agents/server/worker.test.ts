// @vitest-isolate true
import {
  createFauxCore,
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
  getCurrentTools,
  normalizeContext,
} from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { PiAssistantMessage } from "@assistant-ui/react-pi";
import type { AgentInput, AgentStreamEvent } from "../shared/types";
import { ProviderLimitError } from "./errors";
import { runSession } from "./worker";

const input: AgentInput = {
  provider: "openai",
  model: "gpt-5.4-mini",
  apiKey: "!echo not-a-command",
  document: "An old paragraph. Another paragraph.",
  history: [{ role: "user", content: "Earlier message", timestamp: 1 }],
  prompt: "/skill:rewrite",
  editable: true,
};

function stubProvider() {
  const faux = createFauxCore({ tokenSize: { min: 256, max: 256 } });
  const stream = vi
    .spyOn(ModelRuntime.prototype, "streamSimple")
    .mockImplementation((model, context) =>
      faux.streamSimple(model, normalizeContext(context))
    );
  return { faux, stream };
}

afterEach(() => vi.restoreAllMocks());

function assistant(
  content: PiAssistantMessage["content"],
  stopReason: PiAssistantMessage["stopReason"] = "stop"
): PiAssistantMessage {
  return {
    role: "assistant",
    content,
    api: "openai-responses",
    provider: "openai",
    model: "gpt-5.4-mini",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: 2,
  };
}

it("exposes edit_document, applies validated edits via onEdit and streams the turn", async () => {
  const { faux, stream } = stubProvider();
  const edits: unknown[] = [];
  faux.setResponses([
    fauxAssistantMessage(
      [
        { ...fauxThinking("visible reasoning"), thinkingSignature: "private" },
        fauxText("Updating. "),
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "missing",
          text: "new",
        }),
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "paragraph",
          text: "word",
        }),
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "old ",
          text: "",
        }),
        fauxToolCall("edit_document", {
          mode: "append",
          text: "Final line.",
        }),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage(
      [
        {
          ...fauxText("Updated the document."),
          textSignature: "private signature",
        },
      ],
      { responseId: "private id", timestamp: 42 }
    ),
  ]);
  const events: AgentStreamEvent[] = [];
  const result = await runSession(
    input,
    (event) => events.push(event),
    async (edit) => {
      edits.push(edit);
    }
  );
  const context = stream.mock.calls[0][1];
  expect(getCurrentTools(context.messages).map((tool) => tool.name)).toEqual([
    "edit_document",
  ]);
  expect(JSON.stringify(context)).toContain(input.document);
  expect(JSON.stringify(context)).toContain("Earlier message");
  expect(JSON.stringify(context)).not.toContain(input.apiKey);
  expect(context.messages.at(-1)).toMatchObject({
    role: "user",
    content: [fauxText(input.prompt)],
  });
  const runtime = stream.mock.instances[0];
  assert(runtime instanceof ModelRuntime);
  expect((await runtime.getAuth(input.provider))?.auth.apiKey).toBe(
    input.apiKey
  );
  expect(edits).toEqual([
    { editMode: "patch", findText: "old ", text: "" },
    { editMode: "append", text: "\n\nFinal line." },
  ]);
  expect(result.patch).toBeUndefined();

  // The turn: the prompt as the user wrote it, reasoning, tool calls with
  // their results, and the answer.
  expect(result.messages.map((message) => message.role)).toEqual([
    "user",
    "assistant",
    "toolResult",
    "toolResult",
    "toolResult",
    "toolResult",
    "assistant",
  ]);
  expect(result.messages[0]).toMatchObject({ content: input.prompt });
  expect(result.messages[1]).toMatchObject({
    content: [
      { type: "thinking", thinking: "visible reasoning" },
      fauxText("Updating. "),
      { type: "toolCall", name: "edit_document" },
      { type: "toolCall", name: "edit_document" },
      { type: "toolCall", name: "edit_document" },
      { type: "toolCall", name: "edit_document" },
    ],
  });
  expect(
    result.messages
      .filter((message) => message.role === "toolResult")
      .map((message) => message.isError)
  ).toEqual([true, true, false, false]);
  expect(result.messages.at(-1)).toMatchObject({
    role: "assistant",
    content: [fauxText("Updated the document.")],
    timestamp: 42,
    stopReason: "stop",
  });

  // The same turn as Pi session events.
  const types = events.map((event) => event.type);
  expect(types[0]).toBe("agent_start");
  expect(types.at(-1)).toBe("agent_end");
  expect(types.filter((type) => type === "tool_execution_end")).toHaveLength(4);
  expect(
    events.find(
      (event) => event.type === "message_start" && event.message.role === "user"
    )
  ).toMatchObject({ message: { content: input.prompt } });
  expect(
    events.filter((event) => event.type === "message_end").at(-1)
  ).toMatchObject({ message: result.messages.at(-1) });

  // Signatures and provider IDs stay in the worker.
  expect(JSON.stringify(result)).not.toContain("private");
  expect(JSON.stringify(events)).not.toContain("private");
  expect(JSON.stringify(events)).not.toContain(input.apiKey);
});

const workspace: NonNullable<AgentInput["workspace"]> = {
  documentId: "current-document-id",
  instructions: "Start content with body text.",
  tools: [
    {
      name: "create_document",
      label: "Create document",
      description: "Creates a document.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          text: { type: "string" },
          parentDocumentId: { type: "string" },
        },
      },
      readOnly: false,
    },
    {
      name: "list_documents",
      label: "List documents",
      description: "Lists documents.",
      inputSchema: { type: "object", properties: {} },
      readOnly: true,
    },
  ],
};

it("suggests edits and leaves text with a pending suggestion alone", async () => {
  const { faux, stream } = stubProvider();
  const edits: unknown[] = [];
  faux.setResponses([
    fauxAssistantMessage(
      [
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "{++blue++}",
          text: "teal",
        }),
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "red",
          text: "pink",
        }),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage([fauxText("Suggested a change.")]),
  ]);

  await runSession(
    {
      ...input,
      suggest: true,
      document: "Roses are red. Violets are {--purple--}{++blue++}.",
    },
    () => undefined,
    async (edit) => {
      edits.push(edit);
    }
  );

  expect(JSON.stringify(stream.mock.calls[0][1])).toContain(
    "suggestions the user reviews"
  );
  expect(JSON.stringify(stream.mock.calls[1][1])).toContain(
    "pending suggestion"
  );
  expect(edits).toEqual([{ editMode: "patch", findText: "red", text: "pink" }]);
});

it("exposes Outline tools and edits the document as their writes left it", async () => {
  const { faux, stream } = stubProvider();
  const edits: unknown[] = [];
  const onTool = vi.fn(async (name: string) =>
    name === "create_document"
      ? {
          text: '{"url":"/doc/intro"}',
          isError: false,
          document: "An old paragraph. A section someone moved here.",
        }
      : { text: "Not allowed.", isError: true }
  );
  faux.setResponses([
    fauxAssistantMessage(
      [
        fauxToolCall("create_document", {
          title: "Intro",
          text: "Our stories.",
          parentDocumentId: workspace.documentId,
        }),
        fauxToolCall("list_documents", {}),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage(
      [
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "A section someone moved here.",
          text: "[Intro](/doc/intro)",
        }),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage("Moved the intro."),
  ]);

  const result = await runSession(
    { ...input, workspace },
    vi.fn(),
    async (edit) => {
      edits.push(edit);
    },
    onTool
  );

  const context = stream.mock.calls[0][1];
  expect(getCurrentTools(context.messages).map((tool) => tool.name)).toEqual([
    "edit_document",
    "create_document",
    "list_documents",
  ]);
  expect(JSON.stringify(context)).toContain(workspace.documentId);
  expect(JSON.stringify(context)).toContain(workspace.instructions);
  expect(onTool).toHaveBeenCalledWith("create_document", {
    title: "Intro",
    text: "Our stories.",
    parentDocumentId: workspace.documentId,
  });
  expect(edits).toEqual([
    {
      editMode: "patch",
      findText: "A section someone moved here.",
      text: "[Intro](/doc/intro)",
    },
  ]);
  expect(
    result.messages
      .filter((message) => message.role === "toolResult")
      .map((message) => [message.toolName, message.isError])
  ).toEqual([
    ["create_document", false],
    ["list_documents", true],
    ["edit_document", false],
  ]);
});

it("offers Outline tools without edit_document on read-only documents", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Ok")]);
  await runSession(
    { ...input, editable: false, workspace },
    vi.fn(),
    undefined,
    vi.fn()
  );
  const context = stream.mock.calls[0][1];
  expect(getCurrentTools(context.messages).map((tool) => tool.name)).toEqual([
    "create_document",
    "list_documents",
  ]);
});

it("replays only the text of earlier turns to the model", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Ok")]);
  await runSession(
    {
      ...input,
      history: [
        { role: "user", content: "Earlier message", timestamp: 1 },
        assistant(
          [
            { type: "thinking", thinking: "old reasoning" },
            {
              type: "toolCall",
              id: "call",
              name: "edit_document",
              arguments: { mode: "append", text: "x" },
            },
          ],
          "toolUse"
        ),
        {
          role: "toolResult",
          toolCallId: "call",
          toolName: "edit_document",
          content: [fauxText("old result")],
          isError: false,
          timestamp: 2,
        },
        assistant([{ type: "text", text: "Earlier answer" }]),
      ],
    },
    vi.fn()
  );
  const text = JSON.stringify(stream.mock.calls[0][1].messages);
  expect(text).toContain("Earlier message");
  expect(text).toContain("Earlier answer");
  expect(text).not.toContain("old reasoning");
  expect(text).not.toContain("old result");
});

it("gives the model selection badges as quotes", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Ok")]);
  const badge = (text: string) =>
    `:selection{label=${JSON.stringify(text)} name=${JSON.stringify(
      JSON.stringify({ quote: text })
    )}}`;
  await runSession(
    {
      ...input,
      history: [
        { role: "user", content: `${badge("Earlier")} too long`, timestamp: 1 },
      ],
      prompt: `${badge("An old paragraph.")} Too long. ${badge("Two\nlines")} Typo`,
    },
    vi.fn()
  );
  const { messages } = stream.mock.calls[0][1];
  expect(JSON.stringify(messages)).toContain(
    JSON.stringify("> Earlier\n\ntoo long").slice(1, -1)
  );
  expect(messages.at(-1)).toMatchObject({
    role: "user",
    content: [
      fauxText("> An old paragraph.\n\nToo long.\n> Two\n> lines\n\nTypo"),
    ],
  });
});

it("writes directly into an empty document and upgrades append to replace", async () => {
  const { faux, stream } = stubProvider();
  const edits: unknown[] = [];
  faux.setResponses([
    fauxAssistantMessage(
      [
        fauxToolCall("edit_document", {
          mode: "append",
          text: "Roses are red,\nViolets are blue.",
        }),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage(""),
  ]);
  const result = await runSession(
    { ...input, document: "", prompt: "Write a poem" },
    vi.fn(),
    async (edit) => {
      edits.push(edit);
      return edit.text;
    }
  );
  const context = stream.mock.calls[0][1];
  expect(JSON.stringify(context)).toContain("(empty document)");
  expect(edits).toEqual([
    { editMode: "replace", text: "Roses are red,\nViolets are blue." },
  ]);
  expect(result.messages.at(-1)?.content).toEqual([
    fauxText("Updated the document."),
  ]);
});

it("treats bang input literally and denies tool calls on read-only documents", async () => {
  const { faux, stream } = stubProvider();
  const onEdit = vi.fn();
  faux.setResponses([
    fauxAssistantMessage(
      [
        fauxToolCall("read", { path: "AGENTS.md" }),
        fauxToolCall("edit_document", {
          mode: "patch",
          findText: "old",
          text: "new",
        }),
      ],
      { stopReason: "toolUse" }
    ),
    fauxAssistantMessage("No changes."),
  ]);
  const prompt = "!echo hello";
  const result = await runSession(
    { ...input, prompt, editable: false },
    vi.fn(),
    onEdit
  );
  const context = stream.mock.calls[0][1];
  expect(getCurrentTools(context.messages)).toEqual([]);
  expect(context.messages.at(-1)).toMatchObject({
    role: "user",
    content: [fauxText(prompt)],
  });
  expect(
    stream.mock.calls[1][1].messages.filter((m) => m.role === "toolResult")
  ).toMatchObject([{ isError: true }, { isError: true }]);
  expect(onEdit).not.toHaveBeenCalled();
  expect(result.patch).toBeUndefined();
});

it("sends the edit tool as an additional tool for ChatGPT plan requests", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 400 }));
  await expect(
    runSession({ ...input, apiKey: "chatgpt-access" }, vi.fn())
  ).rejects.toThrow();
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/responses");
  assert(typeof init?.body === "string");
  const body = JSON.parse(init.body);
  expect(body).toMatchObject({ store: false, stream: true });
  expect(body.tools).toBeUndefined();
  expect(body.input).toContainEqual(
    expect.objectContaining({ type: "additional_tools" })
  );
});

it("stores long tool call arguments shortened, and applies them in full", async () => {
  const { faux } = stubProvider();
  const text = "a".repeat(40_000);
  faux.setResponses([
    fauxAssistantMessage(
      [fauxToolCall("edit_document", { mode: "append", text })],
      {
        stopReason: "toolUse",
      }
    ),
    fauxAssistantMessage("Added the section."),
  ]);
  const edits: { text: string }[] = [];
  const result = await runSession(input, vi.fn(), async (edit) => {
    edits.push(edit);
  });
  expect(edits[0].text).toContain(text);
  const call = result.messages
    .flatMap((message) => (message.role === "assistant" ? message.content : []))
    .find((part) => part.type === "toolCall");
  assert(call?.type === "toolCall");
  expect(call.arguments).toEqual({
    mode: "append",
    text: `${"a".repeat(16 * 1024)}…`,
  });
});

it("does not return provider failures or their credentials", async () => {
  const { faux } = stubProvider();
  faux.setResponses([
    fauxAssistantMessage([], {
      stopReason: "error",
      errorMessage: input.apiKey,
    }),
  ]);
  const events: AgentStreamEvent[] = [];
  await expect(
    runSession(input, (event) => events.push(event))
  ).rejects.toThrow("Agent failed");
  expect(JSON.stringify(events)).not.toContain(input.apiKey);
});

it("names a provider usage limit without the provider's error", async () => {
  const { faux } = stubProvider();
  faux.setResponses([
    fauxAssistantMessage([], {
      stopReason: "error",
      errorMessage: `You have hit your ChatGPT usage limit (plus plan). Try again in ~42 min. ${input.apiKey}`,
    }),
  ]);
  const run = runSession(input, () => undefined);
  await expect(run).rejects.toBeInstanceOf(ProviderLimitError);
  await expect(run).rejects.toThrow(
    "You have reached the usage limit of your AI provider. Try again in about 42 minutes, or choose another model."
  );
  await expect(run).rejects.not.toThrow(input.apiKey);
});

it("bounds streamed and returned output", async () => {
  const { faux } = stubProvider();
  faux.setResponses([fauxAssistantMessage("a".repeat(65537))]);
  let length = 0;
  await expect(
    runSession(input, (event) => {
      if (
        (event.type === "message_update" || event.type === "message_end") &&
        event.message.role === "assistant"
      ) {
        length = Math.max(length, JSON.stringify(event.message).length);
      }
    })
  ).rejects.toThrow();
  expect(length).toBeLessThanOrEqual(65536 + 1024);
});

it("embeds configured Pi extensions while keeping default filesystem tools disabled", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Ready with extensions.")]);
  const result = await runSession(
    {
      ...input,
      agentDir: "/tmp",
      extensions: ["builtin:mcp", "builtin:codemode", "builtin:tool-search"],
    },
    vi.fn()
  );
  const context = stream.mock.calls[0][1];
  const toolNames = getCurrentTools(context.messages).map((tool) => tool.name);
  expect(toolNames).toContain("edit_document");
  expect(toolNames).toContain("codemode");
  expect(toolNames).not.toContain("read");
  expect(toolNames).not.toContain("bash");
  expect(result.messages.at(-1)?.content).toEqual([
    fauxText("Ready with extensions."),
  ]);
});

it("falls back to the OpenAI Responses adapter for newer ChatGPT model slugs", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 400 }));
  await expect(
    runSession(
      { ...input, model: "gpt-6.3-astra", apiKey: "chatgpt-access" },
      vi.fn()
    )
  ).rejects.toThrow();
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/responses");
  assert(typeof init?.body === "string");
  const body = JSON.parse(init.body);
  expect(body.model).toBe("gpt-6.3-astra");
  expect(body.input).toContainEqual(
    expect.objectContaining({ type: "additional_tools" })
  );
});

it("runs sessions for any Pi API-key provider such as Google", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Gemini response.")]);
  const result = await runSession(
    {
      ...input,
      provider: "google",
      model: "gemini-2.5-flash",
      apiKey: "AIzaSyExampleKeyForGoogleGemini12345",
    },
    vi.fn()
  );
  const runtime = stream.mock.instances[0];
  assert(runtime instanceof ModelRuntime);
  expect((await runtime.getAuth("google"))?.auth.apiKey).toBe(
    "AIzaSyExampleKeyForGoogleGemini12345"
  );
  expect(result.messages.at(-1)?.content).toEqual([
    fauxText("Gemini response."),
  ]);
});

it("passes the requested thinkingLevel through to Pi", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Reasoned answer.")]);
  const result = await runSession(
    { ...input, thinkingLevel: "xhigh" },
    vi.fn()
  );
  expect(stream.mock.calls[0][2]).toMatchObject({ reasoning: "xhigh" });
  expect(result.messages.at(-1)?.content).toEqual([
    fauxText("Reasoned answer."),
  ]);
});
