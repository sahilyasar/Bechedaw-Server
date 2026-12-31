export function join(from, localField, as, projection, foreignField = "_id") {
  return [
    { $lookup: { from, localField, foreignField, as, pipeline: [{ $project: projection }] } },
    { $set: { [as]: { $first: "$" + as } } },
  ];
}

export function searchStage(search, fields) {
  if (!search.trim()) return [];
  const regex = new RegExp(search.trim().replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&"), "i");
  return [{ $match: { $or: fields.map(key => ({ [key]: regex })) } }];
}

export function orderFilter(query) {
  const { status, paymentStatus, search = "", from, to } = query;
  if (typeof search !== "string" || search.length > 150) return null;
  const filter = {};
  if (status !== undefined) {
    if (!["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"].includes(status)) return null;
    filter.status = status;
  }
  if (paymentStatus !== undefined) {
    if (!["pending", "unpaid", "paid", "failed", "refunded"].includes(paymentStatus)) return null;
    filter.paymentStatus = paymentStatus;
  }
  for (const [key, value] of [["$gte", from], ["$lt", to]]) {
    if (value === undefined) continue;
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
    if (key === "$lt") date.setUTCDate(date.getUTCDate() + 1);
    filter.createdAt ??= {};
    filter.createdAt[key] = date;
  }
  if (filter.createdAt?.$gte >= filter.createdAt?.$lt) return null;
  return filter;
}
