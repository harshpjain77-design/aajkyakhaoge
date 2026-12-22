import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../api/client';

const AppContext = createContext(null);

const EMPTY_CART = {
  restaurant: null,
  items: [],
  bill: {
    itemCount: 0,
    itemTotal: 0,
    deliveryFee: 0,
    platformFee: 0,
    gst: 0,
    discount: 0,
    toPay: 0,
    appliedCoupon: null,
  },
};

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [cart, setCart] = useState(EMPTY_CART);
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [cities, setCities] = useState([]);
  const [selectedCity, setSelectedCityState] = useState(
    () => localStorage.getItem('akk_city') || 'All Cities'
  );
  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });
  const [locationOpen, setLocationOpen] = useState(false);
  const [replacePrompt, setReplacePrompt] = useState(null);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = 'default') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const setSelectedCity = useCallback((cityName) => {
    setSelectedCityState(cityName);
    localStorage.setItem('akk_city', cityName);
  }, []);

  const refreshCart = useCallback(async () => {
    if (!getStoredToken()) {
      setCart(EMPTY_CART);
      return;
    }
    try {
      const data = await apiFetch('/api/cart');
      setCart(data);
    } catch {
      setCart(EMPTY_CART);
    }
  }, []);

  const refreshFavorites = useCallback(async () => {
    if (!getStoredToken()) {
      setFavoriteIds([]);
      return;
    }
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
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    apiFetch('/api/auth/me')
      .then(async (d) => {
        setUser(d.user);
        await Promise.all([refreshCart(), refreshFavorites()]);
      })
      .catch(() => {
        setStoredToken('');
        setUser(null);
        setCart(EMPTY_CART);
        setFavoriteIds([]);
      })
      .finally(() => setAuthReady(true));
  }, [refreshCart, refreshFavorites]);

  const openAuth = useCallback((mode = 'login') => {
    setAuthModal({ open: true, mode });
  }, []);

  const closeAuth = useCallback(() => {
    setAuthModal((prev) => ({ ...prev, open: false }));
  }, []);

  const loginSuccess = useCallback(
    async (token, nextUser) => {
      setStoredToken(token);
      setUser(nextUser);
      closeAuth();
      await Promise.all([refreshCart(), refreshFavorites()]);
      toast(`Welcome, ${nextUser.name.split(' ')[0]}!`, 'success');
    },
    [closeAuth, refreshCart, refreshFavorites, toast]
  );

  const logout = useCallback(() => {
    setStoredToken('');
    setUser(null);
    setCart(EMPTY_CART);
    setFavoriteIds([]);
    toast('Signed out.');
  }, [toast]);

  const addItemToCart = useCallback(
    async (restaurantId, itemId, { quantity = 1, replaceCart = false } = {}) => {
      if (!user) {
        openAuth('login');
        toast('Please sign in to add items to your cart.');
        return false;
      }
      try {
        const data = await apiFetch('/api/cart/items', {
          method: 'POST',
          body: { restaurantId, itemId, quantity, replaceCart },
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
    [user, openAuth, toast]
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
      if (!user) return;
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
    [user, toast]
  );

  const clearCart = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch('/api/cart', { method: 'DELETE' });
      setCart(data);
    } catch (err) {
      toast(err.message || 'Could not clear cart.', 'error');
    }
  }, [user, toast]);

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
      if (!user) {
        openAuth('login');
        toast('Sign in to save favorite restaurants.');
        return;
      }
      try {
        const data = await apiFetch(`/api/favorites/${restaurantId}`, { method: 'POST' });
        setFavoriteIds(data.favoriteIds || []);
        toast(data.favorited ? 'Saved to favorites.' : 'Removed from favorites.');
      } catch (err) {
        toast(err.message || 'Could not update favorites.', 'error');
      }
    },
    [user, openAuth, toast]
  );

  const value = useMemo(
    () => ({
      user,
      authReady,
      cart,
      setCart,
      favoriteIds,
      cities,
      selectedCity,
      setSelectedCity,
      authModal,
      openAuth,
      closeAuth,
      loginSuccess,
      logout,
      locationOpen,
      setLocationOpen,
      replacePrompt,
      setReplacePrompt,
      confirmReplaceCart,
      addItemToCart,
      updateCartQuantity,
      clearCart,
      refreshCart,
      applyCoupon,
      removeCoupon,
      toggleFavorite,
      toast,
    }),
    [
      user,
      authReady,
      cart,
      favoriteIds,
      cities,
      selectedCity,
      setSelectedCity,
      authModal,
      openAuth,
      closeAuth,
      loginSuccess,
      logout,
      locationOpen,
      replacePrompt,
      confirmReplaceCart,
      addItemToCart,
      updateCartQuantity,
      clearCart,
      refreshCart,
      applyCoupon,
      removeCoupon,
      toggleFavorite,
      toast,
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
