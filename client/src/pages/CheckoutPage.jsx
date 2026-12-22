import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Banknote,
  Bike,
  Briefcase,
  CalendarClock,
  Clock,
  CreditCard,
  Home,
  MapPin,
  Plus,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Store,
  Tag,
  Trash2,
  TrendingUp,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import SafeImage from '../components/SafeImage';
import PriceChangeBanner from '../components/PriceChangeBanner';

const PAYMENT_OPTIONS = [
  { id: 'UPI', label: 'UPI (GPay / PhonePe)', icon: Smartphone },
  { id: 'CARD', label: 'Credit / Debit Card', icon: CreditCard },
  { id: 'WALLET', label: 'Wallets', icon: Wallet },
  { id: 'COD', label: 'Pay on Delivery', icon: Banknote },
];

export default function CheckoutPage() {
  const {
    cart,
    setCart,
    updateCartQuantity,
    clearCart,
    applyCoupon,
    removeCoupon,
    updateCartContext,
    toast,
    maxAllIn,
    fulfillment,
    setFulfillment,
    timeTier,
    setTimeTier,
    demandTier,
    setDemandTier,
    activeAddressId,
    setActiveAddressId,
  } = useApp();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(activeAddressId || '');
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

  // Price change tracking & mandatory confirmation state
  const [priceChange, setPriceChange] = useState(null);
  const [priceConfirmed, setPriceConfirmed] = useState(false);

  useEffect(() => {
    apiFetch('/api/restaurants/meta/coupons')
      .then((d) => setCoupons(d.coupons || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch('/api/addresses')
      .then(async (d) => {
        const list = d.addresses || [];
        setAddresses(list);
        const preferred =
          list.find((a) => a.id === activeAddressId)?.id || list[0]?.id || '';
        setSelectedAddressId(preferred);
        if (preferred) setActiveAddressId(preferred);
        // Sync initial pricing context with server so checkout displays live total immediately
        const res = await updateCartContext({
          fulfillmentMethod: fulfillment,
          addressId: preferred || null,
          timeTier,
          demandTier,
        });
        if (res?.priceChange) {
          setPriceChange(res.priceChange);
          setPriceConfirmed(false);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const applyContextUpdate = async (patch) => {
    const res = await updateCartContext(patch);
    if (res?.priceChange) {
      setPriceChange(res.priceChange);
      setPriceConfirmed(false);
    }
  };

  const handleFulfillmentChange = async (method) => {
    setFulfillment(method);
    await applyContextUpdate({ fulfillmentMethod: method });
  };

  const handleSelectAddress = async (addrId) => {
    setSelectedAddressId(addrId);
    setActiveAddressId(addrId);
    await applyContextUpdate({ addressId: addrId });
  };

  const handleTimeChange = async (tier) => {
    setTimeTier(tier);
    await applyContextUpdate({ timeTier: tier });
  };

  const handleDemandChange = async (tier) => {
    setDemandTier(tier);
    await applyContextUpdate({ demandTier: tier });
  };

  const handleRefreshQuote = async () => {
    await applyContextUpdate({
      fulfillmentMethod: fulfillment,
      addressId: selectedAddressId || null,
      timeTier,
      demandTier,
    });
    toast('Live checkout total refreshed.');
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setAddrError('');
    try {
      const data = await apiFetch('/api/addresses', { method: 'POST', body: addrForm });
      setAddresses((prev) => [data.address, ...prev]);
      setSelectedAddressId(data.address.id);
      setActiveAddressId(data.address.id);
      setShowAddressForm(false);
      setAddrForm({ label: 'Home', flatNo: '', street: '', landmark: '', city: 'Bengaluru', pincode: '' });
      toast('Address saved! Total refreshed.', 'success');
      await applyContextUpdate({ addressId: data.address.id });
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
        const fallback = next[0]?.id || '';
        setSelectedAddressId(fallback);
        setActiveAddressId(fallback);
        await applyContextUpdate({ addressId: fallback || null });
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

  const { bill } = cart;
  const isPickup = fulfillment === 'PICKUP';
  const isDrop = fulfillment === 'DROP';
  const isDelivery = fulfillment === 'DELIVERY';
  const exceedsLimit = maxAllIn !== null && bill.toPay > maxAllIn;
  const needsConfirmation = Boolean(priceChange?.increased || exceedsLimit);
  const payBlocked = needsConfirmation && !priceConfirmed;

  const handlePlaceOrder = async () => {
    if (isDelivery && !selectedAddressId) {
      toast('Please select or add a delivery address.', 'error');
      return;
    }
    if (payBlocked) {
      toast('Please confirm the updated total before placing your order.', 'error');
      return;
    }

    setPlacing(true);
    try {
      const data = await apiFetch('/api/orders', {
        method: 'POST',
        body: {
          addressId: selectedAddressId || null,
          fulfillmentMethod: fulfillment,
          timeTier,
          demandTier,
          expectedToPay: bill.toPay,
          priceChangeConfirmed: priceConfirmed,
          maxAllIn,
          paymentMethod,
          instructions,
        },
      });
      setPriceChange(null);
      setPriceConfirmed(false);
      setCart({
        restaurant: null,
        items: [],
        context: { fulfillmentMethod: fulfillment, addressId: selectedAddressId || null, timeTier, demandTier },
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
      if (err.status === 409 && err.data?.code === 'PRICE_CHANGED') {
        setPriceChange(err.data.priceChange);
        setPriceConfirmed(false);
        if (err.data.bill) {
          setCart((prev) => ({ ...prev, bill: err.data.bill }));
        }
        toast('Checkout total changed! Please review and confirm.', 'error');
      } else {
        toast(err.message || 'Could not place order.', 'error');
      }
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="checkout-page">
      <div className="container checkout-grid">
        <div>
          {/* Guest Checkout Banner */}
          <div className="panel">
            <h2 className="panel-title">
              <UserCheck size={20} color="#1ba672" /> Instant Checkout
            </h2>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              No sign-in required. All mandatory charges refresh automatically whenever your
              fulfilment, address, time window, or demand level changes.
            </p>
          </div>

          {/* Fulfilment + Live Time/Demand Simulator */}
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <h2 className="panel-title" style={{ margin: 0 }}>
                Fulfilment &amp; Live Pricing
              </h2>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: '6px 10px', fontSize: 12 }}
                onClick={handleRefreshQuote}
              >
                <RefreshCw size={13} /> Refresh Total
              </button>
            </div>

            <div className="segmented-toggle three-way" style={{ marginTop: 14 }}>
              <button
                type="button"
                className={isPickup ? 'active' : ''}
                onClick={() => handleFulfillmentChange('PICKUP')}
              >
                <Store size={15} /> Self-pickup (₹0 delivery)
              </button>
              <button
                type="button"
                className={isDrop ? 'active' : ''}
                onClick={() => handleFulfillmentChange('DROP')}
              >
                <CalendarClock size={15} /> Campus / PG Drop (₹7 base)
              </button>
              <button
                type="button"
                className={isDelivery ? 'active' : ''}
                onClick={() => handleFulfillmentChange('DELIVERY')}
              >
                <Bike size={15} /> Individual Delivery
              </button>
            </div>

            <div className="checkout-sim-grid">
              <label className="sim-field">
                <span>
                  <Clock size={12} /> Time Window (Demo)
                </span>
                <select value={timeTier} onChange={(e) => handleTimeChange(e.target.value)}>
                  <option value="auto">Auto (Live Clock)</option>
                  <option value="off_peak">Off-Peak (+₹0)</option>
                  <option value="peak">Peak Hour (+₹10 on Delivery)</option>
                  <option value="late_night">Late Night (+₹15 on Delivery)</option>
                </select>
              </label>

              <label className="sim-field">
                <span>
                  <TrendingUp size={12} /> Demand Level (Demo)
                </span>
                <select value={demandTier} onChange={(e) => handleDemandChange(e.target.value)}>
                  <option value="auto">Auto (Live Load)</option>
                  <option value="normal">Normal (+₹0)</option>
                  <option value="high">High Demand (+₹12 on Delivery)</option>
                  <option value="surge">Peak Surge (+₹22 on Delivery)</option>
                </select>
              </label>
            </div>
          </div>

          {/* Delivery Address */}
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="panel-title" style={{ margin: 0 }}>
                <MapPin size={20} color="#fc8019" />{' '}
                {isPickup
                  ? 'Pickup Kitchen Location'
                  : isDrop
                  ? 'Scheduled Campus / PG Drop Gate'
                  : 'Delivery Address'}
              </h2>
              {isDelivery && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: '7px 12px', fontSize: 13 }}
                  onClick={() => setShowAddressForm((s) => !s)}
                >
                  <Plus size={14} /> {showAddressForm ? 'Cancel' : 'Add New'}
                </button>
              )}
            </div>

            {isPickup ? (
              <div className="demo-note" style={{ marginTop: 0 }}>
                Pick up directly at <strong>{cart.restaurant?.name}</strong> ({cart.restaurant?.area}, {cart.restaurant?.city}). Delivery, distance, time, and demand surcharges are waived!
              </div>
            ) : isDrop ? (
              <div className="demo-note" style={{ marginTop: 0, background: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46' }}>
                <strong>Scheduled Campus / PG Drop:</strong> Your order joins a planned batch window at the common drop gate (Lunch cut-off 11:30 AM · Dinner cut-off 7:30 PM), cutting delivery cost to <strong>₹7 base</strong> instead of ₹39 solo.
                <div style={{ marginTop: 8 }}>
                  <Link to="/campus-drop/plans" style={{ fontWeight: 800, color: '#065f46', textDecoration: 'underline' }}>
                    Need daily meals? Explore Weekly &amp; Monthly Meal Plans →
                  </Link>
                </div>
              </div>
            ) : (
              <>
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
                          placeholder="e.g. Whitefield / Indiranagar"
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
                          placeholder="560066"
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
                          onClick={() => handleSelectAddress(addr.id)}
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
              </>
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
              <label htmlFor="order-inst">Order instructions (optional)</label>
              <textarea
                id="order-inst"
                rows={2}
                placeholder={isPickup ? 'No cutlery, pack sauce separately...' : 'Avoid calling, leave at the security gate...'}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </div>

            <div className="demo-note">
              <strong>Demo Checkout:</strong> No real payment is charged. Totals are strictly
              recomputed server-side before order placement.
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Bill Details</h3>
                {maxAllIn && (
                  <span className={`allin-fee-pill ${exceedsLimit ? 'warn' : 'ok'}`}>
                    Limit: ≤ ₹{maxAllIn}
                  </span>
                )}
              </div>

              <div className="bill-row">
                <span>Item Total</span>
                <span>₹{bill.itemTotal}</span>
              </div>
              <div className="bill-row">
                <span>
                  {isPickup ? 'Self-pickup Fee' : isDrop ? 'Scheduled Drop Fee' : 'Individual Delivery Fee'}
                </span>
                <span>
                  {bill.deliveryFee === 0 ? (
                    <strong style={{ color: 'var(--veg)' }}>FREE</strong>
                  ) : (
                    `₹${bill.deliveryFee}`
                  )}
                </span>
              </div>
              {!isPickup && bill.distanceFee > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>Address / Distance Charge</span>
                  <span>+₹{bill.distanceFee}</span>
                </div>
              )}
              {!isPickup && bill.timeFee > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>{bill.pricingFactors?.timeLabel || 'Peak'} Time Fee</span>
                  <span>+₹{bill.timeFee}</span>
                </div>
              )}
              {!isPickup && bill.demandFee > 0 && (
                <div className="bill-row" style={{ color: '#c2410c', fontWeight: 600 }}>
                  <span>{bill.pricingFactors?.demandLabel || 'Demand'} Surge</span>
                  <span>+₹{bill.demandFee}</span>
                </div>
              )}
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

            <PriceChangeBanner
              priceChange={priceChange}
              maxTotal={maxAllIn}
              currentToPay={bill.toPay}
              confirmed={priceConfirmed}
              onConfirmChange={setPriceConfirmed}
              onDismiss={() => setPriceChange(null)}
            />

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '14px 18px', fontSize: 15, marginTop: 14 }}
              disabled={placing || (isDelivery && !selectedAddressId) || payBlocked}
              onClick={handlePlaceOrder}
            >
              {placing
                ? 'Placing order...'
                : payBlocked
                ? 'CONFIRM UPDATED TOTAL TO PAY'
                : `PLACE ORDER · ₹${bill.toPay}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
