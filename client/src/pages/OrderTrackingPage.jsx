import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bike, Check, Clock, MapPin, RotateCcw, XCircle } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';

export default function OrderTrackingPage() {
  const { id } = useParams();
  const { setCart, toast } = useApp();
  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const load = () => {
      apiFetch(`/api/orders/${id}`)
        .then((d) => {
          if (active) {
            setOrder(d.order);
            setError('');
          }
        })
        .catch((err) => {
          if (active) setError(err.message || 'Order not found.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);

  if (loading) {
    return (
      <div className="menu-container">
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="empty-state">
        <h2>Order not found</h2>
        <p>{error}</p>
        <Link to="/orders" className="btn btn-primary">
          Back to My Orders
        </Link>
      </div>
    );
  }

  const handleCancel = async () => {
    try {
      const data = await apiFetch(`/api/orders/${order.id}/cancel`, { method: 'POST' });
      setOrder(data.order);
      toast('Order cancelled.', 'default');
    } catch (err) {
      toast(err.message || 'Could not cancel order.', 'error');
    }
  };

  const handleReorder = async () => {
    try {
      const data = await apiFetch(`/api/orders/${order.id}/reorder`, { method: 'POST' });
      setCart(data);
      toast('Items added back to cart!', 'success');
      navigate('/checkout');
    } catch (err) {
      toast(err.message || 'Could not reorder.', 'error');
    }
  };

  return (
    <div className="menu-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
        <div>
          <span className={`status-pill ${order.currentStatus}`}>
            {order.currentStatus.replaceAll('_', ' ')}
          </span>
          <h1 className="section-title" style={{ marginTop: 8 }}>
            Order {order.id}
          </h1>
          <p className="section-subtitle">
            {order.restaurant.name} · Placed {new Date(order.createdAt).toLocaleString()}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          {order.canCancel && (
            <button type="button" className="btn btn-danger-outline" onClick={handleCancel}>
              <XCircle size={16} /> Cancel Order
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={handleReorder}>
            <RotateCcw size={16} /> Reorder
          </button>
        </div>
      </div>

      <div className="checkout-grid" style={{ gridTemplateColumns: '1.15fr 0.85fr' }}>
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="panel-title" style={{ margin: 0 }}>
              <Clock size={19} color="#fc8019" /> Live Order Status
            </h2>
            {order.currentStatus !== 'CANCELLED' && order.currentStatus !== 'DELIVERED' && (
              <strong style={{ color: 'var(--veg)', fontSize: 14 }}>
                ETA ~{order.etaMinutes} mins
              </strong>
            )}
          </div>

          {order.currentStatus === 'CANCELLED' ? (
            <div className="error-banner" style={{ marginTop: 16 }}>
              This order was cancelled. No payment was processed.
            </div>
          ) : (
            <div className="timeline">
              {order.steps.map((step, idx) => {
                const done = idx < order.stepIndex;
                const active = idx === order.stepIndex;
                return (
                  <div
                    key={step.key}
                    className={`timeline-step ${done ? 'done' : ''} ${active ? 'active' : ''}`}
                  >
                    <div className="timeline-dot">
                      {done || active ? <Check size={14} /> : idx + 1}
                    </div>
                    <div>
                      <h4>{step.label}</h4>
                      <p>{step.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {order.currentStatus !== 'CANCELLED' && order.deliveryPartner && (
            <div
              style={{
                borderTop: '1px solid var(--border)',
                marginTop: 18,
                paddingTop: 16,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'var(--brand-soft)',
                  color: 'var(--brand)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <Bike size={22} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>
                  {order.deliveryPartner.name} (★ {order.deliveryPartner.rating})
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Simulated delivery partner · {order.deliveryPartner.vehicle}
                </div>
              </div>
            </div>
          )}

          <div className="demo-note">
            Tracking auto-refreshes every 5 seconds and advances through stages automatically for
            demonstration (Placed → Confirmed → Preparing → Out for Delivery → Delivered).
          </div>
        </div>

        <div>
          <div className="panel">
            <h2 className="panel-title">
              <MapPin size={18} color="#fc8019" /> Delivery Details
            </h2>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              <strong>{order.address.label}</strong>
              <br />
              {order.address.flatNo}, {order.address.street}
              {order.address.landmark ? `, ${order.address.landmark}` : ''}
              <br />
              {order.address.city} – {order.address.pincode}
            </p>
            <div style={{ marginTop: 12, fontSize: 13, color: 'var(--text-muted)' }}>
              Payment: <strong>{order.paymentMethod}</strong> ({order.paymentStatus.replaceAll('_', ' ')})
            </div>
          </div>

          <div className="panel">
            <h2 className="panel-title">Order Receipt</h2>
            {order.items.map((item) => (
              <div
                key={item.itemId}
                style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 14 }}
              >
                <span>
                  {item.quantity} × {item.name}
                </span>
                <strong>₹{item.price * item.quantity}</strong>
              </div>
            ))}
            <div style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12 }}>
              <div className="bill-row">
                <span>Item Total</span>
                <span>₹{order.bill.itemTotal}</span>
              </div>
              <div className="bill-row">
                <span>
                  {order.fulfillmentMethod === 'PICKUP'
                    ? 'Self-Pickup + Platform + GST'
                    : 'Delivery + Charges + Platform + GST'}
                </span>
                <span>
                  ₹
                  {(order.bill.deliveryFee || 0) +
                    (order.bill.distanceFee || 0) +
                    (order.bill.timeFee || 0) +
                    (order.bill.demandFee || 0) +
                    (order.bill.platformFee || 0) +
                    (order.bill.gst || 0)}
                </span>
              </div>
              {order.bill.discount > 0 && (
                <div className="bill-row discount">
                  <span>Discount ({order.bill.appliedCoupon?.code})</span>
                  <span>− ₹{order.bill.discount}</span>
                </div>
              )}
              <div className="bill-row total">
                <span>Total</span>
                <span>₹{order.bill.toPay}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
