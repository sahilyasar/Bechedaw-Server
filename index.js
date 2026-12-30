import express from "express";
import { MongoClient } from "mongodb";
import cors from "cors";
import 'dotenv/config'
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
app.use(cors());
app.use(express.json());
const port = 8000;
const client = new MongoClient(process.env.MONGODB_URI);


const verifyApi = (req, res, next) => {
  const authHeader = req.headers.authorization;
  console.log(authHeader);

  if (authHeader !== "user logged in") {
    return res.status(401).send({ msg: "Unauthorized!" });
  }

  console.log("I am");
  next();
};
export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}


// localhost:8000
app.get("/", async (req, res) => {
  res.send("Bechedaw server is running");
});

app.listen(port, () => {
  console.log(`Server is running on PORT: ${port}`);
});