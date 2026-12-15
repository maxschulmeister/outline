import type * as React from "react";
import { userEvent } from "vitest/browser";
import * as ContextMenu from "./context-menu";
import * as DropdownMenu from "./dropdown-menu";
import * as Popover from "./popover";
import { render } from "./browser-utils";

// Radix marks a trigger with `data-state` while its popup is open. Upstream
// styles keep row actions visible with it, and sidebar links and breadcrumbs
// read it to skip navigating while a menu inside them is open.

/**
 * Renders a trigger, opens its popup and closes it again.
 *
 * @param element the popup root with its trigger, marked `data-testid="trigger"`.
 * @param open opens the popup from the trigger.
 * @returns the trigger's `data-state` while open, and after closing.
 */
async function triggerStates(
  element: React.ReactElement,
  open: (trigger: HTMLElement) => Promise<void>
) {
  const { container, unmount } = render(element);
  const trigger = container.querySelector<HTMLElement>("[data-testid=trigger]");
  if (!trigger) {
    throw new Error("Trigger not rendered");
  }

  await open(trigger);
  await vi.waitFor(() =>
    expect(document.querySelector("[data-testid=popup]")).not.toBeNull()
  );
  const opened = trigger.getAttribute("data-state");

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() =>
    expect(trigger.getAttribute("aria-expanded")).not.toBe("true")
  );
  const closed = trigger.getAttribute("data-state");
  unmount();

  return { opened, closed };
}

describe("Trigger data-state", () => {
  it("marks a dropdown menu trigger", async () => {
    const states = await triggerStates(
      <DropdownMenu.Root>
        <DropdownMenu.Trigger data-testid="trigger">
          Options
        </DropdownMenu.Trigger>
        <DropdownMenu.Content data-testid="popup">
          <DropdownMenu.Item>Rename</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>,
      (trigger) => userEvent.click(trigger)
    );

    expect(states).toEqual({ opened: "open", closed: "closed" });
  });

  it("marks a context menu trigger", async () => {
    const states = await triggerStates(
      <ContextMenu.Root>
        <ContextMenu.Trigger data-testid="trigger">Row</ContextMenu.Trigger>
        <ContextMenu.Content data-testid="popup">
          <ContextMenu.Item>Rename</ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Root>,
      (trigger) => userEvent.click(trigger, { button: "right" })
    );

    expect(states).toEqual({ opened: "open", closed: "closed" });
  });

  it("marks a popover trigger", async () => {
    const states = await triggerStates(
      <Popover.Root>
        <Popover.Trigger data-testid="trigger">Share</Popover.Trigger>
        <Popover.Content data-testid="popup">Link</Popover.Content>
      </Popover.Root>,
      (trigger) => userEvent.click(trigger)
    );

    expect(states).toEqual({ opened: "open", closed: "closed" });
  });
});
