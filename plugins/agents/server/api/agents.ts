import fs from "node:fs/promises";
import { PassThrough } from "node:stream";
import Router from "@koa/router";
import type { z } from "zod";
import env from "@server/env";
import {
  generateOAuthStateNonce,
  verifyOAuthStateNonce,
} from "@server/utils/oauth";
import {
  AntigravityReconnectError,
  beginAntigravity,
  disconnectAntigravity,
  getAntigravityLoginState,
  localAntigravity,
  submitAntigravityCallback,
} from "../antigravity";
import {
  beginChatGPT,
  ChatGPTReconnectError,
  completeChatGPT,
  fetchChatGPTModels,
  localChatGPT,
  parseManualChatGPTCallback,
  refreshChatGPT,
  revokeChatGPT,
} from "../chatgpt";
import {
  beginClaude,
  ClaudeReconnectError,
  closeCallbackRedirector,
  completeClaude,
  parseManualClaudeCallback,
} from "../claude";
import { TeamPreference } from "@shared/types";
import {
  AuthorizationError,
  DocumentConflictError,
  NotFoundError,
  ValidationError,
} from "@server/errors";
import auth from "@server/middlewares/authentication";
import multipart from "@server/middlewares/multipart";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import validate from "@server/middlewares/validate";
import { Document, type User } from "@server/models";
import { authorize, can } from "@server/policies";
import { getClientAbortSignal } from "@server/utils/koa";
import type { Context } from "@server/types";
import { AuthenticationType } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { AgentChat, type ChatContent } from "../AgentChat";
import { selectionLabels } from "../../shared/selectionBadges";
import {
  readDocumentContent,
  readRevision,
  restoreDocumentContent,
  type UndoSnapshot,
} from "../undo";
import {
  callDocumentTool,
  callWorkspaceTool,
  listWorkspaceTools,
} from "../mcp";
import {
  antigravityExtensionPath,
  getLocalAgentDir,
  getWorkspacePiExtensions,
  installPiExtensionFile,
  installPiExtensionPackage,
  listInstalledPiExtensions,
  removePiExtension,
} from "../piExtensions";
import { getPiCatalog } from "../piCatalog";
import type { PiAssistantMessage } from "@assistant-ui/react-pi";
import { ProviderLimitError } from "../errors";
import { runAgent } from "../runner";
import {
  isOAuthProvider,
  maxChatTurns,
  providerLabel,
  type AgentMessage,
  type AgentSettings,
  type DocumentEdit,
  type ModelOption,
} from "../../shared/types";
import {
  AgentCredential,
  isAntigravitySession,
  isChatGPTSession,
  isClaudeSession,
} from "../AgentCredential";
import * as schema from "./schema";

const router = new Router();
const session = auth({ type: AuthenticationType.APP });
const limit = rateLimiter(RateLimiterStrategy.TenPerMinute);

