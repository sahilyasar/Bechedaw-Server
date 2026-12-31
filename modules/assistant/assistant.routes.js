import { Router } from "express";
import { interpret } from "./gemini.js";
import { browseQuery, publicFilter, visibility, card } from "../listing/marketplace.query.js";
import { publicListing } from "../listing/marketplace.controller.js";

const replies = new Map([
  ["buy", ["Check the condition and seller reviews, choose Buy now, confirm your delivery details and continue to SSLCommerz.",
    "পণ্যের অবস্থা ও রিভিউ দেখে Buy now চাপুন। ডেলিভারির তথ্য দিয়ে SSLCommerz-এ যান।"]],
  ["sell", ["Apply through Become a Seller. After admin approval, submit a listing with photos, price, condition and location. Listings also need approval.",
    "Become a Seller থেকে আবেদন করুন। অনুমোদনের পর ছবি, দাম, অবস্থা ও স্থান দিয়ে পণ্য জমা দিন। পণ্যটিও অনুমোদনের পর প্রকাশিত হবে।"]],
  ["payments", ["Pay through SSLCommerz and wait for a verified receipt. Sandbox payments are tests. Automatic refund transfers are unavailable.",
    "SSLCommerz দিয়ে পেমেন্ট করে যাচাইকৃত রসিদের জন্য অপেক্ষা করুন। স্যান্ডবক্সে আসল টাকা কাটা হয় না। স্বয়ংক্রিয় রিফান্ড চালু নেই।"]],
  ["reviews", ["Open a paid, delivered purchase in My Orders or My Purchases. You can submit one comment and a 1–5 star rating per order.",
    "পেমেন্ট ও ডেলিভারি সম্পন্ন হলে My Orders বা My Purchases থেকে প্রতি অর্ডারে একবার মন্তব্য ও ১–৫ স্টার দিতে পারবেন।"]],
  ["conditions", ["New means unused. Like new means little visible wear. Used may show wear. Refurbished means restored or repaired. Check the seller’s description and photos.",
    "New মানে অব্যবহৃত, Like new প্রায় নতুন, Used ব্যবহৃত আর Refurbished মেরামত করা। ছবি ও বিবরণ মিলিয়ে দেখুন।"]],
  ["pricing", ["Compare BDT prices for the same model, condition and accessories. Tell me your budget and product to find matches.",
    "একই মডেল, অবস্থা ও আনুষঙ্গিক জিনিসের ভিত্তিতে দাম তুলনা করুন। পণ্য ও বাজেট বলুন।"]],
  ["help", ["Tell me a product, budget and city, or ask about buying, selling, payments or reviews.",
    "পণ্য, বাজেট ও শহর বলুন অথবা কেনাবেচা, পেমেন্ট বা রিভিউ নিয়ে প্রশ্ন করুন।"]],
]);

export function assistantRoutes(db, classify = interpret) {
  const router = Router();
  const requests = new Map();
  let minute;
  router.post("/", async (req, res) => {
    const { message, history = [] } = req.body ?? {};
    if (!Array.isArray(history) || history.length > 4 || [...history, message].some(
      value => typeof value !== "string" || !value.trim() || value.length > 500)) {
      return res.status(400).json({ message: "Send a message and up to four previous questions, each 1–500 characters." });
    }
    const now = Math.floor(Date.now() / 60000);
    if (minute !== now) {
      minute = now;
      requests.clear();
    }
    const count = requests.get(req.ip) ?? 0;
    if (count >= 10) return res.status(429).json({ message: "Please try again in a minute." });
    requests.set(req.ip, count + 1);

    const rows = await db.collection("categories").find({ isActive: true }, { projection: { name: 1 } })
      .limit(100).toArray();
    const categories = rows.map(row => row.name);
    let plan;
    try {
      plan = await classify([...history, message.trim()], categories);
      if (!plan || typeof plan.intent !== "string") throw new Error();
    } catch {
      return res.status(503).json({ message: "Assistant unavailable. Please use marketplace search.", href: "/listings" });
    }
    const bn = plan.language === "bn";
    const answer = (reply, items = []) => res.json({ reply, items });
    if (plan.intent === "categories" && categories.length) return answer(categories.join(", "));
    if (plan.intent !== "search") return answer((replies.get(plan.intent) ?? replies.get("help"))[Number(bn)]);

    const filters = {};
    for (const field of ["category", "search", "location", "minPrice", "maxPrice", "condition", "sort"]) {
      const value = plan[field];
      if (typeof value === "number" || (typeof value === "string" && value.trim())) filters[field] = String(value);
    }
    const query = browseQuery(filters, 4);
    if (!query) return answer(replies.get("help")[Number(bn)]);
    const matches = await db.collection("listings").aggregate([
      { $match: { ...publicFilter, ...query.filter } }, { $sort: query.sort },
      card, ...visibility(query.categoryName), { $limit: 4 },
    ]).toArray();
    if (!matches.length) return answer(bn ? "মিল পাওয়া যায়নি। বাজেট বা এলাকা বদলাবেন?" :
      "No matching listings. Would you like to change the budget or location?");
    return answer(bn ? "এই পণ্যগুলো আপনার চাহিদার সঙ্গে মেলে।" : "These listings match your request.",
      matches.map(row => ({ ...publicListing(row), href: "/listings/details?id=" + row._id })));
  });
  return router;
}
