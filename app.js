import { uploadImage, uploadSingle } from "./modules/images.js";
import express from "express";
import cors from "cors";
import { createRemoteJWKSet } from "jose";
import { verifyToken } from "./middlewares/auth.js";
import { userRoutes } from "./modules/user/user.routes.js";
import { adminUserRoutes } from "./modules/user/admin.routes.js";
import { wishlistRoutes } from "./modules/wishlist/wishlist.routes.js";
import { categoryRoutes } from "./modules/category/category.routes.js";
import { sellerRoutes } from "./modules/seller/seller.routes.js";
import { listingRoutes } from "./modules/listing/listing.routes.js";
import { moderationRoutes } from "./modules/listing/moderation.routes.js";
import { orderRoutes } from "./modules/order/order.routes.js";
import { reviewRoutes } from "./modules/review/review.routes.js";
import { dashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { assistantRoutes } from "./modules/assistant/assistant.routes.js";
import { paymentRoutes } from "./modules/payment/payment.routes.js";
import { connectDB } from "./config/db.js";

// Share initialization across concurrent requests on the same Vercel instance.
let appPromise;
export default async function handler(req, res) {
  appPromise ??= connectDB().then(db => createApp(db)).catch(error => {
    appPromise = undefined;
    console.error("Server initialization failed", error.name, error.code);
    return null;
  });
  const app = await appPromise;
  if (!app) {
    res.statusCode = 503;
    return res.end("Service temporarily unavailable");
  }
  return app(req, res);
}

export function createApp(db, options = {}) {
  const app = express();
  const origin = new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000").origin;
  const keys = options.keys ?? createRemoteJWKSet(new URL("/api/auth/jwks", origin));
  const users = db.collection("user");
  const authenticate = verifyToken(users, keys, origin);

  app.use(cors({ origin: [origin] }));
  app.use(express.json({ limit: "32kb" }));
  app.get("/", (req, res) => res.send("Bechedaw server is running"));
  app.locals.uploadImage = options.uploadImage ?? uploadImage;
  app.post("/api/images", authenticate,
    express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "5mb", inflate: false }),
    uploadSingle);
  app.use("/api/users", authenticate, userRoutes(users));
  app.use("/api/admin/users", authenticate, adminUserRoutes(db));
  app.use("/api/wishlist", authenticate, wishlistRoutes(db));
  app.use("/api/categories", categoryRoutes(db, authenticate));
  app.use("/api", sellerRoutes(db, authenticate));
  app.use("/api/listings", listingRoutes(db, authenticate));
  app.use("/api/admin/listings", authenticate, moderationRoutes(db));
  app.use("/api", orderRoutes(db, authenticate));
  app.use("/api", reviewRoutes(db, authenticate));
  app.use("/api/dashboard", authenticate, dashboardRoutes(db));
  app.use("/api/assistant", assistantRoutes(db, options.interpret));
  app.use("/api/payments", paymentRoutes(db, authenticate, origin, options.gateway));

  app.use((req, res) => res.status(404).json({ message: "Route not found" }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ message: "Invalid request body" });
    }
    console.error("Request failed", error.name, error.code);
    res.status(500).json({ message: "Internal server error" });
  });
  return app;
}
