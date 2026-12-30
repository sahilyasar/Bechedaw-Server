import { Router } from "express";
import { ObjectId } from "mongodb";
import { wishlistController } from "./wishlist.controller.js";

export function wishlistRoutes(db) {
  const router = Router();
  const wishlist = wishlistController(db);
  router.use((req, res, next) => {
    // Pending sellers can still use buyer features.
    if (!["user", "seller"].includes(req.user.role)) {
      return res.status(403).json({ message: "Buyer account required" });
    }
    next();
  });
  router.param("id", (req, res, next, id) => {
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid listing ID" });
    req.listingId = new ObjectId(id);
    next();
  });
  router.get("/", wishlist.list);
  router.post("/:id", wishlist.add);
  router.delete("/:id", wishlist.remove);
  return router;
}
