import { Router } from "express";
import { requireRole } from "../../middlewares/auth.js";
import { buyerAccess } from "../order/order.routes.js";
import { reviewController } from "./review.controller.js";

export function reviewRoutes(db, authenticate) {
  const router = Router();
  const reviews = reviewController(db);
  const admin = [authenticate, requireRole("admin")];
  router.get("/reviews/me", authenticate, buyerAccess, reviews.list(false));
  router.post("/reviews", authenticate, buyerAccess, reviews.create);
  router.get("/admin/reviews", ...admin, reviews.list(true));
  router.delete("/admin/reviews/:id", ...admin, reviews.remove);
  return router;
}
