import {
  isCallToolResult,
  isJSONRPCResultResponse,
  isSpecType,
  LATEST_PROTOCOL_VERSION,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { SuggestionMessage } from "@shared/editor/lib/SuggestionHelper";
import { Scope, TeamPreference, TextEditMode } from "@shared/types";
import { AuthorizationError, ValidationError } from "@server/errors";
import { createMcpServer } from "@server/mcp";
import type { User } from "@server/models";
import type {
  Workspace,
  WorkspaceTool,
  WorkspaceToolResult,
} from "../shared/types";

/**
 * Lists the Outline MCP tools the agent may call, with the server’s instructions.
 *
 * @param user - the authenticated user with their workspace loaded.
 * @returns the tools and how to use them.
 * @throws AuthorizationError if MCP is disabled.
 * @throws ValidationError if the MCP server does not answer.
 */
export async function listWorkspaceTools(
  user: User
): Promise<Omit<Workspace, "documentId">> {
  const [initialized, listed] = await Promise.all([
    dispatch(user, workspaceScopes, "initialize", {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "outline-agent", version: "1.0.0" },
    }),
    dispatch(user, workspaceScopes, "tools/list", {}),
  ]);
  if (
    !isSpecType.InitializeResult(initialized) ||
    !isSpecType.ListToolsResult(listed)
  ) {
    throw ValidationError("Outline tool failed");
  }
  const { instructions } = initialized;
  const tools = listed.tools.map((tool): WorkspaceTool => ({
    name: tool.name,
    label: tool.title ?? tool.name,
    description: tool.description ?? tool.title ?? tool.name,
    inputSchema: tool.inputSchema,
    readOnly: tool.annotations?.readOnlyHint ?? false,
  }));
  return { tools, ...(instructions ? { instructions } : {}) };
}

/**
 * Runs an Outline MCP tool in process with the user’s permissions.
 *
 * @param user - the authenticated user with their workspace loaded.
 * @param name - the requested tool name.
 * @param args - the untrusted tool arguments, which the tool validates.
 * @param options - how the agent edits, and its name.
 * @returns the tool’s text, which describes the failure when `isError` is set.
 * @throws AuthorizationError if MCP is disabled.
 * @throws ValidationError if the MCP server rejects the request.
 */
export async function callWorkspaceTool(
  user: User,
  name: string,
  args: unknown,
  options: AgentOptions = {}
): Promise<WorkspaceToolResult> {
  // In suggest mode, changes to the text of any document are suggestions.
  const input =
    options.suggest &&
    name === "update_document" &&
    isRecord(args) &&
    args.text !== undefined
      ? { ...args, suggest: true }
      : args;
  const result = await dispatch(
    user,
    workspaceScopes,
    "tools/call",
    { name, arguments: input },
    options.agentName
  );
  if (!isCallToolResult(result)) {
    throw ValidationError("Outline tool failed");
  }
  return {
    text: result.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n"),
    isError: Boolean(result.isError),
  };
}

/**
 * Runs an Outline MCP tool in process, scoped to the current document.
 *
 * @param user - the authenticated user with their workspace loaded.
 * @param documentId - the document selected by the server.
 * @param editable - whether the agent may request a patch.
 * @param name - the requested tool name.
 * @param args - the untrusted tool arguments.
 * @param options - how the agent edits, and its name.
 * @returns the document Markdown or the result of the edit.
 * @throws AuthorizationError if MCP or the requested tool is disabled.
 * @throws ValidationError if the patch is invalid or the tool fails.
 */
