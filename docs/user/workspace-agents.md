# Direct work through the workspace

Open **Workspace → First Mate** to start a task. Describe the outcome you want. To start work in another registered project on the same environment, name it in your request. By default, First Mate creates a card and starts its **Second Mate** in that project with your brief. Use the project name in a chat header to move an idle conversation to another project. The chat keeps its history and the next turn runs in the selected project’s folder. Use **+** to open a First Mate draft. Choose its project above the composer and send your first message to start the session.

On the board, press **⌘N** on Mac or **Ctrl+N** on Windows and Linux to open First Mate. With a chat panel open, type or paste on the board to continue the draft in that panel.

Open **App menu → Default models** to choose the provider, model, and effort for new First Mate, Second Mate, and worker chats. Each environment saves its own defaults. Existing chats keep their models. To override a default for one new task, name the model in your request to First Mate. Helm applies that choice before the task starts.

For a task you want to work on with one worker, ask First Mate to start it “with a direct worker, no Second Mate.” Open its card to talk to that worker. The worker moves its own card between stages and flags **Needs me** when it needs your decision. Reply in the same chat to continue.

Open a managed task card to speak directly to its Second Mate. Give it another instruction while a worker is busy, such as asking for an independent review. The Second Mate can dispatch another worker and report back in the same chat. The Second Mate keeps routine worker exchanges out of your conversation. To inspect them, open the task’s **Workers** menu and choose **Show worker activity**, or select a worker to read its own conversation. Existing tasks keep their original work history there.

The card’s stage follows the task as a whole. **Planning** covers scope and design, **Building** covers implementation and fixes, **Reviewing** covers inspecting changes, and **QA** covers trying the running feature. A task can skip a stage or return to an earlier one. The card owner marks the task **Done** only after verifying the overall goal and all agreed deliverables. Answering a follow-up or finishing one worker assignment does not finish the task. When nothing is running, an unfinished task shows **Idle**. A decision or action that needs you appears in **Needs me**.

On managed tasks, workers bring questions to the Second Mate first. If the task already gives it enough direction, the Second Mate answers the worker. When it needs your decision, the task appears in **Needs me**. Open the card and reply to the Second Mate. It passes your answer to the worker. Provider permission approvals still open in the session requesting permission.

When the Second Mate finishes answering your message, the task appears in **Needs me** with **Reply ready**. Open the card to read the answer and clear the notification. A decision still waiting on you stays in **Needs me** until you answer it.

To stop a task temporarily, tell First Mate or its owner to put it **On pause**. This stops its workers and automatic follow-ups until you explicitly ask to resume. Resuming returns the card to its previous stage. You can hide the On pause column without resuming its tasks.

Retire a task to remove its card from the board and settle its sessions. Click the checkmark on a Done card. For an unfinished task, right-click the card (or focus it and press Shift+F10), choose **Retire task**, and confirm. The **Retired tasks** history icon lets you restore a card to its previous stage.

## Mirror a task from the external First Mate tool

Helm’s First Mate chat runs inside Helm. The optional bridge below is for tasks already managed by a separate installation of First Mate.

For a task using First Mate's T3 backend, first associate the thread recorded in its task metadata with a work item on the same Helm environment. Run the following from the Helm checkout, replacing the paths and identifiers with yours.

```sh
node tools/helm/firstmate.mjs --firstmate /path/to/firstmate --home /path/to/instance \
  --task task-id --item work-item-id --watch
```

The bridge uses the installed First Mate adapter and its existing sign-in. It verifies the environment, reads the selected task's binding, and publishes the latest status line and outstanding keyed decisions as a legacy report. Omitting `--watch` runs one sync. The watcher reconnects after temporary transport failures and reconciles the current status. An authentication or binding error stops it and prints the reason.

Answer legacy decisions through First Mate so its supervisor records the resolution. First Mate's separate supervisor can still send its own notifications for legacy tasks.