async function settings(user: User): Promise<AgentSettings> {
  const [connections, catalog] = await Promise.all([
    AgentCredential.list(user.id),
    getPiCatalog(),
  ]);
  const chatgpt = connections.find((c) => c.provider === "chatgpt")?.apiKey;
  const claude = connections.find((c) => c.provider === "claude")?.apiKey;
  const antigravity = connections.find(
    (c) => c.provider === "antigravity"
  )?.apiKey;
  const selfHosted = !env.isCloudHosted;
  const canManageExtensions = selfHosted && can(user, "update", user.team);
  const antigravityAvailable = localAntigravity(user.teamId);
  const providerModels: Record<string, ModelOption[]> = {};
  for (const connection of connections) {
    if (!isOAuthProvider(connection.provider)) {
      const choices = catalog.getModels(connection.provider);
      if (choices.length) {
        providerModels[connection.provider] = choices;
      }
    }
  }
  const chatgptFallbackThinkingLevels =
    catalog.getThinkingLevels("openai", "gpt-6.2-sol") ??
    catalog.getThinkingLevels("openai", "gpt-5.4");
  const antigravityFallbackThinkingLevels = [
    "off",
    "low",
    "medium",
    "high",
  ] as const;
  return {
    canConnectChatGPT: selfHosted,
    ...(selfHosted
      ? {
          canConnectClaude: true,
          extensions: listInstalledPiExtensions(user.teamId),
        }
      : {}),
    ...(canManageExtensions ? { canConfigureExtensions: true } : {}),
    ...(antigravityAvailable ? { canConnectAntigravity: true } : {}),
    apiKeyProviders: catalog.providers,
    ...(Object.keys(providerModels).length ? { providerModels } : {}),
    chatgpt: isChatGPTSession(chatgpt)
      ? {
          email: chatgpt.email,
          models: chatgpt.models.map((entry) => ({
            ...entry,
            thinkingLevels:
              entry.thinkingLevels ??
              catalog.getThinkingLevels("openai", entry.value) ??
              chatgptFallbackThinkingLevels,
          })),
        }
      : undefined,
    claude: isClaudeSession(claude)
      ? { models: catalog.getModels("anthropic") }
      : undefined,
    antigravity: isAntigravitySession(antigravity)
      ? {
          models: antigravity.models.map((entry) => ({
            ...entry,
            thinkingLevels: entry.thinkingLevels ??
              catalog.getThinkingLevels("google", entry.value) ?? [
                ...antigravityFallbackThinkingLevels,
              ],
          })),
        }
      : undefined,
    antigravityLogin: antigravityAvailable
      ? getAntigravityLoginState(user.id)
      : undefined,
    enabled: !!user.team.getPreference(TeamPreference.MCP),
    connected: connections.map(({ provider }) => provider),
    provider: connections[0]?.provider ?? null,
    model: connections[0]?.model ?? null,
  };
}

const chatgptCookie = "chatgptOAuthNonce";
const claudeCookie = "claudeOAuthNonce";

router.post(
  "agents.connect",
  session,
  limit,
  validate(schema.connect),
  async (ctx: Context<z.infer<typeof schema.connect>>) => {
    const provider = ctx.input.body.provider ?? "chatgpt";
    const manual = !localChatGPT();
    ctx.set("Cache-Control", "no-store");
    if (provider === "claude") {
      const state = generateOAuthStateNonce(ctx, claudeCookie);
      ctx.body = {
        data: {
          url: await beginClaude(ctx.auth.user.id, state),
          ...(manual ? { manual: true } : {}),
        },
      };
      return;
    }
    if (provider === "antigravity") {
      const userId = ctx.auth.user.id;
      const url = await beginAntigravity(
        userId,
        ctx.auth.user.teamId,
        async (connection) => {
          await AgentCredential.select(userId, {
            provider: "antigravity",
            model: connection.models[0].value,
            apiKey: connection,
          });
        }
      );
      ctx.body = {
        data: {
          url,
          pending: true,
          ...(manual ? { manual: true } : {}),
        },
      };
      return;
    }
    const state = generateOAuthStateNonce(ctx, chatgptCookie);
    ctx.body = {
      data: {
        url: await beginChatGPT(ctx.auth.user.id, state),
        ...(manual ? { manual: true } : {}),
      },
    };
  }
);

