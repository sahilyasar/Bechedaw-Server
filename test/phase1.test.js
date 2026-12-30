import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { once } from "node:events";
import { createApp } from "../app.js";
import { requireRole } from "../middlewares/auth.js";

test("Profile API verifies bearer tokens and updates only the authenticated profile", async t => {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const _id = new ObjectId();
  const user = { _id, name: "Alex", role: "user", privateData: "hidden" };
  const users = {
    findOne(filter, { projection }) {
      if (!_id.equals(filter._id)) return null;
      return Object.fromEntries(Object.entries(user).filter(([k]) => k === "_id" || projection[k]));
    },
    findOneAndUpdate(filter, update, options) {
      assert.ok(_id.equals(filter._id));
      Object.assign(user, update.$set);
      return this.findOne(filter, options);
    },
  };
  const server = createApp({ collection: () => users }, { keys: publicKey }).listen(0);
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://localhost:" + server.address().port + "/api/users/me";
  const sign = (aud = origin, exp = "1h") => new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "EdDSA" }).setIssuer(origin).setAudience(aud)
    .setSubject(_id.toString()).setExpirationTime(exp).sign(privateKey);
  const token = await sign();
  function request(jwt, body) {
    return fetch(url, {
      method: body ? "PATCH" : "GET",
      headers: { authorization: "Bearer " + jwt, "content-type": "application/json", origin },
      body: JSON.stringify(body),
    });
  }

  assert.equal((await fetch(url)).status, 401);
  for (const invalid of ["invalid", await sign("wrong"), await sign(origin, 1)]) {
    assert.equal((await request(invalid)).status, 401);
  }
  const profile = await request(token);
  assert.equal(profile.headers.get("access-control-allow-origin"), origin);
  assert.deepEqual(await profile.json(), { id: _id.toString(), name: "Alex", role: "user" });
  for (const body of [{ role: "admin" }, { name: " " }, { image: "javascript:void(0)" }]) {
    assert.equal((await request(token, body)).status, 400);
  }
  assert.equal((await (await request(token, { name: " Sam " })).json()).name, "Sam");
  user.isBanned = true;
  assert.equal((await request(token)).status, 403);
});

test("Role checks enforce seller approval and separate admin and buyer permissions", () => {
  const check = (required, role, sellerStatus) => {
    const res = { status: code => ({ json: () => code }) };
    return requireRole(required)({ user: { role, sellerStatus } }, res, () => 200);
  };
  assert.equal(check("admin", "user"), 403);
  assert.equal(check("admin", "admin"), 200);
  assert.equal(check("user", "user"), 200);
  assert.equal(check("seller", "seller", "pending"), 403);
  assert.equal(check("seller", "seller", "rejected"), 403);
  assert.equal(check("seller", "seller", "approved"), 200);
});
