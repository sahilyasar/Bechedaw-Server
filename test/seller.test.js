import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import { generateKeyPair, SignJWT } from "jose";
import { createApp } from "../app.js";

test("Seller application, private documents, rejection, reapplication and approval", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const buyer = { _id: new ObjectId(), role: "user" };
  const admin = { _id: new ObjectId(), role: "admin" };
  const accounts = [buyer, admin];
  let current;
  const collections = {
    user: {
      findOne: ({ _id }) => accounts.find(u => u._id.equals(_id)),
      updateOne({ _id }, { $set }) {
        assert.ok(_id.equals(buyer._id));
        Object.assign(buyer, $set);
        return { matchedCount: 1 };
      },
    },
    sellerApplications: {
      insertOne(item) {
        if (current?.status === "pending") throw Object.assign(new Error(), { code: 11000 });
        current = { ...item, _id: new ObjectId() };
        return { insertedId: current._id };
      },
      findOne({ userId, _id }, { projection }) {
        if (!current || !(userId?.equals(current.userId) || _id?.equals(current._id))) return null;
        return Object.fromEntries(Object.entries(current).filter(([k]) => projection[k] !== 0));
      },
      updateOne({ _id }, { $set }) {
        assert.ok(current._id.equals(_id));
        Object.assign(current, $set);
      },
    },
  };
  const db = {
    collection: key => collections[key],
    client: { withSession: fn => fn({ withTransaction: run => run() }) },
  };
  const server = createApp(db, { keys: publicKey }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://localhost:" + server.address().port + "/api/";
  const token = user => new SignJWT({}).setSubject(user._id.toString()).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const buyerToken = await token(buyer);
  const adminToken = await token(admin);
  const request = (jwt, path, options = {}) => fetch(base + path, {
    ...options, headers: { authorization: "Bearer " + jwt, ...options.headers },
  });
  const submit = (content = "%PDF-1.7 test") => {
    const body = new FormData();
    body.set("businessName", "Books");
    body.set("businessDescription", "Used books");
    body.set("nidOrDocument", new Blob([content], { type: "application/pdf" }), "test.pdf");
    return request(buyerToken, "seller-applications", { method: "POST", body });
  };
  const path = () => "admin/seller-applications/" + current._id;
  const review = (jwt, status) => request(jwt, path(), {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ status, reviewNote: "internal", rejectionReason: "Incomplete" }),
  });
  const mine = () => request(buyerToken, "seller-applications/me").then(r => r.json());

  assert.equal((await mine()).application, null);
  assert.equal((await submit("invalid")).status, 400);
  assert.equal((await submit()).status, 201);
  assert.equal(buyer.role, "user");
  assert.equal((await submit()).status, 409);
  assert.equal((await review(buyerToken, "approved")).status, 403);
  assert.equal((await request(buyerToken, path() + "/document")).status, 403);
  const file = await request(adminToken, path() + "/document");
  assert.equal(await file.text(), "%PDF-1.7 test");
  assert.equal((await review(adminToken, "invalid")).status, 400);
  assert.equal((await review(adminToken, "rejected")).status, 200);
  const { application } = await mine();
  assert.equal(application.rejectionReason, "Incomplete");
  assert.equal(application.reviewNote, undefined);
  assert.equal(application.nidOrDocument, undefined);
  assert.equal(buyer.role, "user");
  assert.equal((await submit()).status, 201);
  assert.equal((await review(adminToken, "approved")).status, 200);
  assert.equal(buyer.role, "seller");
  assert.equal(buyer.sellerStatus, "approved");
  assert.equal(buyer.businessName, "Books");
  assert.equal((await review(adminToken, "rejected")).status, 409);
  assert.equal((await submit()).status, 409);
  current = null;
  buyer.sellerStatus = "pending";
  assert.equal((await submit()).status, 201);
  assert.equal((await review(adminToken, "rejected")).status, 200);
  assert.equal(buyer.role, "user");
});
