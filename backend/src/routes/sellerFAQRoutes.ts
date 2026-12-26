import { Router } from "express";
import * as faqController from "../modules/admin/controllers/adminFAQController";
import { authenticate, requireUserType } from "../middleware/auth";

const router = Router();

router.use(authenticate);
router.use(requireUserType('Seller'));

router.get("/", faqController.getFAQsFor("Seller"));

export default router;
