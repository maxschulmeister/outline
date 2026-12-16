import { randomUUID } from "node:crypto";
import { difference } from "es-toolkit";
import { SuggestionHelper } from "@shared/editor/lib/SuggestionHelper";
import { stringToColor } from "@shared/utils/color";
import type { DocumentPreferences, TextEditMode } from "@shared/types";
import { CommentKind } from "@shared/types";
import { DocumentConflictError, ValidationError } from "@server/errors";
import { Comment, Document } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { TextHelper } from "@server/models/helpers/TextHelper";
import type { Context } from "@server/types";

type Props = {
  /** The existing document */
  document: Document;
  /** The new title */
  title?: string;
  /** The document icon */
  icon?: string | null;
  /** The document icon's color */
  color?: string | null;
  /** The new text content */
  text?: string;
  /** The version of the client editor that was used */
  editorVersion?: string;
  /** The ID of the template that was used */
  templateId?: string | null;
  /** If the document should be displayed full-width on the screen */
  fullWidth?: boolean;
  /** Display preferences for the document, merged with existing values */
  preferences?: DocumentPreferences | null;
  /** Whether insights should be visible on the document */
  insightsEnabled?: boolean;
  /** The edit mode: "replace", "append", "prepend", or "patch" */
  editMode?: TextEditMode;
  /** The document revision the changes are based on, the update is rejected if it no longer matches */
  lastRevision?: number;
  /** The markdown text to find when using "patch" edit mode */
  findText?: string;
  /**
   * Suggests the text change for review as a comment thread, instead of
   * applying it, with the name and avatar of the agent that suggests it.
   */
  suggestion?: { agentName?: string | null; agentAvatarUrl?: string | null };
  /** Whether the document should be published to the collection */
  publish?: boolean;
  /** The ID of the collection to publish the document to */
  collectionId?: string | null;
  /** The reason the document is archived or deleted. */
  deprecatedReason?: string | null;
  /** The IDs of the users that own the document */
  ownerIds?: string[];
};

/**
 * This command updates document properties. To update collaborative text state
 * use documentCollaborativeUpdater.
 *
 * @param Props The properties of the document to update
 * @returns Document The updated document
 */
export default async function documentUpdater(
  ctx: Context,
  {
    document,
    title,
    icon,
    color,
    text,
    editorVersion,
    templateId,
    fullWidth,
    preferences,
    insightsEnabled,
    editMode,
    findText,
    suggestion,
    lastRevision,
    publish,
    collectionId,
    deprecatedReason,
    ownerIds,
  }: Props
): Promise<Document> {
  const { user } = ctx.auth;
  const { transaction } = ctx;
  const cId = collectionId || document.collectionId;
  const previousOwnerIds = document.ownerIds ?? [];
  const suggestionId = suggestion ? randomUUID() : undefined;

  if (ownerIds) {
    await document.setOwnerIds(ctx, ownerIds);
  }

  document.fill({
    title: title?.trim(),
    icon,
    color,
    editorVersion: editorVersion || undefined,
    templateId: templateId || undefined,
    fullWidth,
    insightsEnabled,
  });
  if (preferences) {
    document.preferences = {
      ...document.preferences,
      ...preferences,
    };
  }
  if (text !== undefined) {
    document = DocumentHelper.applyMarkdownToDocument(
      document,
      await TextHelper.replaceImagesWithAttachments(ctx, text, user, {
        base64Only: true,
      }),
      editMode,
      findText,
      user.id,
      suggestionId
        ? {
            id: suggestionId,
            // A suggestion has the color of the agent that made it, which its
            // avatar has too, or of the user.
            color: suggestion?.agentName
              ? stringToColor(suggestion.agentName)
              : user.color,
          }
        : undefined
    );
  }

  // Serialize concurrent updates to the same document by taking a row-level
  // lock before writing. The wait is already bounded by the transaction's
  // lock_timeout. When lastRevision is provided it becomes part of the
  // predicate, so a document modified since that revision matches no row.
  if (transaction) {
    const locked = await Document.unscoped().findOne({
      attributes: ["id", "stateGeneration"],
      where: {
        id: document.id,
        ...(lastRevision !== undefined && { revisionCount: lastRevision }),
      },
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      paranoid: false,
    });

    if (!locked && lastRevision !== undefined) {
      throw DocumentConflictError();
    }

    // The text was applied to state read before the lock, which must not be
    // saved over state of a later generation.
    if (
      locked &&
      text !== undefined &&
      locked.stateGeneration !== document.stateGeneration
    ) {
      throw DocumentConflictError("Document was modified during the update");
    }
  }

  if (deprecatedReason !== undefined) {
    // Reload under the lock so a concurrent restore cannot leave a stale note.
    await document.reload({ transaction, paranoid: false });
    if (document.isActive) {
      throw ValidationError("The document must be archived or deleted");
    }
    document.deprecatedReason = deprecatedReason?.trim() || null;
    // Keep the archive attribution and time shown in the banner unchanged.
    if (document.changed("deprecatedReason")) {
      await document.saveWithCtx(ctx, { silent: true });
    }
    return document;
  }

  const changed = document.changed();
  const { collection } = document;

  if (publish && cId) {
    if (!document.collectionId) {
      document.collectionId = cId;
    }
    await document.publish(ctx, { collectionId: cId });
  } else if (changed) {
    document.lastModifiedById = user.id;
    document.updatedBy = user;
    await document.saveWithCtx(ctx);
  }

  // A suggestion is reviewed and discussed as a comment thread, which
  // describes the change and has the id of its marks.
  const content = suggestionId ? DocumentHelper.toProsemirror(document) : null;
  if (
    suggestionId &&
    content &&
    SuggestionHelper.ids(content).includes(suggestionId)
  ) {
    const comment = await Comment.createWithCtx(ctx, {
      id: suggestionId,
      kind: CommentKind.Suggestion,
      agentName: suggestion?.agentName ?? null,
      agentAvatarUrl: suggestion?.agentAvatarUrl ?? null,
      data: SuggestionHelper.excerpt(content, suggestionId),
      createdById: user.id,
      documentId: document.id,
    });
    comment.createdBy = user;
  }

  if (document.ownerIds !== previousOwnerIds) {
    await document.grantOwnerAccess(
      ctx,
      difference(document.ownerIds, previousOwnerIds)
    );
  }

  // Publishing can move the document to another collection, and the save
  // hooks can attach a collection that has no membership data. Reload in
  // those cases so that policies stay accurate.
  if (publish || document.collection !== collection) {
    return await Document.findByPkWithCtx(ctx, document.id, {
      rejectOnEmpty: true,
    });
  }

  return document;
}
