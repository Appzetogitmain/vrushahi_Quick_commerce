import { createContext, useContext, useState, ReactNode, useMemo, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useLocation } from '../hooks/useLocation';
import { Cart, CartItem } from '../types/cart';
import { Product } from '../types/domain';
import {
  getCart,
  addToCart as apiAddToCart,
  updateCartItem as apiUpdateCartItem,
  removeFromCart as apiRemoveFromCart,
  clearCart as apiClearCart
} from '../services/api/customerCartService';
import { calculateProductPrice } from '../utils/priceUtils';
import { getItemKey, getLineKey, getProductLines } from '../utils/cartLines';
import StoreMismatchModal from '../modules/user/components/StoreMismatchModal';

const CART_STORAGE_KEY = 'saved_cart';

interface AddToCartEvent {
  product: Product;
  sourcePosition?: { x: number; y: number };
}

interface CartContextType {
  cart: Cart;
  addToCart: (product: Product, sourceElement?: HTMLElement | null) => Promise<void>;
  removeFromCart: (productId: string, variantId?: string, variantTitle?: string) => Promise<void>;
  updateQuantity: (productId: string, quantity: number, variantId?: string, variantTitle?: string) => Promise<void>;
  clearCart: () => Promise<void>;
  refreshCart: (latitude?: number, longitude?: number) => Promise<void>;
  lastAddEvent: AddToCartEvent | null;
  loading: boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

// Extended interface to include Cart Item ID
interface ExtendedCartItem extends CartItem {
  id?: string;
}

export function CartProvider({ children }: { children: ReactNode }) {
  // Initialize state from localStorage for persistence on refresh
  const [items, setItems] = useState<ExtendedCartItem[]>(() => {
    const saved = localStorage.getItem(CART_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Filter out items with null/undefined products (corrupted localStorage data)
        return Array.isArray(parsed) ? parsed.filter((item: any) => item?.product) : [];
      } catch (e) {
        console.error("Failed to parse saved cart", e);
      }
    }
    return [];
  });
  const [lastAddEvent, setLastAddEvent] = useState<AddToCartEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [mismatchData, setMismatchData] = useState<{
    isOpen: boolean;
    product?: Product;
    existingStoreName?: string;
    newStoreName?: string;
  }>({ isOpen: false });
  // Latest items, readable outside of render (several clicks can happen before a re-render)
  const itemsRef = useRef<ExtendedCartItem[]>(items);
  // Cart requests run one at a time, so replies always arrive in order
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  // Line key -> number of its changes not yet confirmed by the server
  const pendingRef = useRef<Map<string, number>>(new Map());
  // Line key -> what the server last told us about that line
  const serverLinesRef = useRef<Map<string, { id: string; quantity: number }>>(new Map());
  // Line key -> latest quantity request, so superseded ones can be skipped
  const latestUpdateRef = useRef<Map<string, number>>(new Map());
  const updateCounterRef = useRef(0);
  // Raised when the cart is cleared, so earlier requests cannot bring items back
  const clearCountRef = useRef(0);

  const { isAuthenticated, user } = useAuth();
  const { location } = useLocation();
  const { showToast } = useToast();

  // Address the cart was last checked against (checkout); null = the browsing location
  const cartLocationRef = useRef<{ latitude: number; longitude: number } | null>(null);

  // State for estimate delivery fee
  const [estimatedFee, setEstimatedFee] = useState<number | undefined>(undefined);
  const [platformFee, setPlatformFee] = useState<number | undefined>(undefined);
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number | undefined>(undefined);

