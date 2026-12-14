import * as React from "react";

// Replaces radix-ui/slot, see fihub/vite/overrides.ts.

type AnyProps = Record<string, unknown>;

/**
 * Combines refs into one callback ref.
 *
 * @param refs the refs to set.
 * @returns a callback ref that sets every ref.
 */
export function composeRefs<T>(
  ...refs: (React.Ref<T> | undefined)[]
): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    }
  };
}

/**
 * Merges slot props into a child's props: handlers run child first, class
 * names join, styles merge and other child props win.
 *
 * @param slotProps props passed to the slot.
 * @param childProps props of the child element.
 * @returns the merged props.
 */
export function mergeProps(slotProps: AnyProps, childProps: AnyProps) {
  const merged: AnyProps = { ...slotProps, ...childProps };

  for (const name of Object.keys(childProps)) {
    const slotValue = slotProps[name];
    const childValue = childProps[name];

    if (
      /^on[A-Z]/.test(name) &&
      typeof slotValue === "function" &&
      typeof childValue === "function"
    ) {
      merged[name] = (...args: unknown[]) => {
        const result = childValue(...args);
        slotValue(...args);
        return result;
      };
    } else if (name === "style" && slotValue && childValue) {
      merged.style = { ...(slotValue as object), ...(childValue as object) };
    } else if (
      name === "className" &&
      typeof slotValue === "string" &&
      typeof childValue === "string"
    ) {
      merged.className = `${slotValue} ${childValue}`;
    }
  }

  return merged;
}

const getRef = (element: React.ReactElement) =>
  (element.props as { ref?: React.Ref<unknown> }).ref;

/** Renders its only child with the slot's props and ref merged in. */
export const Slot = React.forwardRef<HTMLElement, AnyProps>(
  ({ children, ...props }, forwardedRef) => {
    const child = React.Children.only(children);
    if (!React.isValidElement<AnyProps>(child)) {
      return null;
    }

    return React.cloneElement(child, {
      ...mergeProps(props, child.props),
      ref: forwardedRef
        ? composeRefs(forwardedRef, getRef(child))
        : getRef(child),
    });
  }
);
Slot.displayName = "Slot";

export const Root = Slot;

/** Marks the child that receives the slot props when a slot has siblings. */
export function Slottable({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}
