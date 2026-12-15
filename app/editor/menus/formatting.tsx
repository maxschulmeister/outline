import {
  BoldIcon,
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  BlockQuoteIcon,
  LinkIcon,
  StrikethroughIcon,
  OrderedListIcon,
  BulletedListIcon,
  TodoListIcon,
  InputIcon,
  CommentIcon,
  ItalicIcon,
  OutdentIcon,
  IndentIcon,
  CopyIcon,
  Heading3Icon,
  TableMergeCellsIcon,
  TableSplitCellsIcon,
  PaletteIcon,
  CollapseIcon,
  MoreIcon,
} from "outline-icons";
import type * as React from "react";
import { colorLabel } from "./colorLabel";

import { getMarksBetween } from "@shared/editor/queries/getMarksBetween";
import { isInList } from "@shared/editor/queries/isInList";
import { isListActive } from "@shared/editor/queries/isListActive";
import { isMarkActive } from "@shared/editor/queries/isMarkActive";
import { isNodeActive } from "@shared/editor/queries/isNodeActive";
import {
  MenuItemGroup,
  type MenuItem,
  type SelectionContext,
} from "@shared/editor/types";
import { metaDisplay } from "@shared/utils/keyboard";
import { t } from "i18next";
import CircleIcon from "~/components/Icons/CircleIcon";
import TextColorIcon from "~/components/Icons/TextColorIcon";
import { TextIcon } from "~/components/Icons/TextIcon";
import { UnderlineIcon } from "~/components/Icons/UnderlineIcon";
import { ColorPicker, TextColorSwatch } from "../components/ColorPicker";
import {
  getColorSetForSelectedCells,
  hasCellSelectionBackground,
  hasNodeAttrMarkCellSelection,
  isMergedCellSelection,
  isMultipleCellSelection,
} from "@shared/editor/queries/table";
import type { CellSelection } from "prosemirror-tables";
import TableCell from "@shared/editor/nodes/TableCell";
import Highlight from "@shared/editor/marks/Highlight";
import TextColor from "@shared/editor/marks/TextColor";
import {
  findPreset,
  presetSwatch,
  type ThemedPresetColor,
} from "@shared/utils/color";
import type { Mark, MarkType } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { DottedCircleIcon } from "~/components/Icons/DottedCircleIcon";

/**
 * Returns menu items for the default formatting selection toolbar.
 *
 * @param ctx - the current selection context.
 * @returns an array of menu items.
 */
