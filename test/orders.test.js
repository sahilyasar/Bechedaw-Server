import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { aggregate, find, updateOne } from "mingo";
import { createApp } from "../app.js";

test("Order access, shipment, delivery, reviews and refund decisions", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const users = ["user", "seller", "admin", "user", "seller"].map((role, i) => ({
    _id: new ObjectId(), role, name: "Person " + i, sellerStatus: "approved",
  }));
  const listing = { _id: new ObjectId(), title: "Desk" };
  const order = {
    _id: new ObjectId(), buyerId: users[0]._id, sellerId: users[1]._id, listingId: listing._id,
    orderNumber: "BD-1048", amount: 3500, status: "confirmed", paymentStatus: "paid",
    createdAt: new Date("2026-05-03T23:59:00Z"), shippingAddress: "Dhaka",
  };
  const data = { user: users, orders: [order], listings: [listing], reviews: [] };
  const db = {
    collection(name) {
      const rows = data[name];
      return {
        aggregate(pipeline) {
          // Mingo lacks MongoDB's ObjectId conversion for $toString.
          for (const stage of pipeline) {
            if (stage.$set?.idText?.$toString === "$_id") stage.$set.idText = String(order._id);
          }
          const result = aggregate(rows, pipeline, { collectionResolver: key => data[key] });
          return { next: () => result[0], toArray: () => result };
        },
        findOne: (filter, options) => find(rows, filter, options?.projection).next(),
        updateOne: (filter, change) => updateOne(rows, filter, change),
        insertOne(doc) {
          if (rows.some(row => row.orderId.equals(doc.orderId))) {
            throw Object.assign(new Error("Duplicate"), { code: 11000 });
          }
          const insertedId = new ObjectId();
          rows.push({ ...doc, _id: insertedId });
          return { insertedId };
        },
      };
    },
  };
  const server = createApp(db, { keys: publicKey }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const tokens = await Promise.all(users.map(user => new SignJWT({}).setSubject(user._id.toString())
    .setAudience(origin).setIssuer(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey)));
  const base = "http://localhost:" + server.address().port + "/api";
  const call = (index, path, method = "GET", body) => fetch(base + path, {
    method, headers: { authorization: "Bearer " + tokens[index], "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const purchase = "/orders/" + order._id;
  const sale = "/sales/" + order._id + "/status";
  const deliver = () => call(0, purchase + "/delivered", "PATCH");
  const review = () => call(0, "/reviews", "POST", { orderId: order._id, rating: 5, comment: "Great" });
  assert.equal((await call(3, purchase)).status, 404);
  assert.equal((await call(0, "/admin/orders")).status, 403);
  assert.equal((await call(4, sale, "PATCH", { status: "shipped" })).status, 404);
  assert.equal((await call(2, "/admin/orders?from=2026-02-30")).status, 400);
  const filtered = await (await call(2, "/admin/orders?search=1048&paymentStatus=paid&to=2026-05-03")).json();
  assert.equal(filtered[0].listing.title, "Desk");
  assert.equal(filtered[0].shippingAddress, undefined);
  assert.equal((await deliver()).status, 409);
  assert.equal((await review()).status, 409);
  order.paymentStatus = "unpaid";
  assert.equal((await call(1, sale, "PATCH", { status: "shipped" })).status, 409);
  order.paymentStatus = "paid";
  assert.equal((await call(1, sale, "PATCH", { status: "shipped", trackingReference: "A1" })).status, 204);
  assert.equal((await deliver()).status, 204);
  assert.equal((await deliver()).status, 409);
  const detail = await (await call(0, purchase)).json();
  assert.equal(detail.trackingReference, "A1");
  assert.deepEqual(detail.timeline.map(e => e.status), ["shipped", "delivered"]);
  const response = await review();
  assert.equal(response.status, 201);
  const id = (await response.json())._id;
  assert.equal((await review()).status, 409);
  assert.equal((await (await call(3, "/reviews/me")).json()).length, 0);
  assert.equal((await (await call(2, "/admin/reviews?rating=5&search=desk")).json()).length, 1);
  assert.equal((await call(2, "/admin/reviews/" + id, "DELETE")).status, 204);
  assert.equal((await (await call(0, "/reviews/me")).json()).length, 0);
  assert.equal((await review()).status, 409);
  assert.equal((await call(0, purchase + "/refund", "POST", { reason: "Damaged" })).status, 204);
  const resolve = () => call(2, "/admin" + purchase + "/refund", "PATCH", {
    status: "approved", resolutionNote: "Verified",
  });
  assert.equal((await resolve()).status, 204);
  assert.equal((await resolve()).status, 409);
  assert.equal(order.refund.status, "approved");
  assert.equal(order.paymentStatus, "paid");
});
