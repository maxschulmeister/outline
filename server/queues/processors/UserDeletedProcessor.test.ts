import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getLocalAgentDir } from "plugins/agents/server/piExtensions";
import UserAuthentication from "@server/models/UserAuthentication";
import {
  AgentChat,
  AgentCredential,
  Collection,
  Document,
} from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildPersonalCollection,
  buildUser,
  buildWebhookSubscription,
} from "@server/test/factories";
import { serialize } from "@server/policies";
import UserDeletedProcessor from "./UserDeletedProcessor";

const ip = "127.0.0.1";

describe("UserDeletedProcessor", () => {
  it("removes the deleted user’s private chats, provider keys, and local agent profile", async () => {
    const tempRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), "outline-user-deleted-agent-")
    );
    process.env.PI_OUTLINE_AGENT_ROOT = tempRoot;
    try {
      const user = await buildUser();
      const admin = await buildAdmin({ teamId: user.teamId });
      const document = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      for (const userId of [user.id, admin.id]) {
        await AgentCredential.select(userId, {
          provider: "openai",
          model: "gpt-5.4-mini",
          apiKey: "test-key",
        });
        await AgentChat.create({
          userId,
          documentId: document.id,
          title: "Private",
          content: { messages: [] },
        });
        fs.writeFileSync(
          path.join(getLocalAgentDir(userId), "acp_token.json"),
          JSON.stringify({ refresh_token: "secret" })
        );
      }
      await new UserDeletedProcessor().perform({
        name: "users.delete",
        userId: user.id,
        actorId: admin.id,
        teamId: user.teamId,
        ip,
      });
      const deleted = { where: { userId: user.id } };
      const remaining = { where: { userId: admin.id } };
      expect(await AgentCredential.count(deleted)).toBe(0);
      expect(await AgentChat.count(deleted)).toBe(0);
      expect(await AgentCredential.count(remaining)).toBe(1);
      expect(await AgentChat.count(remaining)).toBe(1);
      expect(fs.existsSync(path.join(tempRoot, user.id))).toBe(false);
      expect(
        fs.existsSync(path.join(tempRoot, admin.id, "acp_token.json"))
      ).toBe(true);
    } finally {
      delete process.env.PI_OUTLINE_AGENT_ROOT;
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("should remove relationships", async () => {
    const user = await buildUser();
    expect(
      await UserAuthentication.count({
        where: {
          userId: user.id,
        },
      })
    ).toBe(1);

    const processor = new UserDeletedProcessor();
    await processor.perform({
      name: "users.delete",
      userId: user.id,
      actorId: user.id,
      teamId: user.teamId,
      ip,
    });

    expect(
      await UserAuthentication.count({
        where: {
          userId: user.id,
        },
      })
    ).toBe(0);
  });

  it("should disable webhook subscriptions created by the user", async () => {
    const user = await buildUser();
    const webhook = await buildWebhookSubscription({
      teamId: user.teamId,
      createdById: user.id,
    });

    const processor = new UserDeletedProcessor();
    await processor.perform({
      name: "users.delete",
      userId: user.id,
      actorId: user.id,
      teamId: user.teamId,
      ip,
    });

    await webhook.reload();
    expect(webhook.enabled).toEqual(false);
  });

  it("should turn the personal collection into a private collection", async () => {
    const user = await buildUser();
    const admin = await buildAdmin({ teamId: user.teamId });
    const personal = await buildPersonalCollection(user);

    const processor = new UserDeletedProcessor();
    await processor.perform({
      name: "users.delete",
      userId: user.id,
      actorId: admin.id,
      teamId: user.teamId,
      ip,
    });

    const collection = await Collection.findByPk(personal.id, {
      userId: admin.id,
      rejectOnEmpty: true,
    });
    expect(collection.ownerId).toBeNull();
    expect(collection.permission).toBeNull();
    expect(collection.memberships).toHaveLength(0);

    const abilities = serialize(admin, collection);
    expect(abilities.read).toBeTruthy();
    expect(abilities.manageUsers).toBeTruthy();
  });

  it("should remove the user from document owners", async () => {
    const user = await buildUser();
    const other = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      ownerIds: [user.id, other.id],
    });
    const deleted = await buildDocument({
      teamId: user.teamId,
      ownerIds: [user.id],
      deletedAt: new Date(),
    });

    const processor = new UserDeletedProcessor();
    await processor.perform({
      name: "users.delete",
      userId: user.id,
      actorId: user.id,
      teamId: user.teamId,
      ip,
    });

    await document.reload();
    expect(document.ownerIds).toEqual([other.id]);

    const reloaded = await Document.unscoped().findByPk(deleted.id, {
      paranoid: false,
      rejectOnEmpty: true,
    });
    expect(reloaded.ownerIds).toEqual([]);
  });

  it("should remove the user from collection owners", async () => {
    const user = await buildUser();
    const other = await buildUser({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: user.teamId,
      ownerIds: [user.id, other.id],
    });

    const processor = new UserDeletedProcessor();
    await processor.perform({
      name: "users.delete",
      userId: user.id,
      actorId: user.id,
      teamId: user.teamId,
      ip,
    });

    await collection.reload();
    expect(collection.ownerIds).toEqual([other.id]);
  });
});
