import type * as React from "react";
import { page, userEvent } from "vitest/browser";
import { createMenu } from "./menu";
import { afterPaint, isOpen, isScrollLocked, render } from "./browser-utils";

const { Root, Trigger, Content, Item, Sub, SubTrigger, SubContent } =
  createMenu("dropdown-menu");

/**
 * Renders a menu with a button item and a link item.
 *
 * @param options.onClick handles a click on the button item.
 * @param options.modal whether the menu is modal.
 * @param contentProps props for the menu content.
 * @returns the trigger.
 */
function renderMenu(
  { onClick, modal }: { onClick?: () => void; modal?: boolean } = {},
  contentProps: React.ComponentProps<typeof Content> = {}
) {
  render(
    <Root modal={modal}>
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
  return page.getByRole("button", { name: "Options" }).element();
}

describe("Menu", () => {
  it("opens from a trigger inside a link without following the link", async () => {
    render(
      <a href="#followed">
        <Root>
          <Trigger>Options</Trigger>
          <Content data-testid="popup">
            <Item>Rename</Item>
          </Content>
        </Root>
      </a>
    );

    await userEvent.click(page.getByRole("button", { name: "Options" }));

    expect(location.hash).toBe("");
    await vi.waitFor(() => expect(isOpen()).toBe(true));
  });

  it("locks page scrolling while it is open, as a modal Radix menu does", async () => {
    const trigger = renderMenu();

    await userEvent.click(trigger);
    await vi.waitFor(() => expect(isScrollLocked()).toBe(true));

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isScrollLocked()).toBe(false));
  });

  it("leaves page scrolling alone while a non-modal menu is open", async () => {
    const trigger = renderMenu({ modal: false });

    await userEvent.click(trigger);
    await vi.waitFor(() => expect(isOpen()).toBe(true));
    await afterPaint();

    expect(isScrollLocked()).toBe(false);
  });

  it("selects an item in a submenu while the page is blocked", async () => {
    const handleSelect = vi.fn();
    render(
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

    await userEvent.click(page.getByRole("button", { name: "Options" }));
    await vi.waitFor(() => expect(isScrollLocked()).toBe(true));
    await userEvent.hover(page.getByText("Move to"));
    await userEvent.click(page.getByText("Archive"));

    expect(handleSelect).toHaveBeenCalledOnce();
  });
});

describe("Menu items", () => {
  it("runs an item's click handler and closes on a click", async () => {
    const handleClick = vi.fn();
    const trigger = renderMenu({ onClick: handleClick });
    await userEvent.click(trigger);

    await userEvent.click(page.getByText("Rename"));

    expect(handleClick).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("runs an item's click handler from the keyboard", async () => {
    const handleClick = vi.fn();
    const trigger = renderMenu({ onClick: handleClick });
    trigger.focus();

    await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(isOpen()).toBe(true));
    await userEvent.keyboard("{Enter}");

    expect(handleClick).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });

  it("follows a link item from the keyboard", async () => {
    const trigger = renderMenu();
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
    const handleEscapeKeyDown = vi.fn((event: KeyboardEvent) =>
      event.preventDefault()
    );
    const trigger = renderMenu({}, { onEscapeKeyDown: handleEscapeKeyDown });
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(isOpen()).toBe(true));

    await userEvent.keyboard("{Escape}");
    await afterPaint();

    expect(handleEscapeKeyDown).toHaveBeenCalledOnce();
    expect(isOpen()).toBe(true);
  });

  it("returns focus to the trigger when it closes", async () => {
    const trigger = renderMenu();
    await userEvent.click(trigger);
    await vi.waitFor(() =>
      expect(
        page.getByTestId("popup").element().contains(document.activeElement)
      ).toBe(true)
    );

    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(isOpen()).toBe(false));
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("leaves focus alone when onCloseAutoFocus prevents the move", async () => {
    const trigger = renderMenu(
      {},
      { onCloseAutoFocus: (event) => event.preventDefault() }
    );
    await userEvent.click(trigger);

    await userEvent.click(page.getByText("Rename"));
    await vi.waitFor(() => expect(isOpen()).toBe(false));
    await afterPaint();

    expect(document.activeElement).not.toBe(trigger);
  });
});
