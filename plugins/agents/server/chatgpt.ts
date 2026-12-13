import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
} from "node:crypto";
import jwt from "jsonwebtoken";
import { v4 } from "uuid";
import { z } from "zod";
import { Minute } from "@shared/utils/time";
import env from "@server/env";
import { AuthorizationError, ValidationError } from "@server/errors";
import Redis from "@server/storage/redis";
import fetch from "@server/utils/fetch";
import type { ChatGPTAccount, ModelOption } from "../shared/types";

export interface ChatGPTSession extends ChatGPTAccount {
  clientId: string;
  subject: string;
  access: string;
  refresh: string;
  expires: number;
}

/**
 * Thrown when OpenAI reports that a ChatGPT refresh token can no longer be used.
 */
export class ChatGPTReconnectError extends Error {
  constructor() {
    super("Your ChatGPT session expired. Reconnect ChatGPT in AI settings.");
    this.name = "ChatGPTReconnectError";
  }
}

/**
 * Sign in with ChatGPT auto-redirects when the browser and agent share a loopback host.
 *
 * @returns whether this is a local HTTP installation.
 */
export function localChatGPT() {
  const url = new URL(env.URL);
  return (
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname)
  );
}

/**
 * Parses a pasted loopback callback URL from a remote VPS ChatGPT login.
 *
 * @param input the full callback URL copied from the browser address bar.
 * @returns extracted OAuth callback parameters.
 * @throws ValidationError if the pasted value is not a valid callback URL.
 */
export function parseManualChatGPTCallback(input: string): {
  state: string;
  code?: string;
  client_id?: string;
  error?: string;
} {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw ValidationError(
      "Paste the complete callback URL from your browser address bar."
    );
  }
  const state = url.searchParams.get("state")?.trim();
  if (!state) {
    throw ValidationError("The callback URL is missing a state parameter.");
  }
  return {
    state,
    code: url.searchParams.get("code") ?? undefined,
    client_id: url.searchParams.get("client_id") ?? undefined,
    error: url.searchParams.get("error") ?? undefined,
  };
}

/**
 * Begins a one-time ChatGPT authorization for the signed-in Outline user.
 *
 * @param userId the self-hosted Outline user.
 * @param state the browser-bound OAuth nonce.
 * @returns the authorization URL.
 */
