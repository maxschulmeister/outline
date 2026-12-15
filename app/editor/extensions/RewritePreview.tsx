import { action, makeObservable, observable } from "mobx";
import {
  DOMSerializer,
  Fragment,
  Slice,
  type Node as ProsemirrorNode,
} from "prosemirror-model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
} from "prosemirror-state";
import type { Mappable } from "prosemirror-transform";
import { Decoration, DecorationSet } from "prosemirror-view";
import Extension from "@shared/editor/lib/Extension";
import normalizePastedMarkdown from "@shared/editor/lib/markdown/normalize";
import { SuggestionHelper } from "@shared/editor/lib/SuggestionHelper";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import type { Editor } from "~/editor";
import { RewriteCard } from "../components/RewriteCard";

/** Streams a rewrite of a passage, for the preview. */
export type RewriteRun = (options: {
  /** The passage, in Markdown. */
  text: string;
  /** The text before the passage in its block, which stays. */
  before: string;
  /** The text after the passage in its block, which stays. */
  after: string;
  /** A change the user asked for, to the passage given as a rewrite before. */
  refinement?: string;
  signal: AbortSignal;
  /** Receives the rewrite so far. */
  onText: (text: string) => void;
}) => Promise<string>;

/** The passage that a rewrite replaces, and the rewrite so far. */
export interface Passage {
  from: number;
  to: number;
  /** The rewrite in Markdown, empty until it arrives. */
  text: string;
}

/** Reads and shows the rewrite of a passage. */
export interface RewriteRenderer {
  /** Parses the rewrite, which is Markdown. */
  parse: (text: string) => ProsemirrorNode | undefined;
  /** Renders rewritten content, inline or as blocks. */
  render: (content: Fragment, inline: boolean) => HTMLElement;
}

/**
 * Returns the decorations of a passage that is being rewritten: until the
 * rewrite arrives the passage is highlighted. A rewrite of part of a paragraph
 * as a paragraph shows like a suggestion: the words it removes are dimmed and
 * the words it adds follow them. Other rewrites dim the passage and follow it.
 * The card with the actions follows the last block of the passage.
 *
 * @param doc the document.
 * @param passage the passage and its rewrite.
 * @param rewrite parses and renders the rewrite.
 * @param card renders the card, and removes it.
 * @returns the decorations.
 */
export function passageDecorations(
  doc: ProsemirrorNode,
  passage: Passage,
  rewrite: RewriteRenderer,
  card: { render: () => HTMLElement; destroy?: (element: HTMLElement) => void }
): DecorationSet {
  const { from, to, text } = passage;
  const decorations: Decoration[] = [];
  const parsed = text ? rewrite.parse(text) : undefined;
  const cardWidget = (pos: number) =>
    Decoration.widget(pos, card.render, {
      key: "rewrite-card",
      side: 1,
      ignoreSelection: true,
      stopEvent: () => true,
      destroy: (node) => {
        if (node instanceof HTMLElement) {
          card.destroy?.(node);
        }
      },
    });

  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  const inlineRewrite = parsed && paragraphContent(parsed);
  if (inlineRewrite && $from.sameParent($to) && $from.parent.isTextblock) {
    const original = $from.parent.slice(
      $from.parentOffset,
      $to.parentOffset
    ).content;
    let pos = from;
    SuggestionHelper.diffInline(original, inlineRewrite).forEach(
      (run, index) => {
        const removed = run.before.reduce(
          (size, node) => size + node.nodeSize,
          0
        );
        if (!run.equal && removed) {
          decorations.push(
            Decoration.inline(pos, pos + removed, {
              class: EditorStyleHelper.rewriteRemoved,
            })
          );
        }
        pos += removed;
        if (!run.equal && run.after.length) {
          const added = Fragment.from(run.after);
          decorations.push(
            Decoration.widget(pos, () => rewrite.render(added, true), {
              key: `rewrite-${index}-${text}`,
              side: -1,
              ignoreSelection: true,
            })
          );
        }
      }
    );
    decorations.push(cardWidget($to.after(1)));
    return DecorationSet.create(doc, decorations);
  }

  let blockEnd = to;
  let rewritePos = to;
  let inline = true;

  doc.forEach((node, start) => {
    const end = start + node.nodeSize;
    if (end <= from || start >= to) {
      return;
    }
    blockEnd = end;
    if (!text) {
      return;
    }

    // A block without text outside the passage is dimmed as a whole, and the
    // rewrite follows it as blocks.
    const outside =
      doc.textBetween(start, Math.max(start, from)) +
      doc.textBetween(Math.min(end, to), end);
    if (!outside.trim()) {
      decorations.push(
        Decoration.node(start, end, { class: EditorStyleHelper.rewriteRemoved })
      );
      rewritePos = end;
      inline = false;
    } else {
      decorations.push(
        Decoration.inline(Math.max(start, from), Math.min(end, to), {
          class: EditorStyleHelper.rewriteRemoved,
        })
      );
      rewritePos = to;
      inline = true;
    }
  });

  if (parsed) {
    const content = (inline && paragraphContent(parsed)) || parsed.content;
    decorations.push(
      Decoration.widget(rewritePos, () => rewrite.render(content, inline), {
        key: `rewrite-${text}`,
        side: -1,
        ignoreSelection: true,
      })
    );
  } else {
    decorations.push(
      Decoration.inline(from, to, { class: EditorStyleHelper.rewriteOriginal })
    );
  }
  decorations.push(cardWidget(blockEnd));
  return DecorationSet.create(doc, decorations);
}

