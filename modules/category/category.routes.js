import { Router } from "express";
import { requireRole } from "../../middlewares/auth.js";
import { categoryController } from "./category.controller.js";

export function categoryRoutes(db, authenticate) {
  const router = Router();
  const admin = [authenticate, requireRole("admin")];
  const categories = categoryController(db);

  router.get("/", categories.list);
  router.get("/admin", ...admin, categories.listAll);
  router.get("/admin/:id", ...admin, categories.get);
  router.post("/", ...admin, categories.create);
  router.patch("/:id", ...admin, categories.update);
  router.delete("/:id", ...admin, categories.remove);
  return router;
}
