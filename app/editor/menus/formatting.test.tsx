import { TextSelection } from "prosemirror-state";
import { buildSelectionContext } from "@shared/editor/lib/buildSelectionContext";
import type { MenuItem } from "@shared/editor/types";
import { createEditorState, parser } from "@shared/test/editor";
import formattingMenuItems from "./formatting";

/**
 * Returns the formatting toolbar items with the first word of a document
 * selected.
 *
 * @param markdown the document.
 * @returns the toolbar items.
 */
function itemsFor(markdown: string) {
  const state = createEditorState(parser.parse(markdown));
  let from = 0;
  state.doc.descendants((node, pos) => {
    if (!from && node.isText) {
      from = pos;
    }
    return !from;
  });
  const selection = TextSelection.create(state.doc, from, from + 4);
  const selected = state.apply(state.tr.setSelection(selection));
  const ctx = buildSelectionContext(selected, {
    readOnly: false,
    isTemplate: false,
    rtl: false,
  });
  return { items: formattingMenuItems(ctx), state: selected };
}

const children = (item: MenuItem | undefined) =>
  typeof item?.children === "function" ? item.children() : item?.children;

const byTooltip = (items: MenuItem[], tooltip: string) =>
  items.find((item) => item.tooltip === tooltip);

describe("turn into", () => {
  it.each([
    ["Some text", "Text"],
    ["# Some text", "Big heading"],
    ["- Some text", "Bulleted list"],
    ["- # Some text", "Bulleted list"],
  ])("labels the menu with the block type of %j", (markdown, label) => {
    const { items } = itemsFor(markdown);
    expect(byTooltip(items, "Turn into")?.label).toBe(label);
  });

  it("replaces the separate block buttons", () => {
    const { items } = itemsFor("Some text");
    expect(items.some((item) => item.name === "heading")).toBe(false);
    expect(items.some((item) => item.name === "bullet_list")).toBe(false);
  });

  it("checks the current type and turns it back into text", () => {
    const { items, state } = itemsFor("- Some text");
    const types = children(byTooltip(items, "Turn into")) ?? [];
    const list = types.find((type) => type.label === "Bulleted list");
    const text = types.find((type) => type.label === "Text");

    expect(list?.active?.(state)).toBe(true);
    expect(text?.active?.(state)).toBe(false);
    expect(text?.name).toBe("bullet_list");

    // Choosing the current type again keeps it.
    expect(list?.name).toBeUndefined();
  });
});

it("offers underline", () => {
  const { items } = itemsFor("Some text");
  expect(items.some((item) => item.name === "underline")).toBe(true);
});

it("opens text color and highlight from one button", () => {
  const { items } = itemsFor("Some text");
  expect(byTooltip(items, "Color")?.popover).toBeDefined();
  expect(byTooltip(items, "Text color")).toBeUndefined();
  expect(byTooltip(items, "Highlight")).toBeUndefined();
});

describe("more options", () => {
  it("holds the indent controls of a list", () => {
    const { items } = itemsFor("- Some text");
    const more = children(byTooltip(items, "More options")) ?? [];
    expect(
      more.filter((item) => item.visible !== false).map(({ name }) => name)
    ).toEqual(["outdentList", "indentList"]);
  });

  it("is hidden without options", () => {
    const { items } = itemsFor("Some text");
    expect(byTooltip(items, "More options")?.visible).toBe(false);
  });
});
