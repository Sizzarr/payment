'use strict';
const { config, check } = require('./config');
const { createApp } = require('./app');

check();
const { app, methods, startJobs } = createApp(config);
startJobs();
app.listen(config.port, () => {
  const m = methods.qris.merchant;
  console.log(`QRIS Gateway jalan di ${config.baseUrl} (port ${config.port})`);
  console.log(`Merchant QRIS: ${m.merchantName} - ${m.merchantCity}`);
});
