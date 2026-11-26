# RecallDrill: Lot Genealogy & Mass-Balance Engine for Jira

Built for **Codegeist 2026** (`Apps for Specialized Industries`) by Prince Jain.

![RecallDrill Hero Banner](assets/recalldrill-cover-16x9.png)

Pharmaceutical manufacturers run periodic mock recalls under **FDA 21 CFR § 211.150(b)**, **21 CFR § 211.196**, **21 CFR § 211.188**, **21 CFR Part 7**, and **EU GMP Chapter 8** to prove they can trace a defective lot across every downstream batch and shipment and reconcile total mass balance (`produced = consumed + shipped + on_hand + quarantined + destroyed + sampled + variance`) within hours. Most plants still do this manually across spreadsheets, emails, and siloed ERP exports, missing rework cycles and depot discrepancies.

RecallDrill runs a deterministic, zero-external-egress (**Runs on Atlassian**) traceability and mass-balance engine natively inside Jira, exposing the exact same six verified functions across the Jira Custom UI, an **Atlassian Forge MCP Server (`rovo:mcp`)**, a **Rovo Assignable Agent (`rovo:agent` + `rovo:skill`)**, and **Teamwork Graph Curated Queries**.

![RecallDrill Inside Jira Cloud](assets/recalldrill-jira-console.png)

## 60-Second Judge Walkthrough (No Setup Needed)
RecallDrill boots cleanly on any fresh Jira Cloud site by auto-seeding a synthetic solid-dose GMP facility (`40` raw lots, `110+` intermediates and finished batches, `790+` inventory movements, `2` `REWORK` cycles, and an exact `16,800 tablets unaccounted at Depot B` shortfall on flagship Lot `RM-2291`):

1. **Genealogy (`< 1 ms` trace)**: View the cycle-safe directed graph highlighting `FG-2291-B1` (`-16,800 @ Depot B`) in crimson and `REWORK` feedback loops in purple dashed arcs, or click **Switch Random Plant** to stress-test fresh random seeds live.
2. **Mass Balance (`96.22% -> 100%`)**: Open **Mass Balance** and click **Record Quarantine Scan** beside Depot B to reconcile the missing `16,800` tablets idempotently via `clientRequestId` (click twice to see deduplicated retry protection).
3. **3-Lot Root Cause**: Open **Root Cause** and intersect three complaint batches (`FG-2291-B1, FG-2291-B4, FG-2291-B5`) to rank `RM-2291` at `#1` (`100%` ancestor coverage).
4. **Closure Guard & Live Jira Fan-Out**: Open **Closure Guard**, click **Create Jira Hold Tasks** to fan out real Jira `Task` issues (`KAN-2`, `KAN-3`, ...), and click **Test Prompt-Injection Attack** to observe `SECURITY_GUARD_REFUSED` logged to the SHA-256 audit chain.
5. **Teamwork Graph & MCP**: Open **Teamwork & MCP** to inspect the resolved `spaceAri`, linked Jira issues, and remote MCP server endpoint.
6. **Evidence Pack**: Click **Generate Evidence Pack** to inspect and download the `.md` GMP dossier with regulatory citations and SHA-256 chain head.

## What Makes It Different
- **Pure Deterministic Core (`src/engine/`)**: Zero LLM math. Uses scaled integer unit conversions, cycle-safe forward traversal across `CONSUME`, `BLEND`, `SPLIT`, `REPACK`, and `REWORK` loops, multi-complaint backward ancestor intersection, and a strict closure state machine.
- **Sharded Forge KVS (`src/forge/storageCodec.ts`)**: Splits facility state across `recalldrill:v2:meta`, `lots`, `edges`, and 300-record `movements:N` shards so every key stays well under Forge KVS's 240 KiB per-key limit.
- **Hard Security & State Guards**: Untrusted supplier notes and movement comments are wrapped as `untrustedDataOnly: true` payloads; prompt-injection strings are blocked and logged as `SECURITY_GUARD_REFUSED`. A recall cannot transition to `CLOSED` while balance is under threshold (`99.5%`) or hold tasks remain `OPEN` without a named QA Lead's signed deviation.
- **Zero External Egress (`Runs on Atlassian`)**: Zero `external.fetch` permissions in `manifest.yml`. Everything runs inside Atlassian Forge storage, queues, triggers, Rovo, and Teamwork Graph.

