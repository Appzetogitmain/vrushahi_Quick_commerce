import { ReactNode, useEffect, useState } from 'react';
import { getSellerById, Seller } from '../../../services/api/sellerService';
import { getImageUrl } from '../../../services/api/uploadService';
import { EarningHold, HOLD_LABELS } from '../../../utils/earningHold';
import SellerServiceMap from './SellerServiceMap';

// Full seller record as returned by GET /sellers/:id
type SellerDetail = Omit<Seller, 'status' | 'workingHours'> & {
    status: string;
    workingHours?: { open?: string; close?: string; workingDays?: string[]; offDays?: string[] };
    businessModel?: string;
    subscriptionStatus?: string;
    storeDescription?: string;
    storeBanner?: string;
    tanNumber?: string;
    upiId?: string;
    socialLinks?: { facebook?: string; instagram?: string; twitter?: string };
    heldEarnings?: Record<'total' | EarningHold['reason'], number>;
    lifetimeEarnings?: number;
    isShopOpen?: boolean;
    rating?: number;
    reviewsCount?: number;
};

interface SellerDetailModalProps {
    sellerId: string;
    onClose: () => void;
    onEdit: () => void;
    onImagePreview: (url: string) => void;
}

const formatMoney = (value?: number) =>
    `₹${(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (value?: string) =>
    value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';

const isWebUrl = (value: string) => /^https?:\/\//i.test(value);

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="bg-neutral-50 rounded-lg p-4">
            <h4 className="text-sm font-semibold text-neutral-700 mb-3">{title}</h4>
            {children}
        </section>
    );
}

function Field({ label, value, wide }: { label: string; value?: ReactNode; wide?: boolean }) {
    return (
        <div className={`min-w-0 ${wide ? 'sm:col-span-2 lg:col-span-3' : ''}`}>
            <p className="text-xs text-neutral-500">{label}</p>
            <div className="text-sm font-medium text-neutral-900 break-words">
                {value === undefined || value === null || value === '' ? 'N/A' : value}
            </div>
        </div>
    );
}

function DocumentCard({ label, path, onImagePreview }: { label: string; path?: string; onImagePreview: (path: string) => void }) {
    const [failed, setFailed] = useState(false);
    // Uploads are saved as relative paths (/uploads/...)
    const url = getImageUrl(path);
    const boxClass = 'w-full h-32 rounded-lg border border-neutral-200 bg-white';
    return (
        <div>
            <p className="text-xs text-neutral-500 mb-2">{label}</p>
            {!path || !isWebUrl(url) ? (
                <div className={`${boxClass} border-dashed flex items-center justify-center text-xs text-neutral-400`}>
                    Not uploaded
                </div>
            ) : failed ? (
                <div className={`${boxClass} border-dashed flex items-center justify-center text-xs text-red-500`}>
                    File not found
                </div>
            ) : /\.pdf($|\?)/i.test(url) ? (
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${boxClass} flex items-center justify-center text-xs font-bold uppercase text-teal-600 hover:text-teal-700`}
                >
                    View PDF
                </a>
            ) : (
                <button type="button" onClick={() => onImagePreview(path)} className="block w-full" title={`View ${label}`}>
                    <img src={url} alt={label} onError={() => setFailed(true)} className={`${boxClass} object-cover hover:opacity-80 transition-opacity`} />
                </button>
            )}
        </div>
    );
}

