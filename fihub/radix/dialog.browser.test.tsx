import * as React from "react";
import { page, userEvent } from "vitest/browser";
import * as Dialog from "./dialog";
import { afterPaint, isScrollLocked, render } from "./browser-utils";

describe("Dialog", () => {
  afterEach(() => {
    document.body.removeAttribute("style");
    document.documentElement.removeAttribute("style");
    scrollTo(0, 0);
  });

  it("keeps the page's scroll position while it is open", async () => {
    // Outline's global styles size the root and body to the viewport, and hide
    // horizontal overflow on the body.
    document.documentElement.style.height = "100%";
    document.body.style.height = "100%";
    document.body.style.overflowX = "hidden";
    const { container, unmount } = render(
      <div style={{ height: "5000px" }}>
        <Dialog.Root>
          <Dialog.Trigger>Delete</Dialog.Trigger>
          <Dialog.Content>
            <Dialog.Title>Delete comment</Dialog.Title>
            <Dialog.Close>Cancel</Dialog.Close>
          </Dialog.Content>
        </Dialog.Root>
      </div>
    );
    scrollTo(0, 1500);
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    // Keyboard, so that the click does not scroll the trigger into view.
    trigger.focus({ preventScroll: true });
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(isScrollLocked()).toBe(true));
    expect(scrollY).toBe(1500);

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isScrollLocked()).toBe(false));
    expect(scrollY).toBe(1500);
    unmount();
  });
});

/**
 * A controlled dialog, closed the way upstream's Modal closes it.
 *
 * @param props the close handlers to spy on.
 * @returns the dialog with a trigger and a button behind it.
 */
function ControlledDialog({
  onEscapeKeyDown,
  onPointerDownOutside,
  onBehindClick,
}: {
  onEscapeKeyDown?: () => void;
  onPointerDownOutside?: () => void;
  onBehindClick?: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button" onClick={onBehindClick}>
        Behind
      </button>
      <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
        <Dialog.Overlay
          data-testid="overlay"
          style={{ position: "fixed", inset: 0 }}
        />
        <Dialog.Content
          data-testid="popup"
          onEscapeKeyDown={() => {
            onEscapeKeyDown?.();
            close();
          }}
          onPointerDownOutside={() => {
            onPointerDownOutside?.();
            close();
          }}
          style={{ position: "fixed", top: 300, left: 300, width: 200 }}
        >
          <Dialog.Title>Settings</Dialog.Title>
          <input aria-label="Name" />
          <button type="button">Save</button>
        </Dialog.Content>
      </Dialog.Root>
    </>
  );
}

/** Whether the dialog is open. */
const isOpen = () =>
  document.querySelector("[data-testid=popup]")?.getAttribute("data-state") ===
  "open";

/**
 * Opens the controlled dialog from its button.
 *
 * @returns the button that opened it.
 */
async function openDialog() {
  const opener = page.getByRole("button", { name: "Open" });
  await opener.click();
  await vi.waitFor(() => expect(isOpen()).toBe(true));
  await afterPaint();
  return opener.element();
}

describe("Dialog dismissal and focus", () => {
  it("closes on Escape through onEscapeKeyDown", async () => {
    const handleEscapeKeyDown = vi.fn();
    render(<ControlledDialog onEscapeKeyDown={handleEscapeKeyDown} />);
    await openDialog();

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(isOpen()).toBe(false));
    expect(handleEscapeKeyDown).toHaveBeenCalledOnce();
  });

  it("closes on a press outside through onPointerDownOutside, without pressing what is behind", async () => {
    const handlePointerDownOutside = vi.fn();
    const handleBehindClick = vi.fn();
    render(
      <ControlledDialog
        onPointerDownOutside={handlePointerDownOutside}
        onBehindClick={handleBehindClick}
      />
    );
    await openDialog();
    // A real press where the button behind the dialog is, whatever covers it.
    await userEvent.click(page.getByRole("button", { name: "Behind" }), {
      force: true,
    });

    await vi.waitFor(() => expect(isOpen()).toBe(false));
    expect(handlePointerDownOutside).toHaveBeenCalledOnce();
    expect(handleBehindClick).not.toHaveBeenCalled();
  });

  it("moves focus into the dialog and keeps it there", async () => {
    render(<ControlledDialog />);
    await openDialog();

    expect(
      page.getByTestId("popup").element().contains(document.activeElement)
    ).toBe(true);
    for (let i = 0; i < 4; i++) {
      await userEvent.keyboard("{Tab}");
      expect(
        page.getByTestId("popup").element().contains(document.activeElement)
      ).toBe(true);
    }
  });

  it("returns focus to the element that opened it", async () => {
    render(<ControlledDialog />);
    const opener = await openDialog();

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
