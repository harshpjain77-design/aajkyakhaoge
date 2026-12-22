const { port } = require('./config/env');
const app = require('./app');

app.listen(port, () => {
  console.log(`AajKyaKhaoge API running on http://localhost:${port}`);
});
