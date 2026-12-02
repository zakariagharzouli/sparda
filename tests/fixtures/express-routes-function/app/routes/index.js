function isLoggedIn(req, res, next) {
  if (!req.session.userId) return res.status(401).end();
  return next();
}

module.exports = function (app) {
  app.get('/items/:id', (req, res) => res.json({ id: req.params.id }));
  app.post('/items', isLoggedIn, (req, res) => res.json({ ok: true }));
};
