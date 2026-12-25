// @ts-nocheck
import { getOrderItemVariationName } from "./productStockService";
import { Server as SocketIOServer } from 'socket.io';
import Return from '../models/Return';
import Order from '../models/Order';
import AppSettings from '../models/AppSettings';
import Delivery from '../models/Delivery';
import mongoose from 'mongoose';
import { findDeliveryBoysNearLocation } from './orderNotificationService';
import { sendPushNotification } from './firebaseAdmin';
import { sendNotification, sendBroadcastNotification } from './notificationService';
import { getOrderPickupPoint, isValidCoords } from './pickupLocationService';
import { getOrderNumber } from '../utils/orderNumber';

const OFFER_WINDOW_MS = 10 * 60 * 1000;
const SEARCH_RADIUS_KM = 10;

const NO_RIDER_TEXT = {
    no_location: 'Neither the customer nor the store has a map location.',
    none_nearby: `No online rider is within ${SEARCH_RADIUS_KM} km.`,
    all_busy: 'All nearby riders are busy.',
    not_reachable: 'No nearby rider could be reached.',
    all_declined: 'Every rider who was asked declined.',
    not_accepted: 'No rider accepted it in time.',
};

export interface ReturnNotificationState {
    returnId: string;
    notifiedDeliveryBoys: Set<string>;
    rejectedDeliveryBoys: Set<string>;
    acceptedBy: string | null;
}

export const returnNotificationStates = new Map<string, ReturnNotificationState>();

/**
 * Mark a pickup nobody took as Unassigned and tell every admin. Does nothing if a
 * rider has it by now, or if it was marked already.
 */
async function markReturnUnassigned(returnId: string, reason: keyof typeof NO_RIDER_TEXT): Promise<boolean> {
    try {
        const returnRequest: any = await Return.findOneAndUpdate(
            { _id: returnId, status: 'Approved', deliveryBoy: null, pickupStatus: 'Pending' },
            { $set: { pickupStatus: 'Unassigned', noRiderReason: NO_RIDER_TEXT[reason] } },
            { new: true }
        ).populate('order', 'orderNumber').lean();
        if (!returnRequest) return false;

        await sendBroadcastNotification(
            'Admin',
            'Rider needed for a return pickup',
            `Order #${getOrderNumber(returnRequest.order)}: ${NO_RIDER_TEXT[reason]} Assign a rider or send the request again.`,
            { type: 'Warning', link: '/admin/return', actionLabel: 'Assign rider', priority: 'Urgent' }
        );
        return true;
    } catch (error) {
        console.error(`Error alerting admins about return pickup ${returnId}:`, error);
        return false;
    }
}

/**
 * Alert admins about pickups no rider accepted in time. Run on a timer, so it also
 * covers offers sent before a server restart.
 */
export async function processExpiredReturnOffers(): Promise<void> {
    const expired = await Return.find({
        status: 'Approved',
        deliveryBoy: null,
        pickupStatus: 'Pending',
        pickupOfferedAt: { $lte: new Date(Date.now() - OFFER_WINDOW_MS) },
    }).select('_id').lean();
    for (const { _id } of expired) {
        await markReturnUnassigned(String(_id), 'not_accepted');
        returnNotificationStates.delete(String(_id));
    }
}

/**
 * After an admin gave a pickup to a rider, or took it away to offer it again: close
 * the open offer and tell the riders. Never throws.
 */
export async function notifyReturnRiderChange(
    io: SocketIOServer | undefined,
    returnRequest: any,
    previousRiderId?: string
): Promise<void> {
    try {
        const returnId = String(returnRequest._id);
        const riderId = returnRequest.deliveryBoy ? String(returnRequest.deliveryBoy) : '';
        const orderNumber = getOrderNumber(
            await Order.findById(returnRequest.order).select('orderNumber').lean() || returnRequest.order
        );

        if (riderId) {
            const asked = returnNotificationStates.get(returnId)?.notifiedDeliveryBoys || [];
            for (const id of new Set([...asked, riderId])) {
                io?.to(`delivery-${id}`).emit('return-pickup-accepted', { returnId, acceptedBy: riderId });
            }
            returnNotificationStates.delete(returnId);
        }

        const messages = [];
        if (riderId && riderId !== previousRiderId) {
            messages.push(sendNotification(
                'Delivery',
                riderId,
                'Return pickup assigned by platform',
                `Return pickup for order #${orderNumber} has been assigned to you by the platform.`,
                { type: 'Order', link: `/delivery/orders/return-pickup/${returnId}`, priority: 'High' }
            ));
        }
        if (previousRiderId && previousRiderId !== riderId) {
            messages.push(sendNotification(
                'Delivery',
                previousRiderId,
                'Return pickup removed',
                `Return pickup for order #${orderNumber} is no longer assigned to you.`,
                { type: 'Warning', link: '/delivery/orders/return', priority: 'High' }
            ));
        }
        for (const result of await Promise.allSettled(messages)) {
            if (result.status === 'rejected') console.error('Error notifying rider about return pickup:', result.reason);
        }
    } catch (error) {
        console.error('Error in notifyReturnRiderChange:', error);
    }
}

