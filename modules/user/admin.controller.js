const profile = {
  name: 1, email: 1, image: 1, role: 1, isBanned: 1, sellerStatus: 1, createdAt: 1,
};
const manageable = { role: { $in: ["user", "seller"] } };
const missing = res => res.status(404).json({ message: "Account not found" });

export function adminUserController(db) {
  const users = db.collection("user");
  const applications = db.collection("sellerApplications");

  return {
    async list(req, res) {
      const { role = "user", search = "", status } = req.query;
      if (!["user", "seller"].includes(role) || typeof search !== "string" || search.length > 120 ||
          (status !== undefined && !["active", "banned"].includes(status))) {
        return res.status(400).json({ message: "Invalid role, search or account status" });
      }
      const filter = { role };
      if (status) filter.isBanned = status === "banned" ? true : { $ne: true };
      if (search.trim()) {
        const pattern = new RegExp(search.trim().replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&"), "i");
        filter.$or = [{ name: pattern }, { email: pattern }];
      }
      const accounts = await users.aggregate([
        { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
        { $project: profile },
        { $lookup: {
          from: "orders", localField: "_id", foreignField: "buyerId",
          pipeline: [{ $count: "total" }], as: "counts",
        } },
        { $set: { orderCount: { $ifNull: [{ $first: "$counts.total" }, 0] } } },
        { $unset: "counts" },
      ]).toArray();
      res.json(accounts);
    },

    async details(req, res) {
      const account = await users.findOne({ _id: req.accountId, ...manageable }, { projection: profile });
      if (!account) return missing(res);
      const orders = await db.collection("orders").aggregate([
        { $match: { buyerId: account._id } }, { $sort: { createdAt: -1 } },
        { $project: { listingId: 1, amount: 1, paymentStatus: 1, status: 1, createdAt: 1 } },
        { $lookup: {
          from: "listings", localField: "listingId", foreignField: "_id",
          pipeline: [{ $project: { title: 1 } }], as: "listing",
        } },
        { $set: { listing: { $first: "$listing" } } },
      ]).toArray();
      res.json({ ...account, orders, orderCount: orders.length });
    },

    async ban(req, res) {
      const isBanned = req.body?.isBanned;
      if (typeof isBanned !== "boolean") return res.status(400).json({ message: "isBanned must be boolean" });
      const account = await users.findOneAndUpdate({ _id: req.accountId, ...manageable },
        { $set: { isBanned, updatedAt: new Date() } }, { projection: profile, returnDocument: "after" });
      return account ? res.json(account) : missing(res);
    },

    async promote(req, res) {
      const userId = req.accountId;
      const account = await db.client.withSession(session => session.withTransaction(async () => {
        const pending = await applications.findOne({ userId, status: "pending" }, {
          session, projection: { businessName: 1, businessDescription: 1 },
        });
        const now = new Date();
        const changes = { role: "seller", sellerStatus: "approved", updatedAt: now };
        if (pending) {
          changes.businessName = pending.businessName;
          changes.businessDescription = pending.businessDescription;
        }
        const promoted = await users.findOneAndUpdate({ _id: userId, role: "user", isBanned: { $ne: true } },
          { $set: changes }, { session, projection: profile, returnDocument: "after" });
        if (promoted && pending) {
          await applications.updateOne({ _id: pending._id, status: "pending" }, {
            $set: { status: "approved", reviewedAt: now, reviewedBy: req.user._id },
          }, { session });
        }
        return promoted;
      }));
      if (account) return res.json(account);
      if (!await users.findOne({ _id: userId, ...manageable }, { projection: { _id: 1 } })) return missing(res);
      res.status(409).json({ message: "Only an unbanned buyer can be promoted" });
    },
  };
}
