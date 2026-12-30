import "dotenv/config";
import { createApp } from "./app.js";
import { connectDB } from "./config/db.js";

const port = Number(process.env.PORT || 8000);
try {
  const db = await connectDB();
  const app = createApp(db);
  app.listen(port, (error) => {
    if (error) {
      console.error("Server failed to listen", error.code);
      process.exit(1);
    }
    console.log("Bechedaw server listening on port", port);
  });
} catch (error) {
  console.error("Startup failed. Check MongoDB and auth configuration.", error.name, error.code);
  process.exit(1);
}
