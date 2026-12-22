import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import LocationModal from './components/LocationModal';
import ReplaceCartModal from './components/ReplaceCartModal';
import HomePage from './pages/HomePage';
import RestaurantPage from './pages/RestaurantPage';
import SearchPage from './pages/SearchPage';
import OffersPage from './pages/OffersPage';
import CheckoutPage from './pages/CheckoutPage';
import OrdersPage from './pages/OrdersPage';
import OrderTrackingPage from './pages/OrderTrackingPage';
import FavoritesPage from './pages/FavoritesPage';
import CampusDropPage from './pages/CampusDropPage';
import CampusOrdersPage from './pages/CampusOrdersPage';
import CampusOrderPage from './pages/CampusOrderPage';
import CampusEconomicsPage from './pages/CampusEconomicsPage';
import BudgetBuddyPage from './pages/BudgetBuddyPage';
import SwiggyLivePage from './pages/SwiggyLivePage';

export default function App() {
  return (
    <div className="app-shell">
      <Navbar />
      <main className="app-main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/restaurants" element={<HomePage />} />
          <Route path="/restaurants/:slug" element={<RestaurantPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/offers" element={<OffersPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderTrackingPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/campus-drop" element={<CampusDropPage />} />
          <Route path="/campus-drop/orders" element={<CampusOrdersPage />} />
          <Route path="/campus-drop/orders/:id" element={<CampusOrderPage />} />
          <Route path="/campus-drop/economics" element={<CampusEconomicsPage />} />
          <Route path="/budget-buddy" element={<BudgetBuddyPage />} />
          <Route path="/live" element={<SwiggyLivePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />

      <LocationModal />
      <ReplaceCartModal />
    </div>
  );
}
