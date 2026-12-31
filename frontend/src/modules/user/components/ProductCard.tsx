import { shareProduct } from '../../../utils/shareProduct';
import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import { useRef, useEffect, useState } from 'react';
import { Product } from '../../../types/domain';
import { useCart } from '../../../context/CartContext';
import { useAuth } from '../../../context/AuthContext';
import { useLocation } from '../../../hooks/useLocation';
import { useToast } from '../../../context/ToastContext'; // Import useToast
import { addToWishlist, removeFromWishlist, getWishlist } from '../../../services/api/customerWishlistService';
import Button from '../../../components/ui/button';
import Badge from '../../../components/ui/badge';
import StarRating from '../../../components/ui/StarRating';
import { calculateProductPrice } from '../../../utils/priceUtils';
import { getProductLines } from '../../../utils/cartLines';
import { getImageUrl, getSquareImageUrl } from '../../../services/api/uploadService';


interface ProductCardProps {
  product: Product;
  showBadge?: boolean;
  badgeText?: string;
  showPackBadge?: boolean;
  showStockInfo?: boolean;
  showHeartIcon?: boolean;
  showShareIcon?: boolean;
  showRating?: boolean;
  showVegetarianIcon?: boolean;
  showOptionsText?: boolean;
  optionsCount?: number;
  compact?: boolean;
  categoryStyle?: boolean;
  /** Bigger text on phones, for grids with two cards per row */
  large?: boolean;
}

