'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

interface Order {
  id: string
  order_number: string
  customer_name: string
  priority: string
  status: string
  staging_bin?: string
  courier_name?: string
  created_at?: string
  picked_at?: string
  staged_at?: string
  shipped_at?: string
  order_value?: number
  shipping_cost?: number
  sla_target_minutes?: number
}

interface InventoryItem {
  id: string
  sku: string
  product_name: string
  main_warehouse_qty: number
  secondary_warehouse_qty: number
  unit_cost?: number
  reorder_point?: number
  daily_burn_rate?: number
}

interface FulfillmentEvent {
  id: string
  order_id: string
  previous_status: string
  new_status: string
  changed_by_role: string
  event_timestamp: string
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<'office' | 'warehouse' | 'analytics'>('office')
  const [orders, setOrders] = useState<Order[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [isFading, setIsFading] = useState(false)

  // Warehouse pick/pack verification state
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [verifiedSku, setVerifiedSku] = useState(false)
  const [stagingBinInput, setStagingBinInput] = useState('')
  const [courierInput, setCourierInput] = useState('Express Courier')

  // Order Inspector drawer state
  const [inspectedOrder, setInspectedOrder] = useState<Order | null>(null)
  const [orderEvents, setOrderEvents] = useState<FulfillmentEvent[]>([])
  const [loadingEvents, setLoadingEvents] = useState(false)

  // Order search & filter state
  const [orderSearch, setOrderSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [orderPriorityFilter, setOrderPriorityFilter] = useState<string>('ALL')

  // Analytics filter & simulation state
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'SAME_DAY' | 'HIGH' | 'STANDARD'>('ALL')
  const [handoverReductionMins, setHandoverReductionMins] = useState<number>(0)

  const priorityWeights: Record<string, number> = {
    SAME_DAY: 3,
    HIGH: 2,
    STANDARD: 1,
  }

  async function fetchData() {
    const { data: orderData } = await supabase.from('orders').select('*')
    const { data: inventoryData } = await supabase.from('inventory').select('*')

    if (orderData) {
      const sortedOrders = [...orderData].sort((a, b) => {
        const weightA = priorityWeights[a.priority] || 0
        const weightB = priorityWeights[b.priority] || 0
        return weightB - weightA
      })
      setOrders(sortedOrders)
    }

    if (inventoryData) {
      setInventory(inventoryData)
    }

    setLoading(false)
  }

  async function openOrderInspector(order: Order) {
    setInspectedOrder(order)
    setLoadingEvents(true)
    const { data } = await supabase
      .from('fulfillment_events')
      .select('*')
      .eq('order_id', order.id)
      .order('event_timestamp', { ascending: false })

    setOrderEvents(data || [])
    setLoadingEvents(false)
  }

  function handleTabChange(newTab: 'office' | 'warehouse' | 'analytics') {
    if (newTab === activeTab) return
    setIsFading(true)
    setTimeout(() => {
      setActiveTab(newTab)
      setIsFading(false)
    }, 150)
  }

  useEffect(() => {
    fetchData()
    const interval = setInterval(() => {
      fetchData()
    }, 5000)

    return () => clearInterval(interval)
  }, [])

  async function handleTransferStock(id: string, currentMain: number, currentSec: number) {
    if (currentSec <= 0) {
      alert('No available stock in Secondary Warehouse!')
      return
    }

    const { error } = await supabase
      .from('inventory')
      .update({
        main_warehouse_qty: currentMain + 5,
        secondary_warehouse_qty: Math.max(0, currentSec - 5),
      })
      .eq('id', id)

    if (error) alert('Transfer failed: ' + error.message)
    else fetchData()
  }

  async function updateOrderStatus(id: string, newStatus: string, bin?: string, courier?: string) {
    const targetOrder = orders.find((o) => o.id === id)
    const nowIso = new Date().toISOString()
    const updatePayload: Record<string, string> = { status: newStatus }

    if (newStatus === 'STAGED') {
      if (!targetOrder?.picked_at) updatePayload.picked_at = nowIso
      updatePayload.staged_at = nowIso
    } else if (newStatus === 'SHIPPED') {
      updatePayload.shipped_at = nowIso
    }

    if (bin) {
      const formattedBin = bin.trim().toUpperCase()
      if (!formattedBin) {
        alert('Please enter a valid staging bin location (e.g. BIN-A1).')
        return
      }
      updatePayload.staging_bin = formattedBin
    }

    if (courier) updatePayload.courier_name = courier

    const { error } = await supabase.from('orders').update(updatePayload).eq('id', id)

    if (error) {
      alert('Failed to update status: ' + error.message)
    } else {
      setSelectedOrder(null)
      setVerifiedSku(false)
      setStagingBinInput('')
      fetchData()
      if (inspectedOrder?.id === id) {
        const updated = { ...targetOrder!, ...updatePayload }
        openOrderInspector(updated)
      }
    }
  }

  function resetOrderFilters() {
    setOrderSearch('')
    setStatusFilter('ALL')
    setOrderPriorityFilter('ALL')
  }

  const diffMins = (start?: string, end?: string) => {
    if (!start || !end) return null
    const mins = (new Date(end).getTime() - new Date(start).getTime()) / 60000
    return mins > 0 ? mins : null
  }

  // Filtered order lists
  const normalizedQuery = orderSearch.trim().toLowerCase()

  const matchesSearchAndPriority = (o: Order) => {
    const matchesPriority = orderPriorityFilter === 'ALL' || o.priority === orderPriorityFilter
    const matchesQuery =
      !normalizedQuery ||
      o.order_number.toLowerCase().includes(normalizedQuery) ||
      o.customer_name.toLowerCase().includes(normalizedQuery) ||
      (o.staging_bin && o.staging_bin.toLowerCase().includes(normalizedQuery))
    return matchesPriority && matchesQuery
  }

  const filteredOfficeOrders = orders.filter((o) => {
    const matchesStatus = statusFilter === 'ALL' || o.status === statusFilter
    return matchesStatus && matchesSearchAndPriority(o)
  })

  const filteredWarehouseOrders = orders.filter((o) => {
    const isActiveQueue = o.status !== 'SHIPPED' && o.status !== 'CANCELLED'
    const matchesStatus = statusFilter === 'ALL' ? isActiveQueue : o.status === statusFilter
    return matchesStatus && matchesSearchAndPriority(o)
  })

  const hasActiveOrderFilters =
    orderSearch.trim().length > 0 || statusFilter !== 'ALL' || orderPriorityFilter !== 'ALL'

  // Operational metrics
  const pendingOrders = orders.filter((o) => o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const priorityOrders = orders.filter((o) => o.priority === 'SAME_DAY' && o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const flaggedOrdersList = orders.filter((o) => o.status === 'FLAGGED')
  const flaggedOrdersCount = flaggedOrdersList.length
  const isStagingValid = verifiedSku && stagingBinInput.trim().length > 0

  // --- ANALYTICS & BI CALCULATIONS ---
  const filteredAnalyticsOrders = priorityFilter === 'ALL'
    ? orders
    : orders.filter((o) => o.priority === priorityFilter)

  const shippedOrders = filteredAnalyticsOrders.filter(
    (o) => o.status === 'SHIPPED' && o.created_at && o.shipped_at
  )

  const slaCompliantCount = shippedOrders.filter((o) => {
    const totalCycle = diffMins(o.created_at, o.shipped_at)
    const target = o.sla_target_minutes || 240
    return totalCycle !== null && totalCycle <= target
  }).length

  const slaComplianceRate = shippedOrders.length > 0
    ? ((slaCompliantCount / shippedOrders.length) * 100).toFixed(1)
    : '0.0'

  const simulatedCompliantCount = shippedOrders.filter((o) => {
    const totalCycle = diffMins(o.created_at, o.shipped_at)
    const target = o.sla_target_minutes || 240
    if (totalCycle === null) return false
    const adjustedCycle = Math.max(5, totalCycle - handoverReductionMins)
    return adjustedCycle <= target
  }).length

  const simulatedSlaRate = shippedOrders.length > 0
    ? ((simulatedCompliantCount / shippedOrders.length) * 100).toFixed(1)
    : '0.0'

  const breachesRecovered = Math.max(0, simulatedCompliantCount - slaCompliantCount)

  const pickDurations = shippedOrders.map((o) => diffMins(o.created_at, o.picked_at)).filter((v): v is number => v !== null)
  const stageDurations = shippedOrders.map((o) => diffMins(o.picked_at, o.staged_at)).filter((v): v is number => v !== null)
  const handoverDurations = shippedOrders.map((o) => diffMins(o.staged_at, o.shipped_at)).filter((v): v is number => v !== null)
  const totalDurations = shippedOrders.map((o) => diffMins(o.created_at, o.shipped_at)).filter((v): v is number => v !== null)

  const avg = (arr: number[]) => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)

  const avgPickMins = avg(pickDurations)
  const avgStageMins = avg(stageDurations)
  const avgHandoverMins = avg(handoverDurations)
  const avgTotalCycleMins = avg(totalDurations)

  const totalGrossRevenue = shippedOrders.reduce((sum, o) => sum + Number(o.order_value || 0), 0)
  const totalShippingSpend = shippedOrders.reduce((sum, o) => sum + Number(o.shipping_cost || 0), 0)
  const netFulfillmentMargin = totalGrossRevenue - totalShippingSpend
  const marginPct = totalGrossRevenue > 0 ? ((netFulfillmentMargin / totalGrossRevenue) * 100).toFixed(1) : '0.0'

  const revenueAtRisk = filteredAnalyticsOrders
    .filter((o) => o.status === 'FLAGGED')
    .reduce((sum, o) => sum + Number(o.order_value || 0), 0)

  const couriers = ['SameDay Flash', 'Express Courier', 'Standard Ground']
  const carrierStats = couriers.map((courier) => {
    const cOrders = shippedOrders.filter((o) => o.courier_name === courier)
    const cCycles = cOrders.map((o) => diffMins(o.created_at, o.shipped_at)).filter((v): v is number => v !== null)
    const cCompliant = cOrders.filter((o) => {
      const cyc = diffMins(o.created_at, o.shipped_at)
      return cyc !== null && cyc <= (o.sla_target_minutes || 240)
    }).length
    const cAvgCost = cOrders.length > 0
      ? cOrders.reduce((s, o) => s + Number(o.shipping_cost || 0), 0) / cOrders.length
      : 0

    return {
      courier,
      volume: cOrders.length,
      avgCycle: Number(avg(cCycles).toFixed(1)),
      slaRate: cOrders.length > 0 ? Number(((cCompliant / cOrders.length) * 100).toFixed(1)) : 0,
      avgCost: Number(cAvgCost.toFixed(2)),
    }
  })

  const inventoryDosRows = inventory.map((item) => {
    const burn = Number(item.daily_burn_rate || 3.5)
    const dos = burn > 0 ? Number((item.main_warehouse_qty / burn).toFixed(1)) : 99.0
    const isCritical = dos <= 3.0
    return {
      id: item.id,
      sku: item.sku,
      product_name: item.product_name,
      main_warehouse_qty: item.main_warehouse_qty,
      secondary_warehouse_qty: item.secondary_warehouse_qty,
      reorder_point: item.reorder_point || 15,
      daily_burn_rate: Number(burn.toFixed(1)),
      days_of_supply: dos,
      status: isCritical ? 'STOCKOUT RISK' : 'HEALTHY',
      isCritical,
    }
  })

  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => {
    const matching = filteredAnalyticsOrders.filter((o) => {
      if (!o.created_at) return false
      return new Date(o.created_at).getHours() === hour
    })
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      count: matching.length,
    }
  })
  const maxHourlyCount = Math.max(1, ...hourlyBuckets.map((h) => h.count))

  function handleExportCsv() {
    const rowsToExport = activeTab === 'analytics' ? filteredAnalyticsOrders : filteredOfficeOrders
    const headers = [
      'order_number',
      'customer_name',
      'priority',
      'status',
      'staging_bin',
      'courier_name',
      'cycle_mins',
      'sla_target_minutes',
      'order_value',
      'shipping_cost',
      'net_margin',
    ]

    const csvLines = [
      headers.join(','),
      ...rowsToExport.map((o) => {
        const cyc = diffMins(o.created_at, o.shipped_at)
        const val = Number(o.order_value || 0)
        const cost = Number(o.shipping_cost || 0)
        return [
          o.order_number,
          `"${o.customer_name.replace(/"/g, '""')}"`,
          o.priority,
          o.status,
          o.staging_bin || '',
          `"${(o.courier_name || '').replace(/"/g, '""')}"`,
          cyc !== null ? cyc.toFixed(1) : '',
          o.sla_target_minutes || 240,
          val.toFixed(2),
          cost.toFixed(2),
          (val - cost).toFixed(2),
        ].join(',')
      }),
    ]

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `fulfillment-analytics-${priorityFilter.toLowerCase()}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  return (
    <main
      className="hub-main"
      style={{
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
        width: '100%',
        maxWidth: '1050px',
        margin: '0 auto',
        padding: '30px',
        boxSizing: 'border-box',
      }}
    >
      <style>{`
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: #fff !important;
          }
          .hub-main {
            max-width: 100% !important;
            padding: 10px !important;
          }
        }
      `}</style>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 700 }}>XYZ Fulfillment & Supply Chain Hub</h1>
          <p style={{ margin: '5px 0 0 0', color: '#666' }}>Order Operations, Inventory Control & Business Intelligence</p>
        </div>
        <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '12px', color: '#16a34a', fontWeight: 'bold', marginRight: '4px' }}>● Live PostgreSQL Sync (5s)</span>
          <button
            onClick={handleExportCsv}
            style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #2563eb', cursor: 'pointer', background: '#eff6ff', color: '#1d4ed8', fontWeight: 600, fontSize: '12px' }}
          >
            ⬇ Export CSV
          </button>
          <button
            onClick={() => window.print()}
            style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #475569', cursor: 'pointer', background: '#f8fafc', color: '#1e293b', fontWeight: 600, fontSize: '12px' }}
          >
            🖨️ Print / PDF
          </button>
          <button
            onClick={fetchData}
            style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid #ccc', cursor: 'pointer', background: '#fff', fontSize: '12px' }}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Role & Analytics Navigation Toggle */}
      <div className="no-print" style={{ display: 'flex', gap: '10px', marginBottom: '25px', width: '100%' }}>
        <button
          onClick={() => handleTabChange('office')}
          style={{
            flex: 1,
            padding: '12px 16px',
            borderRadius: '6px',
            border: 'none',
            background: activeTab === 'office' ? '#111827' : '#f3f4f6',
            color: activeTab === 'office' ? '#fff' : '#374151',
            cursor: 'pointer',
            fontWeight: 'bold',
            transition: 'all 0.2s ease-in-out',
          }}
        >
          🏢 Office View (Management)
        </button>
        <button
          onClick={() => handleTabChange('warehouse')}
          style={{
            flex: 1,
            padding: '12px 16px',
            borderRadius: '6px',
            border: 'none',
            background: activeTab === 'warehouse' ? '#111827' : '#f3f4f6',
            color: activeTab === 'warehouse' ? '#fff' : '#374151',
            cursor: 'pointer',
            fontWeight: 'bold',
            transition: 'all 0.2s ease-in-out',
          }}
        >
          📦 Warehouse Workstation
        </button>
        <button
          onClick={() => handleTabChange('analytics')}
          style={{
            flex: 1,
            padding: '12px 16px',
            borderRadius: '6px',
            border: 'none',
            background: activeTab === 'analytics' ? '#2563eb' : '#eff6ff',
            color: activeTab === 'analytics' ? '#fff' : '#1d4ed8',
            cursor: 'pointer',
            fontWeight: 'bold',
            transition: 'all 0.2s ease-in-out',
          }}
        >
          📊 Analytics & BI Insights
        </button>
      </div>

      {/* Live Operational Pulse Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '15px', marginBottom: '30px', width: '100%' }}>
        <div style={{ padding: '18px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
          <span style={{ color: '#6b7280', fontSize: '13px' }}>Total Records Tracked</span>
          <p style={{ fontSize: '28px', fontWeight: 'bold', margin: '8px 0 0 0' }}>{orders.length}</p>
        </div>
        <div style={{ padding: '18px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
          <span style={{ color: '#6b7280', fontSize: '13px' }}>Active Pending Queue</span>
          <p style={{ fontSize: '28px', fontWeight: 'bold', margin: '8px 0 0 0' }}>{pendingOrders}</p>
        </div>
        <div style={{ padding: '18px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
          <span style={{ color: '#dc2626', fontSize: '13px', fontWeight: '500' }}>Same-Day SLA Queue</span>
          <p style={{ fontSize: '28px', fontWeight: 'bold', margin: '8px 0 0 0', color: '#dc2626' }}>{priorityOrders}</p>
        </div>
        <div style={{ padding: '18px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
          <span style={{ color: '#6b7280', fontSize: '13px' }}>Flagged Exceptions</span>
          <p style={{ fontSize: '28px', fontWeight: 'bold', margin: '8px 0 0 0' }}>{flaggedOrdersCount}</p>
        </div>
      </div>

      {/* ORDER INSPECTOR PANEL */}
      {inspectedOrder && (
        <div style={{ border: '2px solid #111827', borderRadius: '8px', padding: '20px', marginBottom: '25px', background: '#f8fafc' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '18px' }}>
                Order Inspector: {inspectedOrder.order_number} — {inspectedOrder.customer_name}
              </h3>
              <span style={{ fontSize: '12px', color: '#64748b' }}>
                Priority: <strong>{inspectedOrder.priority}</strong> | Status: <strong>{inspectedOrder.status}</strong> | Courier: <strong>{inspectedOrder.courier_name || 'Unassigned'}</strong>
              </span>
            </div>
            <button
              onClick={() => setInspectedOrder(null)}
              className="no-print"
              style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
            >
              Close Inspector ✕
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '16px' }}>
            <div style={{ background: '#fff', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>Order Value</div>
              <div style={{ fontSize: '16px', fontWeight: 700 }}>${Number(inspectedOrder.order_value || 0).toFixed(2)}</div>
            </div>
            <div style={{ background: '#fff', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>Shipping Cost</div>
              <div style={{ fontSize: '16px', fontWeight: 700 }}>${Number(inspectedOrder.shipping_cost || 0).toFixed(2)}</div>
            </div>
            <div style={{ background: '#fff', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>Net Margin</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#16a34a' }}>
                ${(Number(inspectedOrder.order_value || 0) - Number(inspectedOrder.shipping_cost || 0)).toFixed(2)}
              </div>
            </div>
            <div style={{ background: '#fff', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b' }}>Total Cycle / SLA Target</div>
              <div style={{ fontSize: '16px', fontWeight: 700 }}>
                {diffMins(inspectedOrder.created_at, inspectedOrder.shipped_at)?.toFixed(1) ?? 'In Progress'}m / {inspectedOrder.sla_target_minutes || 240}m
              </div>
            </div>
          </div>

          <div style={{ fontSize: '12px', color: '#475569', marginBottom: '12px' }}>
            <strong>Stage Timestamps:</strong>{' '}
            Created: {inspectedOrder.created_at ? new Date(inspectedOrder.created_at).toLocaleString() : '-'} →{' '}
            Picked: {inspectedOrder.picked_at ? new Date(inspectedOrder.picked_at).toLocaleString() : '-'} →{' '}
            Staged: {inspectedOrder.staged_at ? new Date(inspectedOrder.staged_at).toLocaleString() : '-'} →{' '}
            Shipped: {inspectedOrder.shipped_at ? new Date(inspectedOrder.shipped_at).toLocaleString() : '-'}
          </div>

          <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Audit Trail (fulfillment_events)</div>
          {loadingEvents ? (
            <div style={{ fontSize: '12px', color: '#64748b' }}>Loading audit events...</div>
          ) : orderEvents.length === 0 ? (
            <div style={{ fontSize: '12px', color: '#64748b' }}>No status transition events logged yet for this order.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {orderEvents.map((ev) => (
                <div key={ev.id} style={{ fontSize: '12px', background: '#fff', padding: '6px 10px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                  <strong>{ev.previous_status}</strong> → <strong>{ev.new_status}</strong> by <span style={{ color: '#2563eb' }}>{ev.changed_by_role}</span> at {new Date(ev.event_timestamp).toLocaleString()}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW CONTAINER */}
      <div
        style={{
          width: '100%',
          opacity: isFading ? 0 : 1,
          transform: isFading ? 'translateY(4px)' : 'translateY(0)',
          transition: 'opacity 0.2s ease-in-out, transform 0.2s ease-in-out',
        }}
      >
        {/* 1. OFFICE VIEW */}
        {activeTab === 'office' && (
          <div style={{ width: '100%' }}>
            {flaggedOrdersCount > 0 && (
              <div style={{ border: '2px solid #dc2626', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fef2f2' }}>
                <h2 style={{ marginTop: 0, fontSize: '18px', color: '#dc2626' }}>⚠️ Active Exceptions & Flagged Issues ({flaggedOrdersCount})</h2>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #fca5a5' }}>
                      <th style={{ padding: '8px' }}>Order #</th>
                      <th style={{ padding: '8px' }}>Customer</th>
                      <th style={{ padding: '8px' }}>Priority</th>
                      <th className="no-print" style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flaggedOrdersList.map((o) => (
                      <tr key={o.id} style={{ borderBottom: '1px solid #fee2e2' }}>
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                        <td style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                        <td style={{ padding: '10px 8px' }}>{o.priority}</td>
                        <td className="no-print" style={{ padding: '10px 8px', display: 'flex', gap: '8px' }}>
                          <button
                            onClick={() => updateOrderStatus(o.id, 'PROCESSING')}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Restock & Resolve
                          </button>
                          <button
                            onClick={() => updateOrderStatus(o.id, 'CANCELLED')}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Cancel Order
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fff' }}>
              <h2 style={{ marginTop: 0, fontSize: '18px' }}>Multi-Location Inventory Management</h2>
              {loading ? (
                <p>Loading inventory...</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #eee' }}>
                      <th style={{ padding: '8px' }}>SKU</th>
                      <th style={{ padding: '8px' }}>Product</th>
                      <th style={{ padding: '8px' }}>Main Hub Stock</th>
                      <th style={{ padding: '8px' }}>Secondary Hub Stock</th>
                      <th className="no-print" style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{item.sku}</td>
                        <td style={{ padding: '10px 8px' }}>{item.product_name}</td>
                        <td style={{ padding: '10px 8px', color: item.main_warehouse_qty < (item.reorder_point || 15) ? '#dc2626' : '#111827', fontWeight: item.main_warehouse_qty < (item.reorder_point || 15) ? 'bold' : 'normal' }}>
                          {item.main_warehouse_qty} units
                        </td>
                        <td style={{ padding: '10px 8px' }}>{item.secondary_warehouse_qty} units</td>
                        <td className="no-print" style={{ padding: '10px 8px' }}>
                          <button
                            onClick={() => handleTransferStock(item.id, item.main_warehouse_qty, item.secondary_warehouse_qty)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Transfer 5 to Main
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '18px' }}>Order Lookup & Fulfillment Queue ({filteredOfficeOrders.length})</h2>
                  <span style={{ fontSize: '12px', color: '#6b7280' }}>Click any row to inspect timestamps, margin, and audit log</span>
                </div>
                {hasActiveOrderFilters && (
                  <button
                    onClick={resetOrderFilters}
                    className="no-print"
                    style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #d1d5db', background: '#f9fafb', color: '#374151', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              <div className="no-print" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '10px', marginBottom: '16px' }}>
                <input
                  type="text"
                  placeholder="Search Order # (e.g. ORD-2042), Customer, or Bin..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PROCESSING">PROCESSING</option>
                  <option value="STAGED">STAGED</option>
                  <option value="SHIPPED">SHIPPED</option>
                  <option value="FLAGGED">FLAGGED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
                <select
                  value={orderPriorityFilter}
                  onChange={(e) => setOrderPriorityFilter(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                >
                  <option value="ALL">All Priorities</option>
                  <option value="SAME_DAY">SAME_DAY</option>
                  <option value="HIGH">HIGH</option>
                  <option value="STANDARD">STANDARD</option>
                </select>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ padding: '8px' }}>Order #</th>
                    <th style={{ padding: '8px' }}>Customer</th>
                    <th style={{ padding: '8px' }}>Priority</th>
                    <th style={{ padding: '8px' }}>Staging Bin</th>
                    <th style={{ padding: '8px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOfficeOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '20px 8px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>
                        No orders match your current search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredOfficeOrders.slice(0, 25).map((o) => (
                      <tr
                        key={o.id}
                        onClick={() => openOrderInspector(o)}
                        style={{ borderBottom: '1px solid #f9f9f9', cursor: 'pointer', background: inspectedOrder?.id === o.id ? '#eff6ff' : 'transparent' }}
                      >
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                        <td style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                        <td style={{ padding: '10px 8px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                            {o.priority}
                          </span>
                        </td>
                        <td style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                        <td style={{ padding: '10px 8px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.status === 'FLAGGED' ? '#dc2626' : o.status === 'SHIPPED' ? '#16a34a' : '#111827', color: '#fff' }}>
                            {o.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. WAREHOUSE VIEW */}
        {activeTab === 'warehouse' && (
          <div style={{ width: '100%', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
              <h2 style={{ margin: 0, fontSize: '20px' }}>Tactile Warehouse Workstation ({filteredWarehouseOrders.length})</h2>
              {hasActiveOrderFilters && (
                <button
                  onClick={resetOrderFilters}
                  className="no-print"
                  style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #d1d5db', background: '#f9fafb', color: '#374151', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Clear Filters
                </button>
              )}
            </div>

            {!selectedOrder && (
              <div className="no-print" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '10px', marginBottom: '16px' }}>
                <input
                  type="text"
                  placeholder="Find Order # (e.g. ORD-2042), Customer, or Bin..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                >
                  <option value="ALL">Active Queue (Pending/Staged/Flagged)</option>
                  <option value="PROCESSING">PROCESSING</option>
                  <option value="STAGED">STAGED</option>
                  <option value="FLAGGED">FLAGGED</option>
                  <option value="SHIPPED">SHIPPED</option>
                </select>
                <select
                  value={orderPriorityFilter}
                  onChange={(e) => setOrderPriorityFilter(e.target.value)}
                  style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '13px', background: '#fff' }}
                >
                  <option value="ALL">All Priorities</option>
                  <option value="SAME_DAY">SAME_DAY</option>
                  <option value="HIGH">HIGH</option>
                  <option value="STANDARD">STANDARD</option>
                </select>
              </div>
            )}

            {selectedOrder ? (
              <div style={{ border: '2px solid #2563eb', padding: '20px', borderRadius: '8px', background: '#f8fafc' }}>
                <h3 style={{ marginTop: 0 }}>Processing Order: {selectedOrder.order_number}</h3>
                <p>Customer: <strong>{selectedOrder.customer_name}</strong> | Priority: <strong>{selectedOrder.priority}</strong></p>

                <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                  <h4 style={{ margin: '0 0 10px 0' }}>Step 1: SKU Verification</h4>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '16px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={verifiedSku}
                      onChange={(e) => setVerifiedSku(e.target.checked)}
                      style={{ width: '20px', height: '20px' }}
                    />
                    I have verified item SKU and contents for {selectedOrder.order_number}
                  </label>
                </div>

                <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                  <h4 style={{ margin: '0 0 10px 0' }}>Step 2: Assign Staging Location & Courier</h4>
                  <div style={{ display: 'flex', gap: '15px' }}>
                    <input
                      type="text"
                      placeholder="e.g. BIN-A1"
                      value={stagingBinInput}
                      onChange={(e) => setStagingBinInput(e.target.value.toUpperCase())}
                      style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', flex: 1, textTransform: 'uppercase' }}
                    />
                    <select
                      value={courierInput}
                      onChange={(e) => setCourierInput(e.target.value)}
                      style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc' }}
                    >
                      <option value="Express Courier">Express Courier</option>
                      <option value="Standard Ground">Standard Ground</option>
                      <option value="SameDay Flash">SameDay Flash</option>
                    </select>
                  </div>
                </div>

                <div className="no-print" style={{ display: 'flex', gap: '10px' }}>
                  <button
                    disabled={!isStagingValid}
                    onClick={() => updateOrderStatus(selectedOrder.id, 'STAGED', stagingBinInput, courierInput)}
                    style={{
                      padding: '10px 20px',
                      borderRadius: '6px',
                      border: 'none',
                      background: isStagingValid ? '#16a34a' : '#cbd5e1',
                      color: '#fff',
                      cursor: isStagingValid ? 'pointer' : 'not-allowed',
                      fontWeight: 'bold',
                    }}
                  >
                    Confirm Staging
                  </button>
                  <button
                    onClick={() => updateOrderStatus(selectedOrder.id, 'FLAGGED')}
                    style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                  >
                    Flag Missing / Damaged Item
                  </button>
                  <button
                    onClick={() => setSelectedOrder(null)}
                    style={{ padding: '10px 20px', borderRadius: '6px', border: '1px solid #ccc', background: '#fff', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ padding: '8px' }}>Order #</th>
                    <th style={{ padding: '8px' }}>Priority</th>
                    <th style={{ padding: '8px' }}>Status</th>
                    <th style={{ padding: '8px' }}>Staging Bin</th>
                    <th className="no-print" style={{ padding: '8px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWarehouseOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '20px 8px', textAlign: 'center', color: '#6b7280', fontSize: '14px' }}>
                        No orders match your current search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredWarehouseOrders.map((o) => (
                      <tr key={o.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                        <td style={{ padding: '10px 8px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                            {o.priority}
                          </span>
                        </td>
                        <td style={{ padding: '10px 8px' }}>{o.status}</td>
                        <td style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                        <td className="no-print" style={{ padding: '10px 8px' }}>
                          {o.status === 'STAGED' ? (
                            <button
                              onClick={() => updateOrderStatus(o.id, 'SHIPPED')}
                              style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                            >
                              Courier Handover (Ship)
                            </button>
                          ) : (
                            <button
                              onClick={() => setSelectedOrder(o)}
                              style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                            >
                              Pick & Pack Order
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* 3. ANALYTICS & BI INSIGHTS VIEW */}
        {activeTab === 'analytics' && (
          <div style={{ width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', padding: '15px 20px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '18px' }}>Supply Chain & Fulfillment KPIs (30-Day Window)</h2>
                <span style={{ fontSize: '13px', color: '#64748b' }}>Analyzing {shippedOrders.length} completed shipments & {inventory.length} active SKUs</span>
              </div>
              <div className="no-print" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#475569' }}>SLA Tier Slice:</span>
                {(['ALL', 'SAME_DAY', 'HIGH', 'STANDARD'] as const).map((tier) => (
                  <button
                    key={tier}
                    onClick={() => setPriorityFilter(tier)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: priorityFilter === tier ? '#111827' : '#fff',
                      color: priorityFilter === tier ? '#fff' : '#334155',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                    }}
                  >
                    {tier}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '15px', marginBottom: '25px' }}>
              <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
                <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: '600' }}>SLA Compliance Rate</span>
                <p style={{ fontSize: '30px', fontWeight: 'bold', margin: '8px 0 4px 0', color: Number(slaComplianceRate) >= 85 ? '#16a34a' : '#d97706' }}>
                  {slaComplianceRate}%
                </p>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>{slaCompliantCount} / {shippedOrders.length} on-time</span>
              </div>

              <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
                <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: '600' }}>Avg Dock-to-Ship Cycle</span>
                <p style={{ fontSize: '30px', fontWeight: 'bold', margin: '8px 0 4px 0', color: '#111827' }}>
                  {avgTotalCycleMins.toFixed(1)}m
                </p>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>End-to-end fulfillment</span>
              </div>

              <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
                <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: '600' }}>Net Fulfillment Margin</span>
                <p style={{ fontSize: '30px', fontWeight: 'bold', margin: '8px 0 4px 0', color: '#2563eb' }}>
                  ${netFulfillmentMargin.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </p>
                <span style={{ fontSize: '12px', color: '#16a34a', fontWeight: '600' }}>{marginPct}% net margin after freight</span>
              </div>

              <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff' }}>
                <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: '600' }}>Exception Value at Risk</span>
                <p style={{ fontSize: '30px', fontWeight: 'bold', margin: '8px 0 4px 0', color: '#dc2626' }}>
                  ${revenueAtRisk.toFixed(2)}
                </p>
                <span style={{ fontSize: '12px', color: '#6b7280' }}>Flagged / damaged inventory</span>
              </div>
            </div>

            {/* Interactive "What-If" SLA Simulator */}
            <div style={{ border: '1px solid #bfdbfe', borderRadius: '8px', padding: '18px 20px', marginBottom: '25px', background: '#eff6ff' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '10px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', color: '#1e3a8a' }}>🎛️ What-If Bottleneck Simulator: Courier Handover Optimization</h3>
                  <span style={{ fontSize: '12px', color: '#1d4ed8' }}>
                    Simulate reducing Stage 3 courier handover dwell time by <strong>{handoverReductionMins} minutes</strong>
                  </span>
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e3a8a' }}>
                  Projected SLA: <span style={{ color: '#16a34a' }}>{simulatedSlaRate}%</span> (+{breachesRecovered} orders saved)
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={45}
                step={5}
                value={handoverReductionMins}
                onChange={(e) => setHandoverReductionMins(Number(e.target.value))}
                className="no-print"
                style={{ width: '100%', cursor: 'pointer' }}
              />
            </div>

            {/* Warehouse Bottleneck Decomposition */}
            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '25px', background: '#fff' }}>
              <h3 style={{ marginTop: 0, fontSize: '17px' }}>⏱️ Warehouse Cycle Time Bottleneck Decomposition</h3>
              <p style={{ fontSize: '13px', color: '#6b7280', marginTop: '-8px', marginBottom: '18px' }}>
                Average dwell time per operational stage (identifies where orders stall before courier handover)
              </p>

              {[
                { label: 'Stage 1: Order Created → Picked', mins: avgPickMins, color: '#3b82f6' },
                { label: 'Stage 2: Picked → Packed & Staged', mins: avgStageMins, color: '#8b5cf6' },
                { label: 'Stage 3: Staged → Courier Handover (Shipped)', mins: avgHandoverMins, color: '#f59e0b' },
              ].map((stage) => {
                const pct = avgTotalCycleMins > 0 ? Math.min(100, (stage.mins / avgTotalCycleMins) * 100) : 0
                return (
                  <div key={stage.label} style={{ marginBottom: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '5px' }}>
                      <span style={{ fontWeight: '600' }}>{stage.label}</span>
                      <span><strong>{stage.mins.toFixed(1)} mins</strong> ({pct.toFixed(0)}% of cycle)</span>
                    </div>
                    <div style={{ width: '100%', height: '12px', background: '#f1f5f9', borderRadius: '6px', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: stage.color, borderRadius: '6px' }} />
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Peak Hour Order Volume Profile */}
            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '25px', background: '#fff' }}>
              <h3 style={{ marginTop: 0, fontSize: '17px' }}>📈 Hourly Order Arrival Load (24-Hour Profile)</h3>
              <p style={{ fontSize: '13px', color: '#6b7280', marginTop: '-8px', marginBottom: '16px' }}>
                Order creation volume by hour of day to guide shift staffing & pickup cutoffs
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: '4px', alignItems: 'end', height: '110px' }}>
                {hourlyBuckets.map((b) => {
                  const barPct = (b.count / maxHourlyCount) * 100
                  return (
                    <div key={b.hour} title={`${b.label}: ${b.count} orders`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                      <div
                        style={{
                          width: '100%',
                          height: `${Math.max(4, barPct)}%`,
                          background: b.count > maxHourlyCount * 0.65 ? '#2563eb' : '#93c5fd',
                          borderRadius: '3px 3px 0 0',
                        }}
                      />
                      <span style={{ fontSize: '9px', color: '#64748b', marginTop: '4px' }}>
                        {b.hour % 4 === 0 ? String(b.hour).padStart(2, '0') : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Two-Column Grid: Carrier SLA Matrix & Inventory Days of Supply */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
              <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff' }}>
                <h3 style={{ marginTop: 0, fontSize: '17px' }}>🚚 Carrier SLA & Cost Efficiency</h3>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e5e7eb', color: '#6b7280' }}>
                      <th style={{ padding: '8px 4px' }}>Courier</th>
                      <th style={{ padding: '8px 4px' }}>Vol</th>
                      <th style={{ padding: '8px 4px' }}>Avg Cycle</th>
                      <th style={{ padding: '8px 4px' }}>SLA %</th>
                      <th style={{ padding: '8px 4px' }}>Avg Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {carrierStats.map((c) => (
                      <tr key={c.courier} style={{ borderBottom: '1px solid #f3f4f6' }}>
                        <td style={{ padding: '10px 4px', fontWeight: 'bold' }}>{c.courier}</td>
                        <td style={{ padding: '10px 4px' }}>{c.volume}</td>
                        <td style={{ padding: '10px 4px' }}>{c.avgCycle}m</td>
                        <td style={{ padding: '10px 4px', fontWeight: 'bold', color: c.slaRate < 85 ? '#dc2626' : '#16a34a' }}>
                          {c.slaRate}%
                        </td>
                        <td style={{ padding: '10px 4px' }}>${c.avgCost.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff' }}>
                <h3 style={{ marginTop: 0, fontSize: '17px' }}>📉 Inventory Days of Supply (DOS) Forecast</h3>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e5e7eb', color: '#6b7280' }}>
                      <th style={{ padding: '8px 4px' }}>SKU</th>
                      <th style={{ padding: '8px 4px' }}>Main Qty</th>
                      <th style={{ padding: '8px 4px' }}>Burn/Day</th>
                      <th style={{ padding: '8px 4px' }}>Days Left</th>
                      <th style={{ padding: '8px 4px' }}>Risk Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryDosRows.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                        <td style={{ padding: '10px 4px', fontWeight: 'bold' }}>{item.sku}</td>
                        <td style={{ padding: '10px 4px' }}>{item.main_warehouse_qty}</td>
                        <td style={{ padding: '10px 4px' }}>{item.daily_burn_rate.toFixed(1)}</td>
                        <td style={{ padding: '10px 4px', fontWeight: 'bold' }}>{item.days_of_supply.toFixed(1)}d</td>
                        <td style={{ padding: '10px 4px' }}>
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 'bold',
                              background: item.isCritical ? '#fee2e2' : '#dcfce7',
                              color: item.isCritical ? '#dc2626' : '#166534',
                            }}
                          >
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}