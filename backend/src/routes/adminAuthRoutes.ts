import { Router } from "express";
import * as adminAuthController from "../modules/admin/controllers/adminAuthController";
import { adminLoginRateLimiter } from "../middleware/rateLimiter";

const router = Router();

// Email and password is the only way into the admin panel. New admins are created
// by a signed-in admin, on the System User page.
router.post("/login", adminLoginRateLimiter, adminAuthController.loginWithEmail);

export default router;