function ProductCardInner({
  product,
  showBadge = false,
  badgeText,
  showPackBadge = false,
  showStockInfo = false,
  showHeartIcon = false,
  showShareIcon = true,
  showRating = false,
  showVegetarianIcon = false,
  showOptionsText = false,
  optionsCount = 2,
  compact = false,
  categoryStyle = false,
  large = false,
}: ProductCardProps) {
  const navigate = useNavigate();
  const { cart, addToCart, updateQuantity } = useCart();
  const { isAuthenticated } = useAuth();
  const { location } = useLocation();
  const { showToast } = useToast(); // Get toast function
  const imageRef = useRef<HTMLImageElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [failedImageSrc, setFailedImageSrc] = useState<string>();
  // Single ref to track any cart operation in progress for this product
  const isOperationPendingRef = useRef(false);

  useEffect(() => {
    // Only check wishlist if user is authenticated
    if (!isAuthenticated) {
      setIsWishlisted(false);
      return;
    }

    const checkWishlist = async () => {
      try {
        const res = await getWishlist({
          latitude: location?.latitude,
          longitude: location?.longitude
        });
        if (res.success && res.data && res.data.products) {
          const targetId = String((product as any).id || product._id);
          const exists = res.data.products.some(p => String(p._id || (p as any).id) === targetId);
          setIsWishlisted(exists);
        }
      } catch (e) {
        // Silently fail if not logged in
        setIsWishlisted(false);
      }
    };
    checkWishlist();
  }, [product.id, product._id, isAuthenticated, location?.latitude, location?.longitude]);

  const toggleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Redirect to login if not authenticated
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }

    const targetId = String((product as any).id || product._id);
    const previousState = isWishlisted;

    try {
      if (isWishlisted) {
        // Optimistic update
        setIsWishlisted(false);
        await removeFromWishlist(targetId);
        showToast('Removed from wishlist');
      } else {
        if (!location?.latitude || !location?.longitude) {
           showToast('Location is required to add items to wishlist', 'error');
           return;
        }
        // Optimistic update
        setIsWishlisted(true);
        await addToWishlist(
          targetId,
          location?.latitude,
          location?.longitude
        );
        showToast('Added to wishlist');
      }
    } catch (e: any) {
      console.error('Failed to toggle wishlist:', e);
      setIsWishlisted(previousState);
      const errorMessage = e.response?.data?.message || e.message || 'Failed to update wishlist';
      showToast(errorMessage, 'error');
    }
  };

  // A product can be in the cart several times, once per variant
  const cartLines = getProductLines(cart?.items || [], (product as any).id || product._id);
  const cartItem = cartLines[0];
  const inCartQty = cartLines.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const hasMultipleVariants = (product.variations?.length || 0) > 1;

  // Get Price and MRP using utility
  const { displayPrice, mrp, discount } = calculateProductPrice(product);

  const handleCardClick = () => {
    navigate(`/product/${((product as any).id || product._id) as string}`);
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const result = await shareProduct(
      String((product as any).id || product._id),
      product?.name || product?.productName
    );
    if (result === 'copied') showToast('Product link copied to clipboard!');
    if (result === 'failed') showToast('Failed to copy link.', 'error');
  };

  const handleAdd = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    // Check if product is available in user's location
    if (product.isAvailable === false) {
      return;
    }

    // Prevent any operation while another is in progress
    if (isOperationPendingRef.current) {
      return;
    }

    const productId = String((product as any).id || product._id);

    // If product has variants, handle carefully
    if (product.variations && product.variations.length > 0) {
      const firstVariant = product.variations[0];
      const variantId = (firstVariant as any)._id;

      // If we don't have a valid variant _id, navigate to product page so the user can pick properly
      if (!variantId) {
        navigate(`/product/${productId}`);
        showToast('Please select a variant', 'info');
        return;
      }

      // If there are MULTIPLE variants, navigate to product page for explicit selection
      if (product.variations.length > 1) {
        navigate(`/product/${productId}`);
        showToast('Please select a variant to add to cart', 'info');
        return;
      }

      // Only ONE variant with a valid _id: auto-add it
      isOperationPendingRef.current = true;
      try {
        const vTitle = (firstVariant as any).title || (firstVariant as any).name || (firstVariant as any).value || product.pack || "Standard";
        const productToAdd = {
          ...product,
          variantId: variantId,
          selectedVariant: firstVariant,
          variantTitle: vTitle,
          // Use discPrice if set, otherwise fall back to variant price
          price: (firstVariant as any).price || product.price,
          discPrice: (firstVariant as any).discPrice || 0,
          mrp: (firstVariant as any).price || (firstVariant as any).compareAtPrice || product.mrp,
        } as any;
        await addToCart(productToAdd, addButtonRef.current);
      } catch (error) {
        console.error("Error adding to cart:", error);
      } finally {
        isOperationPendingRef.current = false;
      }
      return;
    }

    // No variants: add product directly
    isOperationPendingRef.current = true;
    try {
      await addToCart(product, addButtonRef.current);
    } catch (error) {
      console.error("Error adding to cart:", error);
    } finally {
      isOperationPendingRef.current = false;
    }
  };

  const handleDecrease = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (inCartQty <= 0) {
      return;
    }

    // Several variants in the cart: let the user pick which one to reduce
    if (cartLines.length > 1) {
      navigate(`/product/${String((product as any).id || product._id)}`);
      showToast('Please select the variant to change', 'info');
      return;
    }

    try {
      const productId = String((product as any).id || product._id);
      const variantId = (cartItem?.product as any)?.variantId || (cartItem?.product as any)?.selectedVariant?._id || cartItem?.variant;
      const variantTitle = (cartItem?.product as any)?.variantTitle || (cartItem?.product as any)?.pack;
      await updateQuantity(productId, inCartQty - 1, variantId as string, variantTitle as string);
    } catch (error) {
      console.error("Error decreasing quantity:", error);
    }
  };

  const handleIncrease = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    // Check if product is available in user's location
    if (product.isAvailable === false) {
      return;
    }

    // Let the user choose, so the other variants can be added too
    if (hasMultipleVariants) {
      navigate(`/product/${String((product as any).id || product._id)}`);
      showToast('Please select a variant to add to cart', 'info');
      return;
    }

    try {
      if (inCartQty > 0) {
        const productId = String((product as any).id || product._id);
        const variantId = (cartItem?.product as any)?.variantId || (cartItem?.product as any)?.selectedVariant?._id || cartItem?.variant;
        const variantTitle = (cartItem?.product as any)?.variantTitle || (cartItem?.product as any)?.pack;
        await updateQuantity(productId, inCartQty + 1, variantId as string, variantTitle as string);
      } else {
        // First add: use same logic as handleAdd
        const productId = String((product as any).id || product._id);
        if (product.variations && product.variations.length > 0) {
          const firstVariant = product.variations[0];
          const variantId = (firstVariant as any)._id;

          if (!variantId || product.variations.length > 1) {
            navigate(`/product/${productId}`);
            showToast('Please select a variant to add to cart', 'info');
            return;
          }

          const vTitle = (firstVariant as any).title || (firstVariant as any).name || (firstVariant as any).value || product.pack || "Standard";
          const productToAdd = {
            ...product,
            variantId: variantId,
            selectedVariant: firstVariant,
            variantTitle: vTitle,
            price: (firstVariant as any).price || product.price,
            discPrice: (firstVariant as any).discPrice || 0,
            mrp: (firstVariant as any).price || (firstVariant as any).compareAtPrice || product.mrp,
          } as any;
          await addToCart(productToAdd, addButtonRef.current);
        } else {
          await addToCart(product, addButtonRef.current);
        }
      }
    } catch (error) {
      console.error("Error increasing quantity:", error);
    }
  };


  const rawImageSrc =
    product.imageUrl ||
    product.mainImage ||
    product.variations?.find((v: any) => !!v.image)?.image;

  const reviewsCount = Number((product as any).reviewsCount || (product as any).reviews || 0);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.2 }}
      className={`bg-white rounded-xl shadow-[0_2px_8px_rgb(0,0,0,0.04)] border border-gray-100 flex flex-col relative group h-full overflow-hidden`}
    >
      <div
        onClick={handleCardClick}
        className="relative cursor-pointer aspect-square flex-shrink-0 w-full bg-neutral-50/70 border-b border-gray-100/80"
      >
        <div className="absolute inset-0 overflow-hidden p-1 sm:p-1.5 flex items-center justify-center">
          {rawImageSrc && rawImageSrc !== failedImageSrc ? (
            <img
              ref={imageRef}
              src={getSquareImageUrl(rawImageSrc)}
              alt={product.name || product.productName || 'Product'}
              className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-105"
              referrerPolicy="no-referrer"
              onError={(e) => {
                // Older uploads have no "-sq" variant: fall back to the original
                const img = e.currentTarget as HTMLImageElement;
                const original = getImageUrl(rawImageSrc);
                if (img.dataset.original !== original) {
                  img.dataset.original = original;
                  img.src = original;
                } else {
                  setFailedImageSrc(rawImageSrc);
                }
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gray-50 text-gray-400 text-2xl font-bold">
              {(product.name || product.productName || '?').charAt(0).toUpperCase()}
            </div>
          )}
        </div>

        {/* Discount Badge */}
        {discount > 0 && (
          <div className="absolute top-0 left-0 z-10">
            <div className={`bg-[#24904c] text-white font-black rounded-br-lg shadow-sm uppercase tracking-tighter ${large ? 'text-[11px] px-2 py-1 md:text-[9px] md:px-1.5 md:py-0.5' : 'text-[9px] px-1.5 py-0.5'}`}>
              {discount}% OFF
            </div>
          </div>
        )}

        {/* Top Right Actions: stacked, so they never reach the discount badge */}
        <div className="absolute top-1.5 right-1.5 z-30 flex flex-col items-center gap-1">
          {showHeartIcon && (
            <button
              onClick={toggleWishlist}
              title="Wishlist"
              className="w-7 h-7 rounded-full bg-white/90 backdrop-blur-sm flex items-center justify-center hover:bg-white transition-all shadow-sm border border-gray-100"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill={isWishlisted ? "#ff3269" : "none"}
                xmlns="http://www.w3.org/2000/svg"
                className={`transition-colors ${isWishlisted ? "text-[#ff3269]" : "text-gray-300"}`}
              >
                <path
                  d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
          {showShareIcon && (
          <button
            onClick={handleShare}
            title="Share Product"
            className="w-7 h-7 rounded-full bg-white/90 backdrop-blur-sm flex items-center justify-center hover:bg-white transition-all shadow-sm border border-gray-100 text-gray-600 hover:text-gray-900"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="5" r="3"></circle>
              <circle cx="6" cy="12" r="3"></circle>
              <circle cx="18" cy="19" r="3"></circle>
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
            </svg>
          </button>
          )}
        </div>

        {/* Floating ADD Button Overlay - Exactly sitting on the border */}
        <div className="absolute -bottom-3 right-1.5 z-20">
          {inCartQty === 0 ? (
            <button
              ref={addButtonRef}
              disabled={product.isAvailable === false}
              onClick={handleAdd}
              className={`w-8 h-8 md:w-9 md:h-9 rounded-xl flex items-center justify-center shadow-sm transition-all border-2 ${
                product.isAvailable === false
                ? 'bg-gray-50 border-gray-100 text-gray-400 cursor-not-allowed'
                : 'bg-white border-[#ff3269] text-[#ff3269] active:scale-90 hover:bg-pink-50 hover:shadow-pink-100'
              }`}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M12 5v14M5 12h14" strokeLinecap="round" />
              </svg>
            </button>
          ) : (
            <div className="bg-white rounded-xl shadow-sm flex items-center h-8 md:h-9 min-w-[70px] md:min-w-[85px] overflow-hidden border-2 border-[#ff3269]">
              <button
                onClick={handleDecrease}
                className="w-7 md:w-8 h-full flex items-center justify-center text-[#ff3269] hover:bg-pink-50 transition-colors font-bold text-lg"
              >
                −
              </button>
              <span className="flex-1 text-center text-[12px] md:text-[13px] font-black text-gray-800">
                {inCartQty}
              </span>
              <button
                disabled={product.isAvailable === false}
                onClick={handleIncrease}
                className="w-7 md:w-8 h-full flex items-center justify-center text-[#ff3269] hover:bg-pink-50 transition-colors font-black text-lg"
              >
                +
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="px-2.5 pb-2 pt-4 flex-1 flex flex-col relative" onClick={handleCardClick}>
        {/* Product Name */}
        <h3 className={`${large ? 'text-[14px] h-[37px]' : 'text-[11px] h-[29px]'} md:text-[12px] md:h-[32px] font-bold text-gray-800 leading-[1.3] line-clamp-2 mb-1 group-hover:text-[#ff3269] transition-colors`}>
          {product.name || product.productName || ''}
        </h3>

        {/* Selected / Default Variant Display */}
        <p className={`${large ? 'text-[12px] h-[18px] md:text-[11px] md:h-[15px]' : 'text-[11px] h-[15px]'} text-gray-500 font-medium mb-0.5 truncate`}>
          {cartLines.length > 1
            ? `${cartLines.length} variants in cart`
            : inCartQty > 0
            ? (cartItem?.product as any)?.variantTitle || (cartItem?.product as any)?.netQuantity || (cartItem?.product as any)?.pack || ""
            : product.variations && product.variations.length > 0
              ? product.variations[0].title || product.variations[0].value || (product.variations[0].name === 'Variation' ? '' : product.variations[0].name) || (product as any).netQuantity || ""
              : (product as any).netQuantity || product.pack || ""}
        </p>

        {/* Pricing */}
        <div className="flex items-center gap-1 mb-0.5 flex-wrap min-h-[18px]">
          <span className={`${large ? 'text-[15px]' : 'text-[11px]'} md:text-[12px] font-black text-gray-900`}>
            ₹{displayPrice.toLocaleString('en-IN')}
          </span>
          {mrp && mrp > displayPrice && (
            <span className={`${large ? 'text-[12px] md:text-[9px]' : 'text-[9px]'} text-gray-400 line-through font-medium`}>
              ₹{mrp.toLocaleString('en-IN')}
            </span>
          )}
        </div>

        {/* Options indicator for multi-variant products */}
        <div className={`mb-1 ${large ? 'md:h-[18px]' : 'h-[18px]'}`}>
        {product.variations && product.variations.length > 1 && (
            <span className={`${large ? 'text-[10px] md:text-[9px]' : 'text-[9px]'} font-bold text-[#ff3269] bg-pink-50 px-1.5 py-0.5 rounded-md border border-pink-100`}>
              {product.variations.length} options
            </span>
        )}
        </div>

        {/* Meta Info: Rating & Time Stacked */}
        <div className="mt-auto flex flex-col gap-0.5 pt-0.5">
          {/* Rating Row: "New" until the first review; hidden when the list has no rating data */}
          {reviewsCount > 0 && Number(product.rating) > 0 ? (
            <div className="flex items-center gap-[1px]">
              {[1, 2, 3, 4, 5].map((star) => (
                <svg
                  key={star}
                  className={star <= Math.round(Number(product.rating)) ? "text-[#ffb800] fill-[#ffb800]" : "text-gray-200 fill-gray-200"}
                  width="8" height="8" viewBox="0 0 24 24"
                >
                  <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.27 5.82 21 7 14.14l-5-4.87 6.91-1.01L12 2z" />
                </svg>
              ))}
              <span className="text-[9px] font-medium text-gray-400 ml-1">({reviewsCount})</span>
            </div>
          ) : product.rating !== undefined && (
            <span className={`${large ? 'text-[10px] md:text-[9px]' : 'text-[9px]'} w-fit rounded-md bg-sky-50 border border-sky-200/50 px-1.5 font-bold text-sky-700`}>New</span>
          )}

          {/* Time Row */}
          <div className="flex items-center gap-1 w-fit rounded-lg px-1.5 py-[1px] bg-neutral-50 border border-neutral-100">
             <svg className="text-gray-400" width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 6v6l4 2" />
             </svg>
             <span className={`${large ? 'text-[10px]' : 'text-[8px]'} md:text-[9px] font-black text-gray-600 uppercase tracking-tighter`}>24 MINS</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// Guard lives outside so ProductCardInner always calls its hooks in the same order
export default function ProductCard(props: ProductCardProps) {
  if (!props.product) return null;
  return <ProductCardInner {...props} />;
}
