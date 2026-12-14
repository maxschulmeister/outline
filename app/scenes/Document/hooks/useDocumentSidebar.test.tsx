import { createMemoryHistory } from "history";
import { observer, Provider } from "mobx-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router } from "react-router-dom";
import {
  RightSidebarProvider,
  useRightSidebarContent,
} from "~/components/RightSidebarContext";
import { SplitViewContext } from "~/components/SplitView/context";
import { ActionContextProvider } from "~/hooks/useActionContext";
import type Document from "~/models/Document";
import stores from "~/stores";
import { Hook, PluginManager } from "~/utils/PluginManager";
import DocumentMeta from "../components/DocumentMeta";
import { DocumentSidebarActions } from "../components/DocumentSidebarActions";
import useDocumentSidebar from "./useDocumentSidebar";

vi.mock("~/actions/definitions/documents", () => ({
  Insights: {},
  openDocumentInsights: {},
}));
vi.mock("~/hooks/useMobile", () => ({ default: () => false }));
vi.mock("~/hooks/useCurrentTeam", () => ({ default: () => ({}) }));
vi.mock("~/components/DocumentMeta", () => ({
  default: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock("~/components/NudeButton", () => ({ default: "button" }));
vi.mock("~/components/Sidebar/Aside", () => ({
  default: ({ children }: React.PropsWithChildren) => <aside>{children}</aside>,
}));
vi.mock("../components/SidebarLayout", () => ({ default: () => null }));
vi.mock("../components/Comments/Comments", () => ({
  default: () => <div>Comments</div>,
}));
vi.mock("../components/History/History", () => ({
  default: () => <div>History</div>,
}));

const Scene = observer(function Scene({ doc }: { doc: Document }) {
  useDocumentSidebar(doc);
  return (
    <>
      <DocumentMeta document={doc} />
      <DocumentSidebarActions isCompact={false} />
      {useRightSidebarContent()}
    </>
  );
});

describe("document sidebar plugins", () => {
  const { ui, documents } = stores;
  const first = documents.add({ id: "first", path: "/doc/first-AbCdEf1234" });
  const second = documents.add({
    id: "second",
    path: "/doc/second-AbCdEf5678",
  });
  let history: ReturnType<typeof createMemoryHistory>;
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    PluginManager.add({
      id: "notes",
      name: "Notes",
      type: Hook.DocumentSidebar,
      value: {
        icon: () => null,
        component: ({ document }: { document: Document }) => (
          <input defaultValue={document.id} />
        ),
      },
    });
  });

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    history = createMemoryHistory();
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    ui.setRightSidebar(null, "primary");
    ui.setRightSidebar(null, "secondary");
    vi.unstubAllGlobals();
  });

  const render = (doc: Document) =>
    act(async () => {
      history.push(doc.path);
      root.render(
        <Provider rootStore={stores}>
          <Router history={history}>
            <SplitViewContext.Provider
              value={{ pane: "secondary", isSplitView: true, isFocused: true }}
            >
              <ActionContextProvider>
                <RightSidebarProvider>
                  <Scene doc={doc} />
                </RightSidebarProvider>
              </ActionContextProvider>
            </SplitViewContext.Provider>
          </Router>
        </Provider>
      );
    });

  it("shows the plugin button in the header and not in the document meta", async () => {
    await render(first);
    const buttons = [...container.querySelectorAll("button")].filter(
      (button) => button.textContent === "Notes"
    );
    expect(buttons).toHaveLength(1);
  });

  it("switches panels in the current pane and keeps state only for the same document", async () => {
    ui.setRightSidebar("history", "primary");
    await render(first);
    const button = container.querySelector("button");
    expect(button?.textContent).toBe("Notes");
    await act(async () => button?.click());
    expect(button?.getAttribute("aria-expanded")).toBe("true");
    const input = container.querySelector("input");
    expect(input?.value).toBe(first.id);
    assert(input);
    input.value = "Draft";

    await act(async () => ui.setRightSidebar("comments", "secondary"));
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(input.style.display).toBe("none");
    await act(async () => button?.click());
    expect(container.querySelector("input")?.value).toBe("Draft");
    expect(input.style.display).not.toBe("none");

    await render(second);
    expect(container.querySelector("input")?.value).toBe(second.id);
    await act(async () => button?.click());
    expect(container.querySelector("aside")).toBeNull();
    expect(ui.getRightSidebar("primary")).toBe("history");
  });

  it("leaves the history route when opening a plugin", async () => {
    await render(first);
    await act(async () => history.push(`${first.path}/history`));
    expect(ui.getRightSidebar("secondary")).toBe("history");

    await act(async () => container.querySelector("button")?.click());
    expect(history.location.pathname).toBe(first.path);
    expect(ui.getRightSidebar("secondary")).toBe("plugin:notes");
  });

  it("does not open an empty sidebar for a missing plugin", async () => {
    ui.setRightSidebar("plugin:missing", "secondary");
    await render(first);
    expect(container.querySelector("aside")).toBeNull();
  });
});
