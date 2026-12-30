import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { aggregate, find, updateOne } from "mingo";
import { createApp } from "../app.js";

test("Wishlist privacy, account moderation and seller promotion", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const buyer = { _id: new ObjectId(), role: "user", name: "Alex", email: "alex@example.org", secret: true };
  const admin = { _id: new ObjectId(), role: "admin" };
  const seller = { _id: new ObjectId(), role: "seller", sellerStatus: "approved" };
  const category = { _id: new ObjectId(), isActive: true };
  const listing = {
    _id: new ObjectId(), sellerId: seller._id, categoryId: category._id,
    title: "Desk", status: "approved", images: ["private"], feedback: "private",
  };
  const pending = { _id: new ObjectId(), userId: buyer._id, businessName: "Shop", status: "pending" };
  const data = {
    user: [buyer, seller, admin], listings: [listing], categories: [category],
    sellerApplications: [pending],
    orders: [{ _id: new ObjectId(), buyerId: buyer._id, listingId: listing._id, amount: 200 }],
  };
  const db = {
    client: { withSession: work => work({ withTransaction: fn => fn() }) },
    collection(name) {
      const rows = data[name];
      return {
        aggregate(pipeline) {
          const result = aggregate(rows, pipeline, { collectionResolver: key => data[key] });
          return { next: () => result[0], toArray: () => result };
        },
        findOne: (filter, options) => find(rows, filter, options.projection).next(),
        updateOne: (filter, change) => updateOne(rows, filter, change),
        findOneAndUpdate(filter, change, options) {
          const { matchedCount } = updateOne(rows, filter, change);
          return matchedCount ? this.findOne({ _id: filter._id }, options) : null;
        },
      };
    },
  };
  const server = createApp(db, { keys: publicKey }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://localhost:" + server.address().port + "/api";
  const sign = user => new SignJWT({}).setSubject(user._id.toString()).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const [customer, manager, owner] = await Promise.all([buyer, admin, seller].map(sign));
  const call = (token, path, method = "GET", body) => fetch(base + path, {
    method, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const wishlist = () => call(customer, "/wishlist").then(r => r.json());
  const save = "/wishlist/" + listing._id;
  const users = "/admin/users";
  const account = users + "/" + buyer._id;
  const ban = isBanned => call(manager, account + "/ban", "PATCH", { isBanned });
  const promote = () => call(manager, account + "/promote", "PATCH");

  assert.equal((await fetch(base + "/wishlist")).status, 401);
  assert.equal((await call(customer, users)).status, 403);
  assert.equal((await call(owner, save, "POST")).status, 404);
  assert.equal((await call(customer, "/wishlist/bad", "POST")).status, 400);
  assert.equal((await call(customer, save, "POST")).status, 204);
  assert.equal((await call(customer, save, "POST")).status, 204);
  assert.equal(buyer.wishlist.length, 1);
  const saved = await wishlist();
  assert.equal(saved.total, 1);
  assert.equal(saved.items[0].feedback, undefined);
  assert.equal(saved.items[0].images[0], "/api/listings/" + listing._id + "/images/0");
  assert.equal((await (await call(owner, "/wishlist")).json()).total, 0);
  listing.deletedAt = new Date();
  assert.equal((await wishlist()).total, 0);
  assert.equal((await call(customer, save, "POST")).status, 404);
  assert.equal((await call(customer, save, "DELETE")).status, 204);
  assert.equal(buyer.wishlist.length, 0);

  const rows = await (await call(manager, users + "?search=EXAMPLE&status=active")).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].orderCount, 1);
  assert.equal(rows[0].secret, undefined);
  const details = await (await call(manager, account)).json();
  assert.equal(details.orders[0].listing.title, "Desk");
  assert.equal((await call(manager, users + "/" + admin._id + "/ban", "PATCH", { isBanned: true })).status, 404);
  assert.equal((await ban("false")).status, 400);
  assert.equal((await ban(true)).status, 200);
  assert.equal((await call(customer, "/wishlist")).status, 403);
  assert.equal((await promote()).status, 409);
  assert.equal((await ban(false)).status, 200);
  assert.equal((await promote()).status, 200);
  assert.equal(buyer.sellerStatus, "approved");
  assert.equal(buyer.role, "seller");
  assert.equal(buyer.businessName, "Shop");
  assert.equal(pending.status, "approved");
  assert.equal((await promote()).status, 409);
});
