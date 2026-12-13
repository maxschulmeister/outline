import { SparklesIcon } from "outline-icons";
import { createLazyComponent } from "~/components/LazyLoad";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";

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
    type: Hook.AISettings,
    value: createLazyComponent(() => import("./Settings"), {
      exportName: "Settings",
    }).Component,
  },
]);
