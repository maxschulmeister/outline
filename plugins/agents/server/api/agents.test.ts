// @vitest-isolate true
import { CommentKind } from "@shared/types";
import { Comment, Document } from "@server/models";
import { buildApiKey, buildDocument, buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import * as runner from "../runner";
import { ProviderLimitError } from "../errors";
import { AgentChat } from "../AgentChat";
import { AgentCredential } from "../AgentCredential";
import type { Chat } from "../../shared/types";

const server = getTestServer();
const credentials = {
  provider: "openai",
  model: "gpt-5.4-mini",
  apiKey: "sk-proj-test-credential-never-return-this",
};

afterEach(() => vi.restoreAllMocks());

describe("Private document chats", () => {
  it("does not send a document to a provider selected in another tab", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    const run = vi
      .spyOn(runner, "runAgent")
      .mockRejectedValue(new Error("No request expected"));
    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        prompt: "Summarize",
        provider: "chatgpt",
        model: credentials.model,
        messageCount: 0,
      },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain("model has changed");
    expect(run).not.toHaveBeenCalled();
  });

  it("aborts streaming if the active model changes before the exclusive lock runs", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await server.post("/api/agents.configure", user, { body: credentials });

    const originalExclusive = AgentChat.exclusive.bind(AgentChat);
    vi.spyOn(AgentChat, "exclusive").mockImplementationOnce(async (u, fn) => {
      await AgentCredential.select(user.id, {
        provider: "openai",
        model: "gpt-5.4",
      });
      return originalExclusive(u, fn);
    });

    const run = vi
      .spyOn(runner, "runAgent")
      .mockRejectedValue(new Error("No request expected"));

    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        prompt: "Summarize",
        provider: credentials.provider,
        model: credentials.model,
        messageCount: 0,
      },
    });
    expect(response.status).toBe(200);
    const body = JSON.parse((await response.text()).trim());
    expect(body).toEqual({
      error: "Your model has changed. Reopen the panel before sending.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("blocks requests for documents the user cannot read before contacting Pi", async () => {
    const user = await buildUser();
    const other = await buildDocument();
    await server.post("/api/agents.configure", user, { body: credentials });
    const run = vi
      .spyOn(runner, "runAgent")
      .mockRejectedValue(new Error("No request expected"));
    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: other.id,
        prompt: "Summarize",
        provider: credentials.provider,
        model: credentials.model,
        messageCount: 0,
      },
    });
    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "applies only the owner’s reviewed patch (document changed: %s)",
    async (changed) => {
      const user = await buildUser();
      const peer = await buildUser({ teamId: user.teamId });
      const document = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
        text: "A draft.",
      });
      const documentId = document.id;
      await server.post("/api/agents.configure", user, { body: credentials });
      const runAgent = vi
        .spyOn(runner, "runAgent")
        .mockImplementationOnce(async (input, _signal, onEvent) => {
          const message = assistantMessage(input, "Done");
          onEvent({ type: "message_end", message });
          return {
            messages: [message],
            patch: { findText: "draft", text: "proposal" },
          };
        });
      const response = await server.post("/api/agents.send", user, {
        body: {
          documentId,
          provider: credentials.provider,
          model: credentials.model,
          prompt: "Improve this",
          messageCount: 0,
        },
      });
      expect(response.status).toBe(200);
      expect(runAgent.mock.calls[0][0]).toMatchObject({
        ...credentials,
        document: expect.stringContaining("A draft."),
        editable: true,
      });
      const lines = (await response.text()).trim().split("\n");
      expect(JSON.parse(lines[0])).toMatchObject({
        event: {
          type: "message_end",
          message: { content: [{ text: "Done" }] },
        },
      });
      const { chat }: { chat: Chat } = JSON.parse(lines[1]);
      expect(chat.messages).toHaveLength(2);
      expect(chat.patch?.text).toBe("proposal");
      await document.reload();
      expect(document.text).toBe("A draft.");

      const body = { id: chat.id };
      const info = await server.post("/api/agents.info", user, { body });
      expect((await info.json()).data).toEqual(chat);
      const list = await server.post("/api/agents.list", peer, {
        body: { documentId },
      });
      expect((await list.json()).data).toEqual([]);
      for (const action of ["info", "delete", "apply"]) {
        const denied = await server.post(`/api/agents.${action}`, peer, {
          body: action === "apply" ? { ...body, messageCount: 2 } : body,
        });
        expect(denied.status).toBe(404);
      }
      const stale = await server.post("/api/agents.apply", user, {
        body: { ...body, messageCount: 4 },
      });
      expect(stale.status).toBe(400);
      if (changed) {
        await document.update({ title: "Another author edited this document" });
      }
      const apply = await server.post("/api/agents.apply", user, {
        body: { ...body, messageCount: 2 },
      });
      if (changed) {
        expect(apply.status).toBe(409);
        await document.reload();
        expect(document.text).toBe("A draft.");
        return;
      }
      expect(apply.status).toBe(200);
      expect((await apply.json()).data.patch).toBeUndefined();
      await document.reload();
      expect(document.text).toBe("A proposal.");
      await server.post("/api/agents.delete", user, { body });
      expect(
        (await server.post("/api/agents.info", user, { body })).status
      ).toBe(404);
    }
  );

  it("writes directly to an empty document via onEdit during agents.send", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "",
    });
    await server.post("/api/agents.configure", user, { body: credentials });

    vi.spyOn(runner, "runAgent").mockImplementationOnce(
      async (input, _signal, onEvent, onEdit) => {
        expect(onEdit).toBeTypeOf("function");
        const updated = await onEdit?.({
          editMode: "replace",
          text: "Roses are red,\nViolets are blue.",
        });
        expect(updated).toContain("Roses are red,");
        const message = assistantMessage(
          input,
          "Added a poem to the document."
        );
        onEvent({ type: "message_end", message });
        return { messages: [message] };
      }
    );

    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: credentials.provider,
        model: credentials.model,
        prompt: "Write a poem",
        messageCount: 0,
      },
    });
    expect(response.status).toBe(200);
    const lines = (await response.text()).trim().split("\n");
    expect(JSON.parse(lines[0])).toMatchObject({
      event: {
        type: "message_end",
        message: { content: [{ text: "Added a poem to the document." }] },
      },
    });
    const { chat }: { chat: Chat } = JSON.parse(lines[1]);
    expect(chat.patch).toBeUndefined();

    await document.reload();
    expect(document.text).toContain("Roses are red,");
    expect(document.text).toContain("Violets are blue.");
  });

  it("moves a section into a new nested document with Outline tools", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "How our user stories work.\n\nThe stories.",
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    vi.spyOn(runner, "runAgent").mockImplementationOnce(
      async (input, _signal, _onEvent, onEdit, onTool) => {
        expect(input.workspace?.documentId).toBe(document.id);
        expect(input.workspace?.tools.map((tool) => tool.name)).toContain(
          "create_document"
        );
        const created = await onTool?.("create_document", {
          title: "How our user stories work",
          text: "How our user stories work.",
          parentDocumentId: document.id,
        });
        expect(created).toMatchObject({
          isError: false,
          document: expect.stringContaining("The stories."),
        });
        const { url } = JSON.parse(created?.text ?? "");
        await onEdit?.({
          editMode: "patch",
          findText: "How our user stories work.",
          text: `[How our user stories work](${url})`,
        });
        return { messages: [assistantMessage(input, "Moved the intro.")] };
      }
    );

    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: credentials.provider,
        model: credentials.model,
        prompt: "Move the intro into a separate page",
        messageCount: 0,
      },
    });
    expect(response.status).toBe(200);
    await response.text();

    const child = await Document.findOne({
      where: { parentDocumentId: document.id },
      rejectOnEmpty: true,
    });
    expect(child.text).toContain("How our user stories work.");
    await document.reload();
    expect(document.text).toContain(child.url);
    expect(document.text).toContain("The stories.");
  });

  it("suggests the agent’s edits for review in suggest mode", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Roses are red.\n\nViolets are purple.",
    });
    const other = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: document.collectionId,
      text: "Sugar is salty.",
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    vi.spyOn(runner, "runAgent").mockImplementationOnce(
      async (input, _signal, _onEvent, onEdit, onTool) => {
        expect(input.suggest).toBe(true);
        const current = await onEdit?.({
          editMode: "patch",
          findText: "purple",
          text: "blue",
        });
        expect(current).toContain("Violets are {--purple--}{++blue++}.");

        // Changes to other documents are suggested as well.
        const updated = await onTool?.("update_document", {
          id: other.id,
          editMode: "patch",
          findText: "salty",
          text: "sweet",
        });
        expect(updated?.isError).toBe(false);
        return { messages: [assistantMessage(input, "Suggested fixes.")] };
      }
    );

    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: credentials.provider,
        model: credentials.model,
        prompt: "Fix the colors",
        messageCount: 0,
        suggest: true,
      },
    });
    expect(response.status).toBe(200);
    const lines = (await response.text()).trim().split("\n");
    const { chat } = JSON.parse(lines[lines.length - 1]);
    expect(chat.suggestionCount).toBe(1);
    expect(chat.canUndo).toBe(false);

    await Promise.all([document.reload(), other.reload()]);
    expect(document.text).toContain("Violets are purple.");
    expect(other.text).toEqual("Sugar is salty.");
    const comments = await Comment.findAll({
      where: { documentId: [document.id, other.id] },
    });
    expect(comments.map((comment) => comment.kind)).toEqual([
      CommentKind.Suggestion,
      CommentKind.Suggestion,
    ]);
    expect(comments.map((comment) => comment.agentName)).toEqual([
      "OpenAI",
      "OpenAI",
    ]);
  });

  it("keeps selection badges in the message and titles chats from their labels", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "First paragraph.\n\nSecond paragraph.",
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    const run = vi
      .spyOn(runner, "runAgent")
      .mockImplementationOnce(async (input) => ({
        messages: [assistantMessage(input, "Ok")],
      }));
    const prompt = `${badge("First paragraph.")} Shorten this`;
    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: credentials.provider,
        model: credentials.model,
        prompt,
        messageCount: 0,
      },
    });
    const lines = (await response.text()).trim().split("\n");
    expect(run.mock.calls[0][0].prompt).toBe(prompt);
    const { chat } = JSON.parse(lines[lines.length - 1]);
    expect(chat.title).toBe("“First paragraph.” Shorten this");
    expect(chat.messages[0].content).toBe(prompt);
  });

  it("undoes the agent’s last edit and refuses once the document changed", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Original text.",
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    const editTurn = () =>
      vi
        .spyOn(runner, "runAgent")
        .mockImplementationOnce(async (input, _signal, _onEvent, onEdit) => {
          await onEdit?.({ editMode: "append", text: "\n\nAgent line." });
          await onEdit?.({ editMode: "append", text: "\n\nSecond line." });
          return { messages: [assistantMessage(input, "Edited")] };
        });
    const send = async (messageCount: number, id?: string) => {
      const response = await server.post("/api/agents.send", user, {
        body: {
          documentId: document.id,
          id,
          provider: credentials.provider,
          model: credentials.model,
          prompt: "Add lines",
          messageCount,
        },
      });
      const lines = (await response.text()).trim().split("\n");
      return (JSON.parse(lines[lines.length - 1]) as { chat: Chat }).chat;
    };

    editTurn();
    const chat = await send(0);
    expect(chat.canUndo).toBe(true);
    expect(JSON.stringify(chat)).not.toContain("Original text.");
    await document.reload();
    expect(document.text).toContain("Second line.");

    const undo = await server.post("/api/agents.undo", user, {
      body: { id: chat.id, messageCount: 2 },
    });
    expect(undo.status).toBe(200);
    expect((await undo.json()).data.canUndo).toBe(false);
    await document.reload();
    expect(document.text).toBe("Original text.");
    const again = await server.post("/api/agents.undo", user, {
      body: { id: chat.id, messageCount: 2 },
    });
    expect(again.status).toBe(400);

    editTurn();
    const next = await send(2, chat.id);
    expect(next.canUndo).toBe(true);
    await document.update({ title: "Someone else edited this" });
    const blocked = await server.post("/api/agents.undo", user, {
      body: { id: chat.id, messageCount: 4 },
    });
    expect(blocked.status).toBe(409);
    await document.reload();
    expect(document.text).toContain("Second line.");
  });
});

