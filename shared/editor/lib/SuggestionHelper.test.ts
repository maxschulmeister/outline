import { Node, Schema } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import {
  prosemirrorToYDoc,
  updateYFragment,
  yDocToProsemirrorJSON,
} from "y-prosemirror";
import ExtensionManager from "./ExtensionManager";
import { SuggestionError, SuggestionHelper } from "./SuggestionHelper";
import { richExtensions, withComments } from "../nodes";

const extensionManager = new ExtensionManager(withComments(richExtensions));
const schema = new Schema({
  nodes: extensionManager.nodes,
  marks: extensionManager.marks,
});
const parser = extensionManager.parser({
  schema,
  plugins: extensionManager.rulePlugins,
});
const serializer = extensionManager.serializer();

const id = "a3b5c7d9-0000-4000-8000-000000000001";

/**
 * Builds a suggestion that changes one Markdown document into another.
 */
function suggest(before: string, after: string) {
  return SuggestionHelper.build(parser.parse(before), parser.parse(after), id);
}

describe("SuggestionHelper.build", () => {
  it("shows a replaced word as removed, then added", () => {
    const doc = suggest(
      "Eyebrow: Financial planning for consumer brands",
      "Eyebrow: Analytics and financial planning for consumer brands"
    );
    expect(serializer.serialize(doc)).toEqual(
      "Eyebrow: {--Financial--}{++Analytics and financial++} planning for consumer brands"
    );
  });

  it("joins neighbouring words into one change", () => {
    const doc = suggest(
      "Rapidly growing brands that plan with us",
      "Rapidly growing brands that work alongside us"
    );
    expect(serializer.serialize(doc)).toEqual(
      "Rapidly growing brands that {--plan with--}{++work alongside++} us"
    );
  });

  it("shows removed text without an addition", () => {
    const doc = suggest(
      "Every number is checked against its source before your dashboards go live.",
      "Every number is checked against its source."
    );
    expect(serializer.serialize(doc)).toEqual(
      "Every number is checked against its source {--before your dashboards go live--}."
    );
  });

  it("shows a changed heading level as a removed and an added block", () => {
    const doc = suggest("## Hero", "### Hero");
    expect(serializer.serialize(doc)).toEqual(
      "## {--Hero--}\n\n### {++Hero++}"
    );
  });

  it("marks every block of a new list", () => {
    const doc = suggest("Steps:", "Steps:\n\n- Connect\n- Review");
    expect(serializer.serialize(doc)).toEqual(
      "Steps:\n\n* {++Connect++}\n* {++Review++}"
    );
  });

  it("cannot suggest a change to a block without text", () => {
    expect(() =>
      SuggestionHelper.build(
        parser.parse("One\n\nTwo"),
        parser.parse("One\n\n---\n\nTwo"),
        id
      )
    ).toThrow(SuggestionError);
  });

  it("cannot suggest a change to text with a pending suggestion", () => {
    expect(() =>
      SuggestionHelper.build(
        suggest("One two", "One three"),
        parser.parse("One four"),
        "other"
      )
    ).toThrow(SuggestionError);
  });

  it("returns the document when nothing changed", () => {
    const doc = parser.parse("Same");
    expect(SuggestionHelper.build(doc, parser.parse("Same"), id)).toBe(doc);
  });
});

describe("SuggestionHelper accept and reject", () => {
  const cases: Record<string, [string, string]> = {
    "a replaced word": [
      "Eyebrow: Financial planning for consumer brands",
      "Eyebrow: Analytics and financial planning for consumer brands",
    ],
    "removed text": [
      "Checked against its source before your dashboards go live.",
      "Checked against its source.",
    ],
    "added text": ["See your trajectory", "See your trajectory today"],
    "several changes in a paragraph": [
      "No manual modeling. Your first plan builds itself from your data.",
      "No manual work. Every source is audited, then your first plan builds itself.",
    ],
    "an added paragraph": ["One\n\nThree", "One\n\nTwo\n\nThree"],
    "a removed paragraph": ["One\n\nTwo\n\nThree", "One\n\nThree"],
    "a changed heading level": ["## Hero\n\nText", "### Hero\n\nText"],
    "a paragraph turned into a list": [
      "Connect, review",
      "- Connect\n- Review",
    ],
    "an added list item": ["- One\n- Three", "- One\n- Two\n- Three"],
    "a removed list item": ["- One\n- Two\n- Three", "- One\n- Three"],
    "an edited list item": [
      "1. Connect your apps.\n2. Know your numbers.",
      "1. Connect your apps.\n2. Know your numbers, updated daily.",
    ],
    "added bold": ["Know where you stand.", "Know **where** you stand."],
    "an edited table cell": [
      "| Plan | Price |\n| --- | --- |\n| Basic | 10 |",
      "| Plan | Price |\n| --- | --- |\n| Basic | 12 |",
    ],
    "an edited code block": [
      "```js\nconst a = 1;\n```",
      "```js\nconst a = 2;\n```",
    ],
    "a whole new document": ["", "# Title\n\nFirst paragraph"],
    "an edited quote": [
      "> Plus accuracy fixes.",
      "> Plus accuracy fixes and more.",
    ],
  };

  it.each(Object.entries(cases))(
    "accepting %s gives the new document",
    (_name, [before, after]) => {
      const tr = new Transform(suggest(before, after));
      SuggestionHelper.accept(tr, id);
      expect(tr.doc.toJSON()).toEqual(parser.parse(after).toJSON());
    }
  );

  it.each(Object.entries(cases))(
    "rejecting %s gives the old document",
    (_name, [before, after]) => {
      const tr = new Transform(suggest(before, after));
      SuggestionHelper.reject(tr, id);
      expect(tr.doc.toJSON()).toEqual(parser.parse(before).toJSON());
    }
  );

  it("leaves other suggestions in place", () => {
    const first = suggest("One two\n\nFour", "One three\n\nFour");
    const second = SuggestionHelper.build(
      first,
      schema.topNodeType.create(null, [
        first.child(0),
        parser.parse("Five").child(0),
      ]),
      "other"
    );
    const tr = new Transform(second);
    SuggestionHelper.accept(tr, id);
    expect(serializer.serialize(tr.doc)).toEqual(
      "One three\n\n{--Four--}{++Five++}"
    );
    expect(SuggestionHelper.ids(tr.doc)).toEqual(["other"]);
  });
});

