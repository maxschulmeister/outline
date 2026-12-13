import { withTrailingNode } from "@shared/editor/lib/trailingNode";
import type { ProsemirrorData } from "@shared/types";
import { createContext } from "@server/context";
import { DocumentConflictError } from "@server/errors";
import { Document, type User } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { sequelize } from "@server/storage/database";

/** The document content before an agent turn edited it. */
export interface UndoSnapshot {
  /** The content before the first edit of the turn. */
  content: ProsemirrorData;
  /** The revision after the last edit of the turn. */
  lastRevision: number;
}

/**
 * Reads the current content of a document, to restore if the agent's edits are undone.
 *
 * @param documentId the document the agent is about to edit.
 * @returns the document content.
 */
export async function readDocumentContent(documentId: string) {
  const document = await Document.unscoped().findByPk(documentId, {
    rejectOnEmpty: true,
  });
  return DocumentHelper.toJSON(document);
}

/**
 * Reads the current revision of a document.
 *
 * @param documentId the document.
 * @returns the revision count.
 */
export async function readRevision(documentId: string) {
  const document = await Document.unscoped().findByPk(documentId, {
    attributes: ["id", "revisionCount"],
    rejectOnEmpty: true,
  });
  return document.revisionCount;
}

/**
 * Restores a document to its content before an agent turn, if nobody has
 * changed it since. Updates the collaborative state so open editors follow.
 *
 * @param user the user who undoes the edit.
 * @param documentId the edited document.
 * @param snapshot the content to restore and the revision it applies to.
 * @throws DocumentConflictError if the document changed after the agent's edits.
 */
export async function restoreDocumentContent(
  user: User,
  documentId: string,
  snapshot: UndoSnapshot
) {
  await sequelize.transaction(async (transaction) => {
    // Lock the row so the collaboration server cannot persist over the restore.
    const document = await Document.unscoped().findOne({
      where: { id: documentId },
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      rejectOnEmpty: true,
    });
    if (document.revisionCount !== snapshot.lastRevision) {
      throw DocumentConflictError(
        "The document has changed since the agent edited it."
      );
    }

    // Match the editor's normalized form so open editors do not repair it.
    const doc = withTrailingNode(
      DocumentHelper.toProsemirror(snapshot.content)
    );
    const content: ProsemirrorData = doc.toJSON();
    document.content = content;
    document.text = await DocumentHelper.toMarkdown(content, {
      includeTitle: false,
    });
    DocumentHelper.applyToState(document, doc);
    document.lastModifiedById = user.id;
    document.updatedBy = user;
    await document.saveWithCtx(createContext({ user, transaction }));
  });
}
