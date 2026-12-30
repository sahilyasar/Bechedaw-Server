import { errors, jwtVerify } from "jose";
import { ObjectId } from "mongodb";

export function verifyToken(users, keys, origin) {
  return async (req, res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("authorization"))?.[1];
    const unauthorized = () => res.status(401).json({ message: "Valid bearer token required" });
    if (!token) return unauthorized();

    let subject;
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: origin,
        audience: origin,
        algorithms: ["EdDSA"],
        requiredClaims: ["sub", "exp"],
      });
      subject = payload.sub;
    } catch (error) {
      if (error instanceof errors.JWTInvalid || error instanceof errors.JWTClaimValidationFailed
          || error instanceof errors.JWTExpired || error instanceof errors.JWSInvalid
          || error instanceof errors.JWSSignatureVerificationFailed
          || error instanceof errors.JOSEAlgNotAllowed || error instanceof errors.JWKSNoMatchingKey) {
        return unauthorized();
      }
      return res.status(503).json({ message: "Authentication service unavailable" });
    }

    if (typeof subject !== "string" || !ObjectId.isValid(subject)) return unauthorized();
    const user = await users.findOne({ _id: new ObjectId(subject) }, {
      projection: { role: 1, sellerStatus: 1, isBanned: 1 },
    });
    if (!user) return unauthorized();
    if (user.isBanned) return res.status(403).json({ message: "Account banned" });
    req.user = user;
    return next();
  };
}

export function requireRole(...roles) {
  return (req, res, next) => {
    const { role, sellerStatus } = req.user;
    if (!roles.includes(role) || (role === "seller" && sellerStatus !== "approved")) {
      return res.status(403).json({ message: "Access denied" });
    }
    return next();
  };
}
