import * as TabsPrimitive from "@ui-sdk/react/tabs";
import * as React from "react";
import { asChildProps } from "./popup";

// Replaces radix-ui/tabs with the UI SDK tabs, see fihub/vite/overrides.ts.
// Triggers and panels carry the Radix data-state that upstream styles use.

const ValueContext = React.createContext<string | undefined>(undefined);

type RootProps = Omit<
  React.ComponentPropsWithoutRef<"div">,
  "dir" | "defaultValue"
> & {
  asChild?: boolean;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  orientation?: "horizontal" | "vertical";
  dir?: "ltr" | "rtl";
  activationMode?: "automatic" | "manual";
};

export const Root = React.forwardRef<HTMLDivElement, RootProps>(
  (
    {
      asChild,
      value,
      defaultValue,
      onValueChange,
      orientation,
      dir: _dir,
      activationMode: _activationMode,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState(defaultValue);
    const current = value ?? uncontrolled;

    return (
      <ValueContext.Provider value={current}>
        <TabsPrimitive.Tabs
          ref={ref}
          value={current ?? null}
          orientation={orientation}
          onValueChange={(next) => {
            if (next === null) {
              return;
            }
            if (value === undefined) {
              setUncontrolled(next);
            }
            onValueChange?.(next);
          }}
          {...props}
          {...asChildProps(asChild, children)}
        />
      </ValueContext.Provider>
    );
  }
);
Root.displayName = "Tabs";

export const List = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean; loop?: boolean }
>(({ asChild, loop: _loop, children, ...props }, ref) => (
  <TabsPrimitive.TabsList
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
List.displayName = "TabsList";

export const Trigger = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ComponentPropsWithoutRef<"button">, "value"> & {
    asChild?: boolean;
    value: string;
  }
>(({ asChild, value, children, ...props }, ref) => {
  const current = React.useContext(ValueContext);
  return (
    <TabsPrimitive.TabsTab
      ref={ref}
      value={value}
      data-state={current === value ? "active" : "inactive"}
      {...props}
      {...asChildProps(asChild, children)}
    />
  );
});
Trigger.displayName = "TabsTrigger";

export const Content = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & {
    asChild?: boolean;
    value: string;
    forceMount?: boolean;
  }
>(({ asChild, value, forceMount, children, ...props }, ref) => {
  const current = React.useContext(ValueContext);
  return (
    <TabsPrimitive.TabsPanel
      ref={ref}
      value={value}
      keepMounted={forceMount}
      data-state={current === value ? "active" : "inactive"}
      {...props}
      {...asChildProps(asChild, children)}
    />
  );
});
Content.displayName = "TabsContent";

export {
  Root as Tabs,
  List as TabsList,
  Trigger as TabsTrigger,
  Content as TabsContent,
};
