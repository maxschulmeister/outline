import * as React from "react";
import { page, userEvent } from "vitest/browser";
import * as Popover from "./popover";
import { afterPaint, isOpen, render } from "./browser-utils";

// What upstream relies on from Radix popovers when they close and move focus.

type ContentProps = React.ComponentProps<typeof Popover.Content>;

/**
 * Renders a popover with a trigger, an input inside and a button outside.
 *
 * @param contentProps props for the popover content.
 * @returns the trigger and the outside button.
 */
function renderPopover(contentProps: ContentProps = {}) {
  render(
    <div>
      <button type="button">Outside</button>
      <Popover.Root>
        <Popover.Trigger>Share</Popover.Trigger>
        <Popover.Content data-testid="popup" {...contentProps}>
          <input aria-label="Link" />
        </Popover.Content>
      </Popover.Root>
    </div>
  );
  return {
    outside: page.getByRole("button", { name: "Outside" }).element(),
    trigger: page.getByRole("button", { name: "Share" }).element(),
  };
}

/**
 * A dismissal handler that keeps the popover open.
 *
 * @returns a spy that prevents the event.
 */
const preventing = () => vi.fn((event: Event) => event.preventDefault());

/**
 * Opens the popover from its trigger and waits for it.
 *
 * @param trigger the popover trigger.
 */
async function open(trigger: Element) {
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(isOpen()).toBe(true));
  await afterPaint();
}

describe("Popover dismissal", () => {
  it("closes on Escape", async () => {
    const { trigger } = renderPopover();
    await open(trigger);

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("stays open when onEscapeKeyDown prevents it", async () => {
    const handler = preventing();
    const { trigger } = renderPopover({ onEscapeKeyDown: handler });
    await open(trigger);

    await userEvent.keyboard("{Escape}");
    await afterPaint();

    expect(handler).toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });

  it("closes on a press outside", async () => {
    const { trigger, outside } = renderPopover();
    await open(trigger);

    await userEvent.click(outside);

    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("stays open when onPointerDownOutside prevents it", async () => {
    // Pressing a control would also move focus out, which closes it.
    render(<p>Plain text</p>);
    const handler = preventing();
    const { trigger } = renderPopover({ onPointerDownOutside: handler });
    await open(trigger);

    await userEvent.click(page.getByText("Plain text"));
    await afterPaint();

    expect(handler).toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });

  it("still focuses a field that is pressed while it stays open", async () => {
    // The find panel stays open while the document is edited.
    render(<textarea aria-label="Document" defaultValue="Text" />);
    const { trigger } = renderPopover({
      onPointerDownOutside: preventing(),
      onFocusOutside: preventing(),
    });
    await open(trigger);

    const field = page.getByLabelText("Document");
    await userEvent.click(field);
    await afterPaint();

    expect(document.activeElement).toBe(field.element());
    expect(isOpen()).toBe(true);
  });

  it("stays open when onInteractOutside prevents it", async () => {
    const handler = preventing();
    const { trigger, outside } = renderPopover({ onInteractOutside: handler });
    await open(trigger);

    await userEvent.click(outside);
    await afterPaint();

    expect(handler).toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });

  it("passes the pressed element and the original event to the handler", async () => {
    // The table menu reads both to leave presses on the table grips alone.
    const handler = vi.fn((event: Event) => ({
      target: event.target,
      detail: event instanceof CustomEvent ? event.detail : undefined,
    }));
    const { trigger, outside } = renderPopover({ onInteractOutside: handler });
    await open(trigger);

    await userEvent.click(outside);

    expect(handler).toHaveReturnedWith({
      target: outside,
      detail: { originalEvent: expect.any(PointerEvent) },
    });
  });

  it("stays open when onFocusOutside prevents it", async () => {
    const handler = preventing();
    const { trigger, outside } = renderPopover({ onFocusOutside: handler });
    await open(trigger);

    outside.focus();
    await afterPaint();

    expect(handler).toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });
});

describe("Popover focus", () => {
  it("moves focus into the popover when it opens", async () => {
    const { trigger } = renderPopover();

    await open(trigger);

    expect(document.activeElement).toBe(page.getByLabelText("Link").element());
  });

  it("keeps focus on the trigger when onOpenAutoFocus prevents the move", async () => {
    const { trigger } = renderPopover({
      onOpenAutoFocus: (event) => event.preventDefault(),
    });

    await open(trigger);

    expect(document.activeElement).toBe(trigger);
  });

  it("returns focus to the trigger when it closes", async () => {
    const { trigger } = renderPopover();
    await open(trigger);

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("returns focus to the trigger when onCloseAutoFocus does not prevent it", async () => {
    const handleCloseAutoFocus = vi.fn();
    const { trigger } = renderPopover({
      onCloseAutoFocus: handleCloseAutoFocus,
    });
    await open(trigger);

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(handleCloseAutoFocus).toHaveBeenCalledOnce();
  });

  it("leaves focus alone when onCloseAutoFocus prevents the move", async () => {
    const { trigger } = renderPopover({
      onCloseAutoFocus: (event) => event.preventDefault(),
    });
    await open(trigger);

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    await afterPaint();

    expect(document.activeElement).not.toBe(trigger);
  });

  it("keeps focus where onCloseAutoFocus moves it", async () => {
    const { trigger, outside } = renderPopover({
      onCloseAutoFocus: (event) => {
        event.preventDefault();
        outside.focus();
      },
    });
    await open(trigger);

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    await afterPaint();

    expect(document.activeElement).toBe(outside);
  });

  it("asks onCloseAutoFocus only when it closes", async () => {
    // The table filter menu moves focus in its handler, which would take focus
    // away from its text field each time the menu renders.
    const handleCloseAutoFocus = vi.fn();

    /** Re-renders the popover content each time its input changes. */
    function Rerendering() {
      const [value, setValue] = React.useState("");
      return (
        <Popover.Root defaultOpen>
          <Popover.Trigger>Filter</Popover.Trigger>
          <Popover.Content
            data-testid="popup"
            data-value={value}
            onCloseAutoFocus={handleCloseAutoFocus}
          >
            <input
              aria-label="Text"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </Popover.Content>
        </Popover.Root>
      );
    }
    render(<Rerendering />);
    await vi.waitFor(() => expect(isOpen()).toBe(true));

    await userEvent.type(page.getByLabelText("Text"), "abc");

    expect(handleCloseAutoFocus).not.toHaveBeenCalled();
  });
});