  // Helper to map API cart items to internal CartItem structure
  const mapApiItemsToState = (apiItems: any[]): ExtendedCartItem[] => {
    return apiItems
      .filter((item: any) => item.product) // Safety filter
      .map((item: any) => {
        // Resolve the full variant object from the stored variation identifier
        let resolvedVariant: any = null;
        let resolvedVariantTitle = '';
        if (item.variation && item.product.variations?.length > 0) {
          const varStr = String(item.variation).toLowerCase();
          resolvedVariant = item.product.variations.find((v: any) =>
            v._id?.toString().toLowerCase() === varStr ||
            v.title?.toLowerCase() === varStr ||
            v.value?.toLowerCase() === varStr ||
            v.name?.toLowerCase() === varStr
          );
          if (resolvedVariant) {
            const vName = resolvedVariant.name === 'Variation' ? '' : resolvedVariant.name;
            resolvedVariantTitle = resolvedVariant.title || resolvedVariant.value || vName || '';
          }
        }

        const isHexId = /^[0-9a-fA-F]{24}$/.test(String(item.variation));
        let finalVariantTitle = resolvedVariantTitle;
        if (!finalVariantTitle) {
          finalVariantTitle = isHexId ? (item.product.netQuantity || item.product.pack || '') : item.variation;
        }

        return {
          id: item._id, // Store CartItem ID
          product: {
            id: item.product._id, // Map _id to id
            name: item.product.productName || item.product.name,
            price: resolvedVariant?.price || item.product.price,
            mrp: item.product.mrp,
            discPrice: resolvedVariant ? resolvedVariant.discPrice || 0 : item.product.discPrice,
            variations: item.product.variations,
            imageUrl: resolvedVariant?.image || item.product.mainImage || item.product.imageUrl || item.product.variations?.find((v: any) => !!v.image)?.image,
            pack: finalVariantTitle || item.product.pack || '1 unit',
            categoryId: item.product.category || '',
            description: item.product.description,
            variantId: item.variation, // Preserving variation ID/value
            variantTitle: finalVariantTitle, // Resolved title for display
            selectedVariant: resolvedVariant, // Full variant object
            tax: item.product.tax, // Map tax object from API
            maxOrderLimit: item.product.maxOrderLimit // Preserve maxOrderLimit
          },
          quantity: item.quantity,
          variant: item.variation, // Also preserve it here for order placement
          isDeliverable: item.isDeliverable
        };
      });
  };


