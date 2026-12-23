import { renderElement } from "@ui-sdk/react/primitive";
import * as React from "react";

// Helpers that map Radix popup props onto UI SDK popups, shared by the
// popover, hover card, dialog and menu replacements.

/** The props Radix popup contents take to react to dismissal and focus. */
export interface DismissHandlers {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: Event) => void;
  onInteractOutside?: (event: Event) => void;
  onFocusOutside?: (event: Event) => void;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * The element UI SDK popups render into. UI SDK renders popups where they are
 * declared, so events inside them bubble to surrounding elements, such as a
 * label that forwards clicks to its control. Rendering into the body, as Radix
 * portals do, keeps upstream event handling as it was.
 *
 * @returns the document body, or undefined outside a browser.
 */
export function portalContainer() {
  return typeof document === "undefined" ? undefined : document.body;
}

/** The change details UI SDK passes to `onOpenChange`. */
interface Details {
  reason: string;
  event?: Event;
}

/**
 * Holds the open state of a popup, controlled or not, the way Radix roots do.
 *
 * @param open the controlled open state.
 * @param defaultOpen the initial state when uncontrolled.
 * @param onOpenChange called when the state changes.
 * @returns the open state and a setter.
 */
export function useOpenState(
  open: boolean | undefined,
  defaultOpen: boolean | undefined,
  onOpenChange: ((open: boolean) => void) | undefined
) {
  const [uncontrolled, setUncontrolled] = React.useState(defaultOpen ?? false);
  const value = open ?? uncontrolled;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (open === undefined) {
        setUncontrolled(next);
      }
      onOpenChange?.(next);
    },
    [open, onOpenChange]
  );
  const state: [boolean, (next: boolean) => void] = [value, setOpen];
  return state;
}

/**
 * Runs the Radix dismissal handler for a UI SDK close reason.
 *
 * @param handlers the Radix handlers of the content.
 * @param details the UI SDK change details.
 * @returns whether a handler prevented the dismissal.
 */
export function preventsDismiss(
  handlers: DismissHandlers | undefined,
  { reason, event }: Details
) {
  if (!handlers || !event) {
    return false;
  }

  if (reason === "escape-key") {
    const { onEscapeKeyDown } = handlers;
    return (
      !!onEscapeKeyDown &&
      event instanceof KeyboardEvent &&
      preventsEscape(onEscapeKeyDown, event)
    );
  }
  if (reason === "outside-press") {
    return preventsOutside(
      [handlers.onPointerDownOutside, handlers.onInteractOutside],
      event
    );
  }
  if (reason === "focus-out") {
    return preventsOutside(
      [handlers.onFocusOutside, handlers.onInteractOutside],
      event
    );
  }
  return false;
}

/**
 * Runs a Radix Escape handler, which takes the browser's event.
 *
 * @param handler the Radix `onEscapeKeyDown` handler.
 * @param event the browser's event.
 * @returns whether the handler prevented the dismissal.
 */
function preventsEscape(
  handler: (event: KeyboardEvent) => void,
  event: KeyboardEvent
) {
  // UI SDK has prevented the event already, so only a handler that prevents it
  // now stops the dismissal.
  const original = event.preventDefault.bind(event);
  let prevented = false;
  event.preventDefault = () => {
    prevented = true;
    original();
  };
  handler(event);
  event.preventDefault = original;
  return prevented;
}

/**
 * Runs Radix outside interaction handlers. Like Radix, they get an event of
 * their own with the browser's event in its detail. Preventing it keeps the
 * popup open, while the press still focuses what is under it.
 *
 * @param outsideHandlers the Radix handlers for the interaction.
 * @param originalEvent the browser's event.
 * @returns whether a handler prevented the dismissal.
 */
function preventsOutside(
  outsideHandlers: (((event: Event) => void) | undefined)[],
  originalEvent: Event
) {
  const target = originalEvent.target ?? document;
  const event = new CustomEvent("fihub.interactOutside", {
    cancelable: true,
    detail: { originalEvent },
  });
  for (const handler of outsideHandlers) {
    if (handler) {
      target.addEventListener(event.type, handler, { once: true });
    }
  }
  return !target.dispatchEvent(event);
}

/**
 * Asks a Radix auto focus handler whether to move focus.
 *
 * @param handler the Radix `onOpenAutoFocus` or `onCloseAutoFocus` handler.
 * @returns whether the handler prevented the focus move.
 */
export function preventsAutoFocus(handler?: (event: Event) => void) {
  if (!handler) {
    return false;
  }
  const event = new Event("focus", { cancelable: true });
  handler(event);
  return event.defaultPrevented;
}

