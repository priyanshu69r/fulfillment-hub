# 📦 XYZ Fulfillment & Supply Chain Analytics Platform

**Live Interactive Application:** [https://fulfillment-hub-nine.vercel.app](https://fulfillment-hub-nine.vercel.app)

An end-to-end **Order Operations, Inventory Control, and Supply Chain Business Intelligence** platform built with **Next.js, TypeScript, and PostgreSQL (Supabase)**. Originally designed as a real-time warehouse operations system, it has been extended into an analytical data warehouse tracking event-level fulfillment timestamps, carrier unit economics, SLA compliance, and inventory burn rates.

---

## 🏗️ Data Engineering & Warehouse Architecture

To support funnel and bottleneck diagnostics without overwriting historical state, the PostgreSQL schema captures stage-level timestamps and audit logs:

* **`orders` (Fact & Operational Table):** Captures `created_at`, `picked_at`, `staged_at`, and `shipped_at` timestamps alongside `order_value`, `shipping_cost`, and `sla_target_minutes`.
* **`inventory` (Stock & Forecasting Table):** Tracks multi-location stock (`main_warehouse_qty`, `secondary_warehouse_qty`), `unit_cost`, `reorder_point`, and `daily_burn_rate`.
* **`fulfillment_events` (Audit Log Fact Table):** Appends immutable state transitions (`previous_status` $\rightarrow$ `new_status`) tagged by operator role (`OFFICE` vs. `WAREHOUSE`).

---

## 📊 Key Analytical Modules & SQL Logic

All analytical queries are documented in [`sql/analytics_queries.sql`](./sql/analytics_queries.sql) using **CTEs**, **Window Functions (`RANK`)**, and **Percentile Aggregations (`PERCENTILE_CONT`)**:

1. **SLA Compliance & Cycle-Time Decomposition:** Measures dock-to-ship duration across three operational stages (**Order $\rightarrow$ Pick**, **Pick $\rightarrow$ Stage**, and **Stage $\rightarrow$ Courier Handover**) against SLA targets (`120m` Same-Day, `240m` High, `1440m` Standard).
2. **Carrier SLA & Unit Economics Matrix:** Evaluates `SameDay Flash`, `Express Courier`, and `Standard Ground` across order volume, average freight cost, net contribution margin, and on-time delivery rate.
3. **Inventory Days of Supply (DOS) Forecasting:** Computes `main_warehouse_qty / daily_burn_rate` to trigger proactive inter-warehouse stock transfers before 72-hour stockout thresholds.
4. **Exception & Shrinkage Tracking:** Quantifies revenue at risk (`FLAGGED` damaged/missing inventory) and provides one-click manager resolution workflows.

---

## 🔍 Key Insights Uncovered (30-Day / 200-Order Dataset)

* **Stage 3 Handover Bottleneck:** While warehouse picking (`Stage 1`) and packing (`Stage 2`) remain consistent across priority tiers, **`SameDay Flash`** shipments experience a ~28% SLA breach rate driven by **Stage 3 courier handover dwell times** exceeding 65 minutes during peak afternoon windows.
* **Margin vs. Speed Trade-off:** `SameDay Flash` carries the highest average freight cost (`~$13.25/order`), compressing net fulfillment margin compared to `Express Courier` (`~$9.00/order`), which maintains >90% SLA compliance within its 4-hour window.
* **Proactive Stock Rebalancing:** Monitoring `Days of Supply (DOS)` prevents stockouts on high-velocity SKUs (`SKU-1004` at `14.0 units/day` burn rate) by triggering 5-unit transfers from the Secondary Hub prior to hitting reorder points.

---

## 🛠️ Tech Stack

* **Database & Data Modeling:** PostgreSQL (Supabase), SQL (CTEs, Window Functions, Custom ENUMs)
* **Frontend & Visualization:** Next.js (App Router), React, TypeScript
* **Deployment:** Vercel CI/CD