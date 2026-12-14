import * as ToolbarPrimitive from "@ui-sdk/react/toolbar";
import * as React from "react";
import { asChildProps } from "./popup";

// Replaces radix-ui/toolbar with the UI SDK toolbar, see
// fihub/vite/overrides.ts.

export const Root = React.forwardRef<
  HTMLDivElement,
  Omit<React.ComponentPropsWithoutRef<"div">, "dir"> & {
    asChild?: boolean;
    orientation?: "horizontal" | "vertical";
    loop?: boolean;
    dir?: "ltr" | "rtl";
  }
>(({ asChild, loop: _loop, dir: _dir, children, ...props }, ref) => (
  <ToolbarPrimitive.Toolbar
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Root.displayName = "Toolbar";

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<"button"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <ToolbarPrimitive.ToolbarButton
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Button.displayName = "ToolbarButton";

export const Separator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <ToolbarPrimitive.ToolbarSeparator
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Separator.displayName = "ToolbarSeparator";

export {
  Root as Toolbar,
  Button as ToolbarButton,
  Separator as ToolbarSeparator,
};
