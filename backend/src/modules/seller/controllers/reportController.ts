// @ts-nocheck
import { Request, Response } from "express";
import OrderItem from "../../../models/OrderItem";
import { asyncHandler } from "../../../utils/asyncHandler";

/**
 * Turn a stored OrderItem.variation into a short, human-readable label.
 * The field often holds the raw variation sub-document _id, so look it up on the
 * product first; only fall back to a shortened id when nothing can be resolved.
 */
const isObjectIdLike = (val: string) => /^[a-f\d]{24}$/i.test(val);

const resolveVariantLabel = (item: any): string => {
    const raw = item.variation && item.variation !== "undefined" ? String(item.variation) : "";
    const product = item.product as any;
    const variations = product && Array.isArray(product.variations) ? product.variations : [];

    const labelOf = (v: any) => v && (v.value || v.title || v.pack || v.name);

    if (raw) {
        const byId = variations.find((v: any) => v?._id?.toString() === raw);
        if (labelOf(byId)) return labelOf(byId);

        const byValue = variations.find(
            (v: any) => v?.value === raw || v?.title === raw || v?.name === raw || v?.pack === raw
        );
        if (labelOf(byValue)) return labelOf(byValue);

        // Not resolvable: show a readable name rather than a 24-char id.
        if (!isObjectIdLike(raw)) return raw;
    }

    const byPrice = variations.find(
        (v: any) => v?.price === item.unitPrice || v?.discPrice === item.unitPrice
    );
    if (labelOf(byPrice)) return labelOf(byPrice);

    if (variations.length === 1 && labelOf(variations[0])) return labelOf(variations[0]);

    if (product && (product.pack || product.weight || product.size)) {
        return product.pack || product.weight || product.size;
    }

    // Last resort: a short id stub instead of the full ObjectId.
    return raw ? raw.slice(-6).toUpperCase() : "Standard";
};

/**
 * Get seller's sales report with filters, sorting, and pagination
 */
export const getSalesReport = asyncHandler(
    async (req: Request, res: Response) => {
        const sellerId = (req as any).user.userId;
        const {
            fromDate,
            toDate,
            search,
            page = "1",
            limit = "10",
            sortBy = "createdAt",
            sortOrder = "desc",
        } = req.query;

        // Build query - filter by authenticated seller
        const query: any = { seller: sellerId };

        // Date range filter
        if (fromDate || toDate) {
            query.createdAt = {};
            if (fromDate) {
                query.createdAt.$gte = new Date(fromDate as string);
            }
            if (toDate) {
                // Set to end of day
                const endDay = new Date(toDate as string);
                endDay.setHours(23, 59, 59, 999);
                query.createdAt.$lte = endDay;
            }
        }

        // Search filter (on product name)
        if (search) {
            query.productName = { $regex: search, $options: "i" };
        }

        // Pagination
        const pageNum = parseInt(page as string);
        const limitNum = parseInt(limit as string);
        const skip = (pageNum - 1) * limitNum;

        // Sort
        const sort: any = {};
        sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;

        // Get order items with populated order info
        const orderItems = await OrderItem.find(query)
            .populate({
                path: "order",
                select: "orderNumber createdAt"
            })
            .populate({
                path: "product",
                select: "variations pack weight size"
            })
            .sort(sort)
            .skip(skip)
            .limit(limitNum);

        // Get total count for pagination
        const total = await OrderItem.countDocuments(query);

        // Format response for frontend
        const reports = orderItems.map(item => ({
            orderId: (item.order as any)?.orderNumber || "N/A",
            orderItemId: item._id.toString().slice(-6).toUpperCase(), // SR No / Item ID shortcut
            product: item.productName,
            variant: resolveVariantLabel(item),
            total: item.total,
            date: item.createdAt.toISOString().replace("T", " ").split(".")[0], // YYYY-MM-DD HH:mm:ss
        }));

        return res.status(200).json({
            success: true,
            message: "Sales report fetched successfully",
            data: reports,
            pagination: {
                page: pageNum,
                limit: limitNum,
                total,
                pages: Math.ceil(total / limitNum),
            },
        });
    }
);
