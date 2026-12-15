// @vitest-environment jsdom
import { act } from "react";
import type * as React from "react";
import { createMenu } from "./menu";
import { render } from "./test-utils";

const { Root, Trigger } = createMenu("dropdown-menu");

/**
 * Clicks the menu trigger inside a link.
 *
 * @param trigger the trigger to render inside the link.
 * @returns the click event and whether the menu opened.
 */
async function clickInLink(trigger: React.ReactElement) {
  const { container, unmount } = await render(
    <a href="/doc/admin">
      <Root>{trigger}</Root>
    </a>
  );

  const button = container.querySelector("button");
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  await act(async () => {
    button?.dispatchEvent(event);
  });
  const expanded = button?.getAttribute("aria-expanded");
  await unmount();

  return { event, expanded };
}

describe("Menu trigger", () => {
  it("opens without following a surrounding link", async () => {
    const { event, expanded } = await clickInLink(<Trigger>Options</Trigger>);

    expect(event.defaultPrevented).toBe(true);
    expect(expanded).toBe("true");
  });

  it("opens without following a surrounding link as its child", async () => {
    const handleClick = vi.fn();
    const { event, expanded } = await clickInLink(
      <Trigger asChild>
        <button type="button" onClick={handleClick}>
          Options
        </button>
      </Trigger>
    );

    expect(handleClick).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    expect(expanded).toBe("true");
  });
});
