import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { getToken, gharFetch, setToken } from '../api/ghar';
import { useApp } from '../context/AppContext';
import { day, STATUS, time } from './format';
import Dialog from './Dialog';
import { LocationDialog, placeOf } from './location';
import { collect } from './pay';

const Ctx = createContext(null);
export const useGhar = () => useContext(Ctx);

function SignIn({ config, college, onDone, onClose }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const demo = `student1@${college?.id || 'iit-bombay'}.example`;
  const place = config.colleges.find((c) => c.id === sent?.collegeId);

  const run = async (e, fn) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Sign in with your college email" onClose={onClose}>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {!sent ? (
        <form onSubmit={(e) => run(e, async () => setSent(await gharFetch('/student/code', { body: { email } })))}>
          <div className="field">
            <label htmlFor="gk-email">College email</label>
            <input id="gk-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <p className="gk-hint">We use it to confirm your college. Kitchens and other students never see it, and we do not store it.</p>
          {config.demoMode && <p className="gk-hint">Demo: try <button type="button" className="gk-textbtn" onClick={() => setEmail(demo)}>{demo}</button></p>}
          <button className="btn btn-primary gk-wide" disabled={busy}>Send code</button>
        </form>
      ) : (
        <form onSubmit={(e) => run(e, async () => {
          const d = await gharFetch('/student/verify', { body: { email, code } });
          setToken('student', d.token);
          onDone(d.student);
        })}>
          <p>Your college: <b>{place ? placeOf(place) : ''}</b></p>
          <div className="field">
            <label htmlFor="gk-code">6-digit code</label>
            <input id="gk-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <p className="gk-hint">{sent.demoCode ? <>Demo: no email is sent. Your code is <button type="button" className="gk-textbtn" onClick={() => setCode(sent.demoCode)}>{sent.demoCode}</button>.</> : `We sent it to ${email}.`}</p>
          <button className="btn btn-primary gk-wide" disabled={busy}>Sign in</button>
        </form>
      )}
    </Dialog>
  );
}

function Checkout({ order: first, now, onClose, onPaid }) {
  const { config, student, setAddress } = useGhar();
  const [order, setOrder] = useState(first);
  const [mode, setMode] = useState(first.mode);
  const [address, setAddressText] = useState(student?.address || '');
  const [method, setMethod] = useState('UPI');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = Math.max(0, Math.ceil((order.holdExpiresAt - now) / 1000));
  const meals = order.items.reduce((s, i) => s + i.quantity, 0);
  const pack = mode !== 'DELIVERY' && order.passes.find((p) => p.left >= meals && order.items.every((i) => i.price <= p.cap));
  const usingPack = pack && method === pack.id;
  const fee = config.settings.fees[mode];
  const total = usingPack ? 0 : order.bill.itemTotal + fee;
  const razorpay = config.payments === 'razorpay';
  const options = {
    DROP: ['College drop', `At the gate of ${order.college.place}, ${time(order.dropAt)}`],
    PICKUP: ['Pick it up', `From ${order.kitchen}${order.kitchenPlace ? ` near ${order.kitchenPlace}` : ''}`],
    DELIVERY: ['Bring it to my room', `Around ${time(order.dropAt)}`],
  };

  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      let current = order;
      if (mode !== order.mode || (mode === 'DELIVERY' && address !== order.address)) {
        current = (await gharFetch(`/orders/${order.id}`, { method: 'PATCH', body: { mode, address } })).order;
        setOrder(current);
        if (mode === 'DELIVERY') setAddress(address);
      }
      const body = usingPack ? { passId: pack.id } : { method: razorpay ? 'RAZORPAY' : method };
      if (!usingPack) body.proof = await collect(await gharFetch(`/orders/${order.id}/payment`, { method: 'POST' }), `${current.kitchen}, ${current.slotLabel.toLowerCase()}`);
      onPaid((await gharFetch(`/orders/${order.id}/pay`, { body })).order);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="Your plate is held" onClose={onClose}>
      <p className={`gk-hold ${left < 60 ? 'low' : ''}`} role="timer">
        {left ? <>Pay within <b>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b> to keep it</> : 'The hold has ended. Close this and order again.'}
      </p>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <p className="gk-hint">{day(order.date, now)} {order.slotLabel.toLowerCase()} from {order.kitchen}</p>
      {order.live && <p className="gk-swiggy-note">Dish and price come from Swiggy. This booking is a demo: nothing is sent to Swiggy or the restaurant.</p>}

      <fieldset className="gk-modes">
        <legend>How do you want it?</legend>
        {order.modes.map((m) => (
          <label key={m} className={mode === m ? 'on' : ''}>
            <input type="radio" name="mode" checked={mode === m} onChange={() => { setMode(m); if (m === 'DELIVERY' && usingPack) setMethod('UPI'); }} />
            <span><b>{options[m][0]}</b><small>{options[m][1]}</small></span>
            <b>{config.settings.fees[m] ? `₹${config.settings.fees[m]}` : 'Free'}</b>
          </label>
        ))}
      </fieldset>
      {mode === 'DELIVERY' && (
        <div className="field"><label htmlFor="gk-room">Hostel and room</label>
          <input id="gk-room" maxLength={120} placeholder="Hostel 5, room 212" value={address} onChange={(e) => setAddressText(e.target.value)} /></div>
      )}

      {order.items.map((i) => (
        <div key={i.itemId} className="bill-row"><span>{i.quantity} × {i.name}</span><span>₹{i.price * i.quantity}</span></div>
      ))}
      {!usingPack && <div className="bill-row"><span>{mode === 'PICKUP' ? 'Pickup' : 'Delivery fee'}</span><span>{fee ? `₹${fee}` : 'Free'}</span></div>}
      {usingPack && <div className="bill-row discount"><span>Paid with your meal pack</span><span>{meals} of {pack.left} meals</span></div>}
      <div className="bill-row total"><span>Total</span><span>₹{total}</span></div>

      <fieldset className="gk-pay">
        <legend>Pay with</legend>
        {[...(pack ? [[pack.id, 'Meal pack']] : []), ...(razorpay ? [['UPI', 'Razorpay']] : [['UPI', 'UPI'], ['CARD', 'Card'], ['WALLET', 'Wallet']])].map(([k, label]) => (
          <label key={k} className={method === k ? 'on' : ''}><input type="radio" name="pay" checked={method === k} onChange={() => setMethod(k)} />{label}</label>
        ))}
      </fieldset>
      <button type="button" className="btn btn-primary gk-wide" disabled={busy || !left || (mode === 'DELIVERY' && !address.trim())} onClick={pay}>{usingPack ? 'Book with my pack' : `Pay ₹${total}`}</button>
      <p className="gk-hint">{razorpay ? '' : 'Payment is simulated. '}You can cancel for a full refund until {time(order.cutoffAt)}, unless the kitchen closes the slot sooner.</p>
    </Dialog>
  );
}

