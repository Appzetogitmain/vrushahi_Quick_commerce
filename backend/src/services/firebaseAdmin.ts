import admin from 'firebase-admin';
import path from 'path';
import dotenv from 'dotenv';
import fs from 'fs';

dotenv.config();

let isFirebaseInitialized = false;

/**
 * Rebuild the private key with clean line breaks. Keys pasted into a file or
 * .env often end up with literal \\n or wrapped lines.
 */
const cleanPrivateKey = (privateKey: string): string => {
    const begin = '-----BEGIN PRIVATE KEY-----';
    const end = '-----END PRIVATE KEY-----';
    const key = privateKey.replace(/\\n/g, ' ').replace(/\\r/g, '');
    if (!key.includes(begin) || !key.includes(end)) return privateKey;

    const lines = key.split(begin)[1].split(end)[0].replace(/\s+/g, '').match(/.{1,64}/g);
    return lines ? `${begin}\n${lines.join('\n')}\n${end}\n` : privateKey;
};

/** Start Firebase with one key. Returns false when the key cannot be used. */
const initializeWith = (source: string, json: string): boolean => {
    try {
        const account = JSON.parse(json);
        if (!account.project_id || !account.private_key || !account.client_email) {
            console.error(`❌ Firebase key from ${source} is missing project_id, private_key or client_email`);
            return false;
        }
        account.private_key = cleanPrivateKey(account.private_key);
        admin.initializeApp({ credential: admin.credential.cert(account) });
        console.log(`✅ Firebase Admin SDK initialized from ${source} (project: ${account.project_id})`);
        return true;
    } catch (err: any) {
        console.error(`❌ Firebase key from ${source} cannot be used: ${err?.message}`);
        return false;
    }
};

const initializeFirebase = (): boolean => {
    if (admin.apps.length > 0) return true;

    // The path from .env first, then the usual places in dev (src) and production (dist)
    const envPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    const paths = new Set([
        ...(envPath ? [path.resolve(process.cwd(), envPath)] : []),
        path.resolve(__dirname, '../config/firebase-service-account.json'),
        path.resolve(__dirname, '../../src/config/firebase-service-account.json'),
        path.resolve(__dirname, '../../config/firebase-service-account.json'),
        path.resolve(process.cwd(), 'src/config/firebase-service-account.json'),
        path.resolve(process.cwd(), 'config/firebase-service-account.json'),
    ]);

    // A broken key must not stop the next one from being tried
    for (const filePath of Array.from(paths)) {
        if (fs.existsSync(filePath) && initializeWith(filePath, fs.readFileSync(filePath, 'utf-8'))) return true;
    }

    const envKey = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (envKey) {
        // dotenv can leave the surrounding quotes in place
        const json = envKey.replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/\\\\n/g, '\\n');
        if (initializeWith('FIREBASE_SERVICE_ACCOUNT', json)) return true;
    }

    console.error('❌ No working Firebase key found. Push notifications are DISABLED.');
    return false;
};

try {
    isFirebaseInitialized = initializeFirebase();
} catch (error) {
    console.error('CRITICAL: Error during Firebase initialization logic:', error);
}

export interface PushNotificationPayload {
    title: string;
    body: string;
    data?: { [key: string]: string };
}

/**
 * Send push notification to multiple tokens
 */
export async function sendPushNotification(tokens: string[], payload: PushNotificationPayload) {
    if (!tokens || tokens.length === 0) return { successCount: 0, failureCount: 0 };

    if (!isFirebaseInitialized) {
        console.warn(`[${new Date().toISOString()}] Firebase not initialized. Cannot send to ${tokens.length} tokens.`);
        return { successCount: 0, failureCount: tokens.length };
    }

    const { notificationId, type, orderId } = payload.data || {};
    const notificationTag = notificationId || [type, orderId, Date.now()].filter(Boolean).join('-');

    try {
        const message: any = {
            notification: {
                title: payload.title || 'Notification',
                body: payload.body || '',
            },
            data: {
                title: payload.title || 'Notification',
                body: payload.body || '',
                ...(payload.data || {}),
                tag: notificationTag,
            },
            tokens: tokens,
            // Mobile Specifics (Flutter / Android / iOS)
            android: {
                priority: 'high',
                notification: {
                    title: payload.title || 'Notification',
                    body: payload.body || '',
                    sound: 'default',
                    channelId: 'vrushahi_notifications',
                    clickAction: 'FLUTTER_NOTIFICATION_CLICK',
                    defaultSound: true,
                    defaultVibrateTimings: true,
                },
            },
            apns: {
                payload: {
                    aps: {
                        alert: {
                            title: payload.title || 'Notification',
                            body: payload.body || '',
                        },
                        sound: 'default',
                        badge: 1,
                        contentAvailable: true,
                    },
                },
            },
            webpush: {
                headers: {
                    Urgency: 'high',
                    TTL: '86400',
                },
                notification: {
                    title: payload.title || 'Notification',
                    body: payload.body || '',
                    icon: '/favicon.png',
                    badge: '/favicon.png',
                    // One notification per event: without its own tag a new order
                    // silently replaces the previous one
                    tag: notificationTag,
                },
                fcmOptions: {
                    link: payload.data?.link || '/',
                },
            },
        };

        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`[${new Date().toISOString()}] FCM Send to ${tokens.length} tokens: ${response.successCount} success, ${response.failureCount} failure`);

        if (response.failureCount > 0) {
            response.responses.forEach((r, i) => {
                if (!r.success) {
                    console.warn(`[FCM] Token #${i} (${tokens[i].slice(0, 12)}...) failed: ${r.error?.code} - ${r.error?.message}`);
                }
            });
        }

        return response;
    } catch (error) {
        console.error('Error sending push notification:', error);
        throw error;
    }
}
