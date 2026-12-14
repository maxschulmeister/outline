import { observer } from "mobx-react";
import { Action } from "~/components/Actions";
import Button from "~/components/Button";
import { useSplitView } from "~/components/SplitView/context";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import type { RightSidebarPanel } from "~/stores/UiStore";
import { Hook, PluginManager } from "~/utils/PluginManager";

interface Props {
  /** Whether the header is narrow, in which case only icons are shown. */
  isCompact: boolean;
}

/**
 * Header buttons that toggle the right sidebar panels of document sidebar
 * plugins, such as Agents, in the current pane.
 *
 * @param props the component props.
 * @returns the buttons.
 */
export const DocumentSidebarActions = observer(function DocumentSidebarActions({
  isCompact,
}: Props) {
  const { ui } = useStores();
  const { pane } = useSplitView();
  const panel = ui.getRightSidebar(pane);

  return PluginManager.getHooks(Hook.DocumentSidebar).map(
    ({ id, name, value: { icon: Icon } }) => {
      const pluginPanel: RightSidebarPanel = `plugin:${id}`;
      const isOpen = panel === pluginPanel;

      return (
        <Action key={id}>
          <Tooltip content={isCompact ? name : undefined} side="bottom">
            <Button
              neutral
              icon={<Icon aria-hidden />}
              aria-label={isCompact ? name : undefined}
              aria-expanded={isOpen}
              onClick={() =>
                ui.setRightSidebar(isOpen ? null : pluginPanel, pane)
              }
            >
              {isCompact ? null : name}
            </Button>
          </Tooltip>
        </Action>
      );
    }
  );
});
