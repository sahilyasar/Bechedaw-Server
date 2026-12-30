import { ObjectId } from "mongodb";

const sorts = new Map([
  ["newest", { createdAt: -1 }], ["popular", { views: -1 }],
  ["priceAsc", { price: 1 }], ["priceDesc", { price: -1 }],
]);

function literal(value) {
  return value.trim().replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
}

export function browseQuery(query, defaultLimit) {
  const { search = "", category = "", location = "", condition, minPrice, maxPrice,
    sort = "newest", limit = String(defaultLimit), page = "1" } = query;
  if (Object.values(query).some(v => typeof v !== "string" || v.length > 150) ||
      !sorts.has(sort) || !/^[1-9]\d{0,5}$/.test(page) || !/^[1-9]\d?$/.test(limit) ||
      Number(limit) > 48) return null;

  const filter = {};
  if (search.trim()) {
    const pattern = new RegExp(literal(search), "i");
    filter.$or = [{ title: pattern }, { description: pattern }];
  }
  if (location.trim()) filter.location = new RegExp(literal(location), "i");
  if (condition !== undefined) {
    if (!["new", "like-new", "used", "refurbished"].includes(condition)) return null;
    filter.condition = condition;
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    for (const [op, value] of [["$gte", minPrice], ["$lte", maxPrice]]) {
      if (value === undefined) continue;
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) return null;
      filter.price[op] = Number(value);
    }
    if (filter.price.$gte > filter.price.$lte) return null;
  }
  let categoryName;
  if (ObjectId.isValid(category)) filter.categoryId = new ObjectId(category);
  else if (category.trim()) categoryName = new RegExp("^" + literal(category) + "$", "i");
  return { filter, categoryName, sort: { ...sorts.get(sort), _id: -1 }, page: +page, limit: +limit };
}

export const publicFilter = { deletedAt: null, status: { $in: ["approved", "active"] } };

function join(from, localField, as, match, projection) {
  return [
    { $lookup: { from, localField, foreignField: "_id", as,
      pipeline: [{ $match: match }, { $project: projection }] } },
    { $unwind: "$" + as },
  ];
}

export function visibility(categoryName) {
  const category = { isActive: true };
  if (categoryName) category.name = categoryName;
  return [
    ...join("categories", "categoryId", "category", category, { name: 1 }),
    ...join("user", "sellerId", "seller",
      { role: "seller", sellerStatus: "approved", isBanned: { $ne: true } },
      { name: 1, image: 1, businessName: 1 }),
  ];
}

export const card = { $project: {
  title: 1, description: 1, price: 1, location: 1, condition: 1, categoryId: 1, sellerId: 1,
  createdAt: 1, isFeatured: 1, views: 1, images: 1,
} };
