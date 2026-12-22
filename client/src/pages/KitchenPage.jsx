import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Images, Plus, Trash2 } from 'lucide-react';
import { getToken, gharFetch, photoUrl, setToken, shrinkPhoto } from '../api/ghar';
import { useApp } from '../context/AppContext';
import { useGhar } from '../ghar/GharContext';
import { day, time } from '../ghar/format';
import { km, placeOf } from '../ghar/location';
import { gsap, reducedMotion, useGSAP } from '../ghar/motion';

function KitchenSignIn({ onDone }) {
  const { config, collegeId } = useGhar();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ phone: '', password: '', kitchen: '', ownerName: '', about: '', fssai: '', collegeId: collegeId || '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = (key, label, props = {}) => (
    <div className="field">
      <label htmlFor={`k-${key}`}>{label}</label>
      <input id={`k-${key}`} required value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} {...props} />
    </div>
  );
  const submit = async (e, demo) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = demo || (mode === 'login' ? { phone: form.phone, password: form.password } : form);
      const d = await gharFetch(`/provider/${mode}`, { role: 'provider', body });
      setToken('provider', d.token);
      onDone();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  return (
    <div className="container gk-section gk-split">
      <div>
        <h1 className="gk-big">Your menu board is enough</h1>
        <p className="gk-lead">No typing out a menu every day. A photo is all it takes to start.</p>
        <ol className="gk-steps">
          <li><b>Take a photo</b>Whiteboard, chalkboard or a printed sheet.</li>
          <li><b>We read it</b>Dishes, prices, and which are for lunch or dinner.</li>
          <li><b>You check it</b>Anything unclear is marked. We never guess a price.</li>
          <li><b>Say how many plates</b>Orders stop when they run out.</li>
          <li><b>Publish</b>Students at the colleges you choose can book.</li>
        </ol>
        {config.demoMode && <button type="button" className="btn btn-primary" disabled={busy} onClick={(e) => submit(e, { phone: '9000000002', password: 'demo1234' })}><Camera size={18} /> Try it with a demo kitchen</button>}
      </div>
      <form className="panel" onSubmit={submit}>
        <h2 className="panel-title">{mode === 'login' ? 'Kitchen sign-in' : 'Register your kitchen'}</h2>
        {error && <div className="error-banner" role="alert">{error}</div>}
        {mode === 'register' && <>{field('kitchen', 'Kitchen name', { maxLength: 60 })}{field('ownerName', 'Your name', { maxLength: 60, autoComplete: 'name' })}{field('about', 'What you cook (optional)', { required: false, maxLength: 120 })}{field('fssai', 'FSSAI number, 14 digits', { inputMode: 'numeric', maxLength: 14 })}
          <div className="field"><label htmlFor="k-college">College closest to your kitchen</label>
            <select id="k-college" required value={form.collegeId} onChange={(e) => setForm((f) => ({ ...f, collegeId: e.target.value }))}><option value="">Choose one</option>{config.colleges.map((c) => <option key={c.id} value={c.id}>{placeOf(c)}, {c.city}</option>)}</select></div></>}
        {field('phone', 'Mobile number', { inputMode: 'tel', maxLength: 10, autoComplete: 'tel-national' })}
        {field('password', mode === 'login' ? 'Password' : 'Password, at least 8 characters', { type: 'password', autoComplete: mode === 'login' ? 'current-password' : 'new-password' })}
        <button className="btn btn-primary gk-wide" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Register'}</button>
        <button type="button" className="btn btn-ghost gk-wide" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'Register a new kitchen' : 'I already have an account'}</button>
      </form>
    </div>
  );
}

let rowId = 0;
const newRow = (r = {}) => ({ key: (rowId += 1), name: '', price: '', capacity: '', diet: 'unspecified', portion: '', photo: null, flags: [], reviewed: false, section: null, serve: true, ...r });
const SECTION = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', 'late-night': 'Late night' };

