import { MongoClient } from "mongodb";

export async function connectDB() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db("BecheDaw");
  await db.collection("categories").createIndex({ name: 1 }, {
    unique: true, collation: { locale: "en", strength: 2 },
  });
  await db.collection("listings").createIndex({ categoryId: 1 });
  return db;
}
