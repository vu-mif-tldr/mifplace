# Architecture

> [!TODO]
> Context and containers (C4), the path of a pixel from the click to every screen, the event log and the snapshot, live updates over the WebSocket and the polling fallback, the data model, the deployment, the decisions (ADRs).

## Placing a pixel

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant D as SQLite
    participant O as Other browsers
    B->>S: POST /api/pixels
    S->>S: cooldown, rate limit, locked areas
    S->>D: append to the event log
    S-->>B: 201 placed, next allowed at
    S--)O: WebSocket batch (every 100 ms)
```
