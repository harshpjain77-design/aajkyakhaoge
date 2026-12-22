const { port } = require('./config/env');
const app = require('./app');

app.listen(port, () => {
  console.log(`Swiggy Clone API running on http://localhost:${port}`);
});
