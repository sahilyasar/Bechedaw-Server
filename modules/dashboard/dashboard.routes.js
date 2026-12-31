import { Router } from "express";
import { requireRole } from "../../middlewares/auth.js";
import { dashboard } from "./dashboard.controller.js";

export function dashboardRoutes(db) {
  const router = Router();
  for (const role of ["user", "seller", "admin"]) {
    router.get("/" + role, requireRole(role), async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      res.json(await dashboard(db, role, req.user._id));
    });
  }
  return router;
}
