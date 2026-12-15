import { userEvent } from "vitest/browser";
import { createMenu } from "./menu";
import { render } from "./browser-utils";

const { Root, Trigger, Content, Item } = createMenu("dropdown-menu");

describe("Menu", () => {
  afterEach(() => {
    history.replaceState(null, "", location.pathname);
  });

  it("opens from a trigger inside a link without following the link", async () => {
    const { container, unmount } = render(
      <a href="#followed">
        <Root>
          <Trigger>Options</Trigger>
          <Content>
            <Item>Rename</Item>
          </Content>
        </Root>
      </a>
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    await userEvent.click(trigger);

    expect(location.hash).toBe("");
    await vi.waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
    );
    unmount();
  });
});
