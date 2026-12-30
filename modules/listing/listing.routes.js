import express from "express";
import { ObjectId } from "mongodb";
import { requireRole } from "../../middlewares/auth.js";
import { listingController } from "./listing.controller.js";
import { marketplaceController } from "./marketplace.controller.js";

export function listingRoutes(db, authenticate) {
  const router = express.Router();
  const seller = [authenticate, requireRole("seller")];
  const upload = express.raw({ type: "multipart/form-data", limit: "21mb", inflate: false });
  const listings = listingController(db);

  router.param("id", (req, res, next, id) => {
    if (!ObjectId.isValid(id)) return res.status(400).json({ message: "Invalid listing ID" });
    req.listingId = new ObjectId(id);
    next();
  });
  router.post("/", ...seller, upload, listings.create);
  router.get("/mine", ...seller, listings.mine);
  router.get("/mine/:id", ...seller, listings.details);
  router.get("/mine/:id/images/:index", ...seller, listings.image);
  router.patch("/:id", ...seller, upload, listings.update);
  router.delete("/:id", ...seller, listings.remove);
  const market = marketplaceController(db);
  router.get("/", market.browse);
  router.get("/featured", market.featured);
  router.get("/latest", market.latest);
  router.get("/:id", market.details);
  router.get("/:id/images/:index", market.image);
  router.patch("/:id/views", market.view);
  return router;
}