  // Sync to localStorage whenever items change
  useEffect(() => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  const commitItems = (update: (prev: ExtendedCartItem[]) => ExtendedCartItem[]) => {
    itemsRef.current = update(itemsRef.current.filter(item => item?.product));
    setItems(itemsRef.current);
  };

  // Show the server's cart, keeping lines that still have unconfirmed changes as the user sees them
  const applyServerCart = (data: any) => {
    if (!data?.items) return;
    const apiItems = mapApiItemsToState(data.items);
    serverLinesRef.current = new Map(
      apiItems.map(item => [getItemKey(item), { id: item.id!, quantity: item.quantity }])
    );
    commitItems(prev => {
      const isPending = (key: string) => (pendingRef.current.get(key) || 0) > 0;
      const confirmed = apiItems.flatMap(apiItem => {
        const key = getItemKey(apiItem);
        if (!isPending(key)) return [apiItem];
        const localItem = prev.find(item => getItemKey(item) === key);
        return localItem ? [{ ...apiItem, quantity: localItem.quantity }] : [];
      });
      const notOnServerYet = prev.filter(item => {
        const key = getItemKey(item);
        return isPending(key) && !serverLinesRef.current.has(key);
      });
      return [...confirmed, ...notOnServerYet];
    });
    setEstimatedFee(data.estimatedDeliveryFee);
    setPlatformFee(data.platformFee);
    setFreeDeliveryThreshold(data.freeDeliveryThreshold);
  };

  // Run a cart request after the ones before it
  const enqueue = (
    key: string | null,
    request: () => Promise<any>,
    onError: (error: any) => void
  ): Promise<void> => {
    const clearCount = clearCountRef.current;
    const isCurrent = () => clearCount === clearCountRef.current;
    const settle = () => {
      if (key && isCurrent()) {
        pendingRef.current.set(key, Math.max(0, (pendingRef.current.get(key) || 0) - 1));
      }
    };
    if (key) pendingRef.current.set(key, (pendingRef.current.get(key) || 0) + 1);

    queueRef.current = queueRef.current.then(async () => {
      if (!isCurrent()) return;
      try {
        const response = await request();
        settle();
        if (isCurrent()) applyServerCart(response?.data);
      } catch (error) {
        settle();
        if (isCurrent()) onError(error);
      }
    });
    return queueRef.current;
  };

  const findServerLine = (key: string) => {
    const exact = serverLinesRef.current.get(key);
    // Products loaded without their variants are stored under the first variant
    if (exact || !key.endsWith('|')) return exact;
    for (const [lineKey, line] of serverLinesRef.current) {
      if (lineKey.startsWith(key)) return line;
    }
    return undefined;
  };

  // Helper to sync cart from API
  const fetchCart = async (lat?: number, lng?: number) => {
    if (!isAuthenticated || user?.userType !== 'Customer') {
      setLoading(false);
      return;
    }

    await enqueue(
      null,
      async () => {
        const response = await getCart({
          latitude: lat ?? location?.latitude,
          longitude: lng ?? location?.longitude
        });
        return response?.data?.items ? response : { data: { items: [] } };
      },
      (error) => console.error("Failed to fetch cart:", error)
    );
    setLoading(false);
  };

  const refreshCart = async (latitude?: number, longitude?: number) => {
    cartLocationRef.current =
      latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null;
    setLoading(true); // Optional: Set loading state if you want to show spinner
    await fetchCart(latitude, longitude);
  };

  // Load cart on auth change
  useEffect(() => {
    if (isAuthenticated) {
      cartLocationRef.current = null;
      fetchCart();
    } else {
      // Guest cart is already in 'items' from localStorage if it existed
      setLoading(false);
    }
  }, [isAuthenticated, user?.userType, location?.latitude, location?.longitude]);

  const cart: Cart = useMemo(() => {
    // Filter out any items with null products before computing totals
    const validItems = items.filter(item => item?.product);
    let totalTax = 0;
    const total = validItems.reduce((sum, item) => {
      const { displayPrice } = calculateProductPrice(item.product, item.variant);
      const itemTotal = displayPrice * (item.quantity || 0);

      let itemTaxBreakdown = undefined;
      if ((item.product as any).tax && (item.product as any).tax.percentage) {
        const taxPercentage = (item.product as any).tax.percentage;
        const taxName = (item.product as any).tax.name || 'Tax';
        // Since price is inclusive of tax, extract the tax amount
        const itemTax = itemTotal - (itemTotal / (1 + (taxPercentage / 100)));
        totalTax += itemTax;

        itemTaxBreakdown = {
          taxName,
          taxPercentage,
          taxAmount: itemTax,
          basePrice: itemTotal - itemTax
        };
      }

      // We attach it to the item locally
      item.taxBreakdown = itemTaxBreakdown;

      return sum + itemTotal;
    }, 0);
    const itemCount = validItems.reduce((sum, item) => sum + (item.quantity || 0), 0);
    return {
      items: validItems,
      total,
      totalBasePrice: total - totalTax,
      totalTax,
      itemCount,
      estimatedDeliveryFee: estimatedFee,
      platformFee,
      freeDeliveryThreshold
    };
  }, [items, estimatedFee, platformFee, freeDeliveryThreshold]);

  const addToCart = async (product: Product, sourceElement?: HTMLElement | null) => {
    // Get consistent product ID - MongoDB returns _id, frontend expects id
    const productId = product._id || product.id;

    // If product has variations but no variant was selected, default to the first one
    let targetVariantId = (product as any).variantId || (product as any).selectedVariant?._id;
    let targetVariantTitle = (product as any).variantTitle || (product as any).pack;
    let selectedVariant = (product as any).selectedVariant;
    
    if (!targetVariantId && product.variations && product.variations.length > 0) {
      selectedVariant = product.variations[0];
      targetVariantId = (selectedVariant as any)._id;
      targetVariantTitle = (selectedVariant as any).title || (selectedVariant as any).value || (selectedVariant as any).name || product.pack || "Standard";
    }

    // Normalize product to always have 'id' property for consistency
    const normalizedProduct: Product = {
      ...product,
      id: productId,
      name: product.name || product.productName || 'Product',
      imageUrl: product.imageUrl || product.mainImage || product.variations?.find((v: any) => !!v.image)?.image,
      variantId: targetVariantId,
      selectedVariant: selectedVariant,
      variantTitle: targetVariantTitle,
      maxOrderLimit: product.maxOrderLimit,
    } as any;

    // Each variant is its own cart line with its own quantity
    const lineKey = getLineKey(normalizedProduct, targetVariantId, targetVariantTitle);
    const existingItem = itemsRef.current.find((item) => item?.product && getItemKey(item) === lineKey);

    // Check max order limit before proceeding
    if (existingItem && product.maxOrderLimit && existingItem.quantity >= product.maxOrderLimit) {
      showToast(`Maximum order limit of ${product.maxOrderLimit} reached for this item`, 'error');
      return;
    }

    // Trigger fly-to-cart animation
    let sourcePosition: { x: number; y: number } | undefined;
    if (sourceElement) {
      const rect = sourceElement.getBoundingClientRect();
      sourcePosition = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
    setLastAddEvent({ product: normalizedProduct, sourcePosition });
    setTimeout(() => setLastAddEvent(null), 800);

    // Optimistically update state IMMEDIATELY to keep UI responsive
    commitItems((prev) =>
      existingItem
        ? prev.map((item) => getItemKey(item) === lineKey ? { ...item, quantity: item.quantity + 1 } : item)
        : [...prev, { product: normalizedProduct, quantity: 1, variant: targetVariantId || targetVariantTitle }]
    );

    // Only sync to API if user is authenticated
    if (!isAuthenticated || user?.userType !== 'Customer') return;

    // Adding happens while browsing, so availability follows the browsing location again
    cartLocationRef.current = null;

    enqueue(
      lineKey,
      () => apiAddToCart(
        productId,
        1,
        targetVariantId || targetVariantTitle,
        location?.latitude,
        location?.longitude
      ),
      (error) => {
        console.error("Add to cart failed", error);

        // Undo only this click; other variants stay in the cart
        commitItems((prev) => prev
          .map((item) => getItemKey(item) === lineKey ? { ...item, quantity: item.quantity - 1 } : item)
          .filter((item) => item.quantity > 0)
        );

        // Handle Store Mismatch
        if (error.response?.status === 409 && error.response?.data?.code === 'STORE_MISMATCH') {
          setMismatchData({
            isOpen: true,
            product: product,
            existingStoreName: error.response.data.existingStore,
            newStoreName: (product as any).seller?.storeName || (product as any).storeName || 'this store'
          });
          showToast("Multiple store ordering restricted", 'info');
        } else {
          showToast(error.response?.data?.message || "Failed to add to cart", 'error');
        }
      }
    );
  };

  const handleConfirmClearAndAdd = async () => {
    if (!mismatchData.product) return;
    
    const productToAdd = mismatchData.product;
    setMismatchData({ isOpen: false });
    
    try {
      setLoading(true);
      await clearCart();
      await addToCart(productToAdd); // Add the new item
      showToast("Cart updated with new store items", 'success');
    } catch (err) {
      console.error("Failed to switch store", err);
      showToast("Failed to switch store. Please try again.", 'error');
    } finally {
      setLoading(false);
    }
  };

  // Find the cart line of a product + variant (the first line if no variant is given)
  const findCartLine = (productId: string, variantId?: string, variantTitle?: string) => {
    const lines = getProductLines(itemsRef.current, productId);
    if (!variantId && !variantTitle) return lines[0];
    return lines.find((item) =>
      getItemKey(item) === getLineKey(item.product, variantId, variantTitle)
    );
  };

  const removeFromCart = async (productId: string, variantId?: string, variantTitle?: string) => {
    const itemToRemove = findCartLine(productId, variantId, variantTitle);
    if (!itemToRemove) return;

    const lineKey = getItemKey(itemToRemove);
    commitItems((prev) => prev.filter((item) => getItemKey(item) !== lineKey));

    if (!isAuthenticated || user?.userType !== 'Customer') return;

    await enqueue(
      lineKey,
      async () => {
        // Looked up now, as the line may only just have been saved
        const lineId = findServerLine(lineKey)?.id || itemToRemove.id;
        if (!lineId) return undefined;
        const place = cartLocationRef.current || location;
        return apiRemoveFromCart(lineId, place?.latitude, place?.longitude);
      },
      (error) => {
        console.error("Remove from cart failed", error);
        commitItems((prev) =>
          prev.some((item) => getItemKey(item) === lineKey) ? prev : [...prev, itemToRemove]
        );
      }
    );
  };

  const updateQuantity = async (productId: string, quantity: number, variantId?: string, variantTitle?: string) => {
    if (quantity <= 0) {
      await removeFromCart(productId, variantId, variantTitle);
      return;
    }

    const itemToUpdate = findCartLine(productId, variantId, variantTitle);
    if (!itemToUpdate) return;

    const { product } = itemToUpdate;
    if (product.maxOrderLimit && quantity > product.maxOrderLimit) {
      showToast(`Maximum order limit of ${product.maxOrderLimit} reached for this item`, 'error');
      return;
    }

    const lineKey = getItemKey(itemToUpdate);
    const variant = (product.variations || []).find((v) => getLineKey(product, v._id, v.title || v.value) === lineKey)
      || (product as any).selectedVariant;
    const availableStock = typeof variant?.stock === 'number' ? variant.stock : product.stock;
    if (typeof availableStock === 'number' && quantity > availableStock && quantity > itemToUpdate.quantity) {
      showToast(`Only ${availableStock} items left in stock`, 'error');
      return;
    }

    // Optimistically update state IMMEDIATELY to keep UI responsive
    commitItems((prev) =>
      prev.map((item) => getItemKey(item) === lineKey ? { ...item, quantity } : item)
    );

    if (!isAuthenticated || user?.userType !== 'Customer') return;

    const updateNumber = ++updateCounterRef.current;
    latestUpdateRef.current.set(lineKey, updateNumber);

    await enqueue(
      lineKey,
      async () => {
        // A newer quantity for this line is already waiting: skip this one
        if (latestUpdateRef.current.get(lineKey) !== updateNumber) return undefined;
        const lineId = findServerLine(lineKey)?.id || itemToUpdate.id;
        if (lineId) {
          const place = cartLocationRef.current || location;
          return apiUpdateCartItem(lineId, quantity, place?.latitude, place?.longitude);
        }
        // Not on the server yet: save the line with its full quantity
        return apiAddToCart(
          productId,
          quantity,
          (product as any).variantId || (product as any).variantTitle,
          location?.latitude,
          location?.longitude
        );
      },
      (error) => {
        console.error("Update quantity failed", error);
        if (latestUpdateRef.current.get(lineKey) !== updateNumber) return;
        showToast(error.response?.data?.message || "Failed to update quantity", 'error');
        // Go back to what the server has
        const saved = findServerLine(lineKey);
        commitItems((prev) => prev.flatMap((item) => {
          if (getItemKey(item) !== lineKey) return [item];
          return saved ? [{ ...item, quantity: saved.quantity }] : [];
        }));
      }
    );
  };


  const clearCart = async () => {
    clearCountRef.current += 1;
    pendingRef.current.clear();
    serverLinesRef.current.clear();
    commitItems(() => []);

    let failed = false;
    await enqueue(
      null,
      async () => { await apiClearCart(); },
      (error) => {
        console.error("Clear cart failed", error);
        failed = true;
      }
    );
    if (failed) await fetchCart();
  };

  return (
    <CartContext.Provider
      value={{ cart, addToCart, removeFromCart, updateQuantity, clearCart, refreshCart, lastAddEvent, loading }}
    >
      {children}
      <StoreMismatchModal 
        isOpen={mismatchData.isOpen}
        onClose={() => setMismatchData({ isOpen: false })}
        onConfirm={handleConfirmClearAndAdd}
        existingStoreName={mismatchData.existingStoreName}
        newStoreName={mismatchData.newStoreName}
      />
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}


