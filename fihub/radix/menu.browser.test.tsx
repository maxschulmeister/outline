import { page, userEvent } from "vitest/browser";
import { createMenu } from "./menu";
import { afterPaint, isScrollLocked, render } from "./browser-utils";

const { Root, Trigger, Content, Item, Sub, SubTrigger, SubContent } =
  createMenu("dropdown-menu");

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

  it("locks page scrolling while it is open, as a modal Radix menu does", async () => {
    const { container, unmount } = render(
      <Root>
        <Trigger>Options</Trigger>
        <Content>
          <Item>Rename</Item>
        </Content>
      </Root>
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    await userEvent.click(trigger);
    await vi.waitFor(() => expect(isScrollLocked()).toBe(true));

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isScrollLocked()).toBe(false));
    unmount();
  });

  it("leaves page scrolling alone while a non-modal menu is open", async () => {
    const { container, unmount } = render(
      <Root modal={false}>
        <Trigger>Options</Trigger>
        <Content>
          <Item>Rename</Item>
        </Content>
      </Root>
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    await userEvent.click(trigger);
    await vi.waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("true")
    );
    await afterPaint();

    expect(isScrollLocked()).toBe(false);
    unmount();
  });

  it("selects an item in a submenu while the page is blocked", async () => {
    const handleSelect = vi.fn();
    const { container } = render(
      <Root>
        <Trigger>Options</Trigger>
        <Content>
          <Sub>
            <SubTrigger>Move to</SubTrigger>
            <SubContent>
              <Item onSelect={handleSelect}>Archive</Item>
            </SubContent>
          </Sub>
        </Content>
      </Root>
    );
    const trigger = container.querySelector("button");
    if (!trigger) {
      throw new Error("Trigger not rendered");
    }

    await userEvent.click(trigger);
    await vi.waitFor(() => expect(isScrollLocked()).toBe(true));
    await userEvent.hover(page.getByText("Move to"));
    await userEvent.click(page.getByText("Archive"));

    expect(handleSelect).toHaveBeenCalledOnce();
  });
});
