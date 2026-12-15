# Carto Platform Architecture, Brand Identity & Multi-Phase Scale Roadmap

## 1. Completed 4-Phase Architecture (Enterprise Modular Platform)

Carto is an npm-workspaces TypeScript monorepo (`packages/shared`, `apps/server`, `apps/customer`, `apps/delivery`, `apps/merchant`, `apps/admin`) with a unified visual brand identity (**Midnight Navy `#111834` + Royal Purple `#7C3AED`** + GPS Pin & Fast Cart logo):

```
+-----------------------------------------------------------------------------+
|                        4 Installable Client PWAs                            |
|  Customer (/)  |  Delivery (/delivery/)  |  Merchant (/merchant/)  | Admin (/admin/) |
+----------------+-------------------------+-------------------------+--------+
                 | REST + JWT (Rate-Limited) | Socket.IO (Polling -> WS Upgrade)
                 v                           v
+-----------------------------------------------------------------------------+
|                       @carto/server (Express + Socket.IO)                   |
|  [auth] [catalog] [preferences] [promos] [geo+geocode+spatialCell]          |
|  [zones+surge] [wallet+loyalty+payouts] [notifications] [merchant]          |
|  [orders+chat+reviews] [ai (Local / Gemini / OpenAI)] [admin+analytics]     |
|                                  |                                          |
|              Typed EventBus (Redis/Kafka External Pub/Sub Ready)            |
|                                  |                                          |
|   Phase 1-4 SQLite (node:sqlite WAL) <---> Phase 2+ PostGIS (infra/postgres)|
+-----------------------------------------------------------------------------+
```

## 2. Multi-Phase Expansion Summary

### Phase 1: Core AI Ordering & Live GPS Dispatch
- AI assistant (`LocalSmartAIProvider`, optional Gemini/OpenAI) + preference learning signals.
- Haversine proximity-first driver dispatch (`scoreDriverCandidate`), live GPS streaming prioritization (`gps_source = 'live'`), auto-cascade on decline, 3-way REST + Socket.IO rooms, and Admin full CRUD.

### Phase 2: Scale Infrastructure, Spatial Indexing & Zone Surge Pricing
- Spatial grid cell indexing helpers (`encodeSpatialCell`, `getNeighborSpatialCells`) in `packages/shared/src/geo.ts`.
- **Delivery Zones & Surge Pricing**: `delivery_zones` table & `ZonesService` auto-detect store zone and apply dynamic `surgeMultiplier` during peak demand.
- **Enterprise Horizontal Scale Blueprints**:
  - `infra/postgres/schema.sql`: PostgreSQL 16 + PostGIS `GEOGRAPHY(POINT, 4326)` + GIST spatial R-tree indexes.
  - `docker-compose.scale.yml`: Production multi-container stack (`postgres/postgis`, `redis`, `carto-server`).
  - `apps/server/src/core/rateLimit.ts`: Sliding-window API protection.
  - `mobile/`: Capacitor Android/iOS native wrapper blueprint + `scripts/prepare-mobile.mjs`.

### Phase 3: Fintech Wallet, Loyalty Rewards, Driver Payouts & Notifications
- **Carto Wallet & Loyalty**: Wallet top-ups, wallet order payments, automatic refunds on order cancellation, loyalty points awarded on delivery, and instant point redemption (`100 pts = 25 EGP`).
- **Tipping & Scheduling**: 100% pass-through driver tipping and `scheduledFor` advance order scheduling.
- **Driver Cashout**: Drivers request payouts (`InstaPay`, `Vodafone Cash`, `Bank`) from available balance; Admins approve/settle payouts in real time.
- **Notification Center**: Persistent notification bell + live Socket.IO `notification:new` delivery.

### Phase 4: Dedicated Merchant Partner Portal & Executive Analytics
- **Carto Partner (`/merchant/`, `@carto/merchant`)**: Dedicated Kitchen Queue & Menu portal (`merchant@carto.app` / `carto123`) with Store Open/Closed toggle, live incoming order alerts, 1-click **"Start Preparing"** kitchen transition, menu availability toggling, and quick item creation.
- **Executive Analytics (`/api/admin/analytics`)**: Revenue by store & category, payment method breakdown (`cash` / `card` / `wallet`), top-selling items, driver leaderboard, and wallet circulation metrics.
