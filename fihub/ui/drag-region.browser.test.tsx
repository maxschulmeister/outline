import { render } from "../radix/browser-utils";
import { Button } from "./components/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "./components/input-otp";
import { Select, SelectTrigger } from "./components/select";
import "./styles.css";

// Headers drag the window in the desktop app, which takes the clicks on any
// control inside them that does not opt out.

/**
 * How a control takes part in dragging the window of the desktop app.
 *
 * @param container the element that holds the control.
 * @param selector the selector of the control.
 * @returns the computed app-region, "no-drag" if the control is clickable.
 */
const appRegion = (container: Element, selector: string) => {
  const control = container.querySelector(selector);
  return control && getComputedStyle(control).getPropertyValue("app-region");
};

describe("controls in a header that drags the window", () => {
  it("keeps buttons clickable", () => {
    const { container } = render(<Button aria-label="Close" />);

    expect(appRegion(container, "button")).toBe("no-drag");
  });

  it("keeps selects clickable", () => {
    // InputSelect renders its own button as the trigger.
    const { container } = render(
      <Select>
        <SelectTrigger render={<button type="button" />}>Sort</SelectTrigger>
      </Select>
    );

    expect(appRegion(container, "button")).toBe("no-drag");
  });

  it("keeps one-time code inputs clickable", () => {
    const { container } = render(
      <InputOTP maxLength={1}>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
        </InputOTPGroup>
      </InputOTP>
    );

    expect(appRegion(container, "input")).toBe("no-drag");
  });
});