function Publisher({ provider, menus, onPublished }) {
  const { config, now } = useGhar();
  const { toast } = useApp();
  const { settings, slots, dates, colleges } = config;
  const [near, setNear] = useState(provider.collegeId);
  const taken = new Set(menus.filter((m) => m.state !== 'CANCELLED').map((m) => `${m.date}|${m.slot}`));
  const openSlots = dates.flatMap((date) => slots.map((s) => ({ date, ...s, key: `${date}|${s.id}` }))).filter((s) => Date.parse(`${s.date}T${s.cutoff}:00+05:30`) > now && !taken.has(s.key));
  const [slotKey, setSlotKey] = useState(() => (openSlots.find((s) => s.id === 'dinner') || openSlots[0])?.key);
  const slot = openSlots.find((s) => s.key === slotKey) || openSlots[0];
  const [points, setPoints] = useState([provider.collegeId]);
  const base = colleges.find((c) => c.id === near) || colleges[0];
  const around = colleges.map((c) => ({ ...c, km: km(base, c) })).filter((c) => c.km <= 8).sort((a, b) => a.km - b.km).slice(0, 8);
  const camera = useRef(null);
  const [rows, setRows] = useState([]);
  const [extractionId, setExtractionId] = useState(undefined);
  const [preview, setPreview] = useState(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useGSAP(() => {
    if (reading && !reducedMotion()) gsap.fromTo('.gk-scan i', { top: '0%' }, { top: '100%', duration: 1.4, ease: 'sine.inOut', repeat: -1, yoyo: true });
  }, { scope: root, dependencies: [reading] });
  useGSAP(() => {
    if (rows.length && !reducedMotion()) gsap.from('.gk-row:not([data-in])', { x: -24, autoAlpha: 0, stagger: 0.07, clearProps: 'all' });
    root.current.querySelectorAll('.gk-row').forEach((r) => r.setAttribute('data-in', ''));
  }, { scope: root, dependencies: [rows.length] });

  const set = (key, patch) => {
    setConfirmed(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const [removed, setRemoved] = useState(0);
  const slotId = slot?.id;
  // One board often covers the whole day: switching the meal switches which dishes are ticked.
  useEffect(() => {
    setRows((rs) => (rs.some((r) => r.section) ? rs.map((r) => ({ ...r, serve: !r.section || r.section === slotId })) : rs));
    setConfirmed(false);
  }, [slotId]);

  const readPhoto = async (file) => {
    if (!file) return;
    setError('');
    setPreview(URL.createObjectURL(file));
    setReading(true);
    try {
      const form = new FormData();
      form.append('photo', await shrinkPhoto(file, 2200), 'menu.jpg');
      const d = await gharFetch('/provider/menu-photo', { role: 'provider', form });
      setExtractionId(d.extractionId);
      const found = [...new Set(d.items.map((i) => i.section).filter(Boolean))];
      // Start with a meal that is actually on the board.
      const best = !found.length || found.includes(slotId) ? slot : openSlots.find((s) => found.includes(s.id)) || slot;
      setSlotKey(best?.key);
      setRows(d.items.map((i) => newRow({ lineId: i.id, name: i.name, price: i.price ?? '', flags: i.flags, section: i.section, serve: !i.section || i.section === best?.id })));
      setRemoved(0);
      setConfirmed(false);
    } catch (err) {
      setError(err.message);
      setPreview(null);
    }
    setReading(false);
  };

  const readSample = async () => {
    const res = await fetch(photoUrl('/api/ghar/sample-board'));
    if (res.ok) readPhoto(await res.blob());
    else setError('The sample photo could not load.');
  };

  const addFoodPhoto = async (key, file) => {
    if (!file) return;
    try {
      const form = new FormData();
      form.append('photo', await shrinkPhoto(file, 900), 'food.jpg');
      set(key, { photo: (await gharFetch('/provider/food-photo', { role: 'provider', form })).photo });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const publish = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await gharFetch('/provider/menus', {
        role: 'provider',
        body: {
          slot: slot.id, date: slot.date, dropPointIds: points, extractionId, confirmed, removedLines: removed,
          items: serving.map((r) => ({
            lineId: r.lineId, reviewed: r.reviewed, name: r.name, price: r.price === '' ? null : Number(r.price),
            capacity: r.capacity === '' ? null : Number(r.capacity), diet: r.diet, portion: r.portion, photo: r.photo,
          })),
        },
      });
      const rest = rows.filter((r) => !r.serve);
      setConfirmed(false);
      setRemoved(0);
      if (rest.length) {
        const next = openSlots.find((s) => s.key !== slot.key && rest.some((r) => r.section === s.id));
        setRows(rest.map((r) => ({ ...r, serve: Boolean(next) && r.section === next.id })));
        if (next) setSlotKey(next.key);
        toast(`${slot.label} menu published.${next ? ` ${next.label} is next.` : ''}`, 'success');
      } else {
        setRows([]); setExtractionId(undefined); setPreview(null);
        toast(`${slot.label} menu published.`, 'success');
      }
      onPublished();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const serving = rows.filter((r) => r.serve);
  const sections = [...new Set(rows.map((r) => r.section).filter(Boolean))];
  const unchecked = serving.filter((r) => r.flags.length && !r.reviewed).length;
  const sales = serving.reduce((s, r) => s + (Number(r.price) || 0) * (Number(r.capacity) || 0), 0);
  const keep = (n) => Math.round(n * (1 - settings.commissionPct / 100));

  if (!slot) return <div className="info-note">You have a menu for every open slot. New slots open at midnight.</div>;

  return (
    <form className="gk-publish" ref={root} onSubmit={publish}>
      <h2 className="gk-h2">Post a menu from a photo</h2>
      <div className="gk-form-top">
        <div className="field">
          <label htmlFor="p-slot">Meal</label>
          <select id="p-slot" value={slot?.key} onChange={(e) => setSlotKey(e.target.value)}>
            {openSlots.map((s) => <option key={s.key} value={s.key}>{day(s.date, now)} {s.label.toLowerCase()}, orders close {time(Date.parse(`${s.date}T${s.cutoff}:00+05:30`))}</option>)}
          </select>
        </div>
        <fieldset className="gk-points">
          <legend>Deliver to students at</legend>
          {around.map((c) => (
            <label key={c.id}><input type="checkbox" checked={points.includes(c.id)} onChange={() => setPoints((ps) => (ps.includes(c.id) ? ps.filter((x) => x !== c.id) : [...ps, c.id]))} />{placeOf(c)}{c.km >= 0.1 ? <small>{c.km.toFixed(1)} km</small> : null}</label>
          ))}
          <label className="gk-nearpick">Kitchen is near <select value={near} onChange={(e) => { setNear(e.target.value); setPoints([e.target.value]); }}>{colleges.map((c) => <option key={c.id} value={c.id}>{placeOf(c)}</option>)}</select></label>
        </fieldset>
      </div>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {reading ? (
        <div className="gk-scan" role="status"><img src={preview} alt="" /><i /><span>Reading your menu. This can take a few seconds.</span></div>
      ) : (
        <div className="gk-source">
          <div className="gk-drop">
            <Camera size={28} aria-hidden="true" />
            <b>{rows.length ? 'Read a different photo' : 'Photograph today’s menu board'}</b>
            <span>Whiteboard, chalkboard or printed sheet, with dish names and prices. Clear block letters read best.</span>
            <div>
              <button type="button" className="btn btn-primary" onClick={() => camera.current.click()}><Camera size={16} /> Take a photo</button>
              <label className="btn gk-btn-glass"><Images size={16} /> Choose a photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { readPhoto(e.target.files[0]); e.target.value = ''; }} /></label>
              {config.demoMode && <button type="button" className="btn gk-btn-glass" onClick={readSample}>Use a sample board</button>}
            </div>
            <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={(e) => { readPhoto(e.target.files[0]); e.target.value = ''; }} />
          </div>
          {preview && <a href={preview} target="_blank" rel="noreferrer"><img className="gk-thumb" src={preview} alt="Your menu photo. Opens full size." /></a>}
          {!rows.length && <button type="button" className="btn btn-outline" onClick={() => setRows([newRow()])}>Type the menu instead</button>}
        </div>
      )}

      {rows.length > 0 && !reading && (
        <>
          <h3 className="gk-draft">Check each dish</h3>
          <p className="gk-hint">Nothing is live yet. {sections.length > 1 ? `Your board lists ${sections.map((x) => SECTION[x].toLowerCase()).join(' and ')}, so only the ${slot.label.toLowerCase()} dishes are ticked. The rest stay here for the next menu.` : 'Untick anything you are not serving in this slot.'}</p>
          {rows.map((r) => {
            const flagged = r.flags.length > 0;
            return (
              <fieldset key={r.key} className={`gk-row ${flagged && !r.reviewed && r.serve ? 'flag' : ''} ${r.serve ? '' : 'skip'}`}>
                <legend className="gk-sr">{r.name || 'New item'}</legend>
                <label className="gk-serve"><input type="checkbox" checked={r.serve} onChange={(e) => set(r.key, { serve: e.target.checked })} /><span>{r.section ? SECTION[r.section] : 'Serve'}</span></label>
                <label className="w-name">Dish<input required={r.serve} maxLength={60} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} /></label>
                <label>Price ₹<input required={r.serve} type="number" inputMode="numeric" min="10" max="1000" value={r.price} onChange={(e) => set(r.key, { price: e.target.value })} /></label>
                <label>Plates<input required={r.serve} type="number" inputMode="numeric" min="1" max="500" value={r.capacity} onChange={(e) => set(r.key, { capacity: e.target.value })} /></label>
                <label>Type<select value={r.diet} onChange={(e) => set(r.key, { diet: e.target.value })}><option value="unspecified">Not sure</option><option value="veg">Veg</option><option value="egg">Egg</option><option value="non-veg">Non-veg</option></select></label>
                <label className="w-portion">Portion<input maxLength={80} placeholder="2 rotis, one sabzi" value={r.portion} onChange={(e) => set(r.key, { portion: e.target.value })} /></label>
                <label className="gk-foodphoto" title="Add a food photo (optional)">
                  {r.photo ? <img src={photoUrl(r.photo)} alt="Food" /> : <ImagePlus size={18} aria-hidden="true" />}
                  <span className="gk-sr">Food photo for {r.name || 'this item'}, optional</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => addFoodPhoto(r.key, e.target.files[0])} />
                </label>
                <button type="button" className="icon-btn" aria-label={`Remove ${r.name || 'item'}`} onClick={() => { if (r.lineId) setRemoved((n) => n + 1); setRows((rs) => rs.filter((x) => x.key !== r.key)); }}><Trash2 size={16} /></button>
                {flagged && r.serve && (
                  <div className="gk-flag">
                    <span>{r.flags.join(' ')}</span>
                    <label><input type="checkbox" checked={r.reviewed} onChange={(e) => set(r.key, { reviewed: e.target.checked })} />I checked this</label>
                  </div>
                )}
              </fieldset>
            );
          })}
          {serving.length < settings.maxItemsPerMenu
            ? <button type="button" className="btn btn-outline" onClick={() => setRows((rs) => [...rs, newRow({ section: null })])}><Plus size={16} /> Add a dish</button>
            : <p className="gk-hint">A slot can have up to {settings.maxItemsPerMenu} dishes.{serving.length > settings.maxItemsPerMenu ? ` Untick ${serving.length - settings.maxItemsPerMenu} to publish.` : ''}</p>}

          <div className="gk-earn">
            <p>If every plate sells: ₹{sales} in food, less about ₹{sales - keep(sales)} commission. <b>You would get about ₹{keep(sales)}.</b></p>
            <small>Uses a {settings.commissionPct}% planning rate, not an agreed one. Students pay the ₹{settings.fees.DROP} drop fee on top.</small>
          </div>
          <label className="gk-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />The names, prices and plate counts are right, and I can cook this for the slot.</label>
          <button className="btn btn-primary" disabled={busy || !confirmed || unchecked > 0 || !points.length || !serving.length || serving.length > settings.maxItemsPerMenu}>Publish {slot.label.toLowerCase()} for {day(slot.date, now).toLowerCase()}</button>
          {unchecked > 0 && <p className="gk-hint">{unchecked === 1 ? 'One dish still needs' : `${unchecked} dishes still need`} checking.</p>}
        </>
      )}
    </form>
  );
}

const MODE = { DROP: 'College drop', PICKUP: 'Student collects', DELIVERY: 'To their room' };
const STATUS = { PLACED: 'Placed', PREPARING: 'Cooking', READY: 'Ready', PICKED_UP: 'Picked up', DELIVERED: 'Delivered', MISSED: 'Not collected' };

function PickupForm({ bag, act }) {
  const [code, setCode] = useState('');
  return (
    <form className="gk-handover gk-pickup" onSubmit={async (e) => { e.preventDefault(); if (await act(`/provider/orders/${bag.bag}/handover`, { code })) setCode(''); }}>
      <span><b>{bag.bag}</b> Student will collect this here. Ask for their code.</span>
      <input inputMode="numeric" maxLength={4} required placeholder="Code" aria-label={`Pickup code for ${bag.bag}`} value={code} onChange={(e) => setCode(e.target.value)} />
      <button className="btn btn-veg btn-sm">Hand over</button>
    </form>
  );
}

function PackEditor({ pack, act }) {
  const [p, setP] = useState(pack || { meals: 5, price: 400, cap: 100, validDays: 14, active: false });
  const num = (k, label, min, max) => <label>{label}<input type="number" required min={min} max={max} value={p[k]} onChange={(e) => setP({ ...p, [k]: Number(e.target.value) })} /></label>;
  return (
    <form className="panel gk-packform" onSubmit={(e) => { e.preventDefault(); act('/provider/pack', p, 'PUT'); }}>
      <div>{num('meals', 'Meals', 2, 60)}{num('price', 'Pack price ₹', 50, 10000)}{num('cap', 'Dishes up to ₹', 20, 1000)}{num('validDays', 'Valid for days', 3, 90)}</div>
      <p className="gk-hint">You get ₹{Math.round(p.price / Math.max(1, p.meals))} a meal before commission. Packs already sold keep the terms they were sold with.</p>
      <label className="gk-confirm"><input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} />Sell this pack</label>
      <button className="btn btn-primary btn-sm">Save pack</button>
    </form>
  );
}

function Analytics({ data }) {
  return (
    <section className="panel">
      <p><b>{data.orders}</b> {data.orders === 1 ? 'order' : 'orders'} so far.{data.repeat !== null ? ` ${data.repeat}% of students came back.` : ''} {Object.entries(data.bySlot).map(([k, v]) => `${k}: ${v.orders} for ₹${v.sales}`).join('. ')}.</p>
      <div className="table-wrap"><table className="econ-table">
        <thead><tr><th>Dish</th><th>Sold</th><th>Of what you cooked</th><th>Cook next time</th><th>Worth it</th><th>Filling</th><th>Would reorder</th></tr></thead>
        <tbody>{data.dishes.map((d) => (
          <tr key={d.id}><td><b>{d.name}</b></td><td>{d.sold}</td><td>{d.sellThrough === null ? 'Slot still open' : `${d.sellThrough}%`}</td><td>{d.cookNext === null ? '' : `About ${d.cookNext}`}</td>
            {d.feedback ? ['worth', 'filling', 'reorder'].map((q) => <td key={q}>{d.feedback[q] === null ? '' : `${d.feedback[q]}%`}</td>) : <td colSpan={3}>{d.voters ? `${d.voters} rated it. Shown from 5.` : 'No ratings yet'}</td>}</tr>
        ))}</tbody></table></div>
      <p className="gk-hint">“Cook next time” is your average for the last five slots plus 15%.</p>
    </section>
  );
}

function SlotCard({ menu, act, past }) {
  const { now } = useGhar();
  const [caps, setCaps] = useState({});
  const [swap, setSwap] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const open = menu.state === 'OPEN';
  const c = menu.counts;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const url = `/provider/menus/${menu.id}`;

  return (
    <article className="gk-board gk-slotcard">
      <header>
        <div><h3>{day(menu.date, now)} {menu.slotLabel.toLowerCase()}</h3><p>{total} {total === 1 ? 'order' : 'orders'} · drop at {time(menu.dropAt)}</p></div>
        <p className="gk-cutoff"><b>{menu.state === 'CANCELLED' ? 'Cancelled' : open ? `Open until ${time(menu.cutoffAt)}` : 'Closed'}</b></p>
      </header>
      <ul>
        {menu.items.map((i) => (
          <li key={i.id}>
            <div className="gk-dish"><h4>{i.name}</h4><p>Cook {menu.cookList.find((x) => x.itemId === i.id).quantity} · {i.remaining} of {i.capacity} left · ₹{i.price}</p></div>
            {open && (
              <div className="gk-item-ctl">
                <input type="number" min="1" max="500" aria-label={`Plates of ${i.name}`} value={caps[i.id] ?? i.capacity} onChange={(e) => setCaps((x) => ({ ...x, [i.id]: e.target.value }))} />
                <button type="button" className="btn btn-outline btn-sm" disabled={!caps[i.id] || Number(caps[i.id]) === i.capacity} onClick={() => act(`${url}/items/${i.id}`, { capacity: Number(caps[i.id]) }, 'PATCH')}>Save</button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => act(`${url}/items/${i.id}`, { paused: !i.paused }, 'PATCH')}>{i.paused ? 'Resume' : 'Pause'}</button>
              </div>
            )}
            {!past && (c.PLACED || c.PREPARING) && menu.cookList.find((x) => x.itemId === i.id).quantity > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSwap({ itemId: i.id, from: i.name, name: '' })}>Ran out?</button>
            )}
          </li>
        ))}
      </ul>
      {swap && (
        <form className="gk-swapform" onSubmit={async (e) => { e.preventDefault(); if (await act(`${url}/items/${swap.itemId}/substitute`, { name: swap.name })) setSwap(null); }}>
          <label>Offer instead of {swap.from}<input required autoFocus maxLength={60} value={swap.name} onChange={(e) => setSwap({ ...swap, name: e.target.value })} /></label>
          <button className="btn btn-primary btn-sm">Ask students</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSwap(null)}>Never mind</button>
        </form>
      )}
      {menu.packingList.length > 0 && (
        <details>
          <summary>Packing list</summary>
          <div className="table-wrap"><table className="econ-table"><thead><tr><th>Bag</th><th>Pack</th><th>Goes to</th><th>Status</th></tr></thead>
            <tbody>{menu.packingList.map((b) => (
              <tr key={b.bag}><td><b>{b.bag}</b></td><td>{b.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}{b.substitution === 'PENDING' ? ' (waiting for the student)' : ''}</td><td>{b.goesTo}<br /><small>{MODE[b.mode]}</small></td><td>{STATUS[b.status]}</td></tr>
            ))}</tbody></table></div>
        </details>
      )}
      {!past && menu.packingList.filter((b) => b.mode === 'PICKUP' && b.status === 'READY').map((b) => <PickupForm key={b.bag} bag={b} act={act} />)}
      <p className="gk-earnline">Food ₹{menu.earnings.itemSales}, estimated commission ₹{menu.earnings.deduction}, <b>you get about ₹{menu.earnings.estimated}</b></p>
      {!past && (
        <footer>
          {open && <button type="button" className="btn btn-outline" onClick={() => act(`${url}/close`)}>Close orders now</button>}
          {!open && c.PLACED > 0 && <button type="button" className="btn btn-primary" onClick={() => act(`${url}/status`, { status: 'PREPARING' })}>Start cooking</button>}
          {!open && c.PREPARING > 0 && <button type="button" className="btn btn-primary" onClick={() => act(`${url}/status`, { status: 'READY' })}>Mark all ready</button>}
          {!c.PICKED_UP && !c.DELIVERED && !c.MISSED && (cancelling
            ? <span>{total ? `${total} ${total === 1 ? 'order' : 'orders'} will be refunded. ` : ''}<button type="button" className="btn btn-danger-outline" onClick={() => act(`${url}/cancel`)}>Cancel this slot</button> <button type="button" className="btn btn-ghost" onClick={() => setCancelling(false)}>Keep it</button></span>
            : <button type="button" className="btn btn-ghost" onClick={() => setCancelling(true)}>I can&apos;t cook this slot</button>)}
        </footer>
      )}
    </article>
  );
}

