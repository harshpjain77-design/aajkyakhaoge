import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, LocateFixed, MapPin, Search } from 'lucide-react';
import { gharFetch } from '../api/ghar';
import Dialog from './Dialog';
import { useGhar } from './GharContext';

export const placeOf = (c) => `${c.name}, ${c.area}`;

const rad = Math.PI / 180;
export function km(a, b) {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const locate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('This browser cannot share your location. Search for your college instead.'));
  return navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    (e) => reject(new Error(e.code === 1 ? 'Location access is off for this site. Turn it on in your browser, or search for your college.' : 'We could not find your location. Search for your college instead.')),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
});

function RequestCollege({ start, onBack }) {
  const [form, setForm] = useState({ name: start, area: '', city: '', pincode: '', emailDomain: '' });
  const [state, setState] = useState({ busy: false, error: '', done: false });
  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: '', done: false });
    try {
      const here = await locate();
      await gharFetch('/colleges/request', { body: { ...form, ...here } });
      setState({ busy: false, error: '', done: true });
    } catch (err) {
      setState({ busy: false, error: err.message, done: false });
    }
  };
  if (state.done) return <><p>Thanks. {form.name} will show up here once our team has checked it.</p><button type="button" className="btn btn-outline" onClick={onBack}>Back to colleges</button></>;
  return (
    <form onSubmit={submit}>
      {state.error && <div className="error-banner" role="alert">{state.error}</div>}
      {[['name', 'College name'], ['area', 'Area'], ['city', 'City'], ['pincode', 'PIN code'], ['emailDomain', 'College email ending, like iitb.ac.in']].map(([k, label]) => (
        <div className="field" key={k}><label htmlFor={`rc-${k}`}>{label}</label><input id={`rc-${k}`} required value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} /></div>
      ))}
      <p className="gk-hint">Send this while you are on campus. We use your current location to place the college on the map.</p>
      <button className="btn btn-primary" disabled={state.busy}>Ask to add it</button>{' '}
      <button type="button" className="btn btn-ghost" onClick={onBack}>Back</button>
    </form>
  );
}

/** Works like Swiggy's own location panel: search, use my location, or pick a saved address. */
export function LocationDialog({ onClose }) {
  const { config, student, collegeId, setCollege, swiggy } = useGhar();
  const [query, setQuery] = useState('');
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState('');
  const [here, setHere] = useState(null);
  const [saved, setSaved] = useState([]);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (swiggy.connected) gharFetch('/swiggy-addresses').then((d) => setSaved(d.addresses)).catch(() => {});
  }, [swiggy.connected]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = config.colleges.map((c) => ({ ...c, km: here ? km(here, c) : null }));
    const hit = q
      ? all.filter((c) => [c.name, c.area, c.city, c.pincode, ...c.aliases].some((t) => t.toLowerCase().includes(q)))
      : all;
    if (here) hit.sort((a, b) => a.km - b.km);
    return hit.slice(0, here && !q ? 6 : 40);
  }, [query, here, config.colleges]);

  const useMine = async () => {
    setFinding(true);
    setError('');
    try {
      const at = await locate();
      setHere(at);
      const [near] = config.colleges.map((c) => ({ c, km: km(at, c) })).sort((a, b) => a.km - b.km);
      if (near.km <= 1.5) return pick(near.c.id);
      if (near.km > 25) setError('We do not serve a college near you yet. The closest ones are below.');
    } catch (err) {
      setError(err.message);
    }
    return setFinding(false);
  };
  const pick = (id) => {
    setCollege(id);
    onClose();
  };

  if (student) {
    const mine = config.colleges.find((c) => c.id === collegeId);
    return (
      <Dialog title="Your college" onClose={onClose}>
        <p><b>{mine ? placeOf(mine) : ''}</b>{mine ? `, ${mine.city} ${mine.pincode}` : ''}</p>
        <p className="gk-hint">This comes from your college email, so it stays fixed while you are signed in. For delivery to your room, add your hostel and room number at checkout.</p>
      </Dialog>
    );
  }

  return (
    <Dialog title={asking ? 'Add your college' : 'Where is your college?'} onClose={onClose}>
      {asking ? <RequestCollege start={query} onBack={() => setAsking(false)} /> : (
        <>
          <label className="gk-search"><Search size={18} aria-hidden="true" /><span className="gk-sr">Search colleges</span>
            <input type="search" placeholder="College, area or city" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="button" className="gk-locate" onClick={useMine} disabled={finding}>
            <LocateFixed size={20} aria-hidden="true" /><span><b>{finding ? 'Finding you' : 'Use my current location'}</b><small>Finds the college nearest to you</small></span>
          </button>
          {error && <div className="error-banner" role="alert">{error}</div>}
          {saved.length > 0 && !query && (
            <><h3>Saved on Swiggy</h3>
              <ul className="gk-places">{saved.map((a) => (
                <li key={a.text}><button type="button" disabled={!a.college} onClick={() => pick(a.college.id)}><MapPin size={17} aria-hidden="true" /><span><b>{a.label}</b><small>{a.text}{a.college ? `. Near ${a.college.place}` : '. Not near a college we serve'}</small></span></button></li>
              ))}</ul></>
          )}
          <h3>{here && !query ? 'Closest to you' : 'Colleges'}</h3>
          <ul className="gk-places">{list.map((c) => (
            <li key={c.id}><button type="button" aria-current={c.id === collegeId} onClick={() => pick(c.id)}><MapPin size={17} aria-hidden="true" /><span><b>{c.name}</b><small>{c.area}, {c.city} {c.pincode}{c.km !== null ? ` · ${c.km < 10 ? c.km.toFixed(1) : Math.round(c.km)} km away` : ''}</small></span></button></li>
          ))}</ul>
          {!list.length && <p className="gk-hint">No college matches “{query}”.</p>}
          <button type="button" className="btn btn-ghost" onClick={() => setAsking(true)}>My college is not here</button>
        </>
      )}
    </Dialog>
  );
}

export function PlaceButton() {
  const { college, openLocation } = useGhar();
  return (
    <button type="button" className="gk-place" onClick={openLocation}>
      <MapPin size={18} aria-hidden="true" />
      {college ? <span><b>{college.name}</b><small>{college.area}, {college.city}</small></span> : <span><b>Choose your college</b></span>}
      <ChevronDown size={16} aria-hidden="true" />
    </button>
  );
}

export function NoPlace({ what }) {
  const { openLocation } = useGhar();
  return (
    <div className="gk-notyet"><h2>Where is your college?</h2><p>{what}</p>
      <button type="button" className="btn btn-primary" onClick={openLocation}><MapPin size={16} /> Choose your college</button></div>
  );
}
