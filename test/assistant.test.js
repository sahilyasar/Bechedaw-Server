import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { aggregate } from "mingo";
import { createApp } from "../app.js";

test("Assistant returns only visible matches and handles FAQs, follow-ups and outages", async t => {
  const data = {
    categories: [{ _id: 1, name: "Electronics", isActive: true }],
    user: [{ _id: 2, role: "seller", sellerStatus: "approved", email: "private" }],
  };
  const phone = { _id: 3, title: "iPhone", images: [], sellerId: 2, categoryId: 1,
    status: "approved", price: 25000, location: "Dhaka", condition: "used" };
  const listings = [phone, { ...phone, _id: 4, status: "pending" }, { ...phone, _id: 5, price: 35000 }];
  const db = { collection: () => ({
    find: () => ({ limit: () => ({ toArray: () => data.categories }) }),
    aggregate: pipeline => ({ toArray: () => aggregate(listings, pipeline, { collectionResolver: k => data[k] }) }),
  }) };
  const interpret = (messages, categories) => {
    assert.deepEqual(categories, ["Electronics"]);
    if (messages[0] === "error") throw new Error("sensitive");
    if (messages[0] === "pay") return { intent: "payments" };
    return { intent: "search", search: messages[0], maxPrice: 30000, location: messages[1] };
  };
  const server = createApp(db, { interpret }).listen(0);
  await once(server, "listening");
  t.after(() => server.close());
  const ask = (message, history) => fetch("http://localhost:" + server.address().port + "/api/assistant", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, history }),
  });
  assert.equal((await ask(" ")).status, 400);
  const result = await (await ask("Dhaka", ["iPhone"])).json();
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].href, "/listings/details?id=3");
  assert.equal(result.items[0].seller.email, undefined);
  assert.deepEqual((await (await ask("Desk")).json()).items, []);
  assert.match((await (await ask("pay")).json()).reply, /unavailable/);
  const failure = await ask("error");
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /sensitive/);
});
