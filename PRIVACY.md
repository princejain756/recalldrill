# Privacy Policy for RecallDrill

Effective Date: November 26, 2026

RecallDrill is an Atlassian Forge app operated by Prince Jain (`mail@prince.sh`) for deterministic lot traceability and mock-recall mass-balance verification inside Jira.

## Data Processing and Storage
- **Runs on Atlassian**: RecallDrill declares zero external fetch egress permissions in its Forge manifest (`manifest.yml`). All computation runs inside Atlassian Forge compute and Forge Key-Value Store (`storage:app`).
- **Operational Data Only**: RecallDrill stores manufacturing lot identifiers, batch genealogy edges, warehouse movement records, quarantine hold statuses, closure deviations, and SHA-256 tamper-evident audit hashes inside your Atlassian Cloud site's Forge storage partition.
- **No External Personal Data Storage**: RecallDrill does not copy, transmit, or store personal data or Atlassian Account IDs on external servers.

## Data Retention and Removal
- Stored manufacturing and recall drill records remain inside your Jira Cloud site's Atlassian Forge storage until overwritten (for example, by seeding or importing new data) or until RecallDrill is uninstalled from your Atlassian site, which removes the app's tenant storage per Atlassian Forge lifecycle controls.

## Support and Privacy Inquiries
- Contact: `mail@prince.sh`