export default function formattingMenuItems(ctx: SelectionContext): MenuItem[] {
  const {
    schema,
    state,
    isTemplate,
    isMobile,
    isEmpty,
    isInCode,
    isInCodeBlock,
    isTableCell,
  } = ctx;

  // With a cursor rather than a range the highlight that matters is the one
  // that will be applied to the text typed next, which is not in the document.
  const findMark = (type: MarkType) =>
    isEmpty
      ? (state.storedMarks || state.selection.$from.marks()).find(
          (mark) => mark.type === type
        )
      : getMarksBetween(state.selection.from, state.selection.to, state).find(
          ({ mark }) => mark.type === type
        )?.mark;
  const highlight = findMark(schema.marks.highlight);
  const textColor = findMark(schema.marks.text_color);

  const cellSelectionHasBackground = isTableCell
    ? hasNodeAttrMarkCellSelection(
        state.selection as CellSelection,
        "background"
      )
    : false;

  const selectedCellsColorSet = getColorSetForSelectedCells(state.selection);
  const canFormat = !isInCodeBlock;

  const blockTypes = getBlockTypes(ctx);
  const currentBlockType =
    blockTypes.find((type) => type.wraps && type.active(state)) ??
    blockTypes.find((type) => !type.wraps && type.active(state));
  const isInBulletOrOrderedList = isInList(state, {
    types: ["ordered_list", "bullet_list"],
  });
  const isInCheckboxList = isInList(state, { types: ["checkbox_list"] });
  const colorSwatch = textColor?.attrs.color
    ? presetSwatch(TextColor.presetColors, textColor.attrs.color)
    : highlight
      ? presetSwatch(
          Highlight.presetColors,
          highlight.attrs.color || Highlight.defaultColor.value
        )
      : undefined;

  const moreItems: MenuItem[] = [
    {
      name: "placeholder",
      label: t("Placeholder"),
      icon: <InputIcon />,
      active: isMarkActive(schema.marks.placeholder),
      visible: isTemplate,
    },
    {
      name: "outdentList",
      label: t("Outdent"),
      icon: <OutdentIcon />,
      visible: isInBulletOrOrderedList,
    },
    {
      name: "indentList",
      label: t("Indent"),
      icon: <IndentIcon />,
      visible: isInBulletOrOrderedList,
    },
    {
      name: "outdentCheckboxList",
      label: t("Outdent"),
      icon: <OutdentIcon />,
      visible: isInCheckboxList,
    },
    {
      name: "indentCheckboxList",
      label: t("Indent"),
      icon: <IndentIcon />,
      visible: isInCheckboxList,
    },
  ];

  // The block controls come first, so they are the ones on screen with a bare
  // cursor and the bar scrolls right to the text controls for a selection.
  return [
    {
      group: MenuItemGroup.block,
      tooltip: t("Turn into"),
      label: currentBlockType?.label ?? t("Text"),
      visible: canFormat,
      children: () => [
        {
          label: t("Text"),
          icon: <TextIcon />,
          // Text undoes the current type.
          name: currentBlockType?.name,
          attrs: currentBlockType?.attrs,
          active: () => !currentBlockType,
        },
        ...blockTypes.map((type) => ({
          label: type.label,
          icon: type.icon,
          // Choosing the current type again keeps it.
          name: type === currentBlockType ? undefined : type.name,
          attrs: type.attrs,
          active: type.active,
          visible: type.visible,
        })),
      ],
    },
    {
      name: "mergeCells",
      group: MenuItemGroup.block,
      tooltip: t("Merge cells"),
      icon: <TableMergeCellsIcon />,
      visible: isMultipleCellSelection(state),
    },
    {
      name: "splitCell",
      group: MenuItemGroup.block,
      tooltip: t("Split cell"),
      icon: <TableSplitCellsIcon />,
      visible: isMergedCellSelection(state),
    },
    {
      name: "separator",
      visible: canFormat,
    },
    {
      name: "strong",
      group: MenuItemGroup.inline,
      tooltip: t("Bold"),
      shortcut: `${metaDisplay}+B`,
      icon: <BoldIcon />,
      active: isMarkActive(schema.marks.strong),
      visible: canFormat,
    },
    {
      name: "em",
      group: MenuItemGroup.inline,
      tooltip: t("Italic"),
      shortcut: `${metaDisplay}+I`,
      icon: <ItalicIcon />,
      active: isMarkActive(schema.marks.em),
      visible: canFormat,
    },
    {
      name: "underline",
      group: MenuItemGroup.inline,
      tooltip: t("Underline"),
      shortcut: `${metaDisplay}+U`,
      icon: <UnderlineIcon />,
      active: isMarkActive(schema.marks.underline),
      visible: canFormat,
    },
    {
      name: "strikethrough",
      group: MenuItemGroup.inline,
      tooltip: t("Strikethrough"),
      shortcut: `${metaDisplay}+D`,
      icon: <StrikethroughIcon />,
      active: isMarkActive(schema.marks.strikethrough),
      visible: canFormat,
    },
    {
      name: "code_inline",
      group: MenuItemGroup.inline,
      tooltip: t("Code"),
      shortcut: `${metaDisplay}+E`,
      icon: <CodeIcon />,
      active: isMarkActive(schema.marks.code_inline),
      visible: canFormat,
    },
    {
      name: "separator",
      visible: !isInCodeBlock,
    },
    {
      name: "addLink",
      group: MenuItemGroup.inline,
      tooltip: t("Create link"),
      shortcut: `${metaDisplay}+K`,
      icon: <LinkIcon />,
      attrs: { href: "" },
      active: isMarkActive(schema.marks.link, undefined, { exact: true }),
      // A link cannot be made without text to attach it to.
      visible: canFormat && !isEmpty,
    },
    {
      group: MenuItemGroup.inline,
      tooltip: t("Color"),
      icon: <TextColorIcon color={colorSwatch} />,
      visible:
        !isInCode &&
        !isTableCell &&
        !!(schema.marks.text_color || schema.marks.highlight),
      popover: (onClose) => (
        <ColorPicker
          onSelect={onClose}
          sections={[
            ...(schema.marks.text_color
              ? [
                  {
                    title: t("Text color"),
                    items: colorMenuItems({
                      name: "text_color",
                      type: schema.marks.text_color,
                      mark: textColor,
                      presets: TextColor.presetColors,
                      swatch: (color) => <TextColorSwatch color={color} />,
                    }),
                  },
                ]
              : []),
            ...(schema.marks.highlight
              ? [
                  {
                    title: t("Highlight"),
                    items: colorMenuItems({
                      name: "highlight",
                      type: schema.marks.highlight,
                      mark: highlight,
                      presets: Highlight.presetColors,
                      swatch: (color) => (
                        <CircleIcon retainColor color={color} />
                      ),
                    }),
                  },
                ]
              : []),
          ]}
        />
      ),
    },
    {
      group: MenuItemGroup.inline,
      tooltip: t("Background color"),
      icon:
        selectedCellsColorSet.size > 1 ? (
          <CircleIcon color="rainbow" />
        ) : selectedCellsColorSet.size === 1 ? (
          <CircleIcon
            retainColor
            color={presetSwatch(
              TableCell.presetColors,
              selectedCellsColorSet.values().next().value
            )}
          />
        ) : (
          <PaletteIcon />
        ),
      visible: !isInCode && isTableCell,
      children: (): MenuItem[] => [
        {
          name: "toggleCellSelectionBackgroundAndCollapseSelection",
          label: t("None"),
          icon: <DottedCircleIcon retainColor color="transparent" />,
          active: () => (cellSelectionHasBackground ? false : true),
          attrs: { color: null },
        },
        ...TableCell.presetColors.map((preset) => ({
          name: "toggleCellSelectionBackgroundAndCollapseSelection",
          label: colorLabel(preset.value),
          icon: <CircleIcon retainColor color={preset.swatch} />,
          active: () =>
            hasCellSelectionBackground(
              state.selection as CellSelection,
              preset.value
            ),
          attrs: { color: preset.value },
        })),
        ...(selectedCellsColorSet.size === 1 &&
        !TableCell.isPresetColor(selectedCellsColorSet.values().next().value)
          ? [
              {
                name: "toggleCellSelectionBackgroundAndCollapseSelection",
                label: selectedCellsColorSet.values().next().value,
                icon: (
                  <CircleIcon
                    retainColor
                    color={selectedCellsColorSet.values().next().value}
                  />
                ),
                active: () => true,
                attrs: { color: selectedCellsColorSet.values().next().value },
              },
            ]
          : []),
      ],
    },
    {
      name: "comment",
      group: MenuItemGroup.inline,
      tooltip: t("Comment"),
      shortcut: `${metaDisplay}+⌥+M`,
      icon: <CommentIcon />,
      label: isInCodeBlock ? t("Comment") : undefined,
      active: isMarkActive(
        schema.marks.comment,
        { resolved: false },
        { exact: true }
      ),
    },
    {
      name: "separator",
      visible: isInCode && !isInCodeBlock && (!isMobile || !isEmpty),
    },
    {
      name: "copyToClipboard",
      group: MenuItemGroup.inline,
      icon: <CopyIcon />,
      tooltip: t("Copy"),
      shortcut: `${metaDisplay}+C`,
      // Copy acts on the selected text, so it has nothing to do without one.
      visible: isInCode && !isInCodeBlock && (!isMobile || !isEmpty),
    },
    {
      name: "separator",
    },
    {
      group: MenuItemGroup.block,
      tooltip: t("More options"),
      icon: <MoreIcon />,
      visible: moreItems.some((item) => item.visible),
      children: moreItems,
    },
  ];
}

