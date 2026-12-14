import * as React from "react";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@fihub/ui/components/input-otp";

// fihub: the shadcn one-time code input on UI SDK in place of the Radix
// one-time password field. Same props as upstream.

type Props = {
  /** The length of the OTP */
  length?: number;
  ref?: React.Ref<HTMLInputElement>;
  /**
   * Whether to accept uppercase letters in addition to digits. Lowercase input
   * is normalized to uppercase. Defaults to numeric only.
   */
  alphanumeric?: boolean;
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLElement>;
  autoFocus?: boolean;
  autoComplete?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
};

export function OneTimePasswordInput({
  length = 6,
  alphanumeric,
  ref,
  value,
  onValueChange,
  autoComplete: _autoComplete,
  onBlur,
  className,
  style,
  ...rest
}: Props) {
  return (
    <InputOTP
      ref={ref}
      maxLength={length}
      pattern={alphanumeric ? "alphanumeric" : "digits"}
      value={value}
      onValueChange={(next) =>
        onValueChange?.(alphanumeric ? next.toUpperCase() : next)
      }
      onBlur={onBlur}
      className={className}
      style={style}
      {...rest}
    >
      <InputOTPGroup className="w-full justify-between gap-2">
        {Array.from({ length }, (_, index) => (
          <InputOTPSlot
            key={index}
            index={index}
            className="size-[38px] rounded-md border text-[15px] uppercase first:rounded-md last:rounded-md"
          />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
