import { limitRadius, useMaxSellerRadius } from '../../../hooks/useMaxSellerRadius';
import { useState, useEffect } from 'react';
import { getImageUrl, downloadFile } from '../../../services/api/uploadService';
import { getAllSellers, updateSellerStatus, deleteSeller, Seller as SellerType, updateSeller, blockSeller, unblockSeller } from '../../../services/api/sellerService';
import SellerServiceMap from '../components/SellerServiceMap';
import SellerDetailModal from '../components/SellerDetailModal';

interface Seller {
    _id: string;
    id?: string; // For consistent seller IDs
    name: string;
    sellerName: string;
    storeName: string;
    phone: string;
    mobile: string;
    email: string;
    logo?: string;
    storeBanner?: string;
    storeDescription?: string;
    balance: number;
    commission: number;
    categories: string[];
    status: 'Approved' | 'Pending' | 'Rejected' | 'Blocked' | 'Payment Pending';
    needApproval: boolean;
    businessModel?: 'Commission' | 'Subscription';
    subscriptionStatus?: 'Active' | 'Expired' | 'None';
    // Additional fields from signup
    category?: string;
    address?: string;
    city?: string;
    serviceableArea?: string;
    panCard?: string;
    taxName?: string;
    taxNumber?: string;
    gstNumber?: string;
    searchLocation?: string;
    latitude?: string;
    longitude?: string;
    serviceRadiusKm?: number;
    accountName?: string;
    bankName?: string;
    branch?: string;
    accountNumber?: string;
    ifsc?: string;
    profile?: string;
    idProof?: string;
    addressProof?: string;
    aadharNumber?: string;
    documentReview?: { changedFields?: string[]; requestedAt?: string };
    aadharDocument?: string;
    aadharDocumentBack?: string;
    panDocument?: string;
    gstDocument?: string;
    fssaiLicNo?: string;
    fssaiLicense?: string;
    businessLicense?: string;
    workingHours?: {
        open: string;
        close: string;
        workingDays: string[];
    };
    requireProductApproval?: boolean;
    viewCustomerDetails?: boolean;
    storeImage?: string;
}

// Helper function to convert backend seller to frontend format
const mapSellerToFrontend = (seller: SellerType): Seller => {
    return {
        _id: seller._id,
        id: 'SEL-' + seller._id.slice(-6).toUpperCase(), // Generate consistent ID
        name: seller.sellerName,
        sellerName: seller.sellerName,
        storeName: seller.storeName,
        phone: seller.mobile,
        mobile: seller.mobile,
        email: seller.email,
        logo: seller.logo || '/api/placeholder/40/40',
        storeBanner: seller.storeBanner,
        storeDescription: seller.storeDescription,
        balance: seller.balance || 0,
        commission: seller.commission || 0,
        categories: seller.categories || [],
        status: seller.status,
        needApproval: seller.status === 'Pending',
        businessModel: (seller as any).businessModel,
        subscriptionStatus: (seller as any).subscriptionStatus,
        category: seller.category,
        address: seller.address,
        city: seller.city,
        serviceableArea: seller.serviceableArea,
        panCard: seller.panCard,
        taxName: seller.taxName,
        taxNumber: seller.taxNumber,
        gstNumber: seller.gstNumber,
        searchLocation: seller.searchLocation,
        latitude: seller.latitude,
        longitude: seller.longitude,
        serviceRadiusKm: seller.serviceRadiusKm,
        accountName: seller.accountName,
        bankName: seller.bankName,
        branch: seller.branch,
        accountNumber: seller.accountNumber,
        ifsc: seller.ifsc,
        profile: seller.profile,
        idProof: seller.idProof,
        addressProof: seller.addressProof,
        aadharNumber: seller.aadharNumber,
        documentReview: seller.documentReview,
        aadharDocument: seller.aadharDocument,
        aadharDocumentBack: seller.aadharDocumentBack,
        panDocument: seller.panDocument,
        gstDocument: seller.gstDocument,
        fssaiLicNo: seller.fssaiLicNo,
        fssaiLicense: seller.fssaiLicense,
        businessLicense: seller.businessLicense,
        workingHours: seller.workingHours,
        requireProductApproval: seller.requireProductApproval,
        viewCustomerDetails: seller.viewCustomerDetails,
        storeImage: seller.storeImage,
    };
};

