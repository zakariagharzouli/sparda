// App-wide session middleware: it never refuses a request, so it must not count as the
// route's protection once the real guard is gone.
const express = require('express');
const session = require('express-session');
const users = require('./routes/users');

const app = express();
app.use(session({ secret: 'test-only', resave: false, saveUninitialized: false }));
app.use('/users', users);
app.listen(3000);
