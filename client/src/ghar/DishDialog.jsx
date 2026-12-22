import React, { useEffect, useState } from 'react';
import { gharFetch, photoUrl } from '../api/ghar';
import { useApp } from '../context/AppContext';
import Dialog from './Dialog';
import { DietMark } from './bits';
import { day, time } from './format';
import { useGhar } from './GharContext';

const monthName = (m) => new Date(`${m}-15`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

export default function DishDialog({ dishId, showing, onClose }) {
  const { collegeId, checkout, now, student } = useGhar();
  const { toast } = useApp();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [reported, setReported] = useState([]);
  const at = showing || collegeId;

  useEffect(() => {
    gharFetch(`/dishes/${encodeURIComponent(dishId)}?collegeId=${collegeId}&showing=${at}`).then(setD).catch((e) => setError(e.message));
  }, [dishId, collegeId, at]);

  const report = async (id) => {
    try {
      await gharFetch(`/reviews/${id}/report`, { method: 'POST' });
      setReported((r) => [...r, id]);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Dialog title={d?.name || 'Dish'} onClose={onClose}>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {!d && !error && <div className="skeleton" style={{ height: 180 }} />}
      {d && (
        <div className="gk-dishpage">
          {d.photo && <img className="gk-dishphoto" src={photoUrl(d.photo)} alt="" />}
          <p><DietMark diet={d.diet} /> {d.kitchen}{d.portion ? ` · ${d.portion}` : ''}</p>
          <h3>What {d.place} students say</h3>
          {d.shares ? (
            <ul className="gk-shares">
              {[['worth', 'said worth the price'], ['filling', 'said filling'], ['reorder', 'would order again']].filter(([k]) => d.shares[k] !== null).map(([k, l]) => (
                <li key={k}><b>{d.shares[k]}%</b><span>{l}</span></li>
              ))}
            </ul>
          ) : <p className="gk-hint">Not enough ratings yet. {d.voters} of the {d.minVoters} students needed have rated it.</p>}
          {d.summary && <p className="gk-summary">{d.summary.text} <small>{d.summary.by === 'ai' ? `AI summary of ${d.summary.from} reviews` : `Counted from ${d.summary.from} reviews`}</small></p>}
          {d.reviews.map((r) => (
            <div className="gk-review" key={r.id}>
              {r.photo && <img src={photoUrl(r.photo)} alt="From a student" loading="lazy" />}
              <div>{r.text && <p>{r.text}</p>}
                <small>Student at {d.place}, {monthName(r.month)} {student && (reported.includes(r.id) ? '· Reported' : <button type="button" className="gk-textbtn" onClick={() => report(r.id)}>Report</button>)}</small></div>
            </div>
          ))}
          {d.slot && (
            <button type="button" className="btn btn-primary gk-wide" disabled={!d.available} onClick={() => { onClose(); checkout({ menuId: d.slot.menuId, source: 'picks', items: [{ itemId: d.slot.itemId, quantity: 1 }] }); }}>
              {d.available ? `Book for ₹${d.total}, ${day(d.slot.date, now).toLowerCase()} at ${time(d.slot.dropAt)}` : d.reason}
            </button>
          )}
          {!d.slot && <p className="gk-hint">{d.reason}.</p>}
        </div>
      )}
    </Dialog>
  );
}