router.post(
  "agents.connect.complete",
  session,
  limit,
  validate(schema.completeConnect),
  async (ctx: Context<z.infer<typeof schema.completeConnect>>) => {
    if (env.isCloudHosted) {
      throw AuthorizationError();
    }
    const { user } = ctx.auth;
    const { provider, input } = ctx.input.body;
    ctx.set("Cache-Control", "no-store");

    if (provider === "antigravity") {
      await submitAntigravityCallback(user.id, input);
      ctx.body = { data: await settings(user) };
      return;
    }

    if (provider === "claude") {
      const parsed = parseManualClaudeCallback(input);
      verifyOAuthStateNonce(ctx, claudeCookie, parsed.state);
      const connection = await completeClaude(user.id, parsed);
      if (!connection) {
        throw ValidationError(
          "Could not connect your Claude account. Please try again."
        );
      }
      await AgentCredential.select(user.id, {
        provider: "claude",
        model: connection.models[0].value,
        apiKey: connection,
      });
      ctx.body = { data: await settings(user) };
      return;
    }

    const parsed = parseManualChatGPTCallback(input);
    verifyOAuthStateNonce(ctx, chatgptCookie, parsed.state);
    const connection = await completeChatGPT(user.id, parsed);
    if (!connection) {
      throw ValidationError(
        "Could not connect your ChatGPT plan. Please try again."
      );
    }
    await AgentCredential.select(user.id, {
      provider: "chatgpt",
      model: connection.models[0].value,
      apiKey: connection,
    });
    ctx.body = { data: await settings(user) };
  }
);

// OpenAI requires 127.0.0.1. Return to the configured origin for Outline's session cookie.
router.get(
  "agents.callback",
  validate(schema.callback),
  async (ctx: Context<z.infer<typeof schema.callback>>) => {
    if (!localChatGPT()) {
      throw NotFoundError();
    }
    const url = new URL("/api/agents.complete", env.URL);
    for (const [key, value] of Object.entries(ctx.input.query)) {
      if (value) {
        url.searchParams.set(key, value);
      }
    }
    ctx.set("Referrer-Policy", "no-referrer");
    ctx.redirect(url.href);
  }
);

router.get(
  "agents.complete",
  session,
  limit,
  validate(schema.callback),
  async (ctx: Context<z.infer<typeof schema.callback>>) => {
    verifyOAuthStateNonce(ctx, chatgptCookie, ctx.input.query.state);
    ctx.set("Referrer-Policy", "no-referrer");
    const connection = await completeChatGPT(ctx.auth.user.id, ctx.input.query);
    if (!connection) {
      ctx.redirect("/settings/ai?chatgpt=failed");
      return;
    }
    await AgentCredential.select(ctx.auth.user.id, {
      provider: "chatgpt",
      model: connection.models[0].value,
      apiKey: connection,
    });
    ctx.redirect("/settings/ai");
  }
);

router.get(
  "agents.claude.complete",
  session,
  limit,
  validate(schema.callback),
  async (ctx: Context<z.infer<typeof schema.callback>>) => {
    verifyOAuthStateNonce(ctx, claudeCookie, ctx.input.query.state);
    ctx.set("Referrer-Policy", "no-referrer");
    const connection = await completeClaude(ctx.auth.user.id, ctx.input.query);
    if (!connection) {
      ctx.redirect("/settings/ai?claude=failed");
      return;
    }
    await AgentCredential.select(ctx.auth.user.id, {
      provider: "claude",
      model: connection.models[0].value,
      apiKey: connection,
    });
    ctx.redirect("/settings/ai");
  }
);

router.post("agents.settings", session, async (ctx: Context) => {
  ctx.body = { data: await settings(ctx.auth.user) };
});

router.post("agents.models.refresh", session, limit, async (ctx: Context) => {
  if (env.isCloudHosted) {
    throw AuthorizationError();
  }
  const { user } = ctx.auth;
  await AgentChat.exclusive(user, async () => {
    const current = await AgentCredential.findOne({
      where: { userId: user.id, provider: "chatgpt" },
    });
    const credential = current?.apiKey;
    if (!current || !isChatGPTSession(credential)) {
      throw ValidationError("Connect ChatGPT first.");
    }
    let activeSession = credential;
    let nextModels = credential.models;
    if (credential.expires <= Date.now()) {
      try {
        activeSession = await refreshChatGPT(credential);
        nextModels = activeSession.models;
      } catch (err) {
        if (err instanceof ChatGPTReconnectError) {
          await current.destroy();
          throw ValidationError(err.message);
        }
        throw err;
      }
    } else {
      nextModels = await fetchChatGPTModels(credential.access);
    }
    if (!nextModels.length) {
      throw ValidationError("No compatible ChatGPT models are available.");
    }
    const nextModel = nextModels.some((m) => m.value === current.model)
      ? current.model
      : nextModels[0].value;
    await current.update(
      {
        model: nextModel,
        apiKey: { ...activeSession, models: nextModels },
      },
      { silent: true }
    );
  });
  ctx.body = { data: await settings(user) };
});