/** The most text around a passage that a rewrite gets, on each side. */
const surroundingLength = 500;

/**
 * Returns the text around a passage in the blocks where it starts and ends,
 * which tells a rewrite what the passage connects to.
 *
 * @param doc the document.
 * @param from the start of the passage.
 * @param to the end of the passage.
 * @returns the text before and after the passage.
 */
export function passageSurroundings(
  doc: ProsemirrorNode,
  from: number,
  to: number
) {
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  return {
    before: $from.parent
      .textBetween(0, $from.parentOffset, undefined, " ")
      .slice(-surroundingLength),
    after: $to.parent
      .textBetween($to.parentOffset, $to.parent.content.size, undefined, " ")
      .slice(0, surroundingLength),
  };
}

/**
 * Maps a passage through a change of the document. Text typed at its edges
 * stays outside of it.
 *
 * @param passage the passage.
 * @param mapping the mapping of the change.
 * @returns the passage in the changed document.
 */
export function mapPassage(passage: Passage, mapping: Mappable): Passage {
  return {
    ...passage,
    from: mapping.map(passage.from, 1),
    to: Math.max(mapping.map(passage.from, 1), mapping.map(passage.to, -1)),
  };
}

/**
 * Returns the content of a document that is a single paragraph.
 *
 * @param doc the document.
 * @returns the inline content, or undefined for other documents.
 */
function paragraphContent(doc: ProsemirrorNode) {
  const only = doc.childCount === 1 ? doc.firstChild : null;
  return only?.type === doc.type.schema.nodes.paragraph
    ? only.content
    : undefined;
}

/**
 * Returns a transaction that replaces a passage with a rewrite.
 *
 * @param state the editor state.
 * @param from the start of the passage.
 * @param to the end of the passage.
 * @param rewrite the rewrite, parsed as a document.
 * @returns the transaction.
 */
export function replacePassage(
  state: EditorState,
  from: number,
  to: number,
  rewrite: ProsemirrorNode
) {
  // A single paragraph goes into the text around it, like a paste.
  const content = paragraphContent(rewrite);
  const slice = content ? new Slice(content, 0, 0) : rewrite.slice(0);
  return state.tr.replaceRange(from, to, slice);
}

const pluginKey = new PluginKey<Passage | null>("rewritePreview");

type Status = "running" | "done" | "error";

/**
 * Shows a rewrite of the selected passage after the passage, which is dimmed,
 * with a card to apply, discard, retry or refine it. Nothing changes in the
 * document, and collaborators see nothing, until the rewrite is applied.
 */
export default class RewritePreview extends Extension {
  /**
   * Returns the rewrite preview of an editor.
   *
   * @param editor the editor.
   * @returns the extension, if the editor has it.
   */
  static of(editor: Editor) {
    return editor.extensions.extensions.find(
      (extension): extension is RewritePreview =>
        extension instanceof RewritePreview
    );
  }

  /** The state of the rewrite, undefined without a preview. */
  @observable
  status: Status | undefined = undefined;

  /** The message of a failed rewrite. */
  @observable
  error: string | undefined = undefined;

  constructor(options: Partial<object> = {}) {
    super(options);
    makeObservable(this);
  }

  get name() {
    return "rewrite-preview";
  }

  get plugins(): Plugin[] {
    return [
      new Plugin<Passage | null>({
        key: pluginKey,
        state: {
          init: () => null,
          apply: (tr, passage) => {
            const meta: Passage | null | undefined = tr.getMeta(pluginKey);
            if (meta !== undefined) {
              return meta;
            }
            return passage && tr.docChanged
              ? mapPassage(passage, tr.mapping)
              : passage;
          },
        },
        props: {
          decorations: (state) => {
            const passage = pluginKey.getState(state);
            return passage
              ? passageDecorations(
                  state.doc,
                  passage,
                  this.rewriteRenderer,
                  this.cardRenderer
                )
              : null;
          },
        },

        // The rewrite of a closed editor stops. Its callbacks check the abort,
        // so none of them reaches the destroyed view.
        view: () => ({ destroy: () => this.abort?.abort() }),
      }),
    ];
  }

