// @vitest-environment jsdom
import { act } from "react";
import * as Dialog from "./dialog";
import { render } from "./test-utils";

describe("Dialog", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("style");
    document.body.removeAttribute("style");
  });

  it("locks the body when the body sets the page's overflow", async () => {
    // Outline's global styles hide horizontal overflow on the body, so the
    // browser takes the page's overflow from the body. Locking the root would
    // take it from the root instead, and Chrome scrolls the page to the top.
    // Browsers compute the vertical overflow as auto then, jsdom does not.
    document.body.style.overflowX = "hidden";
    document.body.style.overflowY = "auto";

    const { unmount } = await render(
      <Dialog.Root open>
        <Dialog.Content>
          <Dialog.Title>Delete comment</Dialog.Title>
        </Dialog.Content>
      </Dialog.Root>
    );

    // The dialog locks the page after it paints.
    await act(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => setTimeout(resolve))
        )
    );

    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("");
    await unmount();
  });
});
