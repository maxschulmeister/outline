import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { Minute } from "@shared/utils/time";
import env from "@server/env";
import { AuthorizationError, ValidationError } from "@server/errors";
import Redis from "@server/storage/redis";
import fetch from "@server/utils/fetch";
import { models, type ModelOption } from "../shared/types";
import { localChatGPT } from "./chatgpt";

export interface ClaudeSession {
  type: "claude_oauth";
  access: string;
  refresh: string;
  expires: number;
  models: ModelOption[];
}

/**
 * Thrown when Anthropic reports that a Claude refresh token can no longer be used.
 */
export class ClaudeReconnectError extends Error {
  constructor() {
    super("Your Claude session expired. Reconnect Claude in AI settings.");
    this.name = "ClaudeReconnectError";
  }
}

/**
 * Parses a pasted Claude authorization code ("code#state") or callback URL.
 *
 * @param input the code string or callback URL copied from Claude's OAuth page.
 * @returns extracted OAuth callback parameters.
 * @throws ValidationError if the pasted value is missing code or state.
 */
export function parseManualClaudeCallback(input: string): {
  state: string;
  code: string;
} {
  const trimmed = input.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw ValidationError(
        "Paste the code shown by Claude (code#state) or the callback URL."
      );
    }
    const code = url.searchParams.get("code")?.trim();
    const state = url.searchParams.get("state")?.trim();
    if (!code || !state) {
      throw ValidationError("The callback URL is missing code or state.");
    }
    return { code, state };
  }
  const hashIndex = trimmed.indexOf("#");
  if (hashIndex <= 0 || hashIndex === trimmed.length - 1) {
    throw ValidationError(
      "Paste the complete code shown by Claude (including #state)."
    );
  }
  return {
    code: trimmed.slice(0, hashIndex).trim(),
    state: trimmed.slice(hashIndex + 1).trim(),
  };
}

/**
 * Begins a one-time Claude OAuth authorization for the signed-in Outline user.
 *
 * @param userId the self-hosted Outline user ID.
 * @param state the browser-bound OAuth nonce.
 * @returns the Claude authorization URL.
 */
export async function beginClaude(
  userId: string,
  state: string
): Promise<string> {
  if (env.isCloudHosted) {
    throw AuthorizationError();
  }
  const verifier = randomBytes(32).toString("base64url");
  const redirectUri = localChatGPT()
    ? await startCallbackRedirector(userId)
    : manualCallbackUrl;
  await Redis.ephemeralClient.set(
    challengeKey(userId, state),
    JSON.stringify({ verifier, redirectUri }),
    "EX",
    10 * Minute.seconds
  );
  const params = new URLSearchParams({
    code: "true",
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state,
  });
  return `${authorizeUrl}?${params.toString()}`;
}

/**
 * Consumes a single Claude authorization callback and exchanges it for tokens.
 *
 * @param userId the signed-in Outline user ID.
 * @param input the validated callback query parameters.
 * @returns the private Claude session or null when authorization failed.
 * @throws if the challenge expired or belongs to another user.
 */
export async function completeClaude(
  userId: string,
  input: { state: string; code?: string; error?: string }
): Promise<ClaudeSession | null> {
  const attempt = await Redis.ephemeralClient.getdel(
    challengeKey(userId, input.state)
  );
  closeCallbackRedirector(userId);
  if (!attempt || env.isCloudHosted) {
    throw AuthorizationError();
  }
  if (input.error || !input.code) {
    return null;
  }
  const parsed = storedChallengeSchema.safeParse(JSON.parse(attempt));
  if (!parsed.success) {
    return null;
  }

  // Do not surface provider responses or validation errors containing credentials.
  return exchangeCode(
    input.code,
    input.state,
    parsed.data.verifier,
    parsed.data.redirectUri
  ).catch(() => null);
}

/**
 * Rotates a Claude OAuth session while the caller holds the user's turn lock.
 *
 * @param session the saved Claude OAuth session.
 * @returns the refreshed Claude OAuth session.
 */
