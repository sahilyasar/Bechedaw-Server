import { ObjectId } from "mongodb";

function parseFields(body, creating) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === "isActive" && typeof value === "boolean") {
      fields.isActive = value;
      continue;
    }
    if (typeof value !== "string" || !value.trim()) return null;
    const text = value.trim();
    if (key === "name" && text.length <= 80) fields.name = text.replace(/\s+/g, " ");
    else if (key === "description" && text.length <= 500) fields.description = text;
    else if (key === "image" && text.length <= 2048 && URL.canParse(text)
      && ["https:", "http:"].includes(new URL(text).protocol)) fields.image = text;
    else return null;
  }
  if (creating && !(fields.name && fields.description && fields.image)) return null;
  return Object.keys(fields).length ? fields : null;
}

export function categoryController(db) {
  const categories = db.collection("categories");
  const listings = db.collection("listings");
  const missing = res => res.status(404).json({ message: "Category not found" });

  function byId(handler) {
    return (req, res) => {
      if (!ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ message: "Invalid category ID" });
      }
      return handler(req, res, new ObjectId(req.params.id));
    };
  }

  async function save(req, res, id) {
    const fields = parseFields(req.body, !id);
    if (!fields) return res.status(400).json({ message: "Invalid or missing category fields" });
    try {
      if (!id) {
        const category = { isActive: true, ...fields, createdAt: new Date() };
        const { insertedId } = await categories.insertOne(category);
        return res.status(201).json({ ...category, _id: insertedId });
      }
      const updated = await categories.findOneAndUpdate(
        { _id: id }, { $set: { ...fields, updatedAt: new Date() } }, { returnDocument: "after" },
      );
      return updated ? res.json(updated) : missing(res);
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: "Category name already exists" });
      throw error;
    }
  }

  return {
    async list(req, res) {
      res.json(await categories.find({ isActive: true }).sort({ name: 1 }).toArray());
    },

    async listAll(req, res) {
      const { search = "" } = req.query;
      if (typeof search !== "string" || search.length > 80) {
        return res.status(400).json({ message: "Invalid search" });
      }
      const literal = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = literal ? { name: new RegExp(literal, "i") } : {};
      const rows = await categories.aggregate([
        { $match: match },
        { $sort: { name: 1 } },
        { $lookup: {
          from: "listings", localField: "_id", foreignField: "categoryId",
          pipeline: [{ $count: "total" }], as: "counts",
        } },
        { $set: { listingCount: { $ifNull: [{ $first: "$counts.total" }, 0] } } },
        { $unset: "counts" },
      ]).toArray();
      res.json(rows);
    },

    get: byId(async (req, res, id) => {
      const category = await categories.findOne({ _id: id });
      return category ? res.json(category) : missing(res);
    }),

    create: (req, res) => save(req, res),
    update: byId(save),

    remove: byId(async (req, res, id) => {
      if (await listings.findOne({ categoryId: id }, { projection: { _id: 1 } })) {
        return res.status(409).json({ message: "A category with existing listings cannot be deleted." });
      }
      const { deletedCount } = await categories.deleteOne({ _id: id });
      return deletedCount ? res.sendStatus(204) : missing(res);
    }),
  };
}
