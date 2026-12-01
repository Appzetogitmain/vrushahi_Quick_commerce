import { Router } from "express";
import {
  createSellerCategory,
  createSellerSubcategory,
} from "../modules/seller/controllers/categoryController";
import { authenticate, requireUserType } from "../middleware/auth";

const router = Router();

router.use(authenticate);
router.use(requireUserType("Seller"));

// Seller creates a new category under an existing header category
router.post("/categories", createSellerCategory);

// Seller creates a new sub-category under an existing category
router.post("/subcategories", createSellerSubcategory);

export default router;
