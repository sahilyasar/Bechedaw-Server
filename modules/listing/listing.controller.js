import { ObjectId } from "mongodb";
import { listingInput } from "./listing.input.js";

const projection = { photos: 0 };
const missing = res => res.status(404).json({ message: "Listing not found" });
const owned = req => ({ _id: req.listingId, sellerId: req.user._id, deletedAt: null });
const statuses = ["pending", "approved", "active", "rejected", "sold"];

export function listingController(db) {
  const listings = db.collection("listings");

  async function save(req, res, creating) {
    const current = creating ? null : await listings.findOne(owned(req), { projection });
    if (!creating && !current) return missing(res);
    if (current && (current.status === "sold" || await db.collection("orders").findOne({
      listingId: current._id, status: { $nin: ["cancelled", "refunded"] },
    }, { projection: { _id: 1 } }))) {
      return res.status(409).json({ message: "Sold or ordered listings cannot be edited" });
    }

    const { fields, error } = await listingInput(req, creating);
    if (error) return res.status(400).json({ message: error });
    const categoryId = fields.categoryId ?? current.categoryId;
    if (!await db.collection("categories").findOne({ _id: categoryId, isActive: true })) {
      return res.status(400).json({ message: "Select an active category" });
    }

    const id = current?._id ?? new ObjectId();
    if (fields.photos) {
      try {
        fields.images = await Promise.all(fields.photos.map(data => req.app.locals.uploadImage(data)));
        delete fields.photos;
      } catch {
        return res.status(502).json({ message: "Image upload failed. Please try again." });
      }
    }
    const now = new Date();
    const changes = { ...fields, status: "pending", isFeatured: false, updatedAt: now };
    if (creating) {
      const listing = { _id: id, sellerId: req.user._id, views: 0, createdAt: now, ...changes };
      await listings.insertOne(listing);
      return res.status(201).json(listing);
    }

    const updated = await listings.findOneAndUpdate(
      { ...owned(req), status: current.status, updatedAt: current.updatedAt ?? null },
      { $set: changes, $unset: { ...(fields.images ? { photos: "" } : {}), rejectionReason: "", feedback: "", reviewedAt: "", reviewedBy: "" } },
      { returnDocument: "after", projection },
    );
    if (!updated) return res.status(409).json({ message: "Listing changed. Reload before editing." });
    res.json(updated);
  }

  return {
    create: (req, res) => save(req, res, true),
    update: (req, res) => save(req, res, false),

    async mine(req, res) {
      const { search = "", status } = req.query;
      if (typeof search !== "string" || search.length > 150 ||
          (status !== undefined && !statuses.includes(status))) {
        return res.status(400).json({ message: "Invalid search or status" });
      }
      const filter = { sellerId: req.user._id, deletedAt: null };
      if (status) filter.status = status;
      if (search.trim()) {
        const literal = search.trim().replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
        filter.title = new RegExp(literal, "i");
      }
      res.json(await listings.find(filter, { projection }).sort({ createdAt: -1 }).toArray());
    },

    async details(req, res) {
      const listing = await listings.findOne(owned(req), { projection });
      return listing ? res.json(listing) : missing(res);
    },

    image: listingImage(listings, owned),

    async remove(req, res) {
      const now = new Date();
      const result = await listings.updateOne(owned(req), {
        $set: { deletedAt: now, updatedAt: now, isFeatured: false },
      });
      return result.matchedCount ? res.sendStatus(204) : missing(res);
    },
  };
}

export function listingImage(listings, filter) {
  return async (req, res) => {
    if (!/^[0-3]$/.test(req.params.index)) return missing(res);
    const listing = await listings.findOne(filter(req), {
      projection: { _id: 1, photos: { $slice: [Number(req.params.index), 1] } },
      promoteBuffers: true,
    });
    const data = listing?.photos?.[0];
    if (!data) return missing(res);
    res.set("Cache-Control", "private, no-store").type("image/webp").send(data);
  };
}
