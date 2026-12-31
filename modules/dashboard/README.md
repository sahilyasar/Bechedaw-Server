# Dashboard API

Send a Better Auth bearer token. Each endpoint uses the role and ID from the authenticated account. No user ID or date parameters are required.

| GET endpoint | Overview cards | Additional data |
| --- | --- | --- |
| /api/dashboard/user | totalOrders, totalSpent, wishlistCount | recentReviews |
| /api/dashboard/seller | totalOrders, totalRevenue, totalListings | pendingShipments, listingStatus, popularCategories |
| /api/dashboard/admin | totalOrders, totalRevenue, totalBuyers | totalUsers, totalSellers, pendingApplications, totalListings, pendingShipments, listingStatus, popularCategories |

Use recentOrders directly for the five newest order rows. Use orderStatus.delivered, orderStatus.inProgress and orderStatus.cancelledOrRefunded for the breakdown. Each order belongs to one group. Approved refunds take precedence over delivery.

The monthly array covers six calendar months in Bangladesh time, oldest first, including months without activity. Each point contains month (YYYY-MM), orders, and spent for buyers or revenue for sellers and admins. Sellers and admins also receive listings. Admins receive approvals by application review month.

Amounts are in BDT, grouped by order creation month. Only paid orders count toward amounts. Approved refunds and refunded orders are excluded. Pending shipments count paid, confirmed orders awaiting shipment. Seller metrics cover sales, not personal purchases.

Inventory excludes archived listings. Active includes approved and active statuses. Popular categories rank up to five categories by nonarchived listing count across all statuses. Wishlist counts use the public marketplace visibility rules. Removed reviews are omitted.

Total users counts all accounts including admins. Total buyers counts user-role accounts. Total sellers includes approved and pending seller accounts. Pending applications counts submitted requests, which can differ from the number of pending seller accounts.
