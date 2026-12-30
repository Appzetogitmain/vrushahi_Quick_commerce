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

/** A pickup riders can still accept */
const OPEN_OFFER = { status: 'Approved', deliveryBoy: null, pickupStatus: 'Pending' };

const populateOffer = (query: any) =>
    query
        .populate('order', 'orderNumber customerName customerPhone deliveryAddress pickupLocations')
        .populate('orderItem', 'productName variation quantity price seller')
        .populate('customer', 'name phone email')
        .lean();

/** What the rider's Accept/Reject popup shows for a return pickup */
function buildReturnOffer(returnRequest: any, returnPickupFee: number) {
    const { order, orderItem: item, customer } = returnRequest;
    return {
        returnId: String(returnRequest._id),
        orderNumber: order.orderNumber,
        customerName: order.customerName || customer?.name || 'Customer',
        customerPhone: order.customerPhone || customer?.phone || '',
        deliveryAddress: {
            address: order.deliveryAddress?.address,
            city: order.deliveryAddress?.city,
            state: order.deliveryAddress?.state,
            pincode: order.deliveryAddress?.pincode,
        },
        productName: item?.productName || 'Product',
        variation: getOrderItemVariationName(item),
        quantity: returnRequest.quantity || item?.quantity || 1,
        reason: returnRequest.reason || 'Return',
        description: returnRequest.description || '',
        images: returnRequest.images || [],
        expectedEarning: returnPickupFee,
        createdAt: returnRequest.createdAt,
        expiresAt: new Date(new Date(returnRequest.pickupOfferedAt).getTime() + OFFER_WINDOW_MS),
    };
}

/**
 * Return pickups this rider was offered and can still accept, so the popup comes back
 * after the app is reopened or refreshed.
 */
export async function getAvailableReturnPickups(riderId: string) {
    if (!(await Delivery.exists({ _id: riderId, isOnline: true, status: 'Active' }))) return [];
    const [returns, settings] = await Promise.all([
        populateOffer(Return.find({
            ...OPEN_OFFER,
            pickupOfferedAt: { $gt: new Date(Date.now() - OFFER_WINDOW_MS) },
            offeredToDeliveryBoys: riderId,
            rejectedByDeliveryBoys: { $ne: riderId },
        }).sort({ pickupOfferedAt: 1 })),
        AppSettings.getSettings(),
    ]);
    return returns
        .filter((r: any) => r.order)
        .map((r: any) => buildReturnOffer(r, settings.returnPickupFee || 20));
}

/**
 * Mark a pickup nobody took as Unassigned and tell every admin. Does nothing if a
 * rider has it by now, or if it was marked already.
 */