router.post(
  "agents.extensions.upload",
  session,
  limit,
  multipart({ maximumFileSize: 2 * 1024 * 1024 }),
  async (ctx: Context) => {
    if (env.isCloudHosted) {
      throw AuthorizationError();
    }
    const { user } = ctx.auth;
    authorize(user, "update", user.team);
    const file = ctx.input.file;
    if (!file) {
      throw ValidationError("Select an extension file to upload.");
    }
    const content = await fs.readFile(file.filepath);
    const fileName = file.originalFilename ?? file.newFilename;
    await installPiExtensionFile(user.teamId, fileName, content);
    ctx.body = { data: await settings(user) };
  }
);

router.post(
  "agents.extensions.install",
  session,
  limit,
  validate(schema.installExtension),
  async (ctx: Context<z.infer<typeof schema.installExtension>>) => {
    if (env.isCloudHosted) {
      throw AuthorizationError();
    }
    const { user } = ctx.auth;
    authorize(user, "update", user.team);
    await installPiExtensionPackage(user.teamId, ctx.input.body.source);
    ctx.body = { data: await settings(user) };
  }
);

router.post(
  "agents.extensions.remove",
  session,
  limit,
  validate(schema.removeExtension),
  async (ctx: Context<z.infer<typeof schema.removeExtension>>) => {
    if (env.isCloudHosted) {
      throw AuthorizationError();
    }
    const { user } = ctx.auth;
    authorize(user, "update", user.team);
    await removePiExtension(user.teamId, ctx.input.body.id);
    ctx.body = { data: await settings(user) };
  }
);

router.post(
  "agents.configure",
  session,
  limit,
  validate(schema.configure),
  async (ctx: Context<z.infer<typeof schema.configure>>) => {
    const { user } = ctx.auth;
    const input = ctx.input.body;
    if ("disconnect" in input) {
      if (input.provider === "chatgpt") {
        await AgentChat.exclusive(user, async () => {
          const current = await AgentCredential.findOne({
            where: { userId: user.id, provider: "chatgpt" },
          });
          const credential = current?.apiKey;
          if (
            isChatGPTSession(credential) &&
            !(await revokeChatGPT(credential))
          ) {
            throw ValidationError(
              "Could not revoke ChatGPT access. Please try again."
            );
          }
          await current?.destroy();
        });
      } else if (input.provider === "claude") {
        await AgentChat.exclusive(user, async () => {
          closeCallbackRedirector(user.id);
          await AgentCredential.destroy({
            where: { userId: user.id, provider: "claude" },
          });
        });
      } else if (input.provider === "antigravity") {
        await AgentChat.exclusive(user, async () => {
          disconnectAntigravity(user.id);
          await AgentCredential.destroy({
            where: { userId: user.id, provider: "antigravity" },
          });
        });
      } else {
        await AgentCredential.destroy({
          where: { userId: user.id, provider: input.provider },
        });
      }
    } else {
      if (input.apiKey !== undefined) {
        if (isOAuthProvider(input.provider)) {
          throw ValidationError("Use account sign-in for this provider.");
        }
        const catalog = await getPiCatalog();
        const keyError = catalog.validateApiKey(input.provider, input.apiKey);
        if (keyError) {
          throw ValidationError(keyError);
        }
      }
      await AgentCredential.select(user.id, input);
    }
    ctx.body = { data: await settings(user) };
  }
);

