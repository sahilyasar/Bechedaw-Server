import express from "express";
import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { buyerAccess } from "../order/order.routes.js";
import { requireRole } from "../../middlewares/auth.js";
import { sslCommerz } from "./gateway.js";
import { availableListing, paymentService } from "./payment.service.js";
import { join, searchStage } from "../order/order.query.js";

const validId = id => typeof id === "string" && /^BD[a-f0-9]{24}$/.test(id);
const receipt = {
  transactionId: 1, orderId: 1, title: 1, listingId: 1, amount: 1, currency: 1, live: 1,
  status: 1, method: 1, verifiedAt: 1, createdAt: 1,
};

function shipping(input) {
  const result = {};
  for (const field of ["name", "address", "city", "postcode", "phone"]) {
    const value = input?.[field];
    if (typeof value !== "string" || !value.trim() || value.length > (field === "address" ? 200 : 50)) return;
    result[field] = value.trim();
  }
  result.phone = result.phone.replace(/[ -]/g, "");
  if (/^(?:\+?88)?01[3-9]\d{8}$/.test(result.phone) && /^\d{4}$/.test(result.postcode)) return result;
}

export function paymentRoutes(db, authenticate, origin, gateway = sslCommerz()) {
  const router = express.Router();
  const payments = db.collection("payments");
  const { reconcile } = paymentService(db, gateway);
  const buyer = [authenticate, buyerAccess];
  const unavailable = res => res.status(503).json({ message: "Payment service unavailable. Please try again later." });
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });

  router.get("/config", (req, res) => res.json({ live: gateway.live, configured: gateway.configured }));

  router.post("/init", ...buyer, async (req, res) => {
    if (!gateway.configured) return unavailable(res);
    const { listingId: id, shippingAddress, expectedPrice } = req.body ?? {};
    const address = shipping(shippingAddress);
    if (!address || typeof id !== "string" || !ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Check the listing and Bangladesh delivery details." });
    }
    const listingId = new ObjectId(id);
    const buyerId = req.user._id;
    const listing = await availableListing(db, listingId);
    if (!listing || listing.sellerId.equals(buyerId) || !Number.isFinite(listing.price) ||
        listing.price <= 0 || listing.price !== expectedPrice) {
      return res.status(409).json({ message: "Listing unavailable or price changed. Refresh before paying." });
    }
    const account = await db.collection("user").findOne({ _id: buyerId }, { projection: { email: 1 } });
    if (!account?.email) return res.status(400).json({ message: "An account email is required." });
    const createdAt = new Date();
    const existing = await payments.findOne({ listingId, reserved: true });
    if (existing?.status === "pending" && existing.expiresAt <= createdAt) {
      try {
        await reconcile(existing);
      } catch {
        return unavailable(res);
      }
      await payments.updateOne({ _id: existing._id, status: "pending" },
        { $set: { status: "expired", reserved: false }, $unset: { gatewayUrl: 1 } });
      if (!await availableListing(db, listingId)) return res.status(409).json({ message: "Listing unavailable." });
    } else if (existing) {
      if (existing.status === "pending" && existing.buyerId.equals(buyerId) && existing.live === gateway.live) {
        return res.json({ transactionId: existing.transactionId, resume: true });
      }
      return res.status(409).json({ message: "This listing is reserved for another checkout." });
    }
    const payment = {
      _id: new ObjectId(), transactionId: "BD" + randomBytes(12).toString("hex"),
      title: listing.title, category: listing.category.name, listingId, sellerId: listing.sellerId,
      buyerId, shippingAddress: address, amount: listing.price, currency: "BDT", live: gateway.live,
      createdAt, updatedAt: createdAt, status: "pending", reserved: true,
      expiresAt: new Date(createdAt.getTime() + 30 * 60 * 1000),
    };
    try {
      await payments.insertOne(payment);
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: "Checkout already in progress." });
      throw error;
    }
    let session;
    try {
      session = await gateway.init(payment, account.email);
    } catch {
      await payments.updateOne({ _id: payment._id, status: "pending" },
        { $set: { status: "failed", reserved: false, updatedAt: new Date() } });
      return unavailable(res);
    }
    await payments.updateOne({ _id: payment._id }, { $set: session });
    res.status(201).json({ transactionId: payment.transactionId, gatewayUrl: session.gatewayUrl });
  });

  router.post(["/success", "/fail", "/cancel", "/ipn"],
    express.urlencoded({ extended: false, limit: "32kb", parameterLimit: 100 }), async (req, res) => {
      const ipn = req.path === "/ipn";
      const id = req.body?.tran_id || req.query.id;
      if (!validId(id) || (req.query.id && req.query.id !== id)) return res.sendStatus(400);
      const payment = await payments.findOne({ transactionId: id });
      if (!payment) return res.sendStatus(404);
      let status;
      try {
        const cancelled = req.path === "/cancel" && req.body?.status === "CANCELLED";
        status = await reconcile(payment, ipn || req.path === "/success" ? req.body?.val_id : undefined, cancelled);
      } catch {
        if (ipn) return res.sendStatus(503);
        status = "pending";
      }
      if (ipn) return res.sendStatus(status === "pending" ? 503 : 200);
      const page = status === "paid" ? "success" : status === "failed" ? "failed" :
        status === "cancelled" ? "cancel" : "processing";
      res.redirect(303, origin + "/payment/" + page + "?id=" + id);
    });

  router.get("/verify/:id", ...buyer, async (req, res) => {
    const filter = { transactionId: req.params.id, buyerId: req.user._id };
    const payment = validId(req.params.id) && await payments.findOne(filter);
    if (!payment) return res.status(404).json({ message: "Payment not found for this account." });
    if (payment.status === "pending" && payment.sessionKey) {
      try {
        await reconcile(payment);
      } catch {
        return unavailable(res);
      }
    }
    const result = await payments.findOne(filter, { projection: receipt });
    if (result.status === "pending" && payment.expiresAt > new Date()) result.gatewayUrl = payment.gatewayUrl;
    if (result.status === "pending" && payment.expiresAt <= new Date()) result.status = "expired";
    res.json(result);
  });

  router.get("/me", ...buyer, async (req, res) => {
    res.json(await payments.find({ buyerId: req.user._id }, { projection: receipt }).sort({ createdAt: -1 }).toArray());
  });
  router.get("/admin", authenticate, requireRole("admin"), async (req, res) => {
    const { search = "", status } = req.query;
    if (typeof search !== "string" || search.length > 150 ||
        (status !== undefined && !["pending", "paid", "review", "failed", "expired", "cancelled"].includes(status))) {
      return res.status(400).json({ message: "Invalid transaction filters." });
    }
    res.json(await payments.aggregate([
      { $match: status ? { status } : {} }, { $sort: { createdAt: -1 } },
      { $project: { ...receipt, buyerId: 1, sellerId: 1, riskLevel: 1 } },
      ...join("user", "buyerId", "buyer", { name: 1 }),
      ...join("user", "sellerId", "seller", { name: 1 }),
      ...searchStage(search, ["transactionId", "title", "buyer.name", "seller.name"]),
    ]).toArray());
  });
  return router;
}
