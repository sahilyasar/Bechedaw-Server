import { join } from "../order/order.query.js";

export function sixMonths(now) {
  // Bangladesh uses UTC+06 year-round. Use the same boundary in MongoDB.
  const local = new Date(now.getTime() + 6 * 3600000);
  const first = local.getUTCMonth() - 5;
  const months = Array.from({ length: 6 }, (_, i) =>
    new Date(Date.UTC(local.getUTCFullYear(), first + i, 1)).toISOString().slice(0, 7));
  return { months, start: new Date(months[0] + "-01T00:00:00+06:00") };
}

const month = field => ({ $dateToString: { format: "%Y-%m", date: field, timezone: "+06:00" } });
const count = condition => ({ $sum: { $cond: [condition, 1, 0] } });
const paid = { $and: [
  { $eq: ["$paymentStatus", "paid"] },
  { $ne: ["$refund.status", "approved"] },
  { $ne: ["$status", "refunded"] },
] };
const revenue = { $sum: { $cond: [paid, "$amount", 0] } };
const cancelled = { $or: [
  { $in: ["$status", ["cancelled", "refunded"]] }, { $eq: ["$refund.status", "approved"] },
] };
const delivered = { $and: [{ $not: [cancelled] }, { $eq: ["$status", "delivered"] }] };

export function orderStats(filter, start) {
  return [
    { $match: filter },
    { $sort: { createdAt: -1, _id: -1 } },
    { $project: {
      buyerId: 1, sellerId: 1, listingId: 1, orderNumber: 1, createdAt: 1,
      status: 1, paymentStatus: 1, amount: 1, "refund.status": 1,
    } },
    { $facet: {
      totals: [{ $group: {
        _id: null, totalOrders: { $sum: 1 }, revenue,
        delivered: count(delivered), cancelledOrRefunded: count(cancelled),
        inProgress: count({ $not: [{ $or: [delivered, cancelled] }] }),
        pendingShipments: count({ $and: [paid, { $eq: ["$status", "confirmed"] }] }),
      } }],
      monthly: [
        { $match: { createdAt: { $gte: start } } },
        { $group: { _id: month("$createdAt"), orders: { $sum: 1 }, revenue } },
      ],
      recentOrders: [
        { $limit: 5 },
        ...join("listings", "listingId", "listing", { title: 1 }),
        ...join("user", "buyerId", "buyer", { name: 1 }),
        ...join("user", "sellerId", "seller", { name: 1 }),
      ],
    } },
  ];
}

export function listingStats(filter, start) {
  return [
    { $match: { ...filter, deletedAt: null } },
    { $project: { categoryId: 1, status: 1, createdAt: 1 } },
    { $facet: {
      totals: [{ $group: {
        _id: null, totalListings: { $sum: 1 },
        active: count({ $in: ["$status", ["approved", "active"]] }),
        pending: count({ $eq: ["$status", "pending"] }),
        sold: count({ $eq: ["$status", "sold"] }),
        rejected: count({ $eq: ["$status", "rejected"] }),
      } }],
      monthly: [
        { $match: { createdAt: { $gte: start } } },
        { $group: { _id: month("$createdAt"), listings: { $sum: 1 } } },
      ],
      popularCategories: [
        { $group: { _id: "$categoryId", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } }, { $limit: 5 },
        ...join("categories", "_id", "category", { name: 1 }),
        { $project: { count: 1, name: "$category.name" } },
      ],
    } },
  ];
}

export const accountStats = [{ $group: {
  _id: null, totalUsers: { $sum: 1 }, totalBuyers: count({ $eq: ["$role", "user"] }),
  totalSellers: count({ $and: [
    { $eq: ["$role", "seller"] }, { $in: ["$sellerStatus", ["pending", "approved"]] },
  ] }),
} }];

export function applicationStats(start) {
  return [{ $facet: {
    pending: [{ $match: { status: "pending" } }, { $count: "total" }],
    monthly: [
      { $match: { status: "approved", reviewedAt: { $gte: start } } },
      { $group: { _id: month("$reviewedAt"), approvals: { $sum: 1 } } },
    ],
  } }];
}
