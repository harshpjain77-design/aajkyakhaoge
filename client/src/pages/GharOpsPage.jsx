import React, { useCallback, useEffect, useState } from 'react';
import { getToken, gharFetch, setToken } from '../api/ghar';
import { useApp } from '../context/AppContext';
import { useGhar } from '../ghar/GharContext';
import { day, time } from '../ghar/format';

const STATUS = { PLACED: 'Placed', PREPARING: 'Cooking', READY: 'Ready at kitchen', PICKED_UP: 'With rider', DELIVERED: 'Delivered', MISSED: 'Not collected' };
const pct = (v) => (v === null ? 'No data' : `${v}%`);

function Handover({ bag, act }) {
  const [code, setCode] = useState('');
  return (
    <form className="gk-handover" onSubmit={async (e) => { e.preventDefault(); if (await act(`/ops/orders/${bag.id}/handover`, { code })) setCode(''); }}>
      <input inputMode="numeric" maxLength={4} required placeholder="Code" aria-label={`Pickup code for ${bag.id}`} value={code} onChange={(e) => setCode(e.target.value)} />
      <button className="btn btn-veg btn-sm">Hand over</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(`/ops/orders/${bag.id}/missed`)}>Not collected</button>
    </form>
  );
}

export default function GharOpsPage() {
  const { toast } = useApp();
  const { config, now } = useGhar();
  const [signedIn, setSignedIn] = useState(Boolean(getToken('ops')));
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await gharFetch('/ops/overview', { role: 'ops' }));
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

  if (!signedIn) {
    return (
      <form className="panel gk-login" onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          setToken('ops', (await gharFetch('/ops/login', { role: 'ops', body: { passcode } })).token);
          setSignedIn(true);
        } catch (err) { setError(err.message); }
      }}>
        <h1 className="panel-title">Operations sign-in</h1>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <div className="field"><label htmlFor="ops-pass">Passcode</label><input id="ops-pass" type="password" required value={passcode} onChange={(e) => setPasscode(e.target.value)} /></div>
        <button className="btn btn-primary gk-wide">Sign in</button>
        {config.demoMode && <p className="gk-hint">Demo passcode: <button type="button" className="gk-textbtn" onClick={() => setPasscode('ops-demo')}>ops-demo</button></p>}
      </form>
    );
  }
  if (!data) return <div className="container gk-section"><div className="skeleton" style={{ height: 360 }} /></div>;

  const act = async (path, body = {}) => {
    try {
      await gharFetch(path, { role: 'ops', body });
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      load();
    }
  };
  const { slots: s, picks: p } = data.metrics;
  const pending = data.providers.filter((x) => x.status !== 'APPROVED');
  const ready = data.menus.filter((m) => m.ready > 0);

  const measures = [
    ['Slots', [
      ['Time from photo to published menu', s.menuUploadSeconds === null ? 'No data' : `${s.menuUploadSeconds} s`], ['Photo lines corrected by kitchens', pct(s.correctionRate)],
      ['Menu views that became orders', pct(s.menuToOrder)], ['Orders delivered', pct(s.fulfilment)], ['Slots oversold', s.oversold],
      ['Handed over within 10 min of drop time', pct(s.onTime)], ['Orders per drop', s.ordersPerTrip ?? 'No data'], ['Students who ordered again', pct(s.repeatStudents)],
    ]],
    ['Campus Picks', [
      ['Times opened', p.opens], ['Orders started from Picks', p.ordersFromPicks], ['Opens that became orders', pct(p.pickToOrder)], ['Picked dishes ordered again', pct(p.repeatPicks)],
      ['Delivered dishes that got a rating', pct(p.voteRate)], ['Dishes with enough ratings', p.dishesPastThreshold], ['Votes rejected', p.votesRejected],
    ]],
  ];

  return (
    <div className="container gk-section">
      <div className="gk-bar"><h1 className="gk-big">Operations</h1>
        <button type="button" className="btn btn-outline" onClick={async () => { await gharFetch('/logout', { role: 'ops', method: 'POST' }).catch(() => {}); setToken('ops', null); setSignedIn(false); setData(null); }}>Sign out</button></div>

      {pending.length > 0 && <>
        <h2 className="gk-h2">Kitchens to review</h2>
        {pending.map((k) => (
          <div className="panel gk-line" key={k.id}>
            <div><b>{k.kitchen}</b><p className="gk-hint">{k.ownerName} · {k.phone} · near {k.place} · FSSAI {k.fssai || 'not given'}{k.status === 'SUSPENDED' ? ' · Suspended' : ''}. <a href="https://foscos.fssai.gov.in/" target="_blank" rel="noreferrer">Check the number on the FSSAI site</a> before approving.</p></div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => act(`/ops/providers/${k.id}/status`, { status: 'APPROVED' })}>Approve</button>
          </div>
        ))}
      </>}

      {data.colleges.length > 0 && <><h2 className="gk-h2">Colleges to add</h2>{data.colleges.map((c) => (
        <div className="panel gk-line" key={c.id}><div><b>{c.name}</b><p className="gk-hint">{c.area}, {c.city} {c.pincode} · @{c.emailDomains[0]} · <a href={`https://www.google.com/maps?q=${c.lat},${c.lng}`} target="_blank" rel="noreferrer">See on map</a></p></div>
          <span><button type="button" className="btn btn-primary btn-sm" onClick={() => act(`/ops/colleges/${c.id}/status`, { status: 'APPROVED' })}>Add</button> <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(`/ops/colleges/${c.id}/status`, { status: 'REJECTED' })}>Decline</button></span></div>
      ))}</>}
      {data.reports.length > 0 && <><h2 className="gk-h2">Reported reviews</h2>{data.reports.map((v) => (
        <div className="panel gk-line" key={v.id}><div><b>{v.dish}</b><p className="gk-hint">“{v.text || 'Photo only'}” · {v.reports} {v.reports === 1 ? 'report' : 'reports'}{v.hidden ? ' · Hidden for now' : ''}</p></div>
          <span><button type="button" className="btn btn-outline btn-sm" onClick={() => act(`/ops/reviews/${v.id}`, { hidden: false })}>Keep</button> <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => act(`/ops/reviews/${v.id}`, { hidden: true })}>Hide</button></span></div>
      ))}</>}

      {data.menus.some((m) => m.live && m.placed + m.preparing > 0) && <><h2 className="gk-h2">Demo bookings at Swiggy restaurants</h2>
        <p className="gk-hint">These restaurants are not signed in here and have not received anything. Move the demo along for them.</p>
        {data.menus.filter((m) => m.live && m.placed + m.preparing > 0).map((m) => (
          <div className="panel gk-line" key={m.id}><div><b>{m.kitchen}</b><p className="gk-hint">{day(m.date, now)} {m.slotLabel.toLowerCase()} · {m.placed + m.preparing} {m.placed + m.preparing === 1 ? 'booking' : 'bookings'}</p></div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => act(`/ops/menus/${m.id}/advance`)}>{m.placed ? 'Start cooking' : 'Mark ready'}</button></div>
        ))}</>}

      <h2 className="gk-h2">Collect from kitchens</h2>
      {!ready.length && <p className="gk-hint">Bags appear here once a kitchen marks them ready.</p>}
      {ready.map((m) => (
        <div className="panel gk-line" key={m.id}><div><b>{m.kitchen}</b><p className="gk-hint">{day(m.date, now)} {m.slotLabel.toLowerCase()} · {m.ready} {m.ready === 1 ? 'bag' : 'bags'} ready</p></div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => act(`/ops/menus/${m.id}/pickup`)}>Mark picked up</button></div>
      ))}

      <h2 className="gk-h2">Drops</h2>
      {!data.drops.length && <p className="gk-hint">No orders yet for upcoming drops.</p>}
      {data.drops.map((d) => (
        <details className="panel" key={d.key} open={d.bags.some((b) => !['DELIVERED', 'MISSED'].includes(b.status))}>
          <summary>{d.place}, {day(d.date, now)} {time(d.dropAt)} <small>{d.bags.length} {d.bags.length === 1 ? 'bag' : 'bags'}</small></summary>
          <ul className="gk-bags">{d.bags.map((b) => (
            <li key={b.id}><div><b>{b.id}</b> {b.items.join(', ')}<span>{b.kitchen}{b.mode === 'DELIVERY' ? `. Take to: ${b.address || 'address removed'}` : ''}</span></div>{b.status === 'PICKED_UP' ? <Handover bag={b} act={act} /> : <span className={`status-pill ${b.status}`}>{STATUS[b.status]}</span>}</li>
          ))}</ul>
        </details>
      ))}

      <h2 className="gk-h2">How the pilot is doing</h2>
      <div className="split-grid-equal">{measures.map(([title, list]) => (
        <section className="panel" key={title}><h3>{title}</h3><dl className="gk-measures">{list.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v === 'No data' ? 'none' : ''}>{v}</dd></div>)}</dl></section>
      ))}</div>

      {data.refunds.length > 0 && <><h2 className="gk-h2">Refunds</h2><section className="panel"><ul className="gk-bags">{data.refunds.map((r) => <li key={r.id}><div><b>{r.id}</b> {r.meals ? `${r.meals} pack ${r.meals === 1 ? 'meal' : 'meals'}` : `₹${r.amount}`}<span>{r.reason}{{ SIMULATED: ' Simulated.', PENDING: ' On its way.', FAILED: ' The payment service refused it.' }[r.status] || ''}</span></div>{r.status === 'FAILED' && <button type="button" className="btn btn-outline btn-sm" onClick={() => act(`/ops/orders/${r.id}/retry-refund`)}>Try again</button>}</li>)}</ul></section></>}

      <details className="gk-history"><summary>Approved kitchens</summary>{data.providers.filter((k) => k.status === 'APPROVED').map((k) => (
        <div className="panel gk-line" key={k.id}><b>{k.kitchen}</b><button type="button" className="btn btn-danger-outline btn-sm" onClick={() => act(`/ops/providers/${k.id}/status`, { status: 'SUSPENDED' })}>Suspend</button></div>
      ))}</details>
    </div>
  );
}
