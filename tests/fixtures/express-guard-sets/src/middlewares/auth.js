// A permission-checking guard factory: auth('manageUsers').
const auth = (...requiredRights) => async (req, res, next) => {
  if (!req.user) return res.status(401).end();
  if (requiredRights.length && !requiredRights.every((r) => req.user.rights.includes(r))) {
    return res.status(403).end();
  }
  return next();
};

module.exports = auth;
