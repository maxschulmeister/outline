// Selection badges in the composer, as in FigPal: text selected in the
// document goes into the message as a badge at the caret.
// - A badge has exactly one space before and after it, if there is text or a
//   badge next to it.
// - A new selection inserts a badge at the caret. If the caret is right after a
//   badge and its space (nothing typed after it, or the user clicked it), the
//   selection replaces that badge, and an empty selection removes it.
// - Backspace or Delete next to a badge removes the badge and its space.
// - Highlighted text stays, the badge goes after it. A caret inside a word puts
//   the badge after the word.
// - The editor toolbar's Ask agent action inserts the same badge.

import { defaultDirectiveFormatter } from "@assistant-ui/react";
import {
  $createDirectiveNodeWithFormatter,
  $isDirectiveNode,
  DirectiveNode,
  type DirectiveChipProps,
} from "@assistant-ui/react-lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  $createTextNode,
  $getNearestNodeFromDOMNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  CLICK_COMMAND,
  COMMAND_PRIORITY_NORMAL,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalNode,
  SKIP_DOM_SELECTION_TAG,
  TextNode,
} from "lexical";
import { reaction } from "mobx";
import { useEffect } from "react";
import styled from "styled-components";
import { s } from "@shared/styles";
import { useDocumentContext } from "~/components/DocumentContext";
import {
  quoteLines,
  SELECTION_TYPE,
  selectionBadgeItem,
  selectionSegments,
} from "../shared/selectionBadges";
import { agentContext, readSelection } from "./editorContext";

/**
 * A Lexical plugin of the agent composer that follows the document selection
 * and handles requests of the editor toolbar.
 *
 * @param props the document of the agent panel.
 * @returns nothing, it only registers listeners.
 */
export function SelectionBadges({ documentId }: { documentId: string }) {
  const [composer] = useLexicalComposerContext();
  const documentContext = useDocumentContext();

  // While the document editor has focus, its selection goes into the composer
  // without moving the focus.
  useEffect(() => {
    let last: string | undefined;
    const handleSelectionChange = () => {
      const { editor } = documentContext;
      if (!editor?.view.hasFocus()) {
        return;
      }
      const text = readSelection(editor);
      if (text === last) {
        return;
      }
      last = text;

      // A selection too long for a badge is only quoted by Ask agent.
      if (text && !selectionBadgeItem(text)) {
        return;
      }
      composer.update(() => $applySelection(text), {
        tag: SKIP_DOM_SELECTION_TAG,
        discrete: true,
      });
    };
    handleSelectionChange();
    window.document.addEventListener("selectionchange", handleSelectionChange);
    return () =>
      window.document.removeEventListener(
        "selectionchange",
        handleSelectionChange
      );
  }, [composer, documentContext]);

  // Ask agent in the editor toolbar, possibly before the panel opened.
  useEffect(
    () =>
      reaction(
        () => agentContext.pending(documentId),
        (texts) => {
          if (!texts) {
            return;
          }
          agentContext.take(documentId);
          composer.update(() => texts.forEach($quoteSelection), {
            discrete: true,
          });
          composer.focus();
        },
        { fireImmediately: true }
      ),
    [composer, documentId]
  );

  // Backspace and Delete next to a badge remove it with its space. Chrome
  // cannot move the caret over a badge, so the arrow keys jump over it.
  useEffect(() => {
    const remove = (backward: boolean) => (event: KeyboardEvent | null) => {
      const badge = $badgeBeside(backward, true);
      if (!badge) {
        return false;
      }
      event?.preventDefault();
      $removeBadge(badge);
      return true;
    };
    const move = (backward: boolean) => (event: KeyboardEvent) => {
      const badge =
        event.shiftKey || !$isRangeSelection($getSelection())
          ? null
          : $badgeBeside(backward, false);
      if (!badge) {
        return false;
      }
      event.preventDefault();
      if (backward) {
        badge.selectPrevious();
      } else {
        badge.selectNext(0, 0);
      }
      return true;
    };

    // A click on a badge puts the caret after it, so the next selection replaces it.
    const click = (event: MouseEvent) => {
      const { target } = event;
      const node =
        target instanceof Element && target.closest(`.${badgeClassName}`)
          ? $getNearestNodeFromDOMNode(target)
          : null;
      if (!$isBadge(node)) {
        return false;
      }
      $caretAfter(node);
      return true;
    };
    return mergeRegister(
      composer.registerCommand(CLICK_COMMAND, click, COMMAND_PRIORITY_NORMAL),
      composer.registerCommand(
        KEY_BACKSPACE_COMMAND,
        remove(true),
        COMMAND_PRIORITY_NORMAL
      ),
      composer.registerCommand(
        KEY_DELETE_COMMAND,
        remove(false),
        COMMAND_PRIORITY_NORMAL
      ),
      composer.registerCommand(
        KEY_ARROW_LEFT_COMMAND,
        move(true),
        COMMAND_PRIORITY_NORMAL
      ),
      composer.registerCommand(
        KEY_ARROW_RIGHT_COMMAND,
        move(false),
        COMMAND_PRIORITY_NORMAL
      )
    );
  }, [composer]);

  // The spaces next to badges, after each change of a badge or of the text next to one.
  useEffect(
    () =>
      mergeRegister(
        composer.registerNodeTransform(DirectiveNode, (node) => {
          if ($isBadge(node)) {
            $spaceAround(node);
          }
        }),
        composer.registerNodeTransform(TextNode, (node) => {
          const before = node.getPreviousSibling();
          const after = node.getNextSibling();
          if ($isBadge(before)) {
            $spaceAround(before);
          }
          if ($isBadge(after)) {
            $spaceAround(after);
          }
        })
      ),
    [composer]
  );

  // Marks the badge that the next selection replaces.
  useEffect(() => {
    let marked: HTMLElement | null = null;
    return composer.registerUpdateListener(({ editorState }) => {
      const key = editorState.read(() => $badgeBeside(true, true)?.getKey());
      const element = key ? composer.getElementByKey(key) : null;
      if (element === marked) {
        return;
      }
      marked?.removeAttribute("data-active");
      element?.setAttribute("data-active", "");
      marked = element;
    });
  }, [composer]);

  return null;
}