router.post(
  "agents.list",
  session,
  validate(schema.list),
  async (ctx: Context<z.infer<typeof schema.list>>) => {
    const { user } = ctx.auth;
    const document = await readDocument(user, ctx.input.body.documentId);
    const chats = await AgentChat.findAll({
      where: { userId: user.id, documentId: document.id },
      attributes: ["id", "title", "updatedAt"],
      order: [["updatedAt", "DESC"]],
      limit: 50,
    });
    ctx.body = {
      data: chats.map(({ id, title, updatedAt }) => ({
        id,
        title,
        updatedAt: updatedAt.toISOString(),
      })),
    };
  }
);

router.post(
  "agents.create",
  session,
  limit,
  validate(schema.create),
  async (ctx: Context<z.infer<typeof schema.create>>) => {
    const { user } = ctx.auth;
    const document = await readDocument(user, ctx.input.body.documentId);
    const chat = await AgentChat.create({
      userId: user.id,
      documentId: document.id,
      title: "",
      content: { messages: [] },
    });
    ctx.body = { data: chat.present() };
  }
);

router.post(
  "agents.info",
  session,
  validate(schema.chat),
  async (ctx: Context<z.infer<typeof schema.chat>>) => {
    const { user } = ctx.auth;
    const chat = await AgentChat.ownedBy(user, ctx.input.body.id);
    await readDocument(user, chat.documentId);
    ctx.body = { data: chat.present() };
  }
);

router.post(
  "agents.rename",
  session,
  validate(schema.rename),
  async (ctx: Context<z.infer<typeof schema.rename>>) => {
    const { user } = ctx.auth;
    const chat = await AgentChat.ownedBy(user, ctx.input.body.id);
    await readDocument(user, chat.documentId);
    await chat.update({ title: ctx.input.body.title });
    ctx.body = { data: chat.present() };
  }
);

router.post(
  "agents.delete",
  session,
  validate(schema.chat),
  async (ctx: Context<z.infer<typeof schema.chat>>) => {
    const chat = await AgentChat.ownedBy(ctx.auth.user, ctx.input.body.id);
    await chat.destroy();
    ctx.body = { success: true };
  }
);

router.post(
  "agents.apply",
  session,
  limit,
  validate(schema.apply),
  async (ctx: Context<z.infer<typeof schema.apply>>) => {
    const { user } = ctx.auth;
    const { id, messageCount } = ctx.input.body;
    const data = await AgentChat.exclusive(user, async () => {
      const chat = await AgentChat.ownedBy(user, id);
      const { messages, patch } = chat.current(messageCount);
      if (!patch) {
        throw ValidationError("There is no pending edit.");
      }
      const document = await readDocument(user, chat.documentId);
      authorize(user, "update", document);
      if (patch.lastRevision !== document.revisionCount) {
        throw DocumentConflictError(
          "This document has changed. Ask for a new edit."
        );
      }

      // The client approves a specific turn. It cannot supply or redirect the patch.
      await callDocumentTool(user, document.id, true, "update_document", patch);
      await chat.update({ content: { messages } });
      return chat.present();
    });
    ctx.body = { data };
  }
);

router.post(
  "agents.undo",
  session,
  limit,
  validate(schema.undo),
  async (ctx: Context<z.infer<typeof schema.undo>>) => {
    const { user } = ctx.auth;
    const { id, messageCount } = ctx.input.body;
    const data = await AgentChat.exclusive(user, async () => {
      const chat = await AgentChat.ownedBy(user, id);
      const { undo, ...content } = chat.current(messageCount);
      if (!undo) {
        throw ValidationError("There is no edit to undo.");
      }
      const document = await readDocument(user, chat.documentId);
      authorize(user, "update", document);
      await restoreDocumentContent(user, document.id, undo);
      await chat.update({ content });
      return chat.present();
    });
    ctx.body = { data };
  }
);

