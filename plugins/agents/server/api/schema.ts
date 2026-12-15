import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";
import { maxChatTitleLength, THINKING_LEVELS } from "../../shared/types";

export const list = BaseSchema.extend({
  body: z.object({ documentId: z.uuid() }),
});

export const create = list;

export const rename = BaseSchema.extend({
  body: z.strictObject({
    id: z.uuid(),
    title: z.string().trim().min(1).max(maxChatTitleLength),
  }),
});

export const chat = BaseSchema.extend({
  body: z.object({ id: z.uuid() }),
});

// The version of a chat the client acts on: its message count, including tool results.
const messageCount = z.int().min(0).max(10_000);

export const apply = BaseSchema.extend({
  body: z.strictObject({ id: z.uuid(), messageCount }),
});

export const undo = apply;

const providerId = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9-]+$/);

export const connect = BaseSchema.extend({
  body: z.strictObject({
    provider: z.enum(["chatgpt", "claude", "antigravity"]).optional(),
  }),
});

export const completeConnect = BaseSchema.extend({
  body: z.strictObject({
    provider: z.enum(["chatgpt", "claude", "antigravity"]),
    input: z.string().trim().min(1).max(4096),
  }),
});

export const installExtension = BaseSchema.extend({
  body: z.strictObject({
    source: z.string().trim().min(1).max(512),
  }),
});

export const removeExtension = BaseSchema.extend({
  body: z.strictObject({
    id: z.string().trim().min(1).max(600),
  }),
});

export const callback = BaseSchema.extend({
  query: z.object({
    state: z.string().min(1).max(128),
    code: z.string().min(1).max(4096).optional(),
    client_id: z.string().min(1).max(256).optional(),
    error: z.string().max(512).optional(),
  }),
});

export const send = BaseSchema.extend({
  body: z.strictObject({
    documentId: z.uuid(),
    id: z.uuid().optional(),
    provider: providerId,
    model: z.string().trim().min(1).max(160),
    thinkingLevel: z.enum(THINKING_LEVELS).optional(),
    prompt: z.string().trim().min(1).max(20_000),
    messageCount,
    suggest: z.boolean().optional(),
  }),
});

export const rewrite = BaseSchema.extend({
  body: z.strictObject({
    documentId: z.uuid(),
    text: z.string().trim().min(1).max(20_000),
    before: z.string().max(2_000).optional(),
    after: z.string().max(2_000).optional(),
    instruction: z.string().trim().min(1).max(2_000),
  }),
});

export const configure = BaseSchema.extend({
  body: z.union([
    z.strictObject({ provider: providerId, disconnect: z.literal(true) }),
    z.strictObject({
      provider: providerId,
      model: z.string().trim().min(1).max(160),
      apiKey: z.string().trim().min(8).max(512).optional(),
    }),
  ]),
});
