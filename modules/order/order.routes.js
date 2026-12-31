import { Router } from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../../middlewares/auth.js";
import { orderController } from "./order.controller.js";

export function buyerAccess(req, res, next) {
  if (!["user", "seller"].includes(req.user.role)) return res.sendStatus(403);
  next();
}

export function orderRoutes(db, authenticate) {
  const router = Router();
  const orders = orderController(db);
  const buyer = [authenticate, buyerAccess];
  const seller = [authenticate, requireRole("seller")];
  const admin = [authenticate, requireRole("admin")];
  router.param("id", (req, res, next, value) => {
    if (!ObjectId.isValid(value)) return res.status(400).json({ message: "Invalid order ID" });
    req.orderId = new ObjectId(value);
    next();
  });

  router.get("/orders", ...buyer, orders.read("buyer"));
  router.get("/orders/:id", ...buyer, orders.read("buyer"));
  router.patch("/orders/:id/delivered", ...buyer, orders.advance("buyer"));
  router.post("/orders/:id/refund", ...buyer, orders.requestRefund);
  router.get("/sales", ...seller, orders.read("seller"));
  router.get("/sales/:id", ...seller, orders.read("seller"));
  router.patch("/sales/:id/status", ...seller, orders.advance("seller"));
  router.get("/admin/orders", ...admin, orders.read("admin"));
  router.get("/admin/orders/:id", ...admin, orders.read("admin"));
  router.patch("/admin/orders/:id/refund", ...admin, orders.resolveRefund);
  return router;
}
