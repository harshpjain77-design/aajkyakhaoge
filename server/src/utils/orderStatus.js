const STATUS_STEPS = [
  { key: 'PLACED', label: 'Order Placed', description: 'We have received your order.' },
  { key: 'CONFIRMED', label: 'Confirmed', description: 'Restaurant accepted your order.' },
  { key: 'PREPARING', label: 'Preparing', description: 'Chefs are freshly preparing your food.' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', description: 'Delivery partner is on the way.' },
  { key: 'DELIVERED', label: 'Delivered', description: 'Order delivered. Enjoy your meal!' },
];

// Simulated timeline (in seconds) so order tracking visibly progresses during a demo session
const THRESHOLDS_SECONDS = {
  CONFIRMED: 8,
  PREPARING: 25,
  OUT_FOR_DELIVERY: 55,
  DELIVERED: 90,
};

function computeLiveOrder(order) {
  if (!order) return null;
  if (order.status === 'CANCELLED') {
    return {
      ...order,
      currentStatus: 'CANCELLED',
      stepIndex: -1,
      canCancel: false,
      etaMinutes: 0,
      steps: STATUS_STEPS,
    };
  }

  const elapsedSec = Math.max(0, (Date.now() - new Date(order.createdAt).getTime()) / 1000);
  let currentStatus = 'PLACED';
  let stepIndex = 0;

  if (elapsedSec >= THRESHOLDS_SECONDS.DELIVERED) {
    currentStatus = 'DELIVERED';
    stepIndex = 4;
  } else if (elapsedSec >= THRESHOLDS_SECONDS.OUT_FOR_DELIVERY) {
    currentStatus = 'OUT_FOR_DELIVERY';
    stepIndex = 3;
  } else if (elapsedSec >= THRESHOLDS_SECONDS.PREPARING) {
    currentStatus = 'PREPARING';
    stepIndex = 2;
  } else if (elapsedSec >= THRESHOLDS_SECONDS.CONFIRMED) {
    currentStatus = 'CONFIRMED';
    stepIndex = 1;
  }

  const remainingMin =
    currentStatus === 'DELIVERED'
      ? 0
      : Math.max(2, Math.round((order.estimatedMinutes || 28) * (1 - stepIndex * 0.22)));

  return {
    ...order,
    currentStatus,
    stepIndex,
    canCancel: currentStatus === 'PLACED' || currentStatus === 'CONFIRMED',
    etaMinutes: remainingMin,
    steps: STATUS_STEPS,
  };
}

module.exports = {
  STATUS_STEPS,
  computeLiveOrder,
};
