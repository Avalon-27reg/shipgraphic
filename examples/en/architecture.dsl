infographic relation-dagre-flow-lr-compact-card
data
  title Event-Driven Order Processing Architecture
  desc Decoupled ingestion, validation, ledger settlement, and notification flow
  nodes
    - id gateway
      label API Gateway
      desc TLS termination, rate limiting, and request schema check
    - id queue
      label Event Stream
      desc Partitioned durable log ordered by tenant account key
    - id billing
      label Ledger Worker
      desc Idempotent reservation and double-entry balance commit
    - id warehouse
      label Fulfillment Service
      desc Inventory allocation and carrier label dispatch
    - id audit
      label Audit Store
      desc Append-only compliance log and real-time metrics sink
  relations
    - from gateway
      to queue
      label validated event
    - from queue
      to billing
      label reserve funds
    - from queue
      to audit
      label raw envelope
    - from billing
      to warehouse
      label payment settled
    - from warehouse
      to audit
      label shipment state
