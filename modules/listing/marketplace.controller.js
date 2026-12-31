import { browseQuery, card, publicFilter, visibility } from "./marketplace.query.js";

const missing = res => res.status(404).json({ message: "Listing not found" });
const byId = req => ({ ...publicFilter, _id: req.listingId });

export function publicListing(row) {
  return { ...row, images: row.images.map((url, i) => url.startsWith("https://i.ibb.co/") ? url : "/api/listings/" + row._id + "/images/" + i) };
}

export function marketplaceController(db) {
  const listings = db.collection("listings");

  function browse(section) {
    return async (req, res) => {
      const query = browseQuery(req.query, section ? 4 : 6);
      if (!query) return res.status(400).json({ message: "Invalid filters, sorting or pagination" });
      const { filter, categoryName, page, limit, sort } = query;
      if (section === "featured") filter.isFeatured = true;
      const result = await listings.aggregate([
        { $match: { ...publicFilter, ...filter } },
        { $sort: section === "latest" ? { createdAt: -1, _id: -1 } : sort },
        card,
        ...visibility(categoryName),
        { $facet: {
          items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          count: [{ $count: "total" }],
        } },
      ]).next();
      const total = result.count[0]?.total ?? 0;
      res.json({ items: result.items.map(publicListing), total, page, limit, totalPages: Math.ceil(total / limit) });
    };
  }

  return {
    browse: browse(),
    featured: browse("featured"),
    latest: browse("latest"),

    async details(req, res) {
      const item = await listings.aggregate([
        { $match: byId(req) }, card, ...visibility(),
        { $lookup: {
          from: "reviews", let: { seller: "$sellerId" }, as: "ratings",
          pipeline: [
            { $match: { deletedAt: null, $expr: { $eq: ["$sellerId", "$$seller"] } } },
            { $facet: {
              summary: [{ $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }],
              review: [{ $sample: { size: 1 } }, { $project: { _id: 0, rating: 1, comment: 1 } }],
            } },
          ],
        } },
      ]).next();
      if (!item) return missing(res);
      const { ratings, ...listing } = item;
      const summary = ratings[0]?.summary[0];
      listing.seller.rating = summary?.average ?? null;
      listing.seller.reviewCount = summary?.count ?? 0;
      listing.seller.review = summary ? ratings[0].review[0] : null;
      const related = await listings.aggregate([
        { $match: { ...publicFilter, _id: { $ne: item._id } } },
        card,
        { $set: { sameCategory: { $eq: ["$categoryId", item.categoryId] } } },
        { $sort: { sameCategory: -1, views: -1, _id: -1 } },
        { $unset: "sameCategory" },
        ...visibility(),
        { $limit: 4 },
      ]).toArray();
      res.json({ ...publicListing(listing), related: related.map(publicListing) });
    },

    async image(req, res) {
      if (!/^[0-3]$/.test(req.params.index)) return missing(res);
      const row = await listings.aggregate([
        { $match: byId(req) },
        { $project: { sellerId: 1, categoryId: 1, data: { $arrayElemAt: ["$photos", +req.params.index] } } },
        ...visibility(),
      ], { promoteBuffers: true }).next();
      if (!row?.data) return missing(res);
      res.type("image/webp").send(row.data);
    },

    async view(req, res) {
      const row = await listings.aggregate([
        { $match: byId(req) }, { $project: { sellerId: 1, categoryId: 1 } }, ...visibility(),
      ]).next();
      if (!row) return missing(res);
      const updated = await listings.findOneAndUpdate(byId(req), { $inc: { views: 1 } },
        { projection: { views: 1 }, returnDocument: "after" });
      return updated ? res.json({ views: updated.views }) : missing(res);
    },
  };
}
