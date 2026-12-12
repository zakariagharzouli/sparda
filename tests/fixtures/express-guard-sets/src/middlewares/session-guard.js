// A plain identity guard: is there a signed-in user at all?
exports.isAuthenticated = (req, res, next) => {
  if (req.user) {
    return next();
  }
  return res.status(401).end();
};
