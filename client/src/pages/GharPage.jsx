import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Minus, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { gharFetch, photoUrl } from '../api/ghar';
import { useApp } from '../context/AppContext';
import DishDialog from '../ghar/DishDialog';
import GharHero from '../ghar/GharHero';
import { useGhar } from '../ghar/GharContext';
import { DietMark } from '../ghar/bits';
import { countdown, day, time } from '../ghar/format';
import { NoPlace, PlaceButton } from '../ghar/location';
import { gsap, reducedMotion, ScrollTrigger, scrollToEl, useRise } from '../ghar/motion';

const STATE_TEXT = { SOLD_OUT: 'Sold out', PAUSED: 'Paused by the kitchen', CLOSED: 'Ordering closed' };

function about(menu) {
  const p = menu.provider;
  if (p.swiggy) return [p.swiggy.rating && `★ ${p.swiggy.rating} on Swiggy`, p.swiggy.area, p.about].filter(Boolean).join(' · ');
  return [menu.sample ? 'Sample kitchen' : p.isDemo ? 'Demo kitchen' : `FSSAI ${p.fssai}`, menu.near && `${menu.near.km} km away, near ${menu.near.place}`, p.about].filter(Boolean).join(' · ');
}

function MenuBoard({ menu, budget, onDish }) {
  const { checkout, now } = useGhar();
  const [qty, setQty] = useState({});
  const bar = useRef(null);
  const open = menu.state === 'OPEN' && now < menu.cutoffAt;
  const chosen = menu.items.filter((i) => qty[i.id] && i.state === 'AVAILABLE');
  const food = chosen.reduce((s, i) => s + i.price * Math.min(qty[i.id], i.remaining), 0);
  const { fee } = menu.items[0];
  const hasCart = open && chosen.length > 0;

  useEffect(() => {
    if (hasCart && !reducedMotion()) gsap.from(bar.current, { y: 24, autoAlpha: 0, duration: 0.4, clearProps: 'all' });
  }, [hasCart]);

  const change = (id, by, max) => setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(max, 5, (q[id] || 0) + by)) }));
  const shown = budget ? menu.items.filter((i) => i.total <= budget) : menu.items;

  return (
    <article className={`gk-board ${menu.live ? 'live' : ''}`} data-rise>
      <header>
        <div><h3>{menu.provider.kitchen}</h3><p>{about(menu)}</p></div>
        <p className="gk-cutoff">{open ? <><b>{countdown(menu.cutoffAt - now)}</b> left to order</> : <b>Ordering closed</b>}</p>
      </header>
      <ul>
        {shown.map((i) => {
          const n = Math.min(qty[i.id] || 0, i.remaining);
          const can = open && i.state === 'AVAILABLE';
          return (
            <li key={i.id} className={can ? '' : 'off'}>
              {i.photo && <img src={photoUrl(i.photo)} alt="" loading="lazy" />}
              <div className="gk-dish">
                <h4><DietMark diet={i.diet} /> {menu.live ? i.name : <button type="button" onClick={() => onDish(i.dishId)}>{i.name}</button>}</h4>
                {i.portion && <p>{i.portion}</p>}
                {(!menu.live || !can) && <p className={can && i.remaining <= 5 ? 'gk-low' : ''}>{can ? `${i.remaining} left` : STATE_TEXT[open ? i.state : 'CLOSED']}</p>}
              </div>
              <div className="gk-price"><b>₹{i.total}</b><span>{i.fee ? `₹${i.price} + ₹${i.fee} fee` : 'Pickup, no fee'}</span></div>
              {n > 0 ? (
                <div className="gk-step">
                  <button type="button" onClick={() => change(i.id, -1, i.remaining)} aria-label={`One less ${i.name}`}><Minus size={16} /></button>
                  <span aria-live="polite">{n}</span>
                  <button type="button" onClick={() => change(i.id, 1, i.remaining)} disabled={n >= Math.min(5, i.remaining)} aria-label={`One more ${i.name}`}><Plus size={16} /></button>
                </div>
              ) : <button type="button" className="gk-add" disabled={!can} onClick={() => change(i.id, 1, i.remaining)} aria-label={`Add ${i.name}`}>Add</button>}
            </li>
          );
        })}
      </ul>
      {menu.live && <p className="gk-source-note">From Swiggy at {time(menu.fetchedAt)}. Booking here is a demo and does not reach the restaurant.</p>}
      {hasCart && (
        <footer ref={bar}>
          <span>₹{food} food{fee ? ` + ₹${fee} drop fee` : ', pickup'}</span>
          <button type="button" className="btn btn-primary" onClick={() => checkout({ menuId: menu.id, items: chosen.map((i) => ({ itemId: i.id, quantity: Math.min(qty[i.id], i.remaining) })) })}>Book for ₹{food + fee}</button>
        </footer>
      )}
    </article>
  );
}

