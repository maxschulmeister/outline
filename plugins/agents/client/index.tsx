import { t } from "i18next";
import { SparklesIcon } from "outline-icons";
import { createLazyComponent } from "~/components/LazyLoad";
import stores from "~/stores";
import { Hook, PluginManager } from "~/utils/PluginManager";
import { getFocusedSplitPane } from "~/utils/splitView";
import config from "../plugin.json";
import { agentContext, readEditorContext } from "./editorContext";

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
      onSelect: (editor) => {
        const documentId = editor.props.id;
        if (!documentId) {
          return;
        }
        const context = readEditorContext(editor);
        if (context?.kind === "selection") {
          agentContext.pin(documentId, context);
        }
        agentContext.requestFocus(documentId);
        stores.ui.setRightSidebar(`plugin:${config.id}`, getFocusedSplitPane());
      },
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
