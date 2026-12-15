# Carto System Architecture, 3-Way Communication & Phase 2 Scaling

## 1. Architecture Overview (Modular Monolith)

Carto is structured as an npm-workspaces monorepo (`packages/shared`, `apps/server`, `apps/customer`, `apps/delivery`, `apps/admin`). Inside `apps/server`, business domains are isolated into modules communicating via typed services and an internal `EventBus`:

```
+-------------------------------------------------------------------+
|                        Clients (PWAs)                             |
|  Customer (:5173)   |   Delivery (:5174)   |   Admin (:5175)      |
+-----------+-------------------+---------------------+-------------+
            | REST + JWT        | Socket.IO (Realtime)|
            v                   v                     v
+-------------------------------------------------------------------+
|                   @carto/server (:4000)                           |
|  [auth] [catalog] [preferences] [promos] [geo+geocode]            |
|  [orders+chat+reviews] [ai] [admin]                               |
|                         |                                         |
|                 Typed EventBus                                    |
|   (order:created, order:assigned, order:updated, order:message,   |
|    driver:location, driver:status, preferences:updated)           |
|                         |                                         |
|         SQLite Persistence (node:sqlite WAL mode)                 |
+-------------------------------------------------------------------+
```

## 2. How Server, Customer App & Delivery App Communicate (3-Way Protocol)

Communication combines **REST + JWT** (for reliable state-changing actions) with **WebSockets via Socket.IO Rooms** (for sub-second live updates):

1. **Authentication & Room Registration**:
   - Customer signs in via `POST /api/auth/login` -> receives JWT -> connects to Socket.IO and emits `join:customer(userId)`.
   - Driver signs in -> receives JWT -> emits `join:driver(driverId)`.
   - Admin emits `join:admin`.

2. **Precision Address & Order Creation (Customer -> Server -> Driver + Admin)**:
   - Customer searches address (`GET /api/geo/search`) or drags map pin (`GET /api/geo/reverse`) + enters building/floor/apartment/landmark + applies promo (`POST /api/promos/validate`).
   - Customer submits `POST /api/orders` -> Server validates items/promo, runs `scoreDriverCandidate`, picks the nearest driver, saves to SQLite, and emits `order:created` + `order:assigned` on the `EventBus`.
   - Socket.IO immediately pushes `order:assigned` to `driver:<driverId>`, `order:created` to `customer:<customerId>` and `admin`.

3. **Accept / Decline Cascade (Driver -> Server -> Next Driver + Customer + Admin)**:
   - Driver responds via `POST /api/orders/:id/respond`.
   - If **declined**, Server records rejection, excludes that driver, picks the next nearest candidate, and pushes `order:assigned` to the new driver + `order:unassigned` to the old driver.
   - If **accepted**, Server emits `order:updated` to Customer, Driver, and Admin.

4. **Live GPS Telemetry (Driver -> Server -> Customer + Admin)**:
   - Driver streams GPS updates via `PUT /api/drivers/me/location` (from real `navigator.geolocation.watchPosition`, map click, or Auto-Drive simulator).
   - Server persists coordinates and broadcasts `driver:location` to `admin` and `driver:location:<driverId>` to the tracking Customer map.

5. **In-Order Real-Time Chat (Customer <-> Server <-> Driver)**:
   - Either party sends `POST /api/orders/:id/messages`.
   - Server persists message in `order_messages` and emits `order:message` to `order:<orderId>`, `customer:<customerId>`, `driver:<driverId>`, and `admin`.

6. **Completion & Post-Delivery Ratings**:
   - Driver advances status (`preparing` -> `picked_up` -> `on_the_way` -> `delivered`) via `PATCH /api/orders/:id/status`.
   - Upon `delivered`, Server frees the driver, adds earnings/trips, and enables Customer 5-star review (`POST /api/orders/:id/review`) which updates Store and Driver ratings.

## 3. Nearest-Driver GPS Dispatch Algorithm

Implemented in `packages/shared/src/geo.ts` (`scoreDriverCandidate`):
- Filters online & available drivers excluding `rejectedDriverIds`.
- Computes `distanceToStoreKm` and `totalTripKm` via Haversine formula.
- Applies vehicle suitability penalties (e.g. heavy >5kg or >6km trips penalize bicycles, motorcycles get slight urban priority).
- Ranks candidates by `distanceToStoreKm * 0.65 + totalTripKm * 0.25 - rating * 0.35 + vehiclePenalty` (lower score wins).

## 4. Phase 2 Horizontal Scaling Path

| Layer | Phase 1 (Current) | Phase 2 (Scale-Up) |
|---|---|---|
| **Database** | Built-in `node:sqlite` + safe schema migrations | **PostgreSQL + PostGIS** for spatial R-tree geo queries |
| **Event Bus** | In-process `EventBus` | **Redis Pub/Sub** or **Kafka** |
| **WebSockets** | Single-node Socket.IO | `@socket.io/redis-adapter` behind load balancer |
| **Mobile Apps** | Responsive PWAs | **Capacitor** or **React Native** sharing `@carto/shared` |
