import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { getImageUrl } from '../../services/api/uploadService';
import Button from '../../components/ui/button';
import { appConfig, getFallbackDeliveryFee } from '../../services/configService';
import { calculateProductPrice } from '../../utils/priceUtils';
import { useClosedShops } from '../../hooks/useClosedShops';
import ClosedShopNotice from './components/ClosedShopNotice';

export default function Cart() {
  const { cart, updateQuantity, removeFromCart, clearCart } = useCart();
  const navigate = useNavigate();
  const { closedShops } = useClosedShops(cart.items.map((item) => item.product.id));
  const closedItems = cart.items.filter((item) => closedShops[item.product.id]);

  const removeClosedItems = () => {
    closedItems.forEach((item) => {
      const product = item.product as any;
      removeFromCart(
        product.id,
        product.variantId || product.selectedVariant?._id || item.variant,
        product.variantTitle || product.pack || item.variant
      );
    });
  };

  const threshold = cart.freeDeliveryThreshold ?? appConfig.freeDeliveryThreshold;
  const deliveryFee = cart.estimatedDeliveryFee ?? (threshold > 0 && cart.total >= threshold ? 0 : getFallbackDeliveryFee(appConfig));
  const platformFee = cart.platformFee ?? appConfig.platformFee;
  const totalAmount = cart.total + deliveryFee + platformFee;

  const handleCheckout = () => {
    navigate('/checkout');
  };

  if (cart.items.length === 0) {
    return (
      <div className="min-h-screen bg-neutral-50/50 pb-20">
        {/* Header */}
        <div className="bg-white/80 backdrop-blur-md border-b border-neutral-200 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 md:px-8 pt-[calc(0.875rem+var(--status-bar-inset))] pb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate(-1)}
                className="p-1.5 hover:bg-neutral-50 rounded-lg transition-colors flex items-center justify-center text-neutral-600 hover:text-neutral-900"
                title="Go back"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <div>
                <h1 className="text-lg md:text-xl font-bold text-neutral-800 tracking-tight">Your Basket</h1>
                <p className="hidden xs:flex text-[10px] md:text-xs font-medium text-neutral-500 items-center gap-2 mt-0.5">
                  <svg className="w-3 h-3 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  Safe & Secure Delivery
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex flex-col items-center justify-start pt-6 pb-8 px-4 text-center bg-white/50 backdrop-blur-sm rounded-3xl border border-white max-w-2xl mx-auto shadow-sm">
            <div className="relative mb-4 group">
              <div className="absolute inset-0 bg-pink-200 rounded-full blur-3xl opacity-20 group-hover:opacity-40 transition-opacity" />
              <img 
                src="/assets/empty-cart.png" 
                alt="Empty Cart" 
                className="w-32 h-32 md:w-52 md:h-52 object-contain relative transition-transform duration-700 hover:scale-110"
              />
            </div>
            <h2 className="text-xl md:text-3xl font-black text-neutral-900 mb-2 tracking-tight">Your basket feels light</h2>
            <p className="text-neutral-500 mb-4 max-w-sm mx-auto font-medium text-xs md:text-base px-2">
              It looks like you haven't added anything to your cart yet. Let's find some amazing products for you!
            </p>
            <Link to="/">
              <Button 
                variant="pinkOutline"
                className="h-10 md:h-12 px-6 md:px-8 text-xs md:text-sm font-black uppercase tracking-widest active:scale-95 transition-all shadow-lg hover:shadow-pink-100 border-2"
              >
                Start Shopping
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50/50 pb-20">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-md border-b border-neutral-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 md:px-8 pt-[calc(0.875rem+var(--status-bar-inset))] pb-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="p-1.5 hover:bg-neutral-50 rounded-lg transition-colors flex items-center justify-center text-neutral-600 hover:text-neutral-900"
              title="Go back"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div>
              <h1 className="text-lg md:text-xl font-bold text-neutral-800 tracking-tight">Your Basket</h1>
              <p className="text-xs md:text-sm font-medium text-neutral-500 mt-1 flex items-center gap-2">
                <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                Safe & Secure Delivery • in {appConfig.estimatedDeliveryTime}
              </p>
            </div>
          </div>
          {cart.items.length > 0 && (
            <button
              onClick={() => {
                if (window.confirm('Are you sure you want to clear your cart?')) {
                  clearCart();
                }
              }}
              className="text-sm font-bold text-red-500 hover:text-red-600 transition-colors bg-red-50 px-4 py-2 rounded-xl"
            >
              Clear All
            </button>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          
          {/* Cart Items Column */}
          <div className="lg:col-span-2 space-y-4">
            <ClosedShopNotice
              storeNames={closedItems.map((item) => closedShops[item.product.id])}
              onRemoveItems={removeClosedItems}
            />
            {cart.items.map((item) => {
              const { displayPrice, mrp, hasDiscount } = calculateProductPrice(item.product, item.variant);
              // `item.variant` holds the variation id for API-loaded items but the
              // variant TITLE for locally added ones, so derive both and pass both:
              // matching on either one keeps the controls working in all cases.
              const variantId =
                (item.product as any).variantId ||
                (item.product as any).selectedVariant?._id ||
                item.variant;
              const variantTitle =
                (item.product as any).variantTitle ||
                (item.product as any).pack ||
                item.variant;
              return (
                <div
                  key={item.product.id + (item.variant || '')}
                  className="bg-white rounded-2xl border border-neutral-100 p-4 md:p-6 shadow-[0_2px_15px_rgba(0,0,0,0.02)] hover:shadow-[0_8px_30px_rgba(0,0,0,0.04)] transition-all duration-300 group"
                >
                  <div className="flex gap-4 md:gap-8">
                    {/* Product Image */}
                    <div className="w-24 h-24 md:w-32 md:h-32 bg-neutral-50 rounded-2xl flex items-center justify-center flex-shrink-0 overflow-hidden border border-neutral-100 group-hover:scale-[1.02] transition-transform">
                      {item.product.imageUrl || item.product.mainImage || (item as any).productImage ? (
                        <img
                          src={getImageUrl(item.product?.imageUrl || item.product?.mainImage || (item as any).productImage)}
                          alt={item.product?.name || (item as any).productName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-3xl font-black text-neutral-200">
                          {item.product.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>

                    {/* Product Info */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-neutral-800 text-sm md:text-lg line-clamp-1 group-hover:text-[#ff3269] transition-colors">
                            {item.product.name}
                          </h3>
                          <button
                            onClick={() => removeFromCart(item.product.id, variantId, variantTitle)}
                            className="text-neutral-300 hover:text-red-500 transition-colors p-1"
                            aria-label="Remove item"
                          >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </button>
                        </div>
                        <p className="text-xs md:text-sm font-medium text-neutral-400 uppercase tracking-wide mb-3">
                          {(item.product as any).variantTitle || (item.product as any).pack}
                        </p>
                        {closedShops[item.product.id] && (
                          <p className="text-[10px] font-bold text-red-600 uppercase tracking-wider mb-3">Shop closed</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-end justify-between gap-4">
                        <div className="flex flex-col gap-1">
                           <div className="flex items-center gap-2">
                            <span className="text-base md:text-xl font-bold text-neutral-800">
                              ₹{displayPrice.toLocaleString('en-IN')}
                            </span>
                            {hasDiscount && (
                              <span className="text-xs md:text-sm text-neutral-400 line-through font-medium">
                                ₹{mrp.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                          {item.taxBreakdown && item.taxBreakdown.taxAmount > 0 && (
                            <span className="text-[10px] text-neutral-400 font-medium">
                              (Incl. {item.taxBreakdown.taxPercentage}% {item.taxBreakdown.taxName})
                            </span>
                          )}
                          {hasDiscount && (
                            <span className="text-[10px] font-black text-green-600 uppercase tracking-wider bg-green-50 px-2 py-0.5 rounded-full w-fit">
                              Saved ₹{(mrp - displayPrice).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center bg-neutral-100/50 rounded-xl p-1 border border-neutral-100">
                          <button
                            onClick={() => updateQuantity(item.product.id, item.quantity - 1, variantId, variantTitle)}
                            className="w-8 h-8 md:w-10 md:h-10 flex items-center justify-center text-neutral-600 hover:bg-white hover:text-[#ff3269] rounded-lg transition-all font-black"
                          >
                            −
                          </button>
                          <span className="text-sm md:text-base font-bold text-neutral-800 min-w-[2.5rem] md:min-w-[3rem] text-center">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.product.id, item.quantity + 1, variantId, variantTitle)}
                            className="w-8 h-8 md:w-10 md:h-10 flex items-center justify-center text-neutral-600 hover:bg-white hover:text-[#ff3269] rounded-lg transition-all font-black"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Order Summary Column */}
          <div className="lg:sticky lg:top-[120px]">
            <div className="bg-white rounded-[2rem] border border-neutral-100 p-6 md:p-8 shadow-[0_20px_50px_rgba(0,0,0,0.04)] relative overflow-hidden">
              {/* Decorative Gradient Background */}
              <div className="absolute top-0 right-0 w-32 h-32 bg-pink-50 rounded-full blur-3xl -mr-16 -mt-16 opacity-50" />
              
              <h2 className="text-lg md:text-xl font-bold text-neutral-800 mb-6 relative">Bill Summary</h2>
              
              <div className="space-y-4 mb-8 relative">
                {/* Same prices the products show: GST is already inside them */}
                <div className="flex justify-between items-center text-neutral-500 text-sm md:text-base">
                  <span className="font-medium">
                    Item total{(cart.totalTax || 0) > 0 && <span className="text-xs text-neutral-400"> (incl. GST)</span>}
                  </span>
                  <span className="font-semibold text-neutral-800">₹{cart.total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between items-center text-neutral-500 text-sm md:text-base">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium">Platform Fee</span>
                    <svg className="w-3.5 h-3.5 text-neutral-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                       <circle cx="12" cy="12" r="10" />
                       <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                    </svg>
                  </div>
                  <span className="font-semibold text-neutral-800">₹{platformFee.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between items-center text-neutral-500 text-sm md:text-base border-b border-neutral-100 pb-4">
                  <span className="font-medium">Delivery Fee</span>
                  <span className={`font-semibold ${deliveryFee === 0 ? 'text-green-600' : 'text-neutral-800'}`}>
                    {deliveryFee === 0 ? 'FREE' : `₹${deliveryFee.toLocaleString('en-IN')}`}
                  </span>
                </div>
                <div className="flex justify-between items-center text-neutral-800 text-base md:text-lg pt-2">
                  <span className="font-bold">Total Payable</span>
                  <span className="font-black">₹{(cart.total + platformFee + deliveryFee).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                </div>
                {(cart.totalTax || 0) > 0 && (
                  <p className="text-xs text-neutral-500">
                    Includes ₹{(cart.totalTax || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} GST. No extra tax is added.
                  </p>
                )}

            {cart.total < threshold && (
                  <div className="mt-4 p-4 bg-sky-50 rounded-2xl border border-sky-100">
                    <div className="flex items-center justify-between mb-2">
                       <span className="text-[10px] font-black text-sky-500 uppercase tracking-widest">Free Delivery Goal</span>
                       <span className="text-xs font-bold text-sky-600">₹{cart.total} / ₹{threshold}</span>
                    </div>
                    <div className="w-full h-1.5 bg-sky-100 rounded-full overflow-hidden">
                       <div 
                         className="h-full bg-sky-500 rounded-full transition-all duration-1000"
                         style={{ width: `${Math.min((cart.total / threshold) * 100, 100)}%` }}
                       />
                    </div>
                    <p className="text-[11px] font-medium text-sky-700 mt-2">
                      Add ₹{(threshold - cart.total).toLocaleString('en-IN')} more to get <span className="font-black">FREE delivery!</span>
                    </p>
                  </div>
                )}
              </div>

              <div className="border-t-2 border-dashed border-neutral-100 pt-6 mb-8">
                <div className="flex justify-between items-center group">
                  <span className="text-base md:text-lg font-bold text-neutral-800">Total to pay</span>
                  <div className="text-right">
                    <span className="text-lg md:text-2xl font-bold text-neutral-800 group-hover:text-[#ff3269] transition-colors">
                      ₹{totalAmount.toLocaleString('en-IN')}
                    </span>
                    <p className="text-[10px] font-medium text-green-600 uppercase tracking-widest mt-1">Inclusive of all taxes</p>
                  </div>
                </div>
              </div>

              <Button
                variant="pinkOutline"
                size="lg"
                onClick={handleCheckout}
                disabled={closedItems.length > 0}
                className="w-full h-12 md:h-14 text-base md:text-lg font-black uppercase tracking-widest rounded-xl active:scale-95 transition-all shadow-md hover:shadow-pink-100 border-2"
              >
                {closedItems.length > 0 ? 'Shop is closed' : 'Proceed to Checkout'}
              </Button>
              
              <div className="mt-6 flex items-center justify-center gap-2 text-neutral-400">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className="text-[10px] font-black uppercase tracking-widest">100% Safe Payments</span>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

