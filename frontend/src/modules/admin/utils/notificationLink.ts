import type { Notification } from "../../../services/api/admin/adminNotificationService";

/**
 * Admin page a notification should open, or null when it isn't about a
 * specific page. Customer, seller and rider notifications link to pages in
 * their own apps, so those are mapped to the matching admin page.
 */
export function getAdminNotificationPath(
  notification: Pick<Notification, "link" | "type">,
): string | null {
  const link = notification.link?.trim() || "";
  if (/^\/admin(\/|$)/.test(link)) return link;

  const order = link.match(/^\/(?:seller\/|delivery\/)?orders\/([a-f0-9]{24})$/i);
  if (order) return `/admin/orders/${order[1]}`;

  const product = link.match(/^\/products?\/([a-f0-9]{24})$/i);
  if (product) return `/admin/product/edit/${product[1]}`;

  if (notification.type === "Order") return "/admin/orders/all";
  return null;
}
