import api, { route } from "@forge/api";

export interface ContextItem {
  id: string;
  key?: string;
  title: string;
  status: string;
  url?: string;
}

export interface TeamworkContextResult {
  source: "TEAMWORK_GRAPH" | "JIRA_JQL_FALLBACK";
  summary: string;
  items: ContextItem[];
  teams: string[];
}

const TWG_SPACE_WORK_ITEMS_QUERY = `
  query RecallDrillSpaceContext($spaceAri: ID!) {
    jiraSpaceWorkItems(spaceAri: $spaceAri, first: 20) {
      edges {
        node {
          ... on JiraWorkItem {
            id
            key
            title
            status {
              name
            }
          }
        }
      }
    }
    atlassianTeamsBySpace(spaceAri: $spaceAri, first: 10) {
      edges {
        node {
          ... on AtlassianTeam {
            id
            displayName
          }
        }
      }
    }
  }
`;

/**
 * Queries Atlassian Teamwork Graph Curated Queries (`jiraSpaceWorkItems` and
 * `atlassianTeamsBySpace`) via `api.asUser().requestTeamworkGraph(...)` to
 * surface owning teams and work items tied to affected lots, with graceful JQL fallback
 * when Teamwork Graph preview scopes are disabled or unavailable on a sandbox tenant.
 */
export async function fetchLotContextFromTeamworkGraph(
  lotIds: string[],
  projectId?: string,
  cloudId?: string,
): Promise<TeamworkContextResult> {
  const safeLots = lotIds.slice(0, 8);

  if (cloudId && projectId) {
    try {
      const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
      const res = await api.asUser().requestTeamworkGraph(TWG_SPACE_WORK_ITEMS_QUERY, { spaceAri });
      if (res.ok) {
        const json = (await res.json()) as any;
        const rawItems: any[] = json?.data?.jiraSpaceWorkItems?.edges ?? [];
        const rawTeams: any[] = json?.data?.atlassianTeamsBySpace?.edges ?? [];
        const teams = rawTeams
          .map((e) => e?.node?.displayName)
          .filter((name): name is string => typeof name === "string");

        const items: ContextItem[] = rawItems
          .map((e) => e?.node)
          .filter(Boolean)
          .map((n) => ({
            id: String(n.id ?? ""),
            key: n.key ? String(n.key) : undefined,
            title: String(n.title ?? "Untitled work item"),
            status: String(n.status?.name ?? "Unknown"),
          }));

        if (items.length > 0 || teams.length > 0) {
          return {
            source: "TEAMWORK_GRAPH",
            summary: `Teamwork Graph curated traversal returned ${items.length} work items and ${teams.length} owning teams.`,
            items,
            teams,
          };
        }
      }
    } catch {
      // Fall through cleanly to JQL fallback on tenants without TWG preview enabled.
    }
  }

  try {
    const lotClause = safeLots.map((id) => `text ~ "${id.replace(/"/g, "")}"`).join(" OR ");
    const jql = lotClause ? `(${lotClause}) ORDER BY updated DESC` : "ORDER BY updated DESC";
    const resp = await api
      .asApp()
      .requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=15&fields=summary,status`);
    if (resp.ok) {
      const body = (await resp.json()) as any;
      const issues: any[] = body?.issues ?? [];
      return {
        source: "JIRA_JQL_FALLBACK",
        summary: `JQL context lookup matched ${issues.length} Jira work items referencing scoped lots.`,
        items: issues.map((issue) => ({
          id: String(issue.id),
          key: String(issue.key),
          title: String(issue.fields?.summary ?? "Jira issue"),
          status: String(issue.fields?.status?.name ?? "Open"),
        })),
        teams: [],
      };
    }
  } catch {
    // Graceful empty return on sites with zero Jira projects or limited permissions.
  }

  return {
    source: "JIRA_JQL_FALLBACK",
    summary: "No Jira issues matched yet; seed or open a recall to create linked containment work items.",
    items: [],
    teams: [],
  };
}
