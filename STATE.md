# RecallDrill State (Codegeist 2026)

## Locked Decisions
- Target: Codegeist 2026 (`Apps for Specialized Industries`) plus all 4 bonus modules (`rovo:mcp`, Teamwork Graph Curated Queries, Marketplace prep, `rovo:agent` + `rovo:skill`).
- Zero external egress (`Runs on Atlassian`); zero LLM math.
- Pure TypeScript core (`src/engine/`) shared identically by Jira UI, Rovo MCP, and Rovo Agent.
- Sharded Forge KVS (`recalldrill:v2:meta`, `lots`, `edges`, `movements:N`) to stay well under the 240 KiB per-key limit.

## Live Forge Deployment & Verification
- App ID: `ari:cloud:ecosystem::app/55fa9b8e-ad1f-4f53-af12-8f885126efd3` (Developer Space: `Prince Jain Lab`)
- Environments: `development` v2.1.0 and `production` v2.1.0 deployed, both eligible for `Runs on Atlassian`.
- Jira Cloud Site: `https://recalldrill-prince26.atlassian.net` (Kanban project `KAN`, work item `KAN-1`).
- Remote MCP Endpoint: `https://mcp.atlassian.com/forge/55fa9b8e-ad1f-4f53-af12-8f885126efd3`
- Live Browser QA (`RecallDrill Mock Recall Console` + `KAN-1` `RecallDrill Mass Balance & Guard`): verified `0.28 ms` trace on `RM-2291`, `2` `REWORK` cycles, `16,800 tablets unaccounted at Depot B` (`96.22%`), `SECURITY_GUARD_REFUSED` prompt-injection block, 3-lot backward root-cause rank `#1`, and `21 CFR` / `EU GMP Ch. 8` evidence pack.

## Remaining Milestones
1. Host a public Privacy Policy URL (e.g. `recalldrill.prince.sh/privacy`), enable Distribution `Sharing with anyone` in Developer Console (`55fa9b8e-ad1f-4f53-af12-8f885126efd3/manage/distribution`) with vendor `Prince Jain` and contact `mail@prince.sh`, and toggle external MCP access in `admin.atlassian.com` Connected apps (requires step-up verification).
2. Publish public Apache-2.0 GitHub repository, submit Atlassian Marketplace listing (target before Dec 10, 2026), and record `<= 5 min` YouTube demo before Dec 22, 2026.
