import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { aggregate, find } from "mingo";
import { ObjectId } from "mongodb";
import { generateKeyPair, SignJWT } from "jose";
import { createApp } from "../app.js";
import { dashboard } from "../modules/dashboard/dashboard.controller.js";

function fixture(data) {
  return { collection(name) {
    return {
      findOne: (filter, options) => find(data[name], filter, options.projection).next(),
      aggregate(pipeline) {
        const rows = aggregate(data[name] ?? [], pipeline, { collectionResolver: key => data[key] ?? [] });
        return { next: () => rows[0], toArray: () => rows };
      },
    };
  } };
}

test("Dashboard scopes, refund exclusions, category counts and Bangladesh month boundaries", async () => {
  const createdAt = new Date("2025-12-31T18:01:00Z");
  const now = new Date("2026-01-05T00:00:00Z");
  const buyerId = new ObjectId(), sellerId = new ObjectId(), categoryId = new ObjectId();
  const listingId = new ObjectId(), hidden = new ObjectId();
  const listing = { _id: listingId, sellerId, categoryId, createdAt, title: "Desk", status: "approved" };
  const order = { buyerId, sellerId, listingId, createdAt, status: "confirmed", amount: 400, paymentStatus: "paid" };
  const data = {
    user: [
      { _id: buyerId, role: "user", wishlist: [listingId, hidden] },
      { _id: sellerId, role: "seller", sellerStatus: "approved", name: "A" },
      { _id: new ObjectId(), role: "seller", sellerStatus: "pending" },
      { _id: new ObjectId(), role: "admin" },
    ],
    categories: [{ _id: categoryId, name: "Furniture", isActive: true }],
    listings: [listing, { ...listing, _id: hidden, status: "pending" },
      { ...listing, _id: new ObjectId(), deletedAt: now }],
    orders: [
      order, { ...order, status: "delivered", refund: { status: "approved" } },
      { ...order, paymentStatus: "unpaid", status: "pending" },
      { ...order, status: "delivered", amount: 200, createdAt: new Date("2025-12-31T17:59:00Z") },
      { ...order, buyerId: new ObjectId(), sellerId: new ObjectId() },
    ].map(row => ({ ...row, _id: new ObjectId(), shippingAddress: "private" })),
    reviews: [{ reviewerId: buyerId, listingId, sellerId, rating: 4 }, { reviewerId: buyerId, deletedAt: now }],
    sellerApplications: [{ status: "approved", reviewedAt: createdAt }, { status: "pending" }],
  };
  const db = fixture(data);
  const buyer = await dashboard(db, "user", buyerId, now);
  assert.equal(buyer.totalOrders, 4);
  assert.equal(buyer.totalSpent, 600);
  assert.equal(buyer.wishlistCount, 1);
  assert.equal(buyer.recentReviews.length, 1);
  assert.equal(buyer.recentOrders[0].shippingAddress, undefined);
  assert.deepEqual(buyer.orderStatus, { delivered: 1, inProgress: 2, cancelledOrRefunded: 1 });
  assert.deepEqual(buyer.monthly.at(-1), { month: "2026-01", orders: 3, spent: 400 });
  assert.equal(buyer.monthly.at(-2).spent, 200);
  const seller = await dashboard(db, "seller", sellerId, now);
  assert.equal(seller.pendingShipments, 1);
  assert.equal(seller.totalRevenue, 600);
  assert.equal(seller.totalListings, 2);
  assert.equal(seller.listingStatus.active, 1);
  assert.equal(seller.popularCategories[0].name, "Furniture");
  assert.equal(seller.popularCategories[0].count, 2);
  const admin = await dashboard(db, "admin", null, now);
  assert.equal(admin.totalRevenue, 1000);
  assert.equal(admin.totalUsers, 4);
  assert.equal(admin.totalSellers, 2);
  assert.equal(admin.totalBuyers, 1);
  assert.equal(admin.pendingApplications, 1);
  assert.equal(admin.monthly.at(-1).approvals, 1);
  assert.equal(admin.monthly.at(-1).listings, 2);
});

test("Dashboard routes check current roles and return zero-filled empty reports", async t => {
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const account = { _id: new ObjectId(), role: "user" };
  const server = createApp(fixture({ user: [account] }), { keys: publicKey }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const token = await new SignJWT({ role: "admin" }).setSubject(account._id.toString())
    .setIssuer(process.env.BETTER_AUTH_URL).setAudience(process.env.BETTER_AUTH_URL)
    .setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const base = "http://localhost:" + server.address().port + "/api/dashboard/";
  const get = role => fetch(base + role, { headers: { authorization: "Bearer " + token } });
  assert.equal((await fetch(base + "user")).status, 401);
  assert.equal((await get("admin")).status, 403);
  account.role = "seller";
  account.sellerStatus = "pending";
  assert.equal((await get("seller")).status, 403);
  account.sellerStatus = "approved";
  for (const role of ["seller", "user", "admin"]) {
    account.role = role;
    const response = await get(role);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.totalOrders, 0);
    assert.equal(result.monthly.length, 6);
    assert.ok(result.monthly.every(row => row.orders === 0));
  }
});
