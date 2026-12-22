import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Radio } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import LiveSwiggyBrowser from '../components/LiveSwiggyBrowser';

export default function SwiggyLivePage() {
  const { toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [connected, setConnected] = useState(false);

  const [dropSlotId, setDropSlotId] = useState('dinner-2030');
  const [dropCartCount, setDropCartCount] = useState(0);
  const [dropCartTotal, setDropCartTotal] = useState(0);
  const [cartQtyMap, setCartQtyMap] = useState({});

  const refreshDropCart = useCallback(async (slotId) => {
    try {
      const c = await apiFetch(`/api/campus/cart?slotId=${slotId}`);
      setDropCartCount(c.bill?.itemCount || 0);
      setDropCartTotal(c.bill?.toPay || 0);
      const map = {};
      for (const item of c.items || []) map[item.itemId] = item.quantity;
      setCartQtyMap(map);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const flag = searchParams.get('swiggy');
    const msg = searchParams.get('message');
    if (flag === 'connected') {
      toast('Connected to Live Swiggy MCP!', 'success');
      setSearchParams({}, { replace: true });
    } else if (flag === 'error') {
      toast(msg || 'Swiggy OAuth connection failed.', 'error');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, toast]);

  useEffect(() => {
    refreshDropCart(dropSlotId);
  }, [dropSlotId, refreshDropCart]);

  const handleAddLiveDish = async (restaurant, item) => {
    try {
      const updated = await apiFetch('/api/campus/cart/live-item', {
        method: 'POST',
        body: {
          slotId: dropSlotId,
          itemId: String(item.id),
          partnerId: `live-${restaurant.id}`,
          restaurantName: restaurant.name,
          name: item.name,
          price: item.price,
          veg: item.veg,
          image: item.image || restaurant.image || '',
          quantity: 1,
        },
      });
      setDropCartCount(updated.bill?.itemCount || 0);
      setDropCartTotal(updated.bill?.toPay || 0);
      const map = {};
      for (const it of updated.items || []) map[it.itemId] = it.quantity;
      setCartQtyMap(map);
      toast(`Added "${item.name}" to ${dropSlotId === 'lunch-1230' ? 'Lunch' : 'Dinner'} Drop`, 'success');
    } catch (err) {
      toast(err.message || 'Could not add dish.', 'error');
    }
  };

  return (
    <div className="container" style={{ paddingBottom: 90 }}>
      <header className="cd-header">
        <div>
          <Link to="/" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginBottom: 4 }}>
            <ArrowLeft size={15} /> Back to Home
          </Link>
          <h1 className="cd-title">
            Live <span>Swiggy</span>
          </h1>
          <p className="cd-subtitle">
            Browse real nearby restaurants and full menus via official Swiggy MCP — optionally add dishes straight to a Campus Drop slot.
          </p>
        </div>

        <div className="cd-header-actions">
          <span className={`status-pill ${connected ? 'DELIVERED' : ''}`}>
            <Radio size={12} /> {connected ? 'Connected' : 'Not Connected'}
          </span>
          <select
            value={dropSlotId}
            onChange={(e) => setDropSlotId(e.target.value)}
            className="filter-select"
            aria-label="Target Campus Drop slot"
          >
            <option value="lunch-1230">Drop Target: Lunch · 12:30 PM</option>
            <option value="dinner-2030">Drop Target: Dinner · 8:30 PM</option>
          </select>
        </div>
      </header>

      <LiveSwiggyBrowser
        returnPath="/live"
        onAddItem={handleAddLiveDish}
        addLabel="ADD TO DROP"
        cartQtyMap={cartQtyMap}
        onStatusChange={(isConn) => setConnected(isConn)}
      />

      {dropCartCount > 0 && (
        <Link to="/campus-drop" className="floating-cart-bar">
          <div>
            <strong>
              {dropCartCount} {dropCartCount === 1 ? 'dish' : 'dishes'} in {dropSlotId === 'lunch-1230' ? 'Lunch' : 'Dinner'} Drop
            </strong>
            <small>₹{dropCartTotal} all-in (incl. ₹7 drop fee + GST)</small>
          </div>
          <span style={{ fontWeight: 800 }}>GO TO CAMPUS DROP →</span>
        </Link>
      )}
    </div>
  );
}
