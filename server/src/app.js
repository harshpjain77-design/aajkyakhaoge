const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const { corsOrigins } = require('./config/env');
const { guestSession } = require('./middleware/guestSession');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const restaurantsRoutes = require('./routes/restaurants.routes');
const cartRoutes = require('./routes/cart.routes');
const addressesRoutes = require('./routes/addresses.routes');
const ordersRoutes = require('./routes/orders.routes');
const favoritesRoutes = require('./routes/favorites.routes');
const campusRoutes = require('./routes/campus.routes');
const gharRoutes = require('./routes/ghar.routes');
const { router: swiggyRoutes } = require('./routes/swiggy.routes');

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin) || corsOrigins.includes('*')) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-Guest-Id', 'Authorization'],
  })
);
app.use(express.json({ limit: '100kb' }));
app.use(guestSession);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'swiggy-clone-api', timestamp: new Date().toISOString() });
});

app.use('/api/restaurants', restaurantsRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/addresses', addressesRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/campus', campusRoutes);
app.use('/api/ghar', gharRoutes);
app.use('/api/swiggy', swiggyRoutes);

// Serve built React frontend in production if present
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
