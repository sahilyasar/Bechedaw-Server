import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ObjectId } from "mongodb";
import { generateKeyPair, SignJWT } from "jose";
import { createApp } from "../app.js";

test("Category management and public visibility", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const user = { _id: new ObjectId(), role: "user" };
  const token = await new SignJWT({}).setSubject(user._id.toString()).setIssuer(origin)
    .setAudience(origin).setExpirationTime("5m").setProtectedHeader({ alg: "EdDSA" }).sign(privateKey);
  let record;
  let linked = true;
  const collections = {
    user: { findOne: () => user },
    listings: { findOne: ({ categoryId }) => linked && categoryId.equals(record._id) },
    categories: {
      insertOne(data) {
        if (record) throw Object.assign(new Error(), { code: 11000 });
        record = { ...data, _id: new ObjectId() };
        return { insertedId: record._id };
      },
      findOne: ({ _id }) => record?._id.equals(_id) ? record : null,
      find: ({ isActive }) => ({ sort: () => ({
        toArray: () => record.isActive === isActive ? [record] : [],
      }) }),
      aggregate: ([{ $match }]) => ({
        toArray: () => $match.name.test(record.name) ? [{ ...record, listingCount: 1 }] : [],
      }),
      findOneAndUpdate(filter, { $set }) {
        return this.findOne(filter) ? Object.assign(record, $set) : null;
      },
      deleteOne(filter) {
        assert.ok(this.findOne(filter));
        record = null;
        return { deletedCount: 1 };
      },
    },
  };
  const app = createApp({ collection: name => collections[name] }, { keys: publicKey });
  const server = app.listen(0);
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://localhost:" + server.address().port + "/api/categories";
  const request = (method, path, body) => fetch(base + path, {
    method, body: JSON.stringify(body),
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
  });

  const data = { name: "Books", description: "Used books", image: "https://example.org/books.jpg" };
  assert.equal((await fetch(base + "/admin")).status, 401);
  assert.equal((await request("POST", "", data)).status, 403);
  user.role = "admin";
  assert.equal((await request("POST", "", { ...data, image: "bad" })).status, 400);
  const created = await request("POST", "", data);
  assert.equal(created.status, 201);
  const path = "/" + (await created.json())._id;
  assert.equal((await request("POST", "", data)).status, 409);
  assert.equal((await (await fetch(base)).json()).length, 1);
  assert.equal((await request("PATCH", path, { isActive: "false" })).status, 400);
  assert.equal((await request("PATCH", path, { isActive: false })).status, 200);
  assert.deepEqual(await (await fetch(base)).json(), []);
  assert.equal((await request("GET", "/admin" + path)).status, 200);
  const search = query => request("GET", "/admin?search=" + query).then(r => r.json());
  assert.equal((await search("book"))[0].listingCount, 1);
  assert.deepEqual(await search(".*"), []);
  assert.equal((await request("DELETE", "/bad")).status, 400);
  assert.equal((await request("DELETE", path)).status, 409);
  linked = false;
  assert.equal((await request("DELETE", path)).status, 204);
  assert.equal((await request("GET", "/admin" + path)).status, 404);
});
