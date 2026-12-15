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

  const calls: ((event: Event) => void)[] = [];
  if (reason === "escape-key") {
    const { onEscapeKeyDown } = handlers;
    if (onEscapeKeyDown && event instanceof KeyboardEvent) {
      calls.push(() => onEscapeKeyDown(event));
    }
  } else if (reason === "outside-press") {
    calls.push(
      ...[handlers.onPointerDownOutside, handlers.onInteractOutside].filter(
        (handler) => handler !== undefined
      )
    );
  } else if (reason === "focus-out") {
    calls.push(
      ...[handlers.onFocusOutside, handlers.onInteractOutside].filter(
        (handler) => handler !== undefined
      )
    );
  }

  // Other listeners may have handled the event already, so only a handler
  // that prevents it now stops the dismissal.
  const preventedBefore = event.defaultPrevented;
  let prevented = false;
  for (const call of calls) {
    const original = event.preventDefault.bind(event);
    event.preventDefault = () => {
      prevented = true;
      original();
    };
    call(event);
    event.preventDefault = original;
  }
  return prevented || (!preventedBefore && event.defaultPrevented);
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
 * Keeps a trigger's click from following a surrounding link, such as a sidebar
 * row. A modal Radix menu blocks pointer events once it opens, so the click
 * never reaches the link. UI SDK popups do not, and the browser would follow
 * it. A UI SDK part skips a click that is already prevented, so this prevents
 * it after the part's own handler. Pass it as `extend` to `triggerProps`.
 *
 * @param props the trigger's props.
 * @returns the props to add to the trigger.
 */
export function stayOutsideLinks({ onClick }: Record<string, unknown>) {
  return {
    onClick: (event: React.MouseEvent) => {
      if (typeof onClick === "function") {
        onClick(event);
      }
      event.preventDefault();
    },
  };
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
 * @param extend returns props to add to the element, given the trigger's own.
 * @returns props for the UI SDK trigger part.
 */
export function triggerProps(
  tag: string,
  asChild: boolean | undefined,
  children: React.ReactNode,
  extend?: (props: Record<string, unknown>) => Record<string, unknown>
) {
  const { render, children: content } = asChildProps(asChild, children);

  return {
    children: content,
    render: (props: Record<string, unknown>, state: { open: boolean }) =>
      renderElement(
        tag,
        {
          ...props,
          ...extend?.(props),
          "data-state": state.open ? "open" : "closed",
        },
        render,
        state
      ),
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
