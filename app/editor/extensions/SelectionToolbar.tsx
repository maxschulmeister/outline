import { action, makeObservable, observable } from "mobx";
import type { EditorState, Selection } from "prosemirror-state";
import { NodeSelection, Plugin, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import Extension from "@shared/editor/lib/Extension";
import { isInNotice } from "@shared/editor/queries/isInNotice";
import { isMarkActive } from "@shared/editor/queries/isMarkActive";
import { isNodeActive } from "@shared/editor/queries/isNodeActive";
import {
  MenuItemGroup,
  MenuType,
  type MenuItem,
  type SelectionContext,
  type SelectionToolbarMenuDescriptor,
} from "@shared/editor/types";
import { isModKey, metaDisplay } from "@shared/utils/keyboard";
import { Hook, PluginManager } from "~/utils/PluginManager";
import { CodeBlockHoverToolbar } from "../components/CodeBlockHoverToolbar";
import { MentionHoverMenu } from "../components/MentionHoverMenu";
import { SelectionToolbar } from "../components/SelectionToolbar";
import getAttachmentMenuItems from "../menus/attachment";
import getCodeMenuItems from "../menus/code";

import getFormattingMenuItems from "../menus/formatting";
import getImageMenuItems from "../menus/image";
import getNoticeMenuItems from "../menus/notice";
import getReadOnlyMenuItems from "../menus/readOnly";
import getTableMenuItems from "../menus/table";
import getTableColMenuItems from "../menus/tableCol";
import getTableRowMenuItems from "../menus/tableRow";
import getVideoMenuItems from "../menus/video";

export default class SelectionToolbarExtension extends Extension {
  get name() {
    return "selection-toolbar";
  }

  get allowInReadOnly() {
    return true;
  }

  get plugins(): Plugin[] {
    return [
      new Plugin({
        view: () => ({
          update: this.handleUpdate,
        }),
        props: {
          handleDOMEvents: {
            focus: (view) => {
              this.handleUpdate(view, view.state);
              return false;
            },
          },
          handleKeyDown: (_view, event) => {
            if (!isModKey(event) || event.shiftKey || event.altKey) {
              return false;
            }

            // Plugins load after the editor can be created, so look them up per key press.
            const action = PluginManager.getHooks(Hook.SelectionAction).find(
              ({ value }) => value.shortcut === event.key.toLowerCase()
            );
            if (!action) {
              return false;
            }
            action.value.onSelect(this.editor);
            return true;
          },
        },
      }),
    ];
  }

  constructor(options: Partial<object> = {}) {
    super(options);
    makeObservable(this);
  }

  @observable
  state: Selection | boolean = false;

  /**
   * Returns all selection toolbar menu descriptors. Each descriptor declares
   * when it matches (via a predicate on SelectionContext) and what items to
   * show. The toolbar evaluates them in priority order and uses the first
   * match.
   *
   * @returns an array of selection toolbar menu descriptors.
   */
  selectionToolbarMenus(): SelectionToolbarMenuDescriptor[] {
    return [
      {
        priority: 100,
        align: "end",
        sticky: true,
        matches: (ctx) =>
          ctx.isInCodeBlock &&
          (ctx.isEmpty || ctx.selectedNodeType !== undefined),
        getItems: (ctx) => getCodeMenuItems(ctx),
      },
      {
        priority: 90,
        variant: MenuType.inline,
        matches: (ctx) => ctx.isTableSelected,
        getItems: (ctx) => getTableMenuItems(ctx),
      },
      {
        priority: 85,
        variant: MenuType.inline,
        matches: (ctx) => ctx.colIndex !== undefined,
        getItems: (ctx) => getTableColMenuItems(ctx),
      },
      {
        priority: 80,
        variant: MenuType.inline,
        matches: (ctx) => ctx.rowIndex !== undefined,
        getItems: (ctx) => getTableRowMenuItems(ctx),
      },
      {
        priority: 50,
        matches: (ctx) => ctx.selectedNodeType === "image",
        getItems: (ctx) =>
          getImageMenuItems(ctx, this.editor.props.canComment ?? false),
      },
      {
        priority: 50,
        matches: (ctx) => ctx.selectedNodeType === "attachment",
        getItems: (ctx) => getAttachmentMenuItems(ctx),
      },
      {
        priority: 50,
        matches: (ctx) => ctx.selectedNodeType === "video",
        getItems: (ctx) => getVideoMenuItems(ctx),
      },
      {
        priority: 30,
        matches: (ctx) => ctx.readOnly,
        getItems: (ctx) => [
          ...getReadOnlyMenuItems(ctx, this.editor.props.canComment ?? false),
          ...this.pluginMenuItems(ctx),
        ],
      },
      {
        priority: 20,
        align: "end",
        sticky: true,
        matches: (ctx) => ctx.isInNotice && ctx.isEmpty,
        getItems: (ctx) => getNoticeMenuItems(ctx),
      },
      {
        priority: 0,
        matches: () => true,
        getItems: (ctx) => [
          ...this.pluginMenus(ctx),
          ...getFormattingMenuItems(ctx),
          ...this.pluginMenuItems(ctx),
        ],
      },
    ];
  }

  /**
   * Returns the menus that plugins register on selected text, for the start
   * of the toolbar of an editable document.
   *
   * @param ctx - the current selection context.
   * @returns the plugin menus, followed by a separator.
   */
  private pluginMenus(ctx: SelectionContext): MenuItem[] {
    if (ctx.readOnly || ctx.isEmpty || ctx.isInCodeBlock) {
      return [];
    }
    const menus: MenuItem[] = PluginManager.getHooks(Hook.SelectionAction)
      .filter(({ value }) => value.menu)
      .map(({ value }) => ({
        group: MenuItemGroup.inline,
        label: value.label?.(),
        // The label names the menu, a tooltip would repeat it.
        tooltip: value.label?.() ?? value.tooltip(),
        icon: <value.icon />,
        children: () => value.menu?.(this.editor) ?? [],
      }));
    return menus.length ? [...menus, { name: "separator" }] : [];
  }

  /**
   * Returns toolbar items for actions that plugins register on selected text.
   *
   * @param ctx - the current selection context.
   * @returns the plugin menu items, preceded by a separator.
   */
  private pluginMenuItems(ctx: SelectionContext): MenuItem[] {
    // In an editable document, actions with a menu are in their menu.
    const actions = PluginManager.getHooks(Hook.SelectionAction).filter(
      ({ value }) => ctx.readOnly || !value.menu
    );
    if (ctx.isEmpty || ctx.isInCodeBlock || !actions.length) {
      return [];
    }
    return [
      { name: "separator" },
      ...actions.map(({ id, value }) => ({
        name: `plugin:${id}`,
        group: MenuItemGroup.inline,
        tooltip: value.tooltip(),
        shortcut: value.shortcut
          ? `${metaDisplay}+${value.shortcut.toUpperCase()}`
          : undefined,
        icon: <value.icon />,
        onClick: () => value.onSelect(this.editor),
      })),
    ];
  }

  private handleUpdate = action((view: EditorView, prevState: EditorState) => {
    this.state = this.calculateState(view, prevState);
  });

  private calculateState(
    view: EditorView,
    prevState: EditorState
  ): Selection | boolean {
    const { state } = view;
    const { selection, doc, schema } = state;

    if (isMarkActive(schema.marks.link)(state)) {
      return selection;
    }

    if (
      isNodeActive(schema.nodes.code_block)(state) ||
      isNodeActive(schema.nodes.code_fence)(state) ||
      (isInNotice(state) && selection.from > 0)
    ) {
      return this.isBlockToolbarAllowed(view, prevState) ? selection : false;
    }

    if (!selection || selection.empty) {
      return false;
    }

    if (
      selection instanceof NodeSelection &&
      selection.node.type.name === "hr"
    ) {
      return selection;
    }

    if (
      selection instanceof NodeSelection &&
      ["image", "attachment", "embed", "video"].includes(
        selection.node.type.name
      )
    ) {
      return selection;
    }

    if (selection instanceof NodeSelection) {
      return false;
    }

    const selectionText = doc.cut(selection.from, selection.to).textContent;
    if (selection instanceof TextSelection && !selectionText) {
      return false;
    }

    const fragment = selection.content().content;

    for (let i = 0; i < fragment.childCount; i++) {
      if (fragment.child(i).content.size) {
        return selection;
      }
    }

    return false;
  }

  /**
   * Whether a block toolbar can show, only for a selection the user placed.
   *
   * @param view The editor view.
   * @param prevState The editor state before this update.
   * @returns True if a block toolbar can show for the current selection.
   */
  private isBlockToolbarAllowed(view: EditorView, prevState: EditorState) {
    if (!view.editable || view.hasFocus()) {
      return true;
    }

    // Focus moves into the toolbar's own menus, keep it open while they edit
    // the block.
    return !!this.state && prevState.selection.eq(view.state.selection);
  }

  widget = (props: WidgetProps) => {
    const editorProps = this.editor.props;

    return (
      <>
        <SelectionToolbar
          {...props}
          isActive={!!this.state}
          selection={this.state ? (this.state as Selection) : undefined}
          canUpdate={editorProps.canUpdate}
          canComment={editorProps.canComment}
          isTemplate={editorProps.template === true}
        />
        {props.readOnly ? (
          <CodeBlockHoverToolbar
            rtl={props.rtl}
            isTemplate={editorProps.template === true}
          />
        ) : (
          <MentionHoverMenu rtl={props.rtl} />
        )}
      </>
    );
  };
}
