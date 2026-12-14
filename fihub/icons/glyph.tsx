import type { Icon as PhosphorIcon, IconWeight } from "@phosphor-icons/react";
import * as React from "react";

/** The props of an outline-icons component. */
export interface IconProps {
  className?: string;
  style?: React.CSSProperties;
  color?: string;
  size?: number;
  onClick?: (ev: React.MouseEvent<SVGElement>) => void;
  theme?: Record<string, unknown>;
  children?: React.ReactNode;
}

/** Props that outline-icons components take to pick a drawing. */
interface StateProps {
  checked?: boolean;
  expanded?: boolean;
  open?: boolean;
  outline?: boolean;
}

/** A Phosphor icon and, optionally, its weight. */
type Drawing = [PhosphorIcon] | [PhosphorIcon, IconWeight];

// outline-icons draw a glyph of about 16px inside a 24px box. A wider view box
// gives Phosphor glyphs the same margin, so they keep their visual size.
const VIEW_BOX = "-36 -36 328 328";

const render = (
  [Glyph, weight = "regular"]: Drawing,
  {
    color = "currentColor",
    size = 24,
    theme: _theme,
    checked: _checked,
    expanded: _expanded,
    open: _open,
    outline: _outline,
    ...rest
  }: IconProps & StateProps,
  ref: React.Ref<SVGSVGElement>
) => (
  <Glyph
    ref={ref}
    weight={weight}
    color={color}
    size={size}
    viewBox={VIEW_BOX}
    {...rest}
  />
);

/**
 * Wraps a Phosphor icon in the outline-icons component interface.
 *
 * @param icon the Phosphor icon.
 * @param weight the Phosphor weight, regular by default.
 * @returns the icon component.
 */
export function glyph(icon: PhosphorIcon, weight?: IconWeight) {
  const drawing: Drawing = weight ? [icon, weight] : [icon];
  return React.forwardRef<SVGSVGElement, IconProps & StateProps>((props, ref) =>
    render(drawing, props, ref)
  );
}

/**
 * Builds an icon component that picks its Phosphor icon from its props, such
 * as a checked or an expanded state.
 *
 * @param pick returns the drawing for the props.
 * @returns the icon component.
 */
export function variant(pick: (props: StateProps) => Drawing) {
  return React.forwardRef<SVGSVGElement, IconProps & StateProps>((props, ref) =>
    render(pick(props), props, ref)
  );
}
