import type * as RadixSwitch from "radix-ui/switch";
import * as React from "react";
import styled from "styled-components";
import { LabelText } from "~/components/Input";
import Text from "~/components/Text";
import { undraggableOnDesktop } from "~/styles";
import { Switch as UISwitch } from "@fihub/ui/components/switch";

// fihub: upstream's switch with the shadcn switch as the control. Props match
// upstream; a height under 18 picks shadcn's small size.

interface Props extends Omit<
  React.ComponentPropsWithoutRef<typeof RadixSwitch.Root>,
  "checked" | "onCheckedChange" | "onChange"
> {
  /** Width of the switch. Defaults to 32. */
  width?: number;
  /** Height of the switch. Defaults to 18 */
  height?: number;
  /** An optional label for the switch */
  label?: string;
  /** Whether the label should be positioned on left or right. Defaults to right */
  labelPosition?: "left" | "right";
  /** An optional note to display below the switch */
  note?: React.ReactNode;
  /** Name of the input */
  name?: string;
  /** Whether the switch is checked */
  checked?: boolean;
  /** Whether the switch is disabled */
  disabled?: boolean;
  /** Callback when the switch state changes */
  onChange?: (checked: boolean) => void;
  inForm?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

function Switch({
  width = 32,
  height = 18,
  labelPosition = "left",
  inForm = true,
  label,
  disabled,
  className,
  note,
  checked,
  onChange,
  asChild: _asChild,
  value,
  ...props
}: Props) {
  const component = (
    <UISwitch
      checked={checked}
      onCheckedChange={(next) => onChange?.(next === true)}
      disabled={disabled}
      size={height < 18 ? "sm" : "default"}
      value={value === undefined ? undefined : String(value)}
      className={label ? undefined : className}
      {...props}
    />
  );

  if (!label) {
    return component;
  }

  return (
    <Wrapper $inForm={inForm}>
      <Label
        disabled={disabled}
        htmlFor={props.id}
        className={className}
        $labelPosition={labelPosition}
      >
        {component}
        <InlineLabelText>{label}</InlineLabelText>
      </Label>
      {note && (
        <Text
          type="secondary"
          size="small"
          style={{
            paddingRight: labelPosition === "left" ? width : 0,
            paddingLeft: labelPosition === "right" ? width : 0,
          }}
        >
          {note}
        </Text>
      )}
    </Wrapper>
  );
}

const Wrapper = styled.div<{ $inForm?: boolean }>`
  padding-bottom: ${(props) => (props.$inForm ? 8 : 0)}px;
  ${undraggableOnDesktop()}
`;

const InlineLabelText = styled(LabelText)`
  padding-bottom: 0;
  width: 100%;
`;

const Label = styled.label<{
  disabled?: boolean;
  $labelPosition: "left" | "right";
}>`
  display: flex;
  align-items: center;
  user-select: none;
  gap: 8px;

  ${(props) =>
    props.$labelPosition === "left" ? `flex-direction: row-reverse;` : ""}
  ${(props) => (props.disabled ? `opacity: 0.75;` : "")}
`;

export default Switch;