## Architecture
- `src/engine/`: Zero-dependency pure TypeScript domain core (`types.ts`, `units.ts`, `graph.ts`, `massBalance.ts`, `stateMachine.ts`, `seedPlant.ts`, `csvImport.ts`, `evidencePack.ts`, `service.ts`).
- `src/forge/`: Forge adapters (`storage.ts`, `storageCodec.ts`, `teamworkGraph.ts`, `actions.ts`, `triggers.ts`, `resolvers.ts`, `index.ts`).
- `static/console/`: Alabaster React + Vite Custom UI serving `jira:globalPage`, `jira:issuePanel`, and `jira:adminPage`.
- `skills/recall-triage/`: Forge `rovo:skill` instructions and GMP reference guide.
- `agent-skills/recalldrill-mcp/`: Open-source `SKILL.md` for third-party MCP clients (`https://mcp.atlassian.com/forge/55fa9b8e-ad1f-4f53-af12-8f885126efd3`).

## Local Development & Verification
```bash
npm install
npm test          # 10 test suites including 50-seed randomized plant fuzz checks and KVS sharding
npx tsc --noEmit  # Strict TypeScript check
npm run build:ui  # Production Vite build into static/console/dist
forge lint        # Validate Forge manifest & modules (Node 22.23.4+ / 24.x / 26.12+)
```

## Deploy & Live Endpoints
- **Devpost Submission (`Apps for Specialized Industries` + `Best app with Atlassian MCP`)**: `https://devpost.com/software/recalldrill`
- **Public Demo Video (YouTube)**: `https://www.youtube.com/watch?v=-ed2PWCrPT0`
- **Judge Shareable Installation Link (Jira Cloud)**: [Install RecallDrill on Any Atlassian Site](https://developer.atlassian.com/console/install/55fa9b8e-ad1f-4f53-af12-8f885126efd3?signature=AYABeC%2BfJF8%2Bhg9%2Fn0lBW9FwsXQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB9RDq0iybnjBCqcvLHQ847wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDFFUs%2FyIg9Nzpqst%2FQIBEIA75XtcWJ%2BpJZ8DufTNrB3spkA0R6v29%2FRVRvXcWt3KoWY3zlOooc7kTAg9pdWilYL00Hh88hSv1C00blAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEiiP04dzEFCA4Rpps9n9eCAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMrxZalkTktUKKCBErAgEQgDuLL3WQKw10xpWmH3Gb00chbdtGi5WjhLevt4J5ExvN3IqIRya9wrLqPWDLbFeeuYwD%2BmwxQ9du7hgSugAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaNPU5giyzq5tErtRrsfBhkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy7VgYsziM10ujQd0wCARCAOxCAVWS1DDH7vTrzNB03OVrtDahuu6TEZytFZXMzfaNHBhykqF9MrAs67YTX8gpkGLzsiBynUeWkd03cAgAAAAAMAAAQAAAAAAAAAAAAAAAAAMea8kB%2BOF62isJKG%2B1HbQX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLt6aCrSWFE4qcYa3o68qV2Eoh4r%2B5N2RkFHFmumDE91cZPsz29VHHQsQp8IeZn4fGFOAgxC6F%2BLE1fAD158htbAZk%3D&product=jira)
- **Public Repository**: `https://github.com/princejain756/recalldrill`
- **Forge App ID**: `ari:cloud:ecosystem::app/55fa9b8e-ad1f-4f53-af12-8f885126efd3` (`Runs on Atlassian` eligible on `development` and `production` `v2.2.0`)
- **Reference Jira Cloud Site**: `https://recalldrill-prince26.atlassian.net` (`RecallDrill Mock Recall Console` global page + `RecallDrill Mass Balance & Guard` issue panel on `KAN-1`)
- **Remote MCP Server (`rovo:mcp`)**: `https://mcp.atlassian.com/forge/55fa9b8e-ad1f-4f53-af12-8f885126efd3`
- **Privacy Policy**: `https://github.com/princejain756/recalldrill/blob/main/PRIVACY.md`

Licensed under the **Apache License 2.0** (`LICENSE`).
