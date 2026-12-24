import Notification from "../models/Notification";
import Customer from "../models/Customer";
import Delivery from "../models/Delivery";
import Seller from "../models/Seller";

export type PanelRecipient = "Customer" | "Delivery" | "Seller";

// Notifications older than this are no longer shown in the user panels
export const NOTIFICATION_VISIBLE_DAYS = 30;
const MAX_NOTIFICATIONS = 50;

const isBroadcast = (notification: any) => !notification.recipientId;

const getAccountCreatedAt = async (
  recipientType: PanelRecipient,
  userId?: string
): Promise<Date | undefined> => {
  if (!userId) return undefined;
  const model: any = { Customer, Delivery, Seller }[recipientType];
  const account = await model.findById(userId).select("createdAt").lean();
  return account?.createdAt;
};

/**
 * Recent notifications for one user. Leaves out old and expired ones, and
 * broadcasts that were sent before the user's account was created.
 * Nothing is deleted; the admin panel still lists everything.
 */
export const getRecentNotifications = async (
  recipientType: PanelRecipient,
  userId: string
) => {
  const now = new Date();
  const visibleFrom = new Date(
    now.getTime() - NOTIFICATION_VISIBLE_DAYS * 24 * 60 * 60 * 1000
  );
  const accountCreatedAt = await getAccountCreatedAt(recipientType, userId);
  const broadcastsFrom =
    accountCreatedAt && accountCreatedAt > visibleFrom
      ? accountCreatedAt
      : visibleFrom;

  const notifications: any[] = await Notification.find({
    recipientType: { $in: [recipientType, "All"] },
    $and: [
      {
        $or: [
          { recipientId: userId, createdAt: { $gte: visibleFrom } },
          { recipientId: null, createdAt: { $gte: broadcastsFrom } }, // Broadcasts
        ],
      },
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(MAX_NOTIFICATIONS)
    .lean();

  // A broadcast counts as read only if this user has read it
  const broadcastIds = notifications.filter(isBroadcast).map((n) => n._id);
  const readBroadcasts = broadcastIds.length
    ? await Notification.find({ _id: { $in: broadcastIds }, readBy: userId })
        .select("_id")
        .lean()
    : [];
  const readIds = new Set(readBroadcasts.map((n: any) => String(n._id)));

  return notifications.map((n) =>
    isBroadcast(n) ? { ...n, isRead: readIds.has(String(n._id)) } : n
  );
};

/**
 * Mark notifications as read for one user only. Without ids, marks all of the
 * user's notifications. Returns how many were changed.
 */
export const markNotificationsRead = async (
  recipientType: PanelRecipient,
  userId: string,
  notificationIds?: string[]
): Promise<number> => {
  const filter: any = { recipientType: { $in: [recipientType, "All"] } };
  if (notificationIds?.length) filter._id = { $in: notificationIds };

  const [personal, broadcasts] = await Promise.all([
    Notification.updateMany(
      { ...filter, recipientId: userId, isRead: false },
      { isRead: true, readAt: new Date() }
    ),
    Notification.updateMany(
      { ...filter, recipientId: null, readBy: { $ne: userId } },
      { $addToSet: { readBy: userId } }
    ),
  ]);
  return personal.modifiedCount + broadcasts.modifiedCount;
};

/**
 * Mark one notification as read for one user. Returns null when it does not
 * exist or belongs to someone else.
 */
export const markNotificationRead = async (
  recipientType: PanelRecipient,
  userId: string,
  notificationId: string
) => {
  const notification: any = await Notification.findOne({
    _id: notificationId,
    recipientType: { $in: [recipientType, "All"] },
    recipientId: { $in: [userId, null] },
  }).lean();
  if (!notification) return null;

  await markNotificationsRead(recipientType, userId, [notificationId]);
  return { ...notification, isRead: true };
};
