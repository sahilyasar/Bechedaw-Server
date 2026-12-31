import { ObjectId } from "mongodb";
import { join, searchStage } from "../order/order.query.js";

export function reviewController(db) {
  const reviews = db.collection("reviews");

  return {
    list: admin => async (req, res) => {
      const { search = "", rating } = req.query;
      if (typeof search !== "string" || search.length > 150 ||
          (rating !== undefined && (typeof rating !== "string" || !/^[1-5]$/.test(rating)))) {
        return res.status(400).json({ message: "Invalid review filter" });
      }
      const filter = { deletedAt: null };
      if (!admin) filter.reviewerId = req.user._id;
      if (rating) filter.rating = Number(rating);
      const rows = await reviews.aggregate([
        { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
        ...join("listings", "listingId", "listing", { title: 1 }),
        ...join("user", "reviewerId", "reviewer", { name: 1 }),
        ...join("user", "sellerId", "seller", { name: 1 }),
        ...searchStage(search, ["listing.title", "reviewer.name", "seller.name"]),
      ]).toArray();
      res.json(rows);
    },

    async create(req, res) {
      const { orderId, rating, comment } = req.body ?? {};
      if (typeof orderId !== "string" || !ObjectId.isValid(orderId) ||
          !Number.isInteger(rating) || rating < 1 || rating > 5 ||
          typeof comment !== "string" || !comment.trim() || comment.length > 2000) {
        return res.status(400).json({ message: "Provide an order ID, 1–5 stars and a comment up to 2000 characters" });
      }
      const order = await db.collection("orders").findOne({ _id: new ObjectId(orderId), buyerId: req.user._id });
      if (!order) return res.status(404).json({ message: "Order not found" });
      if (order.status !== "delivered" || order.paymentStatus !== "paid" ||
          order.sellerId.equals(req.user._id) || order.refund?.status === "approved") {
        return res.status(409).json({ message: "Only paid, delivered orders can be reviewed" });
      }
      const review = {
        orderId: order._id, sellerId: order.sellerId, reviewerId: req.user._id,
        listingId: order.listingId, rating, comment: comment.trim(), createdAt: new Date(),
      };
      try {
        const { insertedId } = await reviews.insertOne(review);
        res.status(201).json({ ...review, _id: insertedId });
      } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: "Order already reviewed" });
        throw error;
      }
    },

    async remove(req, res) {
      if (!ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid review ID" });
      const result = await reviews.updateOne({ _id: new ObjectId(req.params.id), deletedAt: null },
        { $set: { deletedAt: new Date(), deletedBy: req.user._id } });
      if (!result.matchedCount) return res.status(404).json({ message: "Review not found" });
      res.sendStatus(204);
    },
  };
}