/** Suggestions from the student's own orders, or from what they type. */
function Suggestions({ onDish }) {
  const { collegeId, checkout, now, student, version } = useGhar();
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    gharFetch(`/suggestions?collegeId=${collegeId}&q=${encodeURIComponent(asked)}`).then((d) => live && setData(d)).catch(() => {});
    return () => { live = false; };
  }, [collegeId, asked, version, student]);
  if (!data || (!data.items.length && !asked)) return null;
  return (
    <section className="gk-suggest" aria-label="Suggestions">
      <div className="gk-bar">
        <h2 className="gk-h2">{data.personal && !asked ? 'Picked for you' : 'Not sure what to eat?'}</h2>
        <form onSubmit={(e) => { e.preventDefault(); setAsked(text.trim()); }}>
          <input aria-label="What do you feel like?" placeholder="veg and filling under 100" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setAsked(''); }} />
          <button className="btn btn-primary">Suggest</button>
        </form>
      </div>
      {data.items.length ? (
        <ul>
          {data.items.map((i) => (
            <li key={i.dishId}>
              <h3><DietMark diet={i.diet} /> {i.live ? i.name : <button type="button" onClick={() => onDish(i.dishId)}>{i.name}</button>}</h3>
              <p>{i.kitchen}, {day(i.date, now).toLowerCase()} {i.slotLabel.toLowerCase()}</p>
              <p className="gk-why">Because: {i.why}</p>
              <button type="button" className="gk-add" onClick={() => checkout({ menuId: i.menuId, items: [{ itemId: i.itemId, quantity: 1 }] })} aria-label={`Book ${i.name} for ₹${i.total}`}>₹{i.total}</button>
            </li>
          ))}
        </ul>
      ) : <p className="gk-hint">Nothing open matches “{asked}”. Try a higher amount or fewer words.</p>}
    </section>
  );
}

