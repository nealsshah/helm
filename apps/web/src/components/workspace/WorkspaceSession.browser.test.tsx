import "../../index.css";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import { createMemoryHistory } from "@tanstack/react-router";
import { ProjectId, RuntimeRequestId, NodeId, type WorkItem } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { AppRoot } from "~/AppRoot";
import "../ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("keeps a work conversation editable with a maximized full-session panel and restores distinct drafts", async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
  const first = threadWithHistory("shape-sample", 1);
  const time = "2026-11-06T20:00:00Z";
  const previousWorker: FakeThread = {
    ...threadWithHistory("previous-worker", 1),
    runtimeRequests: [
      {
        id: RuntimeRequestId.make("previous-approval"),
        nodeId: NodeId.make("previous-node"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "command",
        status: "pending",
        responseCapability: { type: "not_resumable", reason: "Process ended" },
        createdAt: DateTime.makeUnsafe(time),
        resolvedAt: null,
      },
    ],
  };
  const askingWorker: FakeThread = {
    ...threadWithHistory("question-worker", 1),
    runtimeRequests: [
      {
        id: RuntimeRequestId.make("worker-input"),
        nodeId: NodeId.make("question-node"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: DateTime.makeUnsafe(time),
        resolvedAt: null,
      },
    ],
  };
  const history = threadWithHistory("implement-sample", 2);
  const privateRun = history.runs[1]!.id;
  const second: FakeThread = {
    ...history,
    items: history.items.map((item) => {
      if (item.runId !== privateRun) return item;
      if (item.type === "user_message") {
        return {
          ...item,
          text: "The export worker is checking the layout.",
          createdBy: "agent",
          creationSource: "mcp",
          senderThreadId: askingWorker.id,
        };
      }
      if (item.type === "assistant_message")
        return { ...item, text: "Recorded the worker update." };
      return item;
    }),
  };
  const retiredWorker = {
    ...askingWorker,
    id: threadWithHistory("retired-worker", 1).id,
    title: "Retired worker",
  };
  const direct = threadWithHistory("direct-worker", 1);
  const base = {
    scope: "",
    attention: "none",
    priority: 0,
    decisions: [],
    artifacts: [],
    sessions: [],
    dependencies: [],
    latestReport: null,
    createdAt: time,
    updatedAt: time,
  } as const;
  const items: WorkItem[] = [
    {
      ...base,
      id: "sample-direct",
      title: "Verify checkout",
      primaryThreadId: direct.id,
      directWorker: true,
      stage: "qa",
    },
    {
      ...base,
      id: "retired",
      title: "Retired task",
      primaryThreadId: retiredWorker.id,
      retiredAt: time,
      stage: "qa",
    },
    {
      ...base,
      id: "sample-a",
      title: "Shape checkout",
      primaryThreadId: first.id,
      secondMateThreadId: first.id,
      sessions: [{ threadId: previousWorker.id, role: "Previous worker" }],
      stage: "planning",
    },
    {
      ...base,
      id: "sample-b",
      title: "Implement checkout",
      primaryThreadId: second.id,
      secondMateThreadId: second.id,
      sessions: [{ threadId: askingWorker.id, role: "Worker" }],
      stage: "building",
    },
  ];
  using env = installFakeEnvironment(
    [first, second, previousWorker, askingWorker, retiredWorker, direct],
    {
      items,
      requests: [
        {
          id: "lead-question",
          itemId: "sample-a",
          threadId: first.id,
          kind: "question",
          prompt: "Which release should we target?",
          context: "",
          choices: [],
          status: "open",
          response: null,
          createdAt: time,
          resolvedAt: null,
        },
      ],
      orchestratorThreadIds: [first.id, second.id],
    },
    [{ id: ProjectId.make("meow"), title: "Meow", workspaceRoot: "/workspace/meow" }],
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    panelAnimationDurationMs: 180,
    onboardingCompletedAt: time,
  });
  const ref = { environmentId: ENVIRONMENT_ID, threadId: first.id };
  useRightPanelStore.getState().open(ref, "diff");
  useRightPanelStore.getState().setMaximized(ref, true);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/workspace"] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const expectRole = async (role: string) => {
    const editor = screen.getByRole("textbox", { name: `Message ${role}` });
    await expect.element(editor).toBeVisible();
    const surface = editor.element().closest<HTMLElement>("[data-chat-composer-form]")!;
    await expect
      .element(page.elementLocator(surface).getByText(role, { exact: true }))
      .toBeVisible();
  };
  const board = screen.getByRole("region", { name: "Workspace overview" });
  await expect
    .element(
      board
        .getByRole("button", { name: "Shape checkout", exact: true })
        .getByRole("img", { name: "render" }),
    )
    .toBeVisible();
  await expect
    .element(board.getByRole("region", { name: "QA", exact: true }).getByText("Retired task"))
    .not.toBeInTheDocument();
  await expect
    .element(
      board
        .getByRole("region", { name: "Needs me" })
        .getByRole("button", { name: retiredWorker.title }),
    )
    .not.toBeInTheDocument();
  await board
    .getByRole("region", { name: "QA", exact: true })
    .getByRole("button", { name: /Verify checkout/ })
    .click();
  await expectRole("Worker");
  await expect
    .element(screen.getByText("Answer 0 for direct-worker.", { exact: true }))
    .toBeVisible();
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: direct.id },
    state: { fromWorkspace: true },
  });
  await expect.element(screen.getByRole("link", { name: "Back to workspace" })).toBeVisible();
  await expectRole("Worker");
  await screen.getByRole("link", { name: "Back to workspace" }).click();
  await expectRole("Worker");
  await screen.getByRole("button", { name: "Retired tasks" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Restore Retired task" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect
    .element(
      board
        .getByRole("region", { name: "Building" })
        .getByRole("button", { name: /Implement checkout/ }),
    )
    .toBeVisible();
  await expect
    .element(
      board
        .getByRole("region", { name: "Needs me" })
        .getByRole("button", { name: askingWorker.title }),
    )
    .not.toBeInTheDocument();
  await board
    .getByRole("region", { name: "Needs me" })
    .getByRole("button", { name: "Thread previous-worker", exact: true })
    .click();
  await expectRole("Worker");
  await screen.getByRole("button", { name: "Second Mate" }).click();
  await expectRole("Second Mate");
  await board
    .getByRole("region", { name: "Needs me" })
    .getByRole("button", { name: "Shape checkout", exact: true })
    .click();
  await expectRole("Second Mate");
  const editor = screen.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  function paste(text: string) {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    document.activeElement?.dispatchEvent(event);
    return event.defaultPrevented;
  }
  expect(paste("Unsent shaping direction")).toBe(true);
  await expect.element(editor).toHaveFocus();
  await screen
    .getByRole("complementary", { name: "Work panel" })
    .getByRole("button", { name: "Shape checkout" })
    .dblClick();
  expect(paste("Leave the draft alone")).toBe(false);
  await userEvent.keyboard("Rename only");
  await expect
    .element(screen.getByRole("textbox", { name: "Task title" }))
    .toHaveValue("Rename only");
  await userEvent.keyboard("{Escape}");
  await expect.element(editor).toHaveTextContent("Unsent shaping direction");
  await board.getByRole("region", { name: "Building" }).getByRole("button").click();
  await expectRole("Second Mate");
  await userEvent.keyboard("Unsent implementation direction");
  await expect.element(editor).toHaveFocus();
  await board
    .getByRole("region", { name: "Needs me" })
    .getByRole("button", { name: "Thread previous-worker", exact: true })
    .click();
  await expectRole("Worker");
  await screen.getByRole("button", { name: "Second Mate" }).click();
  await expectRole("Second Mate");
  await expect.element(editor).toHaveTextContent("Unsent shaping direction");
  await board.getByRole("region", { name: "Building" }).getByRole("button").click();
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  const coordination = screen.getByText("Recorded the worker update.");
  const directAnswer = screen.getByText("Answer 0 for implement-sample.");
  await expect.element(directAnswer).toBeVisible();
  await expect.element(coordination).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /Workers \(1\)/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show worker activity" }).click();
  await expect.element(coordination).toBeVisible();
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
    state: { fromWorkspace: true },
  });
  await expect
    .element(screen.getByRole("complementary", { name: "Work panel" }))
    .not.toBeInTheDocument();
  await expect.element(directAnswer).toBeVisible();
  await expect.element(coordination).not.toBeInTheDocument();
  await screen.getByRole("link", { name: "Back to workspace" }).click();
  await expectRole("Second Mate");
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  await expect
    .element(board.getByRole("button", { name: "Thread previous-worker", exact: true }))
    .toBeVisible();
  const mac = isMacPlatform(navigator.platform);
  editor.element().focus();
  editor.element().dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      key: "n",
      code: "KeyN",
      metaKey: mac,
      ctrlKey: !mac,
      cancelable: true,
    }),
  );
  await screen.getByRole("tab", { name: first.title }).click();
  await expectRole("First Mate");
  await expect.element(editor).toHaveTextContent("Unsent shaping direction");
  // A burst of keys can arrive before the composer takes focus on the next frame.
  for (const key of ["!", " ", "A"]) {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  }
  await expect.element(editor).toHaveTextContent("Unsent shaping direction! A");
  await screen.getByRole("tab", { name: first.title }).click();
  expect(paste(" pasted note")).toBe(true);
  await expect.element(editor).toHaveTextContent("Unsent shaping direction! A pasted note");
  await screen.getByRole("tab", { name: second.title }).click();
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  await screen.getByLabelText("Session project: render").click();
  await page.getByRole("option", { name: /Meow/ }).click();
  await expect.element(screen.getByLabelText("Session project: Meow")).toBeVisible();
  await expect
    .element(screen.getByRole("tab", { name: second.title }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  await expect
    .element(screen.getByText("implement-sample: question 0", { exact: true }))
    .toBeVisible();
  const originalCount = env.threadCount;
  await screen.getByRole("button", { name: "New First Mate session" }).click();
  const draftProject = () =>
    page.elementLocator(document.querySelector<HTMLElement>("[data-draft-project-trigger]")!);
  await expect.element(draftProject()).toHaveTextContent("Meow");
  expect(env.threadCount).toBe(originalCount);
  await userEvent.keyboard("Coordinate the render release.");
  await expect.element(editor).toHaveTextContent("Coordinate the render release.");
  await draftProject().click();
  await page.getByRole("option", { name: "Add project" }).click();
  await expect.element(page.getByText("Local folder", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Git URL", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await draftProject().click();
  await page.getByPlaceholder("Search projects...").click();
  await userEvent.keyboard("rend");
  await expect.element(page.getByPlaceholder("Search projects...")).toHaveValue("rend");
  await page.getByRole("option", { name: /render/ }).click();
  await expect.element(editor).toHaveTextContent("Coordinate the render release.");
  expect(env.threadCount).toBe(originalCount);
  await screen.getByRole("button", { name: "Submit message" }).click();
  await expect.element(screen.getByLabelText("Session project: render")).toBeVisible();
  await vi.waitFor(() => {
    const message = document.querySelector('[data-message-role="user"]');
    expect(message?.textContent).toContain("Coordinate the render release.");
  });
  expect(env.threadCount).toBe(originalCount + 1);
  expect(env.latestThread?.modelSelection).toEqual({
    instanceId: "codex",
    model: "gpt-6.1-sol",
    options: [{ id: "reasoningEffort", value: "low" }],
  });
  await screen.getByRole("tab", { name: second.title }).click();
  await expect.element(screen.getByLabelText("Session project: Meow")).toBeVisible();
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  await screen.getByRole("button", { name: "Close First Mate panel" }).click();
  await expectRole("Second Mate");
  await screen.getByRole("button", { name: "Close work panel" }).click();
  expect(paste("x")).toBe(false);
  await userEvent.keyboard("x");
  await board.getByRole("region", { name: "Building" }).getByRole("button").click();
  await expect.element(editor).toHaveTextContent("Unsent implementation direction");
  await expect.element(editor).not.toHaveTextContent("x");
});
