import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import { generateKeyPair, SignJWT } from "jose";
import sharp from "sharp";
import { createApp } from "../app.js";

test("Seller listing lifecycle, photos, moderation and ownership", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const category = new ObjectId();
  const seller = { _id: new ObjectId(), role: "seller", sellerStatus: "pending" };
  const other = { ...seller, _id: new ObjectId(), sellerStatus: "approved" };
  let item, ordered = false;
  function matches(q) {
    return item && item.sellerId.equals(q.sellerId) && (!q._id || item._id.equals(q._id))
      && (!q.status || item.status === q.status) && (!q.title || q.title.test(item.title))
      && !(q.deletedAt === null && item.deletedAt);
  }
  const collections = {
    user: { findOne: q => q._id.equals(seller._id) ? seller : other },
    orders: { findOne: q => ordered && q.listingId.equals(item._id) },
    categories: { findOne: q => q.isActive && category.equals(q._id) },
    listings: {
      insertOne(row) { item = row; },
      findOne(q, { projection }) {
        if (!matches(q)) return null;
        const { photos, ...fields } = item;
        return projection.photos ? { photos: photos.slice(projection.photos.$slice[0]) } : fields;
      },
      find(q, opts) {
        return { sort: () => ({ toArray: () => [this.findOne(q, opts)].filter(Boolean) }) };
      },
      findOneAndUpdate(q, change, opts) {
        if (!matches(q)) return null;
        Object.assign(item, change.$set);
        return this.findOne({ ...q, status: undefined }, opts);
      },
      updateOne(q, change) {
        if (!matches(q)) return { matchedCount: 0 };
        Object.assign(item, change.$set);
        return { matchedCount: 1 };
      },
    },
  };
  const server = createApp({ collection: key => collections[key] }, { keys: publicKey, uploadImage: async data => {
    assert.equal((await sharp(data).metadata()).format, "webp");
    return "https://i.ibb.co/test/photo.webp";
  } }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://localhost:" + server.address().port + "/api/listings";
  const sign = user => new SignJWT({}).setSubject(user._id.toString()).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  const owner = await sign(seller);
  const outsider = await sign(other);
  function request(method, path, body, token = owner) {
    const headers = { authorization: "Bearer " + token };
    if (body && !(body instanceof FormData)) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(body);
    }
    return fetch(url + path, { method, headers, body });
  }
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
  const form = new FormData();
  const fields = { title: "Camera", description: "Good condition", categoryId: category.toString(),
    price: "500", location: "Dhaka", condition: "used" };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("images", new Blob(["invalid"]), "test.png");
  assert.equal((await request("POST", "", form)).status, 403);
  seller.sellerStatus = "approved";
  assert.equal((await request("POST", "", form)).status, 400);
  form.set("images", new Blob([png]), "test.png");
  const response = await request("POST", "", form);
  assert.equal(response.status, 201);
  const listing = await response.json();
  assert.equal(listing.status, "pending");
  assert.equal(listing.price, 500);
  assert.equal(listing.photos, undefined);
  const path = "/" + listing._id;
  const image = "/mine" + path + "/images/0";
  assert.deepEqual(listing.images, ["https://i.ibb.co/test/photo.webp"]);
  assert.equal((await (await request("GET", "/mine?search=cam&status=pending")).json()).length, 1);
  for (const [method, route] of [["GET", "/mine" + path], ["GET", image], ["PATCH", path], ["DELETE", path]]) {
    assert.equal((await request(method, route, undefined, outsider)).status, 404);
  }
  for (const body of [{ status: "approved" }, { price: -1 }, { categoryId: new ObjectId() }]) {
    assert.equal((await request("PATCH", path, body)).status, 400);
  }
  item.status = "approved";
  item.isFeatured = true;
  assert.equal((await request("PATCH", path, { price: 600 })).status, 200);
  assert.equal(item.status, "pending");
  assert.equal(item.isFeatured, false);
  const replacement = new FormData();
  replacement.append("images", new Blob([png]), "one.png");
  replacement.append("images", new Blob([png]), "two.png");
  assert.equal((await request("PATCH", path, replacement)).status, 200);
  assert.equal(item.images.length, 2);
  ordered = true;
  assert.equal((await request("PATCH", path, { price: 700 })).status, 409);
  assert.equal((await request("DELETE", path)).status, 204);
  assert.ok(item.deletedAt);
  assert.equal((await request("GET", "/mine" + path)).status, 404);
});