describe("Agent threads", () => {
  it("creates empty chats, lists them newest first and titles them on the first prompt", async () => {
    const user = await buildUser();
    const peer = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    const documentId = document.id;
    await server.post("/api/agents.configure", user, { body: credentials });

    const denied = await server.post("/api/agents.create", user, {
      body: { documentId: (await buildDocument()).id },
    });
    expect(denied.status).toBe(403);
    const created = await server.post("/api/agents.create", user, {
      body: { documentId },
    });
    expect(created.status).toBe(200);
    const chat: Chat = (await created.json()).data;
    expect(chat).toMatchObject({ title: "", messages: [] });

    vi.spyOn(runner, "runAgent").mockImplementationOnce(async (input) => ({
      messages: [assistantMessage(input, "Hi")],
    }));
    const response = await server.post("/api/agents.send", user, {
      body: {
        documentId,
        id: chat.id,
        provider: credentials.provider,
        model: credentials.model,
        prompt: "Say hello",
        messageCount: 0,
      },
    });
    await response.text();
    const list = await server.post("/api/agents.list", user, {
      body: { documentId },
    });
    expect((await list.json()).data).toEqual([
      { id: chat.id, title: "Say hello", updatedAt: expect.any(String) },
    ]);
    const other = await server.post("/api/agents.list", peer, {
      body: { documentId },
    });
    expect((await other.json()).data).toEqual([]);

    const renamed = await server.post("/api/agents.rename", user, {
      body: { id: chat.id, title: "  Greeting  " },
    });
    expect((await renamed.json()).data.title).toBe("Greeting");
    const foreign = await server.post("/api/agents.rename", peer, {
      body: { id: chat.id, title: "Mine" },
    });
    expect(foreign.status).toBe(404);
  });

  it("stores the whole turn and replays only its text to the model", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    const tool = (input: { model: string; provider: string }) => [
      {
        ...assistantMessage(input, ""),
        content: [
          { type: "thinking" as const, thinking: "Looking" },
          {
            type: "toolCall" as const,
            id: "call",
            name: "edit_document",
            arguments: { mode: "append", text: "x" },
          },
        ],
        stopReason: "toolUse" as const,
      },
      {
        role: "toolResult" as const,
        toolCallId: "call",
        toolName: "edit_document",
        content: [{ type: "text" as const, text: "Applied" }],
        isError: false,
        timestamp: Date.now(),
      },
      assistantMessage(input, "Added"),
    ];
    const run = vi
      .spyOn(runner, "runAgent")
      .mockImplementation(async (input) => ({ messages: tool(input) }));
    const send = async (messageCount: number, id?: string) => {
      const response = await server.post("/api/agents.send", user, {
        body: {
          documentId: document.id,
          id,
          provider: credentials.provider,
          model: credentials.model,
          prompt: "Add x",
          messageCount,
        },
      });
      const lines = (await response.text()).trim().split("\n");
      return (JSON.parse(lines[lines.length - 1]) as { chat: Chat }).chat;
    };
    const chat = await send(0);
    expect(chat.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "toolResult",
      "assistant",
    ]);
    await send(4, chat.id);
    expect(run.mock.calls[1][0].history.map((m) => m.role)).toEqual([
      "user",
      "assistant",
    ]);
  });
});

