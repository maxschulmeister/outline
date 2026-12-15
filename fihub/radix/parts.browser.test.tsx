import { page, userEvent } from "vitest/browser";
import * as Collapsible from "./collapsible";
import * as HoverCard from "./hover-card";
import * as Switch from "./switch";
import * as Tabs from "./tabs";
import * as Toolbar from "./toolbar";
import { render } from "./browser-utils";

// What upstream relies on from the Radix parts that are not popups.

/**
 * Whether the text is shown, as hidden or not rendered at all are both fine.
 *
 * @param text the text to look for.
 * @returns whether an element with the text is visible.
 */
const isShown = (text: string) =>
  page.getByText(text).query()?.checkVisibility() ?? false;

describe("Toolbar", () => {
  it("moves focus between buttons with the arrow keys, wrapping around", async () => {
    render(
      <Toolbar.Root aria-label="Formatting">
        <Toolbar.Button>Bold</Toolbar.Button>
        <Toolbar.Button>Italic</Toolbar.Button>
        <Toolbar.Button>Link</Toolbar.Button>
      </Toolbar.Root>
    );
    const button = (name: string) =>
      page.getByRole("button", { name }).element();
    (button("Bold") as HTMLElement).focus();

    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(button("Italic"));

    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(button("Bold"));

    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(button("Link"));
  });

  it("is one tab stop", async () => {
    render(
      <>
        <Toolbar.Root aria-label="Formatting">
          <Toolbar.Button>Bold</Toolbar.Button>
          <Toolbar.Button>Italic</Toolbar.Button>
        </Toolbar.Root>
        <button type="button">After</button>
      </>
    );
    (
      page.getByRole("button", { name: "Bold" }).element() as HTMLElement
    ).focus();

    await userEvent.keyboard("{Tab}");

    expect(document.activeElement).toBe(
      page.getByRole("button", { name: "After" }).element()
    );
  });
});

describe("Tabs", () => {
  /** Renders two tabs, the first selected. */
  function renderTabs(onValueChange = vi.fn()) {
    render(
      <Tabs.Root defaultValue="emoji" onValueChange={onValueChange}>
        <Tabs.List aria-label="Icons">
          <Tabs.Trigger value="emoji">Emoji</Tabs.Trigger>
          <Tabs.Trigger value="icons">Icons</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="emoji">Emoji panel</Tabs.Content>
        <Tabs.Content value="icons">Icons panel</Tabs.Content>
      </Tabs.Root>
    );
    return onValueChange;
  }

  it("shows the panel of the clicked tab", async () => {
    const handleValueChange = renderTabs();

    await userEvent.click(page.getByRole("tab", { name: "Icons" }));

    expect(handleValueChange).toHaveBeenCalledWith("icons");
    await expect.element(page.getByText("Icons panel")).toBeVisible();
    expect(isShown("Emoji panel")).toBe(false);
    await expect
      .element(page.getByRole("tab", { name: "Icons" }))
      .toHaveAttribute("data-state", "active");
  });

  it("selects a tab as the arrow keys focus it", async () => {
    const handleValueChange = renderTabs();
    (page.getByRole("tab", { name: "Emoji" }).element() as HTMLElement).focus();

    await userEvent.keyboard("{ArrowRight}");

    expect(document.activeElement).toBe(
      page.getByRole("tab", { name: "Icons" }).element()
    );
    expect(handleValueChange).toHaveBeenCalledWith("icons");
  });
});

describe("Switch", () => {
  it("toggles on a click and with Space", async () => {
    const handleCheckedChange = vi.fn();
    render(
      <Switch.Root
        aria-label="Notifications"
        onCheckedChange={handleCheckedChange}
      >
        <Switch.Thumb />
      </Switch.Root>
    );
    const toggle = page.getByRole("switch", { name: "Notifications" });

    await userEvent.click(toggle);
    expect(handleCheckedChange).toHaveBeenLastCalledWith(true);
    await expect.element(toggle).toHaveAttribute("data-state", "checked");

    await userEvent.keyboard(" ");
    expect(handleCheckedChange).toHaveBeenLastCalledWith(false);
    await expect.element(toggle).toHaveAttribute("data-state", "unchecked");
  });
});

describe("Collapsible", () => {
  it("shows and hides its content from the trigger", async () => {
    const handleOpenChange = vi.fn();
    render(
      <Collapsible.Root onOpenChange={handleOpenChange}>
        <Collapsible.Trigger>Advanced</Collapsible.Trigger>
        <Collapsible.Content>Advanced settings</Collapsible.Content>
      </Collapsible.Root>
    );
    const trigger = page.getByRole("button", { name: "Advanced" });

    expect(isShown("Advanced settings")).toBe(false);
    await userEvent.click(trigger);
    expect(handleOpenChange).toHaveBeenLastCalledWith(true);
    await expect.element(page.getByText("Advanced settings")).toBeVisible();
    await expect.element(trigger).toHaveAttribute("data-state", "open");

    await userEvent.click(trigger);
    expect(handleOpenChange).toHaveBeenLastCalledWith(false);
    await vi.waitFor(() => expect(isShown("Advanced settings")).toBe(false));
  });
});

describe("HoverCard", () => {
  it("opens while the trigger is hovered and closes after the pointer leaves", async () => {
    render(
      <>
        <HoverCard.Root openDelay={50} closeDelay={50}>
          <HoverCard.Trigger href="#user">Max</HoverCard.Trigger>
          <HoverCard.Content data-testid="card">Profile</HoverCard.Content>
        </HoverCard.Root>
        <p style={{ marginTop: 200 }}>Elsewhere</p>
      </>
    );
    const isOpen = () =>
      document
        .querySelector("[data-testid=card]")
        ?.getAttribute("data-state") === "open";

    await userEvent.hover(page.getByText("Max"));
    await vi.waitFor(() => expect(isOpen()).toBe(true));

    await userEvent.hover(page.getByText("Elsewhere"));
    await vi.waitFor(() => expect(isOpen()).toBe(false));
  });
});
