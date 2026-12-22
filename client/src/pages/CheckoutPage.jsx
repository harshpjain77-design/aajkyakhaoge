import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Banknote,
  Briefcase,
  CreditCard,
  Home,
  MapPin,
  Plus,
  ShoppingBag,
  Smartphone,
  Tag,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';

const PAYMENT_OPTIONS = [
  { id: 'UPI', label: 'UPI (GPay / PhonePe)', icon: Smartphone },
  { id: 'CARD', label: 'Credit / Debit Card', icon: CreditCard },
  { id: 'WALLET', label: 'Wallets', icon: Wallet },
  { id: 'COD', label: 'Pay on Delivery', icon: Banknote },
];

export default function CheckoutPage() {
  const {
    user,
    cart,
    setCart,
    openAuth,
    updateCartQuantity,
    clearCart,
    applyCoupon,
    removeCoupon,
    toast,
  } = useApp();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    flatNo: '',
    street: '',
    landmark: '',
    city: 'Bengaluru',
    pincode: '',
  });
  const [addrError, setAddrError] = useState('');

  const [coupons, setCoupons] = useState([]);
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');

  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [instructions, setInstructions] = useState('');
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    apiFetch('/api/restaurants/meta/coupons')
      .then((d) => setCoupons(d.coupons || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch('/api/addresses')
      .then((d) => {
        const list = d.addresses || [];
        setAddresses(list);
        if (list.length > 0) setSelectedAddressId((prev) => prev || list[0].id);
      })
      .catch(() => {});
  }, [user]);

  if (!user) {
    return (
      <div className="empty-state" style={{ paddingTop: 90 }}>
        <div className="empty-state-icon">
          <ShoppingBag size={30} />
        </div>
        <h2>Sign in to view your cart</h2>
        <p>Your cart, saved addresses, and order history are tied securely to your account.</p>
        <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
          Sign In / Create Account
        </button>
      </div>
    );
  }

  if (!cart.items || cart.items.length === 0) {
    return (
      <div className="empty-state" style={{ paddingTop: 90 }}>
        <div className="empty-state-icon">
          <ShoppingBag size={30} />
        </div>
        <h2>Your cart is empty</h2>
        <p>You can go to the home page to browse top restaurants and add delicious dishes.</p>
        <Link to="/restaurants" className="btn btn-primary">
          See Restaurants Near You
        </Link>
      </div>
    );
  }

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setAddrError('');
    try {
      const data = await apiFetch('/api/addresses', { method: 'POST', body: addrForm });
      setAddresses((prev) => [data.address, ...prev]);
      setSelectedAddressId(data.address.id);
      setShowAddressForm(false);
      setAddrForm({ label: 'Home', flatNo: '', street: '', landmark: '', city: 'Bengaluru', pincode: '' });
      toast('Address saved!', 'success');
    } catch (err) {
      setAddrError(err.message || 'Could not save address.');
    }
  };

  const handleDeleteAddress = async (id) => {
    try {
      await apiFetch(`/api/addresses/${id}`, { method: 'DELETE' });
      const next = addresses.filter((a) => a.id !== id);
      setAddresses(next);
      if (selectedAddressId === id) {
        setSelectedAddressId(next[0]?.id || '');
      }
      toast('Address removed.');
    } catch (err) {
      toast(err.message || 'Could not delete address.', 'error');
    }
  };

  const handleApplyCoupon = async (codeToApply) => {
    setCouponError('');
    try {
      await applyCoupon(codeToApply || couponInput);
      setCouponInput('');
    } catch (err) {
      setCouponError(err.message || 'Could not apply coupon.');
    }
  };

  const handlePlaceOrder = async () => {
    if (!selectedAddressId) {
      toast('Please select or add a delivery address.', 'error');
      return;
    }
    setPlacing(true);
    try {
      const data = await apiFetch('/api/orders', {
        method: 'POST',
        body: {
          addressId: selectedAddressId,
          paymentMethod,
          instructions,
        },
      });
      setCart({
        restaurant: null,
        items: [],
        bill: {
          itemCount: 0,
          itemTotal: 0,
          deliveryFee: 0,
          platformFee: 0,
          gst: 0,
          discount: 0,
          toPay: 0,
          appliedCoupon: null,
        },
      });
      toast(`Order ${data.order.id} placed!`, 'success');
      navigate(`/orders/${data.order.id}`);
    } catch (err) {
      toast(err.message || 'Could not place order.', 'error');
    } finally {
      setPlacing(false);
    }
  };

  const { bill } = cart;

  return (
    <div className="checkout-page">
      <div className="container checkout-grid">
        <div>
          {/* Account */}
          <div className="panel">
            <h2 className="panel-title">
              <UserCheck size={20} color="#1ba672" /> Logged in
            </h2>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>
              {user.name} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>| {user.mobile} · {user.email}</span>
            </p>
          </div>

          {/* Delivery Address */}
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="panel-title" style={{ margin: 0 }}>
                <MapPin size={20} color="#fc8019" /> Delivery Address
              </h2>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '7px 12px', fontSize: 13 }}
                onClick={() => setShowAddressForm((s) => !s)}
              >
                <Plus size={14} /> {showAddressForm ? 'Cancel' : 'Add New'}
              </button>
            </div>

            {showAddressForm && (
              <form
                onSubmit={handleSaveAddress}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 16,
                  marginBottom: 16,
                  background: 'var(--bg-subtle)',
                }}
              >
                {addrError && <div className="error-banner">{addrError}</div>}
                <div className="form-grid">
                  <div className="field">
                    <label>Label</label>
                    <select
                      value={addrForm.label}
                      onChange={(e) => setAddrForm((f) => ({ ...f, label: e.target.value }))}
                    >
                      <option>Home</option>
                      <option>Work</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Flat / Door No.</label>
                    <input
                      required
                      placeholder="Flat 402, Lotus Residency"
                      value={addrForm.flatNo}
                      onChange={(e) => setAddrForm((f) => ({ ...f, flatNo: e.target.value }))}
                    />
                  </div>
                  <div className="field full">
                    <label>Street / Area</label>
                    <input
                      required
                      placeholder="100 Feet Road, Indiranagar"
                      value={addrForm.street}
                      onChange={(e) => setAddrForm((f) => ({ ...f, street: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Landmark (optional)</label>
                    <input
                      placeholder="Near Metro Station"
                      value={addrForm.landmark}
                      onChange={(e) => setAddrForm((f) => ({ ...f, landmark: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>City</label>
                    <input
                      required
                      value={addrForm.city}
                      onChange={(e) => setAddrForm((f) => ({ ...f, city: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>6-digit Pincode</label>
                    <input
                      required
                      maxLength={6}
                      placeholder="560038"
                      value={addrForm.pincode}
                      onChange={(e) => setAddrForm((f) => ({ ...f, pincode: e.target.value }))}
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Save &amp; Deliver Here
                </button>
              </form>
            )}

            {addresses.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
                No saved addresses yet. Click &ldquo;Add New&rdquo; to enter your delivery address.
              </p>
            ) : (
              <div className="address-grid">
                {addresses.map((addr) => {
                  const Icon = addr.label === 'Work' ? Briefcase : Home;
                  return (
                    <div
                      key={addr.id}
                      className={`address-card ${selectedAddressId === addr.id ? 'selected' : ''}`}
                      onClick={() => setSelectedAddressId(addr.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="address-card-label">
                          <Icon size={14} color="#fc8019" /> {addr.label}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteAddress(addr.id);
                          }}
                          style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)' }}
                          aria-label="Delete address"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <p>
                        {addr.flatNo}, {addr.street}
                        {addr.landmark ? `, ${addr.landmark}` : ''}
                        <br />
                        {addr.city} – {addr.pincode}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Delivery Instructions & Payment */}
          <div className="panel">
            <h2 className="panel-title">Choose Payment Method</h2>
            <div className="payment-tabs">
              {PAYMENT_OPTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`payment-option ${paymentMethod === id ? 'selected' : ''}`}
                  onClick={() => setPaymentMethod(id)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="field" style={{ marginTop: 18 }}>
              <label htmlFor="order-inst">Delivery instructions (optional)</label>
              <textarea
                id="order-inst"
                rows={2}
                placeholder="Avoid calling, leave at the security gate..."
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </div>

            <div className="demo-note">
              <strong>Demo Checkout:</strong> No real payment is charged. Placing an order creates a
              real persisted order record on the backend with simulated live delivery tracking.
            </div>
          </div>
        </div>

        {/* Right Summary Column */}
        <div>
          <div className="panel">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                paddingBottom: 14,
                borderBottom: '1px solid var(--border)',
                marginBottom: 12,
              }}
            >
              <SafeImage
                src={cart.restaurant?.image}
                alt={cart.restaurant?.name}
                style={{ width: 54, height: 54, borderRadius: 10, objectFit: 'cover' }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <Link
                  to={`/restaurants/${cart.restaurant?.slug}`}
                  style={{ fontWeight: 800, fontSize: 16 }}
                >
                  {cart.restaurant?.name}
                </Link>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {cart.restaurant?.area}, {cart.restaurant?.city}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '6px 8px', fontSize: 12, color: 'var(--non-veg)' }}
                onClick={clearCart}
              >
                Clear
              </button>
            </div>

            <div>
              {cart.items.map((item) => (
                <div key={item.itemId} className="cart-item-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className={`diet-mark ${item.veg ? '' : 'non-veg'}`} />
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{item.name}</span>
                  </div>
                  <div
                    className="add-control stepper"
                    style={{ marginTop: 0, minWidth: 86, height: 30, boxShadow: 'none' }}
                  >
                    <button
                      type="button"
                      style={{ width: 24, height: 24 }}
                      onClick={() => updateCartQuantity(item.itemId, item.quantity - 1)}
                    >
                      −
                    </button>
                    <span style={{ fontSize: 13 }}>{item.quantity}</span>
                    <button
                      type="button"
                      style={{ width: 24, height: 24 }}
                      onClick={() => updateCartQuantity(item.itemId, item.quantity + 1)}
                    >
                      +
                    </button>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, minWidth: 54, textAlign: 'right' }}>
                    ₹{item.price * item.quantity}
                  </div>
                </div>
              ))}
            </div>

            {/* Coupons */}
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Tag size={14} color="#fc8019" /> Apply Coupon
              </div>

              {bill.appliedCoupon ? (
                <div className="applied-coupon">
                  <span>
                    {bill.appliedCoupon.code} applied · Saved ₹{bill.appliedCoupon.discount}
                  </span>
                  <button
                    type="button"
                    onClick={removeCoupon}
                    style={{ border: 'none', background: 'transparent', color: '#065f46' }}
                    aria-label="Remove coupon"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <>
                  <div className="coupon-box">
                    <input
                      type="text"
                      placeholder="Enter code (e.g. SWIGGY50)"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-dark"
                      style={{ padding: '0 16px' }}
                      onClick={() => handleApplyCoupon()}
                    >
                      APPLY
                    </button>
                  </div>
                  {couponError && <div className="error-banner">{couponError}</div>}
                  <div className="city-chips">
                    {coupons.map((c) => (
                      <button
                        key={c.code}
                        type="button"
                        className="city-chip"
                        style={{ fontSize: 11, padding: '4px 9px' }}
                        onClick={() => handleApplyCoupon(c.code)}
                      >
                        {c.code} (₹{c.minOrder}+)
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Bill Breakdown */}
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 800 }}>Bill Details</h3>
              <div className="bill-row">
                <span>Item Total</span>
                <span>₹{bill.itemTotal}</span>
              </div>
              <div className="bill-row">
                <span>Delivery Fee</span>
                <span>
                  {bill.deliveryFee === 0 ? (
                    <strong style={{ color: 'var(--veg)' }}>FREE</strong>
                  ) : (
                    `₹${bill.deliveryFee}`
                  )}
                </span>
              </div>
              <div className="bill-row">
                <span>Platform Fee</span>
                <span>₹{bill.platformFee}</span>
              </div>
              <div className="bill-row">
                <span>GST &amp; Restaurant Charges (5%)</span>
                <span>₹{bill.gst}</span>
              </div>
              {bill.discount > 0 && (
                <div className="bill-row discount">
                  <span>Coupon Discount</span>
                  <span>− ₹{bill.discount}</span>
                </div>
              )}
              <div className="bill-row total">
                <span>TO PAY</span>
                <span>₹{bill.toPay}</span>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '14px 18px', fontSize: 15, marginTop: 18 }}
              disabled={placing || !selectedAddressId}
              onClick={handlePlaceOrder}
            >
              {placing ? 'Placing order...' : `PLACE ORDER · ₹${bill.toPay}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
