import { runInAction } from "mobx";
import { Provider } from "mobx-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "styled-components";
import { buildLightTheme } from "@shared/styles/theme";
import { ActionContextProvider } from "~/hooks/useActionContext";
import type * as Avatar from "~/components/Avatar";
import stores from "~/stores";
import Collaborators from "./Collaborators";

vi.mock("~/hooks/useMobile", () => ({ default: () => false }));
vi.mock("~/components/Avatar", async (importOriginal) => ({
  ...(await importOriginal<typeof Avatar>()),
  AvatarWithPresence: ({ user }: { user: { name: string } }) => (
    <span className="avatar">{user.name}</span>
  ),
}));

describe("Collaborators", () => {
  const { auth, users, documents } = stores;

  // The store starts with an empty placeholder user, which has no name to sort by.
  users.clear();
  const me = users.add({ id: "me", name: "Me" });
  const other = users.add({ id: "other", name: "Other" });
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    runInAction(() => {
      auth.currentUserId = me.id;
    });
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const render = (collaboratorIds: string[]) =>
    act(async () => {
      const doc = documents.add({
        id: `doc-${collaboratorIds.join("-")}`,
        collaboratorIds,
        insightsEnabled: true,
      });
      root.render(
        <Provider rootStore={stores}>
          <ThemeProvider theme={buildLightTheme({})}>
            <ActionContextProvider>
              <Collaborators document={doc} />
            </ActionContextProvider>
          </ThemeProvider>
        </Provider>
      );
    });

  const avatars = () =>
    [...container.querySelectorAll(".avatar")].map((el) => el.textContent);

  it("shows only other collaborators, not the current user", async () => {
    await render([me.id, other.id]);
    expect(avatars()).toEqual(["Other"]);
  });

  it("shows nothing while the current user is alone", async () => {
    await render([me.id]);
    expect(container.innerHTML).toBe("");
  });
});