export default function SellerDetailModal({ sellerId, onClose, onEdit, onImagePreview }: SellerDetailModalProps) {
    const [seller, setSeller] = useState<SellerDetail | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        setSeller(null);
        setError('');
        getSellerById(sellerId)
            .then((response) => {
                if (cancelled) return;
                if (response.success && response.data) setSeller(response.data as SellerDetail);
                else setError('Failed to load seller details');
            })
            .catch((err: any) => {
                if (!cancelled) setError(err.response?.data?.message || 'Failed to load seller details');
            });
        return () => {
            cancelled = true;
        };
    }, [sellerId]);

    const latitude = parseFloat(seller?.latitude || '');
    const longitude = parseFloat(seller?.longitude || '');
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
    const hours = seller?.workingHours;
    const gridClass = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4';

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Seller details"
                className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="bg-teal-600 text-white px-6 py-4 rounded-t-lg flex items-center justify-between gap-4">
                    <div className="min-w-0">
                        <h3 className="text-lg font-semibold truncate">Seller Details{seller ? ` - ${seller.sellerName}` : ''}</h3>
                        <p className="text-sm text-teal-100 mt-1">SEL-{sellerId.slice(-6).toUpperCase()}</p>
                    </div>
                    <button onClick={onClose} className="text-white hover:text-teal-200 transition-colors p-1" aria-label="Close modal">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>

                <div className="p-6 overflow-y-auto flex-1 thin-scrollbar">
                    {error ? (
                        <p className="py-16 text-center text-sm text-red-600">{error}</p>
                    ) : !seller ? (
                        <p className="py-16 text-center text-sm text-neutral-500">Loading seller details...</p>
                    ) : (
                        <div className="space-y-6">
                            <Section title="Status">
                                <div className={gridClass}>
                                    <Field
                                        label="Account Status"
                                        value={
                                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${seller.status === 'Approved'
                                                ? 'bg-green-100 text-green-800'
                                                : seller.status === 'Pending'
                                                    ? 'bg-yellow-100 text-yellow-800'
                                                    : 'bg-red-100 text-red-800'
                                                }`}>
                                                {seller.status}
                                            </span>
                                        }
                                    />
                                    <Field label="Shop" value={seller.isShopOpen === false ? 'Closed' : 'Open'} />
                                    <Field label="Rating" value={`${(seller.rating || 0).toFixed(1)} (${seller.reviewsCount || 0} reviews)`} />
                                    <Field label="Registered On" value={formatDate(seller.createdAt)} />
                                    <Field label="Last Updated" value={formatDate(seller.updatedAt)} />
                                    {seller.status === 'Rejected' && <Field wide label="Rejection Reason" value={seller.rejectionReason} />}
                                    {seller.status === 'Blocked' && <Field wide label="Block Reason" value={seller.blockReason} />}
                                </div>
                            </Section>

                            <Section title="Basic Information">
                                <div className={gridClass}>
                                    <Field label="Seller Name" value={seller.sellerName} />
                                    <Field label="Store Name" value={seller.storeName} />
                                    <Field label="Phone" value={seller.mobile} />
                                    <Field label="Email" value={seller.email} />
                                    <Field wide label="Categories" value={(seller.categories?.length ? seller.categories : [seller.category]).filter(Boolean).join(', ')} />
                                    <Field wide label="Store Description" value={seller.storeDescription} />
                                </div>
                            </Section>

                            <Section title="Business & Earnings">
                                <div className={gridClass}>
                                    <Field label="Business Model" value={seller.businessModel || 'Commission'} />
                                    {seller.businessModel === 'Subscription' && (
                                        <Field label="Subscription Status" value={seller.subscriptionStatus || 'None'} />
                                    )}
                                    <Field label="Commission" value={seller.commission ? `${seller.commission}%` : seller.businessModel === 'Subscription' && seller.subscriptionStatus === 'Active' ? '0% (Subscription)' : 'Global rate'} />
                                    <Field label="Balance" value={formatMoney(seller.balance)} />
                                    <Field
                                        label="On Hold"
                                        value={
                                            <>
                                                {formatMoney(seller.heldEarnings?.total)}
                                                {(Object.keys(HOLD_LABELS) as EarningHold['reason'][])
                                                    .filter((reason) => !!seller.heldEarnings?.[reason])
                                                    .map((reason) => (
                                                        <p key={reason} className="text-xs font-normal text-neutral-500">
                                                            {HOLD_LABELS[reason]}: {formatMoney(seller.heldEarnings?.[reason])}
                                                        </p>
                                                    ))}
                                            </>
                                        }
                                    />
                                    <Field label="Lifetime Earnings" value={formatMoney(seller.lifetimeEarnings)} />
                                </div>
                            </Section>

                            <Section title="Address & Service Area">
                                <div className={gridClass}>
                                    <Field wide label="Address" value={seller.address} />
                                    <Field label="City" value={seller.city} />
                                    <Field label="Serviceable Area" value={seller.serviceableArea} />
                                    <Field label="Service Radius" value={seller.serviceRadiusKm ? `${seller.serviceRadiusKm} km` : ''} />
                                    <Field wide label="Map Location" value={seller.searchLocation} />
                                    <Field label="Latitude" value={seller.latitude} />
                                    <Field label="Longitude" value={seller.longitude} />
                                </div>
                                {hasCoordinates && (
                                    <div className="h-[300px] w-full mt-4">
                                        <SellerServiceMap
                                            latitude={latitude}
                                            longitude={longitude}
                                            radiusKm={seller.serviceRadiusKm || 10}
                                            storeName={seller.storeName}
                                        />
                                    </div>
                                )}
                            </Section>

                            <Section title="Working Hours">
                                <div className={gridClass}>
                                    <Field label="Opening Time" value={hours?.open} />
                                    <Field label="Closing Time" value={hours?.close} />
                                    <Field wide label="Working Days" value={hours?.workingDays?.join(', ')} />
                                    {!!hours?.offDays?.length && <Field wide label="Off Days" value={hours.offDays.join(', ')} />}
                                </div>
                            </Section>

                            <Section title="Tax & License">
                                <div className={gridClass}>
                                    <Field label="GST Number" value={seller.gstNumber || seller.taxNumber} />
                                    <Field label="FSSAI License No." value={seller.fssaiLicNo} />
                                    <Field label="PAN" value={seller.panCard} />
                                    <Field label="TAN" value={seller.tanNumber} />
                                    <Field label="Tax Name" value={seller.taxName} />
                                    <Field label="Tax Number" value={seller.taxNumber} />
                                </div>
                            </Section>

                            <Section title="Bank Details">
                                <div className={gridClass}>
                                    <Field label="Account Holder" value={seller.accountName} />
                                    <Field label="Bank Name" value={seller.bankName} />
                                    <Field label="Branch" value={seller.branch} />
                                    <Field label="Account Number" value={seller.accountNumber} />
                                    <Field label="IFSC" value={seller.ifsc} />
                                    <Field label="UPI ID" value={seller.upiId} />
                                </div>
                            </Section>

                            <Section title="Documents & Images">
                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                                    <DocumentCard label="Owner Photo" path={seller.profile} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Aadhaar Card (Front)" path={seller.aadharDocument} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Aadhaar Card (Back)" path={seller.aadharDocumentBack} onImagePreview={onImagePreview} />
                                    <DocumentCard label="PAN Card" path={seller.panDocument} onImagePreview={onImagePreview} />
                                    {/* Old fields no longer asked for: shown only when they have a file */}
                                    {seller.idProof && <DocumentCard label="Aadhar/PAN Card (old)" path={seller.idProof} onImagePreview={onImagePreview} />}
                                    {seller.addressProof && <DocumentCard label="Address Proof" path={seller.addressProof} onImagePreview={onImagePreview} />}
                                    <DocumentCard label="GST Certificate" path={seller.gstDocument} onImagePreview={onImagePreview} />
                                    <DocumentCard label="FSSAI License" path={seller.fssaiLicense} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Business License" path={seller.businessLicense} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Store Image" path={seller.storeImage} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Store Logo" path={seller.logo} onImagePreview={onImagePreview} />
                                    <DocumentCard label="Store Banner" path={seller.storeBanner} onImagePreview={onImagePreview} />
                                </div>
                            </Section>

                            <Section title="Settings & Social Links">
                                <div className={gridClass}>
                                    <Field label="Product Approval Required" value={seller.requireProductApproval ? 'Yes' : 'No'} />
                                    <Field label="Can View Customer Details" value={seller.viewCustomerDetails ? 'Yes' : 'No'} />
                                    <Field label="Facebook" value={seller.socialLinks?.facebook} />
                                    <Field label="Instagram" value={seller.socialLinks?.instagram} />
                                    <Field label="Twitter" value={seller.socialLinks?.twitter} />
                                </div>
                            </Section>
                        </div>
                    )}
                </div>

                <div className="px-6 py-4 border-t border-neutral-200 flex justify-end gap-3">
                    <button onClick={onEdit} className="px-4 py-2 border border-teal-600 text-teal-600 hover:bg-teal-50 rounded text-sm font-medium transition-colors">
                        Edit
                    </button>
                    <button onClick={onClose} className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded text-sm font-medium transition-colors">
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
