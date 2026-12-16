import type { MarkSpec } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { findSuggestionColorKey, validateColorHex } from "../../utils/color";
import { getEventTargetElement } from "../lib/eventTarget";
import { SuggestionMarkName } from "../lib/SuggestionHelper";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import Mark from "./Mark";

/**
 * Returns the schema of a suggestion mark.
 *
 * @param className the class of the marked text.
 * @returns the mark spec.
 */
function suggestionSchema(className: string): MarkSpec {
  return {
    attrs: {
      id: { validate: "string" },
      /** The color of the author of the suggestion. */
      color: { default: null, validate: "string|null" },
    },

    // Suggestions may overlap other marks of their type, as comments do, so
    // collaborative editing keeps each of them.
    excludes: "",
    inclusive: false,
    toDOM: (mark) => {
      // The color is written into a style, so only a hex color is used.
      const color =
        typeof mark.attrs.color === "string" &&
        validateColorHex(mark.attrs.color)
          ? mark.attrs.color
          : null;
      const paletteKey = color ? findSuggestionColorKey(color) : undefined;

      return [
        "span",
        {
          class: className,
          "data-suggestion-id": mark.attrs.id,
          "data-suggestion-color": paletteKey,
          style: color ? `--suggestion-color: ${color}` : undefined,
        },
      ];
    },
  };
}

/** Options of the suggestion marks. */
interface SuggestionOptions {
  /** Called with the id of a suggestion when its text is clicked. */
  onClickCommentMark?: (commentId: string) => void;
}

/**
 * Text that a pending suggestion adds. A click on the text of a suggestion
 * focuses its comment thread, which has the same id.
 */
export class SuggestionInsertion extends Mark<SuggestionOptions> {
  get name() {
    return SuggestionMarkName.Insertion;
  }

  get schema(): MarkSpec {
    return suggestionSchema(EditorStyleHelper.suggestionInsertion);
  }

  commands() {
    return undefined;
  }

  get plugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mouseup: (_view, event: MouseEvent) => {
              const element = getEventTargetElement(event)?.closest(
                "[data-suggestion-id]"
              );
              const id = element?.getAttribute("data-suggestion-id");
              if (id) {
                this.options.onClickCommentMark?.(id);
              }
              return false;
            },
          },
        },
      }),
    ];
  }

  toMarkdown() {
    return {
      open: "{++",
      close: "++}",
      mixable: true,
      expelEnclosingWhitespace: true,
    };
  }
}

/** Text that a pending suggestion removes. */
export class SuggestionDeletion extends Mark {
  get name() {
    return SuggestionMarkName.Deletion;
  }

  get schema(): MarkSpec {
    return suggestionSchema(EditorStyleHelper.suggestionDeletion);
  }

  commands() {
    return undefined;
  }

  toMarkdown() {
    return {
      open: "{--",
      close: "--}",
      mixable: true,
      expelEnclosingWhitespace: true,
    };
  }
}
