const crypto = require('crypto');
const { fail } = require('./errors');

/**
 * With RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET set, students pay through Razorpay Checkout.
 * Without them, payment is simulated and the app says so.
 */
const live = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

async function api(path, body) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Basic ${auth}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.description || `Razorpay answered ${res.status}`);
  return data;
}

/** Call with a record that has { id, gateway }. The gateway order is remembered on the record. */
async function start(record, rupees) {
  if (!live()) return { mode: 'simulated' };
  try {
    const order = await api('/orders', { amount: rupees * 100, currency: 'INR', receipt: record.id });
    record.gateway = { orderId: order.id, amount: rupees };
    return { mode: 'razorpay', key: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount: rupees * 100 };
  } catch (err) {
    console.error('[payments]', err.message);
    return fail(502, 'The payment service is not responding. Nothing was charged. Please try again.');
  }
}

/** Returns the payment id, or null when simulated. Never trusts the order id sent by the browser. */
function verify(record, rupees, proof) {
  if (!live()) return null;
  const g = record.gateway;
  if (!g || !proof?.paymentId || !proof?.signature) fail(402, 'Payment was not completed.');
  if (g.amount !== rupees) fail(409, 'The total changed. Please pay again.');
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${g.orderId}|${proof.paymentId}`).digest();
  const given = Buffer.from(String(proof.signature), 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(expected, given)) fail(402, 'Payment could not be verified.');
  return proof.paymentId;
}

async function refund(paymentId, rupees) {
  return (await api(`/payments/${encodeURIComponent(paymentId)}/refund`, { amount: rupees * 100 })).id;
}

module.exports = { live, start, verify, refund };
