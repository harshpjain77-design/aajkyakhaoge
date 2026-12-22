import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Camera } from 'lucide-react';
import { gharFetch, photoUrl, setToken, shrinkPhoto } from '../api/ghar';
import { useApp } from '../context/AppContext';
import { useGhar } from '../ghar/GharContext';
import { day, STATUS, time } from '../ghar/format';
import { gsap, reducedMotion, useGSAP } from '../ghar/motion';

const labelOf = (status, mode) => ({ PICKUP: { READY: 'Ready to collect', DELIVERED: 'Collected' }, DROP: { PICKED_UP: 'At your college' } }[mode]?.[status] || STATUS[status]);
const ALL_STEPS = ['PLACED', 'LOCKED', 'PREPARING', 'READY', 'PICKED_UP', 'DELIVERED'];
const QUESTIONS = [['worth', 'Was it worth what you paid?'], ['filling', 'Was it filling?'], ['reorder', 'Would you order it again?']];

function SignInFirst() {
  const { openSignIn } = useGhar();
  return (
    <div className="empty-state"><h2>Sign in to see your orders</h2><p>Use the college email you ordered with.</p>
      <button type="button" className="btn btn-primary" onClick={openSignIn}>Sign in</button></div>
  );
}

export function GharOrdersPage() {
  const { student, now, signOut } = useGhar();
  const { toast } = useApp();
  const [orders, setOrders] = useState(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (student) gharFetch('/orders').then((d) => setOrders(d.orders)).catch((e) => toast(e.message, 'error'));
  }, [student, toast]);
  if (!student) return <SignInFirst />;

  const remove = async () => {
    try {
      await gharFetch('/me', { method: 'DELETE' });
      setToken('student', null);
      await signOut();
      toast('Your data was deleted.');
    } catch (e) {
      toast(e.message, 'error');
      setAsking(false);
    }
  };

  return (
    <div className="container gk-section gk-narrow">
      <h1 className="gk-h2">My orders</h1>
      {!orders && <div className="skeleton" style={{ height: 200 }} />}
      {orders?.length === 0 && <div className="empty-state"><h3>No orders yet</h3><p>Book a plate and it will show up here.</p><Link className="btn btn-primary" to="/ghar-ka-khana">See open menus</Link></div>}
      <ul className="gk-orders">
        {orders?.map((o) => (
          <li key={o.id}>
            <Link to={`/ghar-ka-khana/orders/${o.id}`}>
              <div><b>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</b><span>{o.kitchen} · {day(o.date, now)} {o.slotLabel.toLowerCase()} · {o.bill.packMeals ? 'meal pack' : `₹${o.bill.total}`}{o.live ? ' · demo booking' : ''}</span></div>
              <span className={`status-pill ${o.status}`}>{labelOf(o.status, o.mode)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {student.badge && <p className="gk-badge"><b>{student.badge}</b> You have rated {student.rated} {student.rated === 1 ? 'dish' : 'dishes'}.{student.next ? ` ${student.next.more} more for ${student.next.name}.` : ''} Only you can see this.</p>}
      {window.Notification?.permission === 'default' && orders?.length > 0 && <p><button type="button" className="btn btn-outline" onClick={() => Notification.requestPermission()}>Notify me when my order moves</button></p>}
      <div className="gk-account">
        <button type="button" className="btn btn-outline" onClick={signOut}>Sign out</button>
        {asking
          ? <span>This removes your votes, reviews and unused meal packs, and unlinks your orders for good. <button type="button" className="btn btn-danger-outline" onClick={remove}>Delete my data</button> <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>Keep it</button></span>
          : <button type="button" className="btn btn-ghost" onClick={() => setAsking(true)}>Delete my data</button>}
      </div>
    </div>
  );
}

function Feedback({ order, onSaved }) {
  const { toast } = useApp();
  const { reloadStudent } = useGhar();
  const lines = order.items.filter((i) => i.canRate);
  const [answers, setAnswers] = useState(() => Object.fromEntries(lines.map((i) => [i.dishId, { ...i.myVote, text: i.myReview?.text || '', photo: i.myReview?.photo || null }])));
  const [busy, setBusy] = useState(false);
  const votes = Object.entries(answers).filter(([, a]) => QUESTIONS.some(([q]) => typeof a[q] === 'boolean')).map(([dishId, a]) => ({ dishId, ...a }));
  if (!lines.length) return null;
  const rated = lines.some((i) => i.myVote);

  const addPhoto = async (dishId, file) => {
    if (!file) return;
    try {
      const form = new FormData();
      form.append('photo', await shrinkPhoto(file, 1200), 'food.jpg');
      const { photo } = await gharFetch('/review-photo', { form });
      setAnswers((a) => ({ ...a, [dishId]: { ...a[dishId], photo } }));
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      onSaved((await gharFetch(`/orders/${order.id}/feedback`, { body: { votes } })).order);
      toast('Saved. Thank you.', 'success');
      reloadStudent();
    } catch (e) {
      toast(e.message, 'error');
    }
    setBusy(false);
  };
  return (
    <section className="panel gk-feedback">
      <h2>How was it?</h2>
      <p className="gk-hint">Your answers count towards Campus Picks. Nobody sees who said what, and you can change them later.</p>
      {lines.map((i) => (
        <div key={i.dishId}>
          <h3>{i.name}</h3>
          {QUESTIONS.map(([q, text]) => (
            <div className="gk-q" role="group" aria-label={`${text} ${i.name}`} key={q}>
              <span>{text}</span>
              {[[true, 'Yes'], [false, 'No']].map(([v, l]) => (
                <button key={l} type="button" aria-pressed={answers[i.dishId][q] === v} onClick={() => setAnswers((a) => ({ ...a, [i.dishId]: { ...a[i.dishId], [q]: v } }))}>{l}</button>
              ))}
            </div>
          ))}
          <div className="gk-write">
            <textarea rows={2} maxLength={240} aria-label={`Review of ${i.name}, optional`} placeholder="Anything other students should know? (optional)" value={answers[i.dishId].text} onChange={(e) => setAnswers((a) => ({ ...a, [i.dishId]: { ...a[i.dishId], text: e.target.value } }))} />
            <label className="gk-foodphoto">{answers[i.dishId].photo ? <img src={photoUrl(answers[i.dishId].photo)} alt="Your food" /> : <Camera size={18} aria-hidden="true" />}<span className="gk-sr">Add a photo of {i.name}, optional</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => addPhoto(i.dishId, e.target.files[0])} /></label>
          </div>
        </div>
      ))}
      <button type="button" className="btn btn-primary" disabled={!votes.length || busy} onClick={save}>{rated ? 'Update answers' : 'Save answers'}</button>
    </section>
  );
}

export function GharOrderPage() {
  const { id } = useParams();
  const { student, now } = useGhar();
  const { toast } = useApp();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!student) return undefined;
    const load = () => gharFetch(`/orders/${id}`).then((d) => { setOrder(d.order); setError(''); }).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [id, student]);

  const STEPS = order?.mode === 'PICKUP' ? ALL_STEPS.filter((s) => s !== 'PICKED_UP') : ALL_STEPS;
  const step = order ? STEPS.indexOf(order.status) : -1;
  useGSAP(() => {
    if (!order || reducedMotion()) return;
    gsap.from('.gk-pass', { rotationX: -70, y: -30, autoAlpha: 0, transformOrigin: '50% 0', duration: 0.9 });
    gsap.from('.gk-pass .gk-digit', { yPercent: 80, autoAlpha: 0, stagger: 0.08, delay: 0.35 });
  }, { dependencies: [Boolean(order)] });
  useGSAP(() => {
    if (step >= 0) gsap.to('.gk-track-fill', { scaleX: step / (STEPS.length - 1), duration: reducedMotion() ? 0 : 1 });
  }, { dependencies: [step, STEPS.length] });

  if (!student) return <SignInFirst />;
  if (error && !order) return <div className="empty-state"><h2>We could not open this order</h2><p>{error}</p><Link className="btn btn-primary" to="/ghar-ka-khana/orders">My orders</Link></div>;
  if (!order) return <div className="container gk-section"><div className="skeleton" style={{ height: 360 }} /></div>;

  const act = async (path, body) => {
    try {
      setOrder((await gharFetch(`/orders/${id}/${path}`, { method: 'POST', body })).order);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const active = step >= 0 && order.status !== 'DELIVERED';

  return (
    <div className="container gk-section gk-narrow">
      <Link to="/ghar-ka-khana/orders" className="btn btn-ghost gk-back"><ArrowLeft size={16} /> My orders</Link>

      {order.substitution?.status === 'PENDING' && active && (
        <section className="panel gk-swap" role="alert">
          <h2>{order.substitution.from} has run out</h2>
          <p>{order.kitchen} can give you <b>{order.substitution.to}</b> at the same price.{order.substitution.note ? ` “${order.substitution.note}”` : ''} If you say no, you get {order.bill.packMeals ? 'your meal' : `your full ₹${order.bill.total}`} back.</p>
          <button type="button" className="btn btn-primary" onClick={() => act('substitution', { accept: true })}>Take {order.substitution.to}</button>{' '}
          <button type="button" className="btn btn-outline" onClick={() => act('substitution', { accept: false })}>Cancel and refund</button>
        </section>
      )}

      <section className={`gk-pass ${active ? '' : 'done'}`}>
        <div>
          <h1>{active ? `${day(order.date, now)}, ${time(order.dropAt)}` : labelOf(order.status, order.mode)}</h1>
          <p>{{ DROP: `Collect at the gate of ${order.college?.place}`, PICKUP: `Collect from ${order.kitchen}${order.kitchenPlace ? `, near ${order.kitchenPlace}` : ''}`, DELIVERY: `To ${order.address}, ${order.college?.place}` }[order.mode]}</p>
          <p>Bag <b>{order.id}</b></p>
        </div>
        {active && (
          <div className="gk-code">
            <span>Pickup code</span>
            <strong aria-label={order.handoverCode.split('').join(' ')}>{order.handoverCode.split('').map((c, i) => <span className="gk-digit" key={i} aria-hidden="true">{c}</span>)}</strong>
            <small>{order.mode === 'DROP' ? 'Tell it to the person at the gate' : order.mode === 'PICKUP' ? 'Tell it to the kitchen' : 'Tell it to the rider'}</small>
          </div>
        )}
      </section>

      {step >= 0 && (
        <ol className="gk-track" style={{ '--steps': STEPS.length }}>
          <li className="gk-track-line" aria-hidden="true"><i className="gk-track-fill" /></li>
          {STEPS.map((s, i) => <li key={s} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}><i />{labelOf(s, order.mode)}</li>)}
        </ol>
      )}
      {order.refund && <div className="info-note">{order.refund.meals ? `${order.refund.meals} ${order.refund.meals === 1 ? 'meal' : 'meals'} returned to your pack.` : { PENDING: `₹${order.refund.amount} is on its way back.`, FAILED: `We are still working on your ₹${order.refund.amount} refund.` }[order.refund.status] || `₹${order.refund.amount} refunded.`} {order.refund.reason}{order.refund.status === 'SIMULATED' ? ' (Refunds are simulated here.)' : ''}</div>}
      {order.live && <p className="gk-swiggy-note">The dish and price came from Swiggy. This booking is a demo and was not sent to Swiggy or the restaurant.</p>}
      {order.status === 'PICKED_UP' && order.mode === 'DROP' && <p className="gk-hint">Your bag waits {order.gateWaitMinutes} minutes after {time(order.dropAt)}.</p>}
      {order.status === 'MISSED' && <div className="error-banner">Your bag was not collected within {order.gateWaitMinutes} minutes of {time(order.dropAt)}. Contact campus support with bag number {order.id} for help.</div>}

      <Feedback key={order.id + order.status} order={order} onSaved={setOrder} />

      <section className="panel">
        <h2 className="panel-title">{order.kitchen}</h2>
        {order.items.map((i) => (
          <div className="bill-row" key={i.itemId}>
            <span>{i.quantity} × {order.substitution?.status === 'ACCEPTED' && order.substitution.itemId === i.itemId ? `${order.substitution.to} (instead of ${i.name})` : i.name}</span>
            <span>₹{i.price * i.quantity}</span>
          </div>
        ))}
        {!order.bill.packMeals && <div className="bill-row"><span>{order.mode === 'PICKUP' ? 'Pickup' : 'Delivery fee'}</span><span>{order.bill.fee ? `₹${order.bill.fee}` : 'Free'}</span></div>}
        <div className="bill-row total"><span>{{ PACK: 'Paid with your meal pack', UPI: 'Paid by UPI', CARD: 'Paid by card', WALLET: 'Paid from wallet', RAZORPAY: 'Paid with Razorpay' }[order.paymentMethod]}</span><span>{order.bill.packMeals ? `${order.bill.packMeals} ${order.bill.packMeals === 1 ? 'meal' : 'meals'}` : `₹${order.bill.total}`}</span></div>
        {order.canCancel && <><button type="button" className="btn btn-danger-outline" onClick={() => act('cancel')}>Cancel order</button><p className="gk-hint">Full refund until {time(order.cutoffAt)}, or until the kitchen closes the slot early.</p></>}
      </section>
    </div>
  );
}