async function markReturnUnassigned(returnId: string, reason: keyof typeof NO_RIDER_TEXT): Promise<boolean> {
    try {
        const returnRequest: any = await Return.findOneAndUpdate(
            { _id: returnId, ...OPEN_OFFER },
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
        ...OPEN_OFFER,
        pickupOfferedAt: { $lte: new Date(Date.now() - OFFER_WINDOW_MS) },
    }).select('_id').lean();
    for (const { _id } of expired) {
        await markReturnUnassigned(String(_id), 'not_accepted');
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
            const asked = (returnRequest.offeredToDeliveryBoys || []).map(String);
            for (const id of new Set([...asked, riderId])) {
                io?.to(`delivery-${id}`).emit('return-pickup-accepted', { returnId, acceptedBy: riderId });
            }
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
        const populatedReturn: any = await populateOffer(Return.findOneAndUpdate(
            { _id: returnId, status: 'Approved', deliveryBoy: null },
            {
                $set: { pickupStatus: 'Pending', pickupOfferedAt: new Date() },
                $unset: { noRiderReason: 1, offeredToDeliveryBoys: 1, rejectedByDeliveryBoys: 1 },
            },
            { new: true }
        ));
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

        const offer = buildReturnOffer(populatedReturn, returnPickupFee);

        const deliveryBoys = await Delivery.find({
            _id: { $in: nearbyBoyIds }
        }).select('_id fcmTokens fcmTokenMobile name');

        // Riders with the app open get the popup, the others a push
        const recipients = deliveryBoys
            .map((rider: any) => ({
                id: String(rider._id),
                isConnected: (io.sockets.adapter.rooms.get(`delivery-${rider._id}`)?.size || 0) > 0,
                tokens: [...new Set([...(rider.fcmTokenMobile || []), ...(rider.fcmTokens || [])])],
            }))
            .filter((r) => r.isConnected || r.tokens.length > 0);

        if (recipients.length === 0) {
            await markReturnUnassigned(returnId, 'not_reachable');
            return;
        }

        // Saved before sending, so a rider who answers at once is recognised
        await Return.updateOne(
            { _id: returnId },
            { $set: { offeredToDeliveryBoys: recipients.map((r) => r.id) } }
        );

        for (const { id, isConnected, tokens } of recipients) {
            if (isConnected) {
                io.to(`delivery-${id}`).emit('new-return-pickup', offer);
                continue;
            }
            sendPushNotification(tokens, {
                title: 'Return Pickup Available! 🔄',
                body: `Return pickup for order #${order.orderNumber} is available. Earn ₹${returnPickupFee}.`,
                data: {
                    type: 'new_return_pickup',
                    returnId,
                    orderNumber: order.orderNumber,
                    expectedEarning: returnPickupFee.toString(),
                    link: '/delivery',
                    click_action: 'FLUTTER_NOTIFICATION_CLICK'
                }
            }).catch(err => console.error(`Failed to send FCM to delivery boy ${id}:`, err));
        }

        console.log(`📢 Broadcasted return pickup ${returnId} to ${recipients.length} riders`);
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
        const normalizedDeliveryBoyId = String(deliveryBoyId).trim();

        // One atomic update, so two riders can never both get it
        const returnReq = await Return.findOneAndUpdate(
            {
                _id: returnId,
                status: 'Approved',
                deliveryBoy: null,
                offeredToDeliveryBoys: normalizedDeliveryBoyId,
                rejectedByDeliveryBoys: { $ne: normalizedDeliveryBoyId },
            },
            {
                $set: {
                    deliveryBoy: new mongoose.Types.ObjectId(normalizedDeliveryBoyId),
                    pickupStatus: 'Assigned',
                    assignedAt: new Date(),
                },
            },
            { new: true }
        );
        if (!returnReq) {
            const current = await Return.findById(returnId).select('status deliveryBoy').lean();
            if (!current) return { success: false, message: 'Return request not found' };
            if (current.deliveryBoy) return { success: false, message: 'Return pickup already accepted by another rider' };
            return { success: false, message: 'This return pickup is no longer available' };
        }

        for (const riderId of returnReq.offeredToDeliveryBoys || []) {
            io.to(`delivery-${riderId}`).emit('return-pickup-accepted', {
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
    io: SocketIOServer,
    returnId: string,
    deliveryBoyId: string
): Promise<{ success: boolean; message: string; allRejected: boolean }> {
    try {
        const riderId = String(deliveryBoyId).trim();
        const returnReq = await Return.findOneAndUpdate(
            { _id: returnId, ...OPEN_OFFER, offeredToDeliveryBoys: riderId },
            { $addToSet: { rejectedByDeliveryBoys: riderId } },
            { new: true }
        ).select('offeredToDeliveryBoys rejectedByDeliveryBoys').lean();
        if (!returnReq) {
            return { success: false, message: 'Return pickup is no longer available', allRejected: false };
        }

        // Stops the alert on this rider's other devices
        io?.to(`delivery-${riderId}`).emit('return-rejection-acknowledged', { returnId });

        const rejected = new Set(returnReq.rejectedByDeliveryBoys.map(String));
        const allRejected = returnReq.offeredToDeliveryBoys.every((id: any) => rejected.has(String(id)));
        if (allRejected) await markReturnUnassigned(returnId, 'all_declined');

        return { success: true, message: 'Return pickup rejected', allRejected };
    } catch (error) {
        console.error('Error handling return pickup rejection:', error);
        return { success: false, message: 'Error rejecting return pickup', allRejected: false };
    }
}
