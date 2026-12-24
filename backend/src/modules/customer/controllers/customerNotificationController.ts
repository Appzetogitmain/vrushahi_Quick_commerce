import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import * as notificationReader from "../../../services/recentNotificationService";

/**
 * Get Notifications
 * Fetches notifications for the logged-in customer
 */
export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
    const customerId = req.user!.userId;

    const notifications = await notificationReader.getRecentNotifications("Customer", customerId);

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
    const customerId = req.user!.userId;

    const notification = await notificationReader.markNotificationRead("Customer", customerId, id);

    if (!notification) {
        return res.status(404).json({
            success: false,
            message: "Notification not found or access denied"
        });
    }

    return res.status(200).json({
        success: true,
        message: "Notification marked as read",
        data: notification
    });
});

/**
 * Mark Multiple Notifications as Read
 */
export const markMultipleAsRead = asyncHandler(async (req: Request, res: Response) => {
    const customerId = req.user!.userId;
    const { notificationIds } = req.body;

    const ids = Array.isArray(notificationIds) ? notificationIds : undefined;
    const modified = await notificationReader.markNotificationsRead("Customer", customerId, ids);

    res.status(200).json({
        success: true,
        message: `${modified} notifications marked as read`,
        modified: modified
    });
});