/**
 * Asks a Radix close auto focus handler where focus goes as its popup closes,
 * for a UI SDK `finalFocus` function. UI SDK only calls it while focus is in
 * the closing popup.
 *
 * @param handler the Radix `onCloseAutoFocus` handler.
 * @returns undefined to return focus to the trigger, or the element to keep
 * focus on.
 */
function closeAutoFocusTarget(handler: (event: Event) => void) {
  const before = document.activeElement;
  if (!preventsAutoFocus(handler)) {
    return undefined;
  }

  // The handler moved focus itself.
  const after = document.activeElement;
  if (after instanceof HTMLElement && after !== before) {
    return after;
  }

  // Leave focus alone, as Radix does. Focus would leave the popup as it hides,
  // so it goes to the body now. UI SDK takes the body as where focus is.
  if (before instanceof HTMLElement) {
    before.blur();
  }
  return document.body;
}

/**
 * Maps Radix auto focus handlers to UI SDK focus targets. The open handler
 * runs as the popup opens and the close handler as it closes, since upstream
 * handlers move focus themselves or decide by what happened while it was open.
 *
 * @param handlers the Radix handlers of the content.
 * @returns the UI SDK `initialFocus` and `finalFocus` props.
 */
export function focusProps({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: DismissHandlers) {
  return {
    initialFocus: onOpenAutoFocus
      ? () => {
          if (!preventsAutoFocus(onOpenAutoFocus)) {
            return undefined;
          }
          const active = document.activeElement;
          return active instanceof HTMLElement ? active : undefined;
        }
      : undefined,
    finalFocus: onCloseAutoFocus
      ? () => closeAutoFocusTarget(onCloseAutoFocus)
      : undefined,
  };
}

/**
 * Turns Radix `asChild` children into a UI SDK `render` element.
 *
 * @param asChild whether the part renders its child.
 * @param children the part's children.
 * @returns props for the UI SDK part.
 */
export function asChildProps(
  asChild: boolean | undefined,
  children: React.ReactNode
) {
  if (!asChild || !React.isValidElement(children)) {
    return { children };
  }

  // A UI SDK part sets a ref and attributes on its element, which a fragment
  // cannot take. Use the fragment's only element, or a wrapper that does not
  // affect layout.
  if (children.type === React.Fragment) {
    const inner = React.Children.toArray(
      (children.props as { children?: React.ReactNode }).children
    );
    return inner.length === 1 && React.isValidElement(inner[0])
      ? { render: inner[0] }
      : { render: <span style={{ display: "contents" }}>{inner}</span> };
  }
  return { render: children };
}

/**
 * Turns Radix `asChild` children into props for a UI SDK trigger that also
 * carries the Radix `data-state` attribute while its popup is open. Upstream
 * styles keep row actions visible with it, and sidebar links and breadcrumbs
 * read it to skip navigating while a menu inside them is open.
 *
 * @param tag the element the trigger renders without `asChild`.
 * @param asChild whether the trigger renders its child.
 * @param children the trigger's children.
 * @param options.stayOutsideLinks keep the trigger's click from following a
 * surrounding link.
 * @returns props for the UI SDK trigger part.
 */
export function triggerProps(
  tag: string,
  asChild: boolean | undefined,
  children: React.ReactNode,
  options: { stayOutsideLinks?: boolean } = {}
) {
  const { render, children: content } = asChildProps(asChild, children);

  return {
    children: content,
    render: (props: Record<string, unknown>, state: { open: boolean }) => {
      const { onClick } = props;

      return renderElement(
        tag,
        {
          ...props,
          ...(options.stayOutsideLinks && {
            onClick: (event: React.MouseEvent) => {
              if (typeof onClick === "function") {
                onClick(event);
              }

              // A modal Radix menu blocks pointer events once it opens, so
              // the click never reaches a surrounding link, such as a sidebar
              // row. UI SDK popups do not, and the browser would follow it. A
              // UI SDK part skips a click that is already prevented, so this
              // prevents it after the part's own handler.
              event.preventDefault();
            },
          }),
          "data-state": state.open ? "open" : "closed",
        },
        render,
        state
      );
    },
  };
}

/**
 * Exposes UI SDK positioning variables under the names Radix sets, which
 * upstream styles read.
 *
 * @param name the Radix component name, such as "popover".
 * @param style the style passed to the content.
 * @returns the merged style.
 */
export function radixVariables(name: string, style?: React.CSSProperties) {
  return {
    [`--radix-${name}-content-available-height`]: "var(--available-height)",
    [`--radix-${name}-content-available-width`]: "var(--available-width)",
    [`--radix-${name}-content-transform-origin`]: "var(--transform-origin)",
    [`--radix-${name}-trigger-width`]: "var(--anchor-width)",
    [`--radix-${name}-trigger-height`]: "var(--anchor-height)",
    ...style,
  };
}
