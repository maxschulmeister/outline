import * as CollapsiblePrimitive from "@ui-sdk/react/collapsible";
import * as React from "react";
import { asChildProps, useOpenState } from "./popup";

// Replaces radix-ui/collapsible with the UI SDK collapsible, see
// fihub/vite/overrides.ts. Parts carry the Radix data-state and height
// variable that upstream styles animate with.

const OpenContext = React.createContext(false);

const panelVariables: Record<string, string> = {
  "--radix-collapsible-content-height": "var(--collapsible-panel-height)",
  "--radix-collapsible-content-width": "var(--collapsible-panel-width)",
};

type RootProps = Omit<React.ComponentPropsWithoutRef<"div">, "dir"> & {
  asChild?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
};

export const Root = React.forwardRef<HTMLDivElement, RootProps>(
  (
    { asChild, open, defaultOpen, onOpenChange, disabled, children, ...props },
    ref
  ) => {
    const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
    return (
      <OpenContext.Provider value={isOpen}>
        <CollapsiblePrimitive.Collapsible
          ref={ref}
          open={isOpen}
          disabled={disabled}
          onOpenChange={(next) => setOpen(next)}
          data-state={isOpen ? "open" : "closed"}
          {...props}
          {...asChildProps(asChild, children)}
        />
      </OpenContext.Provider>
    );
  }
);
Root.displayName = "Collapsible";

type TriggerProps = React.ComponentPropsWithoutRef<"button"> & {
  asChild?: boolean;
};

export const Trigger = React.forwardRef<HTMLButtonElement, TriggerProps>(
  ({ asChild, children, ...props }, ref) => {
    const open = React.useContext(OpenContext);
    return (
      <CollapsiblePrimitive.CollapsibleTrigger
        ref={ref}
        data-state={open ? "open" : "closed"}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Trigger.displayName = "CollapsibleTrigger";

type ContentProps = React.ComponentPropsWithoutRef<"div"> & {
  asChild?: boolean;
  forceMount?: boolean;
};

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(
  ({ asChild, forceMount, style, children, ...props }, ref) => {
    const open = React.useContext(OpenContext);
    return (
      <CollapsiblePrimitive.CollapsiblePanel
        ref={ref}
        keepMounted={forceMount}
        data-state={open ? "open" : "closed"}
        style={{ ...panelVariables, ...style }}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Content.displayName = "CollapsibleContent";

export {
  Root as Collapsible,
  Trigger as CollapsibleTrigger,
  Content as CollapsibleContent,
};
