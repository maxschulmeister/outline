import { page, userEvent } from "vitest/browser";
import { createMenu } from "./menu";
import { afterPaint, isScrollLocked, render } from "./browser-utils";
import type * as React from "react";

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

/**
 * Renders a menu with a button item and a link item.
 *
 * @param onClick handles a click on the button item.
 * @param contentProps props for the menu content.
 * @returns the trigger.
 */
function renderMenu(
  onClick: () => void,
  contentProps: React.ComponentProps<typeof Content> = {}
) {
  const { container } = render(
    <Root>
      <Trigger>Options</Trigger>
      <Content data-testid="popup" {...contentProps}>
        <Item asChild>
          <button type="button" onClick={onClick}>
            Rename
          </button>
        </Item>
        <Item asChild>
          <a href="#moved">Move</a>
        </Item>
      </Content>
    </Root>
  );
  const trigger = container.querySelector("button");
  if (!trigger) {
    throw new Error("Trigger not rendered");
  }
  return trigger;
}

/** Whether the menu is open. */
const isOpen = () =>
  document.querySelector("[data-testid=popup]")?.getAttribute("data-state") ===
  "open";

describe("Menu items", () => {
  afterEach(() => {
    history.replaceState(null, "", location.pathname);
  });

  it("runs an item's click handler and closes on a click", async () => {
    const handleClick = vi.fn();
    const trigger = renderMenu(handleClick);
    await userEvent.click(trigger);

    await userEvent.click(page.getByText("Rename"));

    expect(handleClick).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("runs an item's click handler from the keyboard", async () => {
    const handleClick = vi.fn();
    const trigger = renderMenu(handleClick);
    trigger.focus();

    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(isOpen()).toBe(true));
    await userEvent.keyboard("{Enter}");

    expect(handleClick).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("follows a link item from the keyboard", async () => {
    const trigger = renderMenu(vi.fn());
    trigger.focus();

    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(isOpen()).toBe(true));
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(location.hash).toBe("#moved"));
  });
});

describe("Menu dismissal and focus", () => {
  it("stays open when onEscapeKeyDown prevents it", async () => {
    // The menu filter clears its query on the first Escape.
    const trigger = renderMenu(vi.fn(), {
      onEscapeKeyDown: (event) => event.preventDefault(),
    });
    await userEvent.click(trigger);

    await userEvent.keyboard("{Escape}");
    await afterPaint();

    expect(isOpen()).toBe(true);
  });

  it("returns focus to the trigger when it closes", async () => {
    const trigger = renderMenu(vi.fn());
    await userEvent.click(trigger);

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("leaves focus alone when onCloseAutoFocus prevents the move", async () => {
    const trigger = renderMenu(vi.fn(), {
      onCloseAutoFocus: (event) => event.preventDefault(),
    });
    await userEvent.click(trigger);

    await userEvent.click(page.getByText("Rename"));
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    await afterPaint();

    expect(document.activeElement).not.toBe(trigger);
  });
});
