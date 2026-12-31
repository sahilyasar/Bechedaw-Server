import { publicFilter, visibility } from "../listing/marketplace.query.js";
import { join } from "../order/order.query.js";
import { sixMonths, orderStats, listingStats, applicationStats, accountStats } from "./dashboard.query.js";

async function buyerExtras(db, id) {
  const [wishlist, recentReviews] = await Promise.all([
    db.collection("user").aggregate([
      { $match: { _id: id } },
      { $lookup: {
        from: "listings", localField: "wishlist", foreignField: "_id", as: "saved",
        pipeline: [
          { $match: publicFilter }, { $project: { sellerId: 1, categoryId: 1 } },
          ...visibility(), { $count: "total" },
        ],
      } },
      { $project: { saved: 1 } },
    ]).next(),
    db.collection("reviews").aggregate([
      { $match: { reviewerId: id, deletedAt: null } },
      { $sort: { createdAt: -1, _id: -1 } }, { $limit: 5 },
      { $project: { listingId: 1, sellerId: 1, rating: 1, comment: 1, createdAt: 1, orderId: 1 } },
      ...join("listings", "listingId", "listing", { title: 1 }),
      ...join("user", "sellerId", "seller", { name: 1 }),
    ]).toArray(),
  ]);
  return { wishlistCount: wishlist?.saved[0]?.total ?? 0, recentReviews };
}

export async function dashboard(db, role, id, now = new Date()) {
  const { months, start } = sixMonths(now);
  const buyer = role === "user";
  const admin = role === "admin";
  const scope = admin ? {} : buyer ? { buyerId: id } : { sellerId: id };
  const [orders, inventory, accounts, applications, extras] = await Promise.all([
    db.collection("orders").aggregate(orderStats(scope, start)).next(),
    !buyer && db.collection("listings").aggregate(listingStats(scope, start)).next(),
    admin && db.collection("user").aggregate(accountStats).next(),
    admin && db.collection("sellerApplications").aggregate(applicationStats(start)).next(),
    buyer && buyerExtras(db, id),
  ]);
  const totals = orders.totals[0] ?? {};
  const result = {
    totalOrders: totals.totalOrders ?? 0,
    [buyer ? "totalSpent" : "totalRevenue"]: totals.revenue ?? 0,
    orderStatus: {
      delivered: totals.delivered ?? 0, inProgress: totals.inProgress ?? 0,
      cancelledOrRefunded: totals.cancelledOrRefunded ?? 0,
    },
    recentOrders: orders.recentOrders,
    monthly: months.map(month => {
      const row = orders.monthly.find(item => item._id === month);
      const point = { month, orders: row?.orders ?? 0, [buyer ? "spent" : "revenue"]: row?.revenue ?? 0 };
      if (!buyer) point.listings = inventory.monthly.find(item => item._id === month)?.listings ?? 0;
      if (admin) point.approvals = applications.monthly.find(item => item._id === month)?.approvals ?? 0;
      return point;
    }),
  };
  if (buyer) return { ...result, ...extras };
  const stock = inventory.totals[0] ?? {};
  result.totalListings = stock.totalListings ?? 0;
  result.listingStatus = {
    active: stock.active ?? 0, pending: stock.pending ?? 0,
    sold: stock.sold ?? 0, rejected: stock.rejected ?? 0,
  };
  result.popularCategories = inventory.popularCategories;
  result.pendingShipments = totals.pendingShipments ?? 0;
  if (admin) {
    result.totalUsers = accounts?.totalUsers ?? 0;
    result.totalBuyers = accounts?.totalBuyers ?? 0;
    result.totalSellers = accounts?.totalSellers ?? 0;
    result.pendingApplications = applications.pending[0]?.total ?? 0;
  }
  return result;
}
