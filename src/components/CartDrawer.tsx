import React, { useEffect } from 'react';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedProductName,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';

export const CartDrawer: React.FC = () => {
  const {
    cartOpen,
    setCartOpen,
    cart,
    products,
    getProductStock,
    storeSettings,
    language,
    addToCart,
    updateCartQty,
    removeFromCart,
    navigate,
  } = useStore();
  const t = TRANSLATIONS[language];
  const freeShippingThreshold = storeSettings.freeDeliveryThreshold ?? 5000;

  useEffect(() => {
    if (!cartOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCartOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cartOpen, setCartOpen]);

  const lineItems = cart
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return product ? { ...item, product } : null;
    })
    .filter((x): x is { productId: string; quantity: number; product: (typeof products)[number] } => Boolean(x));

  const subtotal = lineItems.reduce((sum, item) => sum + getEffectiveProductPrice(item.product) * item.quantity, 0);
  const remainingForFreeShipping = freeShippingThreshold > 0 ? Math.max(0, freeShippingThreshold - subtotal) : 0;
  const progressRatio = freeShippingThreshold > 0 ? Math.min(1, subtotal / freeShippingThreshold) : 0;

  const cartIds = new Set(lineItems.map((i) => i.productId));
  const suggestedUpsell =
    products.find((p) => getProductStock(p.id).availableStock > 0 && !cartIds.has(p.id) && p.bestSeller) ||
    products.find((p) => getProductStock(p.id).availableStock > 0 && !cartIds.has(p.id));

  return (
    <AnimatePresence>
      {cartOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setCartOpen(false)}
          className="fixed inset-0 z-50 flex justify-end bg-[#1B1E32]/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={t.cartTitle}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FBF9FE] w-full max-w-md h-full flex flex-col shadow-2xl border-l border-[#E5DFF5]"
          >
            <div className="px-6 py-5 bg-white border-b border-[#EFEBF8] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5 text-[#5A60B8]" />
                <h2 className="font-serif text-2xl font-semibold text-[#1B1E32]">
                  {t.cartTitle}{' '}
                  <span className="text-base font-normal text-[#737894] tabular-nums">
                    ({lineItems.reduce((s, i) => s + i.quantity, 0)})
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close shopping bag"
                className="p-2 rounded-full text-[#737894] hover:bg-[#F3EFFB] hover:text-[#1B1E32] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Free delivery threshold progress meter */}
            {freeShippingThreshold > 0 && (
              <div className="px-6 py-3.5 bg-[#F4F1FA] space-y-2 border-b border-[#E7E1F6]">
                <p className="text-xs text-[#1B1E32] font-medium">
                  {remainingForFreeShipping > 0
                    ? `Add ${formatBDT(remainingForFreeShipping, language)} more for complimentary nationwide delivery.`
                    : 'Complimentary standard delivery unlocked across Bangladesh.'}
                </p>
                <div className="h-1.5 w-full bg-[#DFD9F2] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#6268BF] origin-left transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {lineItems.length === 0 ? (
                <div className="py-16 text-center space-y-4">
                  <ShoppingBag className="w-10 h-10 text-[#CFC8EA] mx-auto" />
                  <p className="font-serif text-xl text-[#1B1E32]">{t.emptyCart}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setCartOpen(false);
                      navigate('/shop');
                    }}
                    className="px-6 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors"
                  >
                    {t.shopNow}
                  </button>
                </div>
              ) : (
                lineItems.map(({ product, quantity }) => {
                  const localizedName = getLocalizedProductName(product, language);
                  return (
                    <div
                      key={product.id}
                      className="flex gap-4 pb-5 border-b border-[#ECE7F7]"
                    >
                      <a
                        href={`/product/${product.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setCartOpen(false);
                          navigate(`/product/${product.id}`);
                        }}
                        className="shrink-0"
                      >
                        <img
                          src={product.imageUrl}
                          alt={localizedName}
                          referrerPolicy="no-referrer"
                          className="w-20 h-20 object-cover rounded-2xl bg-[#F4F1FA] border border-[#ECE7F7]"
                        />
                      </a>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <a
                            href={`/product/${product.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              setCartOpen(false);
                              navigate(`/product/${product.id}`);
                            }}
                            className="font-serif text-base font-semibold text-[#1B1E32] hover:text-[#5A60B8] leading-snug truncate transition-colors"
                          >
                            {localizedName}
                          </a>
                          <button
                            type="button"
                            onClick={() => removeFromCart(product.id)}
                            aria-label={`Remove ${localizedName}`}
                            className="text-[#737894] hover:text-rose-700 p-1 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-xs text-[#737894] mb-1">
                          {product.brand} · {product.size}
                        </p>
                        {language === 'bn' && isProductBengaliTranslationMissing(product) && (
                          <p className="text-[10px] text-amber-800/90 font-medium mb-2">
                            বাংলা অনুবাদ প্রয়োজন
                          </p>
                        )}
                        <div className="flex items-center justify-between mt-2">
                          <div className="inline-flex items-center border border-[#DDD6F3] rounded-full bg-white">
                            <button
                              type="button"
                              onClick={() => updateCartQty(product.id, quantity - 1)}
                              aria-label={`Decrease quantity of ${localizedName}`}
                              className="p-1.5 text-[#1B1E32] hover:bg-[#F3EFFB] rounded-l-full"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-3 text-xs font-mono tabular-nums font-medium">{quantity}</span>
                            <button
                              type="button"
                              disabled={quantity >= getProductStock(product.id).availableStock}
                              onClick={() => updateCartQty(product.id, quantity + 1)}
                              aria-label={`Increase quantity of ${localizedName}`}
                              className="p-1.5 text-[#1B1E32] hover:bg-[#F3EFFB] rounded-r-full disabled:opacity-35"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-semibold tabular-nums text-[#1B1E32]">
                            {formatBDT(getEffectiveProductPrice(product) * quantity, language)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Suggested Ritual Pairing Upsell */}
              {suggestedUpsell && (() => {
                const upsellName = getLocalizedProductName(suggestedUpsell, language);
                return (
                  <div className="pt-2">
                    <p className="text-xs font-semibold text-[#5A60B8] mb-2.5">
                      {language === 'bn' ? 'আপনার রুটিনের সাথে যোগ করুন' : 'Pair with your ritual'}
                    </p>
                    <div className="p-3.5 rounded-2xl bg-white border border-[#ECE7F7] flex items-center gap-3">
                      <img
                        src={suggestedUpsell.imageUrl}
                        alt={upsellName}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-xl object-cover bg-[#F4F1FA] shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-serif text-sm font-semibold text-[#1B1E32] truncate">
                          {upsellName}
                        </p>
                        <p className="text-xs text-[#737894] tabular-nums">
                          {formatBDT(getEffectiveProductPrice(suggestedUpsell), language)} · {suggestedUpsell.size}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => addToCart(suggestedUpsell.id, 1)}
                        aria-label={`Add suggested ${upsellName} to bag`}
                        className="px-3.5 py-1.5 bg-[#F3EFFB] text-[#232745] hover:bg-[#232745] hover:text-white text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0"
                      >
                        {language === 'bn' ? '+ যোগ' : '+ Add'}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {lineItems.length > 0 && (
              <div className="p-6 border-t border-[#ECE7F7] bg-white space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[#4B506B]">{t.subtotal}</span>
                  <span className="text-xl font-semibold tabular-nums text-[#1B1E32]">
                    {formatBDT(subtotal, language)}
                  </span>
                </div>
                <p className="text-xs text-[#737894]">
                  Promo codes (ORLIVA10, GLOW300, FREEDEL) &amp; delivery applied at checkout.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    navigate('/cart');
                  }}
                  className="w-full py-2.5 px-5 bg-[#F4F1FA] text-[#1B1E32] text-xs font-semibold rounded-full hover:bg-[#EAE4F8] transition-colors"
                >
                  {language === 'bn' ? 'সম্পূর্ণ ব্যাগ দেখুন' : 'View Full Bag'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    navigate('/checkout');
                  }}
                  className="group w-full py-3.5 px-6 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(35,39,69,0.16)]"
                >
                  <span>{t.proceedToCheckout}</span>
                  <ArrowRight className="w-4 h-4 text-[#D9D6F7] transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
