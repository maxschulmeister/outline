import i18n, { t } from "i18next";
import {
  CheckmarkIcon,
  GlobeIcon,
  GrowIcon,
  LightBulbIcon,
  ShrinkIcon,
  SmileyIcon,
  SparklesIcon,
  SummaryIcon,
} from "outline-icons";
import type { MenuItem } from "@shared/editor/types";
import { unicodeCLDRtoBCP47 } from "@shared/utils/date";
import { createLazyComponent } from "~/components/LazyLoad";
import type { Editor } from "~/editor";
import RewritePreview from "~/editor/extensions/RewritePreview";
import stores from "~/stores";
import { Hook, PluginManager } from "~/utils/PluginManager";
import { getFocusedSplitPane } from "~/utils/splitView";
import config from "../plugin.json";
import { agentContext, readSelection } from "./editorContext";
import { streamRewrite } from "./rewrite";

/** The languages that the Improve menu translates into. */
const languages = ["en", "de", "fr", "es", "it", "pt", "nl", "ja", "zh"];

/** Names the languages in the prompts, which are in English. */
const englishNameOf = new Intl.DisplayNames(["en"], { type: "language" });

/**
 * Opens the agent panel of the document with the selection.
 *
 * @param editor the document editor.
 */
function askAgent(editor: Editor) {
  const documentId = editor.props.id;
  if (!documentId) {
    return;
  }
  agentContext.request(documentId, readSelection(editor));
  stores.ui.setRightSidebar(`plugin:${config.id}`, getFocusedSplitPane());
}

/**
 * Rewrites the selection in place, as a preview to apply or discard.
 *
 * @param editor the document editor.
 * @param instruction how to rewrite it, in English for the model.
 */
function rewrite(editor: Editor, instruction: string) {
  const documentId = editor.props.id;
  if (!documentId) {
    return;
  }
  RewritePreview.of(editor)?.start(({ refinement, ...options }) =>
    streamRewrite({
      documentId,
      instruction: refinement ?? instruction,
      ...options,
    })
  );
}

/**
 * Returns the actions of the Improve menu of the selection toolbar.
 *
 * @param editor the document editor.
 * @returns the menu items.
 */
function improveMenu(editor: Editor): MenuItem[] {
  const action = (name: string, instruction: string): MenuItem => ({
    name: `agents:${name}`,
    onClick: () => rewrite(editor, instruction),
  });
  const keep = "Keep its meaning and formatting.";
  const tones = {
    professional: t("Professional"),
    casual: t("Casual"),
    friendly: t("Friendly"),
    confident: t("Confident"),
  };
  // Intl reads BCP 47 tags, such as "de-DE" for the locale "de_DE".
  const labelOf = new Intl.DisplayNames([unicodeCLDRtoBCP47(i18n.language)], {
    type: "language",
  });

  return [
    {
      ...action(
        "fix",
        "Fix its spelling and grammar. Keep its meaning, tone and formatting."
      ),
      label: t("Fix spelling & grammar"),
      icon: <CheckmarkIcon />,
    },
    {
      ...action(
        "shorter",
        "Make it shorter. Keep its key points and formatting."
      ),
      label: t("Make shorter"),
      icon: <ShrinkIcon />,
    },
    {
      ...action(
        "longer",
        "Make it longer, with more detail. Keep its tone and formatting."
      ),
      label: t("Make longer"),
      icon: <GrowIcon />,
    },
    {
      ...action("simplify", `Use simpler words. ${keep}`),
      label: t("Simplify"),
      icon: <LightBulbIcon />,
    },
    {
      label: t("Change tone"),
      icon: <SmileyIcon />,
      children: Object.entries(tones).map(([tone, label]) => ({
        ...action(`tone-${tone}`, `Use a ${tone} tone. ${keep}`),
        label,
      })),
    },
    {
      label: t("Translate"),
      icon: <GlobeIcon />,
      children: languages.map((code) => ({
        ...action(
          `translate-${code}`,
          `Translate it into ${englishNameOf.of(code)}. Keep its formatting.`
        ),
        label: labelOf.of(code) ?? code,
      })),
    },
    { name: "separator" },
    {
      ...action("summarize", "Summarize it."),
      label: t("Summarize"),
      icon: <SummaryIcon />,
    },
    {
      name: "agents:ask",
      label: t("Ask agent"),
      icon: <SparklesIcon />,
      onClick: () => askAgent(editor),
    },
  ];
}

PluginManager.add([
  {
    ...config,
    type: Hook.DocumentSidebar,
    value: {
      icon: SparklesIcon,
      component: createLazyComponent(() => import("./AgentPanel"), {
        exportName: "AgentPanel",
      }).Component,
    },
  },
  {
    ...config,
    type: Hook.SelectionAction,
    value: {
      icon: SparklesIcon,
      tooltip: () => t("Ask agent"),
      shortcut: "j",
      onSelect: (editor) => askAgent(editor),
      label: () => t("Improve"),
      menu: improveMenu,
    },
  },
  {
    ...config,
    type: Hook.AISettings,
    value: createLazyComponent(() => import("./Settings"), {
      exportName: "Settings",
    }).Component,
  },
]);
