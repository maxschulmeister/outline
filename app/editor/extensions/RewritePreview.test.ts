import type { EditorState } from "prosemirror-state";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import { createEditorState, parser, serializer } from "@shared/test/editor";
import {
  mapPassage,
  passageDecorations,
  passageSurroundings,
  replacePassage,
} from "./RewritePreview";

/**
 * Returns the positions of a text in a document.
 *
 * @param state the editor state.
 * @param text the text to find.
 * @returns the start and end of the text.
 */
function find(state: EditorState, text: string) {
  let from = -1;
  state.doc.descendants((node, pos) => {
    const index = node.isText ? (node.text ?? "").indexOf(text) : -1;
    if (from < 0 && index >= 0) {
      from = pos + index;
    }
    return from < 0;
  });
  return { from, to: from + text.length };
}

const rewrite = {
  parse: (text: string) => parser.parse(text),
  render: () => document.createElement("span"),
};
const card = { render: () => document.createElement("div") };

describe("passageDecorations", () => {
  it("highlights the passage until the rewrite arrives", () => {
    const state = createEditorState(parser.parse("One two three."));
    const passage = { ...find(state, "two"), text: "" };
    const positions = passageDecorations(state.doc, passage, rewrite, card)
      .find()
      .map((d) => [d.from, d.to]);
    const end = state.doc.child(0).nodeSize;
    expect(positions).toHaveLength(2);
    expect(positions).toEqual(
      expect.arrayContaining([
        [passage.from, passage.to],
        [end, end],
      ])
    );
  });

  it("dims part of a paragraph and shows the rewrite after it", () => {
    const state = createEditorState(parser.parse("One two three."));
    const passage = { ...find(state, "two"), text: "2" };
    const decorations = passageDecorations(state.doc, passage, rewrite, card);
    const hidden = decorations.find(passage.from, passage.to);
    expect(
      hidden.some(
        (d) =>
          d.from === passage.from &&
          d.to === passage.to &&
          JSON.stringify(d).includes(EditorStyleHelper.rewriteRemoved)
      )
    ).toBe(true);
    expect(decorations.find().some((d) => d.from === passage.to)).toBe(true);
  });

  it("dims only the words a rewrite of a paragraph changes", () => {
    const state = createEditorState(parser.parse("One two three four."));
    const passage = {
      ...find(state, "One two three four."),
      text: "One 2 three four!",
    };
    const decorations = passageDecorations(state.doc, passage, rewrite, card);
    const dimmed = decorations
      .find()
      .filter((d) =>
        JSON.stringify(d).includes(EditorStyleHelper.rewriteRemoved)
      )
      .map((d) => state.doc.textBetween(d.from, d.to));
    expect(dimmed).toEqual(["two", "."]);
    const widgets = decorations
      .find()
      .filter((d) => d.from === d.to)
      .map((d) => d.from);
    expect(widgets).toEqual(
      expect.arrayContaining([find(state, "two").to, find(state, ".").to])
    );
  });

  it("dims whole paragraphs and shows the rewrite after them", () => {
    const state = createEditorState(
      parser.parse("First.\n\nSecond.\n\nThird.")
    );
    const passage = {
      from: find(state, "First.").from,
      to: find(state, "Second.").to,
      text: "Both.",
    };
    const second = state.doc.child(0).nodeSize;
    const end = second + state.doc.child(1).nodeSize;
    const positions = passageDecorations(state.doc, passage, rewrite, card)
      .find()
      .map((d) => [d.from, d.to]);
    expect(positions).toEqual(
      expect.arrayContaining([
        [0, second],
        [second, end],
        [end, end],
      ])
    );
  });
});

it("keeps the passage when text is typed before it", () => {
  const state = createEditorState(parser.parse("One two three."));
  const passage = { ...find(state, "two"), text: "" };
  const tr = state.tr.insertText("Zero ", 1);
  expect(mapPassage(passage, tr.mapping)).toEqual({
    from: passage.from + 5,
    to: passage.to + 5,
    text: "",
  });
});

describe("replacePassage", () => {
  it("replaces part of a paragraph with a sentence", () => {
    const state = createEditorState(parser.parse("One two three."));
    const { from, to } = find(state, "two");
    const tr = replacePassage(state, from, to, parser.parse("**2**"));
    expect(serializer.serialize(tr.doc)).toBe("One **2** three.");
  });

  it("replaces paragraphs with paragraphs", () => {
    const state = createEditorState(
      parser.parse("First.\n\nSecond.\n\nThird.")
    );
    const from = find(state, "First.").from;
    const to = find(state, "Second.").to;
    const tr = replacePassage(state, from, to, parser.parse("A.\n\nB."));
    expect(serializer.serialize(tr.doc)).toBe("A.\n\nB.\n\nThird.");
  });
});

it("returns the text around a passage in its blocks", () => {
  const state = createEditorState(parser.parse("One two three.\n\nNext."));
  const { from, to } = find(state, "two");
  expect(passageSurroundings(state.doc, from, to)).toEqual({
    before: "One ",
    after: " three.",
  });
});
