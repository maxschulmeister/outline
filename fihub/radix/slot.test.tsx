// @vitest-environment jsdom
import * as React from "react";
import { Slot } from "./slot";
import { render } from "./test-utils";

describe("Slot", () => {
  it("merges props, handlers and refs into its child", async () => {
    const calls: string[] = [];
    const slotRef = React.createRef<HTMLElement>();
    const childRef = React.createRef<HTMLButtonElement>();

    const { container } = await render(
      <Slot
        ref={slotRef}
        className="slot"
        style={{ color: "red" }}
        onClick={() => calls.push("slot")}
      >
        <button
          type="button"
          ref={childRef}
          className="child"
          style={{ margin: 1 }}
          onClick={() => calls.push("child")}
        />
      </Slot>
    );

    const button = container.querySelector("button");
    button?.click();

    expect(button?.className).toBe("slot child");
    expect(button?.style.color).toBe("red");
    expect(button?.style.margin).toBe("1px");
    expect(calls).toEqual(["child", "slot"]);
    expect(slotRef.current).toBe(button);
    expect(childRef.current).toBe(button);
  });
});
