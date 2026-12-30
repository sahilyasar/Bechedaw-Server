import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { createApp } from "../app.js";

test("Admin listing access, review version, featuring and archival", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const user = { _id: new ObjectId(), role: "seller", sellerStatus: "approved" };
  const token = await new SignJWT({}).setSubject(user._id.toString()).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const item = {
    _id: new ObjectId(), updatedAt: new Date(), status: "pending", images: ["seller-only"],
    seller: { name: "Sam" }, category: { name: "Books" }, title: "Novel",
  };
  const matches = q => (!q._id || item._id.equals(q._id)) && !(q.deletedAt === null && item.deletedAt)
    && (!q.status || q.status === item.status || q.status.$in?.includes(item.status))
    && (!q.updatedAt || q.updatedAt.getTime() === item.updatedAt.getTime());
  const listings = {
    aggregate(pipeline) {
      const search = pipeline.find(stage => stage.$match?.$or)?.$match.$or;
      const found = matches(pipeline[0].$match) && (!search || search.some(condition => {
        const [field, re] = Object.entries(condition)[0];
        return re.test(field.split(".").reduce((obj, key) => obj[key], item));
      }));
      return { next: () => found && item, toArray: () => found ? [item] : [] };
    },
    findOne(q) { return matches(q) ? { photos: [Buffer.from("photo")] } : null; },
    findOneAndUpdate(q, update) {
      return matches(q) ? Object.assign(item, update.$set) : null;
    },
    updateOne(q, update) { return { matchedCount: Number(!!this.findOneAndUpdate(q, update)) }; },
  };
  const db = { collection: name => name === "listings" ? listings : { findOne: () => user } };
  const server = createApp(db, { keys: publicKey }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://localhost:" + server.address().port + "/api/admin/listings";
  const path = "/" + item._id;
  const request = (suffix, body, method = body ? "PATCH" : "GET") => fetch(url + suffix, {
    method, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const review = (status, updatedAt = item.updatedAt) =>
    request(path + "/status", { status, updatedAt, feedback: "Check condition" });
  const feature = isFeatured => request(path + "/featured", { isFeatured });

  assert.equal((await fetch(url)).status, 401);
  assert.equal((await review("approved")).status, 403);
  assert.equal((await request(path + "/images/0")).status, 403);
  user.role = "admin";
  assert.equal((await request("/bad")).status, 400);
  assert.equal((await request("?sort=invalid")).status, 400);
  for (const search of ["sam", "books", "novel"]) {
    assert.equal((await (await request("?status=pending&search=" + search)).json()).length, 1);
  }
  assert.deepEqual(await (await request("?search=.*")).json(), []);
  assert.deepEqual((await (await request(path)).json()).images, ["/api/admin/listings" + path + "/images/0"]);
  assert.equal(await (await request(path + "/images/0")).text(), "photo");
  assert.equal((await feature("false")).status, 400);
  assert.equal((await feature(true)).status, 409);
  assert.equal((await review("sold")).status, 400);
  assert.equal((await review("approved", new Date(0))).status, 409);
  assert.equal((await review("rejected")).status, 200);
  assert.equal(item.feedback, "Check condition");
  assert.equal((await review("approved")).status, 409);
  item.status = "pending"; // seller resubmission
  assert.equal((await review("approved")).status, 200);
  assert.equal((await feature(true)).status, 200);
  assert.equal(item.isFeatured, true);
  assert.equal((await feature(false)).status, 200);
  assert.equal(item.isFeatured, false);
  assert.equal((await request(path, undefined, "DELETE")).status, 204);
  assert.ok(item.deletedAt);
  assert.equal((await request(path)).status, 404);
  assert.equal((await feature(true)).status, 404);
});
