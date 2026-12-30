import { readApplication } from "./application.js";

const missing = res => res.status(404).json({ message: "Application not found" });
const conflict = res => res.status(409).json({ message: "Application or account is no longer eligible" });
const eligible = {
  isBanned: { $ne: true },
  $or: [{ role: "user" }, { role: "seller", sellerStatus: { $in: ["pending", "rejected"] } }],
};

export function sellerController(db) {
  const applications = db.collection("sellerApplications");
  const users = db.collection("user");
  const transaction = work => db.client.withSession(session =>
    session.withTransaction(() => work(session)));

  function adminRows(filter, search = "") {
    const pattern = new RegExp(search.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&"), "i");
    return applications.aggregate([
      { $match: filter },
      { $unset: "nidOrDocument.data" },
      { $sort: { createdAt: -1 } },
      { $lookup: {
        from: "user", localField: "userId", foreignField: "_id", as: "seller",
        pipeline: [{ $project: { name: 1, email: 1, image: 1, createdAt: 1, isBanned: 1 } }],
      } },
      { $unwind: "$seller" },
      ...(search ? [{ $match: { $or: [
        { businessName: pattern }, { "seller.name": pattern }, { "seller.email": pattern },
      ] } }] : []),
    ]);
  }

  return {
    async apply(req, res) {
      if (req.user.role === "admin" || req.user.sellerStatus === "approved") return conflict(res);
      const fields = await readApplication(req);
      if (!fields) return res.status(400).json({
        message: "Provide a business name, description and JPG, PNG or PDF document up to 5 MB.",
      });
      const userId = req.user._id;
      const createdAt = new Date();
      try {
        const id = await transaction(async session => {
          const result = await users.updateOne({ _id: userId, ...eligible },
            { $set: { sellerStatus: "pending", updatedAt: createdAt } }, { session });
          if (!result.matchedCount) return null;
          const inserted = await applications.insertOne({
            ...fields, userId, status: "pending", createdAt,
          }, { session });
          return inserted.insertedId;
        });
        if (!id) return conflict(res);
        res.status(201).json({ _id: id, status: "pending", createdAt });
      } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: "Application already pending" });
        throw error;
      }
    },

    async mine(req, res) {
      const application = await applications.findOne({ userId: req.user._id }, {
        sort: { createdAt: -1 },
        projection: { nidOrDocument: 0, reviewNote: 0, reviewedBy: 0 },
      });
      res.json({ application, sellerStatus: req.user.sellerStatus ?? null });
    },

    async list(req, res) {
      const { search = "", status } = req.query;
      if (typeof search !== "string" || search.length > 120 ||
          (status !== undefined && !["approved", "pending", "rejected"].includes(status))) {
        return res.status(400).json({ message: "Invalid search or status" });
      }
      res.json(await adminRows(status ? { status } : {}, search.trim()).toArray());
    },

    async details(req, res) {
      const item = await adminRows({ _id: req.applicationId }).next();
      return item ? res.json(item) : missing(res);
    },

    async document(req, res) {
      const item = await applications.findOne({ _id: req.applicationId }, {
        projection: { nidOrDocument: 1 }, promoteBuffers: true,
      });
      if (!item) return missing(res);
      const { type, data } = item.nidOrDocument;
      res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      res.attachment("verification." + type.split("/")[1]).type(type).send(data);
    },

    async review(req, res) {
      const { status, reviewNote = "", rejectionReason = "" } = req.body ?? {};
      if (!["approved", "rejected"].includes(status) ||
          [reviewNote, rejectionReason].some(x => typeof x !== "string" || x.length > 1000)) {
        return res.status(400).json({ message: "Invalid decision or note" });
      }
      const decision = { status, reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: reviewNote.trim() };
      if (status === "rejected") decision.rejectionReason = rejectionReason.trim();
      const result = await transaction(async session => {
        const item = await applications.findOne({ _id: req.applicationId },
          { session, projection: { nidOrDocument: 0 } });
        if (!item) return 404;
        if (item.status !== "pending" || item.userId.equals(req.user._id)) return 409;
        const profile = status === "approved"
          ? { role: "seller", businessName: item.businessName, businessDescription: item.businessDescription }
          : { role: "user" };
        const updated = await users.updateOne({ _id: item.userId, ...eligible, sellerStatus: "pending" },
          { $set: { ...profile, sellerStatus: status, updatedAt: decision.reviewedAt } }, { session });
        if (!updated.matchedCount) return 409;
        await applications.updateOne({ _id: item._id }, { $set: decision }, { session });
        return 200;
      });
      if (result === 404) return missing(res);
      if (result === 409) return conflict(res);
      res.json(decision);
    },
  };
}
