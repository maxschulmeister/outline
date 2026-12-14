// @vitest-isolate true
import childProcess, { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import FormData from "form-data";
import { Response } from "node-fetch";
import env from "@server/env";
import { buildAdmin, buildDocument, buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import * as http from "@server/utils/fetch";
import type { PiAssistantMessage } from "@assistant-ui/react-pi";
import { AgentCredential } from "../AgentCredential";
import { closeCallbackRedirector } from "../claude";
import { getLocalAgentDir, getWorkspaceExtensionsDir } from "../piExtensions";
import * as runner from "../runner";

const server = getTestServer();

function mockAssistantMessage(
  text: string,
  meta: Pick<PiAssistantMessage, "api" | "provider" | "model">
): PiAssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    ...meta,
    stopReason: "stop",
    timestamp: Date.now(),
    usage: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
      },
    },
  };
}

let tempRoot: string;

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "outline-agent-test-"));
  process.env.PI_OUTLINE_AGENT_ROOT = tempRoot;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.PI_OUTLINE_AGENT_ROOT;
  delete process.env.PI_ANTIGRAVITY_EXTENSION_PATH;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("Self-hosted VPS Pi extensions and provider logins", () => {
  it("blocks Claude, Antigravity, and Pi extensions on hosted instances", async () => {
    const admin = await buildAdmin();
    expect(
      (
        await server.post("/api/agents.connect", admin, {
          body: { provider: "claude" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await server.post("/api/agents.connect", admin, {
          body: { provider: "antigravity" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await server.post("/api/agents.extensions.install", admin, {
          body: { source: "npm:pi-antigravity-acp-provider" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await server.post("/api/agents.extensions.remove", admin, {
          body: { id: "file:web.ts" },
        })
      ).status
    ).toBe(403);
    const form = new FormData();
    form.append("file", Buffer.from("export default () => {};\n"), "web.ts");
    expect(
      (
        await server.post("/api/agents.extensions.upload", admin, {
          headers: form.getHeaders(),
          body: form,
        })
      ).status
    ).toBe(403);
  });

  it("uploads extension files, installs npm/git packages on a VPS, rejects local paths, and requires admin", async () => {
    env.URL = "https://docs.example.com";
    const admin = await buildAdmin();
    const member = await buildUser({ teamId: admin.teamId });
    const outsider = await buildUser();

    // Non-admins cannot manage Pi extensions on a self-hosted VPS.
    const memberSettings = (
      await (await server.post("/api/agents.settings", member)).json()
    ).data;
    expect(memberSettings.canConfigureExtensions).toBeUndefined();
    expect(
      (
        await server.post("/api/agents.extensions.install", member, {
          body: { source: "npm:pi-antigravity-acp-provider" },
        })
      ).status
    ).toBe(403);

    const initial = (
      await (await server.post("/api/agents.settings", admin)).json()
    ).data;
    expect(initial.canConfigureExtensions).toBe(true);
    expect(initial.canConnectClaude).toBe(true);
    expect(initial.canConnectChatGPT).toBe(true);
    expect(initial.canConnectAntigravity).toBeUndefined();
    expect(initial.extensions).toEqual([]);

    // Local filesystem paths, loopback URLs, and credential-bearing URLs must be rejected.
    for (const localPath of [
      "/etc/passwd",
      "~/.pi/agent/extensions/web.ts",
      "./local.ts",
      "file:///tmp/ext.ts",
      "-e builtin:mcp",
      "http://[::1]/example/repo",
      "https://ghp_secret@github.com/example/private",
      "https://user:pass@github.com/example/private",
      "http://user@github.com/example/private",
      "ssh://git:secret@github.com/example/private",
    ]) {
      const rejected = await server.post(
        "/api/agents.extensions.install",
        admin,
        {
          body: { source: localPath },
        }
      );
      expect(rejected.status).toBe(400);
    }

    // Disallowed file types are rejected on upload.
    const badForm = new FormData();
    badForm.append("file", Buffer.from("#!/bin/sh\n"), "evil.sh");
    expect(
      (
        await server.post("/api/agents.extensions.upload", admin, {
          headers: badForm.getHeaders(),
          body: badForm,
        })
      ).status
    ).toBe(400);

    // Upload a valid TypeScript Pi extension file.
    const uploadForm = new FormData();
    uploadForm.append(
      "file",
      Buffer.from("export default function () {}\n"),
      "web.ts"
    );
    const uploadedRes = await server.post(
      "/api/agents.extensions.upload",
      admin,
      {
        headers: uploadForm.getHeaders(),
        body: uploadForm,
      }
    );
    expect(uploadedRes.status).toBe(200);
    const uploaded = (await uploadedRes.json()).data;
    expect(uploaded.extensions).toEqual([
      {
        id: "file:web.ts",
        kind: "file",
        name: "web.ts",
        source: "web.ts",
      },
    ]);
    const savedFilePath = path.join(
      getWorkspaceExtensionsDir(admin.teamId),
      "extensions",
      "web.ts"
    );
    expect(fs.existsSync(savedFilePath)).toBe(true);
    expect(JSON.stringify(uploaded)).not.toContain(tempRoot);

    // Install an npm package (Antigravity provider) and a git repo via mocked packageWorker.
    const forkSpy = vi.spyOn(childProcess, "fork").mockImplementation(() => {
      const child = new ChildProcess();
      child.kill = vi.fn(() => true);
      child.send = vi.fn((message: unknown) => {
        const req = message as {
          action: "install" | "remove";
          agentDir: string;
          source: string;
        };
        if (req.action === "install") {
          const targetDir = req.source.startsWith("npm:")
            ? path.join(
                req.agentDir,
                "npm",
                "node_modules",
                "pi-antigravity-acp-provider"
              )
            : path.join(req.agentDir, "git", "github.com", "example", "pi-ext");
          fs.mkdirSync(targetDir, { recursive: true });
          fs.writeFileSync(
            path.join(targetDir, "package.json"),
            JSON.stringify({
              name: req.source.startsWith("npm:")
                ? "pi-antigravity-acp-provider"
                : "pi-ext",
            })
          );
          queueMicrotask(() => {
            child.emit("message", { ok: true, installedPath: targetDir });
            child.emit("exit", 0, null);
          });
        } else {
          queueMicrotask(() => {
            child.emit("message", { ok: true });
            child.emit("exit", 0, null);
          });
        }
        return true;
      });
      return child;
    });

    const npmRes = await server.post("/api/agents.extensions.install", admin, {
      body: { source: "pi-antigravity-acp-provider" },
    });
    expect(npmRes.status).toBe(200);
    const afterNpm = (await npmRes.json()).data;
    expect(afterNpm.canConnectAntigravity).toBe(true);
    expect(afterNpm.extensions).toEqual([
      { id: "file:web.ts", kind: "file", name: "web.ts", source: "web.ts" },
      {
        id: "npm:npm:pi-antigravity-acp-provider",
        kind: "npm",
        name: "pi-antigravity-acp-provider",
        source: "npm:pi-antigravity-acp-provider",
      },
    ]);

    // Other members in the same workspace inherit the installed extensions, while other workspaces remain isolated.
    const memberAfterInstall = (
      await (await server.post("/api/agents.settings", member)).json()
    ).data;
    expect(memberAfterInstall.canConfigureExtensions).toBeUndefined();
    expect(memberAfterInstall.canConnectAntigravity).toBe(true);
    expect(memberAfterInstall.extensions).toEqual(afterNpm.extensions);

    const outsiderSettings = (
      await (await server.post("/api/agents.settings", outsider)).json()
    ).data;
    expect(outsiderSettings.canConnectAntigravity).toBeUndefined();
    expect(outsiderSettings.extensions).toEqual([]);

    const gitRes = await server.post("/api/agents.extensions.install", admin, {
      body: { source: "https://github.com/example/pi-ext" },
    });
    expect(gitRes.status).toBe(200);
    expect((await gitRes.json()).data.extensions).toContainEqual({
      id: "git:https://github.com/example/pi-ext",
      kind: "git",
      name: "pi-ext",
      source: "https://github.com/example/pi-ext",
    });

    // Remove the uploaded file and npm package.
    const rmFile = await server.post("/api/agents.extensions.remove", admin, {
      body: { id: "file:web.ts" },
    });
    expect(rmFile.status).toBe(200);
    expect(fs.existsSync(savedFilePath)).toBe(false);

    const rmNpm = await server.post("/api/agents.extensions.remove", admin, {
      body: { id: "npm:npm:pi-antigravity-acp-provider" },
    });
    expect(rmNpm.status).toBe(200);
    const afterRemove = (await rmNpm.json()).data;
    expect(afterRemove.canConnectAntigravity).toBeUndefined();
    expect(forkSpy).toHaveBeenCalled();

    const memberAfterRemove = (
      await (await server.post("/api/agents.settings", member)).json()
    ).data;
    expect(memberAfterRemove.canConnectAntigravity).toBeUndefined();
  });

  it("preserves SSH usernames and serializes concurrent workspace extension installs", async () => {
    env.URL = "https://docs.example.com";
    const admin = await buildAdmin();

    vi.spyOn(childProcess, "fork").mockImplementation(() => {
      const child = new ChildProcess();
      child.kill = vi.fn(() => true);
      child.send = vi.fn((message: unknown) => {
        const req = message as {
          action: "install" | "remove";
          agentDir: string;
          source: string;
        };
        const name = req.source.includes("ssh-ext") ? "ssh-ext" : "second-ext";
        const targetDir = req.source.startsWith("npm:")
          ? path.join(req.agentDir, "npm", "node_modules", name)
          : path.join(req.agentDir, "git", "github.com", "example", name);
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(
          path.join(targetDir, "package.json"),
          JSON.stringify({ name })
        );
        setTimeout(() => {
          child.emit("message", { ok: true, installedPath: targetDir });
          child.emit("exit", 0, null);
        }, 20);
        return true;
      });
      return child;
    });

    const [sshRes, npmRes] = await Promise.all([
      server.post("/api/agents.extensions.install", admin, {
        body: { source: "ssh://git@github.com/example/ssh-ext" },
      }),
      server.post("/api/agents.extensions.install", admin, {
        body: { source: "npm:second-ext" },
      }),
    ]);

    expect(sshRes.status).toBe(200);
    expect(npmRes.status).toBe(200);

    const settingsRes = await server.post("/api/agents.settings", admin);
    const settingsData = (await settingsRes.json()).data;
    expect(settingsData.extensions).toEqual(
      expect.arrayContaining([
        {
          id: "git:ssh://git@github.com/example/ssh-ext",
          kind: "git",
          name: "ssh-ext",
          source: "ssh://git@github.com/example/ssh-ext",
        },
        {
          id: "npm:npm:second-ext",
          kind: "npm",
          name: "second-ext",
          source: "npm:second-ext",
        },
      ])
    );

    const workspaceDir = getWorkspaceExtensionsDir(admin.teamId);
    const leftoverTempFiles = fs
      .readdirSync(workspaceDir)
      .filter((entry) => entry.endsWith(".tmp"));
    expect(leftoverTempFiles).toEqual([]);
  });

  it("completes manual Claude OAuth on a remote VPS and always runs built-in plus uploaded extensions", async () => {
    env.URL = "https://docs.example.com";
    const admin = await buildAdmin();
    const document = await buildDocument({
      userId: admin.id,
      teamId: admin.teamId,
      text: "VPS document text.",
    });

    const uploadForm = new FormData();
    uploadForm.append(
      "file",
      Buffer.from("export default function () {}\n"),
      "custom.ts"
    );
    expect(
      (
        await server.post("/api/agents.extensions.upload", admin, {
          headers: uploadForm.getHeaders(),
          body: uploadForm,
        })
      ).status
    ).toBe(200);

    const start = await server.post("/api/agents.connect", admin, {
      body: { provider: "claude" },
    });
    expect(start.status).toBe(200);
    const startData = (await start.json()).data;
    expect(startData.manual).toBe(true);
    const authUrl = new URL(startData.url);
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "https://platform.claude.com/oauth/code/callback"
    );
    const state = authUrl.searchParams.get("state");
    expect(state).toBeTruthy();

    vi.spyOn(http, "default").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: "sk-ant-oat01-vps",
          refresh_token: "sk-ant-ort01-vps",
          expires_in: 3600,
        })
      )
    );

    const completeRes = await server.post(
      "/api/agents.connect.complete",
      admin,
      {
        headers: { Cookie: `claudeOAuthNonce=${state}` },
        body: { provider: "claude", input: `manual-code-1#${state}` },
      }
    );
    expect(completeRes.status).toBe(200);
    expect((await completeRes.json()).data.connected).toEqual(["claude"]);

    const runAgent = vi.spyOn(runner, "runAgent").mockResolvedValue({
      messages: [
        mockAssistantMessage("VPS summary", {
          api: "anthropic-messages",
          provider: "anthropic",
          model: "claude-sonnet-4-6",
        }),
      ],
    });

    const workspaceCustomExt = path.join(
      getWorkspaceExtensionsDir(admin.teamId),
      "extensions",
      "custom.ts"
    );
    const send = await server.post("/api/agents.send", admin, {
      body: {
        documentId: document.id,
        provider: "claude",
        model: "claude-sonnet-4-6",
        prompt: "Summarize",
        messageCount: 0,
      },
    });
    expect(send.status).toBe(200);
    await send.text();
    expect(runAgent.mock.calls[0][0]).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      apiKey: "sk-ant-oat01-vps",
      agentDir: getLocalAgentDir(admin.id),
      extensions: [
        "builtin:mcp",
        "builtin:codemode",
        "builtin:tool-search",
        workspaceCustomExt,
      ],
    });

    // A member in the same workspace uses their own credentials and agentDir, with the shared workspace extensions.
    const member = await buildUser({ teamId: admin.teamId });
    await AgentCredential.select(member.id, {
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      apiKey: "sk-ant-api03-member-key",
    });
    const memberSend = await server.post("/api/agents.send", member, {
      body: {
        documentId: document.id,
        provider: "anthropic",
        model: "claude-sonnet-4-6",
        prompt: "Summarize for member",
        messageCount: 0,
      },
    });
    expect(memberSend.status).toBe(200);
    await memberSend.text();
    expect(runAgent.mock.calls[1][0]).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      apiKey: "sk-ant-api03-member-key",
      agentDir: getLocalAgentDir(member.id),
      extensions: [
        "builtin:mcp",
        "builtin:codemode",
        "builtin:tool-search",
        workspaceCustomExt,
      ],
    });
  });

  it("connects Claude via localhost loopback PKCE callback, refreshes tokens, and passes built-in extensions", async () => {
    env.URL = "http://localhost:3000";
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Original text.",
    });

    const start = await server.post("/api/agents.connect", user, {
      body: { provider: "claude" },
    });
    expect(start.status).toBe(200);
    const startBody = (await start.json()).data;
    expect(startBody.manual).toBeUndefined();
    const authUrl = new URL(startBody.url);
    expect(authUrl.origin).toBe("https://claude.ai");
    expect(authUrl.pathname).toBe("/oauth/authorize");
    const state = authUrl.searchParams.get("state");
    const redirectUri = authUrl.searchParams.get("redirect_uri");
    const challenge = authUrl.searchParams.get("code_challenge");
    expect(state).toBeTruthy();
    expect(redirectUri).toMatch(/^http:\/\/localhost:\d+\/callback$/);

    // Hit the ephemeral loopback redirector like Anthropic's browser redirect.
    const loopback = await globalThis.fetch(
      `${redirectUri}?state=${encodeURIComponent(state!)}&code=auth-code-1`,
      { redirect: "manual" }
    );
    expect(loopback.status).toBe(302);
    expect(loopback.headers.get("referrer-policy")).toBe("no-referrer");
    const next = new URL(loopback.headers.get("location") ?? "");
    expect(next.origin).toBe("http://localhost:3000");
    expect(next.pathname).toBe("/api/agents.claude.complete");

    const fetchMock = vi
      .spyOn(http, "default")
      .mockImplementation(async (endpoint, init) => {
        expect(endpoint).toBe("https://platform.claude.com/v1/oauth/token");
        assert(typeof init?.body === "string");
        const body = JSON.parse(init.body);
        if (body.grant_type === "authorization_code") {
          expect(body.code).toBe("auth-code-1");
          expect(body.state).toBe(state);
          expect(body.redirect_uri).toBe(redirectUri);
          expect(
            createHash("sha256").update(body.code_verifier).digest("base64url")
          ).toBe(challenge);
          return new Response(
            JSON.stringify({
              access_token: "sk-ant-oat01-initial",
              refresh_token: "sk-ant-ort01-initial",
              expires_in: 60,
            })
          );
        }
        expect(body.grant_type).toBe("refresh_token");
        expect(body.refresh_token).toBe("sk-ant-ort01-initial");
        return new Response(
          JSON.stringify({
            access_token: "sk-ant-oat01-refreshed",
            refresh_token: "sk-ant-ort01-refreshed",
            expires_in: 3600,
          })
        );
      });

    const cookie = { Cookie: `claudeOAuthNonce=${state}` };
    const completed = await server.get(next.pathname + next.search, user, {
      redirect: "manual",
      headers: cookie,
    });
    expect(completed.status).toBe(302);
    expect(completed.headers.get("location")).toBe(
      server.address + "/settings/ai"
    );

    // Replaying the same callback state must fail because GETDEL consumed it.
    const replay = await server.get(next.pathname + next.search, user, {
      redirect: "manual",
      headers: cookie,
    });
    expect(replay.status).toBe(403);

    const settingsRes = await server.post("/api/agents.settings", user);
    const settings = (await settingsRes.json()).data;
    expect(settings).toMatchObject({
      canConnectClaude: true,
      provider: "claude",
      model: "claude-sonnet-4-6",
      connected: ["claude"],
      claude: {
        models: expect.arrayContaining([
          expect.objectContaining({
            value: "claude-sonnet-4-6",
            label: "Claude Sonnet 4.6",
            thinkingLevels: expect.arrayContaining(["off", "medium", "high"]),
          }),
        ]),
      },
    });
    expect(JSON.stringify(settings)).not.toContain("sk-ant-o");

    // Token expired immediately (60s < 5m skew), so sending refreshes it first.
    const runAgent = vi.spyOn(runner, "runAgent").mockResolvedValue({
      messages: [
        mockAssistantMessage("Summary", {
          api: "anthropic-messages",
          provider: "anthropic",
          model: "claude-sonnet-4-6",
        }),
      ],
    });
    const send = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: "claude",
        model: "claude-sonnet-4-6",
        prompt: "Summarize",
        messageCount: 0,
      },
    });
    expect(send.status).toBe(200);
    await send.text();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(runAgent.mock.calls[0][0]).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      apiKey: "sk-ant-oat01-refreshed",
      agentDir: getLocalAgentDir(user.id),
      extensions: ["builtin:mcp", "builtin:codemode", "builtin:tool-search"],
    });

    // Terminal 400 invalid_grant on refresh destroys the dead Claude connection.
    await AgentCredential.select(user.id, {
      provider: "claude",
      model: "claude-sonnet-4-6",
      apiKey: {
        type: "claude_oauth",
        access: "sk-ant-oat01-expired",
        refresh: "sk-ant-ort01-revoked",
        expires: Date.now() - 1000,
        models: [{ value: "claude-sonnet-4-6", label: "claude-sonnet-4-6" }],
      },
    });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })
    );
    const failedSend = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: "claude",
        model: "claude-sonnet-4-6",
        prompt: "Retry",
        messageCount: 0,
      },
    });
    expect(await failedSend.text()).toContain(
      "Reconnect Claude in AI settings"
    );
    const afterDead = await server.post("/api/agents.settings", user);
    expect((await afterDead.json()).data.connected).toEqual([]);
    closeCallbackRedirector(user.id);
  });

  it("connects Antigravity on a VPS via manual callback submission, resolves turns, and disconnects cleanly", async () => {
    env.URL = "https://docs.example.com";
    const fakeExtension = path.join(tempRoot, "pi-antigravity-acp-provider");
    fs.mkdirSync(fakeExtension, { recursive: true });
    process.env.PI_ANTIGRAVITY_EXTENSION_PATH = fakeExtension;

    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      text: "Draft content.",
    });

    const child = new ChildProcess();
    const sendSpy = vi.fn(() => true);
    child.send = sendSpy;
    vi.spyOn(child, "kill").mockReturnValue(true);
    const fork = vi.spyOn(childProcess, "fork").mockReturnValue(child);

    const startPromise = server.post("/api/agents.connect", user, {
      body: { provider: "antigravity" },
    });

    await vi.waitFor(() => expect(fork).toHaveBeenCalledTimes(1));
    const [, , forkOptions] = fork.mock.calls[0];
    expect(forkOptions?.env?.PI_CODING_AGENT_DIR).toBe(
      getLocalAgentDir(user.id)
    );
    expect(forkOptions?.env?.PI_ANTIGRAVITY_ACP_OAUTH_MODE).toBe("manual");

    child.emit("message", {
      type: "auth_url",
      url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test",
    });

    const startRes = await startPromise;
    expect(startRes.status).toBe(200);
    expect((await startRes.json()).data).toEqual({
      url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test",
      pending: true,
      manual: true,
    });

    // Simulate Antigravity saving acp_token.json once manual callback is relayed.
    const tokenDir = path.join(
      getLocalAgentDir(user.id),
      "antigravity-acp-provider",
      "gemini",
      "antigravity-acp"
    );
    fs.mkdirSync(tokenDir, { recursive: true });
    const tokenPath = path.join(tokenDir, "acp_token.json");
    fs.writeFileSync(
      tokenPath,
      JSON.stringify({ refresh_token: "google-refresh-token" })
    );

    const completePromise = server.post("/api/agents.connect.complete", user, {
      body: {
        provider: "antigravity",
        input: "http://127.0.0.1:43210/callback?code=g-code&state=g-state",
      },
    });

    await vi.waitFor(() =>
      expect(sendSpy).toHaveBeenCalledWith({
        type: "submit_callback",
        input: "http://127.0.0.1:43210/callback?code=g-code&state=g-state",
      })
    );

    child.emit("message", {
      type: "complete",
      marker: "antigravity-acp-google-login:test-marker",
      models: [
        { value: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
        { value: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
      ],
    });
    child.emit("exit", 0, null);

    const completeRes = await completePromise;
    expect(completeRes.status).toBe(200);
    const completeData = (await completeRes.json()).data;
    expect(completeData.connected).toContain("antigravity");
    expect(completeData.provider).toBe("antigravity");
    expect(completeData.model).toBe("gemini-3.8-flash");

    const runAgent = vi.spyOn(runner, "runAgent").mockResolvedValue({
      messages: [
        mockAssistantMessage("Done", {
          api: "antigravity-acp",
          provider: "antigravity-acp",
          model: "gemini-3.8-flash",
        }),
      ],
    });

    const send = await server.post("/api/agents.send", user, {
      body: {
        documentId: document.id,
        provider: "antigravity",
        model: "gemini-3.8-flash",
        prompt: "Hello",
        messageCount: 0,
      },
    });
    expect(send.status).toBe(200);
    await send.text();
    expect(runAgent.mock.calls[0][0]).toMatchObject({
      provider: "antigravity-acp",
      model: "gemini-3.8-flash",
      apiKey: "antigravity-acp-google-login:test-marker",
      agentDir: getLocalAgentDir(user.id),
      extensions: [
        "builtin:mcp",
        "builtin:codemode",
        "builtin:tool-search",
        fakeExtension,
      ],
    });

    // Disconnecting removes both the database row and the isolated acp_token.json.
    const disconnect = await server.post("/api/agents.configure", user, {
      body: { provider: "antigravity", disconnect: true },
    });
    expect(disconnect.status).toBe(200);
    expect((await disconnect.json()).data.connected).toEqual([]);
    expect(fs.existsSync(tokenPath)).toBe(false);
  });
});