router.post(
  "agents.send",
  session,
  limit,
  validate(schema.send),
  async (ctx: Context<z.infer<typeof schema.send>>) => {
    const { user } = ctx.auth;
    const { id, documentId, prompt, messageCount, thinkingLevel, suggest } =
      ctx.input.body;
    const document = await readDocument(user, documentId);
    const connection = await AgentCredential.findOne({
      where: { userId: user.id },
      order: [["updatedAt", "DESC"]],
    });
    if (!connection) {
      throw ValidationError("Connect a provider in settings first.");
    }
    if (
      connection.model !== ctx.input.body.model ||
      connection.provider !== ctx.input.body.provider
    ) {
      throw ValidationError(
        "Your model has changed. Reopen the panel before sending."
      );
    }
    const existing = id ? await AgentChat.ownedBy(user, id) : undefined;
    if (existing && existing.documentId !== document.id) {
      throw NotFoundError();
    }
    if (
      (existing && turnCount(existing.content.messages) >= maxChatTurns) ||
      (!existing && messageCount)
    ) {
      throw ValidationError("Start a new chat.");
    }
    const editable = !!can(user, "update", document);
    const [markdown, tools] = await Promise.all([
      callDocumentTool(user, document.id, false, "fetch", {}),
      listWorkspaceTools(user),
    ]);
    const workspace = { ...tools, documentId: document.id };
    const signal = getClientAbortSignal(ctx.res);
    const extensions = piExtensionsFor(user, connection.provider);
    const stream = streamResponse(ctx, extensions);

    void AgentChat.exclusive(user, async (lockSignal) => {
      const abort = AbortSignal.any([signal, lockSignal]);
      const active = await AgentCredential.findOne({
        where: { userId: user.id },
        order: [["updatedAt", "DESC"]],
      });
      if (
        !active ||
        active.provider !== ctx.input.body.provider ||
        active.model !== ctx.input.body.model
      ) {
        throw new ModelChangedError();
      }
      const messages = existing
        ? (await existing.reload()).current(messageCount).messages
        : [];
      const timestamp = Date.now();

      // The current document after a write, when it can still be read.
      const readCurrent = () =>
        callDocumentTool(user, document.id, false, "fetch", {}).catch(
          () => undefined
        );

      // Suggestions show the agent's name, and are reviewed in the document
      // rather than undone.
      const agentOptions = {
        suggest: !!suggest,
        agentName: providerLabel(active.provider),
      };
      let suggestionCount = 0;

      // Keep the content from before the turn's first edit, so the turn can be undone.
      let undo: UndoSnapshot | undefined;
      const handleEdit = editable
        ? async (edit: DocumentEdit) => {
            abort.throwIfAborted();
            if (suggest) {
              await callDocumentTool(
                user,
                document.id,
                true,
                "update_document",
                edit,
                agentOptions
              );
              suggestionCount++;
              return readCurrent();
            }
            const before =
              undo?.content ?? (await readDocumentContent(document.id));
            await callDocumentTool(
              user,
              document.id,
              true,
              "update_document",
              edit
            );
            undo = {
              content: before,
              lastRevision: await readRevision(document.id),
            };
            return readCurrent();
          }
        : undefined;

      // Writes return the current document, which they may have changed, for edit_document.
      const handleTool = async (name: string, args: unknown) => {
        abort.throwIfAborted();
        const result = await callWorkspaceTool(user, name, args, agentOptions);
        const tool = workspace.tools.find((item) => item.name === name);
        if (!editable || result.isError || tool?.readOnly) {
          return result;
        }
        const current = await readCurrent();
        return current === undefined
          ? result
          : { ...result, document: current };
      };
      const turn = await runAgent(
        {
          ...(await active.resolve(user.teamId)),
          model: active.model,
          document: markdown,
          history: modelHistory(messages),
          prompt,
          editable,
          suggest: editable && !!suggest,
          ...(thinkingLevel ? { thinkingLevel } : {}),
          ...(extensions.length
            ? { agentDir: getLocalAgentDir(user.id), extensions }
            : {}),
          workspace,
        },
        abort,
        (event) => {
          stream.write(JSON.stringify({ event }) + "\n");
        },
        handleEdit,
        handleTool
      );

      abort.throwIfAborted();

      // The prompt is the one the user sent; the worker adds the agent's side.
      const content: ChatContent = {
        messages: [
          ...messages,
          { role: "user", timestamp, content: prompt },
          ...turn.messages.filter((message) => message.role !== "user"),
        ],
        patch:
          editable && turn.patch
            ? { ...turn.patch, lastRevision: document.revisionCount }
            : undefined,
        undo,
        ...(suggestionCount ? { suggestionCount } : {}),
      };
      const chat = existing
        ? await existing.update({
            content,
            ...(existing.title ? {} : { title: chatTitle(prompt) }),
          })
        : await AgentChat.create({
            userId: user.id,
            documentId: document.id,
            title: chatTitle(prompt),
            content,
          });
      return chat.present();
    }).then(
      (chat) => stream.end(JSON.stringify({ chat }) + "\n"),
      (err) => {
        if (!signal.aborted) {
          stream.end(JSON.stringify({ error: userMessage(err) }) + "\n");
        }
      }
    );
  }
);

