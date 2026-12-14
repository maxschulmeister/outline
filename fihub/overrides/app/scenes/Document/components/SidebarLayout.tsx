import { observer } from "mobx-react";
import { XIcon } from "@phosphor-icons/react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s, ellipsis } from "@shared/styles";
import Flex from "~/components/Flex";
import { HEADER_HEIGHT } from "~/components/Header";
import { PortalContext } from "~/components/Portal";
import { RightSidebarWrappedContext } from "~/components/RightSidebarContext";
import Scrollable from "~/components/Scrollable";
import Aside from "~/components/Sidebar/Aside";
import Tooltip from "~/components/Tooltip";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
} from "~/components/primitives/Drawer";
import useMobile from "~/hooks/useMobile";
import { draggableOnDesktop } from "~/styles";
import { Button } from "@fihub/ui/components/button";

// fihub: upstream's sidebar panel, closed with an X like shadcn's sheet
// instead of an arrow. The header keeps a 16px edge on both sides, and the
// title may hold controls of its own.

type Props = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  /* The title of the sidebar */
  title: React.ReactNode;
  /* The content of the sidebar */
  children: React.ReactNode;
  /* Called when the sidebar is closed */
  onClose?: () => void;
  /* Whether the sidebar should be scrollable */
  scrollable?: boolean;
};

function SidebarLayout({ title, onClose, children, scrollable = true }: Props) {
  const { t } = useTranslation();
  const isMobile = useMobile();
  const isWrapped = React.useContext(RightSidebarWrappedContext);
  const [drawerElement, setDrawerElement] =
    React.useState<HTMLDivElement | null>(null);

  const content = scrollable ? (
    <Scrollable hiddenScrollbars topShadow>
      {children}
    </Scrollable>
  ) : (
    children
  );

  if (isMobile) {
    return (
      <Drawer onClose={onClose} defaultOpen>
        <DrawerContent ref={setDrawerElement}>
          <DrawerTitle>{title}</DrawerTitle>
          <PortalContext.Provider value={drawerElement}>
            {content}
          </PortalContext.Provider>
        </DrawerContent>
      </Drawer>
    );
  }

  const inner = (
    <>
      <Header>
        <Title $text={typeof title === "string"}>{title}</Title>
        <Tooltip content={t("Close")} shortcut="Esc">
          <Button
            variant="ghost"
            size="icon-sm"
            className="-me-1.5"
            aria-label={t("Close")}
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </Tooltip>
      </Header>
      {content}
    </>
  );

  if (isWrapped) {
    return inner;
  }

  return <Aside>{inner}</Aside>;
}

const Title = styled.div<{ $text: boolean }>`
  ${(props) => (props.$text ? ellipsis() : "display: flex; align-items: center;")}
  font-size: 16px;
  font-weight: 600;
  user-select: none;
  min-width: 0;
  flex-grow: 1;
`;

const Header = styled(Flex)`
  ${draggableOnDesktop()}
  align-items: center;
  position: relative;
  gap: 4px;
  padding-block: 12px;
  padding-inline: 16px;
  min-height: ${HEADER_HEIGHT}px;
  color: ${s("text")};
  flex-shrink: 0;
`;

export default observer(SidebarLayout);