/**
 * Broadcast return pickup request to nearby delivery boys
 */
export async function notifyDeliveryBoysOfReturnPickup(
    io: SocketIOServer,
    returnRequest: any
): Promise<void> {
    try {
        console.log(`🔔 PREPARING RETURN PICKUP NOTIFICATION for Return: ${returnRequest._id}`);

        const returnId = String(returnRequest._id);
        // Start of the offer. No match means a rider already has it.
        const populatedReturn: any = await Return.findOneAndUpdate(
            { _id: returnId, status: 'Approved', deliveryBoy: null },
            { $set: { pickupStatus: 'Pending', pickupOfferedAt: new Date() }, $unset: { noRiderReason: 1 } },
            { new: true }
        )
            .populate('order', 'orderNumber customerName customerPhone deliveryAddress pickupLocations')
            .populate('orderItem', 'productName variation quantity price seller')
            .populate('customer', 'name phone email')
            .lean();
        if (!populatedReturn) return;

        const order = populatedReturn.order;
        const item = populatedReturn.orderItem;

        if (!order || !order.deliveryAddress) {
            console.error('❌ Cannot broadcast return pickup: Order or delivery address missing');
            await markReturnUnassigned(returnId, 'no_location');
            return;
        }

        // Search around the customer, or the store when the address has no map location
        let lat = parseFloat(order.deliveryAddress.latitude);
        let lng = parseFloat(order.deliveryAddress.longitude);
        if (!isValidCoords(lat, lng)) {
            const store = await getOrderPickupPoint(order, item?.seller);
            if (!store) {
                await markReturnUnassigned(returnId, 'no_location');
                return;
            }
            lat = store.latitude;
            lng = store.longitude;
        }

        const nearbyDeliveryBoys = await findDeliveryBoysNearLocation(lat, lng, SEARCH_RADIUS_KM);

        if (nearbyDeliveryBoys.length === 0) {
            await markReturnUnassigned(returnId, 'none_nearby');
            return;
        }

        let nearbyBoyIds = nearbyDeliveryBoys.map(b => b.deliveryBoyId);

        // Filter out busy delivery boys
        const busyBoys = await Order.find({
            deliveryBoy: { $in: nearbyBoyIds },
            deliveryBoyStatus: { $in: ['Assigned', 'Picked Up', 'In Transit'] },
            status: { $nin: ['Delivered', 'Cancelled', 'Rejected', 'Returned'] }
        }).distinct('deliveryBoy');

        const busyBoysSet = new Set(busyBoys.map(id => id.toString()));
        nearbyBoyIds = nearbyBoyIds.filter(id => !busyBoysSet.has(id.toString()));

        if (nearbyBoyIds.length === 0) {
            await markReturnUnassigned(returnId, 'all_busy');
            return;
        }

        // Get return pickup fee config
        const settings = await AppSettings.getSettings();
        const returnPickupFee = settings.returnPickupFee || 20;

        const returnNotificationData = {
            returnId: populatedReturn._id.toString(),
            orderNumber: order.orderNumber,
            customerName: order.customerName || populatedReturn.customer?.name || "Customer",
            customerPhone: order.customerPhone || populatedReturn.customer?.phone || "",
            deliveryAddress: {
                address: order.deliveryAddress.address,
                city: order.deliveryAddress.city,
                state: order.deliveryAddress.state,
                pincode: order.deliveryAddress.pincode,
            },
            productName: item?.productName || "Product",
            variation: getOrderItemVariationName(item),
            quantity: populatedReturn.quantity || item?.quantity || 1,
            reason: populatedReturn.reason || "Return",
            description: populatedReturn.description || "",
            images: populatedReturn.images || [],
            expectedEarning: returnPickupFee,
            createdAt: populatedReturn.createdAt
        };

        const notifiedIds = new Set<string>();

        const deliveryBoys = await Delivery.find({
            _id: { $in: nearbyBoyIds }
        }).select('_id fcmTokens fcmTokenMobile name');

        const deliveryBoyMap = new Map(deliveryBoys.map(db => [db._id.toString(), db]));

        // Broadcast to individual delivery boy rooms
        for (const id of nearbyBoyIds) {
            const idString = id.toString().trim();
            const roomName = `delivery-${idString}`;
            const room = io.sockets.adapter.rooms.get(roomName);
            const deliveryBoy = deliveryBoyMap.get(idString);

            if (room && room.size > 0) {
                notifiedIds.add(idString);
                io.to(roomName).emit('new-return-pickup', returnNotificationData);
                console.log(`✅ Emitted new-return-pickup to room: ${roomName}`);
            } else {
                console.log(`ℹ️ Room ${roomName} is empty or does not exist. Fallback to FCM for return pickup.`);
                if (deliveryBoy) {
                    const tokens = [
                        ...(deliveryBoy.fcmTokenMobile || []),
                        ...(deliveryBoy.fcmTokens || [])
                    ];

                    if (tokens.length > 0) {
                        notifiedIds.add(idString);
                        sendPushNotification(tokens, {
                            title: 'Return Pickup Available! 🔄',
                            body: `Return pickup for order #${order.orderNumber} is available. Earn ₹${returnPickupFee}.`,
                            data: {
                                type: 'new_return_pickup',
                                returnId: populatedReturn._id.toString(),
                                orderNumber: order.orderNumber,
                                expectedEarning: returnPickupFee.toString(),
                                click_action: 'FLUTTER_NOTIFICATION_CLICK'
                            }
                        }).catch(err => console.error(`Failed to send FCM to delivery boy ${idString}:`, err));
                        
                        console.log(`📱 Sent FCM fallback for return pickup to delivery boy: ${deliveryBoy?.name || idString}`);
                    }
                }
            }
        }

        if (notifiedIds.size === 0) {
            await markReturnUnassigned(returnId, 'not_reachable');
            return;
        }

        returnNotificationStates.set(returnId, {
            returnId,
            notifiedDeliveryBoys: notifiedIds,
            rejectedDeliveryBoys: new Set(),
            acceptedBy: null
        });

        console.log(`📢 Broadcasted return pickup ${populatedReturn._id} to ${notifiedIds.size} riders`);
    } catch (error) {
        console.error('Error in notifyDeliveryBoysOfReturnPickup:', error);
    }
}

