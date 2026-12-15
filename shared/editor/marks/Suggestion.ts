import type { MarkSpec } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { SuggestionHelper, SuggestionMarkName } from "../lib/SuggestionHelper";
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
    },

    // Suggestions may overlap other marks of their type, as comments do, so
    // collaborative editing keeps each of them.
    excludes: "",
    inclusive: false,
    toDOM: (mark) => [
      "span",
      { class: className, "data-suggestion-id": mark.attrs.id },
    ],
  };
}

/**
 * Returns a command that accepts or rejects a suggestion.
 *
 * @param accept whether to accept rather than reject.
 * @param id the suggestion, or all suggestions when not given.
 * @returns the command.
 */
function resolveSuggestion(accept: boolean, id?: string): Command {
  return (state, dispatch) => {
    const tr = state.tr;
    if (accept) {
      SuggestionHelper.accept(tr, id);
    } else {
      SuggestionHelper.reject(tr, id);
    }
    if (!tr.docChanged) {
      return false;
    }
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

/** Text that a pending suggestion adds. */
export class SuggestionInsertion extends Mark {
  get name() {
    return SuggestionMarkName.Insertion;
  }

  get schema(): MarkSpec {
    return suggestionSchema(EditorStyleHelper.suggestionInsertion);
  }

  commands() {
    return {
      acceptSuggestion: (id: string) => resolveSuggestion(true, id),
      rejectSuggestion: (id: string) => resolveSuggestion(false, id),
      acceptAllSuggestions: () => resolveSuggestion(true),
      rejectAllSuggestions: () => resolveSuggestion(false),
    };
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
