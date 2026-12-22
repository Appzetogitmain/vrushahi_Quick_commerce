import { Router } from "express";
import {
  getOrders,
  getOrderById,
  updateOrderStatus,
  getPendingOrderAlerts,
} from "../modules/seller/controllers/orderController";
import { authenticate, requireUserType } from "../middleware/auth";

const router = Router();

// All routes require authentication and seller user type
router.use(authenticate);
router.use(requireUserType("Seller"));

// Get seller's orders with filters
router.get("/", getOrders);

// New orders still waiting for accept/reject (must be before "/:id")
router.get("/pending-alerts", getPendingOrderAlerts);

// Get order by ID
router.get("/:id", getOrderById);

// Update order status
router.patch("/:id/status", updateOrderStatus);

export default router;
