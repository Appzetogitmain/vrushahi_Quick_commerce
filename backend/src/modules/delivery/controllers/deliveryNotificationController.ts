import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import * as notificationReader from "../../../services/recentNotificationService";
// import mongoose from "mongoose";

/**
 * Get Notifications
 * Fetches notifications for the logged-in delivery partner
 */
export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user!.userId;

    const notifications = await notificationReader.getRecentNotifications("Delivery", deliveryId);

    return res.status(200).json({
        success: true,
        data: notifications
    });
});

/**
 * Mark Notification as Read
 */
export const markNotificationRead = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user!.userId;

    const notification = await notificationReader.markNotificationRead("Delivery", deliveryId, id);

    if (!notification) {
        return res.status(404).json({
            success: false,
            message: "Notification not found or access denied"
        });
    }

    return res.status(200).json({
        success: true,
        message: "Notification marked as read"
    });
});
