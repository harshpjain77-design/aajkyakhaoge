import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api/client';

const AppContext = createContext(null);

const EMPTY_CART = {
  restaurant: null,
  items: [],
  context: {
    fulfillmentMethod: 'DELIVERY',
    addressId: null,
    timeTier: 'auto',
    demandTier: 'auto',
  },
  bill: {
    itemCount: 0,
    itemTotal: 0,
    fulfillmentMethod: 'DELIVERY',
    baseDeliveryFee: 0,
    distanceFee: 0,
    timeFee: 0,
    demandFee: 0,
    deliveryFee: 0,
    platformFee: 0,
    gst: 0,
    discount: 0,
    toPay: 0,
    appliedCoupon: null,
    pricingFactors: null,
  },
};

function loadSavedNumber(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const num = Number(raw);
  return !Number.isNaN(num) && num > 0 ? Math.round(num) : null;
}

export function AppProvider({ children }) {
  const [cart, setCart] = useState(EMPTY_CART);
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [cities, setCities] = useState([]);
  const [selectedCity, setSelectedCityState] = useState(
    () => localStorage.getItem('swiggy_city') || 'All Cities'
  );
  const [locationOpen, setLocationOpen] = useState(false);
  // Pages with their own idea of location (a college, not a city) can take over the header button.
  const [place, setPlace] = useState(null);
  const [replacePrompt, setReplacePrompt] = useState(null);
  const [toasts, setToasts] = useState([]);

  // Shared All-In Checkout Filter state (persisted across Home, Search, Restaurant, Checkout)
  const [maxAllIn, setMaxAllInState] = useState(() => loadSavedNumber('swiggy_max_all_in'));
  const [fulfillment, setFulfillmentState] = useState(
    () => localStorage.getItem('swiggy_fulfillment') || 'DELIVERY'
  );
  const [timeTier, setTimeTierState] = useState(
    () => localStorage.getItem('swiggy_time_tier') || 'auto'
  );
  const [demandTier, setDemandTierState] = useState(
    () => localStorage.getItem('swiggy_demand_tier') || 'auto'
  );
  const [activeAddressId, setActiveAddressIdState] = useState(
    () => localStorage.getItem('swiggy_address_id') || ''
  );
  const [addresses, setAddresses] = useState([]);

  const toast = useCallback((message, type = 'default') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const setSelectedCity = useCallback((cityName) => {
    setSelectedCityState(cityName);
    localStorage.setItem('swiggy_city', cityName);
  }, []);

  const setMaxAllIn = useCallback((val) => {
    if (val === null || val === undefined || val === '' || Number(val) <= 0) {
      setMaxAllInState(null);
      localStorage.removeItem('swiggy_max_all_in');
    } else {
      const rounded = Math.round(Number(val));
      setMaxAllInState(rounded);
      localStorage.setItem('swiggy_max_all_in', String(rounded));
    }
  }, []);

  const setFulfillment = useCallback((method) => {
    const val = String(method || '').toUpperCase();
    const norm = ['PICKUP', 'DROP', 'DELIVERY'].includes(val) ? val : 'DELIVERY';
    setFulfillmentState(norm);
    localStorage.setItem('swiggy_fulfillment', norm);
  }, []);

  const setTimeTier = useCallback((tier) => {
    const norm = ['auto', 'off_peak', 'peak', 'late_night'].includes(tier) ? tier : 'auto';
    setTimeTierState(norm);
    localStorage.setItem('swiggy_time_tier', norm);
  }, []);

  const setDemandTier = useCallback((tier) => {
    const norm = ['auto', 'normal', 'high', 'surge'].includes(tier) ? tier : 'auto';
    setDemandTierState(norm);
    localStorage.setItem('swiggy_demand_tier', norm);
  }, []);

  const setActiveAddressId = useCallback((id) => {
    const val = id || '';
    setActiveAddressIdState(val);
    if (val) localStorage.setItem('swiggy_address_id', val);
    else localStorage.removeItem('swiggy_address_id');
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const data = await apiFetch('/api/cart');
      setCart(data);
    } catch {
      setCart(EMPTY_CART);
    }
  }, []);

  const updateCartContext = useCallback(
    async (patch = {}) => {
      try {
        const data = await apiFetch('/api/cart/context', {
          method: 'PATCH',
          body: {
            ...patch,
            maxAllIn: patch.maxAllIn !== undefined ? patch.maxAllIn : maxAllIn,
          },
        });
        setCart(data);
        return data;
      } catch (err) {
        toast(err.message || 'Could not refresh pricing.', 'error');
        return null;
      }
    },
    [maxAllIn, toast]
  );

  const refreshAddresses = useCallback(async () => {
    try {
      const data = await apiFetch('/api/addresses');
      setAddresses(data.addresses || []);
      return data.addresses || [];
    } catch {
      setAddresses([]);
      return [];
    }
  }, []);

  const refreshFavorites = useCallback(async () => {
    try {
      const data = await apiFetch('/api/favorites');
      setFavoriteIds(data.favoriteIds || []);
    } catch {
      setFavoriteIds([]);
    }
  }, []);

  useEffect(() => {
    apiFetch('/api/restaurants/meta/cities')
      .then((d) => setCities(d.cities || []))
      .catch(() => {});
    refreshCart();
    refreshFavorites();
    refreshAddresses();
  }, [refreshCart, refreshFavorites, refreshAddresses]);

  // Unified helpers that update local state AND immediately sync server cart pricing
  const selectFulfillment = useCallback(
    async (method) => {
      const val = String(method || '').toUpperCase();
      const norm = ['PICKUP', 'DROP', 'DELIVERY'].includes(val) ? val : 'DELIVERY';
      setFulfillmentState(norm);
      localStorage.setItem('swiggy_fulfillment', norm);
      return updateCartContext({ fulfillmentMethod: norm });
    },
    [updateCartContext]
  );

  const selectTimeTier = useCallback(
    async (tier) => {
      const norm = ['auto', 'off_peak', 'peak', 'late_night'].includes(tier) ? tier : 'auto';
      setTimeTierState(norm);
      localStorage.setItem('swiggy_time_tier', norm);
      return updateCartContext({ timeTier: norm });
    },
    [updateCartContext]
  );

  const selectDemandTier = useCallback(
    async (tier) => {
      const norm = ['auto', 'normal', 'high', 'surge'].includes(tier) ? tier : 'auto';
      setDemandTierState(norm);
      localStorage.setItem('swiggy_demand_tier', norm);
      return updateCartContext({ demandTier: norm });
    },
    [updateCartContext]
  );

  const selectAddress = useCallback(
    async (id) => {
      const val = id || '';
      setActiveAddressIdState(val);
      if (val) localStorage.setItem('swiggy_address_id', val);
      else localStorage.removeItem('swiggy_address_id');
      return updateCartContext({ addressId: val || null });
    },
    [updateCartContext]
  );

  const addItemToCart = useCallback(
    async (restaurantId, itemId, { quantity = 1, replaceCart = false } = {}) => {
      try {
        const data = await apiFetch('/api/cart/items', {
          method: 'POST',
          body: {
            restaurantId,
            itemId,
            quantity,
            replaceCart,
            fulfillmentMethod: fulfillment,
            timeTier,
            demandTier,
          },
        });
        setCart(data);
        setReplacePrompt(null);
        toast(replaceCart ? 'Cart replaced with new item.' : 'Added to cart!', 'success');
        return true;
      } catch (err) {
        if (err.status === 409 && err.data?.code === 'DIFFERENT_RESTAURANT') {
          setReplacePrompt({
            restaurantId,
            itemId,
            quantity,
            currentRestaurantName: err.data.currentRestaurantName,
            newRestaurantName: err.data.newRestaurantName,
          });
          return false;
        }
        toast(err.message || 'Could not add item.', 'error');
        return false;
      }
    },
    [toast, fulfillment, timeTier, demandTier]
  );

  const confirmReplaceCart = useCallback(async () => {
    if (!replacePrompt) return;
    await addItemToCart(replacePrompt.restaurantId, replacePrompt.itemId, {
      quantity: replacePrompt.quantity,
      replaceCart: true,
    });
  }, [replacePrompt, addItemToCart]);

  const updateCartQuantity = useCallback(
    async (itemId, quantity) => {
      try {
        const data = await apiFetch(`/api/cart/items/${itemId}`, {
          method: 'PATCH',
          body: { quantity },
        });
        setCart(data);
      } catch (err) {
        toast(err.message || 'Could not update cart.', 'error');
      }
    },
    [toast]
  );

  const clearCart = useCallback(async () => {
    try {
      const data = await apiFetch('/api/cart', { method: 'DELETE' });
      setCart(data);
    } catch (err) {
      toast(err.message || 'Could not clear cart.', 'error');
    }
  }, [toast]);

  const applyCoupon = useCallback(
    async (code) => {
      const data = await apiFetch('/api/cart/coupon', {
        method: 'POST',
        body: { code },
      });
      setCart(data);
      toast(`Coupon ${code.toUpperCase()} applied!`, 'success');
      return data;
    },
    [toast]
  );

  const removeCoupon = useCallback(async () => {
    const data = await apiFetch('/api/cart/coupon', { method: 'DELETE' });
    setCart(data);
    toast('Coupon removed.');
  }, [toast]);

  const toggleFavorite = useCallback(
    async (restaurantId) => {
      try {
        const data = await apiFetch(`/api/favorites/${restaurantId}`, { method: 'POST' });
        setFavoriteIds(data.favoriteIds || []);
        toast(data.favorited ? 'Saved to favorites.' : 'Removed from favorites.');
      } catch (err) {
        toast(err.message || 'Could not update favorites.', 'error');
      }
    },
    [toast]
  );

  const value = useMemo(
    () => ({
      cart,
      setCart,
      favoriteIds,
      cities,
      selectedCity,
      setSelectedCity,
      locationOpen,
      setLocationOpen,
      place,
      setPlace,
      replacePrompt,
      setReplacePrompt,
      confirmReplaceCart,
      addItemToCart,
      updateCartQuantity,
      clearCart,
      refreshCart,
      updateCartContext,
      applyCoupon,
      removeCoupon,
      toggleFavorite,
      toast,
      maxAllIn,
      setMaxAllIn,
      fulfillment,
      setFulfillment,
      timeTier,
      setTimeTier,
      demandTier,
      setDemandTier,
      activeAddressId,
      setActiveAddressId,
      addresses,
      setAddresses,
      refreshAddresses,
      selectFulfillment,
      selectTimeTier,
      selectDemandTier,
      selectAddress,
    }),
    [
      cart,
      favoriteIds,
      cities,
      selectedCity,
      setSelectedCity,
      locationOpen,
      place,
      replacePrompt,
      confirmReplaceCart,
      addItemToCart,
      updateCartQuantity,
      clearCart,
      refreshCart,
      updateCartContext,
      applyCoupon,
      removeCoupon,
      toggleFavorite,
      toast,
      maxAllIn,
      setMaxAllIn,
      fulfillment,
      setFulfillment,
      timeTier,
      setTimeTier,
      demandTier,
      setDemandTier,
      activeAddressId,
      setActiveAddressId,
      addresses,
      refreshAddresses,
      selectFulfillment,
      selectTimeTier,
      selectDemandTier,
      selectAddress,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
