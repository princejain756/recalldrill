# RecallDrill State (Codegeist 2026)

## Locked Decisions
- Target: **Codegeist 2026** (`Apps for Specialized Industries`) + all 4 bonus modules (`rovo:mcp`, Teamwork Graph Curated Queries, Marketplace prep, `rovo:agent` + `rovo:skill`).
- Zero external egress (`Runs on Atlassian`); zero LLM math.
- Pure TypeScript deterministic core (`src/engine/`) shared identically by Jira UI, Rovo MCP, and Rovo Agent.
- Flagship demo drill (`seed=2291`, Lot `RM-2291`): 40 raw lots, 113+ batches/intermediates, 500+ movements, 2+ `REWORK` cycles, exact `16,800 tablets` Depot B shortfall, and SHA-256 audit chain + prompt-injection guard.

## Verified Status
- `npm test`: 8/8 suites passing (including 50-seed randomized plant fuzz test).
- `npx tsc --noEmit`: 0 errors.
- `npm run build:ui`: Vite bundle built into `static/console/dist/`.
- `@forge/manifest` `FullValidationProcessor`: 0 errors, 0 warnings.

## Remaining (Prince Auth Required)
1. `forge login` (Atlassian Developer Cloud API token) on Mac mini (`Node 26.13.1`) or Node `24.x`+ on MBP.
2. `forge register` -> `forge deploy` -> `forge install` onto free Atlassian Developer site.
3. Submit Atlassian Marketplace listing before **Dec 10, 2026** and cut `<= 5 min` YouTube demo via `/personalyoutube` before **Dec 22, 2026**.