/** Tells a student when an order moves on, even if they are on another page or tab. */
function useOrderUpdates(student, toast) {
  const seen = useRef(null);
  useEffect(() => {
    seen.current = null;
    if (!student) return undefined;
    const check = async () => {
      if (!getToken('student')) return;
      const { orders } = await gharFetch('/orders').catch(() => ({ orders: null }));
      if (!orders) return;
      const next = new Map(orders.map((o) => [o.id, `${o.status}|${o.substitution?.status || ''}`]));
      for (const o of seen.current ? orders : []) {
        const before = seen.current.get(o.id);
        if (before === next.get(o.id)) continue;
        const text = o.substitution?.status === 'PENDING' && !before?.endsWith('PENDING')
          ? `${o.kitchen} ran out of ${o.substitution.from}. Open your order to choose.`
          : before === undefined && o.source === 'auto' ? `Booked from your meal pack: ${o.items[0].name}, ${o.slotLabel.toLowerCase()}.`
            : before === undefined || o.status === 'PLACED' ? null : `${o.kitchen}: ${STATUS[o.status].toLowerCase()}`;
        if (!text) continue;
        toast(text);
        if (document.hidden && window.Notification?.permission === 'granted') new Notification('Ghar Ka Khana', { body: text });
      }
      seen.current = next;
    };
    check();
    const t = setInterval(check, 12000);
    return () => clearInterval(t);
  }, [student, toast]);
}

