import type { InferAttributes, InferCreationAttributes } from "sequelize";
import { Column, DataType, Table } from "sequelize-typescript";
import { Minute } from "@shared/utils/time";
import {
  NotFoundError,
  RateLimitExceededError,
  ValidationError,
} from "@server/errors";
import type User from "@server/models/User";
import IdModel from "@server/models/base/IdModel";
import Encrypted from "@server/models/decorators/Encrypted";
import { MutexLock } from "@server/utils/MutexLock";
import type { Chat } from "../shared/types";
import type { UndoSnapshot } from "./undo";

/** The stored conversation, including data never sent to the client. */
export type ChatContent = Pick<
  Chat,
  "messages" | "patch" | "suggestionCount"
> & {
  undo?: UndoSnapshot;
};

/** A private document conversation, never included in the shared editor state. */
@Table({ tableName: "agent_chats", modelName: "agent_chat" })
export class AgentChat extends IdModel<
  InferAttributes<AgentChat>,
  Partial<InferCreationAttributes<AgentChat>>
> {
  /**
   * Looks up a chat through its owner, including for mutations.
   *
   * @param user the authenticated user.
   * @param id the chat ID.
   * @returns the user's chat.
   * @throws NotFoundError if the chat is missing or belongs to someone else.
   */
  public static async ownedBy(user: User, id: string) {
    const chat = await this.findOne({ where: { userId: user.id, id } });
    if (!chat) {
      throw NotFoundError();
    }
    return chat;
  }

  /**
   * Serializes edits, turns and credential revocation without holding a database connection during network calls.
   *
   * @param user the authenticated user.
   * @param action the work to run while holding the lock.
   * @returns the action result.
   * @throws RateLimitExceededError when the user has another turn in flight.
   */
  public static async exclusive<T>(
    user: User,
    action: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const result = await MutexLock.tryUsing(
      `agents:${user.id}`,
      Minute.ms,
      async (signal) => ({ value: await action(signal) })
    );
    if (!result) {
      throw RateLimitExceededError("Wait for the current response to finish.");
    }
    return result.value;
  }

  @Column(DataType.UUID)
  userId: string;

  @Column(DataType.UUID)
  documentId: string;

  @Column(DataType.BLOB)
  @Encrypted
  title: string;

  @Column(DataType.BLOB)
  @Encrypted
  content: ChatContent;

  /**
   * Returns the transcript if the client is acting on the current turn.
   *
   * @param count the number of messages shown in the client.
   * @returns the current messages and proposal.
   * @throws ValidationError if the conversation has changed.
   */
  public current(count: number) {
    const content = this.content;
    if (content.messages.length !== count) {
      throw ValidationError("This chat has changed. Reopen it and try again.");
    }
    return content;
  }

  /**
   * Presents the chat to its owner.
   *
   * @returns the private chat without internal fields.
   */
  public present(): Chat {
    const { undo, ...content } = this.content;
    return {
      id: this.id,
      documentId: this.documentId,
      title: this.title,
      ...content,
      canUndo: !!undo,
    };
  }
}