describe("Rewrites", () => {
  it("streams the rewrite of a passage without editing the document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Teh first paragraph.",
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    const run = vi
      .spyOn(runner, "runAgent")
      .mockImplementationOnce(async (input, _signal, onEvent, onEdit) => {
        expect(onEdit).toBeUndefined();
        onEvent({
          type: "message_update",
          message: assistantMessage(input, "The first"),
        });
        return {
          messages: [assistantMessage(input, "The first paragraph.")],
        };
      });

    const response = await server.post("/api/agents.rewrite", user, {
      body: {
        documentId: document.id,
        text: "Teh first",
        before: "Intro: ",
        after: " paragraph.",
        instruction: "Fix the spelling.",
      },
    });
    expect(response.status).toBe(200);
    const lines = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines).toEqual([
      { text: "The first" },
      { done: "The first paragraph." },
    ]);
    const [input] = run.mock.calls[0];
    expect(input).toMatchObject({ editable: false, history: [] });
    expect(input.prompt).toContain("Fix the spelling.");
    expect(input.prompt).toContain("<passage>\nTeh first\n</passage>");
    expect(input.prompt).toContain("Intro: ");
    expect(input.prompt).toContain(" paragraph.");
    // A selection can end mid-sentence, the model must not complete it.
    expect(input.prompt).toContain("Do not complete it");

    await document.reload();
    expect(document.text).toContain("Teh first paragraph.");
  });

  it("names a reached usage limit", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await server.post("/api/agents.configure", user, { body: credentials });
    vi.spyOn(runner, "runAgent").mockRejectedValueOnce(
      new ProviderLimitError(5)
    );
    const response = await server.post("/api/agents.rewrite", user, {
      body: { documentId: document.id, text: "Hi", instruction: "Shorten." },
    });
    expect(JSON.parse((await response.text()).trim())).toEqual({
      error: new ProviderLimitError(5).message,
    });
  });

  it("does not rewrite passages of documents the user cannot read", async () => {
    const user = await buildUser();
    const document = await buildDocument();
    await server.post("/api/agents.configure", user, { body: credentials });
    const run = vi.spyOn(runner, "runAgent");
    const response = await server.post("/api/agents.rewrite", user, {
      body: { documentId: document.id, text: "Hi", instruction: "Shorten." },
    });
    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
});