/**
 * A badge in the composer.
 *
 * @param props the label of the directive.
 * @returns the badge.
 */
export function SelectionBadge({ label }: DirectiveChipProps) {
  return <Badge className={badgeClassName}>{label}</Badge>;
}

/**
 * The text of a sent message, with its badges. Quote lines, which Ask agent
 * writes for a long selection, are set apart.
 *
 * @param props the text of the message.
 * @returns the message content.
 */
export function MessageText({ text }: { text: string }) {
  return (
    <>
      {selectionSegments(text).map((segment, index) =>
        segment.kind === "selection" ? (
          <Badge key={index} title={segment.text}>
            {segment.label}
          </Badge>
        ) : (
          <QuotedText key={index} text={segment.text} />
        )
      )}
    </>
  );
}

function QuotedText({ text }: { text: string }) {
  const blocks: { quote: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const quote = /^>( |$)/.test(line);
    const value = quote ? line.replace(/^> ?/, "") : line;
    const last = blocks[blocks.length - 1];
    if (last?.quote === quote) {
      last.lines.push(value);
    } else {
      blocks.push({ quote, lines: [value] });
    }
  }
  return (
    <>
      {blocks.map(({ quote, lines }, index) =>
        quote ? <Quote key={index}>{lines.join("\n")}</Quote> : lines.join("\n")
      )}
    </>
  );
}

const badgeClassName = "selection-badge";

/** Inserts a selection from Ask agent: a badge, or quote lines if it is too long. */
function $quoteSelection(text: string) {
  if (selectionBadgeItem(text)) {
    $applySelection(text);
    return;
  }
  const selection = $getSelection();
  const range = $isRangeSelection(selection)
    ? selection
    : $getRoot().selectEnd();
  if (range.anchor.offset > 0) {
    range.insertLineBreak();
  }
  range.insertRawText(`${quoteLines(text)}\n\n`);
}

function $applySelection(text: string | undefined) {
  // Without a caret (the composer never had focus), the badge goes at the end.
  const selection = $getSelection();
  if (!selection) {
    $getRoot().selectEnd();
  } else if ($isRangeSelection(selection) && !selection.isCollapsed()) {
    // Highlighted text stays, the badge goes after it.
    const { key, offset, type } = selection.isBackward()
      ? selection.anchor
      : selection.focus;
    selection.anchor.set(key, offset, type);
    selection.focus.set(key, offset, type);
  }

  // A caret inside a word moves to the end of the word, so the badge does not split it.
  const caret = $getSelection();
  const at =
    $isRangeSelection(caret) && caret.isCollapsed() ? caret.anchor : null;
  const node = at?.getNode();
  if (
    at &&
    $isTextNode(node) &&
    /\S/.test(node.getTextContent()[at.offset - 1] ?? "")
  ) {
    const content = node.getTextContent();
    const space = content.slice(at.offset).search(/\s/);
    const end = space === -1 ? content.length : at.offset + space;
    node.select(end, end);
  }

  const current = $badgeBeside(true, true);
  const item = text ? selectionBadgeItem(text) : undefined;
  if (!item) {
    if (current) {
      $removeBadge(current);
    }
    return;
  }
  const badge = $createDirectiveNodeWithFormatter(
    item,
    defaultDirectiveFormatter
  );
  if (current) {
    current.replace(badge);
  } else {
    $getSelection()?.insertNodes([badge]);
  }

  // The next selection replaces the badge, until the user types.
  $caretAfter(badge);
}

