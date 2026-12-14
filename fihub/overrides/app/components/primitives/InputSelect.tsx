import * as SelectPrimitive from "@ui-sdk/react/select";
import * as React from "react";
import type { Props as ButtonProps } from "~/components/Button";
import { SelectButton } from "~/components/primitives/components/InputSelect";
import { focusProps, portalContainer } from "@fihub/radix/popup";
import {
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectValue,
} from "@fihub/ui/components/select";

// fihub: the shadcn select on UI SDK in place of the Radix select, with the
// upstream trigger button. Same exports and props as upstream.

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  name?: string;
  required?: boolean;
  children?: React.ReactNode;
}

/**
 * Root InputSelect component - all the other components are rendered inside it.
 * UI SDK keeps the open state; a controller closes it when the caller does.
 */
function InputSelectRoot({
  open,
  onValueChange,
  onOpenChange,
  ...props
}: RootProps) {
  const [controller] = React.useState(() =>
    SelectPrimitive.createSelectController()
  );

  React.useEffect(() => {
    if (open === false && controller.isOpen()) {
      controller.close();
    }
  }, [open, controller]);

  return (
    <SelectPrimitive.Select
      {...props}
      controller={controller}
      container={portalContainer()}
      onOpenChange={(next) => onOpenChange?.(next)}
      onValueChange={(value) => {
        if (typeof value === "string") {
          onValueChange?.(value);
        }
      }}
    />
  );
}

/** InputSelect's trigger. */
export type TriggerButtonProps = {
  /** When true, "nude" variant of Button is rendered. */
  nude?: boolean;
  /** Optional css class names to pass to the trigger. */
  className?: string;
} & Pick<ButtonProps<unknown>, "borderOnHover">;

type InputSelectTriggerProps = {
  placeholder: string;
  /** When provided, overrides the selected value rendered inside the trigger. */
  displayValue?: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
  children?: React.ReactNode;
} & TriggerButtonProps &
  Omit<React.ComponentPropsWithoutRef<"button">, "children">;

function InputSelectTrigger(props: InputSelectTriggerProps) {
  const {
    ref,
    placeholder,
    children: _children,
    nude,
    displayValue,
    ...buttonProps
  } = props;

  return (
    <SelectPrimitive.SelectTrigger
      ref={ref}
      render={<SelectButton neutral disclosure $nude={nude} {...buttonProps} />}
    >
      {displayValue !== undefined ? (
        <>{displayValue}</>
      ) : (
        <SelectValue placeholder={placeholder} />
      )}
    </SelectPrimitive.SelectTrigger>
  );
}
InputSelectTrigger.displayName = "InputSelectTrigger";

type ContentProps = React.ComponentPropsWithoutRef<"div"> & {
  ref?: React.Ref<HTMLDivElement>;
  onCloseAutoFocus?: (event: Event) => void;
};

/** InputSelect's content - renders the options in a scrollable element. */
function InputSelectContent({ ref, onCloseAutoFocus, ...props }: ContentProps) {
  return (
    <SelectContent
      ref={ref}
      alignItemWithTrigger={false}
      align="start"
      className="max-h-[min(350px,var(--available-height))] max-w-[400px] p-1"
      finalFocus={focusProps({ onCloseAutoFocus }).finalFocus}
      {...props}
    />
  );
}
InputSelectContent.displayName = "InputSelectContent";

/** Individual InputSelect option rendered in the menu. */
function InputSelectItem({
  ref,
  value,
  disabled,
  children,
}: {
  value: string;
  disabled?: boolean;
  children?: React.ReactNode;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    <SelectItem ref={ref} value={value} disabled={disabled}>
      {children}
    </SelectItem>
  );
}
InputSelectItem.displayName = "InputSelectItem";

/** Horizontal separator rendered between the options. */
function InputSelectSeparator({ ref }: { ref?: React.Ref<HTMLDivElement> }) {
  return <SelectSeparator ref={ref} />;
}
InputSelectSeparator.displayName = "InputSelectSeparator";

/** Non-selectable heading rendered to group options in the menu. */
function InputSelectHeading({
  children,
}: {
  children?: React.ReactNode;
  ref?: React.Ref<HTMLSpanElement>;
}) {
  return (
    <SelectGroup>
      <SelectLabel>{children}</SelectLabel>
    </SelectGroup>
  );
}
InputSelectHeading.displayName = "InputSelectHeading";

export {
  InputSelectRoot,
  InputSelectTrigger,
  InputSelectContent,
  InputSelectItem,
  InputSelectSeparator,
  InputSelectHeading,
};
