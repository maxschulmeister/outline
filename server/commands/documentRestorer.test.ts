import { SuggestionHelper } from "@shared/editor/lib/SuggestionHelper";
import { TextEditMode } from "@shared/types";
import { createContext } from "@server/context";
import { parser } from "@server/editor";
import type { User } from "@server/models";
import { Comment, Document, Revision } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { buildDocument, buildUser } from "@server/test/factories";
import { getTestServer, withContext } from "@server/test/support";
import documentUpdater from "./documentUpdater";

const server = getTestServer();

/**
 * Restores a document to a revision through the API.
 *
 * @param user the user who restores it.
 * @param document the document.
 * @param revision the revision.
 * @returns the restored document.
 */
async function restore(user: User, document: Document, revision: Revision) {
  const res = await server.post("/api/documents.restore", user, {
    body: { id: document.id, revisionId: revision.id },
  });
  expect(res.status).toEqual(200);
  return Document.findByPk(document.id, { rejectOnEmpty: true });
}

describe("documentRestorer", () => {
  describe("with a revision that has a suggestion", () => {
    /**
     * Builds a document with a revision that has a pending suggestion, then
     * changes the document so the revision can be restored.
     */
    const setup = async () => {
      const user = await buildUser();
      const document = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
        text: "One two",
      });
      await withContext(user, (ctx) =>
        documentUpdater(ctx, {
          document,
          text: "three",
          editMode: TextEditMode.Patch,
          findText: "two",
          suggestion: { agentName: "Claude" },
        })
      );
      const revision = await Revision.createFromDocument(
        createContext({ user }),
        document
      );
      const thread = await Comment.findOne({
        where: { documentId: document.id },
        rejectOnEmpty: true,
      });
      return { user, document, revision, thread };
    };

    it("keeps a suggestion whose thread is still open", async () => {
      const { user, document, revision, thread } = await setup();

      const restored = await restore(user, document, revision);

      expect(
        SuggestionHelper.ids(DocumentHelper.toProsemirror(restored))
      ).toEqual([thread.id]);
    });

    it("leaves out a suggestion whose thread was resolved", async () => {
      const { user, document, revision, thread } = await setup();
      thread.resolve(user);
      await thread.save();

      const restored = await restore(user, document, revision);

      expect(DocumentHelper.toProsemirror(restored).toJSON()).toEqual(
        parser.parse("One two").toJSON()
      );
    });
  });
});
