import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../../middlewares/auth.js";
import { moderationController } from "./moderation.controller.js";

export function moderationRoutes(db) {
  const router = Router();
  const admin = moderationController(db);
  router.use(requireRole("admin"));
  router.param("id", (req, res, next, id) => {
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid listing ID" });
    req.listingId = new ObjectId(id);
    next();
  });
  router.get("/", admin.list);
  router.get("/:id", admin.details);
  router.get("/:id/images/:index", admin.image);
  router.patch("/:id/status", admin.review);
  router.patch("/:id/featured", admin.feature);
  router.delete("/:id", admin.remove);
  return router;
}
