// @vitest-isolate true
import { createHash, generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { Response } from "node-fetch";
import env from "@server/env";
import { buildDocument, buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import * as http from "@server/utils/fetch";
import { MutexLock } from "@server/utils/MutexLock";
import { AgentCredential } from "../AgentCredential";
import * as runner from "../runner";

const server = getTestServer();
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const clientId = "oaiapp_test";
const access = "personal-access-token";
const refresh = "personal-refresh-token";

afterEach(() => vi.restoreAllMocks());

it("does not offer local plan sign-in on a hosted instance", async () => {
  const user = await buildUser();
  expect((await server.post("/api/agents.connect", user)).status).toBe(403);
});

it("returns to AI settings without connecting when the plan grant is missing", async () => {
  env.URL = "http://localhost:3000";
  const user = await buildUser();
  const start = await server.post("/api/agents.connect", user);
  const state = new URL((await start.json()).data.url).searchParams.get(
    "state"
  );
  const request = vi.spyOn(http, "default").mockResolvedValue(
    new Response(
      JSON.stringify({
        scope: "openid",
        access_token: access,
        refresh_token: refresh,
        expires_in: 3600,
      })
    )
  );
  const response = await server.get(
    `/api/agents.complete?state=${state}&code=one&client_id=${clientId}`,
    user,
    { redirect: "manual", headers: { Cookie: "chatgptOAuthNonce=" + state } }
  );
  expect(response.headers.get("location")).toBe(
    server.address + "/settings/ai?chatgpt=failed"
  );
  expect(request).toHaveBeenCalledTimes(1);
  const settings = await server.post("/api/agents.settings", user);
  expect((await settings.json()).data.connected).toEqual([]);
});

it("connects the local user's ChatGPT plan, rotates credentials for Pi, and revokes on disconnect", async () => {
  env.URL = "http://localhost:3000";
  const user = await buildUser();
  const peer = await buildUser({ teamId: user.teamId });
  const start = await server.post("/api/agents.connect", user);
  expect(start.status).toBe(200);
  const url = new URL((await start.json()).data.url);
  expect(url.origin).toBe("https://auth.openai.com");
  const params = url.searchParams;
  expect(params.get("client_id")).toBe("dynamic_agent_client");
  expect(params.get("redirect_uri")).toBe(
    "http://127.0.0.1:3000/api/agents.callback"
  );
  expect(params.get("ext_agent_host_id")).toMatch(/^urn:uuid:/);
  expect(params.get("scope")).toContain("chatgpt.tokens.use.direct");
  const state = params.get("state");
  const cookie = { Cookie: "chatgptOAuthNonce=" + state };
  const path =
    "/api/agents.callback?state=" + state + "&code=one&client_id=" + clientId;
  const redirect = await server.get(path, { redirect: "manual" });
  expect(redirect.status).toBe(302);
  const next = new URL(redirect.headers.get("location") ?? "");
  expect(next.origin).toBe("http://localhost:3000");
  const complete = next.pathname + next.search;
  const opts = { redirect: "manual", headers: cookie } as const;
  const request = vi
    .spyOn(http, "default")
    .mockImplementation(async (endpoint, init) => {
      const json = (body: object) => new Response(JSON.stringify(body));
      if (endpoint.endsWith("/jwks.json")) {
        return json({
          keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test" }],
        });
      }
      if (endpoint.endsWith("/models")) {
        return json({
          models: [
            { visibility: "hide", slug: "gpt-5.4", display_name: "Hidden" },
            { visibility: "list", slug: "gpt-6.1-sol", display_name: "Sol" },
          ],
        });
      }
      const body = init?.body;
      assert(body instanceof URLSearchParams);
      expect(body.get("client_id")).toBe(clientId);
      if (endpoint.endsWith("/revoke")) {
        return new Response("");
      }
      const rotate = body.get("grant_type") === "refresh_token";
      if (!rotate) {
        expect(
          createHash("sha256")
            .update(body.get("code_verifier") ?? "")
            .digest("base64url")
        ).toBe(params.get("code_challenge"));
      }
      return json({
        scope: "resource.invoke chatgpt.tokens.use.direct",
        access_token: rotate ? access + "-new" : access,
        refresh_token: rotate ? refresh + "-new" : refresh,
        expires_in: rotate ? 3600 : 30,
        id_token: jwt.sign(
          { nonce: params.get("nonce"), email: "me@example.com" },
          privateKey.export({ format: "pem", type: "pkcs8" }),
          {
            algorithm: "RS256",
            keyid: "test",
            audience: clientId,
            issuer: "https://auth.openai.com",
            subject: "user",
            expiresIn: "5m",
          }
        ),
      });
    });
  const denied = await server.get(complete, peer, opts);
  expect(denied.status).toBeGreaterThanOrEqual(400);
  expect(request).not.toHaveBeenCalled();
  const result = await server.get(complete, user, opts);
  expect(result.headers.get("location")).toBe(server.address + "/settings/ai");
  const replay = await server.get(complete, user, opts);
  expect(replay.status).toBeGreaterThanOrEqual(400);
  const settings = await (
    await server.post("/api/agents.settings", user)
  ).json();
  expect(settings.data).toMatchObject({
    provider: "chatgpt",
    model: "gpt-6.1-sol",
    chatgpt: {
      email: "me@example.com",
      models: [{ value: "gpt-6.1-sol", label: "Sol" }],
    },
  });
  expect(JSON.stringify(settings)).not.toContain(access);
  expect(JSON.stringify(settings)).not.toContain(refresh);
  const other = await (await server.post("/api/agents.settings", peer)).json();
  expect(other.data.connected).toEqual([]);
  const run = vi
    .spyOn(runner, "runAgent")
    .mockRejectedValue(new Error("offline"));
  const doc = await buildDocument({ userId: user.id, teamId: user.teamId });
  const send = await server.post("/api/agents.send", user, {
    body: {
      documentId: doc.id,
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      prompt: "Hello",
      messageCount: 0,
    },
  });
  await send.text();
  expect(run.mock.calls[0][0]).toMatchObject({
    provider: "openai",
    apiKey: access + "-new",
  });
  expect(JSON.stringify(run.mock.calls[0][0])).not.toContain(refresh);
  const disconnect = await server.post("/api/agents.configure", user, {
    body: { provider: "chatgpt", disconnect: true },
  });
  expect((await disconnect.json()).data.connected).toEqual([]);
  const revoke = request.mock.calls.find(([url]) => url.endsWith("/revoke"));
  const body = revoke?.[1]?.body;
  assert(body instanceof URLSearchParams);
  expect(body.get("token")).toBe(refresh + "-new");
});

it.each([
  {
    name: "clears dead ChatGPT credentials on terminal refresh failure",
    status: 400,
    payload: { error: "invalid_grant" },
    connected: [] as string[],
    message: "Your ChatGPT session expired. Reconnect ChatGPT in AI settings.",
  },
  {
    name: "keeps ChatGPT credentials on temporary refresh failure",
    status: 503,
    payload: { error: "temporarily_unavailable" },
    connected: ["chatgpt"],
    message:
      "Could not finish the response. Check your provider settings and try again.",
  },
])("$name", async ({ status, payload, connected, message }) => {
  env.URL = "http://localhost:3000";
  const user = await buildUser();
  const doc = await buildDocument({ userId: user.id, teamId: user.teamId });
  await AgentCredential.select(user.id, {
    provider: "chatgpt",
    model: "gpt-6.1-sol",
    apiKey: {
      clientId,
      subject: "user",
      email: "me@example.com",
      models: [{ value: "gpt-6.1-sol", label: "Sol" }],
      access,
      refresh,
      expires: Date.now() - 1000,
    },
  });
  vi.spyOn(http, "default").mockResolvedValue(
    new Response(JSON.stringify(payload), { status })
  );
  const run = vi.spyOn(runner, "runAgent");
  const send = await server.post("/api/agents.send", user, {
    body: {
      documentId: doc.id,
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      prompt: "Hello",
      messageCount: 0,
    },
  });
  expect(JSON.parse((await send.text()).trim())).toEqual({ error: message });
  expect(run).not.toHaveBeenCalled();
  const settings = await (
    await server.post("/api/agents.settings", user)
  ).json();
  expect(settings.data.connected).toEqual(connected);
});

it("does not revoke or delete ChatGPT credentials while a turn is in flight", async () => {
  env.URL = "http://localhost:3000";
  const user = await buildUser();
  const doc = await buildDocument({ userId: user.id, teamId: user.teamId });
  await AgentCredential.select(user.id, {
    provider: "chatgpt",
    model: "gpt-6.1-sol",
    apiKey: {
      clientId,
      subject: "user",
      email: "me@example.com",
      models: [{ value: "gpt-6.1-sol", label: "Sol" }],
      access,
      refresh,
      expires: Date.now() + 60_000,
    },
  });
  let started = () => {};
  let finish = () => {};
  const inFlight = new Promise<void>((resolve) => {
    started = resolve;
  });
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const held = new Set<string>();
  vi.spyOn(MutexLock, "tryUsing").mockImplementation(
    async (resource, _timeout, routine) => {
      if (held.has(resource)) {
        return undefined;
      }
      held.add(resource);
      try {
        return await routine(new AbortController().signal);
      } finally {
        held.delete(resource);
      }
    }
  );
  const request = vi.spyOn(http, "default");
  vi.spyOn(runner, "runAgent").mockImplementation(async () => {
    started();
    await release;
    throw new Error("done");
  });

  const pendingSend = server.post("/api/agents.send", user, {
    body: {
      documentId: doc.id,
      provider: "chatgpt",
      model: "gpt-6.1-sol",
      prompt: "Hello",
      messageCount: 0,
    },
  });
  try {
    await inFlight;

    const disconnect = await server.post("/api/agents.configure", user, {
      body: { provider: "chatgpt", disconnect: true },
    });
    expect(disconnect.status).toBe(429);
    expect(request).not.toHaveBeenCalled();
  } finally {
    finish();
    await pendingSend.then((res) => res.text()).catch(() => {});
  }
  const settings = await (
    await server.post("/api/agents.settings", user)
  ).json();
  expect(settings.data.connected).toEqual(["chatgpt"]);
});

it("refreshes ChatGPT models on demand and keeps all visible slugs", async () => {
  env.URL = "http://localhost:3000";
  const user = await buildUser();
  await AgentCredential.select(user.id, {
    provider: "chatgpt",
    model: "gpt-6.1-sol",
    apiKey: {
      clientId,
      subject: "user",
      email: "me@example.com",
      models: [{ value: "gpt-6.1-sol", label: "GPT-6.1-Sol" }],
      access,
      refresh,
      expires: Date.now() + 60_000,
    },
  });
  vi.spyOn(http, "default").mockResolvedValue(
    new Response(
      JSON.stringify({
        models: [
          { visibility: "hide", slug: "gpt-reserve", display_name: "Hidden" },
          {
            visibility: "list",
            slug: "gpt-6.3-astra",
            display_name: "GPT-6.3-Astra",
          },
          {
            visibility: "list",
            slug: "gpt-6.1-sol",
            display_name: "GPT-6.1-Sol",
          },
        ],
      })
    )
  );

  const refreshed = await server.post("/api/agents.models.refresh", user);
  expect(refreshed.status).toBe(200);
  const body = await refreshed.json();
  expect(body.data.model).toBe("gpt-6.1-sol");
  expect(body.data.chatgpt.models).toEqual([
    {
      value: "gpt-6.3-astra",
      label: "GPT-6.3-Astra",
      thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
    },
    {
      value: "gpt-6.1-sol",
      label: "GPT-6.1-Sol",
      thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
    },
  ]);

  const selected = await server.post("/api/agents.configure", user, {
    body: { provider: "chatgpt", model: "gpt-6.3-astra" },
  });
  expect(selected.status).toBe(200);
  expect((await selected.json()).data.model).toBe("gpt-6.3-astra");
});
