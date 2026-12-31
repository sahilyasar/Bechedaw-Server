import { MongoClient } from "mongodb";

export async function connectDB() {
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    const db = client.db("BecheDaw");
    await ensureIndexes(db);
    return db;
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function ensureIndexes(db) {
  const payments = db.collection("payments");
  await payments.createIndex({ transactionId: 1 }, { unique: true });
  await payments.createIndex({ listingId: 1 }, {
    unique: true, partialFilterExpression: { reserved: true },
  });
  await payments.createIndex({ buyerId: 1, createdAt: -1 });
  await db.collection("orders").createIndex({ transactionId: 1 }, {
    unique: true, partialFilterExpression: { transactionId: { $type: "string" } },
  });
  await db.collection("categories").createIndex({ name: 1 }, {
    unique: true, collation: { locale: "en", strength: 2 },
  });
  await db.collection("listings").createIndex({ categoryId: 1 });
  await db.collection("listings").createIndex({ sellerId: 1, createdAt: -1 });
  await db.collection("listings").createIndex({ status: 1, deletedAt: 1, createdAt: -1, _id: -1 });
  await db.collection("orders").createIndex({ listingId: 1, status: 1 });
  await db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 });
  await db.collection("orders").createIndex({ sellerId: 1, createdAt: -1 });
  await db.collection("reviews").createIndex({ orderId: 1 }, { unique: true });
  await db.collection("reviews").createIndex({ sellerId: 1, deletedAt: 1 });
  await db.collection("reviews").createIndex({ reviewerId: 1, createdAt: -1 });
  const applications = db.collection("sellerApplications");
  await applications.createIndex({ userId: 1 }, {
    unique: true, partialFilterExpression: { status: "pending" },
  });
  await applications.createIndex({ userId: 1, createdAt: -1 });
}