/**
 * The badge next to a collapsed caret, before or after it, or the selected
 * badge. With `space`, a space between the badge and the caret counts as
 * nothing typed.
 */
function $badgeBeside(backward: boolean, space: boolean): DirectiveNode | null {
  const selection = $getSelection();
  let node: LexicalNode | null | undefined;
  if ($isNodeSelection(selection)) {
    const nodes = selection.getNodes();
    node = nodes.length === 1 ? nodes[0] : null;
  } else if ($isRangeSelection(selection) && selection.isCollapsed()) {
    const { anchor } = selection;
    const at = anchor.getNode();
    if ($isTextNode(at)) {
      const content = at.getTextContent();
      const between = backward
        ? content.slice(0, anchor.offset)
        : content.slice(anchor.offset);
      if (between === "" || (space && between === " ")) {
        node = backward ? at.getPreviousSibling() : at.getNextSibling();
      }
    } else if ($isElementNode(at)) {
      node = at.getChildAtIndex(backward ? anchor.offset - 1 : anchor.offset);
    }
  }
  return $isBadge(node) ? node : null;
}

function $isBadge(node: LexicalNode | null | undefined): node is DirectiveNode {
  return (
    $isDirectiveNode(node) && node.getDirectiveItem().type === SELECTION_TYPE
  );
}

/** Sets the spaces at one end of a text node next to a badge to exactly one, keeping the caret in place. */
function $oneSpace(node: TextNode, atStart: boolean) {
  const content = node.getTextContent();
  const spaces = (content.match(atStart ? /^ */ : / *$/)?.[0] ?? "").length;
  if (spaces === 1) {
    return;
  }
  const next = atStart
    ? ` ${content.slice(spaces)}`
    : `${content.slice(0, content.length - spaces)} `;
  const selection = $getSelection();
  const points = $isRangeSelection(selection)
    ? [selection.anchor, selection.focus].filter(
        (point) => point.key === node.getKey()
      )
    : [];
  const offsets = points.map((point) => point.offset);
  node.setTextContent(next);
  points.forEach((point, index) => {
    const offset = offsets[index];

    // Text typed at the start moves with it. A caret at the end stays before an added space.
    const moved = atStart
      ? offset === 0
        ? 0
        : Math.max(1, offset - spaces + 1)
      : Math.min(offset, next.length);
    point.set(node.getKey(), moved, "text");
  });
}

/** One space between the badge and the text or badge next to it, on each side. */
function $spaceAround(badge: DirectiveNode) {
  const before = badge.getPreviousSibling();
  if ($isTextNode(before)) {
    $oneSpace(before, false);
  } else if ($isBadge(before)) {
    badge.insertBefore($createTextNode(" "));
  }
  const after = badge.getNextSibling();
  if ($isTextNode(after)) {
    $oneSpace(after, true);
  } else if ($isBadge(after)) {
    badge.insertAfter($createTextNode(" "));
  }
}

/** Puts the caret after the badge and its space. */
function $caretAfter(badge: DirectiveNode) {
  const after = badge.getNextSibling();
  const next = $isTextNode(after) ? after : $createTextNode(" ");
  if (next !== after) {
    badge.insertAfter(next);
  }
  $oneSpace(next, true);
  next.select(1, 1);
}

/** Removes the badge and the space after it. */
function $removeBadge(badge: DirectiveNode) {
  const after = badge.getNextSibling();
  badge.remove();
  if ($isTextNode(after) && after.getTextContent().startsWith(" ")) {
    after.spliceText(0, 1, "", true);
  }
}

const Badge = styled.span`
  padding: 0 4px;
  border: 1px solid ${s("divider")};
  border-radius: 4px;
  background: ${s("backgroundSecondary")};
  box-decoration-break: clone;
  cursor: default;

  [data-active] > & {
    border-color: ${s("inputBorderFocused")};
  }
`;

const Quote = styled.blockquote`
  margin: 0 0 4px;
  padding-inline-start: 8px;
  border-inline-start: 2px solid ${s("divider")};
  color: ${s("textSecondary")};
`;
