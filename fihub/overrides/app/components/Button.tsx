import type { LocationDescriptor } from "history";
import { DisclosureIcon } from "outline-icons";
import * as React from "react";
import styled, { css } from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { MOBILE_TOUCH_TARGET } from "@shared/constants";
import type { Props as ActionButtonProps } from "~/components/ActionButton";
import ActionButton from "~/components/ActionButton";
import { undraggableOnDesktop } from "~/styles";

// fihub: same component as upstream with the variants of the shadcn button.
// Primary is shadcn's default variant, neutral is outline, neutral with
// borderOnHover is ghost and danger is destructive. Structure, props and the
// Inner export match upstream so that styled(Button) extensions still apply.

type RealProps = {
  $fullwidth?: boolean;
  $borderOnHover?: boolean;
  $neutral?: boolean;
  $danger?: boolean;
};

const mix = (color: string, percent: number) =>
  `color-mix(in oklab, var(${color}) ${percent}%, transparent)`;

const primary = css`
  background: var(--ui-primary);
  color: var(--ui-primary-foreground);

  &:hover:not(:disabled),
  &[aria-expanded="true"] {
    background: ${mix("--ui-primary", 80)};
  }
`;

const outline = css`
  background: var(--ui-background);
  border-color: var(--ui-border);
  color: var(--ui-foreground);

  &:hover:not(:disabled),
  &[aria-expanded="true"] {
    background: var(--ui-muted);
  }

  ${(props) =>
    props.theme.isDark &&
    `
    background: ${mix("--ui-input", 30)};
    border-color: var(--ui-input);

    &:hover:not(:disabled),
    &[aria-expanded="true"] {
      background: ${mix("--ui-input", 50)};
    }
  `}
`;

const ghost = css`
  background: transparent;
  color: var(--ui-foreground);

  &:hover:not(:disabled),
  &[aria-expanded="true"] {
    background: ${(props) =>
      props.theme.isDark ? mix("--ui-muted", 50) : "var(--ui-muted)"};
  }
`;

const destructive = css`
  background: ${(props) => mix("--ui-destructive", props.theme.isDark ? 20 : 10)};
  color: var(--ui-destructive);

  &:hover:not(:disabled),
  &[aria-expanded="true"] {
    background: ${(props) =>
      mix("--ui-destructive", props.theme.isDark ? 30 : 20)};
  }

  &:focus-visible {
    border-color: ${mix("--ui-destructive", 40)};
    box-shadow: 0 0 0 3px ${mix("--ui-destructive", 20)};
  }
`;

const RealButton = styled(ActionButton)<RealProps>`
  display: ${(props) => (props.$fullwidth ? "block" : "inline-block")};
  width: ${(props) => (props.$fullwidth ? "100%" : "auto")};
  margin: 0;
  padding: 0;
  border: 1px solid transparent;
  background-clip: padding-box;
  border-radius: var(--ui-radius);
  font-size: 14px;
  font-weight: 500;
  height: 32px;
  text-decoration: none;
  flex-shrink: 0;
  cursor: var(--pointer);
  user-select: none;
  appearance: none !important;
  outline: none;
  transition:
    background 150ms,
    border-color 150ms,
    box-shadow 150ms;
  ${undraggableOnDesktop()}

  ${breakpoint("mobile", "tablet")`
    height: ${MOBILE_TOUCH_TARGET}px;
    font-size: 16px;
  `};

  &::-moz-focus-inner {
    padding: 0;
    border: 0;
  }

  &:focus-visible {
    border-color: var(--ui-ring);
    box-shadow: 0 0 0 3px ${mix("--ui-ring", 50)};
  }

  &:active:not([aria-haspopup]) {
    translate: 0 1px;
  }

  &:disabled {
    cursor: default;
    pointer-events: none;
    opacity: 0.5;
  }

  ${(props) =>
    props.$danger
      ? destructive
      : props.$neutral
        ? props.$borderOnHover
          ? ghost
          : outline
        : primary}
`;

const Label = styled.span<{ hasIcon?: boolean }>`
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;

  ${(props) => props.hasIcon && "padding-inline-start: 2px;"};
`;

interface InnerProps {
  disclosure?: boolean;
  hasIcon?: boolean;
  hasText?: boolean;
}

// Icons are 24px boxes around a 16px glyph, so the padding next to an icon is
// 4px less than shadcn's, which places the glyph where shadcn places its icon.
export const Inner = styled.span<InnerProps>`
  display: flex;
  padding: 0 10px;
  padding-inline-end: ${(props) => (props.disclosure ? 4 : 10)}px;
  line-height: ${(props) => (props.hasIcon ? 24 : 30)}px;
  justify-content: center;
  align-items: center;
  min-height: 30px;

  ${(props) => props.hasIcon && props.hasText && "padding-inline-start: 4px;"};
  ${(props) => props.hasIcon && !props.hasText && "padding: 0 3px;"};

  ${breakpoint("mobile", "tablet")`
    min-height: ${MOBILE_TOUCH_TARGET - 2}px;
    padding: 0 15px;
    padding-inline-end: ${(props: InnerProps) => (props.disclosure ? 7 : 15)}px;
    ${(props: InnerProps) =>
      props.hasIcon && props.hasText && "padding-inline-start: 11px;"};
    ${(props: InnerProps) =>
      props.hasIcon &&
      !props.hasText &&
      `padding: 0 ${(MOBILE_TOUCH_TARGET - 26) / 2}px;`};
  `};
`;

export type Props<T> = ActionButtonProps & {
  icon?: React.ReactNode;
  children?: React.ReactNode;
  disclosure?: boolean;
  neutral?: boolean;
  danger?: boolean;
  fullwidth?: boolean;
  as?: T;
  to?: LocationDescriptor;
  borderOnHover?: boolean;
  hideIcon?: boolean;
  href?: string;
  "data-on"?: string;
  "data-event-category"?: string;
  "data-event-action"?: string;
  ref?: React.Ref<HTMLButtonElement>;
};

function Button<T extends React.ElementType = "button">(
  props: Props<T> & React.ComponentPropsWithoutRef<T>
) {
  const {
    ref,
    type,
    children,
    value,
    disclosure,
    neutral,
    action,
    icon,
    borderOnHover,
    hideIcon,
    fullwidth,
    danger,
    ...rest
  } = props;
  const hasText = !!children || value !== undefined;
  const ic = hideIcon ? undefined : (action?.icon ?? icon);
  const hasIcon = ic !== undefined;

  return (
    <RealButton
      type={type || "button"}
      ref={ref}
      $neutral={neutral}
      action={action}
      $danger={danger}
      $fullwidth={fullwidth}
      $borderOnHover={borderOnHover}
      data-variant={danger ? "danger" : neutral ? "neutral" : "primary"}
      {...rest}
    >
      <Inner hasIcon={hasIcon} hasText={hasText} disclosure={disclosure}>
        {hasIcon && typeof ic !== "function" && ic}
        {hasText && <Label hasIcon={hasIcon}>{children || value}</Label>}
        {disclosure && <StyledDisclosureIcon />}
      </Inner>
    </RealButton>
  );
}

const StyledDisclosureIcon = styled(DisclosureIcon)`
  opacity: 0.6;
`;

export default Button;