export async function callDocumentTool(
  user: User,
  documentId: string,
  editable: boolean,
  name: string,
  args: Record<string, unknown>,
  options: AgentOptions = {}
): Promise<string> {
  let input: Record<string, unknown>;
  if (name === "fetch") {
    input = { resource: "document", id: documentId, limit: 100_000 };
  } else if (name === "update_document" && editable) {
    const parsed = updateDocumentSchema.safeParse(args);
    if (!parsed.success) {
      throw ValidationError("Invalid document edit.");
    }
    input = {
      ...parsed.data,
      editMode: parsed.data.editMode ?? TextEditMode.Patch,
      id: documentId,
      ...(options.suggest ? { suggest: true } : {}),
    };
  } else {
    throw AuthorizationError();
  }

  const scopes = [
    name === "fetch" ? "/api/documents.info" : "/api/documents.update",
  ];
  const result = await dispatch(
    user,
    scopes,
    "tools/call",
    { name, arguments: input },
    options.agentName
  );

  // MCP errors can contain internal exception messages, not just validation
  // errors, so only the reasons a change cannot be suggested are passed on.
  if (!isCallToolResult(result) || result.isError) {
    const [first] = isCallToolResult(result) ? result.content : [];
    const message = first?.type === "text" ? first.text : undefined;
    throw ValidationError(
      suggestionMessages.find((item) => item === message) ??
        "Document tool failed"
    );
  }
  const [metadata, text] = result.content.filter(
    (block) => block.type === "text"
  );
  if (name === "fetch") {
    const { nextOffset } = JSON.parse(metadata.text);
    if (nextOffset !== undefined) {
      throw ValidationError("This document is too long for the agent.");
    }

    // Never send workspace breadcrumbs, share links or author details to the provider.
    return text.text;
  }
  return metadata.text;
}

/**
 * Sends one JSON-RPC request to a fresh in-process Outline MCP server, without
 * an HTTP connection or bearer token.
 *
 * @param user - the authenticated user with their workspace loaded.
 * @param scopes - the scopes that select the server’s tools.
 * @param method - the JSON-RPC method.
 * @param params - the method’s params.
 * @param agentName - the name of the agent, shown with its suggestions.
 * @returns the JSON-RPC result.
 * @throws AuthorizationError if MCP is disabled.
 * @throws ValidationError if the server answers with a JSON-RPC error.
 */
async function dispatch(
  user: User,
  scopes: string[],
  method: string,
  params: Record<string, unknown>,
  agentName?: string
) {
  if (!user.team.getPreference(TeamPreference.MCP)) {
    throw AuthorizationError();
  }

  const server = createMcpServer(
    user.team.url,
    scopes,
    user.team.guidanceMCP ?? undefined
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const request = new Request(new URL("/mcp", user.team.url), {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, {
      authInfo: { token: "", clientId: "", scopes, extra: { user, agentName } },
      parsedBody: { jsonrpc: "2.0", id: 1, method, params },
    });
    const body = await response.json();
    if (!isJSONRPCResultResponse(body)) {
      throw ValidationError("Outline tool failed");
    }
    return body.result;
  } finally {
    await server.close();
  }
}

/** The reasons a change cannot be made or suggested, which agents may read. */
const suggestionMessages: string[] = Object.values(SuggestionMessage);

/** How the agent edits documents, and the name its suggestions show. */
interface AgentOptions {
  /** Whether changes to documents are suggested, not applied. */
  suggest?: boolean;
  /** The name of the agent, shown with its suggestions. */
  agentName?: string;
}

/**
 * Returns whether a value is a plain object.
 *
 * @param value - the value.
 * @returns true for objects that are not arrays.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The agent acts with the user’s permissions, like an MCP client given every scope.
const workspaceScopes = [Scope.Read, Scope.Write, Scope.Create];

const patchSchema = z.strictObject({
  editMode: z.literal(TextEditMode.Patch).optional(),
  lastRevision: z.int().nonnegative().optional(),
  findText: z.string().min(1),
  text: z.string(),
});

const appendOrPrependSchema = z.strictObject({
  editMode: z.enum([TextEditMode.Append, TextEditMode.Prepend]),
  lastRevision: z.int().nonnegative().optional(),
  text: z.string().min(1),
});

const replaceSchema = z.strictObject({
  editMode: z.literal(TextEditMode.Replace),
  lastRevision: z.int().nonnegative().optional(),
  text: z.string(),
});

const updateDocumentSchema = z.union([
  patchSchema,
  appendOrPrependSchema,
  replaceSchema,
]);
