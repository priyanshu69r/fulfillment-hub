'use client'

import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Package,
  PackageCheck,
  RefreshCw,
  Search,
  Send,
  Warehouse,
  X,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'

interface Order {
  id: string
  order_number: string
  customer_name: string
  priority: string
  status: string
  staging_bin?: string
  courier_name?: string
}

interface InventoryItem {
  id: string
  sku: string
  product_name: string
  main_warehouse_qty: number
  secondary_warehouse_qty: number
}

interface ExceptionRecord {
  orderId: string
  type: 'Missing stock' | 'Wrong variant' | 'Damaged item' | 'Missed courier pickup' | 'Other'
  notes: string
  createdAt: string
}

const MAX_DEMO_ROWS = 10
const demoCustomers = ['Aarav Sharma', 'Maya Patel', 'Kabir Singh', 'Ishita Verma', 'Rohan Mehta', 'Ananya Gupta', 'Vihaan Rao', 'Sara Khan', 'Arjun Nair', 'Meera Joshi']
const demoProducts = ['Trail Jacket', 'Hydration Pack', 'Compact Tent', 'Hiking Boots', 'Thermal Bottle', 'Trekking Poles', 'Rain Shell', 'Camping Lantern', 'Travel Backpack', 'First Aid Kit']
const demoCouriers = ['Express Courier', 'Standard Ground', 'SameDay Flash']

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function createOrderSeed(index: number) {
  const statuses = ['PROCESSING', 'STAGED', 'SHIPPED', 'FLAGGED']
  const status = statuses[index % statuses.length]
  return {
    order_number: `XYZ-${randomInt(10000, 99999)}`,
    customer_name: demoCustomers[index % demoCustomers.length],
    priority: ['SAME_DAY', 'HIGH', 'STANDARD'][index % 3],
    status,
    staging_bin: status === 'STAGED' || status === 'SHIPPED' ? `BIN-${String.fromCharCode(65 + (index % 4))}${(index % 8) + 1}` : null,
    courier_name: status === 'STAGED' || status === 'SHIPPED' ? demoCouriers[index % demoCouriers.length] : null,
  }
}