router.post(
  "agents.rewrite",
  session,
  limit,
  validate(schema.rewrite),
  async (ctx: Context<z.infer<typeof schema.rewrite>>) => {
    const { user } = ctx.auth;
    const { documentId, text, before, after, instruction } = ctx.input.body;
    const document = await readDocument(user, documentId);
    const connection = await AgentCredential.findOne({
      where: { userId: user.id },
      order: [["updatedAt", "DESC"]],
    });
    if (!connection) {
      throw ValidationError("Connect a provider in settings first.");
    }
    const markdown = await callDocumentTool(
      user,
      document.id,
      false,
      "fetch",
      {}
    );
    const signal = getClientAbortSignal(ctx.res);
    const extensions = piExtensionsFor(user, connection.provider);
    const stream = streamResponse(ctx, extensions);

    void (async () => {
      const turn = await runAgent(
        {
          ...(await connection.resolve(user.teamId)),
          model: connection.model,
          document: markdown,
          history: [],
          prompt: rewritePrompt({ text, before, after, instruction }),
          editable: false,
          ...(extensions.length
            ? { agentDir: getLocalAgentDir(user.id), extensions }
            : {}),
        },
        signal,
        (event) => {
          if (
            event.type === "message_update" &&
            event.message.role === "assistant"
          ) {
            stream.write(
              JSON.stringify({ text: assistantText(event.message) }) + "\n"
            );
          }
        }
      );
      const answer = turn.messages.at(-1);
      return answer?.role === "assistant" ? assistantText(answer) : "";
    })().then(
      (rewrite) => stream.end(JSON.stringify({ done: rewrite }) + "\n"),
      (err) => {
        if (!signal.aborted) {
          stream.end(JSON.stringify({ error: userMessage(err) }) + "\n");
        }
      }
    );
  }
);

export default router;

/**
 * Returns the Pi extensions that a turn of the user's provider loads.
 *
 * @param user the user.
 * @param provider the provider of the turn.
 * @returns the paths of the extensions.
 */
function piExtensionsFor(user: User, provider: string) {
  if (env.isCloudHosted) {
    return [];
  }
  const extensions = [...getWorkspacePiExtensions(user.teamId)];
  if (provider === "antigravity") {
    const antigravityExt = antigravityExtensionPath(user.teamId);
    if (antigravityExt && !extensions.includes(antigravityExt)) {
      extensions.push(antigravityExt);
    }
  }
  return extensions;
}

