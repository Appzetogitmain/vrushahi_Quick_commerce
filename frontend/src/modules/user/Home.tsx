import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import HomeHero from "./components/HomeHero";
import HomeBannerCarousel from "./components/HomeBannerCarousel";
import PromoStrip from "./components/PromoStrip";
import LowestPricesEver from "./components/LowestPricesEver";
import CategoryTileSection from "./components/CategoryTileSection";
import FeaturedThisWeek from "./components/FeaturedThisWeek";
import ProductCard from "./components/ProductCard";
import StoreCard from "./components/StoreCard";
import { getHomeContent } from "../../services/api/customerHomeService";
import { getHeaderCategoriesPublic } from "../../services/api/headerCategoryService";
import { useLocation } from "../../hooks/useLocation";
import { useLoading } from "../../context/LoadingContext";
import PageLoader from "../../components/PageLoader";
import ScrollHintBar from "../../components/ScrollHintBar";

import { useThemeContext } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";

export default function Home() {
  const navigate = useNavigate();
  const { location } = useLocation();
  const { activeCategory, setActiveCategory } = useThemeContext();
  const { startRouteLoading, stopRouteLoading } = useLoading();
  const activeTab = activeCategory; // mapping for existing code compatibility
  const setActiveTab = setActiveCategory;
  const contentRef = useRef<HTMLDivElement>(null);
  const nearbyStoresRef = useRef<HTMLDivElement>(null);
  const { user, isAuthenticated } = useAuth();

  // Get user's first name for personalization
  const firstName = isAuthenticated && user?.name 
    ? user.name.split(' ')[0] 
    : 'Friend';

  // State for dynamic data
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [homeData, setHomeData] = useState<any>({
    bestsellers: [],
    categories: [],
    homeSections: [], // Dynamic sections created by admin
    shops: [],
    nearbyStores: [],
    promoBanners: [],
    trending: [],
    cookingIdeas: [],
  });

  useEffect(() => {
    // Ignore a slow answer for a category the customer has already left
    let isCurrent = true;
    const fetchData = async () => {
      try {
        startRouteLoading();
        setLoading(true);
        setError(null);
        const response = await getHomeContent(
          activeTab,
          location?.latitude,
          location?.longitude,
        );
        if (!isCurrent) return;
        if (response.success && response.data) {
          setHomeData({ ...response.data, tab: activeTab });
        } else {
          setError("Failed to load content. Please try again.");
        }
      } catch (error) {
        console.error("Failed to fetch home content", error);
        if (isCurrent) setError("Network error. Please check your connection.");
      } finally {
        if (isCurrent) setLoading(false);
        stopRouteLoading();
      }
    };

    fetchData();

    // Preload PromoStrip data for all header categories in the background
    // This ensures instant loading when users switch tabs
    const preloadHeaderCategories = async () => {
      try {
        // Wait a bit after initial load to not interfere with main content
        await new Promise((resolve) => setTimeout(resolve, 1000));

        const headerCategories = await getHeaderCategoriesPublic(true);
        // Preload data for each header category (including 'all')
        const slugsToPreload = [
          "all",
          ...headerCategories.map((cat) => cat.slug),
        ];

        // Preload in batches to avoid overwhelming the network
        const batchSize = 2;
        for (let i = 0; i < slugsToPreload.length; i += batchSize) {
          const batch = slugsToPreload.slice(i, i + batchSize);
          await Promise.all(
            batch.map((slug) =>
              getHomeContent(
                slug,
                location?.latitude,
                location?.longitude,
                true,
                5 * 60 * 1000,
                true,
              ).catch((err) => {
                // Silently fail - this is just preloading
                console.debug(`Failed to preload data for ${slug}:`, err);
              }),
            ),
          );
          // Small delay between batches
          if (i + batchSize < slugsToPreload.length) {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
      } catch (error) {
        // Silently fail - preloading is optional
        console.debug("Failed to preload header categories:", error);
      }
    };

    preloadHeaderCategories();
    return () => {
      isCurrent = false;
    };
  }, [location?.latitude, location?.longitude, activeTab]);

  // Only the very first load replaces the page; switching category keeps the tabs in place
  if (loading && !homeData.tab) {
    return <PageLoader />; // Let the global IconLoader handle the initial loading state
  }

  // While another category loads, homeData still belongs to the previous one
  const isTabLoaded = homeData.tab === activeTab;
  const nearbyStores: any[] = isTabLoaded ? homeData.nearbyStores || [] : [];
  const categoryProducts: any[] = isTabLoaded ? homeData.categoryProducts || [] : [];
  const categoryName = (isTabLoaded && homeData.categoryName) || activeTab.replace(/-/g, " ");

  if (error && !loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-4 text-center">
        <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mb-4">
          <svg
            className="w-10 h-10 text-red-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
        </div>
        <h3 className="text-lg font-semibold text-gray-900 mb-2">
          Oops! Something went wrong
        </h3>
        <p className="text-gray-600 mb-6 max-w-xs">{error}</p>
        <button
          onClick={() => window.location.reload()}
          className="px-6 py-2 bg-purple-600 text-white rounded-full font-medium hover:bg-purple-700 transition-colors">
          Try Refreshing
        </button>
      </div>
    );
  }

  // Out of range: user has set a location but no store serves it.
  const outOfRange =
    !!location?.latitude &&
    activeTab === "all" && // a category without stores nearby says nothing about the area
    !loading &&
    !error &&
    Array.isArray(homeData?.nearbyStores) &&
    homeData.nearbyStores.length === 0;

  return (
    <div className="bg-white min-h-screen pb-20 md:pb-12" ref={contentRef}>
      {/* Hero Header with Gradient and Tabs */}
      <HomeHero activeTab={activeTab} onTabChange={setActiveTab} outOfRange={outOfRange} />

      <div className="max-w-[1760px] mx-auto">
        {/* Dynamic Banners Carousel */}
        {activeTab === "all" &&
          homeData.promoBanners &&
          homeData.promoBanners.length > 0 && (
            <HomeBannerCarousel banners={homeData.promoBanners} />
          )}

        {/* STORES NEAR YOU - Swiggy/Zomato Style */}
        {nearbyStores.length > 0 || (activeTab !== "all" && isTabLoaded) ? (
          <div className="mt-4 mb-2 md:mt-12 md:mb-6 px-4 md:px-10 lg:px-16">
            <div className="flex items-center justify-between mb-4 md:mb-8">
              <h2 className="text-lg md:text-2xl font-bold text-neutral-800 tracking-tight capitalize">
                {activeTab === "all" ? "Stores Near You" : `${categoryName} Stores Near You`}
              </h2>
              {nearbyStores.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate("/stores")}
                  aria-label="View all stores"
                  className="flex items-center gap-2 text-[#8b5cf6] font-bold text-xs md:text-base cursor-pointer hover:underline bg-violet-50 px-3 md:px-4 py-1.5 md:py-2 rounded-full transition-all hover:bg-violet-100 flex-shrink-0"
                >
                  <span>View All</span>
                  <svg 
                    width="16" 
                    height="16" 
                    viewBox="0 0 24 24" 
                    fill="none" 
                    stroke="currentColor" 
                    strokeWidth="3"
                  >
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </button>
              )}
            </div>
            
            {nearbyStores.length > 0 ? (
              <>
                <div
                  ref={nearbyStoresRef}
                  className="grid grid-flow-col auto-cols-[140px] md:auto-cols-[210px] lg:auto-cols-[230px] gap-3 md:gap-5 pb-4 items-stretch overflow-x-auto hide-scrollbar -mx-4 px-4 md:mx-0 md:px-0 scroll-smooth">
                  {nearbyStores.map((store: any) => (
                    <div key={store.id} className="h-full w-full">
                      <StoreCard store={store} />
                    </div>
                  ))}
                </div>
                {/* Tells people the row keeps going sideways. */}
                <ScrollHintBar
                  targetRef={nearbyStoresRef}
                  deps={[nearbyStores.length, activeTab]}
                  className="mb-2"
                />
              </>
            ) : (
              <div className="py-12 md:py-24 text-center bg-violet-50/20 rounded-[2.5rem] border-2 border-dashed border-violet-100/50 max-w-4xl mx-auto">
                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm text-2xl">🏪</div>
                <p className="text-base md:text-xl text-neutral-600 font-bold">No {categoryName} stores found nearby</p>
                <p className="text-[10px] md:text-sm text-neutral-400 mt-2 uppercase tracking-wider font-medium">Try switching to another category above!</p>
              </div>
            )}
          </div>
        ) : null}

        {/* LOWEST PRICES EVER Section - hidden when admin disabled it or it has no products */}
        {isTabLoaded && homeData.lowestPrices && homeData.lowestPrices.length > 0 ? (
          <div className="md:px-4 lg:px-8">
            <LowestPricesEver
              activeTab={activeTab}
              products={homeData.lowestPrices}
            />
          </div>
        ) : null}

        <div
          ref={contentRef}
          className="bg-white -mt-2 pt-1 space-y-6 md:space-y-16 md:pt-4">
          
          {/* Products of the selected category */}
          {activeTab !== "all" && isTabLoaded && (
            <div data-products-section className="mt-6 mb-6 md:mt-12 md:mb-12 px-4 md:px-10 lg:px-16">
              <h2 className="text-lg md:text-2xl font-bold text-neutral-800 mb-4 md:mb-6 tracking-tight capitalize">
                {categoryName}
              </h2>
              {categoryProducts.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4">
                  {categoryProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      showShareIcon={false}
                      product={product}
                      categoryStyle={true}
                      showBadge={true}
                      showPackBadge={false}
                      showStockInfo={true}
                    />
                  ))}
                </div>
              ) : (
                <div className="text-center py-12 bg-neutral-50 rounded-3xl">
                  <p className="text-base md:text-2xl font-bold text-neutral-500">No products found</p>
                  <p className="text-sm text-neutral-500 mt-2">Try selecting a different category from above</p>
                </div>
              )}
            </div>
          )}

          {/* Bestseller cards created by the admin */}
          {activeTab === "all" && isTabLoaded && homeData.bestsellers?.length > 0 && (
            <div className="mt-6 md:mt-0 md:px-4 lg:px-8">
              <CategoryTileSection
                title="Bestsellers"
                tiles={homeData.bestsellers.map((card: any) => ({
                  id: card.id,
                  categoryId: card.categoryId,
                  name: card.name,
                  productImages: card.productImages,
                  // Products besides the 4 pictured ones
                  productCount: Math.max(0, (card.productCount || 0) - 4),
                }))}
                columns={3}
                showProductCount={true}
              />
            </div>
          )}

          {/* Dynamic Home Sections */}
          {isTabLoaded && (activeTab === "all" || (homeData.homeSections && homeData.homeSections.length > 0)) && (
            <div className="md:px-4 lg:px-8">
              {homeData.homeSections && homeData.homeSections.length > 0 && (
                <div className="space-y-8 md:space-y-20">
                  {homeData.homeSections.map((section: any) => {
                    if (!section.data || section.data.length === 0) return null;

                    const sectionTitle = section.title?.toLowerCase().trim() || "";
                    if (
                      sectionTitle.includes("top category") || 
                      sectionTitle.includes("top categories") || 
                      sectionTitle.includes("bestseller") ||
                      sectionTitle.includes("bestsellers")
                    ) {
                      return null;
                    }

                    const columnCount = Number(section.columns) || 4;

                    if (
                      section.displayType === "products" &&
                      section.data &&
                      section.data.length > 0
                    ) {
                      const hasBackground = !!(section.backgroundImage || section.backgroundColor);

                      return (
                        <div key={section.id} className="relative mt-8 md:mt-0 mb-10 pb-2 overflow-hidden md:rounded-[3rem]">
                          {/* Split Background layer */}
                          {hasBackground && (
                            <div 
                              className="absolute top-0 left-0 w-full h-[200px] md:h-[280px]"
                              style={{
                                backgroundColor: section.backgroundColor || undefined,
                                backgroundImage: section.backgroundImage ? `url(${section.backgroundImage})` : undefined,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center top',
                                backgroundRepeat: 'no-repeat',
                              }}
                            />
                          )}

                          <div className="relative z-10 pt-6 md:pt-10">
                            <div className="flex justify-between items-center px-4 md:px-10 mb-6 md:mb-10">
                              {section.title && (
                                <h2 
                                  className={`text-lg md:text-2xl font-bold tracking-tight ${hasBackground ? 'italic drop-shadow-lg' : 'capitalize'}`}
                                  style={{ color: section.titleColor || (hasBackground ? '#ffffff' : '#171717') }}
                                >
                                  {section.title}
                                </h2>
                              )}
                              {/* See All button removed as requested */}
                            </div>

                            <div className="px-4 md:px-10">
                                <div className="flex overflow-x-auto gap-2.5 md:gap-4 pb-6 hide-scrollbar items-stretch scroll-smooth">
                                  {section.data.map((product: any) => (
                                    <div key={product.id || product._id} className="w-[115px] md:w-[135px] shrink-0">
                                      <ProductCard
                                        showShareIcon={false}
                                        product={product}
                                        categoryStyle={true}
                                        showBadge={true}
                                        showPackBadge={false}
                                        showStockInfo={false}
                                        compact={true}
                                      />
                                    </div>
                                  ))}
                                </div>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={section.id} className="md:px-2">
                        <CategoryTileSection
                          title={section.title}
                          tiles={section.data || []}
                          columns={columnCount as 2 | 3 | 4 | 6 | 8}
                          showProductCount={false}
                          backgroundImage={section.backgroundImage}
                          backgroundColor={section.backgroundColor}
                          titleColor={section.titleColor}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
