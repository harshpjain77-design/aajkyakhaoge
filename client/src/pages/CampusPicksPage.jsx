import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { gharFetch, photoUrl } from '../api/ghar';
import DishDialog from '../ghar/DishDialog';
import { DietMark } from '../ghar/bits';
import { useGhar } from '../ghar/GharContext';
import { day, time } from '../ghar/format';
import { NoPlace, PlaceButton } from '../ghar/location';
import { Flip, gsap, reducedMotion, useRise } from '../ghar/motion';

const LISTS = {
  budget: { title: 'Budget Picks', says: 'said worth the price', about: 'say these are worth what they paid.' },
  filling: { title: 'Filling Picks', says: 'said filling', about: 'say these make a full meal.' },
  lateNight: { title: 'Late-Night Picks', says: 'would order again', about: 'would order these again, and you can get them at 9 PM or later.' },
};

export default function CampusPicksPage() {
  const { collegeId, college, version, checkout, now, config } = useGhar();
  const [data, setData] = useState(null);
  const [menus, setMenus] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('budget');
  const [budget, setBudget] = useState(150);
  const [showing, setShowing] = useState(null); // another college's list, if chosen
  const [dish, setDish] = useState(null);
  const root = useRef(null);
  const flip = useRef(null);
  const counted = useRef(false);

  const snapshot = () => { if (!reducedMotion()) flip.current = Flip.getState('.gk-rank li'); };

  useEffect(() => { setShowing(null); }, [collegeId]);
  useEffect(() => {
    if (!collegeId) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const [p, m] = await Promise.all([
          gharFetch(`/picks?collegeId=${collegeId}&showing=${showing || collegeId}&maxTotal=${budget}${counted.current ? '' : '&opened=1'}`),
          gharFetch(`/menus?collegeId=${collegeId}`),
        ]);
        counted.current = true;
        if (!live) return;
        snapshot();
        setData(p);
        setMenus(m.menus.filter((x) => x.state === 'OPEN'));
        setError('');
      } catch (err) {
        if (live) setError(err.message);
      }
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [collegeId, showing, budget, version]);

  const current = data && !data.lists[tab] ? 'budget' : tab;
  const list = data?.lists[current];
  const place = data?.college.place;

  useLayoutEffect(() => {
    if (!list || reducedMotion()) return;
    if (flip.current) {
      Flip.from(flip.current, {
        targets: '.gk-rank li', duration: 0.6, ease: 'power3.inOut', absolute: true, stagger: 0.03,
        onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, stagger: 0.05 }),
      });
      flip.current = null;
    }
    gsap.fromTo('.gk-meter i', { scaleX: 0 }, { scaleX: 1, duration: 0.9, stagger: 0.06, delay: 0.15 });
  }, [list]);
  useRise(root, [Boolean(data), current]);

  return (
    <div ref={root}>
      <section className="gk-picks-top">
        <div className="container">
          <div>
            <h1>Campus Picks</h1>
            <p>{college ? <>What students at <b>{place || `${college.name}, ${college.area}`}</b> recommend.</> : 'What students at your college recommend.'} Only people who ordered a dish and collected it can rate it, and kitchens cannot pay to move up.</p>
          </div>
          <PlaceButton />
        </div>
      </section>
      <section className="container gk-section">
        {!collegeId && <NoPlace what="Picks come from students at one college, so we need to know yours." />}
        {error && <div className="error-banner" role="alert">{error}</div>}
        {collegeId && !data && !error && <div className="skeleton" style={{ height: 320 }} />}
        {collegeId && data && (
          <>
            {data.simulated && <div className="info-note">These rankings include simulated votes made for a demo. They are not real student feedback.</div>}
            {data.nearby.length > 0 && (
              <div className="gk-near" role="group" aria-label="Whose picks to show">
                <span>Picks from</span>
                {[{ id: collegeId, place: college ? `${college.name}, ${college.area}` : 'My college' }, ...data.nearby].map((c) => (
                  <button key={c.id} type="button" aria-pressed={c.id === (showing || collegeId)} onClick={() => setShowing(c.id === collegeId ? null : c.id)}><MapPin size={14} aria-hidden="true" /> {c.place}{c.km !== undefined ? ` · ${c.km} km` : ''}</button>
                ))}
              </div>
            )}
            <div className="gk-tabs" role="group" aria-label="Pick list">
              {Object.entries(LISTS).filter(([k]) => data.lists[k]).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={k === current} onClick={() => { snapshot(); setTab(k); }}>{l.title}</button>
              ))}
            </div>
            <div className="gk-listhead">
              <p>{place} students {LISTS[current].about}{list.enough ? ' Recent ratings count more.' : ''}</p>
              {current === 'budget' && (
                <label className="gk-range">Up to <b>₹{budget}</b> in total
                  <input type="range" min="40" max="250" step="5" value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></label>
              )}
            </div>

            {list.enough ? (
              <ol className="gk-rank">
                {list.items.map((d, n) => (
                  <li key={d.dishId} data-flip-id={d.dishId}>
                    <span className="gk-pos">{n + 1}</span>
                    {d.photo && <img src={photoUrl(d.photo)} alt="" loading="lazy" />}
                    <div className="gk-dish">
                      <h3><DietMark diet={d.diet} /> <button type="button" onClick={() => setDish(d.dishId)}>{d.name}</button></h3>
                      <p>{d.kitchen}{d.portion ? ` · ${d.portion}` : ''}</p>
                      <div className="gk-meter"><i style={{ width: `${d.percent}%` }} /></div>
                      <p className="gk-said"><MapPin size={14} aria-hidden="true" /> <span><b>{d.percent}%</b> of {d.voters} students at <b>{place}</b> {LISTS[current].says}</span></p>
                    </div>
                    <div className="gk-price"><b>₹{d.total}</b><span>₹{d.price} + ₹{config.settings.fees.DROP} fee</span></div>
                    <div className="gk-pick-act">
                      <button type="button" className="gk-add" disabled={!d.available} aria-label={`Book ${d.name}`} onClick={() => checkout({ menuId: d.slot.menuId, source: 'picks', items: [{ itemId: d.slot.itemId, quantity: 1 }] })}>Book</button>
                      <small>{d.available ? `${day(d.slot.date, now)} ${d.slot.slotLabel.toLowerCase()}, ${time(d.slot.dropAt)}` : d.reason}</small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <>
                <div className="gk-notyet" data-rise>
                  <h2>Not enough ratings yet</h2>
                  <p>A dish needs answers from {data.minVoters} students at {place}, and a list needs three such dishes. This one has {list.qualified}{current === 'budget' ? ` at ₹${budget} or less` : ''}. Order, collect and rate to help fill it.</p>
                </div>
                {menus.length > 0 && <h2 className="gk-h2">Open to order now</h2>}
                <ul className="gk-rank gk-plain">
                  {menus.flatMap((m) => m.items.filter((i) => i.state === 'AVAILABLE' && (current !== 'budget' || i.total <= budget)).map((i) => (
                    <li key={i.id}>
                      <div className="gk-dish"><h3><DietMark diet={i.diet} /> {i.name}</h3><p>{m.provider.kitchen} · {day(m.date, now)} {m.slotLabel.toLowerCase()}</p></div>
                      <div className="gk-price"><b>₹{i.total}</b><span>₹{i.price} + ₹{i.fee} fee</span></div>
                      <button type="button" className="gk-add" aria-label={`Book ${i.name}`} onClick={() => checkout({ menuId: m.id, items: [{ itemId: i.id, quantity: 1 }] })}>Book</button>
                    </li>
                  ))).slice(0, 12)}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      {dish && <DishDialog dishId={dish} showing={showing} onClose={() => setDish(null)} />}
    </div>
  );
}
