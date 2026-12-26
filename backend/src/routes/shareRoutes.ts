import { Router } from "express";
import {
  getProductPreview,
  getProductPreviewImage,
} from "../modules/customer/controllers/shareController";

const router = Router();

// Public: read by apps that build link previews
router.get("/product/:id", getProductPreview);
router.get("/product/:id/image.jpg", getProductPreviewImage);

export default router;
