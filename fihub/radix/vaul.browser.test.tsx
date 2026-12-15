import { userEvent } from "vitest/browser";
import { Drawer } from "./vaul";
import { render } from "./browser-utils";

describe("Drawer", () => {
  afterEach(() => {
    history.replaceState(null, "", location.pathname);
  });

  it("opens from a trigger inside a link without following the link", async () => {
    // On phones, a sidebar row's options open in a drawer instead of a menu.
    const { container, unmount } = render(
      <a href="#followed">
        <Drawer.Root>
          <Drawer.Trigger asChild>
            <button type="button">Options</button>
          </Drawer.Trigger>
          <Drawer.Content data-testid="popup">
            <Drawer.Title>Options</Drawer.Title>
          </Drawer.Content>
        </Drawer.Root>
      </a>
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    await userEvent.click(trigger);

    expect(location.hash).toBe("");
    await vi.waitFor(() =>
      expect(
        document
          .querySelector("[data-testid=popup]")
          ?.getAttribute("data-state")
      ).toBe("open")
    );
    unmount();
  });
});
