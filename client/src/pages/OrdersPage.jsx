import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, RotateCcw } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

export default function OrdersPage() {
  const { user, openAuth, setCart, toast } = useApp();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    apiFetch('/api/orders')
      .then((d) => setOrders(d.orders || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) {
    return (
      <div className="empty-state" style={{ paddingTop: 90 }}>
        <div className="empty-state-icon">
          <Package size={30} />
        </div>
        <h2>Sign in to see your orders</h2>
        <p>View past orders, track active deliveries, and reorder in one click.</p>
        <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
          Sign In
        </button>
      </div>
    );
  }

  const handleReorder = async (orderId) => {
    try {
      const data = await apiFetch(`/api/orders/${orderId}/reorder`, { method: 'POST' });
      setCart(data);
      toast('Cart restored!', 'success');
      navigate('/checkout');
    } catch (err) {
      toast(err.message || 'Could not reorder.', 'error');
    }
  };

  return (
    <div className="menu-container">
      <h1 className="section-title" style={{ marginBottom: 6 }}>
        My Orders
      </h1>
      <p className="section-subtitle" style={{ marginBottom: 24 }}>
        All orders persisted on the backend for {user.name}.
      </p>

      {loading ? (
        <div className="skeleton" style={{ height: 150 }} />
      ) : orders.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Package size={30} />
          </div>
          <h2>No orders yet</h2>
          <p>When you place an order, it will appear here with live tracking status.</p>
          <Link to="/restaurants" className="btn btn-primary">
            Explore Restaurants
          </Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 16 }}>
          {orders.map((order) => (
            <div key={order.id} className="panel" style={{ marginBottom: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 14,
                  flexWrap: 'wrap',
                  paddingBottom: 14,
                  borderBottom: '1px solid var(--border)',
                  marginBottom: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <SafeImage
                    src={order.restaurant.image}
                    alt={order.restaurant.name}
                    style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover' }}
                  />
                  <div>
                    <h3 style={{ margin: '0 0 3px', fontSize: 17 }}>{order.restaurant.name}</h3>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {order.restaurant.area}, {order.restaurant.city} · {order.id}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {new Date(order.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>
                <span className={`status-pill ${order.currentStatus}`} style={{ height: 'fit-content' }}>
                  {order.currentStatus.replaceAll('_', ' ')}
                </span>
              </div>

              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 14 }}>
                {order.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <strong style={{ fontSize: 16 }}>Total Paid: ₹{order.bill.toPay}</strong>
                <div style={{ display: 'flex', gap: 10 }}>
                  <Link to={`/orders/${order.id}`} className="btn btn-outline" style={{ padding: '8px 14px' }}>
                    Track / Details
                  </Link>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '8px 14px' }}
                    onClick={() => handleReorder(order.id)}
                  >
                    <RotateCcw size={15} /> Reorder
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
