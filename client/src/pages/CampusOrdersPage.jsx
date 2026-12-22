import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Package } from 'lucide-react';
import { apiFetch } from '../api/client';

export default function CampusOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/campus/orders')
      .then((d) => setOrders(d.orders || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="menu-container">
      <div style={{ marginBottom: 16 }}>
        <Link to="/campus-drop" className="btn btn-ghost" style={{ paddingLeft: 0 }}>
          <ArrowLeft size={16} /> Back to Campus Drop
        </Link>
      </div>
      <h1 className="section-title" style={{ marginBottom: 4 }}>
        My Campus Drops
      </h1>
      <p className="section-subtitle" style={{ marginBottom: 22 }}>
        Timed hostel-gate drop orders with sealed bag codes &amp; handover status.
      </p>

      {loading ? (
        <div className="skeleton" style={{ height: 150 }} />
      ) : orders.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Package size={30} />
          </div>
          <h2>No hostel drops yet</h2>
          <p>Pick a Lunch or Dinner drop slot and get meals under budget at your hostel gate.</p>
          <Link to="/campus-drop" className="btn btn-primary">
            Explore Campus Drop
          </Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {orders.map((order) => (
            <Link key={order.id} to={`/campus-drop/orders/${order.id}`} className="panel panel-link" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <span className={`status-pill ${order.status === 'COLLECTED' ? 'DELIVERED' : order.status === 'CANCELLED' || order.status === 'MISSED_PICKUP' ? 'CANCELLED' : ''}`}>
                      {order.status.replaceAll('_', ' ')}
                    </span>
                    <code style={{ fontWeight: 800, color: '#c2410c', background: 'var(--brand-soft)', padding: '3px 8px', borderRadius: 6 }}>
                      BAG {order.bagCode}
                    </code>
                  </div>
                  <h3 style={{ margin: '0 0 4px' }}>{order.slotLabel} · {order.id}</h3>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {order.hostel.name} · {order.restaurants.join(', ')}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 8 }}>
                    {order.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>₹{order.bill.toPay}</div>
                  <div style={{ fontSize: 12, color: 'var(--veg)', fontWeight: 700 }}>
                    Saved ₹{order.bill.studentSavings} vs solo
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
