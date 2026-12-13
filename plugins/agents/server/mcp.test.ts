import { TeamPreference } from "@shared/types";
import { buildDocument, buildUser, buildViewer } from "@server/test/factories";
import { callDocumentTool } from "./mcp";

describe("callDocumentTool", () => {
  const patch = { findText: "original", text: "updated" };

  async function setup() {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "The original sentence.",
    });
    return { user, document };
  }

  it("fetches only the current document regardless of the supplied arguments", async () => {
    const { user, document } = await setup();
    const other = await buildDocument({ teamId: user.teamId, userId: user.id });

    const result = await callDocumentTool(user, document.id, false, "fetch", {
      resource: "collection",
      id: other.collectionId,
      limit: 1,
    });

    expect(result.trim()).toBe(document.text);
    expect(result).not.toContain(other.id);
  });

  it("includes text beyond the default MCP page without sending share metadata", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: `${"Introduction. ".repeat(1500)}Final paragraph.`,
    });
    const result = await callDocumentTool(
      user,
      document.id,
      false,
      "fetch",
      {}
    );
    expect(result).toContain("Final paragraph.");
    expect(result).not.toContain("breadcrumb");
  });

  it.each([
    ["updated", "The updated sentence."],
    ["", "The  sentence."],
  ])("patches the matched text with %j", async (text, expected) => {
    const { user, document } = await setup();
    const result = await callDocumentTool(
      user,
      document.id,
      true,
      "update_document",
      {
        ...patch,
        text,
      }
    );

    expect(JSON.parse(result)).toMatchObject({
      success: true,
      id: document.id,
    });
    await document.reload();
    expect(document.text).toBe(expected);
  });

  it("replaces, appends, and prepends document content including empty documents", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "",
    });

    await callDocumentTool(user, document.id, true, "update_document", {
      editMode: "replace",
      text: "Roses are red,\nViolets are blue.",
    });
    await document.reload();
    expect(document.text).toContain("Roses are red,");

    await callDocumentTool(user, document.id, true, "update_document", {
      editMode: "append",
      text: "\n\nSugar is sweet.",
    });
    await document.reload();
    expect(document.text).toContain("Sugar is sweet.");

    await callDocumentTool(user, document.id, true, "update_document", {
      editMode: "prepend",
      text: "# Poem\n\n",
    });
    await document.reload();
    expect(document.text).toMatch(/^# Poem/);
  });

  it("rejects extra fields, document overrides, and invalid edits without writing", async () => {
    const { user, document } = await setup();
    const other = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: document.text,
    });
    const { title, text, revisionCount } = document;
    const otherRevision = other.revisionCount;

    for (const args of [
      { ...patch, id: other.id },
      { ...patch, editMode: "replace" },
      { ...patch, title: "Renamed" },
      { ...patch, findText: "" },
      { findText: patch.findText },
      { editMode: "append", text: "" },
      { editMode: "prepend", text: "" },
      { editMode: "replace", text: "Poem", id: other.id },
      { editMode: "replace", text: "Poem", title: "Renamed" },
    ]) {
      await expect(
        callDocumentTool(user, document.id, true, "update_document", args)
      ).rejects.toMatchObject({ id: "validation_error" });
    }

    await document.reload();
    await other.reload();
    expect(document).toMatchObject({ title, text, revisionCount });
    expect(other).toMatchObject({ text, revisionCount: otherRevision });
  });

  it("rejects writes in read-only mode and other tools even in edit mode", async () => {
    const { user, document } = await setup();
    const { revisionCount } = document;

    await expect(
      callDocumentTool(user, document.id, false, "update_document", patch)
    ).rejects.toMatchObject({ id: "authorization_error" });
    await expect(
      callDocumentTool(user, document.id, true, "list_documents", {})
    ).rejects.toMatchObject({ id: "authorization_error" });
    await document.reload();
    expect(document.revisionCount).toBe(revisionCount);
  });

  it("respects the workspace MCP preference for reads and edits", async () => {
    const { user, document } = await setup();
    user.team.setPreference(TeamPreference.MCP, false);

    await expect(
      callDocumentTool(user, document.id, true, "fetch", {})
    ).rejects.toMatchObject({ id: "authorization_error" });
    await expect(
      callDocumentTool(user, document.id, true, "update_document", patch)
    ).rejects.toMatchObject({ id: "authorization_error" });
  });

  it("enforces MCP read and update policies independently of edit mode", async () => {
    const { user, document } = await setup();
    const outsider = await buildUser();
    const viewer = await buildViewer({ teamId: user.teamId });
    const { revisionCount } = document;

    await expect(
      callDocumentTool(outsider, document.id, true, "fetch", {})
    ).rejects.toThrow("Document tool failed");
    await expect(
      callDocumentTool(viewer, document.id, true, "update_document", patch)
    ).rejects.toThrow("Document tool failed");
    await document.reload();
    expect(document.revisionCount).toBe(revisionCount);
  });
});
