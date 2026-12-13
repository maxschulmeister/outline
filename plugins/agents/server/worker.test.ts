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
import type { AgentInput } from "../shared/types";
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

it("exposes edit_document and applies validated edits directly via onEdit", async () => {
  const { faux, stream } = stubProvider();
  const edits: unknown[] = [];
  faux.setResponses([
    fauxAssistantMessage(
      [
        fauxThinking("private reasoning"),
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
  const deltas: string[] = [];
  const result = await runSession(
    input,
    (delta) => deltas.push(delta),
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
  expect(deltas.join("")).toBe("Updating. Updated the document.");
  expect(edits).toEqual([
    { editMode: "patch", findText: "old ", text: "" },
    { editMode: "append", text: "\n\nFinal line." },
  ]);
  expect(result.patch).toBeUndefined();
  expect(result.message).toMatchObject({
    role: "assistant",
    content: [fauxText("Updated the document.")],
    timestamp: 42,
    stopReason: "stop",
  });
  expect(JSON.stringify(result)).not.toContain("private");
  expect(JSON.stringify(result)).not.toContain(input.apiKey);
});

it("tells the model which selection and cursor position the user refers to", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Ok")]);
  await runSession(
    {
      ...input,
      prompt: "Shorten this",
      context: [
        { kind: "selection", text: "Another paragraph." },
        { kind: "cursor", text: "An old paragraph.", heading: "Intro" },
      ],
    },
    vi.fn()
  );
  const { messages } = stream.mock.calls[0][1];
  const reference = JSON.stringify(
    messages.find(
      (message) =>
        message.role === "user" &&
        JSON.stringify(message).includes("Selected text")
    )
  );
  expect(reference).toContain("Another paragraph.");
  expect(reference).toContain("Cursor");
  expect(reference).toContain("Intro");
  expect(messages.at(-1)).toMatchObject({
    role: "user",
    content: [fauxText("Shorten this")],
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
  const deltas: string[] = [];
  const result = await runSession(
    { ...input, document: "", prompt: "Write a poem" },
    (delta) => deltas.push(delta),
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
  expect(deltas.join("")).toBe("Updated the document.");
  expect(result.message.content).toEqual([fauxText("Updated the document.")]);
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

it("does not return provider failures or their credentials", async () => {
  const { faux } = stubProvider();
  faux.setResponses([
    fauxAssistantMessage([], {
      stopReason: "error",
      errorMessage: input.apiKey,
    }),
  ]);
  const onText = vi.fn();
  await expect(runSession(input, onText)).rejects.toThrow("Agent failed");
  expect(onText).not.toHaveBeenCalled();
});

it("bounds streamed and returned output", async () => {
  const { faux } = stubProvider();
  faux.setResponses([fauxAssistantMessage("a".repeat(65537))]);
  let length = 0;
  await expect(
    runSession(input, (delta) => {
      length += delta.length;
    })
  ).rejects.toThrow();
  expect(length).toBeLessThanOrEqual(65536);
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
  expect(result.message.content).toEqual([fauxText("Ready with extensions.")]);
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
  expect(result.message.content).toEqual([fauxText("Gemini response.")]);
});

it("passes the requested thinkingLevel through to Pi", async () => {
  const { faux, stream } = stubProvider();
  faux.setResponses([fauxAssistantMessage("Reasoned answer.")]);
  const result = await runSession(
    { ...input, thinkingLevel: "xhigh" },
    vi.fn()
  );
  expect(stream.mock.calls[0][2]).toMatchObject({ reasoning: "xhigh" });
  expect(result.message.content).toEqual([fauxText("Reasoned answer.")]);
});
