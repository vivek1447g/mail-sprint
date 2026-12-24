import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { connectDB } from "./config/db.js";
import authRouter from "./routes/auth.js";
import templatesRouter from "./routes/templates.js";
import contactsRouter from "./routes/contacts.js";
import campaignsRouter from "./routes/campaigns.js";
import settingsRouter from "./routes/settings.js";
import resumesRouter from "./routes/resumes.js";
import aiRouter from "./routes/ai.js";
import { requireAuth, settingsAuthGate } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { isAllowedOrigin, securityHeaders } from "./middleware/security.js";
import { startHealthCron } from "./services/healthCron.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeaders);

  const allowedOrigins = [
    process.env.CLIENT_ORIGIN || "http://localhost:5173",
    process.env.RENDER_EXTERNAL_URL || "",
  ]
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const isProduction = process.env.NODE_ENV === "production";

  app.use(
    cors({
      origin(origin, callback) {
        if (isAllowedOrigin(origin, allowedOrigins, isProduction)) {
          return callback(null, true);
        }
        const err = new Error("Not allowed by CORS");
        err.status = 403;
        return callback(err);
      },
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    }),
  );

  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      dbState:
        mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/templates", requireAuth, templatesRouter);
  app.use("/api/contacts", requireAuth, contactsRouter);
  app.use("/api/campaigns", requireAuth, campaignsRouter);
  app.use("/api/settings", settingsAuthGate, settingsRouter);
  app.use("/api/resumes", requireAuth, resumesRouter);
  app.use("/api/ai", requireAuth, aiRouter);

  // Serve production frontend build if present
  const distDir = path.resolve(__dirname, "../../frontend/dist");
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^\/(?!api).*/, (req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const PORT = Number(process.env.PORT || 5000);
  const app = createApp();

  connectDB()
    .then(() => {
      app.listen(PORT, "0.0.0.0", () => {
        console.log(`Auto_Mailer API running on http://localhost:${PORT}`);
        startHealthCron(PORT);
      });
    })
    .catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
}