export default function GharPage() {
  const { config, collegeId, college, version, now, swiggy } = useGhar();
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const [menus, setMenus] = useState(null);
  const [error, setError] = useState('');
  const [slotKey, setSlotKey] = useState(null);
  const [budget, setBudget] = useState('');
  const [nearby, setNearby] = useState(false);
  const [live, setLive] = useState({ key: '', menus: [], error: '', loading: false });
  const [dish, setDish] = useState(null);
  const root = useRef(null);

  useEffect(() => {
    const flag = params.get('swiggy');
    if (!flag) return;
    toast(flag === 'connected' ? 'Swiggy connected.' : params.get('message') || 'Swiggy could not connect.', flag === 'connected' ? 'success' : 'error');
    setParams({}, { replace: true });
    setTimeout(() => scrollToEl('#menus'), 600);
  }, [params, setParams, toast]);

  useEffect(() => {
    if (!collegeId) return undefined;
    let on = true;
    const load = () => gharFetch(`/menus?collegeId=${collegeId}${nearby ? '&nearby=1' : ''}${swiggy.connected ? '&live=1' : ''}`)
      .then((d) => { if (on) { setMenus(d.menus); setError(''); } })
      .catch((err) => on && setError(err.message));
    load();
    const t = setInterval(load, 15000); // portions change as others order
    return () => { on = false; clearInterval(t); };
  }, [collegeId, version, nearby, swiggy.connected]);

  // Every slot that can still be ordered is listed, even before a kitchen has posted, so live menus have somewhere to go.
  const slots = useMemo(() => {
    const map = new Map();
    if (swiggy.connected) {
      for (const date of config.dates.slice(0, 2)) {
        for (const s of config.slots) {
          const at = (t) => Date.parse(`${date}T${t}:00+05:30`);
          if (at(s.cutoff) > now) map.set(`${date}|${s.id}`, { key: `${date}|${s.id}`, date, slot: s.id, slotLabel: s.label, cutoffAt: at(s.cutoff), dropAt: at(s.drop), menus: [] });
        }
      }
    }
    for (const m of menus || []) {
      const key = `${m.date}|${m.slot}`;
      if (!map.has(key)) map.set(key, { key, date: m.date, slot: m.slot, slotLabel: m.slotLabel, cutoffAt: m.cutoffAt, dropAt: m.dropAt, menus: [] });
      map.get(key).menus.push(m);
    }
    return [...map.values()].sort((a, b) => a.dropAt - b.dropAt);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menus, swiggy.connected, config, Math.floor(now / 60000)]);
  const active = slots.find((s) => s.key === slotKey) || slots.find((s) => now < s.cutoffAt) || slots[0];

  const liveKey = swiggy.connected && active && collegeId && now < active.cutoffAt ? `${collegeId}|${active.key}` : '';
  useEffect(() => {
    if (!liveKey) return undefined;
    let on = true;
    const [, date, slot] = liveKey.split('|');
    setLive({ key: liveKey, menus: [], error: '', loading: true });
    gharFetch(`/live-menus?collegeId=${collegeId}&slot=${slot}&date=${date}`)
      .then((d) => on && setLive({ key: liveKey, menus: d.menus, error: '', loading: false }))
      .catch((e) => on && setLive({ key: liveKey, menus: [], error: e.message, loading: false }));
    return () => { on = false; };
  }, [liveKey, collegeId, version]);

  const max = Number(budget) || 0;
  const all = [...(active?.menus || []), ...(live.key === liveKey ? live.menus : [])];
  const visible = all.filter((m) => !max || m.items.some((i) => i.total <= max));

  useRise(root, [active?.key, visible.length, max]);
  useEffect(() => { ScrollTrigger.refresh(); }, [visible.length, active?.key]);
  const connect = `/api/swiggy/connect?returnOrigin=${encodeURIComponent(window.location.origin)}&returnPath=/ghar-ka-khana`;

  return (
    <div ref={root}>
      <GharHero fee={config.settings.fees.DROP} />
      <section className="container gk-section" id="menus">
        <div className="gk-bar">
          <h2 className="gk-h2">{college ? `Menus for ${college.name}` : 'Open menus'}</h2>
          <PlaceButton />
        </div>
        {!collegeId ? <NoPlace what="Menus, prices and drop times depend on where you study." /> : (
          <>
            {!swiggy.loading && !swiggy.connected && (
              <div className="gk-connect"><div><b>See real restaurants near {college?.name}</b><p>Connect your Swiggy account to load real kitchens, dishes and prices from Swiggy. It only reads menus and never places an order.</p></div>
                <a className="btn btn-primary" href={connect}>Connect Swiggy</a></div>
            )}
            <Suggestions onDish={setDish} />
            {error && <div className="error-banner" role="alert">{error}</div>}
            {!menus && !error && <div className="skeleton" style={{ height: 320 }} />}
            {menus && !slots.length && <div className="empty-state"><h3>No menus for {college?.name} yet</h3><p>Kitchens post new menus every day. Check back later, or include kitchens near other colleges.</p></div>}
            {active && (
              <div className="gk-slots" role="group" aria-label="Meal slot">
                {slots.map((s) => (
                  <button key={s.key} type="button" aria-pressed={s.key === active.key} onClick={() => setSlotKey(s.key)}>
                    <span>{day(s.date, now)}</span><b>{s.slotLabel}</b>
                    <small>{now < s.cutoffAt ? `Order by ${time(s.cutoffAt)}` : 'Closed'}<br />Get it at {time(s.dropAt)}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="gk-filters">
              <label className="gk-budget">Most I want to pay, fee included
                <span>₹<input type="number" inputMode="numeric" min="20" max="1000" placeholder="Any" value={budget} onChange={(e) => setBudget(e.target.value)} /></span></label>
              <label className="gk-check"><input type="checkbox" checked={nearby} onChange={(e) => setNearby(e.target.checked)} />Include kitchens near other colleges, within {config.settings.nearbyKm} km</label>
            </div>
            {live.loading && <p className="gk-hint" role="status">Loading restaurants near {college?.name} from Swiggy.</p>}
            {live.error && <div className="error-banner" role="alert">{live.error}</div>}
            <div className="gk-boards">{visible.map((m) => <MenuBoard key={m.id} menu={m} budget={max} onDish={setDish} />)}</div>
            {active && !visible.length && !live.loading && <div className="empty-state"><h3>{max ? `Nothing at ₹${max} or less in this slot` : 'No kitchen has posted for this slot yet'}</h3><p>{max ? 'Raise the amount or try another slot.' : 'Try another slot.'}</p></div>}
          </>
        )}
        <Link to="/ghar-ka-khana/kitchen" className="gk-kitchen-cta"><Camera size={30} aria-hidden="true" /><span><b>Run a mess or tiffin service?</b>Take a photo of today&apos;s menu board and start taking orders.</span></Link>
      </section>
      {dish && <DishDialog dishId={dish} onClose={() => setDish(null)} />}
    </div>
  );
}