// Stable fallback logo to avoid endless reload loops when logo is missing
const FALLBACK_LOGO =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" fill="none">
            <rect width="40" height="40" rx="8" fill="#E5F3F2"/>
            <path d="M20 19c2.761 0 5-2.239 5-5s-2.239-5-5-5-5 2.239-5 5 2.239 5 5 5Zm0 2.5c-3.333 0-10 1.667-10 5v1.5c0 .552.448 1 1 1h18c.552 0 1-.448 1-1V26.5c0-3.333-6.667-5-10-5Z" fill="#0F766E"/>
        </svg>`
    );

export default function AdminManageSellerList() {
    const maxSellerRadius = useMaxSellerRadius();
    const [sellers, setSellers] = useState<Seller[]>([]);
    const [loading, setLoading] = useState(true);
    const [isExportOpen, setIsExportOpen] = useState(false);
    const [error, setError] = useState<string>('');
    const [successMessage, setSuccessMessage] = useState<string>('');
    const [searchTerm, setSearchTerm] = useState('');
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const [sortColumn, setSortColumn] = useState<string | null>(null);
    const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
    const [selectedSeller, setSelectedSeller] = useState<Seller | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingSeller, setEditingSeller] = useState<Seller | null>(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [viewingSellerId, setViewingSellerId] = useState<string | null>(null);
    const [isUpdatingRadius, setIsUpdatingRadius] = useState(false);
    const [newRadius, setNewRadius] = useState<number>(10);
    const [isUpdatingCommission, setIsUpdatingCommission] = useState(false);
    const [previewImage, setPreviewImage] = useState<string | null>(null);
    const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
    const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);
    const [blockSellerId, setBlockSellerId] = useState<string | null>(null);
    const [blockReason, setBlockReason] = useState<string>('');
    const [isBlocking, setIsBlocking] = useState(false);
    const [isUnblocking, setIsUnblocking] = useState(false);

    // Fetch sellers from backend
    useEffect(() => {
        const fetchSellers = async () => {
            try {
                setLoading(true);
                setError('');
                const response = await getAllSellers();
                if (response.success && response.data) {
                    const mappedSellers = response.data.map(mapSellerToFrontend);
                    setSellers(mappedSellers);
                } else {
                    setError('Failed to fetch sellers');
                }
            } catch (err: any) {
                console.error('Error fetching sellers:', err);
                // Show a clear message when the admin is not authenticated/authorized
                if (err?.response?.status === 401 || err?.response?.status === 403) {
                    setError('Please login as admin to view sellers.');
                } else {
                    setError(err.response?.data?.message || 'Failed to fetch sellers. Please try again.');
                }
                // Show empty on error - no mock data fallback
                setSellers([]);
            } finally {
                setLoading(false);
            }
        };

        fetchSellers();
    }, []);

    // Prevent background scroll when modal is open
    useEffect(() => {
        if (isModalOpen || isEditModalOpen || isPreviewModalOpen || viewingSellerId) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isModalOpen, isEditModalOpen, isPreviewModalOpen, viewingSellerId]);

    const handleSort = (column: string) => {
        if (sortColumn === column) {
            setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
        } else {
            setSortColumn(column);
            setSortDirection('asc');
        }
    };

    const SortIcon = ({ column }: { column: string }) => (
        <span className="text-neutral-400 text-xs ml-1">
            {sortColumn === column ? (sortDirection === 'asc' ? '↑' : '↓') : '⇅'}
        </span>
    );

    // Filter sellers
    let filteredSellers = sellers.filter(seller => {
        const searchLower = searchTerm.toLowerCase();
        return (
            (seller.name && seller.name.toLowerCase().includes(searchLower)) ||
            (seller.storeName && seller.storeName.toLowerCase().includes(searchLower)) ||
            (seller.email && seller.email.toLowerCase().includes(searchLower)) ||
            (seller.phone && seller.phone.toLowerCase().includes(searchLower)) ||
            (seller.mobile && seller.mobile.toLowerCase().includes(searchLower))
        );
    });

    const handleBlockClick = (id: string) => {
        setBlockSellerId(id);
        setBlockReason('');
        setIsBlockModalOpen(true);
    };

    const handleCloseBlockModal = () => {
        setIsBlockModalOpen(false);
        setBlockSellerId(null);
        setBlockReason('');
    };

    const submitBlock = async () => {
        if (!blockSellerId || !blockReason.trim()) return;

        try {
            setIsBlocking(true);
            const response = await blockSeller(blockSellerId, blockReason);
            if (response.success) {
                // Update local state
                setSellers(sellers.map(s => s._id === blockSellerId ? { ...s, status: 'Blocked' } : s));
                setSuccessMessage('Seller has been blocked successfully');
                setTimeout(() => setSuccessMessage(''), 3000);
                handleCloseBlockModal();
            }
        } catch (error: any) {
            console.error('Error blocking seller:', error);
            setError(error.response?.data?.message || 'Failed to block seller');
            setTimeout(() => setError(''), 3000);
        } finally {
            setIsBlocking(false);
        }
    };

    const handleUnblock = async (id: string) => {
        if (!window.confirm('Are you sure you want to unblock this seller?')) return;
        try {
            setIsUnblocking(true);
            const response = await unblockSeller(id);
            if (response.success) {
                // Update local state
                setSellers(sellers.map(s => s._id === id ? { ...s, status: 'Approved' } : s));
                setSuccessMessage('Seller has been unblocked successfully');
                setTimeout(() => setSuccessMessage(''), 3000);
            }
        } catch (error: any) {
            console.error('Error unblocking seller:', error);
            setError(error.response?.data?.message || 'Failed to unblock seller');
            setTimeout(() => setError(''), 3000);
        } finally {
            setIsUnblocking(false);
        }
    };

    // Sort sellers
    if (sortColumn) {
        filteredSellers = [...filteredSellers].sort((a, b) => {
            let aValue: any;
            let bValue: any;

            switch (sortColumn) {
                case 'id':
                    aValue = a._id;
                    bValue = b._id;
                    break;
                case 'name':
                    aValue = a.name;
                    bValue = b.name;
                    break;
                case 'storeName':
                    aValue = a.storeName;
                    bValue = b.storeName;
                    break;
                case 'balance':
                    aValue = a.balance;
                    bValue = b.balance;
                    break;
                case 'commission':
                    aValue = a.commission;
                    bValue = b.commission;
                    break;
                case 'status':
                    aValue = a.status;
                    bValue = b.status;
                    break;
                default:
                    return 0;
            }

            if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1;
            if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1;
            return 0;
        });
    }

    const totalPages = Math.ceil(filteredSellers.length / rowsPerPage);
    const startIndex = (currentPage - 1) * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;
    const displayedSellers = filteredSellers.slice(startIndex, endIndex);

    const handleExport = () => {
        const headers = ['Id', 'Name', 'Store Name', 'Contact', 'Balance', 'Commission', 'Status'];
        const csvContent = [
            headers.join(','),
            ...filteredSellers.map(seller => [
                seller.id,
                `"${seller.name}"`,
                `"${seller.storeName}"`,
                `"${seller.phone}, ${seller.email}"`,
                seller.balance,
                `${seller.commission}%`,
                seller.status
            ].join(','))
        ].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', `sellers_${new Date().toISOString().split('T')[0]}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleEdit = (id: string) => {
        const sellerId = id;
        const seller = sellers.find(s => s._id === sellerId);
        if (seller) {
            setEditingSeller(seller);
            setNewRadius(limitRadius(seller.serviceRadiusKm || 10, maxSellerRadius));
            setIsEditModalOpen(true);
        }
    };

    const handleUpdateRadius = async () => {
        if (!editingSeller) return;

        try {
            setIsUpdatingRadius(true);
            const response = await updateSeller(editingSeller._id, { serviceRadiusKm: newRadius });
            if (response.success) {
                setEditingSeller({ ...editingSeller, serviceRadiusKm: newRadius });
                // Also update the seller in the main list
                setSellers(sellers.map(s => s._id === editingSeller._id ? { ...s, serviceRadiusKm: newRadius } : s));
                setSuccessMessage('Service radius updated successfully');
                setTimeout(() => setSuccessMessage(''), 3000);
            }
        } catch (error: any) {
            console.error('Error updating radius:', error);
            setError(error.response?.data?.message || 'Failed to update service radius');
            setTimeout(() => setError(''), 3000);
        } finally {
            setIsUpdatingRadius(false);
        }
    };

    const handleUpdateCommission = async () => {
        if (!editingSeller) return;

        try {
            setIsUpdatingCommission(true);
            const response = await updateSeller(editingSeller._id, { commission: editingSeller.commission });
            if (response.success) {
                // Also update the seller in the main list
                setSellers(sellers.map(s => s._id === editingSeller._id ? { ...s, commission: editingSeller.commission } : s));
                setSuccessMessage('Commission updated successfully');
                setTimeout(() => setSuccessMessage(''), 3000);
            }
        } catch (error) {
            console.error('Error updating commission:', error);
            setError('Failed to update commission');
            setTimeout(() => setError(''), 3000);
        } finally {
            setIsUpdatingCommission(false);
        }
    };

    const handleApprove = async (id: string) => {
        const sellerId = id;
        if (!sellerId) return;

        try {
            const response = await updateSellerStatus(sellerId, 'Approved');
            if (response.success) {
                // Update local state
                setSellers(prevSellers =>
                    prevSellers.map(seller =>
                        seller._id === sellerId
                            ? { ...seller, status: 'Approved', needApproval: false }
                            : seller
                    )
                );
                setSuccessMessage('Seller has been approved.');
                setIsEditModalOpen(false);
                setEditingSeller(null);
                setTimeout(() => setSuccessMessage(''), 3000);
            } else {
                setError('Failed to approve seller. Please try again.');
            }
        } catch (err: any) {
            console.error('Error approving seller:', err);
            setError(err.response?.data?.message || 'Failed to approve seller. Please try again.');
        }
    };

    const handleReject = async (id: string) => {
        const sellerId = id;
        if (!sellerId) return;

        const reason = window.prompt('Enter rejection reason (mandatory):');
        if (reason === null) return; // User cancelled
        if (!reason.trim()) {
            setError('Rejection reason is required.');
            return;
        }

        try {
            const response = await updateSellerStatus(sellerId, 'Rejected', reason);
            if (response.success) {
                // Update local state
                setSellers(prevSellers =>
                    prevSellers.map(seller =>
                        seller._id === sellerId
                            ? { ...seller, status: 'Rejected', needApproval: false, rejectionReason: reason }
                            : seller
                    )
                );
                setSuccessMessage('Seller has been rejected.');
                setIsEditModalOpen(false);
                setEditingSeller(null);
                setTimeout(() => setSuccessMessage(''), 3000);
            } else {
                setError('Failed to reject seller. Please try again.');
            }
        } catch (err: any) {
            console.error('Error rejecting seller:', err);
            setError(err.response?.data?.message || 'Failed to reject seller. Please try again.');
        }
    };

    const handleCloseEditModal = () => {
        setIsEditModalOpen(false);
        setEditingSeller(null);
    };

    const handleDelete = async (id: string) => {
        const sellerId = id;
        if (!sellerId) return;

        if (window.confirm('Are you sure you want to delete this seller?')) {
            try {
                const response = await deleteSeller(sellerId);
                if (response.success) {
                    // Remove from local state
                    setSellers(prevSellers => prevSellers.filter(seller => seller._id !== sellerId));
                    setSuccessMessage('Seller deleted successfully.');
                    setTimeout(() => setSuccessMessage(''), 3000);
                } else {
                    setError('Failed to delete seller. Please try again.');
                }
            } catch (err: any) {
                console.error('Error deleting seller:', err);
                setError(err.response?.data?.message || 'Failed to delete seller. Please try again.');
            }
        }
    };

    const handleViewCategories = (seller: Seller) => {
        setSelectedSeller(seller);
        setIsModalOpen(true);
    };

    const handleCloseModal = () => {
        setIsModalOpen(false);
        setSelectedSeller(null);
    };

    const handleImagePreview = (imageUrl: string) => {
        // Stored paths are relative (/uploads/...): resolve against the API host,
        // otherwise the browser looks for them on the frontend domain.
        setPreviewImage(getImageUrl(imageUrl));
        setIsPreviewModalOpen(true);
    };

    const handleClosePreviewModal = () => {
        setIsPreviewModalOpen(false);
        setPreviewImage(null);
    };

    return (
        <div className="flex flex-col h-full bg-gray-50">
            {/* Page Content */}
            <div className="flex-1 p-6">
                {/* Main Panel */}
                <div className="bg-white rounded-lg shadow-sm border border-neutral-200">
                    {/* Header */}
                    <div className="bg-teal-600 text-white px-6 py-4 rounded-t-lg">
                        <h2 className="text-lg font-semibold">View Seller List</h2>
                    </div>

                    {/* Error Message */}
                    {error && (
                        <div className="p-4 bg-red-50 border-l-4 border-red-500 text-red-700 flex items-center justify-between">
                            <p className="text-sm">{error}</p>
                            <button
                                onClick={() => setError('')}
                                className="text-red-700 hover:text-red-900 ml-4 text-lg font-bold"
                                type="button"
                            >
                                ×
                            </button>
                        </div>
                    )}
                    {/* Success Message */}
                    {successMessage && (
                        <div className="p-4 bg-green-50 border-l-4 border-green-500 text-green-700 flex items-center justify-between">
                            <p className="text-sm">{successMessage}</p>
                            <button
                                onClick={() => setSuccessMessage('')}
                                className="text-green-700 hover:text-green-900 ml-4 text-lg font-bold"
                                type="button"
                            >
                                ×
                            </button>
                        </div>
                    )}

                    {/* Loading State */}
                    {loading && (
                        <div className="p-8 text-center">
                            <p className="text-neutral-600">Loading sellers...</p>
                        </div>
                    )}

                    {/* Controls */}
                    <div className="p-4 border-b border-neutral-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div className="flex items-center gap-2">
                            <span className="text-sm text-neutral-600">Show</span>
                            <select
                                value={rowsPerPage}
                                onChange={(e) => {
                                    setRowsPerPage(Number(e.target.value));
                                    setCurrentPage(1);
                                }}
                                className="bg-white border border-neutral-300 rounded py-1.5 px-3 text-sm focus:ring-1 focus:ring-teal-500 focus:outline-none cursor-pointer"
                            >
                                <option value={10}>10</option>
                                <option value={20}>20</option>
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                            </select>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <button
                                    onClick={() => setIsExportOpen(!isExportOpen)}
                                    className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-3 sm:px-4 py-2 rounded text-xs sm:text-sm font-medium transition-colors w-full sm:w-auto">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0"><path d="M21 15V19C21 20.1046 20.1046 21 19 21H5C3.89543 21 3 20.1046 3 19V15M7 10L12 15M12 15L17 10M12 15V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                    Export
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 9L12 15L18 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                </button>
                                {isExportOpen && (
                                    <div className="absolute right-0 top-full mt-1 w-32 bg-white rounded-md shadow-2xl z-50 border border-neutral-200 overflow-hidden">
                                        <button
                                            onClick={() => { setIsExportOpen(false); handleExport(); }}
                                            className="w-full text-left px-4 py-2 text-sm text-neutral-700 hover:bg-green-50 hover:text-green-700"
                                        >
                                            CSV
                                        </button>
                                        <button
                                            onClick={() => { setIsExportOpen(false); handleExport(); }}
                                            className="w-full text-left px-4 py-2 text-sm text-neutral-700 hover:bg-green-50 hover:text-green-700 border-t border-neutral-100"
                                        >
                                            Excel
                                        </button>
                                        <button
                                            onClick={() => { setIsExportOpen(false); window.print(); }}
                                            className="w-full text-left px-4 py-2 text-sm text-neutral-700 hover:bg-green-50 hover:text-green-700 border-t border-neutral-100"
                                        >
                                            PDF / Print
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div className="relative">
                                <input
                                    type="text"
                                    className="px-3 py-1.5 bg-neutral-100 border-none rounded text-sm focus:ring-1 focus:ring-teal-500 w-48"
                                    value={searchTerm}
                                    onChange={(e) => {
                                        setSearchTerm(e.target.value.trimStart());
                                        setCurrentPage(1);
                                    }}
                                    placeholder="Search:"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Table */}
                    {!loading && (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-neutral-50 text-xs font-bold text-neutral-800 border-b border-neutral-200">
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('id')}
                                        >
                                            <div className="flex items-center">
                                                Id <SortIcon column="id" />
                                            </div>
                                        </th>
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('name')}
                                        >
                                            <div className="flex items-center">
                                                Name <SortIcon column="name" />
                                            </div>
                                        </th>
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('storeName')}
                                        >
                                            <div className="flex items-center">
                                                Store Name <SortIcon column="storeName" />
                                            </div>
                                        </th>
                                        <th className="p-4">
                                            Contact
                                        </th>
                                        <th className="p-4">
                                            Logo
                                        </th>
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('balance')}
                                        >
                                            <div className="flex items-center">
                                                Balance <SortIcon column="balance" />
                                            </div>
                                        </th>
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('commission')}
                                        >
                                            <div className="flex items-center">
                                                Commission <SortIcon column="commission" />
                                            </div>
                                        </th>
                                        <th className="p-4">
                                            Model
                                        </th>
                                        <th className="p-4">
                                            Category
                                        </th>
                                        <th
                                            className="p-4 cursor-pointer hover:bg-neutral-100 transition-colors"
                                            onClick={() => handleSort('status')}
                                        >
                                            <div className="flex items-center">
                                                Status <SortIcon column="status" />
                                            </div>
                                        </th>
                                        <th className="p-4">
                                            Need Approval?
                                        </th>
                                        <th className="p-4">
                                            Action
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {displayedSellers.map((seller) => (
                                        <tr key={seller._id} className="hover:bg-neutral-50 transition-colors text-sm text-neutral-700 border-b border-neutral-200">
                                            <td className="p-4 align-middle">{seller.id}</td>
                                            <td className="p-4 align-middle">{seller.name}</td>
                                            <td className="p-4 align-middle">{seller.storeName}</td>
                                            <td className="p-4 align-middle">
                                                <div className="text-xs">
                                                    <div>{seller.phone}</div>
                                                    <div className="text-neutral-500">{seller.email}</div>
                                                </div>
                                            </td>
                                            <td className="p-4 align-middle">
                                                <img
                                                    src={(seller.logo && seller.logo.trim() !== '') ? getImageUrl(seller.logo) : FALLBACK_LOGO}
                                                    alt={seller.storeName}
                                                    className="w-10 h-10 object-cover rounded cursor-pointer hover:opacity-80 transition-opacity"
                                                    loading="lazy"
                                                    onClick={() => (seller.logo && seller.logo.trim() !== '') && handleImagePreview(seller.logo)}
                                                    onError={(e) => {
                                                        const img = e.currentTarget;
                                                        if (img.dataset.fallbackApplied === 'true') return;
                                                        img.dataset.fallbackApplied = 'true';
                                                        img.src = FALLBACK_LOGO;
                                                    }}
                                                />
                                            </td>
                                            <td className="p-4 align-middle">{seller.balance.toFixed(2)}</td>
                                            <td className="p-4 align-middle">{seller.commission > 0 ? `${seller.commission.toFixed(2)}%` : seller.businessModel === 'Subscription' && seller.subscriptionStatus === 'Active' ? '0% (Subscription)' : 'Global rate'}</td>
                                            <td className="p-4 align-middle">
                                                <div className="flex flex-col gap-1">
                                                    <span className={`inline-flex w-max items-center px-2 py-0.5 rounded text-xs font-medium ${
                                                        seller.businessModel === 'Subscription' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-800'
                                                    }`}>
                                                        {seller.businessModel || 'Commission'}
                                                    </span>
                                                    {seller.businessModel === 'Subscription' && (
                                                        <span className={`inline-flex w-max items-center px-2 py-0.5 rounded text-[10px] font-medium ${
                                                            seller.subscriptionStatus === 'Active' ? 'bg-green-100 text-green-700' :
                                                            seller.subscriptionStatus === 'Expired' ? 'bg-red-100 text-red-700' :
                                                            'bg-orange-100 text-orange-700'
                                                        }`}>
                                                            {seller.subscriptionStatus || 'None'}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="p-4 align-middle">
                                                <button
                                                    onClick={() => handleViewCategories(seller)}
                                                    className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white whitespace-nowrap text-xs font-medium rounded transition-colors flex items-center gap-1"
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                                        <circle cx="12" cy="12" r="3"></circle>
                                                    </svg>
                                                    View ({seller.categories.length})
                                                </button>
                                            </td>
                                            <td className="p-4 align-middle">
                                                <div className="flex flex-col items-start gap-1.5">
                                                    <span className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium ${seller.status === 'Approved'
                                                            ? 'bg-green-100 text-green-800'
                                                            : seller.status === 'Pending'
                                                                ? 'bg-yellow-100 text-yellow-800'
                                                                : 'bg-red-100 text-red-800'
                                                        }`}>
                                                        {seller.status}
                                                    </span>
                                                    {seller.documentReview && (
                                                        <span
                                                            className="inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-100 text-orange-800"
                                                            title={`Changed: ${(seller.documentReview.changedFields || []).join(', ')}`}
                                                        >
                                                            Docs updated
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="p-4 align-middle">
                                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${seller.needApproval
                                                        ? 'bg-pink-100 text-pink-800'
                                                        : 'bg-pink-100 text-pink-800'
                                                    }`}>
                                                    {seller.needApproval ? 'Yes' : 'No'}
                                                </span>
                                            </td>
                                            <td className="p-4 align-middle">
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        onClick={() => setViewingSellerId(seller._id)}
                                                        className="p-1.5 text-blue-600 hover:bg-blue-50 rounded transition-colors"
                                                        title="View Details"
                                                        aria-label="View Details"
                                                    >
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                                            <circle cx="12" cy="12" r="3"></circle>
                                                        </svg>
                                                    </button>
                                                    {seller.status === 'Blocked' ? (
                                                        <button
                                                            onClick={() => handleUnblock(seller._id)}
                                                            disabled={isUnblocking}
                                                            className="p-1.5 text-green-600 hover:bg-green-50 rounded transition-colors"
                                                            title="Unblock Seller"
                                                        >
                                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                                                <polyline points="22 4 12 14.01 9 11.01"></polyline>
                                                            </svg>
                                                        </button>
                                                    ) : (
                                                        <button
                                                            onClick={() => handleBlockClick(seller._id)}
                                                            className="p-1.5 text-orange-600 hover:bg-orange-50 rounded transition-colors"
                                                            title="Block Seller"
                                                        >
                                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                                <circle cx="12" cy="12" r="10"></circle>
                                                                <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
                                                            </svg>
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => handleEdit(seller._id)}
                                                        className="p-1.5 text-teal-600 hover:bg-teal-50 rounded transition-colors"
                                                        title="Edit"
                                                    >
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                                        </svg>
                                                    </button>
                                                    <button
                                                        onClick={() => handleDelete(seller._id)}
                                                        className="p-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
                                                        title="Delete"
                                                    >
                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <polyline points="3 6 5 6 21 6"></polyline>
                                                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                                        </svg>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {displayedSellers.length === 0 && (
                                        <tr>
                                            <td colSpan={11} className="p-8 text-center text-neutral-400">
                                                No sellers found.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Pagination Footer */}
                    {!loading && (
                        <div className="px-4 sm:px-6 py-3 border-t border-neutral-200 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-0">
                            <div className="text-xs sm:text-sm text-neutral-700">
                                Showing {startIndex + 1} to {Math.min(endIndex, filteredSellers.length)} of {filteredSellers.length} entries
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                                    disabled={currentPage === 1}
                                    className={`p-2 border border-teal-600 rounded ${currentPage === 1
                                            ? 'text-neutral-400 cursor-not-allowed bg-neutral-50'
                                            : 'text-teal-600 hover:bg-teal-50'
                                        }`}
                                    aria-label="Previous page"
                                >
                                    <svg
                                        width="16"
                                        height="16"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path
                                            d="M15 18L9 12L15 6"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    </svg>
                                </button>
                                <button
                                    className="px-3 py-1.5 border border-teal-600 bg-teal-600 text-white rounded font-medium text-sm"
                                >
                                    {currentPage}
                                </button>
                                <button
                                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                                    disabled={currentPage === totalPages}
                                    className={`p-2 border border-teal-600 rounded ${currentPage === totalPages
                                            ? 'text-neutral-400 cursor-not-allowed bg-neutral-50'
                                            : 'text-teal-600 hover:bg-teal-50'
                                        }`}
                                    aria-label="Next page"
                                >
                                    <svg
                                        width="16"
                                        height="16"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path
                                            d="M9 18L15 12L9 6"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Footer */}
            <footer className="text-center py-4 text-sm text-neutral-600 border-t border-neutral-200 bg-white">
                Copyright © 2026. Developed By{' '}
                <a href="#" className="text-blue-600 hover:underline">vrushahi e-Commerce</a>
            </footer>

            {/* Categories Modal */}
            {isModalOpen && selectedSeller && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50" onClick={handleCloseModal}>
                    <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
                        {/* Modal Header */}
                        <div className="bg-teal-600 text-white px-6 py-4 rounded-t-lg flex items-center justify-between">
                            <div>
                                <h3 className="text-lg font-semibold">Categories</h3>
                                <p className="text-sm text-teal-100 mt-1">{selectedSeller.storeName} - {selectedSeller.name}</p>
                            </div>
                            <button
                                onClick={handleCloseModal}
                                className="text-white hover:text-teal-200 transition-colors p-1"
                                aria-label="Close modal"
                            >
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="18" y1="6" x2="6" y2="18"></line>
                                    <line x1="6" y1="6" x2="18" y2="18"></line>
                                </svg>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 overflow-y-auto flex-1">
                            {selectedSeller.categories.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {selectedSeller.categories.map((category, index) => (
                                        <div
                                            key={index}
                                            className="flex items-center gap-2 px-4 py-3 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors"
                                        >
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-teal-600 flex-shrink-0">
                                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                                <polyline points="22 4 12 14.01 9 11.01"></polyline>
                                            </svg>
                                            <span className="text-sm font-medium text-teal-900">{category}</span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="text-center py-8 text-neutral-400">
                                    <p>No categories assigned to this seller.</p>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="px-6 py-4 border-t border-neutral-200 flex justify-end">
                            <button
                                onClick={handleCloseModal}
                                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded text-sm font-medium transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Seller Details Modal (read-only) */}
            {viewingSellerId && (
                <SellerDetailModal
                    sellerId={viewingSellerId}
                    onClose={() => setViewingSellerId(null)}
                    onEdit={() => {
                        handleEdit(viewingSellerId);
                        setViewingSellerId(null);
                    }}
                    onImagePreview={handleImagePreview}
                />
            )}

            {/* Edit Seller Modal */}
            {isEditModalOpen && editingSeller && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black bg-opacity-50" onClick={handleCloseEditModal}>
                    <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
                        {/* Modal Header */}
                        <div className="bg-teal-600 text-white px-6 py-4 rounded-t-lg flex items-center justify-between">
                            <div>
                                <h3 className="text-lg font-semibold">Edit Seller - {editingSeller.name}</h3>
                                <p className="text-sm text-teal-100 mt-1">View and manage seller details</p>
                            </div>
                            <button
                                onClick={handleCloseEditModal}
                                className="text-white hover:text-teal-200 transition-colors p-1"
                                aria-label="Close modal"
                            >
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="18" y1="6" x2="6" y2="18"></line>
                                    <line x1="6" y1="6" x2="18" y2="18"></line>
                                </svg>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 overflow-y-auto flex-1 thin-scrollbar">

                            <div className="space-y-6">
                                {/* Status Badge */}
                                <div className="flex items-center justify-between">
                                    <div>
                                        <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${editingSeller.status === 'Approved'
                                                ? 'bg-green-100 text-green-800'
                                                : editingSeller.status === 'Pending'
                                                    ? 'bg-yellow-100 text-yellow-800'
                                                    : 'bg-red-100 text-red-800'
                                            }`}>
                                            Status: {editingSeller.status}
                                        </span>
                                    </div>
                                    {editingSeller.status === 'Pending' && (
                                        <div className="flex gap-2">
                                            <button
                                                onClick={() => handleApprove(editingSeller._id)}
                                                className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <polyline points="20 6 9 17 4 12"></polyline>
                                                </svg>
                                                Approve
                                            </button>
                                            <button
                                                onClick={() => handleReject(editingSeller._id)}
                                                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
                                            >
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <line x1="18" y1="6" x2="6" y2="18"></line>
                                                    <line x1="6" y1="6" x2="18" y2="18"></line>
                                                </svg>
                                                Reject
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Basic Information */}
                                <div className="bg-neutral-50 rounded-lg p-4">
                                    <h4 className="text-sm font-semibold text-neutral-700 mb-3">Basic Information</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-xs text-neutral-500">Seller Name</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.name}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Store Name</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.storeName}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Email</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.email}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Phone</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.phone}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Business Categories</label>
                                            <div className="flex flex-wrap gap-1 mt-1">
                                                {editingSeller.categories && editingSeller.categories.length > 0 ? (
                                                    editingSeller.categories.map((category, index) => (
                                                        <span
                                                            key={index}
                                                            className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 uppercase tracking-tight"
                                                        >
                                                            {category}
                                                        </span>
                                                    ))
                                                ) : (
                                                    <p className="text-sm font-medium text-neutral-900">N/A</p>
                                                )}
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500 mb-1 block">Commission (%)</label>
                                            <div className="flex gap-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.01"
                                                    key={editingSeller._id}
                                                    defaultValue={editingSeller.commission || ''}
                                                    placeholder="Global rate"
                                                    onChange={(e) => setEditingSeller({ ...editingSeller, commission: parseFloat(e.target.value) || 0 })}
                                                    className="w-full px-2 py-1 border border-neutral-300 rounded text-sm focus:ring-teal-500 focus:border-teal-500"
                                                />
                                                <button
                                                    onClick={handleUpdateCommission}
                                                    disabled={isUpdatingCommission}
                                                    className="px-3 py-1 bg-teal-600 text-white rounded text-xs font-medium hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                                                >
                                                    {isUpdatingCommission ? '...' : 'Save'}
                                                </button>
                                            </div>
                                            <p className="mt-1 text-xs text-neutral-500">Leave empty to use the global rate. Category rates come first.</p>
                                        </div>
                                    </div>
                                    <div className="mt-4 pt-4 border-t border-neutral-200">
                                        <dl className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <dt className="text-sm font-medium text-neutral-500">Business Model</dt>
                                                <dd className="mt-1 text-sm text-neutral-900">{editingSeller.businessModel || 'Commission'}</dd>
                                            </div>
                                            {editingSeller.businessModel === 'Subscription' && (
                                                <div>
                                                    <dt className="text-sm font-medium text-neutral-500">Subscription Status</dt>
                                                    <dd className="mt-1 text-sm text-neutral-900">{editingSeller.subscriptionStatus || 'None'}</dd>
                                                </div>
                                            )}
                                        </dl>
                                    </div>
                                </div>

                                {/* Store Branding (banner, logo, description set by the seller) */}
                                <div className="bg-neutral-50 rounded-lg p-4">
                                    <h4 className="text-sm font-semibold text-neutral-700 mb-3">Store Branding</h4>
                                    <div>
                                        <label className="text-xs text-neutral-500 block mb-2">Store Banner</label>
                                        {editingSeller.storeBanner ? (
                                            <img
                                                src={getImageUrl(editingSeller.storeBanner)}
                                                alt="Store Banner"
                                                className="w-full h-40 md:h-48 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-90 transition-opacity"
                                                onClick={() => handleImagePreview(editingSeller.storeBanner!)}
                                            />
                                        ) : (
                                            <div className="flex items-center justify-center w-full h-24 bg-white border border-dashed border-neutral-300 rounded-lg text-sm text-neutral-400 italic">
                                                Seller has not uploaded a store banner
                                            </div>
                                        )}
                                    </div>
                                    <div className="mt-4 grid grid-cols-1 md:grid-cols-[auto,1fr] gap-4 items-start">
                                        <div>
                                            <label className="text-xs text-neutral-500 block mb-2">Store Logo</label>
                                            {editingSeller.logo && !editingSeller.logo.startsWith('/api/placeholder') ? (
                                                <img
                                                    src={getImageUrl(editingSeller.logo)}
                                                    alt="Store Logo"
                                                    className="w-24 h-24 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-90 transition-opacity"
                                                    onClick={() => handleImagePreview(editingSeller.logo!)}
                                                />
                                            ) : (
                                                <div className="flex items-center justify-center w-24 h-24 bg-white border border-dashed border-neutral-300 rounded-lg text-xs text-neutral-400 italic text-center p-2">
                                                    No logo
                                                </div>
                                            )}
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500 block mb-2">Store Description</label>
                                            <p className="text-sm text-neutral-900 whitespace-pre-line">
                                                {editingSeller.storeDescription || <span className="text-neutral-400 italic">No description</span>}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Address Information */}
                                <div className="bg-neutral-50 rounded-lg p-4">
                                    <h4 className="text-sm font-semibold text-neutral-700 mb-3">Address Information</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="md:col-span-2">
                                            <label className="text-xs text-neutral-500">Address</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.address || 'N/A'}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">City</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.city || 'N/A'}</p>
                                        </div>
                                        {editingSeller.searchLocation && (
                                            <div className="md:col-span-2">
                                                <label className="text-xs text-neutral-500">Location</label>
                                                <p className="text-sm font-medium text-neutral-900">{editingSeller.searchLocation}</p>
                                            </div>
                                        )}
                                        {(editingSeller.latitude || editingSeller.longitude) && (
                                            <div className="md:col-span-2 grid grid-cols-2 gap-4">
                                                <div>
                                                    <label className="text-xs text-neutral-500">Latitude</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.latitude || 'N/A'}</p>
                                                </div>
                                                <div>
                                                    <label className="text-xs text-neutral-500">Longitude</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.longitude || 'N/A'}</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Service Area Map */}
                                <div className="bg-neutral-50 rounded-lg p-4">
                                    <h4 className="text-sm font-semibold text-neutral-700 mb-3">Service Area Visualization</h4>
                                    {editingSeller.latitude && editingSeller.longitude ? (
                                        <div className="space-y-4">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                                                <div>
                                                    <label className="text-xs text-neutral-500 mb-1 block">Service Radius (km){maxSellerRadius !== null && ` - maximum ${maxSellerRadius} km`}</label>
                                                    <div className="flex gap-2">
                                                        <input
                                                            type="number"
                                                            min="0.1"
                                                            max={maxSellerRadius ?? 100}
                                                            step="0.1"
                                                            value={newRadius}
                                                            onChange={(e) => setNewRadius(parseFloat(e.target.value))}
                                                            className="w-full px-3 py-2 border border-neutral-300 rounded text-sm focus:ring-teal-500 focus:border-teal-500"
                                                        />
                                                        <button
                                                            onClick={handleUpdateRadius}
                                                            disabled={isUpdatingRadius || newRadius === editingSeller.serviceRadiusKm}
                                                            className="px-4 py-2 bg-teal-600 text-white rounded text-sm font-medium hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                                                        >
                                                            {isUpdatingRadius ? 'Updating...' : 'Update Radius'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="h-[300px] w-full">
                                                <SellerServiceMap
                                                    latitude={parseFloat(editingSeller.latitude)}
                                                    longitude={parseFloat(editingSeller.longitude)}
                                                    radiusKm={newRadius}
                                                    storeName={editingSeller.storeName}
                                                />
                                            </div>
                                            <p className="text-xs text-neutral-500 italic">
                                                * Adjust the radius above to see the service area change dynamically.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="p-8 text-center border-2 border-dashed border-neutral-200 rounded-lg">
                                            <p className="text-sm text-neutral-500">No coordinates available for this seller.</p>
                                            <p className="text-xs text-neutral-400 mt-1">Please update the seller's latitude and longitude to see the service map.</p>
                                        </div>
                                    )}
                                </div>

                                {/* Tax Information */}
                                {(editingSeller.panCard || editingSeller.taxName || editingSeller.taxNumber || editingSeller.gstNumber) && (
                                    <div className="bg-neutral-50 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-neutral-700 mb-3">Tax Information</h4>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {editingSeller.gstNumber && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">GST Number</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.gstNumber}</p>
                                                </div>
                                            )}
                                            {editingSeller.panCard && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">PAN Number</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.panCard}</p>
                                                </div>
                                            )}
                                            {editingSeller.taxName && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">Tax Name</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.taxName}</p>
                                                </div>
                                            )}
                                            {editingSeller.taxNumber && (
                                                <div className="md:col-span-2">
                                                    <label className="text-xs text-neutral-500">Tax Number</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.taxNumber}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Bank Information */}
                                {(editingSeller.accountName || editingSeller.bankName || editingSeller.accountNumber) && (
                                    <div className="bg-neutral-50 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-neutral-700 mb-3">Bank Information</h4>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {editingSeller.accountName && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">Account Name</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.accountName}</p>
                                                </div>
                                            )}
                                            {editingSeller.bankName && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">Bank Name</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.bankName}</p>
                                                </div>
                                            )}
                                            {editingSeller.branch && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">Branch</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.branch}</p>
                                                </div>
                                            )}
                                            {editingSeller.accountNumber && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">Account Number</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.accountNumber}</p>
                                                </div>
                                            )}
                                            {editingSeller.ifsc && (
                                                <div>
                                                    <label className="text-xs text-neutral-500">IFSC Code</label>
                                                    <p className="text-sm font-medium text-neutral-900">{editingSeller.ifsc}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Business Operations */}
                                {editingSeller.workingHours && (
                                    <div className="bg-neutral-50 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-neutral-700 mb-3">Business Operations</h4>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="text-xs text-neutral-500">Working Hours</label>
                                                <p className="text-sm font-medium text-neutral-900">
                                                    {editingSeller.workingHours.open} - {editingSeller.workingHours.close}
                                                </p>
                                            </div>
                                            <div>
                                                <label className="text-xs text-neutral-500">Working Days</label>
                                                <div className="flex flex-wrap gap-1 mt-1">
                                                    {editingSeller.workingHours.workingDays.map((day, i) => (
                                                        <span key={i} className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-[10px] font-bold">
                                                            {day.slice(0, 3)}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Re-verification after a document change */}
                                {editingSeller.documentReview && (
                                    <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-orange-800">Documents updated: re-verification required</h4>
                                        <p className="text-sm text-orange-700 mt-1">
                                            The seller changed <span className="font-semibold">{(editingSeller.documentReview.changedFields || []).join(', ') || 'their documents'}</span>
                                            {editingSeller.documentReview.requestedAt && ` on ${new Date(editingSeller.documentReview.requestedAt).toLocaleString()}`}.
                                            {' '}The store is hidden from customers until you approve it again. Review the documents below, then approve or reject.
                                        </p>
                                    </div>
                                )}

                                {/* Identity & Verification Documents */}
                                {(editingSeller.idProof || editingSeller.aadharDocument || editingSeller.aadharDocumentBack || editingSeller.panDocument || editingSeller.gstDocument || editingSeller.aadharNumber || editingSeller.profile || editingSeller.addressProof || editingSeller.fssaiLicNo || editingSeller.fssaiLicense || editingSeller.businessLicense || editingSeller.storeImage) && (
                                    <div className="bg-neutral-50 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-neutral-700 mb-3">Identity & Verification</h4>
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                                            {editingSeller.storeImage && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">Real Store Image</label>
                                                    {editingSeller.storeImage.endsWith('.pdf') ? (
                                                        <a href={getImageUrl(editingSeller.storeImage)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img 
                                                            src={getImageUrl(editingSeller.storeImage)} 
                                                            alt="Real Store Image" 
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                            onClick={() => handleImagePreview(editingSeller.storeImage!)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {editingSeller.businessLicense && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">Business License</label>
                                                    {editingSeller.businessLicense.endsWith('.pdf') ? (
                                                        <a href={getImageUrl(editingSeller.businessLicense)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img 
                                                            src={getImageUrl(editingSeller.businessLicense)} 
                                                            alt="Business License" 
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                            onClick={() => handleImagePreview(editingSeller.businessLicense!)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {editingSeller.profile && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">Owner Photo</label>
                                                    <img 
                                                        src={getImageUrl(editingSeller.profile)} 
                                                        alt="Owner" 
                                                        className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                        onClick={() => handleImagePreview(editingSeller.profile!)}
                                                    />
                                                </div>
                                            )}
                                            {editingSeller.aadharNumber && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">Aadhaar Number</label>
                                                    <div className="p-3 bg-white border border-neutral-200 rounded-lg">
                                                        <p className="text-sm font-bold text-neutral-800 tracking-wider">{editingSeller.aadharNumber.replace(/(\d{4})(?=\d)/g, '$1 ')}</p>
                                                        <p className="text-[10px] text-neutral-400 mt-1 uppercase font-bold tracking-widest">Aadhaar Number</p>
                                                    </div>
                                                </div>
                                            )}
                                            {([
                                                ['Aadhaar Card (Front)', editingSeller.aadharDocument],
                                                ['Aadhaar Card (Back)', editingSeller.aadharDocumentBack],
                                                ['PAN Card', editingSeller.panDocument],
                                                ['GST Certificate', editingSeller.gstDocument],
                                            ] as const).filter(([, doc]) => !!doc).map(([docLabel, doc]) => (
                                                <div key={docLabel}>
                                                    <label className="text-xs text-neutral-500 block mb-2">{docLabel}</label>
                                                    {doc!.toLowerCase().endsWith('.pdf') ? (
                                                        <a href={getImageUrl(doc)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img
                                                            src={getImageUrl(doc)}
                                                            alt={docLabel}
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity"
                                                            onClick={() => handleImagePreview(doc!)}
                                                        />
                                                    )}
                                                </div>
                                            ))}
                                            {editingSeller.idProof && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">ID Proof (Aadhar/PAN)</label>
                                                    {editingSeller.idProof.endsWith('.pdf') ? (
                                                        <a href={getImageUrl(editingSeller.idProof)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img 
                                                            src={getImageUrl(editingSeller.idProof)} 
                                                            alt="ID Proof" 
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                            onClick={() => handleImagePreview(editingSeller.idProof!)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {editingSeller.addressProof && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">Address Proof</label>
                                                    {editingSeller.addressProof.endsWith('.pdf') ? (
                                                        <a href={getImageUrl(editingSeller.addressProof)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img 
                                                            src={getImageUrl(editingSeller.addressProof)} 
                                                            alt="Address Proof" 
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                            onClick={() => handleImagePreview(editingSeller.addressProof!)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {editingSeller.fssaiLicense && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">FSSAI License</label>
                                                    {editingSeller.fssaiLicense.toLowerCase().endsWith('.pdf') ? (
                                                        <a href={getImageUrl(editingSeller.fssaiLicense)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center w-full h-32 bg-white border border-neutral-200 rounded-lg text-teal-600 hover:text-teal-700">
                                                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mb-2">
                                                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                                                <polyline points="14 2 14 8 20 8"></polyline>
                                                            </svg>
                                                            <span className="text-xs font-bold uppercase">View PDF</span>
                                                        </a>
                                                    ) : (
                                                        <img 
                                                            src={getImageUrl(editingSeller.fssaiLicense)} 
                                                            alt="FSSAI License" 
                                                            className="w-full h-32 object-cover rounded-lg border border-neutral-200 cursor-pointer hover:opacity-80 transition-opacity" 
                                                            onClick={() => handleImagePreview(editingSeller.fssaiLicense!)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {editingSeller.fssaiLicNo && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">FSSAI License Number</label>
                                                    <div className="p-3 bg-white border border-neutral-200 rounded-lg">
                                                        <p className="text-sm font-bold text-neutral-800">{editingSeller.fssaiLicNo}</p>
                                                        <p className="text-[10px] text-neutral-400 mt-1 uppercase font-bold tracking-widest">License Number</p>
                                                    </div>
                                                </div>
                                            )}
                                            {editingSeller.gstNumber && (
                                                <div>
                                                    <label className="text-xs text-neutral-500 block mb-2">GST Number</label>
                                                    <div className="p-3 bg-white border border-neutral-200 rounded-lg">
                                                        <p className="text-sm font-bold text-neutral-800">{editingSeller.gstNumber}</p>
                                                        <p className="text-[10px] text-neutral-400 mt-1 uppercase font-bold tracking-widest">GSTIN</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Settings */}
                                <div className="bg-neutral-50 rounded-lg p-4">
                                    <h4 className="text-sm font-semibold text-neutral-700 mb-3">Settings</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-xs text-neutral-500">Require Product Approval</label>
                                            <p className="text-sm font-medium text-neutral-900">
                                                {editingSeller.requireProductApproval ? 'Yes' : 'No'}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">View Customer Details</label>
                                            <p className="text-sm font-medium text-neutral-900">
                                                {editingSeller.viewCustomerDetails ? 'Yes' : 'No'}
                                            </p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Balance</label>
                                            <p className="text-sm font-medium text-neutral-900">₹{editingSeller.balance.toFixed(2)}</p>
                                        </div>
                                        <div>
                                            <label className="text-xs text-neutral-500">Categories Count</label>
                                            <p className="text-sm font-medium text-neutral-900">{editingSeller.categories.length} categories</p>
                                        </div>
                                    </div>
                                </div>

                                {/* Categories */}
                                {editingSeller.categories.length > 0 && (
                                    <div className="bg-neutral-50 rounded-lg p-4">
                                        <h4 className="text-sm font-semibold text-neutral-700 mb-3">Categories</h4>
                                        <div className="flex flex-wrap gap-2">
                                            {editingSeller.categories.map((category, index) => (
                                                <span
                                                    key={index}
                                                    className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-teal-100 text-teal-800"
                                                >
                                                    {category}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="px-6 py-4 border-t border-neutral-200 flex justify-end gap-2">
                            <button
                                onClick={handleCloseEditModal}
                                className="px-4 py-2 bg-neutral-200 hover:bg-neutral-300 text-neutral-700 rounded text-sm font-medium transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Image Preview Modal */}
            {isPreviewModalOpen && previewImage && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black bg-opacity-90 transition-opacity duration-300" onClick={handleClosePreviewModal}>
                    <div className="relative max-w-5xl w-full mx-4 flex flex-col items-center justify-center" onClick={(e) => e.stopPropagation()}>
                        <button
                            onClick={handleClosePreviewModal}
                            className="absolute -top-12 right-0 text-white hover:text-gray-300 transition-colors bg-white/10 hover:bg-white/20 p-2 rounded-full backdrop-blur-sm"
                            aria-label="Close preview"
                        >
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                            </svg>
                        </button>
                        
                        <div className="bg-white p-2 rounded-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-300">
                            <img
                                src={previewImage}
                                alt="Document Preview"
                                className="max-w-full max-h-[85vh] object-contain rounded-md"
                            />
                        </div>
                        
                        <div className="mt-4 flex gap-4">
                            <a
                                href={previewImage}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => {
                                    // Cross-origin file: the download attribute is ignored, so save via blob
                                    e.preventDefault();
                                    downloadFile(previewImage);
                                }}
                                className="px-6 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-full text-sm font-semibold transition-all hover:scale-105 active:scale-95 flex items-center gap-2 shadow-lg"
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                    <polyline points="7 10 12 15 17 10"></polyline>
                                    <line x1="12" y1="15" x2="12" y2="3"></line>
                                </svg>
                                Download Document
                            </a>
                            <button
                                onClick={handleClosePreviewModal}
                                className="px-6 py-2 bg-white/20 hover:bg-white/30 text-white border border-white/50 rounded-full text-sm font-semibold transition-all backdrop-blur-md"
                            >
                                Close Preview
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Block Modal */}
            {isBlockModalOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={handleCloseBlockModal}>
                    <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 overflow-hidden" onClick={(e) => e.stopPropagation()}>
                        <div className="p-6">
                            <h3 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-orange-600">
                                    <circle cx="12" cy="12" r="10"></circle>
                                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
                                </svg>
                                Block Seller
                            </h3>
                            <p className="text-sm text-gray-600 mb-4">
                                Please provide a reason for blocking this seller. They will receive a notification and won't be able to access their dashboard.
                            </p>
                            <textarea
                                value={blockReason}
                                onChange={(e) => setBlockReason(e.target.value)}
                                placeholder="Enter block reason..."
                                className="w-full px-3 py-2 border border-gray-300 rounded-lg min-h-[100px] focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                            />
                        </div>
                        <div className="bg-gray-50 px-6 py-4 flex justify-end gap-3 rounded-b-lg">
                            <button
                                onClick={handleCloseBlockModal}
                                disabled={isBlocking}
                                className="px-4 py-2 bg-white text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 font-medium transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={submitBlock}
                                disabled={isBlocking || !blockReason.trim()}
                                className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-50 font-medium transition-colors flex items-center gap-2"
                            >
                                {isBlocking ? 'Blocking...' : 'Block Seller'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

