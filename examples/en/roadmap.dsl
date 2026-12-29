infographic sequence-roadmap-vertical-simple
data
  title Zero-Downtime Platform Migration Roadmap
  desc Phased rollout from legacy single-region database to active-active cluster
  items
    - label Phase 1 - Schema & Contract Audit
      desc Inventory foreign keys, remove cross-tenant joins, and freeze legacy DDL
    - label Phase 2 - Dual-Write Shadow Pipeline
      desc Replicate mutations to target cluster asynchronously and diff row checksums
    - label Phase 3 - Read Traffic Canary (10% -> 100%)
      desc Shift read replicas by tenant bucket with automated latency circuit breakers
    - label Phase 4 - Primary Write Cutover
      desc Flip authoritative write coordinator under a 90-second maintenance window
    - label Phase 5 - Legacy Decommission & Archive
      desc Retain cold snapshot for 30 days and tear down deprecated compute nodes
