import express from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../../middlewares/auth.js";
import { sellerController } from "./seller.controller.js";

export function sellerRoutes(db, authenticate) {
  const router = express.Router();
  const seller = sellerController(db);
  const admin = [authenticate, requireRole("admin")];
  const path = "/admin/seller-applications";

  router.param("id", (req, res, next, id) => {
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid application ID" });
    req.applicationId = new ObjectId(id);
    next();
  });
  router.post("/seller-applications", authenticate,
    express.raw({ type: "multipart/form-data", limit: "6mb", inflate: false }), seller.apply);
  router.get("/seller-applications/me", authenticate, seller.mine);
  router.get(path, ...admin, seller.list);
  router.get(path + "/:id", ...admin, seller.details);
  router.get(path + "/:id/document", ...admin, seller.document);
  router.patch(path + "/:id", ...admin, seller.review);
  return router;
}
