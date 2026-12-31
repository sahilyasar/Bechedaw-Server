import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import { generateKeyPair, SignJWT } from "jose";
import { aggregate, find, updateOne } from "mingo";
import { createApp } from "../app.js";
import { matchesPayment } from "../modules/payment/payment.service.js";

test("Gateway validation checks original BDT amounts, transaction and session identity", () => {
  const payment = { transactionId: "BD1", sessionKey: "key", amount: 199.95 };
  const verified = { status: "VALIDATED", currency: "BDT", amount: "199.95", tran_id: "BD1", val_id: "v" };
  assert.ok(matchesPayment(payment, verified, "v"));
  for (const bad of [
    { status: "INVALID_TRANSACTION" }, { amount: "199.94" }, { currency: "USD" },
    { currency_type: "USD" }, { currency_amount: 1 }, { amount: "199.951" },
    { tran_id: "BD2" }, { val_id: "other" }, { sessionkey: "other" },
  ]) assert.equal(matchesPayment(payment, { ...verified, ...bad }, "v"), false);
});

test("Checkout, verified receipts, IPN replay, payment failures, holds and access control", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const buyer = { _id: new ObjectId(), role: "user", email: "test@example.com" };
  const seller = { _id: new ObjectId(), role: "seller", sellerStatus: "approved" };
  const admin = { _id: new ObjectId(), role: "admin" };
  const category = { _id: new ObjectId(), name: "Books", isActive: true };
  const listing = { _id: new ObjectId(), sellerId: seller._id, categoryId: category._id,
    status: "approved", title: "Novel", price: 500 };
  const data = { user: [buyer, seller, admin], categories: [category], listings: [listing], payments: [], orders: [] };
  const db = {
    client: { withSession: callback => callback({ withTransaction: work => work() }) },
    collection(name) {
      const rows = data[name];
      return {
        aggregate(pipeline) {
          const result = aggregate(rows, pipeline, { collectionResolver: key => data[key] });
          return { next: () => result[0], toArray: () => result };
        },
        findOne: (q, options) => find(rows, q, options?.projection).next(),
        updateOne: (q, change) => updateOne(rows, q, change),
        insertOne: row => rows.push(row),
      };
    },
  };
  let result;
  const gateway = {
    live: false, configured: true,
    init(payment) {
      result = { tran_id: payment.transactionId, amount: "500.00", currency: "BDT", status: "PENDING" };
      return { sessionKey: "private", gatewayUrl: "https://sandbox.sslcommerz.com/" };
    },
    query: () => result,
    validate: () => result,
  };
  const server = createApp(db, { keys: publicKey, gateway }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://localhost:" + server.address().port + "/api/payments/";
  const sign = account => new SignJWT({}).setSubject(String(account._id)).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const [owner, other, manager] = await Promise.all(data.user.map(sign));
  const request = (path, token, body) => fetch(base + path, {
    method: body ? "POST" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const init = (token = owner, expectedPrice = 500) => request("init", token, {
    listingId: listing._id, amount: 1, expectedPrice,
    shippingAddress: { name: "Alex", address: "Test road", city: "Dhaka", phone: "01700000000", postcode: "1207" },
  });
  const callback = (path, status = "VALID") => fetch(base + path, {
    method: "POST", redirect: "manual",
    body: new URLSearchParams({ tran_id: result.tran_id, val_id: "v", status, amount: "500.00" }),
  });
  assert.equal((await init(other)).status, 409);
  assert.equal((await init(manager)).status, 403);
  assert.equal((await init(owner, 1)).status, 409);
  assert.equal((await init()).status, 201);
  assert.equal(data.payments[0].amount, 500);
  assert.equal((await (await init()).json()).resume, true);
  assert.equal((await request("verify/" + result.tran_id, other)).status, 404);
  assert.match((await callback("success")).headers.get("location"), /processing/);
  assert.equal(data.orders.length, 0);
  result.status = "FAILED";
  assert.match((await callback("cancel", "CANCELLED")).headers.get("location"), /cancel/);
  assert.equal((await init()).status, 201);
  Object.assign(result, { val_id: "v", status: "VALID", risk_level: "1" });
  assert.equal((await callback("ipn")).status, 200);
  assert.equal(data.payments.at(-1).status, "review");
  assert.equal(data.orders.length, 0);
  assert.equal((await init()).status, 409);

  // A separate item for the successful order.
  listing._id = new ObjectId();
  assert.equal((await init()).status, 201);
  Object.assign(result, { val_id: "v", status: "VALIDATED", risk_level: "0" });
  assert.equal((await callback("ipn")).status, 200);
  assert.match((await callback("success")).headers.get("location"), /payment\/success/);
  assert.equal((await callback("ipn")).status, 200);
  assert.equal(data.orders.length, 1);
  assert.equal(listing.status, "sold");
  assert.equal(data.orders[0].paymentStatus, "paid");
  assert.equal(data.orders[0].status, "confirmed");
  const receipt = await (await request("verify/" + result.tran_id, owner)).json();
  assert.equal(receipt.status, "paid");
  assert.equal(receipt.orderId, String(data.orders[0]._id));
  assert.equal(receipt.sessionKey, undefined);
  assert.equal(receipt.shippingAddress, undefined);
  assert.equal((await init()).status, 409);
  assert.equal((await request("admin", owner)).status, 403);
  assert.equal((await (await request("admin?status=paid", manager)).json()).length, 1);
});
