infographic hierarchy-tree-curved-line-compact-card
data
  title Cloud Platform & Product Engineering Organization
  desc Reporting lines and ownership domains across three autonomous engineering groups
  root
    label VP of Engineering
    desc Architecture strategy, reliability budgets, and hiring bar
    children
      - label Core Platform Group
        desc Runtime infrastructure, CI/CD pipelines, and observability
        children
          - label Compute & Networking Squad
            desc Kubernetes clusters, ingress TLS, and zero-trust mesh
          - label Developer Experience Squad
            desc Build cache, preview environments, and release CLI
      - label Application Product Group
        desc Customer workflows, billing engine, and public APIs
        children
          - label Workflow Automation Squad
            desc Rule evaluation engine and webhook delivery guarantees
          - label Billing & Usage Squad
            desc Metering ingestion, invoicing, and ledger reconciliation
      - label Data & Trust Group
        desc Analytics warehouse, security posture, and compliance controls
        children
          - label Security Engineering Squad
            desc Supply-chain scanning, CSP hardening, and key rotation
          - label Data Platform Squad
            desc Batch ETL pipelines and executive reporting marts
