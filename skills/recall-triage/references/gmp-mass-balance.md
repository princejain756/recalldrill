# GMP Mock Recall & Mass-Balance Reference

## Regulatory Anchors
- **FDA 21 CFR § 211.150(b)**: Written distribution procedures must allow rapid determination of each lot's distribution so recalls execute promptly.
- **FDA 21 CFR § 211.196**: Distribution records must identify product name, strength, consignee, shipment date, quantity, and lot/control number.
- **FDA 21 CFR § 211.188**: Batch production and control records must document yields, scrap, samples, and rework transfers.
- **FDA 21 CFR Part 7**: Voluntary recall classification (Class I, II, III), recall strategy, and effectiveness checks.
- **EU GMP Chapter 8**: Periodic mock recalls evaluating distribution record retrieval and formal reconciliation of delivered vs recovered quantities.

## Reconciliation Formula
`produced = consumed + shipped + on_hand + quarantined + destroyed + sampled + variance`

- **Pass Gate**: Default closure threshold is `99.5%` accounted across scoped lots AND zero `OPEN` quarantine hold tasks (unless a named QA Lead records a signed deviation reason).
- **Rework Cycles**: When `REWORK` edges re-enter an intermediate blend, trace traversal marks cycles explicitly so contaminated units are never double-counted or missed.
