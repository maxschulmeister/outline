import { TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { buildSelectionContext } from "@shared/editor/lib/buildSelectionContext";
import { createEditorState, parser } from "@shared/test/editor";
import type { Editor } from "~/editor";
import { Hook, PluginManager } from "~/utils/PluginManager";
import SelectionToolbarExtension from "./SelectionToolbar";

const onSelect = vi.fn();

beforeAll(() => {
  PluginManager.add({
    id: "assistant",
    name: "Assistant",
    type: Hook.SelectionAction,
    value: { icon: () => null, tooltip: () => "Ask", shortcut: "j", onSelect },
  });
});

function setup(selected: boolean) {
  const extension = new SelectionToolbarExtension();
  const editor = { props: {} } as unknown as Editor;
  extension.bindEditor(editor);
  const state = createEditorState(parser.parse("Some text"));
  const selection = TextSelection.create(state.doc, 1, selected ? 5 : 1);
  return {
    extension,
    editor,
    state: state.apply(state.tr.setSelection(selection)),
  };
}

it.each([false, true])(
  "adds plugin actions for selected text (read-only: %s)",
  (readOnly) => {
    const { extension, editor, state } = setup(true);
    const ctx = buildSelectionContext(state, {
      readOnly,
      isTemplate: false,
      rtl: false,
    });
    const menu = extension
      .selectionToolbarMenus()
      .find((descriptor) => descriptor.matches(ctx));
    const item = menu
      ?.getItems(ctx)
      .find(({ name }) => name === "plugin:assistant");
    expect(item?.tooltip).toBe("Ask");
    item?.onClick?.();
    expect(onSelect).toHaveBeenLastCalledWith(editor);
  }
);

it("does not add plugin actions without a selection", () => {
  const { extension, state } = setup(false);
  const ctx = buildSelectionContext(state, {
    readOnly: false,
    isTemplate: false,
    rtl: false,
  });
  const items = extension
    .selectionToolbarMenus()
    .find((descriptor) => descriptor.matches(ctx))
    ?.getItems(ctx);
  expect(items?.some(({ name }) => name === "plugin:assistant")).toBe(false);
});

it("runs plugin actions by their shortcut", () => {
  const { extension, editor } = setup(false);
  const handleKeyDown = extension.plugins[0].props.handleKeyDown;
  const view = {} as EditorView;
  const press = (init: KeyboardEventInit) =>
    handleKeyDown?.call(
      extension.plugins[0],
      view,
      new KeyboardEvent("keydown", { metaKey: true, ctrlKey: true, ...init })
    );
  onSelect.mockClear();
  expect(press({ key: "k" })).toBe(false);
  expect(press({ key: "j", shiftKey: true })).toBe(false);
  expect(onSelect).not.toHaveBeenCalled();
  expect(press({ key: "j" })).toBe(true);
  expect(onSelect).toHaveBeenCalledWith(editor);
});