function badge(text: string) {
  return `:selection{label=${JSON.stringify(text)} name=${JSON.stringify(
    JSON.stringify({ quote: text })
  )}}`;
}

function assistantMessage(
  input: { model: string; provider: string },
  text: string
) {
  return {
    role: "assistant" as const,
    timestamp: Date.now(),
    content: [{ type: "text" as const, text }],
    api: "openai-responses",
    model: input.model,
    provider: input.provider,
    stopReason: "stop" as const,
    usage: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
}

describe("Agent settings", () => {
  it("switches between personal providers without resending the keys", async () => {
    const user = await buildUser();
    await server.post("/api/agents.configure", user, { body: credentials });
    const anthropic = await server.post("/api/agents.configure", user, {
      body: {
        provider: "anthropic",
        model: "claude-sonnet-4-6",
        apiKey: "sk-ant-api03-test-example-key",
      },
    });
    expect((await anthropic.json()).data.connected).toEqual([
      "anthropic",
      "openai",
    ]);
    const selected = await server.post("/api/agents.configure", user, {
      body: { provider: "openai", model: "gpt-5.3-codex" },
    });
    expect((await selected.json()).data).toMatchObject({
      canConnectChatGPT: false,
      connected: ["openai", "anthropic"],
      provider: "openai",
      model: "gpt-5.3-codex",
      enabled: true,
    });
    const disconnected = await server.post("/api/agents.configure", user, {
      body: { provider: "openai", disconnect: true },
    });
    expect((await disconnected.json()).data.provider).toBe("anthropic");
  });

  it("supports API keys for any single-key provider in Pi’s catalog", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Spec notes.",
    });

    const initial = (
      await (await server.post("/api/agents.settings", user)).json()
    ).data;
    const providerIds = initial.apiKeyProviders.map(
      (p: { id: string }) => p.id
    );
    expect(providerIds).toEqual(
      expect.arrayContaining([
        "anthropic",
        "openai",
        "google",
        "openrouter",
        "deepseek",
        "xai",
      ])
    );

    const googleRes = await server.post("/api/agents.configure", user, {
      body: {
        provider: "google",
        model: "gemini-2.5-flash",
        apiKey: "AIzaSyExampleKeyForGoogleGemini12345",
      },
    });
    expect(googleRes.status).toBe(200);
    const googleData = (await googleRes.json()).data;
    expect(googleData).toMatchObject({
      connected: ["google"],
      provider: "google",
      model: "gemini-2.5-flash",
    });
    expect(googleData.providerModels.google).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: "gemini-2.5-flash",
          label: "Gemini 2.5 Flash",
          thinkingLevels: expect.arrayContaining(["off", "medium", "high"]),
        }),
        expect.objectContaining({
          value: "gemini-2.5-pro",
          label: "Gemini 2.5 Pro",
          thinkingLevels: expect.arrayContaining(["off", "medium", "high"]),
        }),
      ])
    );

    const switched = await server.post("/api/agents.configure", user, {
      body: { provider: "google", model: "gemini-2.5-pro" },
    });
    expect(switched.status).toBe(200);
    expect((await switched.json()).data.model).toBe("gemini-2.5-pro");

    const runAgent = vi
      .spyOn(runner, "runAgent")
      .mockRejectedValue(new Error("offline"));
    const send = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: "google",
        model: "gemini-2.5-pro",
        thinkingLevel: "high",
        prompt: "Summarize",
        messageCount: 0,
      },
    });
    await send.text();
    expect(runAgent.mock.calls[0][0]).toMatchObject({
      provider: "google",
      model: "gemini-2.5-pro",
      thinkingLevel: "high",
      apiKey: "AIzaSyExampleKeyForGoogleGemini12345",
    });
  });

  it("rejects cross-provider keys, subscription tokens, commands and arbitrary models", async () => {
    const user = await buildUser();
    for (const input of [
      { apiKey: "sk-ant-api03-example-private-key" },
      {
        apiKey: "sk-ant-oat01-example-private-key",
        provider: "anthropic",
        model: "claude-sonnet-4-6",
      },
      { apiKey: "!echo not-a-key-just-a-command" },
      { provider: "google", model: "gemini-2.5-flash", apiKey: "!echo bad" },
      { provider: "unknown-provider", model: "foo", apiKey: "valid-key-12345" },
      { model: "custom" },
    ]) {
      const result = await server.post("/api/agents.configure", user, {
        body: { ...credentials, ...input },
      });
      expect(result.status).toBe(400);
    }
    const current = await server.post("/api/agents.settings", user);
    expect((await current.json()).data.connected).toEqual([]);
  });
  it("keeps credentials private to a signed-in user and supports disconnecting", async () => {
    const user = await buildUser();
    const peer = await buildUser({ teamId: user.teamId });
    const result = await server.post("/api/agents.configure", user, {
      body: credentials,
    });
    expect(result.status).toBe(200);
    expect((await result.json()).data).toMatchObject({
      canConnectChatGPT: false,
      connected: ["openai"],
      provider: "openai",
      model: credentials.model,
      enabled: true,
    });
    const other = await server.post("/api/agents.settings", peer);
    expect((await other.json()).data.connected).toEqual([]);
    const key = await buildApiKey({ userId: user.id });
    const denied = await server.post("/api/agents.configure", {
      headers: { authorization: `Bearer ${key.value}` },
      body: credentials,
    });
    expect(denied.status).toBe(403);
    const disconnect = await server.post("/api/agents.configure", user, {
      body: { provider: "openai", disconnect: true },
    });
    expect((await disconnect.json()).data.connected).toEqual([]);
    const current = await server.post("/api/agents.settings", user);
    expect((await current.json()).data.provider).toBeNull();
  });
});