  /**
   * Starts a rewrite of the selected passage.
   *
   * @param run streams the rewrite.
   */
  start(run: RewriteRun) {
    const { view } = this.editor;
    const { selection, doc } = view.state;
    if (selection.empty) {
      return;
    }
    // Only the selection changes, even if it starts or ends inside a word.
    const { from, to } = selection;
    const original = this.editor.serializer.serialize(doc.cut(from, to)).trim();
    if (!original) {
      return;
    }
    this.discard();
    this.run = run;
    this.surroundings = passageSurroundings(doc, from, to);
    this.original = original;

    // The selection collapses after the passage, so the toolbar closes.
    view.dispatch(
      view.state.tr
        .setMeta(pluginKey, { from, to, text: "" })
        .setSelection(TextSelection.near(doc.resolve(to), -1))
    );
    this.request(this.original);
  }

  /** Asks for a new rewrite of the passage. */
  retry = () => {
    this.setText("");
    this.request(this.original);
  };

  /**
   * Asks for a change to the rewrite.
   *
   * @param refinement the change.
   */
  refine = (refinement: string) => {
    const passage = this.passage;
    if (passage?.text) {
      this.request(passage.text, refinement);
    }
  };

  /** Replaces the passage with the rewrite. */
  apply = () => {
    const passage = this.passage;
    if (!passage?.text) {
      return;
    }
    const { view } = this.editor;
    const rewrite = this.parse(passage.text);
    if (rewrite) {
      view.dispatch(
        replacePassage(view.state, passage.from, passage.to, rewrite)
          .setMeta(pluginKey, null)
          .scrollIntoView()
      );
    }
    this.close();
  };

  /** Keeps the passage and closes the preview. */
  discard = () => {
    if (this.passage) {
      const { view } = this.editor;
      view.dispatch(view.state.tr.setMeta(pluginKey, null));
    }
    this.close();
  };

  private run: RewriteRun | undefined;

  private original = "";

  private surroundings = { before: "", after: "" };

  private abort: AbortController | undefined;

  /** Renders the card into the editor's React tree, outside the document. */
  private cardRenderer = {
    render: () => {
      const element = this.editor.renderToPortal(
        RewriteCard,
        { preview: this },
        false
      );
      element.contentEditable = "false";
      return element;
    },
    destroy: (element: HTMLElement) => this.editor.destroyPortal(element),
  };

  private get passage() {
    return pluginKey.getState(this.editor.view.state);
  }

  private request(text: string, refinement?: string) {
    const run = this.run;
    if (!run) {
      return;
    }
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    this.setStatus("running");
    run({
      text,
      ...this.surroundings,
      refinement,
      signal: abort.signal,
      onText: (rewrite) => {
        if (!abort.signal.aborted) {
          this.setText(rewrite);
        }
      },
    }).then(
      (rewrite) => {
        if (abort.signal.aborted) {
          return;
        }
        this.setText(rewrite);
        this.setStatus(rewrite ? "done" : "error");
      },
      (err: Error) => {
        if (!abort.signal.aborted) {
          this.setStatus("error", err.message);
        }
      }
    );
  }

  private setText(text: string) {
    const passage = this.passage;
    if (passage && passage.text !== text) {
      const { view } = this.editor;
      view.dispatch(view.state.tr.setMeta(pluginKey, { ...passage, text }));
    }
  }

  @action
  private setStatus(status: Status | undefined, error?: string) {
    this.status = status;
    this.error = error;
  }

  private close() {
    this.abort?.abort();
    this.abort = undefined;
    this.run = undefined;
    this.setStatus(undefined);
    this.editor.view.focus();
  }

  private parse(text: string) {
    return this.editor.pasteParser.parse(normalizePastedMarkdown(text));
  }

  /** Parses the rewrite, and renders it with the styles of a rewrite. */
  private rewriteRenderer: RewriteRenderer = {
    parse: (text) => this.parse(text),
    render: (content, inline) => {
      const element = document.createElement(inline ? "span" : "div");
      element.className = EditorStyleHelper.rewrite;
      element.appendChild(
        DOMSerializer.fromSchema(this.editor.schema).serializeFragment(content)
      );
      return element;
    },
  };
}
