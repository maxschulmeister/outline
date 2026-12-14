import * as SwitchPrimitive from "@ui-sdk/react/switch";
import * as React from "react";

// Replaces radix-ui/switch with the UI SDK switch, see fihub/vite/overrides.ts.
// Parts carry the Radix data-state that upstream styles select on.

const CheckedContext = React.createContext(false);

type RootProps = Omit<
  React.ComponentPropsWithoutRef<"button">,
  "value" | "defaultValue" | "onChange"
> & {
  asChild?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  required?: boolean;
  name?: string;
  value?: string;
};

export const Root = React.forwardRef<HTMLButtonElement, RootProps>(
  (
    {
      asChild: _asChild,
      checked,
      defaultChecked,
      onCheckedChange,
      children,
      ...props
    },
    ref
  ) => {
    const [uncontrolled, setUncontrolled] = React.useState(
      defaultChecked ?? false
    );
    const isChecked = checked ?? uncontrolled;

    return (
      <CheckedContext.Provider value={isChecked}>
        <SwitchPrimitive.Switch
          ref={ref}
          checked={isChecked}
          onCheckedChange={(next) => {
            if (checked === undefined) {
              setUncontrolled(next === true);
            }
            onCheckedChange?.(next === true);
          }}
          data-state={isChecked ? "checked" : "unchecked"}
          {...props}
        >
          {children}
        </SwitchPrimitive.Switch>
      </CheckedContext.Provider>
    );
  }
);
Root.displayName = "Switch";

export const Thumb = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<"span">
>((props, ref) => {
  const checked = React.useContext(CheckedContext);
  return (
    <SwitchPrimitive.SwitchThumb
      ref={ref}
      data-state={checked ? "checked" : "unchecked"}
      {...props}
    />
  );
});
Thumb.displayName = "SwitchThumb";

export { Root as Switch, Thumb as SwitchThumb };
