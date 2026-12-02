// NodeGoat's shape: routes are registered by a function the app is passed to.
const express = require('express');
const app = express();
require('./app/routes')(app);
app.listen(3000);
