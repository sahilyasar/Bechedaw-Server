import { ObjectId } from "mongodb";
import { publicFilter, visibility } from "../listing/marketplace.query.js";

const successful = ["VALID", "VALIDATED"];
function cents(value) {
  const text = String(value);
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function matchesPayment(payment, result, validationId) {
  const expected = cents(payment.amount);
  return expected > 0 && successful.includes(result.status) &&
    result.tran_id === payment.transactionId && result.val_id === validationId &&
    result.currency === "BDT" && cents(result.amount) === expected &&
    (result.currency_type == null || result.currency_type === "BDT") &&
    (result.currency_amount == null || cents(result.currency_amount) === expected) &&
    (!result.sessionkey || result.sessionkey === payment.sessionKey);
}

export function availableListing(db, listingId, session) {
  return db.collection("listings").aggregate([
    { $match: { _id: listingId, ...publicFilter } },
    { $project: { title: 1, price: 1, categoryId: 1, sellerId: 1 } },
    ...visibility(),
  ], { session }).next();
}

export function paymentService(db, gateway) {
  const payments = db.collection("payments");
  const orders = db.collection("orders");

  async function settle(payment, verified) {
    return db.client.withSession(session => session.withTransaction(async () => {
      const current = await payments.findOne({ _id: payment._id }, { session });
      if (["paid", "review"].includes(current.status)) return current.status;
      const { transactionId, buyerId, sellerId, listingId, shippingAddress, amount } = current;
      const now = new Date();
      const receipt = {
        validationId: verified.val_id, bankTransactionId: verified.bank_tran_id,
        method: verified.card_type || "SSLCommerz", riskLevel: verified.risk_level,
        verifiedAt: now, updatedAt: now,
      };
      const listing = await availableListing(db, listingId, session);
      const buyer = await db.collection("user").findOne({
        _id: buyerId, isBanned: { $ne: true }, role: { $in: ["user", "seller"] },
      }, { session, projection: { _id: 1 } });
      const eligible = current.reserved && buyer && listing && listing.sellerId.equals(sellerId) &&
        listing.price === amount && [0, "0"].includes(verified.risk_level);
      const sold = eligible && await db.collection("listings").updateOne(
        { _id: listingId, ...publicFilter, price: amount, sellerId },
        { $set: { status: "sold", isFeatured: false, updatedAt: now } }, { session });
      // A late or high-risk charge needs reconciliation, never a second order.
      if (!sold?.matchedCount) {
        await payments.updateOne({ _id: current._id }, { $set: { ...receipt, status: "review" } }, { session });
        return "review";
      }
      const orderId = new ObjectId();
      await orders.insertOne({
        _id: orderId, orderNumber: transactionId, transactionId, buyerId, sellerId, listingId,
        shippingAddress, amount, status: "confirmed", paymentStatus: "paid",
        createdAt: now, updatedAt: now, timeline: [{ status: "confirmed", at: now }],
      }, { session });
      await payments.updateOne({ _id: current._id }, {
        $set: { ...receipt, status: "paid", orderId, reserved: false },
        $unset: { gatewayUrl: 1, shippingAddress: 1 },
      }, { session });
      return "paid";
    }));
  }

  async function reconcile(payment, validationId, cancelled = false) {
    if (payment.live !== gateway.live) throw new Error("Gateway environment mismatch");
    if (["paid", "review"].includes(payment.status)) return payment.status;
    if (!payment.sessionKey) return payment.status;
    if (!validationId) {
      // Browser returns are untrusted, including failure and cancellation redirects.
      const result = await gateway.query(payment.sessionKey);
      if (result.tran_id !== payment.transactionId ||
          (result.sessionkey && result.sessionkey !== payment.sessionKey)) return "pending";
      if (["FAILED", "CANCELLED"].includes(result.status)) {
        // The sandbox reports FAILED for a CANCELLED browser return. Only use
        // the return to distinguish two gateway-confirmed non-payment states.
        const status = cancelled || result.status === "CANCELLED" ? "cancelled" : "failed";
        const updated = await payments.updateOne({ _id: payment._id,
          status: { $in: status === "cancelled" ? ["pending", "failed"] : ["pending"] } },
          { $set: { status, gatewayStatus: result.status, reserved: false, updatedAt: new Date() },
            $unset: { gatewayUrl: 1 } });
        return updated.matchedCount ? status : (await payments.findOne({ _id: payment._id })).status;
      }
      if (!successful.includes(result.status)) return "pending";
      validationId = result.val_id;
    }
    if (typeof validationId !== "string" || !validationId || validationId.length > 100) return "pending";
    const verified = await gateway.validate(validationId);
    if (!matchesPayment(payment, verified, validationId)) return "pending";
    return settle(payment, verified);
  }

  return { reconcile };
}
