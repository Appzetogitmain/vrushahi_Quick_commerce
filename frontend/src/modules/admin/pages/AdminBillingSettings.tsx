import { useState, useEffect } from 'react';
import { useToast } from '../../../context/ToastContext';
import { getAppSettings, updateAppSettings, AppSettings } from '../../../services/api/admin/adminSettingsService';
import { uploadFile } from '../../../services/api/uploadService';
import { motion } from 'framer-motion';

export default function AdminBillingSettings() {
    const { showToast } = useToast();
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [settings, setSettings] = useState<AppSettings | null>(null);

    // Form State
    const [platformFee, setPlatformFee] = useState<number>(0);
    const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number>(0);
    const [deliveryCharges, setDeliveryCharges] = useState<number>(0);
    const [returnPickupFee, setReturnPickupFee] = useState<number>(20);
    const [defaultCommission, setDefaultCommission] = useState<number>(10);

    // Distance Based Config
    const [isDistanceBased, setIsDistanceBased] = useState(false);
    const [baseCharge, setBaseCharge] = useState<number>(0);
    const [baseDistance, setBaseDistance] = useState<number>(0);
    const [kmRate, setKmRate] = useState<number>(0);
    const [deliveryBoyKmRate, setDeliveryBoyKmRate] = useState<number>(0);
    const [deliveryBoyBasePay, setDeliveryBoyBasePay] = useState<number>(0);
    const [googleMapsKey, setGoogleMapsKey] = useState<string>('');
    const [supportEmail, setSupportEmail] = useState<string>('');
    const [supportPhone, setSupportPhone] = useState<string>('');
    const [companyGstin, setCompanyGstin] = useState<string>('');
    const [riderCashLimit, setRiderCashLimit] = useState<number>(500);
    const [riderPoliceVerificationDays, setRiderPoliceVerificationDays] = useState<number>(30);
    const [riderMaxConcurrentOrders, setRiderMaxConcurrentOrders] = useState<number>(1);

    // Search radii (km)
    const [maxSellerRadiusKm, setMaxSellerRadiusKm] = useState<number>(50);
    const [riderPriorityRadiusKm, setRiderPriorityRadiusKm] = useState<number>(7);
    const [riderMaxRadiusKm, setRiderMaxRadiusKm] = useState<number>(25);
    const [riderAcceptMinutes, setRiderAcceptMinutes] = useState<number>(2);



    useEffect(() => {
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            setLoading(true);
            const response = await getAppSettings();
            if (response && response.success && response.data) {
                const data = response.data;
                setSettings(data);

                // Initialize State
                setPlatformFee(data.platformFee || 0);
                setFreeDeliveryThreshold(data.freeDeliveryThreshold || 0);
                setDeliveryCharges(data.deliveryCharges || 0);
                setReturnPickupFee(data.returnPickupFee ?? 20);
                setDefaultCommission(data.defaultCommission ?? 10);

                if (data.deliveryConfig) {
                    setIsDistanceBased(data.deliveryConfig.isDistanceBased || false);
                    setBaseCharge(data.deliveryConfig.baseCharge || 0);
                    setBaseDistance(data.deliveryConfig.baseDistance || 0);
                    setKmRate(data.deliveryConfig.kmRate || 0);
                    setDeliveryBoyKmRate(data.deliveryConfig.deliveryBoyKmRate || 0);
                    setDeliveryBoyBasePay(data.deliveryConfig.deliveryBoyBasePay || 0);
                    setGoogleMapsKey(data.deliveryConfig.googleMapsKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '');
                } else {
                    // If no config exists, try to pre-fill from env
                    setGoogleMapsKey(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '');
                }

                setSupportEmail(data.supportEmail || '');
                setSupportPhone(data.supportPhone || '');
                setCompanyGstin(data.companyGstin || '');
                setRiderCashLimit(data.riderCashLimit || 500);
                setRiderPoliceVerificationDays(data.riderPoliceVerificationDays || 30);
                setRiderMaxConcurrentOrders(data.riderMaxConcurrentOrders || 1);
                setMaxSellerRadiusKm(data.maxSellerRadiusKm ?? 50);
                setRiderPriorityRadiusKm(data.riderPriorityRadiusKm ?? 7);
                setRiderMaxRadiusKm(data.riderMaxRadiusKm ?? 25);
                setRiderAcceptMinutes(data.riderAcceptMinutes ?? 2);

            }
        } catch (error: any) {
            console.error(error);
            showToast(error.message || 'Failed to fetch settings', 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        if ([maxSellerRadiusKm, riderPriorityRadiusKm, riderMaxRadiusKm].some((km) => !(km >= 0.1 && km <= 100))) {
            showToast('Each radius must be between 0.1 and 100 km', 'error');
            return;
        }
        if (!(riderAcceptMinutes >= 0.5 && riderAcceptMinutes <= 30)) {
            showToast('Rider accept time must be between 0.5 and 30 minutes', 'error');
            return;
        }
        if (riderPriorityRadiusKm > riderMaxRadiusKm) {
            showToast('Rider priority radius cannot be more than the maximum search radius', 'error');
            return;
        }
        try {
            setSaving(true);

            const updatePayload: any = {
                platformFee,
                freeDeliveryThreshold,
                deliveryCharges,
                returnPickupFee,
                deliveryConfig: {
                    isDistanceBased,
                    baseCharge,
                    baseDistance,
                    kmRate,
                    deliveryBoyKmRate,
                    deliveryBoyBasePay,
                    googleMapsKey
                },
                supportEmail,
                supportPhone,
                companyGstin,
                riderCashLimit,
                riderPoliceVerificationDays,
                riderMaxConcurrentOrders,
                maxSellerRadiusKm,
                riderPriorityRadiusKm,
                riderMaxRadiusKm,
                riderAcceptMinutes,
                defaultCommission
            };

            const response = await updateAppSettings(updatePayload);
            if (response.success) {
                showToast('Billing settings updated successfully');
                setSettings(response.data);
            } else {
                showToast('Failed to update settings', 'error');
            }
        } catch (error: any) {
            console.error(error);
            showToast(error.response?.data?.message || 'Error updating settings', 'error');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center p-12">
                <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
        );
    }

    return (
        <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-4xl mx-auto"
        >
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Billing & Charges</h1>
                    <p className="text-sm text-gray-500">Manage delivery fees, platform charges, and thresholds.</p>
                </div>
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="px-6 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {saving ? (
                        <>
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                            Saving...
                        </>
                    ) : (
                        'Save Changes'
                    )}
                </button>
            </div>

            <div className="space-y-6">
                {/* General Billing Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4 pb-2 border-b">General Charges</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Platform/Handling Fee (₹)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={platformFee}
                                    onChange={(e) => setPlatformFee(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 2"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Added to every order as handling charge.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Free Delivery Threshold (₹)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={freeDeliveryThreshold}
                                    onChange={(e) => setFreeDeliveryThreshold(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 499"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Orders above this amount will have free delivery.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Return Pickup Fee / Rider Settlement (₹)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={returnPickupFee}
                                    onChange={(e) => setReturnPickupFee(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 20"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Fee deducted from seller and credited to rider upon return completion/rejection.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Global Default Commission (%)
                            </label>
                            <div className="relative">
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">%</span>
                                <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                    value={defaultCommission}
                                    onChange={(e) => setDefaultCommission(Number(e.target.value))}
                                    className="w-full pl-4 pr-8 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 10"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Fallback commission percentage for all sellers/categories.</p>
                        </div>
                    </div>
                </div>

                {/* Delivery Configuration Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <div className="flex justify-between items-start mb-6 pb-2 border-b">
                        <div>
                            <h2 className="text-lg font-semibold text-gray-900">Delivery Configuration</h2>
                            <p className="text-sm text-gray-500">Choose between fixed or distance-based pricing</p>
                            <div className="mt-4 p-3 bg-green-50 border border-green-100 rounded-lg">
                                <p className="text-xs text-green-800 flex items-center gap-2">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
                                    <strong>Strictly Distance-Based Rider Earnings:</strong> Rider commissions are calculated as: <em>Base Pay + (Distance × KM Rate)</em>.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 bg-neutral-100 p-1 rounded-lg">
                            <button
                                onClick={() => setIsDistanceBased(false)}
                                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${!isDistanceBased ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                                    }`}
                            >
                                Fixed Price
                            </button>
                            <button
                                onClick={() => setIsDistanceBased(true)}
                                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${isDistanceBased ? 'bg-white text-green-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                                    }`}
                            >
                                Distance Based
                            </button>
                        </div>
                    </div>

                    {!isDistanceBased ? (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="max-w-md"
                        >
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Fixed Delivery Charge (₹)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={deliveryCharges}
                                    onChange={(e) => setDeliveryCharges(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 40"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Flat fee charged for all deliveries below threshold.</p>
                        </motion.div>
                    ) : (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6"
                        >
                            <div className="col-span-full bg-blue-50 border border-blue-100 rounded-lg p-3 text-sm text-blue-800 mb-2">
                                <strong>Note:</strong> Distance calculation requires Google Maps API Key. Without a working key, the straight-line distance is used.
                            </div>

                            <div className="col-span-full">
                                <h3 className="text-sm font-bold text-blue-900 flex items-center gap-2 mb-2">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                                    CUSTOMER PRICING (What customer pays)
                                </h3>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                                    Base Charge (₹)
                                    <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded border border-blue-100 uppercase font-bold">Customer Side</span>
                                </label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                    <input
                                        type="number"
                                        min="0"
                                        value={baseCharge}
                                        onChange={(e) => setBaseCharge(Number(e.target.value))}
                                        className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    />
                                </div>
                                <p className="mt-1 text-xs text-gray-500">Min charge for first X kms.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                                    Base Distance (km)
                                    <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded border border-blue-100 uppercase font-bold">Customer Side</span>
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.1"
                                        value={baseDistance}
                                        onChange={(e) => setBaseDistance(Number(e.target.value))}
                                        className="w-full pl-4 pr-10 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">km</span>
                                </div>
                                <p className="mt-1 text-xs text-gray-500">Distance covered in base charge.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                                    Extra per km Charge (₹)
                                    <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded border border-blue-100 uppercase font-bold">Customer Side</span>
                                </label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                    <input
                                        type="number"
                                        min="0"
                                        value={kmRate}
                                        onChange={(e) => setKmRate(Number(e.target.value))}
                                        className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    />
                                </div>
                                <p className="mt-1 text-xs text-gray-500">Charged for every km after base distance.</p>
                            </div>
                        </motion.div>
                    )}

                    {/* Rider pay applies with either customer pricing */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 mt-8 pt-6 border-t border-gray-100">
                        <div className="col-span-full">
                            <h3 className="text-sm font-bold text-orange-900 flex items-center gap-2 mb-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                                RIDER EARNING (What partner receives)
                            </h3>
                            <p className="text-xs text-gray-500">
                                Base Pay + (road distance from store to customer × ₹/km). Not affected by the customer pricing above.
                            </p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                                Delivery Boy Commission (₹/km)
                                <span className="text-[10px] px-1.5 py-0.5 bg-orange-50 text-orange-600 rounded border border-orange-100 uppercase font-bold">Rider Side</span>
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={deliveryBoyKmRate}
                                    onChange={(e) => setDeliveryBoyKmRate(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Amount paid to delivery partner per km.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
                                Delivery Partner Base Pay (₹)
                                <span className="text-[10px] px-1.5 py-0.5 bg-orange-50 text-orange-600 rounded border border-orange-100 uppercase font-bold">Rider Side</span>
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={deliveryBoyBasePay}
                                    onChange={(e) => setDeliveryBoyBasePay(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Minimum guaranteed amount paid to rider for every order.</p>
                        </div>

                        <div className="col-span-full">
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Google Maps API Key
                            </label>
                            <input
                                type="text"
                                value={googleMapsKey}
                                onChange={(e) => setGoogleMapsKey(e.target.value)}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="AIza..."
                            />
                            <p className="mt-1 text-xs text-gray-500">Required for road distances. The key must have the Distance Matrix API enabled and must not be restricted to websites, because the server uses it.</p>
                        </div>
                    </div>
                </div>

                {/* Radius Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4 pb-2 border-b">Seller Radius & Rider Search</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Seller Maximum Radius (km)</label>
                            <input
                                type="number"
                                min="0.1"
                                max="100"
                                step="0.1"
                                value={maxSellerRadiusKm}
                                onChange={(e) => setMaxSellerRadiusKm(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                            />
                            <p className="mt-1 text-xs text-gray-500">No seller can deliver further than this. Applies to all sellers at once, and they are notified when it changes.</p>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Rider Priority Radius (km)</label>
                            <input
                                type="number"
                                min="0.1"
                                max="100"
                                step="0.1"
                                value={riderPriorityRadiusKm}
                                onChange={(e) => setRiderPriorityRadiusKm(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                            />
                            <p className="mt-1 text-xs text-gray-500">Riders within this distance of the store are offered the order first.</p>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Rider Maximum Search Radius (km)</label>
                            <input
                                type="number"
                                min="0.1"
                                max="100"
                                step="0.1"
                                value={riderMaxRadiusKm}
                                onChange={(e) => setRiderMaxRadiusKm(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                            />
                            <p className="mt-1 text-xs text-gray-500">If no priority rider takes it, the search extends to here. After that you are notified to assign a rider or cancel.</p>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Rider Accept Time (minutes per step)</label>
                            <input
                                type="number"
                                min="0.5"
                                max="30"
                                step="0.5"
                                value={riderAcceptMinutes}
                                onChange={(e) => setRiderAcceptMinutes(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                            />
                            <p className="mt-1 text-xs text-gray-500">How long riders have to accept in each step. If nobody accepts, you are alerted after about {riderAcceptMinutes * 2} minutes.</p>
                        </div>
                    </div>
                </div>

                {/* Rider Cash Collection Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4 pb-2 border-b">Rider Cash Collection Control</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Global Cash Holding Limit (₹)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={riderCashLimit}
                                    onChange={(e) => setRiderCashLimit(Number(e.target.value))}
                                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                    placeholder="e.g. 500"
                                />
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Riders will be blocked from receiving orders if their pending payout exceeds this.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Police Verification Deadline (Days)
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={riderPoliceVerificationDays}
                                onChange={(e) => setRiderPoliceVerificationDays(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="e.g. 30"
                            />
                            <p className="mt-1 text-xs text-gray-500">Number of days a rider has to upload their police verification form after registration.</p>
                        </div>

                        <div className="col-span-full">
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Max Concurrent Orders per Rider
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={riderMaxConcurrentOrders}
                                onChange={(e) => setRiderMaxConcurrentOrders(Number(e.target.value))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="e.g. 1"
                            />
                            <p className="mt-1 text-xs text-gray-500">Maximum number of active orders a delivery partner can handle simultaneously. Set to 1 for strict one-order-at-a-time quick commerce.</p>
                        </div>


                    </div>
                </div>

                {/* GST Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4 pb-2 border-b">GST on Invoices</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <label htmlFor="companyGstin" className="block text-sm font-medium text-gray-700 mb-1">
                                Your GST Number
                            </label>
                            <input
                                id="companyGstin"
                                type="text"
                                maxLength={15}
                                value={companyGstin}
                                onChange={(e) => setCompanyGstin(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''))}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="15-character GSTIN"
                            />
                            <p className="mt-1 text-xs text-gray-500">Shown on invoices for items from sellers who sell under your GST. Sellers with their own GST number have theirs shown instead.</p>
                        </div>
                    </div>
                </div>

                {/* Support Contact Section */}
                <div className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4 pb-2 border-b">Support Contact Settings</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Support Email
                            </label>
                            <input
                                type="email"
                                value={supportEmail}
                                onChange={(e) => setSupportEmail(e.target.value)}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="e.g. support@vrushahi.com"
                            />
                            <p className="mt-1 text-xs text-gray-500">This email will be shown on the FAQ page.</p>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Support Phone
                            </label>
                            <input
                                type="text"
                                value={supportPhone}
                                onChange={(e) => setSupportPhone(e.target.value)}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500"
                                placeholder="e.g. +91 9876543210"
                            />
                            <p className="mt-1 text-xs text-gray-500">This phone number will be shown on the FAQ page.</p>
                        </div>
                    </div>
                </div>
            </div>

        </motion.div>
    );
}
