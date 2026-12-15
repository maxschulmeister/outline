import { userEvent } from "vitest/browser";
import * as Dialog from "./dialog";
import { render } from "./browser-utils";

/** Whether a modal has locked the page's scrolling. */
const isLocked = () =>
  [document.documentElement, document.body].some(
    (el) => el.style.overflow === "hidden"
  );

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
    await vi.waitFor(() => expect(isLocked()).toBe(true));
    expect(scrollY).toBe(1500);

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isLocked()).toBe(false));
    expect(scrollY).toBe(1500);
    unmount();
  });
});
