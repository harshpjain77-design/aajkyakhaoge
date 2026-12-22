import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import AuthDrawer from './components/AuthDrawer';
import LocationModal from './components/LocationModal';
import ReplaceCartModal from './components/ReplaceCartModal';
import LandingPage from './pages/LandingPage';
import HomePage from './pages/HomePage';
import RestaurantPage from './pages/RestaurantPage';
import SearchPage from './pages/SearchPage';
import OffersPage from './pages/OffersPage';
import CheckoutPage from './pages/CheckoutPage';
import OrdersPage from './pages/OrdersPage';
import OrderTrackingPage from './pages/OrderTrackingPage';
import FavoritesPage from './pages/FavoritesPage';
import SwiggyLivePage from './pages/SwiggyLivePage';

export default function App() {
  const { pathname } = useLocation();
  const isLanding = pathname === '/';

  return (
    <div className="app-shell">
      {!isLanding && <Navbar />}
      <main className="app-main">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/restaurants" element={<HomePage />} />
          <Route path="/restaurants/:slug" element={<RestaurantPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/offers" element={<OffersPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderTrackingPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/live" element={<SwiggyLivePage />} />
          <Route path="*" element={<Navigate to="/restaurants" replace />} />
        </Routes>
      </main>
      <Footer />

      <AuthDrawer />
      <LocationModal />
      <ReplaceCartModal />
    </div>
  );
}
