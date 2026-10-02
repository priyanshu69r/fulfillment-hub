# XYZ Fulfillment Hub — Assessment Walkthrough

## What this solves

XYZ was relying on spreadsheets and shared folders, which made order status, same-day priorities, stock discrepancies, packing mistakes, misplaced staged boxes, and informal exceptions easy to miss.

This prototype focuses on the highest-risk handoffs:

- **Office view:** a prioritized order board, multi-location stock visibility, low-stock warnings, courier assignment, and an exception queue.
- **Warehouse view:** a simple, large-touch-target queue designed for an experienced team that is not highly technical.
- **Guarded staging:** a worker must confirm the SKU/variant and that the shipping label is attached before assigning a bin and courier.
- **Courier handover:** staged orders can be marked shipped; shipped orders cannot be picked again.
- **Exception register:** missing stock, wrong variants, damaged items, missed pickups, and other problems receive a note and a clear resolution path.

## Requirement cross-check

| Requirement | Implementation | Status |
| --- | --- | --- |
| Role-based views | Separate Office Management and Warehouse Pick/Pack/Stage views | Complete |
| SLA & order sorting | `SAME_DAY` orders sort ahead of `HIGH` and `STANDARD` orders | Complete |
| Multi-warehouse stock | Main/Secondary quantities and one-click five-unit transfers | Complete |
| Pick/pack error prevention | SKU/variant checkbox plus required shipping-label confirmation | Complete |
| Staging & courier tracking | Courier selection, staging-bin assignment, and handover-to-shipped action | Complete |
| Issue escalation & resolution | Typed exception notes, manager queue, resolve/cancel actions | Complete |
| Real-time sync | Supabase Realtime subscriptions for orders/inventory plus a 30-second polling fallback and visible sync state | Complete |

## Five-minute demo script

1. Start in **Office View** and point out the fulfillment pipeline, pending orders, same-day SLA count, flagged issues, and low main-hub stock.
2. Open the inventory table and transfer five units from the secondary warehouse to the main hub. Explain that this mirrors the real stock movement required before picking.
3. Show the prioritized order board and the courier/bin columns.
4. Switch to **Warehouse View** and open a processing order.
5. Check the SKU/variant and shipping-label confirmations, choose a courier, enter a staging bin, and confirm staging.
6. Click **Courier Handover (Ship)**. Show that the shipped order now reads **Completed**, not “Pick & Pack.”
7. Open another order, choose an exception type, add a note, and log it. Return to Office View to show the manager queue, then mark it resolved.
8. Explain that the page uses Supabase for the operational tables and seeds missing demo rows up to ten per table so the evaluator can exercise the workflow immediately.

## Data and technical notes

- Orders and inventory are read from Supabase and mutations are written back to Supabase.
- Supabase Realtime listens for order and inventory changes across workstations; a 30-second polling fallback keeps the demo resilient if Realtime is unavailable. The header shows the current sync state and last successful refresh.
- The page ensures the demo has up to ten rows in each operational table, then shuffles the visible records on load.
- Exception notes are retained in browser storage because the supplied database schema does not include an exceptions table; the order's `FLAGGED` status remains in Supabase.
- No real store, courier, payment, or shipping APIs are assumed, in line with the assignment brief.

## AI usage note

AI assistance was used for code exploration, implementation suggestions, accessibility checks, and validation. Human decisions included keeping the scope focused on the most failure-prone fulfillment handoffs, requiring both SKU and label verification before staging, and rejecting a generic action for already-shipped orders. The final interaction flow and assessment priorities were reviewed against the supplied brief rather than accepting every suggested enterprise feature.