interface BlockType {
  /** The name of the command that turns a block into this type. */
  name: string;
  label: string;
  icon: React.ReactNode;
  attrs?: Record<string, string | number>;
  active: (state: EditorState) => boolean;
  /** Whether the type contains other blocks, such as a list or a quote. */
  wraps?: boolean;
  visible?: boolean;
}

/**
 * Returns the block types that a selection can be turned into.
 *
 * @param ctx - the current selection context.
 * @returns the block types.
 */
function getBlockTypes({ schema, isTableCell }: SelectionContext): BlockType[] {
  const heading = (level: number, label: string, icon: React.ReactNode) => ({
    name: "heading",
    label,
    icon,
    attrs: { level },
    active: isNodeActive(schema.nodes.heading, { level }),
  });

  return [
    heading(1, t("Big heading"), <Heading1Icon />),
    heading(2, t("Medium heading"), <Heading2Icon />),
    heading(3, t("Small heading"), <Heading3Icon />),
    {
      name: "bullet_list",
      label: t("Bulleted list"),
      icon: <BulletedListIcon />,
      active: isListActive(schema.nodes.bullet_list),
      wraps: true,
      visible: !isTableCell,
    },
    {
      name: "ordered_list",
      label: t("Ordered list"),
      icon: <OrderedListIcon />,
      active: isListActive(schema.nodes.ordered_list),
      wraps: true,
      visible: !isTableCell,
    },
    {
      name: "checkbox_list",
      label: t("Todo list"),
      icon: <TodoListIcon />,
      active: isListActive(schema.nodes.checkbox_list),
      wraps: true,
      visible: !isTableCell,
    },
    {
      name: "blockquote",
      label: t("Quote"),
      icon: <BlockQuoteIcon />,
      active: isNodeActive(schema.nodes.blockquote),
      wraps: true,
      visible: !isTableCell,
    },
    {
      name: "container_toggle",
      label: t("Toggle block"),
      icon: <CollapseIcon />,
      active: isNodeActive(schema.nodes.container_toggle),
      wraps: true,
    },
    {
      name: "code_block",
      label: t("Code block"),
      icon: <CodeIcon />,
      active: isNodeActive(schema.nodes.code_block),
    },
  ];
}

