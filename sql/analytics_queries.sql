-- 1. SLA Compliance & Median Cycle Time by Priority Tier (Window Functions + PERCENTILE_CONT)
WITH cycle_metrics AS (
  SELECT
    order_number,
    priority,
    courier_name,
    sla_target_minutes,
    EXTRACT(EPOCH FROM (picked_at - created_at)) / 60.0 AS pick_mins,
    EXTRACT(EPOCH FROM (staged_at - picked_at)) / 60.0 AS stage_mins,
    EXTRACT(EPOCH FROM (shipped_at - staged_at)) / 60.0 AS handover_mins,
    EXTRACT(EPOCH FROM (shipped_at - created_at)) / 60.0 AS total_cycle_mins
  FROM orders
  WHERE status = 'SHIPPED'
    AND shipped_at IS NOT NULL
)
SELECT
  priority,
  COUNT(*) AS shipped_orders,
  ROUND(AVG(total_cycle_mins)::NUMERIC, 1) AS avg_cycle_mins,
  ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY total_cycle_mins)::NUMERIC, 1) AS median_p50_mins,
  ROUND(PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY total_cycle_mins)::NUMERIC, 1) AS p90_tail_mins,
  ROUND(
    (COUNT(*) FILTER (WHERE total_cycle_mins <= sla_target_minutes)::NUMERIC / COUNT(*)) * 100,
    1
  ) AS sla_compliance_pct
FROM cycle_metrics
GROUP BY priority
ORDER BY sla_compliance_pct ASC;

-- 2. Carrier Bottleneck & Unit Economics Ranking
SELECT
  courier_name,
  COUNT(*) AS total_shipments,
  ROUND(AVG(EXTRACT(EPOCH FROM (shipped_at - staged_at)) / 60.0)::NUMERIC, 1) AS avg_handover_delay_mins,
  ROUND(AVG(shipping_cost)::NUMERIC, 2) AS avg_freight_cost,
  ROUND(SUM(order_value - shipping_cost)::NUMERIC, 2) AS net_contribution_margin,
  RANK() OVER (ORDER BY AVG(shipping_cost) ASC) AS cost_efficiency_rank
FROM orders
WHERE status = 'SHIPPED'
GROUP BY courier_name;

-- 3. Inventory Days of Supply (DOS) & Stockout Alert View
SELECT
  sku,
  product_name,
  main_warehouse_qty,
  secondary_warehouse_qty,
  daily_burn_rate,
  ROUND((main_warehouse_qty / NULLIF(daily_burn_rate, 0))::NUMERIC, 1) AS main_hub_days_of_supply,
  CASE
    WHEN (main_warehouse_qty / NULLIF(daily_burn_rate, 0)) <= 3.0 THEN 'CRITICAL: Transfer Required'
    WHEN main_warehouse_qty <= reorder_point THEN 'WARNING: Below Reorder Point'
    ELSE 'HEALTHY'
  END AS inventory_health_status
FROM inventory
ORDER BY main_hub_days_of_supply ASC;