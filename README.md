# XYZ Fulfillment Hub — Internal Ops Control Center

An operational dashboard built to solve day-to-day warehouse bottlenecks at XYZ: SLA slip-ups, wrong items getting packed, inventory stockouts between hubs, and misplaced boxes waiting for couriers.

---

## Real Problems This Solves on the Floor

* **No More Missed Same-Day SLAs:** Same-Day and High-Priority orders automatically move to the top of every queue so packers grab urgent orders first without second-guessing priority.
* **Fewer Packing Errors:** Warehouse staff go through a simple, required checkbox step to confirm the SKU and variant before any box can be moved to staging.
* **Easy Inventory Transfers:** If the Main Warehouse runs low on stock, office managers can push stock from the Secondary Hub over with a single click.
* **Clear Staging & Courier Pickups:** Once an order is picked, it gets assigned a specific staging bin (like `BIN-A1`). When the driver arrives, staff mark it shipped with one click.
* **No Lost Notes on Damaged Goods:** When items are damaged or missing, floor staff flag the order right away. It immediately pops up on the manager's office view so they can either restock or cancel it.

---

## Tech Stack

* **Frontend:** Next.js 16 (App Router), React 19, TypeScript
* **Backend & Database:** Supabase (PostgreSQL)
* **Realtime Updates:** Automatic 5-second polling loop to keep floor staff and office managers on the same page without refreshing.

---

## Database Setup Overview

The system runs on three main tables in Supabase:
* `orders` — Holds customer details, SLA priority (`SAME_DAY`, `HIGH`, `STANDARD`), order status, staging bin numbers, and assigned couriers.
* `inventory` — Tracks SKU quantities across both Main and Secondary warehouse locations.
* `products` — Stores core product metadata and variants.

---

## Running It Locally

### 1. Set up Environment Variables
Create a `.env.local` file in the project root:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url_here
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key_here