export async function refreshClaude(
  session: ClaudeSession
): Promise<ClaudeSession> {
  const token = await postToken({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: session.refresh,
  });
  return {
    ...session,
    access: token.access_token,
    refresh: token.refresh_token,
    expires: Date.now() + token.expires_in * 1000 - 5 * Minute.ms,
  };
}

/**
 * Closes any pending loopback callback server for a user.
 *
 * @param userId the Outline user ID.
 */
export function closeCallbackRedirector(userId: string): void {
  const active = pendingServers.get(userId);
  if (!active) {
    return;
  }
  pendingServers.delete(userId);
  clearTimeout(active.timer);
  active.server.close();
}

const clientId = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const authorizeUrl = "https://claude.ai/oauth/authorize";
const tokenUrl = "https://platform.claude.com/v1/oauth/token";
const manualCallbackUrl = "https://platform.claude.com/oauth/code/callback";
const scopes =
  "org:create_api_key user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload";

const limits = {
  timeout: 10000,
  size: 2 * 1024 * 1024,
  redirect: "error",
} as const;

const storedChallengeSchema = z.object({
  verifier: z.string().min(1),
  redirectUri: z.string().min(1),
});

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});

const errorBodySchema = z.object({
  error: z
    .union([z.string(), z.object({ type: z.string().optional() })])
    .optional(),
});

const terminalRefreshErrors = new Set([
  "invalid_grant",
  "invalid_request",
  "invalid_token",
  "expired_token",
  "invalid_client",
]);

interface PendingRedirector {
  server: http.Server;
  timer: ReturnType<typeof setTimeout>;
}

const pendingServers = new Map<string, PendingRedirector>();

function challengeKey(userId: string, state: string): string {
  return `agents:claude:oauth:${userId}:${state}`;
}

function claudeModels(): ModelOption[] {
  return models.anthropic.map((value) => ({ value, label: value }));
}

async function startCallbackRedirector(userId: string): Promise<string> {
  closeCallbackRedirector(userId);
  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url ?? "/", "http://localhost");
    if (requestUrl.pathname !== "/callback") {
      res.writeHead(404);
      res.end();
      return;
    }
    const target = new URL("/api/agents.claude.complete", env.URL);
    for (const key of ["state", "code", "error"]) {
      const value = requestUrl.searchParams.get(key);
      if (value) {
        target.searchParams.set(key, value);
      }
    }
    res.writeHead(302, {
      Location: target.href,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    res.end();
    closeCallbackRedirector(userId);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw ValidationError("Could not start Claude OAuth callback listener.");
  }
  const { port }: AddressInfo = address;
  const timer = setTimeout(
    () => closeCallbackRedirector(userId),
    10 * Minute.ms
  );
  timer.unref?.();
  pendingServers.set(userId, { server, timer });
  return `http://localhost:${port}/callback`;
}

async function exchangeCode(
  code: string,
  state: string,
  verifier: string,
  redirectUri: string
): Promise<ClaudeSession> {
  const token = await postToken({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    state,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  return {
    type: "claude_oauth",
    access: token.access_token,
    refresh: token.refresh_token,
    expires: Date.now() + token.expires_in * 1000 - 5 * Minute.ms,
    models: claudeModels(),
  };
}

async function readErrorCode(
  res: Awaited<ReturnType<typeof fetch>>
): Promise<string | undefined> {
  const parsed = errorBodySchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) {
    return undefined;
  }
  const { error } = parsed.data;
  if (typeof error === "string") {
    return error;
  }
  return error?.type;
}

async function postToken(
  body: Record<string, string>
): Promise<z.infer<typeof tokenResponseSchema>> {
  const res = await fetch(tokenUrl, {
    ...limits,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    if (
      body.grant_type === "refresh_token" &&
      res.status >= 400 &&
      res.status < 500 &&
      terminalRefreshErrors.has((await readErrorCode(res)) ?? "")
    ) {
      throw new ClaudeReconnectError();
    }
    throw ValidationError("Claude could not complete the request.");
  }
  return tokenResponseSchema.parse(await res.json());
}
