import React, { useCallback, useEffect, useState } from 'react';
import { gharFetch } from '../api/ghar';
import { useApp } from '../context/AppContext';
import { useGhar } from '../ghar/GharContext';
import { NoPlace, PlaceButton } from '../ghar/location';
import { collect } from '../ghar/pay';

const DIETS = [['any', 'Anything'], ['veg', 'Veg only'], ['egg', 'Egg dishes'], ['non-veg', 'Non-veg']];

function MyPack({ pack, reload }) {
  const { config } = useGhar();
  const { toast } = useApp();
  const [asking, setAsking] = useState(false);
  const act = async (fn, done) => {
    try {
      const r = await fn();
      toast(typeof done === 'function' ? done(r) : done, 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
    setAsking(false);
    reload();
  };
  const setAuto = (auto) => act(() => gharFetch(`/packs/${pack.id}`, { method: 'PATCH', body: { auto } }), auto ? 'Auto-booking is on.' : 'Auto-booking is off.');
  return (
    <article className="gk-pack mine">
      <h3>{pack.kitchen}</h3>
      <p className="gk-packleft"><b>{pack.left}</b> of {pack.meals} meals left</p>
      <div className="gk-meter"><i style={{ width: `${(pack.left / pack.meals) * 100}%` }} /></div>
      <p className="gk-hint">Covers dishes up to ₹{pack.cap}, drop included. Use by {new Date(pack.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.</p>
      <fieldset className="gk-auto">
        <legend>Book a plate for me every day</legend>
        <select aria-label="Meal" value={pack.auto?.slot || ''} onChange={(e) => setAuto(e.target.value ? { slot: e.target.value, diet: pack.auto?.diet || 'any' } : null)}>
          <option value="">Off</option>{config.slots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        {pack.auto && <select aria-label="Diet" value={pack.auto.diet} onChange={(e) => setAuto({ ...pack.auto, diet: e.target.value })}>{DIETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      </fieldset>
      {pack.auto && <p className="gk-hint">When {pack.kitchen} posts its {config.slots.find((s) => s.id === pack.auto.slot)?.label.toLowerCase()} menu, we book the first dish that fits. Cancel before the cut-off and the meal comes back.</p>}
      {asking
        ? <p>You would get back the price of the unused meals. <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => act(() => gharFetch(`/packs/${pack.id}/refund`, { method: 'POST' }), (r) => `₹${r.amount} refunded.`)}>Refund unused meals</button> <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(false)}>Keep the pack</button></p>
        : pack.left > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(true)}>End this pack</button>}
    </article>
  );
}

export default function PacksPage() {
  const { collegeId, college, requireStudent, student, config } = useGhar();
  const { toast } = useApp();
  const [data, setData] = useState(null);
  const load = useCallback(() => { if (collegeId) gharFetch(`/packs?collegeId=${collegeId}`).then(setData).catch((e) => toast(e.message, 'error')); }, [collegeId, toast]);
  useEffect(load, [load, student]);

  const buy = async (o) => {
    if (!(await requireStudent())) return;
    try {
      const started = await gharFetch('/packs', { body: { providerId: o.providerId } });
      await gharFetch(`/packs/${started.passId}/confirm`, { body: { proof: await collect(started, `${o.meals} meals from ${o.kitchen}`) } });
      toast(`${o.meals} meals from ${o.kitchen} are ready to use.`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
    load();
  };

  return (
    <div className="container gk-section">
      <div className="gk-bar"><h1 className="gk-big">Meal packs</h1><PlaceButton /></div>
      <p className="gk-lead">Pay once for several meals from a kitchen you like. Use them one at a time, or have a plate booked for you every day.</p>
      {!collegeId ? <NoPlace what="Packs come from kitchens that serve your college." /> : (
        <>
          {data?.mine.length > 0 && <><h2 className="gk-h2">Your packs</h2><div className="gk-packs">{data.mine.map((p) => <MyPack key={p.id} pack={p} reload={load} />)}</div></>}
          <h2 className="gk-h2">Kitchens serving {college?.name}</h2>
          {data?.offers.length === 0 && <p className="gk-hint">No kitchen here sells a pack yet.</p>}
          <div className="gk-packs">{data?.offers.map((o) => (
            <article className="gk-pack" key={o.providerId}>
              <h3>{o.kitchen}</h3><p>{o.about}</p>
              <p className="gk-packprice"><b>₹{o.price}</b> for {o.meals} meals</p>
              <p className="gk-hint">₹{Math.round(o.price / o.meals)} a meal, drop fee included. Dishes up to ₹{o.cap}. Use within {o.validDays} days, and unused meals can be refunded.</p>
              <button type="button" className="btn btn-primary" onClick={() => buy(o)}>Buy for ₹{o.price}</button>
              {config.payments === 'simulated' && <p className="gk-hint">Payment is simulated.</p>}
            </article>
          ))}</div>
        </>
      )}
    </div>
  );
}