export default function GharLayout() {
  const { toast, setPlace } = useApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [config, setConfig] = useState(null);
  const [failed, setFailed] = useState('');
  const [student, setStudent] = useState(null);
  const [chosen, setChosen] = useState(() => localStorage.getItem('ghar_college') || '');
  const [swiggy, setSwiggy] = useState({ connected: false, loading: true });
  const [now, setNow] = useState(Date.now());
  const [signInOpen, setSignInOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [held, setHeld] = useState(null);
  const [version, setVersion] = useState(0);
  const waiting = useRef(null);
  const offset = useRef(0);

  const loadConfig = useCallback(async () => {
    setFailed('');
    try {
      const [c, me] = await Promise.all([gharFetch('/config'), getToken('student') ? gharFetch('/me').catch(() => null) : null]);
      offset.current = c.now - Date.now(); // a wrong phone clock must not show a wrong cut-off
      setNow(c.now);
      setConfig(c);
      if (me) setStudent(me.student);
    } catch (err) {
      setFailed(err.message);
    }
    apiFetch('/api/swiggy/status').then((d) => setSwiggy({ connected: Boolean(d.connected), loading: false })).catch(() => setSwiggy({ connected: false, loading: false }));
  }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, []);
  useOrderUpdates(student, toast);

  const collegeId = student?.collegeId || chosen;
  const college = config?.colleges.find((c) => c.id === collegeId) || null;
  const openLocation = useCallback(() => setPlaceOpen(true), []);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const setCollege = useCallback((id) => {
    setChosen(id);
    localStorage.setItem('ghar_college', id);
  }, []);

  // The location button in the main header shows the college while these pages are open.
  useEffect(() => {
    setPlace({ label: college ? placeOf(college) : 'Choose your college', open: openLocation });
    return () => setPlace(null);
  }, [college, openLocation, setPlace]);

  const requireStudent = useCallback(() => {
    if (student && getToken('student')) return Promise.resolve(true);
    setSignInOpen(true);
    return new Promise((resolve) => { waiting.current = resolve; });
  }, [student]);

  const finishSignIn = (s) => {
    setSignInOpen(false);
    if (s) {
      setStudent(s);
      setCollege(s.collegeId);
    }
    waiting.current?.(Boolean(s));
    waiting.current = null;
  };

  const checkout = useCallback(async ({ menuId, items, source = 'menu' }) => {
    if (!(await requireStudent())) return;
    try {
      setHeld((await gharFetch('/orders', { body: { menuId, items, source } })).order);
    } catch (err) {
      if (err.status === 401) setStudent(null);
      toast(err.message, 'error');
    }
    refresh();
  }, [requireStudent, toast, refresh]);

  const signOut = useCallback(async () => {
    await gharFetch('/logout', { method: 'POST' }).catch(() => {});
    setToken('student', null);
    setStudent(null);
  }, []);
  const reloadStudent = useCallback(() => gharFetch('/me').then((d) => setStudent(d.student)).catch(() => {}), []);

  const value = useMemo(() => ({
    config, student, now, collegeId, college, setCollege, openLocation, swiggy, requireStudent, checkout, version, refresh, signOut, reloadStudent,
    setAddress: (address) => setStudent((s) => (s ? { ...s, address } : s)),
    openSignIn: () => setSignInOpen(true),
  }), [config, student, now, collegeId, college, setCollege, openLocation, swiggy, requireStudent, checkout, version, refresh, signOut, reloadStudent]);

  if (failed) {
    return (
      <div className="empty-state">
        <h2>We could not load Ghar Ka Khana</h2>
        <p>{failed}</p>
        <button type="button" className="btn btn-primary" onClick={loadConfig}>Try again</button>
      </div>
    );
  }
  if (!config) return <div className="container section"><div className="skeleton" style={{ height: 420 }} /></div>;

  return (
    <Ctx.Provider value={value}>
      <nav className="gk-subnav" aria-label="Ghar Ka Khana">
        <div className="container">
          <NavLink to="/ghar-ka-khana" end>Menus</NavLink>
          <NavLink to="/campus-picks">Campus Picks</NavLink>
          <NavLink to="/ghar-ka-khana/packs">Meal packs</NavLink>
          <NavLink to="/ghar-ka-khana/orders">My orders</NavLink>
          <span className="gk-subnav-gap" />
          <NavLink to="/ghar-ka-khana/kitchen">For kitchens</NavLink>
          <NavLink to="/ghar-ka-khana/ops">Operations</NavLink>
        </div>
      </nav>
      <Outlet key={pathname} />
      {placeOpen && <LocationDialog onClose={() => setPlaceOpen(false)} />}
      {signInOpen && <SignIn config={config} college={college} onDone={finishSignIn} onClose={() => finishSignIn(null)} />}
      {held && (
        <Checkout
          key={held.id}
          order={held}
          now={now}
          onClose={() => {
            gharFetch(`/orders/${held.id}/release`, { method: 'POST' }).catch(() => {}).finally(refresh);
            setHeld(null);
          }}
          onPaid={(o) => {
            setHeld(null);
            navigate(`/ghar-ka-khana/orders/${o.id}`);
          }}
        />
      )}
    </Ctx.Provider>
  );
}