/**
 * Handle acceptance of return pickup
 */
export async function handleReturnPickupAcceptance(
    io: SocketIOServer,
    returnId: string,
    deliveryBoyId: string
): Promise<{ success: boolean; message: string }> {
    try {
        const state = returnNotificationStates.get(returnId);
        const normalizedDeliveryBoyId = String(deliveryBoyId).trim();

        if (state) {
            if (state.acceptedBy) {
                return { success: false, message: 'Return pickup already accepted by another rider' };
            }
            if (!state.notifiedDeliveryBoys.has(normalizedDeliveryBoyId)) {
                return { success: false, message: 'You were not notified about this return pickup' };
            }
            if (state.rejectedDeliveryBoys.has(normalizedDeliveryBoyId)) {
                return { success: false, message: 'You already rejected this return pickup' };
            }
            state.acceptedBy = normalizedDeliveryBoyId;
        }

        const returnReq = await Return.findById(returnId);
        if (!returnReq) {
            return { success: false, message: 'Return request not found' };
        }

        if (returnReq.deliveryBoy) {
            return { success: false, message: 'Return pickup already assigned' };
        }

        returnReq.deliveryBoy = new mongoose.Types.ObjectId(normalizedDeliveryBoyId);
        returnReq.pickupStatus = 'Assigned';
        returnReq.assignedAt = new Date();
        await returnReq.save();

        if (state) {
            for (const notifiedId of state.notifiedDeliveryBoys) {
                io.to(`delivery-${notifiedId}`).emit('return-pickup-accepted', {
                    returnId,
                    acceptedBy: normalizedDeliveryBoyId
                });
            }
            returnNotificationStates.delete(returnId);
        } else {
            io.to(`delivery-${normalizedDeliveryBoyId}`).emit('return-pickup-accepted', {
                returnId,
                acceptedBy: normalizedDeliveryBoyId
            });
        }

        console.log(`✅ Return pickup ${returnId} accepted by rider ${normalizedDeliveryBoyId}`);
        return { success: true, message: 'Return pickup accepted successfully' };
    } catch (error) {
        console.error('Error handling return pickup acceptance:', error);
        return { success: false, message: 'Error accepting return pickup' };
    }
}

/**
 * Handle rejection of return pickup
 */
export async function handleReturnPickupRejection(
    _io: SocketIOServer,
    returnId: string,
    deliveryBoyId: string
): Promise<{ success: boolean; message: string; allRejected: boolean }> {
    try {
        const state = returnNotificationStates.get(returnId);
        if (!state) {
            return { success: false, message: 'Return pickup notification not found', allRejected: false };
        }

        if (state.acceptedBy) {
            return { success: false, message: 'Already accepted', allRejected: false };
        }

        const normalizedDeliveryBoyId = String(deliveryBoyId).trim();
        state.rejectedDeliveryBoys.add(normalizedDeliveryBoyId);

        const allRejected = state.rejectedDeliveryBoys.size === state.notifiedDeliveryBoys.size;
        if (allRejected) {
            returnNotificationStates.delete(returnId);
            console.log(`🚫 All riders rejected return pickup ${returnId}`);
            await markReturnUnassigned(returnId, 'all_declined');
        }

        return { success: true, message: 'Return pickup rejected', allRejected };
    } catch (error) {
        console.error('Error handling return pickup rejection:', error);
        return { success: false, message: 'Error rejecting return pickup', allRejected: false };
    }
}