function createInventorySeed(index: number) {
  return {
    sku: `SKU-${randomInt(100, 999)}-${String.fromCharCode(65 + (index % 4))}`,
    product_name: demoProducts[index % demoProducts.length],
    main_warehouse_qty: randomInt(2, 42),
    secondary_warehouse_qty: randomInt(5, 55),
  }
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<'office' | 'warehouse'>('office')
  const [orders, setOrders] = useState<Order[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [transferringInventoryId, setTransferringInventoryId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncState, setSyncState] = useState<'connecting' | 'live' | 'error'>('connecting')
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)

  // State for view transition animations
  const [isFading, setIsFading] = useState(false)

  // State for warehouse pick/pack verification
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [verifiedSku, setVerifiedSku] = useState(false)
  const [labelPrinted, setLabelPrinted] = useState(false)
  const [stagingBinInput, setStagingBinInput] = useState('')
  const [courierInput, setCourierInput] = useState('Express Courier')
  const [exceptions, setExceptions] = useState<ExceptionRecord[]>([])
  const [exceptionsLoaded, setExceptionsLoaded] = useState(false)
  const [exceptionType, setExceptionType] = useState<ExceptionRecord['type']>('Missing stock')
  const [exceptionNotes, setExceptionNotes] = useState('')

  async function ensureDemoWorkflow(orders: Order[]) {
    const usedIds = new Set<string>()
    const updates: Array<{ id: string; payload: Record<string, string> }> = []

    function reserveOrder(status: string, payload: Record<string, string>) {
      const existing = orders.find((order) => order.status === status && !usedIds.has(order.id))
      const fallback = orders.find((order) => !usedIds.has(order.id))
      const target = existing || fallback
      if (!target) return
      usedIds.add(target.id)
      updates.push({ id: target.id, payload })
    }

    for (const status of ['PROCESSING', 'STAGED', 'FLAGGED']) {
      const existing = orders.find((order) => order.status === status)
      if (existing) usedIds.add(existing.id)
    }

    if (!orders.some((order) => order.status === 'PROCESSING')) {
      reserveOrder('PROCESSING', { status: 'PROCESSING' })
    }
    if (!orders.some((order) => order.status === 'STAGED')) {
      reserveOrder('STAGED', { status: 'STAGED', staging_bin: 'BIN-A1', courier_name: 'Express Courier' })
    }
    if (!orders.some((order) => order.status === 'FLAGGED')) {
      reserveOrder('FLAGGED', { status: 'FLAGGED' })
    }

    if (updates.length > 0) {
      const results = await Promise.all(updates.map(({ id, payload }) => supabase.from('orders').update(payload).eq('id', id)))
      const failedUpdate = results.find((result) => result.error)
      if (failedUpdate?.error) alert('Could not prepare demo workflow: ' + failedUpdate.error.message)
    }
  }

  async function fetchData() {
    setSyncState('connecting')
    const [{ data: existingOrders, error: ordersError }, { data: existingInventory, error: inventoryError }] = await Promise.all([
      supabase.from('orders').select('*').limit(MAX_DEMO_ROWS),
      supabase.from('inventory').select('*').limit(MAX_DEMO_ROWS),
    ])

    if (ordersError || inventoryError) {
      setSyncState('error')
      alert(`Could not load Supabase data: ${ordersError?.message || inventoryError?.message}`)
    } else {
      const orders = (existingOrders || []) as Order[]
      const inventory = (existingInventory || []) as InventoryItem[]
      const missingOrders = Array.from({ length: Math.max(0, MAX_DEMO_ROWS - orders.length) }, (_, index) => createOrderSeed(orders.length + index))
      const missingInventory = Array.from({ length: Math.max(0, MAX_DEMO_ROWS - inventory.length) }, (_, index) => createInventorySeed(inventory.length + index))

      if (missingOrders.length > 0) {
        const { error } = await supabase.from('orders').insert(missingOrders)
        if (error) alert('Could not add demo orders: ' + error.message)
      }
      if (missingInventory.length > 0) {
        const { error } = await supabase.from('inventory').insert(missingInventory)
        if (error) alert('Could not add demo inventory: ' + error.message)
      }

      const [{ data: refreshedOrders }, { data: refreshedInventory }] = await Promise.all([
        supabase.from('orders').select('*').limit(MAX_DEMO_ROWS),
        supabase.from('inventory').select('*').limit(MAX_DEMO_ROWS),
      ])

      const loadedOrders = (refreshedOrders || orders) as Order[]
      await ensureDemoWorkflow(loadedOrders)
      const { data: workflowOrders } = await supabase.from('orders').select('*').limit(MAX_DEMO_ROWS)

      const priorityWeights: Record<string, number> = { SAME_DAY: 3, HIGH: 2, STANDARD: 1 }
      setOrders([...((workflowOrders || loadedOrders) as Order[])]
        .sort((a, b) => (priorityWeights[b.priority] || 0) - (priorityWeights[a.priority] || 0) || a.order_number.localeCompare(b.order_number))
        .slice(0, MAX_DEMO_ROWS))
      setInventory([...((refreshedInventory || inventory) as InventoryItem[])]
        .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.sku.localeCompare(b.sku) || a.id.localeCompare(b.id))
        .slice(0, MAX_DEMO_ROWS))
      setSyncState('live')
      setLastSyncedAt(
        new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }).format(new Date()),
      )
    }
    setLoading(false)
  }

  // Handle smooth tab switching with fade animation
  function handleTabChange(newTab: 'office' | 'warehouse') {
    if (newTab === activeTab) return
    setIsFading(true)
    setTimeout(() => {
      setActiveTab(newTab)
      setIsFading(false)
    }, 150)
  }

  useEffect(() => {
    // Supabase is the source of truth; the data is loaded once whenever the page is visited.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData()
    const savedExceptions = window.localStorage.getItem('fulfillment-exceptions')
    if (savedExceptions) {
      try {
        setExceptions(JSON.parse(savedExceptions))
      } catch {
        window.localStorage.removeItem('fulfillment-exceptions')
      }
    }
    setExceptionsLoaded(true)
    const channel = supabase
      .channel('fulfillment-hub-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => fetchData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory' }, () => fetchData())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setSyncState('live')
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setSyncState('error')
      })
    const pollingFallback = window.setInterval(fetchData, 30000)

    return () => {
      window.clearInterval(pollingFallback)
      supabase.removeChannel(channel)
    }
    // fetchData is intentionally invoked once when the page opens and reused by realtime updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!exceptionsLoaded) return
    window.localStorage.setItem('fulfillment-exceptions', JSON.stringify(exceptions))
  }, [exceptions, exceptionsLoaded])

  // Stock Transfer logic
  async function handleTransferStock(id: string, currentMain: number, currentSec: number) {
    if (currentSec <= 0) {
      alert('No available stock in Secondary Warehouse!')
      return
    }

    if (transferringInventoryId) return
    setTransferringInventoryId(id)

    const nextMain = currentMain + 5
    const nextSecondary = Math.max(0, currentSec - 5)
    const { error } = await supabase.from('inventory').update({
      main_warehouse_qty: nextMain,
      secondary_warehouse_qty: nextSecondary,
    }).eq('id', id)

    if (error) {
      alert('Transfer failed: ' + error.message)
    } else {
      setInventory((currentInventory) => currentInventory.map((item) => (
        item.id === id
          ? { ...item, main_warehouse_qty: nextMain, secondary_warehouse_qty: nextSecondary }
          : item
      )))
    }
    setTransferringInventoryId(null)
  }

  // Update order status workflow
  async function updateOrderStatus(id: string, newStatus: string, bin?: string, courier?: string) {
    const updatePayload: Record<string, string> = { status: newStatus }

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
      return
    }

    setSelectedOrder(null)
    setVerifiedSku(false)
    setLabelPrinted(false)
    setStagingBinInput('')
    setExceptionNotes('')
    fetchData()
  }

  function logException(order: Order) {
    const notes = exceptionNotes.trim()
    if (!notes) {
      alert('Add a short note so the next person knows what needs attention.')
      return
    }

    setExceptions((current) => [
      ...current.filter((exception) => exception.orderId !== order.id),
      { orderId: order.id, type: exceptionType, notes, createdAt: new Date().toISOString() },
    ])
    updateOrderStatus(order.id, 'FLAGGED')
  }

  function resolveException(order: Order) {
    setExceptions((current) => current.filter((exception) => exception.orderId !== order.id))
    updateOrderStatus(order.id, 'PROCESSING')
  }

  function openOrder(order: Order) {
    setSelectedOrder(order)
    setVerifiedSku(false)
    setLabelPrinted(false)
    setStagingBinInput('')
    setExceptionNotes('')
  }

  const pendingOrders = orders.filter((o) => o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const priorityOrders = orders.filter((o) => o.priority === 'SAME_DAY' && o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const flaggedOrdersList = orders.filter((o) => o.status === 'FLAGGED')
  const flaggedOrdersCount = flaggedOrdersList.length
  const lowStockCount = inventory.filter((item) => item.main_warehouse_qty < 10).length
  const statusCounts = {
    processing: orders.filter((o) => o.status === 'PROCESSING').length,
    staged: orders.filter((o) => o.status === 'STAGED').length,
    shipped: orders.filter((o) => o.status === 'SHIPPED').length,
  }
  const flowSteps: Array<[string, string, number, string]> = [
    ['01', 'Received', orders.length, '#2563eb'],
    ['02', 'Processing', statusCounts.processing, '#7c3aed'],
    ['03', 'Staged', statusCounts.staged, '#d97706'],
    ['04', 'Shipped', statusCounts.shipped, '#16a34a'],
  ]

  const isStagingValid = verifiedSku && labelPrinted && stagingBinInput.trim().length > 0

  function getStatusTone(status: string) {
    const tones: Record<string, { background: string; color: string }> = {
      PROCESSING: { background: '#ede9fe', color: '#6d28d9' },
      STAGED: { background: '#fef3c7', color: '#92400e' },
      SHIPPED: { background: '#dcfce7', color: '#166534' },
      FLAGGED: { background: '#fee2e2', color: '#b91c1c' },
      CANCELLED: { background: '#f2f4f7', color: '#667085' },
    }
    return tones[status] || { background: '#eef2f6', color: '#344054' }
  }

  function getStatusIcon(status: string) {
    if (status === 'SHIPPED') return <CheckCircle2 size={14} strokeWidth={2.5} />
    if (status === 'STAGED') return <PackageCheck size={14} strokeWidth={2.5} />
    if (status === 'FLAGGED') return <AlertTriangle size={14} strokeWidth={2.5} />
    return <Package size={14} strokeWidth={2.5} />
  }

  return (
    <main className="fulfillment-app"
      style={{
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Helvetica Neue", sans-serif',
        width: '100%',
        maxWidth: '1000px',
        margin: '0 auto',
        padding: '30px',
        boxSizing: 'border-box',
      }}
    >
      {/* Header */}
      <div className="app-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <span style={{ display: 'inline-block', marginBottom: '8px', color: '#2563eb', fontSize: '12px', fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>Operations control center</span>
          <h1 style={{ margin: 0, fontSize: '38px', fontWeight: 700 }}>XYZ Fulfillment Hub</h1>
          <p style={{ margin: '7px 0 0 0', color: '#667085', maxWidth: '620px', lineHeight: 1.5 }}>One shared view for the office team and warehouse floor — from order priority to courier handover.</p>
        </div>
        <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 10px', borderRadius: '999px', background: syncState === 'live' ? '#ecfdf3' : syncState === 'error' ? '#fef3f2' : '#fffaeb', color: syncState === 'live' ? '#027a48' : syncState === 'error' ? '#b42318' : '#b54708', fontSize: '12px', fontWeight: 800 }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'currentColor' }} />
            {syncState === 'live' ? `Live sync${lastSyncedAt ? ` · ${lastSyncedAt}` : ''}` : syncState === 'error' ? 'Sync needs attention' : 'Connecting…'}
          </span>
          <button className="reload-button"
            onClick={fetchData}
            style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ccc', cursor: 'pointer', background: '#fff' }}
          >
            <RefreshCw size={15} strokeWidth={2.4} />
            Reload data
          </button>
        </div>
      </div>

      {/* Fulfillment flow at a glance */}
      <div className="workflow-strip" style={{ display: 'flex', alignItems: 'center', gap: '0', marginBottom: '24px', padding: '16px 20px', border: '1px solid #dbe4f0', borderRadius: '12px', background: 'rgba(255, 255, 255, 0.82)', boxShadow: '0 8px 24px rgba(30, 64, 175, 0.06)', overflowX: 'auto' }}>
        {flowSteps.map(([step, label, count, color], index) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', minWidth: '155px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ display: 'grid', placeItems: 'center', width: '30px', height: '30px', borderRadius: '50%', background: `${color}15`, color, fontSize: '11px', fontWeight: 800 }}>{step}</span>
              <div>
                <div style={{ color: '#667085', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
                <strong style={{ color: '#172033', fontSize: '18px' }}>{count}</strong>
              </div>
            </div>
            {index < 3 && <ArrowRight className="workflow-arrow" size={18} strokeWidth={2} />}
          </div>
        ))}
        <div style={{ marginLeft: 'auto', minWidth: '145px', paddingLeft: '18px', borderLeft: '1px solid #e4e7ec' }}>
          <div style={{ color: '#667085', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>At risk</div>
          <strong style={{ color: flaggedOrdersCount || lowStockCount ? '#dc2626' : '#16a34a', fontSize: '18px' }}>{flaggedOrdersCount + lowStockCount}</strong>
          <span style={{ marginLeft: '5px', color: '#667085', fontSize: '12px' }}>issues / low stock</span>
        </div>
      </div>

      {/* Role Navigation Toggle */}
      <div className="role-switcher" style={{ display: 'flex', gap: '10px', marginBottom: '25px', width: '100%' }}>
        <button
          onClick={() => handleTabChange('office')}
          style={{
            flex: 1,
            padding: '12px 20px',
            borderRadius: '6px',
            border: 'none',
            background: activeTab === 'office' ? '#111827' : '#f3f4f6',
            color: activeTab === 'office' ? '#fff' : '#374151',
            cursor: 'pointer',
            fontWeight: 'bold',
            textAlign: 'center',
            transition: 'all 0.2s ease-in-out',
          }}
        >
          <Building2 size={17} strokeWidth={2.2} />
          Office view <span>(Management)</span>
        </button>
        <button
          onClick={() => handleTabChange('warehouse')}
          style={{
            flex: 1,
            padding: '12px 20px',
            borderRadius: '6px',
            border: 'none',
            background: activeTab === 'warehouse' ? '#111827' : '#f3f4f6',
            color: activeTab === 'warehouse' ? '#fff' : '#374151',
            cursor: 'pointer',
            fontWeight: 'bold',
            textAlign: 'center',
            transition: 'all 0.2s ease-in-out',
          }}
        >
          <Warehouse size={17} strokeWidth={2.2} />
          Warehouse view <span>(Pick, pack & stage)</span>
        </button>
      </div>

      {/* Metrics Header */}
      <div className="metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '15px', marginBottom: '30px', width: '100%' }}>
        <div className="metric-card metric-card-orders" style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <Package size={19} className="metric-icon" />
          <span style={{ color: '#6b7280', fontSize: '14px' }}>Total Pending Orders</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0' }}>{pendingOrders}</p>
        </div>
        <div className="metric-card metric-card-priority" style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <Send size={19} className="metric-icon" />
          <span style={{ color: '#dc2626', fontSize: '14px', fontWeight: '500' }}>Priority / Same-Day SLA</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0', color: '#dc2626' }}>{priorityOrders}</p>
        </div>
        <div className="metric-card metric-card-issues" style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <AlertTriangle size={19} className="metric-icon" />
          <span style={{ color: '#6b7280', fontSize: '14px' }}>Active Issues / Flagged</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0' }}>{flaggedOrdersCount}</p>
        </div>
        <div className="metric-card metric-card-stock" style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <ArrowDownToLine size={19} className="metric-icon" />
          <span style={{ color: '#d97706', fontSize: '14px', fontWeight: 500 }}>Main Hub Low Stock</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0', color: lowStockCount ? '#d97706' : '#16a34a' }}>{lowStockCount}</p>
        </div>
      </div>

      {/* VIEW CONTAINER WITH SMOOTH DISSOLVE TRANSITION */}
      <div
        style={{
          width: '100%',
          opacity: isFading ? 0 : 1,
          transform: isFading ? 'translateY(4px)' : 'translateY(0)',
          transition: 'opacity 0.2s ease-in-out, transform 0.2s ease-in-out',
        }}
      >
        {/* OFFICE VIEW CONTENT */}
        {activeTab === 'office' && (
          <div style={{ width: '100%' }}>
            {/* Issue Resolution Drawer for Office Managers */}
            {flaggedOrdersCount > 0 && (
              <div className="exception-panel" style={{ border: '2px solid #dc2626', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fef2f2', boxSizing: 'border-box' }}>
                <h2 className="section-heading" style={{ marginTop: 0, fontSize: '18px', color: '#dc2626' }}><AlertTriangle size={19} /> Active exceptions & flagged issues ({flaggedOrdersCount})</h2>
                <table className="mobile-card-table exception-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #fca5a5' }}>
                      <th style={{ padding: '8px' }}>Order #</th>
                      <th style={{ padding: '8px' }}>Customer</th>
                      <th style={{ padding: '8px' }}>Priority</th>
                      <th style={{ padding: '8px' }}>Exception</th>
                      <th style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flaggedOrdersList.map((o) => (
                      <tr key={o.id} style={{ borderBottom: '1px solid #fee2e2' }}>
                        <td data-label="Order #" style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                        <td data-label="Customer" style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                        <td data-label="Priority" style={{ padding: '10px 8px' }}>{o.priority}</td>
                        <td data-label="Exception" style={{ padding: '10px 8px' }}>
                          {exceptions.find((exception) => exception.orderId === o.id)?.type || 'Needs details'}
                          <div style={{ color: '#7f1d1d', fontSize: '12px', marginTop: '3px' }}>
                            {exceptions.find((exception) => exception.orderId === o.id)?.notes || 'Add a note when resolving this exception.'}
                          </div>
                        </td>
                        <td data-label="Action" style={{ padding: '10px 8px', display: 'flex', gap: '8px' }}>
                          <button
                            onClick={() => resolveException(o)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            <Check size={15} strokeWidth={2.5} /> Mark resolved
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Multi-Location Inventory */}
            <div className="surface-card" style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fff', boxSizing: 'border-box' }}>
              <h2 className="section-heading" style={{ marginTop: 0, fontSize: '18px' }}><Package size={19} /> Multi-location inventory management</h2>
              {loading ? (
                <p>Loading inventory...</p>
              ) : (
                <table className="mobile-card-table inventory-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #eee' }}>
                      <th style={{ padding: '8px' }}>SKU</th>
                      <th style={{ padding: '8px' }}>Product</th>
                      <th style={{ padding: '8px' }}>Main Hub Stock</th>
                      <th style={{ padding: '8px' }}>Secondary Hub Stock</th>
                      <th style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                        <td data-label="SKU" style={{ padding: '10px 8px', fontWeight: 'bold' }}>{item.sku}</td>
                        <td data-label="Product" style={{ padding: '10px 8px' }}>{item.product_name}</td>
                        <td data-label="Main Hub Stock" style={{ padding: '10px 8px', color: item.main_warehouse_qty < 10 ? '#dc2626' : '#111827', fontWeight: item.main_warehouse_qty < 10 ? 'bold' : 'normal' }}>
                          {item.main_warehouse_qty} units
                        </td>
                        <td data-label="Secondary Hub Stock" style={{ padding: '10px 8px' }}>{item.secondary_warehouse_qty} units</td>
                        <td data-label="Action" style={{ padding: '10px 8px' }}>
                          <button className="icon-button"
                            onClick={() => handleTransferStock(item.id, item.main_warehouse_qty, item.secondary_warehouse_qty)}
                            disabled={transferringInventoryId !== null}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            <ArrowDownToLine size={15} strokeWidth={2.5} /> Transfer 5 to main
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Master Orders Table */}
            <div className="surface-card" style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff', boxSizing: 'border-box' }}>
              <h2 className="section-heading" style={{ marginTop: 0, fontSize: '18px' }}><ClipboardCheck size={19} /> All master orders (SLA prioritized)</h2>
              <table className="mobile-card-table orders-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ padding: '8px' }}>Order #</th>
                    <th style={{ padding: '8px' }}>Customer</th>
                    <th style={{ padding: '8px' }}>Priority</th>
                    <th style={{ padding: '8px' }}>Staging Bin</th>
                    <th style={{ padding: '8px' }}>Courier</th>
                    <th style={{ padding: '8px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                      <td data-label="Order #" style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                      <td data-label="Customer" style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                      <td data-label="Priority" style={{ padding: '10px 8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                          {o.priority}
                        </span>
                      </td>
                      <td data-label="Staging Bin" style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                      <td data-label="Courier" style={{ padding: '10px 8px', color: '#667085' }}>{o.courier_name || 'To be selected'}</td>
                      <td data-label="Status" style={{ padding: '10px 8px' }}>
                        <span style={{ ...getStatusTone(o.status), padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>
                          {getStatusIcon(o.status)} {o.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* WAREHOUSE VIEW CONTENT */}
        {activeTab === 'warehouse' && (
          <div className="surface-card warehouse-panel" style={{ width: '100%', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff', boxSizing: 'border-box' }}>
            <h2 className="section-heading" style={{ marginTop: 0, fontSize: '20px' }}><Warehouse size={20} /> Tactile warehouse workstation</h2>

            {selectedOrder ? (
              /* Pick & Pack SKU Verification Drawer */
              <div style={{ border: '2px solid #2563eb', padding: '20px', borderRadius: '8px', background: '#f8fafc', boxSizing: 'border-box' }}>
                <h3 style={{ marginTop: 0 }}>Processing Order: {selectedOrder.order_number}</h3>
                <p>Customer: <strong>{selectedOrder.customer_name}</strong> | Priority: <strong>{selectedOrder.priority}</strong></p>

                {selectedOrder.status === 'FLAGGED' && (
                  <div style={{ margin: '20px 0', padding: '15px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '6px' }}>
                    <h4 style={{ margin: '0 0 10px 0', color: '#9a3412' }}>Exception in progress</h4>
                    <p style={{ margin: '0 0 8px 0' }}><strong>{exceptions.find((exception) => exception.orderId === selectedOrder.id)?.type || 'Uncategorized issue'}</strong></p>
                    <p style={{ margin: 0 }}>{exceptions.find((exception) => exception.orderId === selectedOrder.id)?.notes || 'No notes recorded yet.'}</p>
                  </div>
                )}

                {selectedOrder.status !== 'FLAGGED' && <>
                  <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                  <h4 style={{ margin: '0 0 10px 0' }}>Step 1: Pick, verify & label</h4>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '16px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={verifiedSku}
                      onChange={(e) => setVerifiedSku(e.target.checked)}
                      style={{ width: '20px', height: '20px' }}
                    />
                    SKU and variant verified for {selectedOrder.order_number}
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px', fontSize: '16px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={labelPrinted}
                      onChange={(e) => setLabelPrinted(e.target.checked)}
                      style={{ width: '20px', height: '20px' }}
                    />
                    Shipping label printed and attached
                  </label>
                  </div>

                  <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
                  <h4 style={{ margin: '0 0 10px 0' }}>Step 2: Assign Staging Location & Courier</h4>
                  <div className="warehouse-form-row" style={{ display: 'flex', gap: '15px' }}>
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
                </>}

                {selectedOrder.status !== 'FLAGGED' && (
                  <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #fecaca', borderRadius: '6px' }}>
                    <h4 style={{ margin: '0 0 10px 0', color: '#991b1b' }}>Log an exception</h4>
                    <div className="exception-form-row" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <select value={exceptionType} onChange={(e) => setExceptionType(e.target.value as ExceptionRecord['type'])} style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc' }}>
                        <option>Missing stock</option>
                        <option>Wrong variant</option>
                        <option>Damaged item</option>
                        <option>Missed courier pickup</option>
                        <option>Other</option>
                      </select>
                      <input type="text" placeholder="What happened and what is needed?" value={exceptionNotes} onChange={(e) => setExceptionNotes(e.target.value)} style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', flex: 1, minWidth: '240px' }} />
                    </div>
                  </div>
                )}

                <div className="warehouse-actions" style={{ display: 'flex', gap: '10px' }}>
                  {selectedOrder.status === 'FLAGGED' ? (
                    <button className="icon-button"
                      onClick={() => resolveException(selectedOrder)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      <CheckCircle2 size={16} strokeWidth={2.5} /> Mark exception resolved
                    </button>
                  ) : (
                    <button
                      disabled={!isStagingValid}
                      onClick={() => updateOrderStatus(selectedOrder.id, 'STAGED', stagingBinInput, courierInput)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: isStagingValid ? '#16a34a' : '#cbd5e1', color: '#fff', cursor: isStagingValid ? 'pointer' : 'not-allowed', fontWeight: 'bold' }}
                    >
                      <CheckCircle2 size={16} strokeWidth={2.5} /> Confirm staging
                    </button>
                  )}
                  {selectedOrder.status !== 'FLAGGED' && (
                    <button
                      onClick={() => logException(selectedOrder)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      <AlertTriangle size={15} strokeWidth={2.5} /> Log exception
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setSelectedOrder(null)
                      setVerifiedSku(false)
                      setLabelPrinted(false)
                      setStagingBinInput('')
                      setExceptionNotes('')
                    }}
                    style={{ padding: '10px 20px', borderRadius: '6px', border: '1px solid #ccc', background: '#fff', cursor: 'pointer' }}
                  >
                    <X size={15} strokeWidth={2.5} /> Cancel
                  </button>
                </div>
              </div>
            ) : (
              /* Queue Table */
              <table className="mobile-card-table warehouse-queue-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eee' }}>
                    <th style={{ padding: '8px' }}>Order #</th>
                    <th style={{ padding: '8px' }}>Priority</th>
                    <th style={{ padding: '8px' }}>Status</th>
                    <th style={{ padding: '8px' }}>Staging Bin</th>
                    <th style={{ padding: '8px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                      <td data-label="Order #" style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                      <td data-label="Priority" style={{ padding: '10px 8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                          {o.priority}
                        </span>
                      </td>
                      <td data-label="Status" style={{ padding: '10px 8px' }}>
                        <span style={{ ...getStatusTone(o.status), padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, letterSpacing: '0.04em' }}>{getStatusIcon(o.status)} {o.status}</span>
                      </td>
                      <td data-label="Staging Bin" style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                      <td data-label="Action" style={{ padding: '10px 8px' }}>
                        {o.status === 'STAGED' ? (
                          <button
                            onClick={() => updateOrderStatus(o.id, 'SHIPPED')}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            <Send size={15} strokeWidth={2.5} /> Courier handover
                          </button>
                        ) : o.status === 'SHIPPED' ? (
                          <span className="completed-action" style={{ padding: '6px 12px', color: '#166534', fontWeight: 'bold', fontSize: '12px' }}><CheckCircle2 size={15} /> Completed</span>
                        ) : o.status === 'CANCELLED' ? (
                          <span style={{ padding: '6px 12px', color: '#6b7280', fontWeight: 'bold', fontSize: '12px' }}>Cancelled</span>
                        ) : o.status === 'FLAGGED' ? (
                          <button
                            onClick={() => openOrder(o)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            <Search size={15} strokeWidth={2.5} /> Review exception
                          </button>
                        ) : (
                          <button
                            onClick={() => openOrder(o)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            <PackageCheck size={15} strokeWidth={2.5} /> Pick & pack order
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </main>
  )
}