export default function KitchenPage() {
  const { toast } = useApp();
  const [signedIn, setSignedIn] = useState(Boolean(getToken('provider')));
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await gharFetch('/provider/dashboard', { role: 'provider' }));
    } catch (err) {
      if (err.status === 401) { setSignedIn(false); setData(null); } else toast(err.message, 'error');
    }
  }, [toast]);
  useEffect(() => {
    if (!signedIn) return undefined;
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [signedIn, load]);

  if (!signedIn) return <KitchenSignIn onDone={() => setSignedIn(true)} />;
  if (!data) return <div className="container gk-section"><div className="skeleton" style={{ height: 360 }} /></div>;

  const act = async (path, body = {}, method = 'POST') => {
    try {
      const r = await gharFetch(path, { role: 'provider', method, body });
      if (path === '/provider/pack') toast('Meal pack saved.', 'success');
      if (r.asked) toast(`Asked ${r.asked} ${r.asked === 1 ? 'student' : 'students'}.`, 'success');
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      load();
    }
  };
  const { provider } = data;

  return (
    <div className="container gk-section">
      <div className="gk-bar">
        <h1 className="gk-big">{provider.kitchen}</h1>
        <button type="button" className="btn btn-outline" onClick={async () => { await gharFetch('/logout', { role: 'provider', method: 'POST' }).catch(() => {}); setToken('provider', null); setSignedIn(false); setData(null); }}>Sign out</button>
      </div>
      {provider.status === 'APPROVED'
        ? <Publisher provider={provider} menus={data.menus} onPublished={load} />
        : <div className="info-note">{provider.status === 'PENDING' ? 'We are checking your FSSAI number. You can post menus once your kitchen is approved.' : 'Your kitchen is suspended. Contact campus operations.'}</div>}
      <h2 className="gk-h2">Your slots</h2>
      {data.menus.length ? <div className="gk-boards">{data.menus.map((m) => <SlotCard key={m.id} menu={m} act={act} />)}</div> : <p className="gk-hint">Menus you post will show here with their orders.</p>}
      {data.analytics && <><h2 className="gk-h2">What sells</h2><Analytics data={data.analytics} /></>}
      {provider.status === 'APPROVED' && <><h2 className="gk-h2">Your meal pack</h2><PackEditor pack={provider.pack} act={act} /></>}
      {data.history.length > 0 && <details className="gk-history"><summary>Past slots</summary><div className="gk-boards">{data.history.map((m) => <SlotCard key={m.id} menu={m} act={act} past />)}</div></details>}
    </div>
  );
}