export async function beginChatGPT(userId: string, state: string) {
  if (env.isCloudHosted) {
    throw AuthorizationError();
  }
  const verifier = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  await Redis.ephemeralClient.set(
    `agents:oauth:${userId}:${state}`,
    JSON.stringify({ verifier, nonce }),
    "EX",
    10 * Minute.seconds
  );

  // The installation secret persists across restarts. Never expose it as the host ID.
  const random = createHmac("sha256", env.SECRET_KEY)
    .update("outline:chatgpt-host")
    .digest()
    .subarray(0, 16);
  const params = new URLSearchParams({
    client_id: "dynamic_agent_client",
    agent_name_hint: "Outline",
    ext_agent_host_id: "urn:uuid:" + v4({ random }),
    response_type: "code",
    redirect_uri: callback(),
    scope:
      "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return issuer + "/api/accounts/authorize?" + params;
}

/**
 * Consumes a single authorization and verifies its account before linking it.
 *
 * @param userId the signed-in Outline user.
 * @param input the validated loopback response.
 * @returns the private ChatGPT connection or null when authorization failed.
 * @throws if the request expired or belongs to another user.
 */
export async function completeChatGPT(
  userId: string,
  input: { state: string; code?: string; client_id?: string; error?: string }
): Promise<ChatGPTSession | null> {
  const attempt = await Redis.ephemeralClient.getdel(
    `agents:oauth:${userId}:${input.state}`
  );
  if (!attempt || env.isCloudHosted) {
    throw AuthorizationError();
  }
  const { code, client_id: clientId } = input;
  if (
    input.error ||
    !code ||
    !clientId ||
    clientId === "dynamic_agent_client"
  ) {
    return null;
  }

  // Don't surface provider responses or validation errors containing credentials.
  return exchange(clientId, code, JSON.parse(attempt)).catch(() => null);
}

/**
 * Fetches the visible ChatGPT models available to the given access token.
 *
 * @param accessToken the user's ChatGPT OAuth access token.
 * @returns list of selectable model options.
 */
export async function fetchChatGPTModels(
  accessToken: string
): Promise<ModelOption[]> {
  const catalog = modelList.parse(
    await request(resource + "/models", {
      Authorization: "Bearer " + accessToken,
    })
  );
  return catalog.models
    .filter((m) => m.visibility === "list")
    .map((m) => ({ value: m.slug, label: m.display_name }));
}

/**
 * Rotates a ChatGPT session while the caller holds the user's turn lock.
 *
 * @param session the saved credential.
 * @returns the updated session.
 */
export async function refreshChatGPT(session: ChatGPTSession) {
  const token = await grant(session.clientId, {
    grant_type: "refresh_token",
    refresh_token: session.refresh,
  });
  const latestModels = await fetchChatGPTModels(token.access_token)
    .then((choices) => (choices.length ? choices : session.models))
    .catch(() => session.models);
  return { ...session, models: latestModels, ...credentials(token) };
}

/**
 * Ends a renewable ChatGPT grant before deleting its local credentials.
 *
 * @param session the user's stored connection.
 * @returns true when OpenAI confirmed revocation.
 */
export async function revokeChatGPT(session: ChatGPTSession) {
  const result = await fetch(issuer + "/api/accounts/oauth/revoke", {
    ...limits,
    method: "POST",
    body: new URLSearchParams({
      token: session.refresh,
      token_type_hint: "refresh_token",
      client_id: session.clientId,
    }),
  }).catch(() => null);
  return result?.status === 200;
}

async function exchange(
  clientId: string,
  code: string,
  { verifier, nonce }: { verifier: string; nonce: string }
): Promise<ChatGPTSession> {
  const token = await grant(clientId, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: callback(),
  });
  const id = token.id_token;
  const kid = id && jwt.decode(id, { complete: true })?.header.kid;
  if (!id || !kid) {
    throw AuthorizationError();
  }
  const { keys } = jwks.parse(await request(issuer + "/.well-known/jwks.json"));
  const key = keys.find((k) => k.kid === kid);
  if (!key) {
    throw AuthorizationError();
  }
  const claims = identity.parse(
    jwt.verify(
      id,
      createPublicKey({ key, format: "jwk" }).export({
        format: "pem",
        type: "spki",
      }),
      {
        issuer,
        audience: clientId,
        algorithms: ["RS256"],
        nonce,
      }
    )
  );
  const choices = await fetchChatGPTModels(token.access_token);
  if (!choices.length) {
    throw ValidationError("No compatible ChatGPT models are available.");
  }
  return {
    clientId,
    subject: claims.sub,
    email: claims.email,
    models: choices,
    ...credentials(token),
  };
}

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const limits = {
  timeout: 10000,
  size: 2 * 1024 * 1024,
  redirect: "error",
} as const;

const jwks = z.object({
  keys: z.array(
    z.object({
      kid: z.string(),
      kty: z.string(),
      n: z.string().optional(),
      e: z.string().optional(),
    })
  ),
});
const identity = z.object({
  sub: z.string().min(1),
  email: z.email(),
  exp: z.number(),
});
const modelList = z.object({
  models: z.array(
    z.object({
      slug: z.string(),
      display_name: z.string(),
      visibility: z.string(),
    })
  ),
});
const grantSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  id_token: z.string().optional(),
  scope: z
    .string()
    .refine((value) =>
      value.split(/\s+/).includes("chatgpt.tokens.use.direct")
    ),
});

function callback() {
  if (localChatGPT()) {
    const url = new URL("/api/agents.callback", env.URL);
    url.hostname = "127.0.0.1";
    return url.href;
  }
  return "http://127.0.0.1:1455/auth/callback";
}

async function request(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, { ...limits, method: "GET", headers });
  if (!res.ok) {
    throw ValidationError("ChatGPT could not complete the request.");
  }
  return res.json();
}

const terminalRefreshErrors = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
  "invalid_client",
]);

const errorBody = z.object({
  error: z
    .union([z.string(), z.object({ code: z.string().optional() })])
    .optional(),
  code: z.string().optional(),
});

async function readErrorCode(res: Awaited<ReturnType<typeof fetch>>) {
  const parsed = errorBody.safeParse(await res.json().catch(() => null));
  if (!parsed.success) {
    return undefined;
  }
  const { error, code } = parsed.data;
  if (typeof error === "string") {
    return error;
  }
  return error?.code ?? code;
}

async function grant(clientId: string, params: Record<string, string>) {
  const body = new URLSearchParams({
    ...params,
    client_id: clientId,
    resource,
  });
  const res = await fetch(issuer + "/api/accounts/oauth/token", {
    ...limits,
    method: "POST",
    body,
  });
  if (!res.ok) {
    if (
      params.grant_type === "refresh_token" &&
      res.status >= 400 &&
      res.status < 500 &&
      terminalRefreshErrors.has((await readErrorCode(res)) ?? "")
    ) {
      throw new ChatGPTReconnectError();
    }
    throw ValidationError("ChatGPT could not complete the request.");
  }
  return grantSchema.parse(await res.json());
}

function credentials(token: z.infer<typeof grantSchema>) {
  return {
    access: token.access_token,
    refresh: token.refresh_token,
    expires: Date.now() + token.expires_in * 1000 - 3 * Minute.ms,
  };
}
