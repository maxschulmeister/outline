import { ExpandedIcon } from "outline-icons";
import { ellipsis } from "polished";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { depths, s } from "@shared/styles";
import Scrollable from "~/components/Scrollable";
import { fadeAndScaleIn } from "~/styles/animations";

// fihub: the same menu parts as upstream, sized and colored like the shadcn
// dropdown menu: 28px items with a subtle highlight, 4px of padding and a
// ring instead of a heavy shadow. The mobile drawer keeps upstream's larger
// touch targets.

type BaseMenuItemProps = {
  disabled?: boolean;
  $active?: boolean;
  $dangerous?: boolean;
};

const highlighted = css<BaseMenuItemProps>`
  color: ${(props) =>
    props.$dangerous ? "var(--ui-destructive)" : "var(--ui-accent-foreground)"};
  background: ${(props) =>
    props.$dangerous
      ? `color-mix(in oklab, var(--ui-destructive) ${props.theme.isDark ? 20 : 10}%, transparent)`
      : "var(--ui-accent)"};
  cursor: var(--pointer);
`;

const BaseMenuItemCSS = css<BaseMenuItemProps>`
  position: relative;
  display: flex;
  justify-content: flex-start;
  align-items: center;
  width: 100%;
  min-height: 44px;
  font-size: 16px;
  cursor: var(--pointer);
  user-select: none;
  white-space: nowrap;
  text-decoration: none;

  background: none;
  color: ${(props) =>
    props.$dangerous
      ? "var(--ui-destructive)"
      : "var(--ui-popover-foreground)"};

  margin: 0;
  border: 0;
  border-radius: calc(var(--ui-radius) * 0.8);
  padding: 0 12px;
  outline: none;

  ${(props) => props.disabled && "pointer-events: none; opacity: 0.5;"}

  svg {
    flex-shrink: 0;
  }

  ${(props) => props.$active && !props.disabled && highlighted}

  ${(props) =>
    !props.disabled &&
    css`
      &[data-highlighted],
      &[data-state="open"],
      &:focus-visible,
      [data-radix-menu-content]:has([data-menu-filter-input]:focus)
        &[data-menu-filter-highlighted] {
        ${highlighted}
      }
    `}

  ${breakpoint("tablet")`
    min-height: 28px;
    padding: 0 6px;
    font-size: 14px;
    line-height: 20px;
  `}
`;

type MenuButtonProps = BaseMenuItemProps & {
  $dangerous?: boolean;
};

export const MenuButton = styled.button<MenuButtonProps>`
  ${BaseMenuItemCSS}
`;

export const MenuInternalLink = styled(Link)<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
`;

export const MenuExternalLink = styled.a<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
`;

export const MenuSubTrigger = styled.div<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
  // Reserve space for the absolutely-positioned disclosure arrow so long
  // labels truncate before it rather than overlapping.
  padding-inline-end: 32px;

  ${breakpoint("tablet")`
    padding-inline-end: 28px;
  `}
`;

export const MenuSeparator = styled.hr`
  margin: 4px -4px;
  border: 0;
  height: 1px;
  background: var(--ui-border);
`;

export const MenuLabel = styled.div`
  ${ellipsis()}
  flex-grow: 1;
  display: flex;
  align-items: center;
  gap: 4px;
`;

export const MenuHeader = styled.h3`
  font-size: 13px;
  font-weight: 500;
  color: var(--ui-muted-foreground);
  margin: 12px 12px 4px;
  user-select: none;

  ${breakpoint("tablet")`
    font-size: 12px;
    line-height: 16px;
    margin: 0;
    padding: 4px 6px;
  `}
`;

export const MenuDisclosure = styled(ExpandedIcon)`
  transform: rotate(270deg);
  position: absolute;
  inset-inline-end: 4px;
  color: currentColor;
  opacity: 0.6;

  [dir="rtl"] & {
    transform: rotate(90deg);
  }
`;

// Icons are 24px boxes around a 16px glyph. The negative margin puts the
// glyph where shadcn puts its 16px icon, 6px from the edge and from the text.
export const MenuIconWrapper = styled.span`
  width: 24px;
  height: 24px;
  margin-inline-end: 2px;
  margin-inline-start: -4px;
  color: currentColor;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

export const SelectedIconWrapper = styled.span`
  width: 24px;
  height: 24px;
  margin-inline-end: -4px;
  color: currentColor;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

export const MenuBadge = styled.span`
  font-size: 12px;
  color: var(--ui-muted-foreground);
  margin-inline-start: 16px;
  flex-shrink: 0;
`;

export const MenuShortcut = styled.span`
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 12px;
  letter-spacing: 0.1em;
  font-feature-settings: "cv08", "zero";
  color: var(--ui-muted-foreground);
  margin-inline-start: 16px;
  flex-shrink: 0;
`;

type MenuContentProps = {
  maxHeightVar: string;
  transformOriginVar: string;
  /** The largest height of the menu, defaults to 85vh. */
  maxHeight?: string;
  /** Show the menu at once, without the opening animation. */
  $skipAnimation?: boolean;
};

export const MenuContent = styled(Scrollable).attrs<MenuContentProps>(
  (props) => ({
    // Fades the last item out at the bottom edge when the menu is scrollable.
    fadeTo: props.theme.menuBackground,
    bottomShadow: true,
  })
)<MenuContentProps>`
  z-index: ${depths.menu};
  min-width: 160px;
  max-width: 320px;
  min-height: 36px;
  max-height: ${({ maxHeight = "85vh", maxHeightVar }) =>
    `min(${maxHeight}, var(${maxHeightVar}))`};
  font-weight: normal;

  background: var(--ui-popover);
  color: var(--ui-popover-foreground);
  box-shadow: ${s("menuShadow")};
  border-radius: var(--ui-radius);
  // Vertical spacing comes from spacers rather than padding so that the bottom
  // fade, which is confined to the content box, can reach the menu's edge.
  padding: 0 4px;
  outline: none;

  &::before,
  &::after {
    content: "";
    display: block;
    height: 4px;
  }

  transform-origin: ${({ transformOriginVar }) => `var(${transformOriginVar})`};

  ${({ $skipAnimation }) =>
    !$skipAnimation &&
    css`
      &[data-state="open"] {
        animation: ${fadeAndScaleIn} 100ms ease-out;
      }
    `}

  @media print {
    display: none;
  }
`;
