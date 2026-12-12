import { useEffect, useState, useRef, useMemo } from 'react';
import { getImageUrl } from "../../services/api/uploadService";
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation as useAppLocation } from '../../hooks/useLocation';
import { getStoreDetails } from '../../services/api/customerStoreService';
import ProductCard from './components/ProductCard';
import PageLoader from '../../components/PageLoader';
import FilterModal from './components/FilterModal';
import SortModal from './components/SortModal';
import NoProductsFound from './components/NoProductsFound';
import CartIconButton from '../../components/CartIconButton';


export default function SellerStore() {
    const { sellerId } = useParams<{ sellerId: string }>();
    const navigate = useNavigate();
    const { location } = useAppLocation();
    
    const [loading, setLoading] = useState(true);
    const [storeData, setStoreData] = useState<any>(null);
    const [activeCategory, setActiveCategory] = useState<string>('');
    const [scrolled, setScrolled] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    
    // Filter & Sort State
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [isSortOpen, setIsSortOpen] = useState(false);
    const [appliedFilters, setAppliedFilters] = useState<{ categories: string[], brands: string[] }>({
        categories: [],
        brands: []
    });
    const [appliedSort, setAppliedSort] = useState('relevance');
    
    // Available Filter Options (Categories/Brands)
    const [initialCategories, setInitialCategories] = useState<{ id: string, name: string }[]>([]);
    const [initialBrands, setInitialBrands] = useState<{ id: string, name: string }[]>([]);

    const categoryRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});

    useEffect(() => {
        const handleScroll = () => {
            setScrolled(window.scrollY > 50);
        };
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    useEffect(() => {
        const fetchStoreDetails = async () => {
            try {
                if (!sellerId) return;
                setLoading(true);
                
                const response = await getStoreDetails(sellerId, {
                    latitude: location?.latitude,
                    longitude: location?.longitude,
                    categories: appliedFilters.categories,
                    brands: appliedFilters.brands,
                    sort: appliedSort
                });
                
                if (response.success) {
                    setStoreData(response.data);
                    
                    // Set default active category if not set
                    if (response.data.categories.length > 0 && !activeCategory) {
                        setActiveCategory(response.data.categories[0].id);
                    }

                    // Store all available filter options on first load
                    if (initialCategories.length === 0) {
                        setInitialCategories(response.data.categories.map(c => ({ id: c.id, name: c.name })));
                        
                        // Extract unique brands from all products
                        const brandsMap: { [key: string]: string } = {};
                        response.data.allProducts.forEach(p => {
                            if (p.brand && p.brand._id) {
                                brandsMap[p.brand._id] = p.brand.name;
                            }
                        });
                        setInitialBrands(Object.entries(brandsMap).map(([id, name]) => ({ id, name })));
                    }
                }
            } catch (error) {
                console.error("Failed to fetch store details:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchStoreDetails();
    }, [sellerId, location, appliedFilters, appliedSort]);

    const scrollToCategory = (categoryId: string) => {
        setActiveCategory(categoryId);
        const element = categoryRefs.current[categoryId];
        if (element) {
            const yOffset = window.innerWidth >= 768 ? -150 : -180; // fixed nav + sticky filter bar
            const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset;
            window.scrollTo({ top: y, behavior: 'smooth' });
        }
    };

    // Local search filtering (additive to backend filtering)
    const filteredCategories = useMemo(() => {
        if (!storeData?.categories) return [];
        
        const query = searchQuery.toLowerCase().trim();
        if (!query) return storeData.categories;

        return storeData.categories.map((cat: any) => ({
            ...cat,
            products: cat.products.filter((p: any) => {
                const name = (p.productName || p.name || '').toLowerCase();
                const description = (p.description || p.productDescription || '').toLowerCase();
                const brand = (p.brand?.name || '').toLowerCase();
                return name.includes(query) || description.includes(query) || brand.includes(query);
            })
        })).filter((cat: any) => cat.products.length > 0);
    }, [storeData?.categories, searchQuery]);

    if (loading && !storeData) return <PageLoader />;
    if (!storeData) return <div className="p-10 text-center">Store not found</div>;

    const { seller } = storeData;

    return (
        <div className="min-h-screen bg-neutral-50 pb-20 md:pb-8 pt-[52px] md:pt-[76px] transition-all duration-300">
            {/* Premium Top Navigation Bar - Responsive */}
            <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 bg-white ${
                scrolled ? 'shadow-md py-1.5 md:py-2' : 'border-b border-gray-100 py-2 md:py-3'
            }`}>
                <div className="max-w-[1760px] mx-auto px-4 md:px-8 flex items-center gap-3 md:gap-6">
                    <button 
                        onClick={() => navigate(-1)}
                        className="shrink-0 w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all bg-gray-100 text-gray-900 border border-gray-200 hover:bg-gray-200 hover:border-gray-300 active:scale-95"
                        aria-label="Go back"
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>

                    {/* Store identity - desktop only */}
                    <div className="hidden md:flex items-center gap-3 min-w-0 shrink-0 max-w-[260px]">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-neutral-100 border border-neutral-200 shrink-0 flex items-center justify-center">
                            {seller?.logo ? (
                                <img src={getImageUrl(seller.logo)} alt={seller.storeName} className="w-full h-full object-cover" />
                            ) : (
                                <span className="text-base font-black text-neutral-400 uppercase">{seller?.storeName?.charAt(0)}</span>
                            )}
                        </div>
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-neutral-900 truncate leading-tight">{seller?.storeName}</p>
                            <p className="text-[11px] text-neutral-500 leading-tight">
                                {seller?.isShopOpen === false ? 'Closed' : 'Open now'}
                            </p>
                        </div>
                    </div>

                    <div className="flex-1 flex justify-center min-w-0">
                        <div className="relative w-full md:max-w-xl">
                            <input
                                type="text"
                                placeholder={`Search in ${seller?.storeName || 'Store'}...`}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full h-10 md:h-11 pl-11 pr-10 rounded-xl md:rounded-full text-sm focus:outline-none transition-all border bg-gray-50 border-gray-200 hover:border-gray-300 focus:bg-white focus:border-pink-300 focus:ring-2 focus:ring-pink-100 shadow-sm placeholder:text-gray-400"
                            />
                            <svg className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <circle cx="11" cy="11" r="8" />
                                <path d="m21 21-4.35-4.35" strokeLinecap="round" />
                            </svg>
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-gray-300 hover:bg-gray-400 text-white flex items-center justify-center transition-colors"
                                    aria-label="Clear search"
                                >
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                        <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                                    </svg>
                                </button>
                            )}
                        </div>
                    </div>

                    <CartIconButton 
                        className="shrink-0 bg-gray-100 hover:bg-gray-200 border border-gray-200 hover:border-gray-300 transition-colors"
                        iconColor="#171717"
                    />
                </div>
            </nav>

            {/* Store header: fixed-size banner + logo on the left, matching-height details on the right (desktop) */}
            <div className="max-w-[1760px] mx-auto md:px-8 md:mt-6 md:grid md:grid-cols-2 lg:grid-cols-[1.15fr_1fr] md:gap-6 md:items-stretch md:mb-8">

            {/* Left: Fixed-Size Store Background Banner & Logo */}
            <div className="relative group w-full h-[190px] sm:h-[220px] md:h-[280px] lg:h-[300px] bg-neutral-200 overflow-hidden md:rounded-3xl shadow-md border border-neutral-200/60">
                <img
                    src={(seller?.storeBanner || seller?.banner) ? getImageUrl(seller.storeBanner || seller.banner) : '/assets/default-store-banner.png'}
                    alt={`${seller.storeName} Banner`}
                    onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.endsWith('/assets/default-store-banner.png')) {
                            target.src = '/assets/default-store-banner.png';
                        }
                    }}
                    className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                />

                {/* Subtle gradient scrim for crisp contrast on any background image */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-black/25" />

                {/* Closed Store Overlay */}
                {seller.isShopOpen === false && (
                    <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-10">
                        <span className="bg-white/95 text-neutral-900 text-xs md:text-sm font-black px-4 py-1.5 rounded-full uppercase tracking-widest shadow-lg">
                            Currently Closed
                        </span>
                    </div>
                )}

                {/* Store Logo anchored inside bottom-left of fixed banner */}
                <div className="absolute bottom-3.5 left-4 md:bottom-5 md:left-5 z-20">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-full border-[3px] md:border-4 border-white bg-white shadow-xl overflow-hidden flex items-center justify-center transition-transform duration-500 group-hover:scale-105">
                        {seller.logo ? (
                            <img
                                src={getImageUrl(seller.logo)}
                                alt={seller.storeName}
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-2xl sm:text-3xl md:text-4xl font-black text-neutral-400 uppercase bg-gradient-to-br from-neutral-100 to-neutral-200">
                                {seller.storeName.charAt(0)}
                            </div>
                        )}
                    </div>
                </div>

                {/* Rating Overlay Pill */}
                <div className="absolute top-3.5 right-3.5 md:top-4 md:right-4 z-20">
                    <div className="bg-black/60 backdrop-blur-md border border-white/15 px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1.5">
                        <svg className="fill-[#ffb800] w-3.5 h-3.5 md:w-4 md:h-4" viewBox="0 0 24 24">
                            <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.27 5.82 21 7 14.14l-5-4.87 6.91-1.01L12 2z" />
                        </svg>
                        <span className="text-xs md:text-sm font-bold text-white leading-none">
                            {seller.rating && seller.rating > 0 ? Number(seller.rating).toFixed(1) : 'New'}
                        </span>
                        {seller.reviewsCount > 0 && (
                            <span className="text-[11px] font-medium text-white/75 leading-none">
                                ({seller.reviewsCount})
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* Right: Store details */}
            <div className="px-4 md:px-0 pt-3 md:pt-0 pb-2 md:pb-0 transition-all md:h-[280px] lg:h-[300px]">
                <div className="bg-white rounded-2xl md:rounded-3xl p-4 md:p-5 lg:p-6 shadow-sm border border-neutral-100 md:h-full flex flex-col justify-between gap-3">
                    <div>
                        <h1 className="text-xl md:text-2xl lg:text-[28px] font-extrabold text-neutral-900 tracking-tight leading-tight line-clamp-1 mb-1.5">
                            {seller.storeName}
                        </h1>
                        <p className="text-xs md:text-sm text-neutral-500 font-medium italic border-l-[3px] border-pink-300 pl-3 line-clamp-2 max-w-2xl">
                            "{seller.storeDescription || 'Premium quality, delivered instantly.'}"
                        </p>
                    </div>
                    
                    <div className="grid grid-cols-1 gap-2.5">
                        {/* Location & Distance */}
                        <div className="flex items-center gap-3 bg-neutral-50/80 px-3.5 py-2.5 md:px-4 md:py-3 rounded-2xl border border-neutral-100 hover:border-pink-100 transition-colors group">
                            <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-white flex items-center justify-center text-neutral-400 shadow-sm flex-shrink-0 group-hover:text-pink-500 transition-colors">
                                <svg className="w-4 h-4 md:w-5 md:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                                    <circle cx="12" cy="10" r="3" />
                                </svg>
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="text-xs md:text-sm font-bold text-neutral-700 truncate mb-0.5">
                                    {seller.address || 'Location Details'}
                                </p>
                                <div className="flex items-center gap-2.5">
                                    <span className="text-[10px] md:text-xs font-black text-emerald-600 uppercase tracking-wider">0.0 KM Nearby</span>
                                    <div className="w-1.5 h-1.5 rounded-full bg-neutral-300" />
                                    <span className="text-[10px] md:text-xs font-black text-sky-600 uppercase tracking-wider">{seller.deliveryTime || '24 MINS'}</span>
                                </div>
                            </div>
                        </div>

                        {/* Operating Hours */}
                        <div className="flex items-center gap-3 bg-pink-50/45 px-3.5 py-2.5 md:px-4 md:py-3 rounded-2xl border border-pink-100/60 hover:bg-pink-50/80 transition-colors group">
                            <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-white flex items-center justify-center text-[#ff3269] shadow-sm flex-shrink-0">
                                <svg className="w-4 h-4 md:w-5 md:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                    <circle cx="12" cy="12" r="10" />
                                    <path d="M12 6v6l4 2" />
                                </svg>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2.5 mb-0.5">
                                    <span className="text-xs md:text-sm font-black text-neutral-800">
                                        {seller.workingHours?.open || '09:00 AM'} — {seller.workingHours?.close || '09:00 PM'}
                                    </span>
                                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider ${
                                        seller.isShopOpen !== false ? 'bg-emerald-500 text-white shadow-sm' : 'bg-red-500 text-white shadow-sm'
                                    }`}>
                                        {seller.isShopOpen !== false ? 'Open' : 'Closed'}
                                    </span>
                                </div>
                                <p className="text-[10px] md:text-xs text-pink-500/80 font-bold uppercase tracking-widest truncate">
                                    {seller.workingHours?.workingDays?.length > 0 
                                        ? [...seller.workingHours.workingDays]
                                            .sort((a, b) => {
                                                const order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
                                                return order.indexOf(a) - order.indexOf(b);
                                            })
                                            .map((day: string) => day.slice(0, 3))
                                            .join(', ') 
                                        : 'Operational all week'}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            </div>

            {/* Filters and Sort Bar - Responsive */}
            <div className="sticky top-[52px] md:top-[76px] z-40 bg-white/80 backdrop-blur-lg shadow-sm border-b border-gray-100 transition-all">
                <div className="max-w-[1760px] mx-auto px-4 md:px-8 py-4 md:py-3 flex gap-3 overflow-x-auto hide-scrollbar scroll-smooth">
                    <button 
                        onClick={() => setIsFilterOpen(true)}
                        className={`flex items-center gap-2 px-6 py-3 rounded-2xl border shadow-sm text-sm md:text-base font-bold active:scale-95 transition-all whitespace-nowrap ${
                            appliedFilters.categories.length > 0 || appliedFilters.brands.length > 0
                            ? 'bg-pink-50 border-[#ff3269] text-[#ff3269]'
                            : 'bg-white border-gray-200 text-gray-700 hover:border-pink-200'
                        }`}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M4 6h16M4 12h16M4 18h7" strokeLinecap="round" />
                        </svg>
                        Filter {(appliedFilters.categories.length + appliedFilters.brands.length) > 0 && `(${(appliedFilters.categories.length + appliedFilters.brands.length)})`}
                        <svg className="text-gray-400 ml-1" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                    <button 
                        onClick={() => setIsSortOpen(true)}
                        className={`flex items-center gap-2 px-6 py-3 rounded-2xl border shadow-sm text-sm md:text-base font-bold active:scale-95 transition-all whitespace-nowrap ${
                            appliedSort !== 'relevance'
                            ? 'bg-pink-50 border-[#ff3269] text-[#ff3269]'
                            : 'bg-white border-gray-200 text-gray-700 hover:border-pink-200'
                        }`}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <circle cx="12" cy="12" r="3" />
                            <path d="M3 12h18M12 3v18" strokeLinecap="round" />
                        </svg>
                        Sort {appliedSort !== 'relevance' && `• ${appliedSort.charAt(0).toUpperCase() + appliedSort.slice(1)}`}
                        <svg className="text-gray-400 ml-1" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* Menu Sections - Expand the grid on desktop */}
            <div className="max-w-[1760px] mx-auto px-4 md:px-8 py-10 md:py-8">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-32">
                        <div className="w-16 h-16 border-4 border-pink-100 border-t-[#ff3269] rounded-full animate-spin" />
                    </div>
                ) : filteredCategories.length > 0 ? (
                    filteredCategories.map((cat: any) => (
                        <div 
                            key={cat.id} 
                            id={cat.id}
                            ref={(el) => (categoryRefs.current[cat.id] = el)}
                            className="mb-8 md:mb-10"
                        >
                            <div className="flex items-center justify-between mb-4 md:mb-6 px-1">
                                <h2 className="text-base md:text-xl font-bold text-neutral-800 uppercase tracking-tight flex items-center gap-3">
                                    {cat.name}
                                    <div className="h-1 md:h-1 w-8 md:w-16 bg-pink-100 rounded-full" />
                                </h2>
                                <span className="text-[9px] md:text-xs font-bold text-gray-400 bg-gray-50 border border-gray-100 px-2 py-1 md:px-4 md:py-1.5 rounded-lg uppercase tracking-tight">
                                    {cat.products.length} {cat.products.length === 1 ? 'Item' : 'Items'}
                                </span>
                            </div>
                            
                            <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-5 gap-3 md:gap-5">
                                {cat.products.map((product: any) => (
                                    <ProductCard 
                                        key={product.id} 
                                        product={product} 
                                        categoryStyle={true}
                                        showBadge={true}
                                        showHeartIcon={true}
                                    />
                                ))}
                            </div>
                        </div>
                    ))
                ) : (
                    <NoProductsFound />
                )}
            </div>

            {/* Modals */}
            <FilterModal 
                isOpen={isFilterOpen}
                onClose={() => setIsFilterOpen(false)}
                onApply={(newFilters) => setAppliedFilters(newFilters)}
                categories={initialCategories}
                brands={initialBrands}
                initialFilters={appliedFilters}
            />
            <SortModal 
                isOpen={isSortOpen}
                onClose={() => setIsSortOpen(false)}
                onSelect={(newSort) => setAppliedSort(newSort)}
                selectedOption={appliedSort}
            />
            

        </div>
    );
}
