import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import { aggregate } from "mingo";
import { createApp } from "../app.js";

test("Public marketplace filters, pagination, visibility, photos and related products", async t => {
  const sellerId = new ObjectId();
  const categoryId = new ObjectId();
  const seller = { _id: sellerId, role: "seller", sellerStatus: "approved", name: "Alex", email: "private" };
  const data = {
    user: [seller],
    categories: [{ _id: categoryId, isActive: true, name: "Books" }],
    reviews: [
      { sellerId, rating: 4, comment: "Helpful", reviewerId: new ObjectId() },
      { sellerId, rating: 5, comment: "Excellent" },
      { sellerId, rating: 1, comment: "Deleted", deletedAt: new Date() },
      { sellerId: new ObjectId(), rating: 1, comment: "Other seller" },
    ],
  };
  const items = Array.from({ length: 8 }, (_, i) => ({
    _id: new ObjectId(), sellerId, categoryId, status: "approved", price: (i + 1) * 100,
    condition: "used", location: "Dhanmondi, Dhaka", title: "Book " + i, description: "Novel",
    views: 100 - i, createdAt: new Date(1000 * i), isFeatured: i < 5,
    images: ["private"], photos: [Buffer.from("webp")], feedback: "private",
  }));
  const first = items[0];
  for (const change of [{ status: "pending" }, { status: "rejected" }, { status: "sold" },
    { deletedAt: new Date() }, { categoryId: new ObjectId() }, { sellerId: new ObjectId() }]) {
    items.push({ ...first, _id: new ObjectId(), ...change });
  }
  const listings = {
    aggregate(pipeline) {
      const rows = aggregate(items, pipeline, { collectionResolver: name => data[name] });
      return { next: () => rows[0], toArray: () => rows };
    },
    findOneAndUpdate(filter, change) {
      assert.ok(filter._id.equals(first._id));
      first.views += change.$inc.views;
      return first;
    },
  };
  const server = createApp({ collection: () => listings }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://localhost:" + server.address().port + "/api/listings";
  const get = async path => {
    const response = await fetch(url + path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const home = await get("");
  assert.equal(home.total, 8);
  assert.equal(home.totalPages, 2);
  assert.equal(home.items.length, 6);
  assert.equal(home.items[0].price, 800);
  assert.equal(JSON.stringify(home).includes("private"), false);
  assert.deepEqual((await get("?page=2")).items.map(x => x.price), [200, 100]);
  assert.equal((await get("/featured")).total, 5);
  assert.equal((await get("/latest")).items.length, 4);
  assert.equal((await get("?sort=popular")).items[0].views, 100);
  assert.equal((await get("?category=" + categoryId + "&sort=priceDesc")).items[0].price, 800);
  const filtered = await get("?search=novel&category=books&location=dhaka&condition=used&minPrice=200&maxPrice=300&sort=priceAsc");
  assert.deepEqual(filtered.items.map(x => x.price), [200, 300]);
  assert.equal((await get("?search=.*")).total, 0);
  for (const path of ["?page=0", "?limit=100", "?sort=no", "?minPrice=2&maxPrice=1", "/bad"]) {
    assert.equal((await fetch(url + path)).status, 400);
  }
  const path = "/" + first._id;
  const detail = await get(path);
  assert.equal(detail.seller.rating, 4.5);
  assert.equal(detail.seller.reviewCount, 2);
  const review = detail.seller.review;
  assert.ok(["Helpful", "Excellent"].includes(review.comment));
  assert.deepEqual(Object.keys(review).sort(), ["comment", "rating"]);
  data.reviews = [];
  const empty = await get(path);
  assert.equal(empty.seller.review, null);
  assert.equal(empty.seller.rating, null);
  assert.equal(detail.related.length, 4);
  assert.ok(detail.related.every(x => x._id !== String(first._id)));
  assert.equal(await (await fetch(url + path + "/images/0")).text(), "webp");
  const view = () => fetch(url + path + "/views", { method: "PATCH" });
  assert.deepEqual(await (await view()).json(), { views: 101 });
  data.categories[0].isActive = false;
  assert.equal((await get("")).total, 0);
  data.categories[0].isActive = true;
  seller.isBanned = true;
  assert.equal((await fetch(url + path)).status, 404);
  assert.equal((await fetch(url + path + "/images/0")).status, 404);
  assert.equal((await view()).status, 404);
});
