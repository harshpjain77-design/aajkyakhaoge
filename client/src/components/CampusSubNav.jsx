import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  Package,
  Sparkles,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/campus-drop', label: 'Order Drop', icon: GraduationCap, end: true },
  { to: '/budget-buddy', label: 'Budget Buddy', icon: Sparkles, end: true },
  { to: '/campus-drop/plans', label: 'Meal Plans', icon: CalendarDays, end: false },
  { to: '/campus-drop/forecast', label: 'Provider Forecast', icon: ClipboardList, end: false },
  { to: '/campus-drop/orders', label: 'My Drops', icon: Package, end: false },
  { to: '/campus-drop/economics', label: 'Economics', icon: BarChart3, end: false },
];

export default function CampusSubNav({ activeOrdersCount = 0, activePlansCount = 0 }) {
  return (
    <div className="campus-subnav" role="navigation" aria-label="Campus Drop sections">
      <div className="campus-subnav-inner">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => {
          const badge =
            to === '/campus-drop/orders' && activeOrdersCount > 0
              ? activeOrdersCount
              : to === '/campus-drop/plans' && activePlansCount > 0
              ? activePlansCount
              : 0;
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `campus-subnav-link ${isActive ? 'active' : ''}`}
            >
              <Icon size={15} />
              <span>{label}</span>
              {badge > 0 && <span className="subnav-badge">{badge}</span>}
            </NavLink>
          );
        })}
      </div>
    </div>
  );
}
