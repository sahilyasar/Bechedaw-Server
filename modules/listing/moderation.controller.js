import { listingImage } from "./listing.controller.js";

const sorts = new Map([
  ["newest", { createdAt: -1 }], ["oldest", { createdAt: 1 }],
  ["priceAsc", { price: 1 }], ["priceDesc", { price: -1 }], ["views", { views: -1 }],
]);
const statuses = ["pending", "approved", "active", "rejected", "sold"];
const visible = req => ({ _id: req.listingId, deletedAt: null });
const missing = res => res.status(404).json({ message: "Listing not found" });

function joinName(from, localField, as) {
  return { $lookup: {
    from, localField, foreignField: "_id", as, pipeline: [{ $project: { name: 1 } }],
  } };
}

function adminView(row) {
  return {
    ...row,
    images: row.images.map((url, i) => url.startsWith("https://i.ibb.co/") ? url : "/api/admin/listings/" + row._id + "/images/" + i),
  };
}

export function moderationController(db) {
  const listings = db.collection("listings");

  function rows(filter, search = "", sort = {}) {
    const pipeline = [
      { $match: filter },
      { $unset: "photos" },
      joinName("user", "sellerId", "seller"),
      joinName("categories", "categoryId", "category"),
      { $set: { seller: { $first: "$seller" }, category: { $first: "$category" } } },
    ];
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&"), "i");
      pipeline.push({ $match: { $or: [
        { title: pattern }, { "seller.name": pattern }, { "category.name": pattern },
      ] } });
    }
    pipeline.push({ $sort: { ...sort, _id: -1 } });
    return listings.aggregate(pipeline);
  }

  async function change(req, res, guard, fields) {
    const updated = await listings.findOneAndUpdate({ ...visible(req), ...guard },
      { $set: { ...fields, updatedAt: new Date() } },
      { returnDocument: "after", projection: { photos: 0 } });
    if (updated) return res.json(adminView(updated));
    if (!await listings.findOne(visible(req), { projection: { _id: 1 } })) return missing(res);
    res.status(409).json({ message: "Listing changed or is ineligible. Reload before continuing." });
  }

  return {
    async list(req, res) {
      const { search = "", sort = "newest", status } = req.query;
      if (typeof search !== "string" || search.length > 150 || !sorts.has(sort) ||
          (status !== undefined && !statuses.includes(status))) {
        return res.status(400).json({ message: "Invalid search, status or sort" });
      }
      const filter = { deletedAt: null };
      if (status) filter.status = status;
      const items = await rows(filter, search.trim(), sorts.get(sort)).toArray();
      res.json(items.map(adminView));
    },

    async details(req, res) {
      const item = await rows(visible(req)).next();
      return item ? res.json(adminView(item)) : missing(res);
    },

    image: listingImage(listings, visible),

    async review(req, res) {
      const { status, feedback = "", updatedAt } = req.body ?? {};
      if (!["approved", "rejected"].includes(status) || typeof feedback !== "string" ||
          feedback.length > 1000 || typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))) {
        return res.status(400).json({ message: "Provide approved or rejected, the listing updatedAt and optional feedback" });
      }
      return change(req, res, { status: "pending", updatedAt: new Date(updatedAt) }, {
        status, isFeatured: false, feedback: feedback.trim(),
        reviewedAt: new Date(), reviewedBy: req.user._id,
      });
    },

    async feature(req, res) {
      const { isFeatured } = req.body ?? {};
      if (typeof isFeatured !== "boolean") {
        return res.status(400).json({ message: "isFeatured must be a boolean" });
      }
      const guard = isFeatured ? { status: { $in: ["approved", "active"] } } : {};
      return change(req, res, guard, { isFeatured });
    },

    async remove(req, res) {
      const now = new Date();
      const result = await listings.updateOne(visible(req), {
        $set: { deletedAt: now, deletedBy: req.user._id, updatedAt: now, isFeatured: false },
      });
      return result.matchedCount ? res.sendStatus(204) : missing(res);
    },
  };
}
