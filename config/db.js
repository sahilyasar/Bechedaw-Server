import { MongoClient } from "mongodb";

export async function connectDB() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  return client.db("BecheDaw");
}
