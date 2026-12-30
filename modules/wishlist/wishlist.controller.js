import { card, publicFilter, visibility } from "../listing/marketplace.query.js";
import { publicListing } from "../listing/marketplace.controller.js";

export function wishlistController(db) {
  const users = db.collection("user");
  const listings = db.collection("listings");

  async function change(req, res, operation) {
    const result = await users.updateOne({ _id: req.user._id, isBanned: { $ne: true } },
      { [operation]: { wishlist: req.listingId } });
    if (!result.matchedCount) return res.status(404).json({ message: "Account unavailable" });
    res.sendStatus(204);
  }

  return {
    async list(req, res) {
      const user = await users.findOne({ _id: req.user._id }, { projection: { wishlist: 1 } });
      const ids = user?.wishlist ?? [];
      if (!ids.length) return res.json({ items: [], total: 0 });
      const rows = await listings.aggregate([
        { $match: { ...publicFilter, _id: { $in: ids } } },
        card, ...visibility(),
        { $sort: { createdAt: -1, _id: -1 } },
      ]).toArray();
      res.json({ items: rows.map(publicListing), total: rows.length });
    },

    async add(req, res) {
      const item = await listings.aggregate([
        { $match: { ...publicFilter, _id: req.listingId, sellerId: { $ne: req.user._id } } },
        card, ...visibility(), { $project: { _id: 1 } },
      ]).next();
      if (!item) return res.status(404).json({ message: "Listing unavailable" });
      return change(req, res, "$addToSet");
    },

    remove: (req, res) => change(req, res, "$pull"),
  };
}
