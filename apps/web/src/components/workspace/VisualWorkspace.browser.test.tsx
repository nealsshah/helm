import "~/index.css";
import { EnvironmentId, ThreadId, type WorkItem, type WorkspaceRequest } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { SidebarProvider } from "../ui/sidebar";
import { ToastProvider } from "../ui/toast";
import type { WorkspaceState } from "./workspaceState";
import { VisualWorkspace } from "./VisualWorkspace";

let snapshot: WorkspaceState;
const { runWorkspace } = vi.hoisted(() => ({ runWorkspace: vi.fn(async () => {}) }));
vi.mock("./workspaceState", () => ({
  useWorkspaceState: () => snapshot,
  useWorkspaceCommand: () => runWorkspace,
}));
vi.mock("../../hooks/useSettings", async () => {
  const { DEFAULT_CLIENT_SETTINGS } = await import("@t3tools/contracts/settings");
  return {
    useClientSettings: (select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
      select(DEFAULT_CLIENT_SETTINGS),
  };
});
vi.mock("../../state/entities", () => ({ useProject: () => null, useThreadShell: () => null }));
vi.mock("../ProjectFavicon", () => ({ ProjectFavicon: () => null }));
vi.mock("../../state/server", () => ({
  primaryServerKeybindingsAtom: Atom.make([]),
  serverEnvironment: { workspaceCommand: { permissionAtom: () => Atom.make(true) } },
}));
vi.mock("./SessionProjectPicker", () => ({ SessionProjectPicker: () => null }));
vi.mock("./OrchestratorPanel", () => ({ OrchestratorPanel: () => null }));
vi.mock("../ChatView", () => ({
  default: ({ threadId }: { threadId: string }) => <p>Session {threadId}</p>,
}));

const env = EnvironmentId.make("test-server");
const timestamp = "2026-11-06T18:00:00Z";
function work(title: string, stage: WorkItem["stage"]): WorkItem {
  return {
    id: title,
    title,
    scope: "",
    stage,
    attention: "none",
    priority: 0,
    primaryThreadId: ThreadId.make(title.toLowerCase()),
    sessions: [],
    artifacts: [],
    dependencies: [],
    decisions: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    latestReport: null,
  };
}

it("leaves a discussion selected when another work item requests attention and returns after inspecting it", async () => {
  runWorkspace.mockReset().mockRejectedValueOnce(new Error("Task host unavailable"));
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
  const shape = work("Shape", "planning"),
    build = work("Implement", "building"),
    qa = work("Verify", "qa"),
    review: WorkItem = { ...work("Review", "qa"), directWorker: true };
  const items = [shape, build, qa, review];
  const worker = ThreadId.make("verification-worker");
  const reviewer = ThreadId.make("implementation-reviewer");
  const qaWithWorker = { ...qa, sessions: [{ threadId: worker, role: "QA worker" }] };
  const shapedBuild = {
    ...build,
    secondMateThreadId: ThreadId.make("implement-lead"),
    sessions: [{ threadId: reviewer, role: "Reviewer" }],
    dependencies: [{ itemId: shape.id, owner: "Design" }],
  };
  const workItems = [shape, shapedBuild, qaWithWorker, review];
  const host = {
    environmentId: env,
    label: "Local",
    connected: true,
    sessionOnly: false,
    secondMate: true,
    workerTriage: true,
    retirement: true,
    error: null,
    snapshot: { orchestratorThreadIds: [], items: workItems, requests: [] },
  };
  snapshot = {
    hosts: [
      host,
      {
        ...host,
        environmentId: EnvironmentId.make("session-only"),
        label: "Session-only Mac",
        sessionOnly: true,
        snapshot: null,
      },
    ],
    items: workItems.map((item) => ({ environmentId: env, item })),
    requests: [],
    shells: [
      ...items.map((item) =>
        makeThreadFixture({ id: item.primaryThreadId, environmentId: env, title: item.title }),
      ),
      makeThreadFixture({
        id: shapedBuild.secondMateThreadId,
        environmentId: env,
        title: "Implement lead",
      }),
      makeThreadFixture({ id: worker, environmentId: env, title: "Verification worker" }),
      makeThreadFixture({
        id: reviewer,
        environmentId: env,
        title: "Implementation reviewer",
        lineage: {
          parentThreadId: build.primaryThreadId,
          rootThreadId: shapedBuild.secondMateThreadId,
          relationshipToParent: "subagent",
        },
      }),
    ],
  };
  const ui = () => (
    <SidebarProvider defaultOpen>
      <VisualWorkspace />
    </SidebarProvider>
  );
  await using screen = await render(ui(), { router: "/workspace" });
  await expect
    .element(screen.getByRole("heading", { name: "Workspace", exact: true }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByText(/Session-only Mac ·/)).not.toBeInTheDocument();
  const header = screen
    .getByRole("button", { name: "First Mate", exact: true })
    .element()
    .closest("header")!;
  expect(getComputedStyle(header).getPropertyValue("-webkit-app-region")).toBe("drag");
  const firstMateButton = screen.getByRole("button", { name: "First Mate", exact: true }).element();
  expect(getComputedStyle(firstMateButton).getPropertyValue("-webkit-app-region")).toBe("no-drag");
  const board = screen.getByRole("region", { name: "Workspace overview" });
  await expect.element(board.getByRole("button", { name: /^Needs you/ })).not.toBeInTheDocument();
  await board.getByRole("region", { name: "Planning" }).getByRole("button").click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Task host unavailable");
  await screen.getByRole("button", { name: "Try again" }).click();
  await expect.element(screen.getByText("Opening Second Mate…")).toBeVisible();
  await expect.element(board.getByText("Waiting on Shape · Design")).toBeVisible();
  await board.getByRole("region", { name: "Building" }).getByRole("button").click();
  const building = board.getByRole("region", { name: "Building" }).getByRole("button");
  await expect.element(screen.getByText("Session implement-lead", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: /Implement/ })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Workers (1)" }).click();
  await expect
    .element(page.getByRole("menuitem", { name: /Implementation reviewer/ }))
    .not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: /Implement/ }).click();
  await expect.element(screen.getByText("Session implement", { exact: true })).toBeVisible();
  await building.click();
  await expect.element(screen.getByText("Session implement-lead", { exact: true })).toBeVisible();
  const request: WorkspaceRequest = {
    id: "confirm",
    kind: "question",
    itemId: qa.id,
    threadId: worker,
    prompt: "Which dataset should QA use?",
    context: "The test fixtures differ by region.",
    choices: ["US", "EU"],
    createdAt: timestamp,
    status: "open",
    response: null,
    resolvedAt: null,
  };
  snapshot = {
    ...snapshot,
    hosts: [{ ...host, snapshot: { ...host.snapshot, requests: [request] } }],
    requests: [
      {
        key: "confirm",
        environmentId: env,
        itemId: qa.id,
        threadId: worker,
        kind: "question",
        prompt: request.prompt,
        createdAt: timestamp,
      },
    ],
  };
  const doneWork = workItems.map((item) =>
    item.id === shape.id ? { ...item, stage: "complete" as const } : item,
  );
  snapshot = {
    ...snapshot,
    items: doneWork.map((item) => ({ environmentId: env, item })),
    hosts: [{ ...host, snapshot: { ...host.snapshot, items: doneWork, requests: [request] } }],
  };
  await screen.rerender(ui());
  const needsMe = board.getByRole("region", { name: "Needs me" });
  const done = board.getByRole("region", { name: "Done" });
  const qaColumn = board.getByRole("region", { name: "QA", exact: true });
  await expect.element(done.getByText("Shape", { exact: true })).toBeVisible();
  await expect.element(needsMe.getByText("Verification worker", { exact: true })).toBeVisible();
  await expect.element(qaColumn.getByText("Verify", { exact: true })).not.toBeInTheDocument();
  await expect.element(board.getByText("Waiting on Shape · Design")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Session implement-lead", { exact: true })).toBeVisible();
  const workerCard = needsMe.getByRole("button", { name: "Verification worker" });
  await workerCard.click();
  await expect
    .element(screen.getByText("Session verification-worker", { exact: true }))
    .toBeVisible();
  await screen.getByRole("button", { name: "Second Mate" }).click();
  await expect.element(screen.getByText("Opening Second Mate…")).toBeVisible();
  await screen.getByRole("button", { name: "Close work panel" }).click();
  await expect.element(screen.getByText("Session implement-lead", { exact: true })).toBeVisible();

  const directCard = qaColumn.getByRole("button", { name: /^Review/ });
  await directCard.click();
  await expect.element(screen.getByText("Session review", { exact: true })).toBeVisible();
  const directReply = {
    key: "direct-reply",
    environmentId: env,
    itemId: review.id,
    threadId: review.primaryThreadId,
    kind: "attention",
    replyId: "direct-answer",
    prompt: "Worker replied",
    createdAt: timestamp,
  };
  runWorkspace.mockClear();
  snapshot = { ...snapshot, requests: [...snapshot.requests, directReply] };
  await screen.rerender(ui());
  const directAttention = needsMe.getByRole("button", { name: "Review", exact: true });
  await expect.element(directAttention).toHaveAttribute("aria-pressed", "true");
  await directAttention.click();
  await expect.element(screen.getByText("Session review", { exact: true })).toBeVisible();
  expect(runWorkspace).toHaveBeenCalledExactlyOnceWith(env, {
    type: "readReply",
    itemId: review.id,
    replyId: "direct-answer",
  });

  const original = snapshot.requests[0]!;
  const reply = {
    ...original,
    key: "reply",
    kind: "attention",
    replyId: "answer-1",
    itemId: shapedBuild.id,
    threadId: shapedBuild.secondMateThreadId,
    prompt: "Second Mate replied",
  };
  runWorkspace.mockClear();
  snapshot = { ...snapshot, requests: [original, reply] };
  await screen.rerender(ui());
  const answer = needsMe.getByRole("button", { name: "Implement", exact: true });
  await expect.element(answer).toBeVisible();
  expect(runWorkspace).not.toHaveBeenCalled();
  await answer.click();
  expect(runWorkspace).toHaveBeenCalledExactlyOnceWith(env, {
    type: "readReply",
    itemId: shapedBuild.id,
    replyId: "answer-1",
  });
  await workerCard.click();
  expect(runWorkspace).toHaveBeenCalledTimes(1);

  const primary = {
    ...original,
    key: "primary",
    threadId: qa.primaryThreadId,
    prompt: "Review the proposed plan",
  };
  snapshot = { ...snapshot, requests: [original, { ...original, key: "followup" }, primary] };
  await screen.rerender(ui());
  await expect.element(needsMe.getByRole("listitem").nth(2)).not.toBeInTheDocument();
  await expect.element(workerCard).toBeVisible();
  await needsMe.getByRole("button", { name: "Verify", exact: true }).click();
  await expect.element(screen.getByText("Session verify", { exact: true })).toBeVisible();
  snapshot = { ...snapshot, requests: [primary] };
  await screen.rerender(ui());
  await expect.element(workerCard).not.toBeInTheDocument();
  await expect.element(qaColumn.getByText("Verify", { exact: true })).not.toBeInTheDocument();
  snapshot = { ...snapshot, requests: [] };
  await screen.rerender(ui());
  await expect.element(qaColumn.getByText("Verify", { exact: true })).toBeVisible();
  await expect.element(needsMe.getByRole("button")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Session verify", { exact: true })).toBeVisible();
});

it("retires done tasks with a checkmark and asks before retiring an unfinished task", async () => {
  runWorkspace.mockReset();
  sessionStorage.removeItem("helm.workspace.selected");
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
  let finishRetirement = () => {};
  const retirement = new Promise<void>((resolve) => {
    finishRetirement = resolve;
  });
  runWorkspace.mockImplementationOnce(() => retirement);
  const done: WorkItem = { ...work("Finished ticket", "complete"), directWorker: true };
  const active: WorkItem = { ...work("Active ticket", "building"), directWorker: true };
  const unrelated = work("Other completed task", "complete");
  const items = [active, done, unrelated];
  snapshot = {
    hosts: [
      {
        environmentId: env,
        label: "Local",
        connected: true,
        sessionOnly: false,
        secondMate: true,
        workerTriage: true,
        retirement: true,
        error: null,
        snapshot: { orchestratorThreadIds: [], items, requests: [] },
      },
    ],
    items: items.map((item) => ({ environmentId: env, item })),
    requests: [],
    shells: [],
  };
  await using screen = await render(
    <SidebarProvider>
      <ToastProvider>
        <VisualWorkspace />
      </ToastProvider>
    </SidebarProvider>,
    { router: "/workspace" },
  );
  await screen.getByRole("button", { name: /^Finished ticket/ }).click();
  await screen.getByRole("button", { name: "Retire Finished ticket" }).click();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  expect(runWorkspace).toHaveBeenCalledExactlyOnceWith(env, {
    type: "retire",
    itemId: done.id,
    onlyIfDone: true,
  });
  await expect
    .element(screen.getByRole("button", { name: /Finished ticket/, exact: false }).first())
    .toBeDisabled();
  await expect.element(page.getByText("Retiring task", { exact: true })).toBeVisible();
  const card = screen
    .getByRole("region", { name: "Workspace overview" })
    .getByRole("button", { name: /Active ticket/ });
  await card.click();
  finishRetirement();
  await expect
    .element(screen.getByRole("button", { name: "Retire Finished ticket" }))
    .toBeEnabled();
  runWorkspace.mockClear();

  await expect.element(screen.getByRole("button", { name: "Close work panel" })).toBeVisible();
  await screen.getByRole("button", { name: "Retire Other completed task" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Retire Other completed task" }))
    .toBeEnabled();
  await expect.element(card).toHaveAttribute("aria-pressed", "true");
  runWorkspace.mockClear();
  card.element().focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await page.getByRole("menuitem", { name: "Retire task" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Retire Active ticket?" });
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(runWorkspace).not.toHaveBeenCalled();

  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Retire task" }).click();
  let failRetirement = (_error: Error) => {};
  const failedRetirement = new Promise<void>((_resolve, reject) => {
    failRetirement = reject;
  });
  runWorkspace.mockImplementationOnce(() => failedRetirement);
  await dialog.getByRole("button", { name: "Retire task" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(card).toBeDisabled();
  await expect.element(page.getByText("Retiring task", { exact: true })).toBeVisible();
  failRetirement(new Error("Retirement failed"));
  await expect.element(card).toBeEnabled();
  await expect.element(screen.getByRole("alert")).toHaveTextContent("Retirement failed");
  expect(runWorkspace).toHaveBeenCalledExactlyOnceWith(env, { type: "retire", itemId: active.id });
  await expect.element(screen.getByRole("button", { name: "Close work panel" })).toBeVisible();
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Retire task" }).click();
  await dialog.getByRole("button", { name: "Retire task" }).click();
  await expect
    .element(screen.getByRole("button", { name: "Close work panel" }))
    .not.toBeInTheDocument();
});

it("keeps a completion unread until opened and notices a later completion", async () => {
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(previousViewport.width, previousViewport.height),
  };
  const storageKey = "helm.workspace.read-completions";
  const saved = localStorage.getItem(storageKey);
  using _restore = {
    [Symbol.dispose]: () => {
      if (saved === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, saved);
    },
  };
  localStorage.removeItem(storageKey);
  sessionStorage.removeItem("helm.workspace.selected");
  const task = work("Completion notification", "building");
  const setTask = (item: WorkItem) => {
    snapshot = {
      hosts: [
        {
          environmentId: env,
          label: "Local",
          connected: true,
          sessionOnly: false,
          secondMate: true,
          workerTriage: true,
          retirement: false,
          error: null,
          snapshot: { orchestratorThreadIds: [], items: [item], requests: [] },
        },
      ],
      items: [{ environmentId: env, item }],
      requests: [],
      shells: [],
    };
  };
  setTask(task);
  const ui = () => (
    <SidebarProvider>
      <VisualWorkspace />
    </SidebarProvider>
  );
  await using screen = await render(ui(), { router: "/workspace" });
  const card = screen
    .getByRole("region", { name: "Workspace overview" })
    .getByRole("button", { name: /Completion notification/ });
  await expect.element(card).not.toHaveAttribute("aria-description");
  const completed = { ...task, stage: "complete", completedAt: timestamp } as const;
  setTask(completed);
  await screen.rerender(ui());
  await expect
    .element(card)
    .toHaveAttribute("aria-description", "Newly completed task. Open to mark as seen.");
  await card.click();
  await expect.element(card).not.toHaveAttribute("aria-description");
  await screen.unmount();
  await using remounted = await render(ui(), { router: "/workspace" });
  const restoredCard = remounted
    .getByRole("region", { name: "Workspace overview" })
    .getByRole("button", { name: /Completion notification/ });
  await expect.element(restoredCard).not.toHaveAttribute("aria-description");
  setTask({ ...completed, updatedAt: "2026-11-06T19:00:00Z" });
  await remounted.rerender(ui());
  await expect.element(restoredCard).not.toHaveAttribute("aria-description");
  setTask({ ...task, updatedAt: "2026-11-06T20:00:00Z" });
  await remounted.rerender(ui());
  setTask({ ...completed, completedAt: "2026-11-06T21:00:00Z" });
  await remounted.rerender(ui());
  await expect
    .element(restoredCard)
    .toHaveAttribute("aria-description", "Newly completed task. Open to mark as seen.");
  snapshot = {
    ...snapshot,
    items: snapshot.items.map((entry) => ({
      ...entry,
      item: { ...entry.item, directWorker: true },
    })),
    requests: [
      {
        key: "completed-direct-reply",
        environmentId: env,
        itemId: task.id,
        threadId: task.primaryThreadId,
        kind: "attention",
        prompt: "Read the completed result",
        createdAt: timestamp,
      },
    ],
  };
  await remounted.rerender(ui());
  expect(remounted.container.querySelector(".workspace-completion-pulse")).not.toBeNull();
  await remounted
    .getByRole("region", { name: "Needs me", exact: true })
    .getByRole("button", { name: task.title, exact: true })
    .click();
  await vi.waitFor(() =>
    expect(remounted.container.querySelector(".workspace-completion-pulse")).toBeNull(),
  );
});

it("places paused work before Planning and lets the column be hidden", async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
  runWorkspace.mockReset();
  const item = { ...work("Paused review", "qa"), pausedAt: timestamp };
  snapshot = {
    hosts: [],
    items: [{ environmentId: env, item }],
    requests: [],
    shells: [],
  };
  const key = "helm.workspace.show-paused";
  const saved = localStorage.getItem(key);
  using _restore = {
    [Symbol.dispose]: () =>
      saved === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved),
  };
  localStorage.removeItem(key);
  await using screen = await render(
    <SidebarProvider>
      <VisualWorkspace />
    </SidebarProvider>,
  );
  const paused = screen.getByRole("region", { name: "On pause", exact: true });
  const planning = screen.getByRole("region", { name: "Planning", exact: true });
  await expect.element(paused.getByText("Paused review", { exact: true })).toBeVisible();
  expect(
    paused.element().compareDocumentPosition(planning.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).not.toBe(0);
  await screen.getByRole("button", { name: "Hide On pause", exact: true }).click();
  await expect.element(paused).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Show On pause", exact: true }).click();
  await expect.element(paused.getByText("Paused review", { exact: true })).toBeVisible();
});
