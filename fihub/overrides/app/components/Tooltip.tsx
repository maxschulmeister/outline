import * as React from "react";
import { shortcutSeparator } from "@shared/utils/keyboard";
import useMobile from "~/hooks/useMobile";
import { portalContainer } from "@fihub/radix/popup";
import {
  Tooltip as TooltipRoot,
  TooltipContent,
  TooltipTrigger,
} from "@fihub/ui/components/tooltip";

// fihub: the shadcn tooltip on UI SDK in place of the Radix tooltip. Same props
// as upstream; tooltips group without a provider, so the provider props and
// collision options other than padding have no effect.

export type Props = {
  /** The content to display in the tooltip. */
  content?: React.ReactNode;
  /** A keyboard shortcut to display next to the content */
  shortcut?: React.ReactNode;
  /** Whether to show the shortcut on a new line */
  shortcutOnNewline?: boolean;
  /** The preferred side of the trigger to render against when open */
  side?: "top" | "right" | "bottom" | "left";
  /** The distance in pixels from the trigger */
  sideOffset?: number;
  /** The preferred alignment against the trigger */
  align?: "start" | "center" | "end";
  /** An offset in pixels from the "start" or "end" alignment options */
  alignOffset?: number;
  /** When true, overrides the side and align preferences to prevent collisions with boundary edges */
  avoidCollisions?: boolean;
  /** The element used as the collision boundary */
  collisionBoundary?: Element | null | Array<Element | null>;
  /** The distance in pixels from the boundary edges where collision detection should occur */
  collisionPadding?:
    | number
    | Partial<Record<"top" | "right" | "bottom" | "left", number>>;
  /** Whether the tooltip should be open by default */
  defaultOpen?: boolean;
  /** The controlled open state of the tooltip */
  open?: boolean;
  /** Event handler called when the open state of the tooltip changes */
  onOpenChange?: (open: boolean) => void;
  /** The duration from when the mouse enters the trigger until the tooltip gets opened */
  delayDuration?: number;
  /** How much time a user has to enter another trigger without incurring a delay again */
  skipDelayDuration?: number;
  /** Prevents the tooltip from opening */
  disableHoverableContent?: boolean;
  /** The children that will trigger the tooltip */
  children?: React.ReactNode;
  /** Whether to disable the tooltip entirely */
  disabled?: boolean;
};

/**
 * Displays a tooltip for its child, with an optional keyboard shortcut.
 */
function Tooltip({
  shortcut,
  shortcutOnNewline,
  content: tooltip,
  side = "top",
  sideOffset = 8,
  align = "center",
  alignOffset = 0,
  collisionPadding = 8,
  defaultOpen,
  open,
  onOpenChange,
  delayDuration = 500,
  children,
  disabled = false,
}: Props): React.ReactElement | null {
  const isMobile = useMobile();

  if (!tooltip || isMobile || disabled) {
    return (children as React.ReactElement) ?? null;
  }

  const trigger = React.isValidElement(children) ? (
    children
  ) : (
    <span>{children}</span>
  );

  return (
    <TooltipRoot
      container={portalContainer()}
      delay={delayDuration}
      defaultOpen={defaultOpen}
      open={open}
      onOpenChange={onOpenChange ? (value) => onOpenChange(value) : undefined}
    >
      <TooltipTrigger render={trigger} />
      <TooltipContent
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        collisionPadding={
          typeof collisionPadding === "number" ? collisionPadding : undefined
        }
      >
        <span>
          {tooltip}
          {shortcut && (shortcutOnNewline ? <br /> : " ")}
          {typeof shortcut === "string"
            ? shortcut.split("+").flatMap((key, i, arr) => {
                const el = (
                  <Shortcut key={`${key}${i}`}>
                    {key.length === 1 ? key.toUpperCase() : key}
                  </Shortcut>
                );
                return i < arr.length - 1 && shortcutSeparator
                  ? [el, shortcutSeparator]
                  : [el];
              })
            : shortcut && <Shortcut>{shortcut}</Shortcut>}
        </span>
      </TooltipContent>
    </TooltipRoot>
  );
}

const Shortcut = ({ children }: { children: React.ReactNode }) => (
  <kbd className="ml-0.5 inline-block rounded-sm border border-background/25 px-1 font-mono text-[11px] leading-[14px] align-middle">
    {children}
  </kbd>
);

export default Tooltip;
