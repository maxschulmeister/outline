import type { InferAttributes, InferCreationAttributes } from "sequelize";
import { Column, DataType, Table } from "sequelize-typescript";
import env from "@server/env";
import { ValidationError } from "@server/errors";
import IdModel from "@server/models/base/IdModel";
import Encrypted from "@server/models/decorators/Encrypted";
import {
  AntigravityReconnectError,
  hasAntigravityToken,
  localAntigravity,
  type AntigravitySession,
} from "./antigravity";
import {
  ChatGPTReconnectError,
  refreshChatGPT,
  type ChatGPTSession,
} from "./chatgpt";
import {
  ClaudeReconnectError,
  refreshClaude,
  type ClaudeSession,
} from "./claude";
import {
  isOAuthProvider,
  type PiProvider,
  type Provider,
} from "../shared/types";
import { getPiCatalog } from "./piCatalog";

export type StoredCredential =
  | string
  | ChatGPTSession
  | ClaudeSession
  | AntigravitySession;

/**
 * Checks whether a stored credential is a ChatGPT OAuth session.
 *
 * @param credential the decrypted credential value.
 * @returns true when the credential is a ChatGPT session.
 */
export function isChatGPTSession(
  credential: StoredCredential | undefined
): credential is ChatGPTSession {
  return (
    typeof credential === "object" &&
    credential !== null &&
    "clientId" in credential
  );
}

/**
 * Checks whether a stored credential is a Claude OAuth session.
 *
 * @param credential the decrypted credential value.
 * @returns true when the credential is a Claude OAuth session.
 */
export function isClaudeSession(
  credential: StoredCredential | undefined
): credential is ClaudeSession {
  return (
    typeof credential === "object" &&
    credential !== null &&
    "type" in credential &&
    credential.type === "claude_oauth"
  );
}

/**
 * Checks whether a stored credential is an Antigravity ACP session.
 *
 * @param credential the decrypted credential value.
 * @returns true when the credential is an Antigravity ACP session.
 */
export function isAntigravitySession(
  credential: StoredCredential | undefined
): credential is AntigravitySession {
  return (
    typeof credential === "object" &&
    credential !== null &&
    "type" in credential &&
    credential.type === "antigravity_acp"
  );
}

/** A private provider connection. The most recently selected one is active. */
@Table({ tableName: "agent_credentials", modelName: "agent_credential" })
export class AgentCredential extends IdModel<
  InferAttributes<AgentCredential>,
  Partial<InferCreationAttributes<AgentCredential>>
> {
  /**
   * Lists the user’s connections in selection order.
   *
   * @param userId the authenticated user ID.
   * @returns connections in selection order.
   */
  public static list(userId: string) {
    return this.findAll({
      where: { userId },
      order: [["updatedAt", "DESC"]],
    });
  }

  /**
   * Selects a connected model, optionally replacing its key.
   *
   * @param userId the authenticated user ID.
   * @param input the validated provider settings.
   * @throws ValidationError if the provider or model is invalid or not connected.
   */
  public static async select(
    userId: string,
    input: {
      provider: Provider;
      model: string;
      apiKey?: StoredCredential;
    }
  ) {
    const { provider, model, apiKey } = input;
    if (isOAuthProvider(provider)) {
      if (typeof apiKey === "string") {
        throw ValidationError("Use account sign-in for this provider.");
      }
      if (!apiKey) {
        const current = await this.findOne({ where: { userId, provider } });
        const session = current?.apiKey;
        if (provider === "chatgpt") {
          if (
            !isChatGPTSession(session) ||
            !session.models.some((m) => m.value === model)
          ) {
            throw ValidationError("Choose a supported ChatGPT model.");
          }
        } else if (provider === "claude") {
          const catalog = await getPiCatalog();
          if (
            !isClaudeSession(session) ||
            !catalog.hasModel("anthropic", model)
          ) {
            throw ValidationError("Choose a supported Claude model.");
          }
        } else if (
          !isAntigravitySession(session) ||
          !session.models.some((m) => m.value === model)
        ) {
          throw ValidationError("Choose a supported Antigravity model.");
        }
      }
    } else {
      const catalog = await getPiCatalog();
      if (!catalog.hasProvider(provider)) {
        throw ValidationError("Choose a supported provider.");
      }
      if (!catalog.hasModel(provider, model)) {
        throw ValidationError("Choose a supported model.");
      }
    }

    if (apiKey) {
      await this.upsert(
        { userId, provider, model, apiKey },
        {
          conflictFields: ["userId", "provider"],
        }
      );
      return;
    }
    const [updated] = await this.update(
      { model },
      { where: { userId, provider } }
    );
    if (!updated) {
      throw ValidationError("Connect this provider first.");
    }
  }

  @Column(DataType.UUID)
  userId: string;

  @Column(DataType.STRING)
  provider: Provider;

  @Column(DataType.STRING)
  model: string;

  @Column(DataType.BLOB)
  @Encrypted
  apiKey: StoredCredential;

  /**
   * Resolves the selected connection for one isolated Pi turn.
   *
   * @param teamId the user's workspace ID.
   * @returns only the bearer credential and Pi provider, never the refresh token.
   */
  public async resolve(
    teamId: string
  ): Promise<{ provider: PiProvider; apiKey: string }> {
    const credential = this.apiKey;
    if (typeof credential === "string" && !isOAuthProvider(this.provider)) {
      return { provider: this.provider, apiKey: credential };
    }
    if (this.provider === "claude") {
      if (!isClaudeSession(credential) || env.isCloudHosted) {
        throw ValidationError("Reconnect Claude in AI settings.");
      }
      if (credential.expires > Date.now()) {
        return { provider: "anthropic", apiKey: credential.access };
      }
      try {
        const refreshed = await refreshClaude(credential);
        await this.update({ apiKey: refreshed }, { silent: true });
        return { provider: "anthropic", apiKey: refreshed.access };
      } catch (err) {
        if (err instanceof ClaudeReconnectError) {
          await this.destroy();
        }
        throw err;
      }
    }
    if (this.provider === "antigravity") {
      if (!isAntigravitySession(credential) || !localAntigravity(teamId)) {
        throw ValidationError(
          "Install the Antigravity extension in AI settings and reconnect."
        );
      }
      if (!hasAntigravityToken(this.userId)) {
        await this.destroy();
        throw new AntigravityReconnectError();
      }
      return { provider: "antigravity-acp", apiKey: credential.marker };
    }
    if (!isChatGPTSession(credential) || env.isCloudHosted) {
      throw ValidationError("Reconnect ChatGPT in AI settings.");
    }
    if (credential.expires > Date.now()) {
      return { provider: "openai", apiKey: credential.access };
    }
    try {
      const refreshed = await refreshChatGPT(credential);
      await this.update({ apiKey: refreshed }, { silent: true });
      return { provider: "openai", apiKey: refreshed.access };
    } catch (err) {
      if (err instanceof ChatGPTReconnectError) {
        await this.destroy();
      }
      throw err;
    }
  }
}
