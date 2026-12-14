import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger as CollapsibleTriggerPrimitive,
} from "@ui-sdk/react/collapsible";
import { forwardRef, type ComponentProps, type ReactNode } from "react";

// fihub: the registry's Base UI collapsible on UI SDK, which has the same
// parts, props and --collapsible-panel-height variable. Children are plain
// nodes, as the registry parts pass them on.

type WithChildren<T> = Omit<T, "children"> & { children?: ReactNode };

export const CollapsibleRoot = forwardRef<
  HTMLDivElement,
  WithChildren<ComponentProps<typeof Collapsible>>
>(function CollapsibleRoot(props, ref) {
  return <Collapsible ref={ref} data-slot="collapsible" {...props} />;
});

export function CollapsibleTrigger(
  props: WithChildren<ComponentProps<typeof CollapsibleTriggerPrimitive>>
) {
  return (
    <CollapsibleTriggerPrimitive data-slot="collapsible-trigger" {...props} />
  );
}

export function CollapsibleContent(
  props: WithChildren<ComponentProps<typeof CollapsiblePanel>>
) {
  return <CollapsiblePanel data-slot="collapsible-content" {...props} />;
}
