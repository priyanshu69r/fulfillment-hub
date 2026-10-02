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

export default function Home() {
  const [activeTab, setActiveTab] = useState<'office' | 'warehouse'>('office')
  const [orders, setOrders] = useState<Order[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [loading, setLoading] = useState(true)

  // State for view transition animations
  const [isFading, setIsFading] = useState(false)

  // State for warehouse pick/pack verification
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [verifiedSku, setVerifiedSku] = useState(false)
  const [stagingBinInput, setStagingBinInput] = useState('')
  const [courierInput, setCourierInput] = useState('Express Courier')
  const [exceptions, setExceptions] = useState<ExceptionRecord[]>([])
  const [exceptionsLoaded, setExceptionsLoaded] = useState(false)
  const [exceptionType, setExceptionType] = useState<ExceptionRecord['type']>('Missing stock')
  const [exceptionNotes, setExceptionNotes] = useState('')

  // Priority weight map for SLA sorting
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
    // This effect intentionally hydrates browser state and starts the polling subscription.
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
    const interval = setInterval(() => {
      fetchData()
    }, 5000)

    return () => clearInterval(interval)
    // fetchData is stable for this screen's lifetime and the interval is intentionally mounted once.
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

    const { error } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', id)

    if (error) {
      alert('Failed to update status: ' + error.message)
    } else {
      setSelectedOrder(null)
      setVerifiedSku(false)
      setStagingBinInput('')
      setExceptionNotes('')
      fetchData()
    }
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

  const pendingOrders = orders.filter((o) => o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const priorityOrders = orders.filter((o) => o.priority === 'SAME_DAY' && o.status !== 'SHIPPED' && o.status !== 'CANCELLED').length
  const flaggedOrdersList = orders.filter((o) => o.status === 'FLAGGED')
  const flaggedOrdersCount = flaggedOrdersList.length

  const isStagingValid = verifiedSku && stagingBinInput.trim().length > 0

  return (
    <main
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '38px', fontWeight: 700 }}>XYZ Fulfillment Hub</h1>
          <p style={{ margin: '5px 0 0 0', color: '#666' }}>Order, Inventory & Courier Operations Control Center</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', color: '#16a34a', fontWeight: 'bold' }}>● Auto-Sync Active (5s)</span>
          <button
            onClick={fetchData}
            style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #ccc', cursor: 'pointer', background: '#fff' }}
          >
            Refresh Now
          </button>
        </div>
      </div>

      {/* Role Navigation Toggle */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '25px', width: '100%' }}>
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
          🏢 Office View (Management)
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
          📦 Warehouse View (Pick, Pack & Stage)
        </button>
      </div>

      {/* Metrics Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px', marginBottom: '30px', width: '100%' }}>
        <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <span style={{ color: '#6b7280', fontSize: '14px' }}>Total Pending Orders</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0' }}>{pendingOrders}</p>
        </div>
        <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <span style={{ color: '#dc2626', fontSize: '14px', fontWeight: '500' }}>Priority / Same-Day SLA</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0', color: '#dc2626' }}>{priorityOrders}</p>
        </div>
        <div style={{ padding: '20px', border: '1px solid #e5e7eb', borderRadius: '8px', background: '#fff', boxSizing: 'border-box' }}>
          <span style={{ color: '#6b7280', fontSize: '14px' }}>Active Issues / Flagged</span>
          <p style={{ fontSize: '32px', fontWeight: 'bold', margin: '10px 0 0 0' }}>{flaggedOrdersCount}</p>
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
              <div style={{ border: '2px solid #dc2626', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fef2f2', boxSizing: 'border-box' }}>
                <h2 style={{ marginTop: 0, fontSize: '18px', color: '#dc2626' }}>⚠️ Active Exceptions & Flagged Issues ({flaggedOrdersCount})</h2>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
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
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                        <td style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                        <td style={{ padding: '10px 8px' }}>{o.priority}</td>
                        <td style={{ padding: '10px 8px' }}>
                          {exceptions.find((exception) => exception.orderId === o.id)?.type || 'Needs details'}
                          <div style={{ color: '#7f1d1d', fontSize: '12px', marginTop: '3px' }}>
                            {exceptions.find((exception) => exception.orderId === o.id)?.notes || 'Add a note when resolving this exception.'}
                          </div>
                        </td>
                        <td style={{ padding: '10px 8px', display: 'flex', gap: '8px' }}>
                          <button
                            onClick={() => resolveException(o)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Mark Resolved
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

            {/* Multi-Location Inventory */}
            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '30px', background: '#fff', boxSizing: 'border-box' }}>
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
                      <th style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                        <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{item.sku}</td>
                        <td style={{ padding: '10px 8px' }}>{item.product_name}</td>
                        <td style={{ padding: '10px 8px', color: item.main_warehouse_qty < 10 ? '#dc2626' : '#111827', fontWeight: item.main_warehouse_qty < 10 ? 'bold' : 'normal' }}>
                          {item.main_warehouse_qty} units
                        </td>
                        <td style={{ padding: '10px 8px' }}>{item.secondary_warehouse_qty} units</td>
                        <td style={{ padding: '10px 8px' }}>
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

            {/* Master Orders Table */}
            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff', boxSizing: 'border-box' }}>
              <h2 style={{ marginTop: 0, fontSize: '18px' }}>All Master Orders (SLA Prioritized)</h2>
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
                  {orders.map((o) => (
                    <tr key={o.id} style={{ borderBottom: '1px solid #f9f9f9' }}>
                      <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                      <td style={{ padding: '10px 8px' }}>{o.customer_name}</td>
                      <td style={{ padding: '10px 8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                          {o.priority}
                        </span>
                      </td>
                      <td style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                      <td style={{ padding: '10px 8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.status === 'FLAGGED' ? '#dc2626' : '#000', color: '#fff' }}>
                          {o.status}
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
          <div style={{ width: '100%', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fff', boxSizing: 'border-box' }}>
            <h2 style={{ marginTop: 0, fontSize: '20px' }}>Tactile Warehouse Workstation</h2>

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
                </>}

                {selectedOrder.status !== 'FLAGGED' && (
                  <div style={{ margin: '20px 0', padding: '15px', background: '#fff', border: '1px solid #fecaca', borderRadius: '6px' }}>
                    <h4 style={{ margin: '0 0 10px 0', color: '#991b1b' }}>Log an exception</h4>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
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

                <div style={{ display: 'flex', gap: '10px' }}>
                  {selectedOrder.status === 'FLAGGED' ? (
                    <button
                      onClick={() => resolveException(selectedOrder)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      Mark Exception Resolved
                    </button>
                  ) : (
                    <button
                      disabled={!isStagingValid}
                      onClick={() => updateOrderStatus(selectedOrder.id, 'STAGED', stagingBinInput, courierInput)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: isStagingValid ? '#16a34a' : '#cbd5e1', color: '#fff', cursor: isStagingValid ? 'pointer' : 'not-allowed', fontWeight: 'bold' }}
                    >
                      Confirm Staging
                    </button>
                  )}
                  {selectedOrder.status !== 'FLAGGED' && (
                    <button
                      onClick={() => logException(selectedOrder)}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      Log Exception
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedOrder(null)}
                    style={{ padding: '10px 20px', borderRadius: '6px', border: '1px solid #ccc', background: '#fff', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              /* Queue Table */
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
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
                      <td style={{ padding: '10px 8px', fontWeight: 'bold' }}>{o.order_number}</td>
                      <td style={{ padding: '10px 8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '12px', background: o.priority === 'SAME_DAY' ? '#fee2e2' : '#f3f4f6', color: o.priority === 'SAME_DAY' ? '#dc2626' : '#374151', fontWeight: 'bold' }}>
                          {o.priority}
                        </span>
                      </td>
                      <td style={{ padding: '10px 8px' }}>{o.status}</td>
                      <td style={{ padding: '10px 8px' }}>{o.staging_bin || '-'}</td>
                      <td style={{ padding: '10px 8px' }}>
                        {o.status === 'STAGED' ? (
                          <button
                            onClick={() => updateOrderStatus(o.id, 'SHIPPED')}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Courier Handover (Ship)
                          </button>
                        ) : o.status === 'SHIPPED' ? (
                          <span style={{ padding: '6px 12px', color: '#166534', fontWeight: 'bold', fontSize: '12px' }}>✓ Completed</span>
                        ) : o.status === 'CANCELLED' ? (
                          <span style={{ padding: '6px 12px', color: '#6b7280', fontWeight: 'bold', fontSize: '12px' }}>Cancelled</span>
                        ) : o.status === 'FLAGGED' ? (
                          <button
                            onClick={() => setSelectedOrder(o)}
                            style={{ padding: '6px 12px', borderRadius: '4px', border: 'none', background: '#dc2626', color: '#fff', cursor: 'pointer', fontSize: '12px' }}
                          >
                            Review Exception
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