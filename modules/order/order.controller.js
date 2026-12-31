import { join, orderFilter, searchStage } from "./order.query.js";

const missing = res => res.status(404).json({ message: "Order not found" });
const invalid = res => res.status(400).json({ message: "Invalid order request" });
const scope = (req, role) => role === "admin" ? {} : { [role + "Id"]: req.user._id };

export function orderController(db) {
  const orders = db.collection("orders");

  async function update(req, res, role, guard, changes, event) {
    const match = { _id: req.orderId, ...scope(req, role) };
    const update = { $set: { ...changes, updatedAt: new Date() } };
    if (event) update.$push = { timeline: event };
    const result = await orders.updateOne({ ...match, paymentStatus: "paid", ...guard }, update);
    if (result.matchedCount) return res.sendStatus(204);
    if (!await orders.findOne(match, { projection: { _id: 1 } })) return missing(res);
    res.status(409).json({ message: "Order is not eligible for this action" });
  }

  return {
    read: role => async (req, res) => {
      const filter = orderFilter(req.query);
      if (!filter) return invalid(res);
      const detail = !!req.orderId;
      const projection = {
        buyerId: 1, sellerId: 1, listingId: 1, orderNumber: 1, amount: 1,
        paymentStatus: 1, status: 1, createdAt: 1, updatedAt: 1, "refund.status": 1,
      };
      if (detail) {
        delete projection["refund.status"];
        Object.assign(projection, { shippingAddress: 1, timeline: 1, trackingReference: 1,
          shippedAt: 1, deliveredAt: 1, transactionId: 1, refund: 1 });
      }
      const pipeline = [
        { $match: { ...filter, ...scope(req, role), ...(detail ? { _id: req.orderId } : {}) } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $project: projection },
        ...join("listings", "listingId", "listing", detail ? { title: 1, condition: 1, description: 1 } : { title: 1 }),
        ...join("user", "buyerId", "buyer", { name: 1 }),
        ...join("user", "sellerId", "seller", { name: 1, businessName: 1 }),
        ...join("reviews", "_id", "review", { _id: 1 }, "orderId"),
        { $set: { idText: { $toString: "$_id" } } },
        ...searchStage(req.query.search ?? "", ["idText", "orderNumber", "listing.title", "buyer.name", "seller.name"]),
        { $unset: "idText" },
      ];
      const cursor = orders.aggregate(pipeline);
      if (!detail) return res.json(await cursor.toArray());
      const order = await cursor.next();
      return order ? res.json(order) : missing(res);
    },

    advance: role => (req, res) => {
      const status = role === "buyer" ? "delivered" : req.body?.status;
      const reference = req.body?.trackingReference ?? "";
      if (!["shipped", "delivered"].includes(status) || typeof reference !== "string" ||
          reference.length > 150) return invalid(res);
      const at = new Date();
      const changes = { status, [status + "At"]: at };
      if (status === "shipped") changes.trackingReference = reference.trim();
      return update(req, res, role, {
        status: status === "shipped" ? "confirmed" : "shipped",
        "refund.status": { $ne: "approved" },
      }, changes, { status, at, by: req.user._id });
    },

    requestRefund(req, res) {
      const reason = req.body?.reason;
      if (typeof reason !== "string" || !reason.trim() || reason.length > 1000) return invalid(res);
      return update(req, res, "buyer", {
        status: { $in: ["confirmed", "shipped", "delivered"] }, "refund.status": { $exists: false },
      }, { refund: { status: "pending", reason: reason.trim(), requestedAt: new Date() } });
    },

    resolveRefund(req, res) {
      const { status, resolutionNote } = req.body ?? {};
      if (!["approved", "declined"].includes(status) || typeof resolutionNote !== "string" ||
          !resolutionNote.trim() || resolutionNote.length > 1000) return invalid(res);
      return update(req, res, "admin", { "refund.status": "pending" }, {
        "refund.status": status, "refund.resolutionNote": resolutionNote.trim(),
        "refund.reviewedBy": req.user._id, "refund.reviewedAt": new Date(),
      });
    },
  };
}
