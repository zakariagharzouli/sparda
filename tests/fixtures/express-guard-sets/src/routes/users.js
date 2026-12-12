const express = require('express');
const auth = require('../middlewares/auth');
const { isAuthenticated } = require('../middlewares/session-guard');

const router = express.Router();

async function deleteUser(req, res) {
  await req.db.collection('users').deleteOne({ _id: req.params.userId });
  res.end();
}

async function listUsers(req, res) {
  res.json(await req.db.collection('users').find({}).toArray());
}

router.delete('/:userId', isAuthenticated, auth('manageUsers'), deleteUser);
router.get('/', isAuthenticated, auth('getUsers'), listUsers);

module.exports = router;
