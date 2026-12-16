import { DOMSerializer, Schema } from "prosemirror-model";
import ExtensionManager from "../lib/ExtensionManager";
import { richExtensions, withComments } from "../nodes";

const extensionManager = new ExtensionManager(withComments(richExtensions));
const suggestionSchema = new Schema({
  nodes: extensionManager.nodes,
  marks: extensionManager.marks,
});

/**
 * Renders text with a suggestion insertion mark.
 */
function render(color: string | null) {
  const text = suggestionSchema.text("new", [
    suggestionSchema.marks.suggestion_insertion.create({ id: "a", color }),
  ]);
  const container = document.createElement("div");
  container.appendChild(
    DOMSerializer.fromSchema(suggestionSchema).serializeFragment(
      suggestionSchema.nodes.paragraph.create(null, text).content
    )
  );
  return container.querySelector<HTMLElement>("[data-suggestion-id]");
}

// Rendering needs a DOM.
describe.runIf(typeof document !== "undefined")("suggestion marks", () => {
  it("color the suggestion in the color of its author", () => {
    const el = render("#e5456d");
    expect(el?.style.getPropertyValue("--suggestion-color")).toBe("#e5456d");
    expect(el?.getAttribute("data-suggestion-color")).toBe("pink");
  });

  it("omit the palette key for a custom hex outside the author palette", () => {
    const el = render("#123456");
    expect(el?.style.getPropertyValue("--suggestion-color")).toBe("#123456");
    expect(el?.getAttribute("data-suggestion-color")).toBeNull();
  });

  it("ignore a color that is not a hex color", () => {
    expect(render("red;background:url(x)")?.getAttribute("style")).toBeNull();
    expect(
      render("red;background:url(x)")?.getAttribute("data-suggestion-color")
    ).toBeNull();
    expect(render(null)?.getAttribute("style")).toBeNull();
    expect(render(null)?.getAttribute("data-suggestion-color")).toBeNull();
  });
});
