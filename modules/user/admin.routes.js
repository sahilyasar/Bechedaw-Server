import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../../middlewares/auth.js";
import { adminUserController } from "./admin.controller.js";

export function adminUserRoutes(db) {
  const router = Router();
  const users = adminUserController(db);
  router.use(requireRole("admin"));
  router.param("id", (req, res, next, id) => {
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid user ID" });
    req.accountId = new ObjectId(id);
    next();
  });
  router.get("/", users.list);
  router.get("/:id", users.details);
  router.patch("/:id/ban", users.ban);
  router.patch("/:id/promote", users.promote);
  return router;
}
