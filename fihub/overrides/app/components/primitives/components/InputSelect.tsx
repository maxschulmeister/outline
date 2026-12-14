import { CaretDownIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import type * as React from "react";
import styled from "styled-components";
import type { Props as ButtonProps } from "~/components/Button";
import { selectTriggerClassName } from "@fihub/ui/components/select";

export * from "@upstream/app/components/primitives/components/InputSelect";

// fihub: the select trigger is the shadcn select trigger instead of upstream's
// neutral button with a disclosure arrow. It takes the same props, so the
// desktop select and the mobile drawer both render it. Nude triggers have no
// border or fill until hovered.

// styled-components does not pass $nude on to the trigger, so it reads nude.
// $nude stays in the props to match upstream's type.
type TriggerProps = ButtonProps<"button"> &
  Omit<
    React.ComponentPropsWithoutRef<"button">,
    keyof ButtonProps<"button">
  > & {
    $nude?: boolean;
    nude?: boolean;
  };

function Trigger({
  ref,
  nude,
  borderOnHover,
  className,
  children,
  value,
  type = "button",
  neutral: _neutral,
  disclosure: _disclosure,
  danger: _danger,
  fullwidth: _fullwidth,
  icon: _icon,
  hideIcon: _hideIcon,
  action: _action,
  tooltip: _tooltip,
  hideOnActionDisabled: _hideOnActionDisabled,
  as: _as,
  to: _to,
  ...props
}: TriggerProps) {
  return (
    <button
      ref={ref}
      // oxlint-disable-next-line react/button-has-type -- type defaults to "button"
      type={type}
      className={cn(
        selectTriggerClassName,
        // A plain height, unlike the trigger's data-size variant, so that
        // upstream styles for selects in context can still change it.
        "h-8 w-full max-[736px]:h-11 max-[736px]:text-base",
        (nude || borderOnHover) &&
          "border-transparent bg-transparent hover:bg-muted dark:bg-transparent dark:hover:bg-muted/50",
        className
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left">
        {children ?? value}
      </span>
      <CaretDownIcon className="pointer-events-none size-4 text-muted-foreground" />
    </button>
  );
}

export const SelectButton = styled(Trigger)``;
