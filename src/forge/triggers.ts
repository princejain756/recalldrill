import api, { route } from "@forge/api";
import { Queue } from "@forge/events";
import { loadOrSeedPlantState, savePlantState } from "./storage";
import { updateHoldTaskService } from "../engine/service";

const holdQueue = new Queue({ key: "hold-fanout-queue" });

export async function enqueueHoldFanout(recallId: string, projectKey?: string): Promise<void> {
  try {
    await holdQueue.push({ body: { recallId, projectKey } });
  } catch {
    // Non-fatal in local test harnesses or before queue provisioning.
  }
}

/**
 * Asynchronous queue consumer that fans out depot hold alerts to Jira work items
 * when a Jira project is available, safely ignoring sites with zero projects.
 */
export async function holdFanoutConsumer(event: any) {
  const payload = event?.body ?? event ?? {};
  const recallId = String(payload.recallId ?? "");
  if (!recallId) return;

  const state = await loadOrSeedPlantState();
  const recall = state.recalls[recallId];
  if (!recall) return;

  let projectKey = payload.projectKey ? String(payload.projectKey) : "";
  if (!projectKey) {
    try {
      const projResp = await api.asApp().requestJira(route`/rest/api/3/project/search?maxResults=1`);
      if (projResp.ok) {
        const projJson = (await projResp.json()) as any;
        projectKey = String(projJson?.values?.[0]?.key ?? "");
      }
    } catch {
      return;
    }
  }
  if (!projectKey) return;

  let changed = false;
  for (const task of recall.holdTasks.slice(0, 6)) {
    if (task.jiraIssueKey) continue;
    try {
      const resp = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            summary: `[RecallDrill ${recall.recallId}] Hold ${task.lotId} at ${task.location}`,
            issuetype: { name: "Task" },
            description: {
              type: "doc",
              version: 1,
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: `Automated quarantine hold for lot ${task.lotId} at ${task.location} (Recall ${recall.recallId}, Task ${task.taskId}).`,
                    },
                  ],
                },
              ],
            },
          },
        }),
      });
      if (resp.ok) {
        const created = (await resp.json()) as any;
        task.jiraIssueKey = String(created.key);
        changed = true;
      }
    } catch {
      // Skip if custom project requires non-Task issue types.
    }
  }

  if (changed) {
    await savePlantState(state);
  }
}

/**
 * Listens for Jira work item updates; if a linked hold issue transitions to Done,
 * marks the corresponding RecallDrill hold task CONFIRMED_QUARANTINE automatically.
 */
export async function issueUpdatedTrigger(event: any) {
  const issueKey = String(event?.issue?.key ?? "");
  const statusCategory = String(event?.issue?.fields?.status?.statusCategory?.key ?? "").toLowerCase();
  if (!issueKey || statusCategory !== "done") return;

  const state = await loadOrSeedPlantState();
  let updated = false;
  for (const recall of Object.values(state.recalls)) {
    for (const task of recall.holdTasks) {
      if (task.jiraIssueKey === issueKey && task.status === "OPEN") {
        updateHoldTaskService(state, {
          recallId: recall.recallId,
          taskId: task.taskId,
          status: "CONFIRMED_QUARANTINE",
          actor: `jira-issue:${issueKey}`,
        });
        updated = true;
      }
    }
  }
  if (updated) {
    await savePlantState(state);
  }
}