/**
 * Returns the message to show for a failed turn. Errors of the provider are
 * not shown, they can hold credentials.
 *
 * @param err the error of the turn.
 * @returns the message.
 */
function userMessage(err: unknown) {
  return err instanceof ModelChangedError ||
    err instanceof ChatGPTReconnectError ||
    err instanceof ClaudeReconnectError ||
    err instanceof AntigravityReconnectError ||
    err instanceof ProviderLimitError
    ? err.message
    : "Could not finish the response. Check your provider settings and try again.";
}

/**
 * Returns the prompt that asks the model to rewrite a passage of the document.
 *
 * @param options the passage in Markdown, the text around it in its blocks,
 * and how to rewrite it.
 * @returns the prompt.
 */
function rewritePrompt({
  text,
  before = "",
  after = "",
  instruction,
}: {
  text: string;
  before?: string;
  after?: string;
  instruction: string;
}) {
  return [
    `Rewrite the passage below. ${instruction}`,
    "The passage is a selection and can start or end in the middle of a sentence. Rewrite only its words: the text around it stays as it is, so the new passage must fit between them. Do not complete it.",
    "Reply with only the new passage in Markdown, without comments, quotes or code fences. Do not edit the document.",
    "",
    `<before>${before}</before>`,
    "<passage>",
    text,
    "</passage>",
    `<after>${after}</after>`,
  ].join("\n");
}

/**
 * Returns the text of an assistant message.
 *
 * @param message the message.
 * @returns the text, without leading and trailing whitespace.
 */
function assistantText(message: PiAssistantMessage) {
  return message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
}

/**
 * Makes the response a stream of JSON lines, for a turn of the model.
 *
 * @param ctx the request context.
 * @param extensions the Pi extensions that the turn loads.
 * @returns the stream to write the lines to.
 */
function streamResponse(ctx: Context<unknown>, extensions: string[]) {
  const stream = new PassThrough();

  // A provider can take longer than the default socket timeout to start streaming.
  ctx.res.setTimeout(extensions.length ? 190_000 : 130_000);
  ctx.set("Cache-Control", "no-store");
  ctx.set("X-Accel-Buffering", "no");
  ctx.type = "application/x-ndjson";
  ctx.body = stream;
  return stream;
}

class ModelChangedError extends Error {
  constructor() {
    super("Your model has changed. Reopen the panel before sending.");
    this.name = "ModelChangedError";
  }
}

/**
 * Counts the prompts of a chat.
 *
 * @param messages the chat's messages.
 * @returns the number of user messages.
 */
function turnCount(messages: AgentMessage[]) {
  return messages.filter((message) => message.role === "user").length;
}

/**
 * Selects the earlier messages the model sees: the newest prompts and answers
 * with text, without reasoning-only steps or tool results.
 *
 * @param messages the chat's messages.
 * @returns up to 12 messages.
 */
function modelHistory(messages: AgentMessage[]) {
  return messages
    .filter(
      (message) =>
        message.role === "user" ||
        (message.role === "assistant" &&
          message.content.some((part) => part.type === "text" && part.text))
    )
    .slice(-12);
}

/**
 * Titles a chat with the first line the user wrote, skipping quoted passages.
 *
 * @param prompt the first message.
 * @returns the chat title.
 */
function chatTitle(prompt: string) {
  const line = selectionLabels(prompt)
    .split("\n")
    .map((value) => value.trim())
    .find((value) => value && !value.startsWith(">"));
  return (line ?? selectionLabels(prompt).replace(/^>\s?/gm, "").trim()).slice(
    0,
    80
  );
}

async function readDocument(user: User, id: string) {
  const document = await Document.findByPk(id, {
    userId: user.id,
    rejectOnEmpty: true,
  });
  authorize(user, "read", document);
  return document;
}