interface ColorMenuOptions {
  /** The name of the command that applies the mark. */
  name: string;
  /** The color mark type. */
  type: MarkType;
  /** The mark in the current selection, if any. */
  mark: Mark | undefined;
  /** The preset colors to offer. */
  presets: ThemedPresetColor[];
  /** Renders the swatch of a color. */
  swatch: (color: string) => React.ReactNode;
}

/**
 * Returns menu items to apply, change or remove a color mark.
 *
 * @param options - the color mark and the colors to offer.
 * @returns an array of menu items.
 */
function colorMenuItems({
  name,
  type,
  mark,
  presets,
  swatch,
}: ColorMenuOptions): MenuItem[] {
  const current: string | undefined = mark?.attrs.color ?? undefined;
  // Custom colors can no longer be picked, but existing ones are still shown.
  const currentPreset = current ? findPreset(presets, current) : undefined;
  const isCustom = !!current && !currentPreset;

  return [
    ...(mark
      ? [
          {
            name,
            label: t("None"),
            icon: <DottedCircleIcon retainColor color="transparent" />,
            active: () => false,
            attrs: { color: current ?? null },
          },
        ]
      : []),
    ...presets.map((preset) => {
      // A preset that an earlier version stored as hex matches by that value,
      // so that it shows as active and toggles off.
      const color =
        preset === currentPreset && current ? current : preset.value;

      return {
        name,
        label: colorLabel(preset.value),
        icon: swatch(preset.swatch),
        active: isMarkActive(type, { color }),
        attrs: { color },
      };
    }),
    ...(current && isCustom
      ? [
          {
            name,
            label: current,
            icon: swatch(current),
            active: () => true,
            attrs: { color: current },
          },
        ]
      : []),
  ];
}