describe("SuggestionHelper.ids", () => {
  it("lists pending suggestions in document order", () => {
    expect(SuggestionHelper.ids(suggest("One two", "One three"))).toEqual([id]);
    expect(SuggestionHelper.ids(parser.parse("One two"))).toEqual([]);
  });
});

describe("SuggestionHelper.withoutSuggestions", () => {
  it("returns the document as it was before the suggestions", () => {
    const doc = SuggestionHelper.withoutSuggestions(
      suggest("One two", "One three\n\nFour")
    );
    expect(doc.toJSON()).toEqual(parser.parse("One two").toJSON());
  });
});

describe("SuggestionHelper.isPending", () => {
  it("tells whether a range touches a suggestion", () => {
    const doc = suggest("Keep this. Change that.", "Keep this. Change it.");
    expect(SuggestionHelper.isPending(doc, 1, 5)).toBe(false);
    expect(SuggestionHelper.isPending(doc, 1, doc.content.size - 1)).toBe(true);
  });
});

describe("suggestions in collaborative editing", () => {
  it("keep their marks through the collaborative state", () => {
    const before = parser.parse("One two\n\n- Three");
    const doc = SuggestionHelper.build(
      before,
      parser.parse("One **three** four\n\n- Three\n- Five"),
      id
    );

    // The server applies a change to the existing state, as an update.
    const ydoc = prosemirrorToYDoc(before, "default");
    const type = ydoc.getXmlFragment("default");
    updateYFragment(ydoc, type, doc, {
      mapping: new Map(),
      isOMark: new Map(),
    });
    const synced = Node.fromJSON(
      schema,
      yDocToProsemirrorJSON(ydoc, "default")
    );
    expect(synced.toJSON()).toEqual(doc.toJSON());

    const fresh = prosemirrorToYDoc(doc, "default");
    const loaded = Node.fromJSON(
      schema,
      yDocToProsemirrorJSON(fresh, "default")
    );
    expect(loaded.toJSON()).toEqual(doc.toJSON());
  });
});

describe("SuggestionHelper.excerpt", () => {
  it("describes the old text above the new text, in the author's color", () => {
    const color = "#e5456d";
    const doc = SuggestionHelper.build(
      parser.parse("Eyebrow: Financial planning\n\nKeep this."),
      parser.parse(
        "Eyebrow: Analytics and financial planning\n\nKeep this.\n\nNew line."
      ),
      id,
      color
    );
    const attrs = { id, color };
    expect(SuggestionHelper.excerpt(doc, id)).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Financial",
              marks: [{ type: "suggestion_deletion", attrs }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Analytics and financial … New line.",
              marks: [{ type: "suggestion_insertion", attrs }],
            },
          ],
        },
      ],
    });
  });

  it("leaves out a side that only changes whitespace", () => {
    const doc = suggest(
      "Sales, marketing and accounting in one view.",
      "Sales, marketing, inventory and accounting in one view, updated daily."
    );
    const excerpt = SuggestionHelper.excerpt(doc, id);
    expect(() => Node.fromJSON(schema, excerpt)).not.toThrow();
  });

  it("shortens long changes", () => {
    const long = "word ".repeat(200).trim();
    const doc = suggest("Short.", long);
    const text = JSON.stringify(SuggestionHelper.excerpt(doc, id));
    expect(text).toContain("…");
    expect(text.length).toBeLessThan(1000);
  });
});
