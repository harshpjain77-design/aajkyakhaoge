let script = null;
function loadRazorpay() {
  script ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => { script = null; reject(new Error('The payment window could not load. Check your internet and try again.')); };
    document.head.append(s);
  });
  return script;
}

/** Opens Razorpay when the server uses it. Resolves with proof of payment, or undefined when payment is simulated. */
export async function collect(started, description) {
  if (started.mode !== 'razorpay') return undefined;
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    new window.Razorpay({
      key: started.key, order_id: started.orderId, amount: started.amount, currency: 'INR', name: 'Ghar Ka Khana', description, theme: { color: '#17382c' },
      handler: (r) => resolve({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => reject(new Error('Payment was not completed. Nothing was charged.')) },
    }).open();
  });
}
