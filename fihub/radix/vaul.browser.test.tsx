import { page, userEvent } from "vitest/browser";
import { Drawer } from "./vaul";
import { isOpen, render } from "./browser-utils";

describe("Drawer", () => {
  it("opens from a trigger inside a link without following the link", async () => {
    // On phones, a sidebar row's options open in a drawer instead of a menu.
    render(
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

    await userEvent.click(page.getByRole("button", { name: "Options" }));

    expect(location.hash).toBe("");
    await vi.waitFor(() => expect(isOpen()).toBe(true));
  });
});
