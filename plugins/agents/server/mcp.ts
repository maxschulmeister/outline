import {
  isCallToolResult,
  isJSONRPCResultResponse,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { TeamPreference, TextEditMode } from "@shared/types";
import { AuthorizationError, ValidationError } from "@server/errors";
import { createMcpServer } from "@server/mcp";
import type { User } from "@server/models";

/**
 * Runs an Outline MCP tool in process, scoped to the current document.
 *
 * @param user - the authenticated user with their workspace loaded.
 * @param documentId - the document selected by the server.
 * @param editable - whether the agent may request a patch.
 * @param name - the requested tool name.
 * @param args - the untrusted tool arguments.
 * @returns the document Markdown or the result of the edit.
 * @throws AuthorizationError if MCP or the requested tool is disabled.
 * @throws ValidationError if the patch is invalid or the tool fails.
 */
export async function callDocumentTool(
  user: User,
  documentId: string,
  editable: boolean,
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  if (!user.team.getPreference(TeamPreference.MCP)) {
    throw AuthorizationError();
  }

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
    };
  } else {
    throw AuthorizationError();
  }

  const scopes = [
    name === "fetch" ? "/api/documents.info" : "/api/documents.update",
  ];
  const server = createMcpServer(user.team.url, scopes);

  // Dispatch directly to the SDK, without an HTTP connection or bearer token.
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
      authInfo: { token: "", clientId: "", scopes, extra: { user } },
      parsedBody: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: input },
      },
    });
    const body = await response.json();

    // MCP errors can contain internal exception messages, not just validation errors.
    if (
      !isJSONRPCResultResponse(body) ||
      !isCallToolResult(body.result) ||
      body.result.isError
    ) {
      throw ValidationError("Document tool failed");
    }
    const [metadata, text] = body.result.content.filter(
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
  } finally {
    await server.close();
  }
}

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
