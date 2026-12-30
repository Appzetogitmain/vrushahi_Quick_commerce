import dotenv from "dotenv";
// Load environment variables as early as possible
dotenv.config();

console.log('--- SERVER STARTING ---');
console.log('RAZORPAY_KEY_ID exists:', !!process.env.RAZORPAY_KEY_ID);

import express, { Application, Request, Response } from "express";
import { createServer } from "http";
import path from "path";
import cors from "cors";
import connectDB from "./config/db";
import routes from "./routes";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { ensureDefaultAdmin } from "./utils/ensureDefaultAdmin";
import { seedHeaderCategories } from "./utils/seedHeaderCategories";
import { initializeSocket } from "./socket/socketService";
import { startEarningsReleaseWorker } from "./services/earningsReleaseService";
import { ensureUploadDirs } from "./config/uploadPaths";
import cron from "node-cron";
import { processExpiredRiderOffers } from "./services/orderNotificationService";
import { processExpiredReturnOffers } from "./services/returnNotificationService";
import { checkAndExpireSubscriptions } from "./services/subscriptionService";
import { cancelUnpaidOnlineOrders } from "./services/unpaidOrderCleanupService";
import { checkOpenPayoutQrs } from "./services/riderPayoutQrService";
import { checkOpenOrderQrs } from "./services/paymentService";

const app: Application = express();
const httpServer = createServer(app);

// Simple CORS configuration - Standard and reliable
const allowedOrigins = [
  "https://www.vrushahi.com",
  "https://vrushahi.com",
  "https://vrushahi-frontend.onrender.com",
  "https://www.kosil.com",
  "https://kosil.com",
  "https://kosil-frontend.onrender.com",
  "https://kosil.biz",
  "https://kosil.biz/",
  "https://vrumarket.com",
  "https://www.vrumarket.com",
  // Add more origins from environment variable if needed
  ...(process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.split(",").map((url) => url.trim())
    : []),
];

const corsOptions = {
  origin: (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void
  ) => {
    // Allow requests with no origin (mobile apps, Postman, etc.)
    if (!origin) {
      return callback(null, true);
    }

    // In development, allow localhost
    if (process.env.NODE_ENV !== "production") {
      if (
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:")
      ) {
        return callback(null, true);
      }
    }

    // Normalize origin (remove trailing slash)
    const normalizedOrigin = origin.replace(/\/$/, "");

    // Check if origin is in allowed list (exact match or normalized)
    const isAllowed = allowedOrigins.some((allowed) => {
      const normalizedAllowed = allowed.replace(/\/$/, "");
      return (
        origin === allowed ||
        normalizedOrigin === normalizedAllowed ||
        origin === normalizedAllowed ||
        normalizedOrigin === allowed
      );
    });

    if (isAllowed) {
      return callback(null, true);
    }

    // Reject if not allowed - return false instead of error for better handling
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
  ],
  exposedHeaders: ["Content-Length", "Content-Type"],
  maxAge: 86400,
};

// Apply CORS middleware - This handles everything including preflight
app.use(cors(corsOptions));

// Keep the raw body so Razorpay webhook signatures can be verified exactly
app.use(express.json({
  verify: (req: any, _res, buf) => {
    req.rawBody = buf.toString("utf8");
  },
}));
app.use(express.urlencoded({ extended: true }));

// ─── Serve uploaded files as static assets ────────────────────────────────────
// Files stored in uploads/ are accessible at /uploads/<folder>/<filename>
// Cache-Control is set so browsers and CDN cache images aggressively
app.use(
  "/uploads",
  express.static(path.join(process.cwd(), "uploads"), {
    maxAge: "1y",          // 1 year browser cache
    etag: true,
    lastModified: true,
    setHeaders(res) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    },
  })
);

// Initialize Socket.io
const io = initializeSocket(httpServer);
app.set("io", io);

// Routes
app.get("/", (_req: Request, res: Response) => {
  res.json({
    message: "vrushahi API Server is running!",
    version: "1.0.0",
    socketIO: "Listening for WebSocket connections",
  });
});

// Debug middleware - log all incoming requests
app.use((req: Request, _res: Response, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// API Routes
app.use("/api/v1", routes);

// Error handling middleware (must be last)
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

async function startServer() {
  // Ensure all upload directories exist before accepting requests
  ensureUploadDirs();

  // Connect DB then ensure default admin exists
  await connectDB();
  await ensureDefaultAdmin();
  await seedHeaderCategories();

  // Start background earnings release scheduler
  startEarningsReleaseWorker();

  // Start background subscription expiry scheduler (runs every day at midnight)
  cron.schedule("0 0 * * *", () => {
    checkAndExpireSubscriptions(io);
  });

  // Every 10 minutes: cancel online orders left unpaid for 30+ min and release their stock
  cron.schedule("*/10 * * * *", () => {
    cancelUnpaidOnlineOrders().catch((err) => console.error("[UnpaidCleanup] Job error:", err));
  });

  // Every 15 seconds: extend the rider search, or alert admins, for orders no rider took in time
  cron.schedule("*/15 * * * * *", () => {
    processExpiredRiderOffers(io).catch((err) => console.error("[RiderOffers] Job error:", err));
  });

  // Every 30 seconds: alert admins about return pickups no rider accepted in time
  cron.schedule("*/30 * * * * *", () => {
    processExpiredReturnOffers().catch((err) => console.error("[ReturnOffers] Job error:", err));
  });

  // Every 30 seconds: settle rider payout QRs that were paid, even if no webhook arrived
  cron.schedule("*/30 * * * * *", () => {
    checkOpenPayoutQrs(io).catch((err) => console.error("[PayoutQR] Job error:", err));
  });

  // Every 30 seconds: same for the QRs riders show to customers
  cron.schedule("*/30 * * * * *", () => {
    checkOpenOrderQrs(io).catch((err) => console.error("[QR] Job error:", err));
  });

  httpServer.listen(PORT, () => {
    console.log("\n\x1b[32m✓\x1b[0m \x1b[1mvrushahi Server Started\x1b[0m");
    console.log(`   \x1b[36mPort:\x1b[0m http://localhost:${PORT}`);
    console.log(
      `   \x1b[36mEnvironment:\x1b[0m ${process.env.NODE_ENV || "development"}`
    );
    console.log(`   \x1b[36mSocket.IO:\x1b[0m ✓ Ready for connections\n`);
  });
}

startServer().catch((err) => {
  console.error("\n\x1b[31m✗ Failed to start server\x1b[0m");
  console.error(err);
  process.exit(1);
});
