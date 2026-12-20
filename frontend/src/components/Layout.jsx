import { NavLink, Outlet } from 'react-router-dom';
import { motion, MotionConfig } from 'motion/react';
import { useAuth } from '../auth/AuthContext.jsx';
import { navHover } from '../motionPresets.js';
import StaffAlertComponent from './StaffAlertComponent.jsx';
import OverdueAlertPopup from './OverdueAlertPopup.jsx';

const MotionNavLink = motion.create(NavLink);

export default function Layout() {
  const { user, logout } = useAuth();
  const isStaff = user && ['EMPLOYEE', 'WARDEN'].includes(user.role);
  const isWarden = user?.role === 'WARDEN';
  const isHiker = user?.role === 'HIKER';

  return (
    <MotionConfig reducedMotion="user">
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <motion.header
        initial={{ opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="navbar"
      >
        <MotionNavLink {...navHover} className="brand" to="/" aria-label="Mountain Hut home">
          <span className="brand-name ms-2">Mountain <em>Hut</em><small>ALPINE HOSPITALITY</small></span>
        </MotionNavLink>
        <nav aria-label="Main navigation" className="main-nav">
          <MotionNavLink {...navHover} to="/" end>Home</MotionNavLink>
          {!isStaff && <MotionNavLink {...navHover} to="/search">Availability</MotionNavLink>}
          {!isStaff && <MotionNavLink {...navHover} to="/meals">Meals</MotionNavLink>}
          {isHiker && <MotionNavLink {...navHover} to="/bookings">Bookings</MotionNavLink>}
          {isHiker && <MotionNavLink {...navHover} to="/hikes" end>My hikes</MotionNavLink>}
          {isStaff && <MotionNavLink {...navHover} to="/staff/slots">Manage slots</MotionNavLink>}
          {isStaff && <MotionNavLink {...navHover} to="/staff/menus">Menus</MotionNavLink>}
          {isStaff && <MotionNavLink {...navHover} to="/staff/bookings">Bookings</MotionNavLink>}
          {isStaff && <MotionNavLink {...navHover} to="/staff/occupancy">Occupancy</MotionNavLink>}
          {isStaff && <MotionNavLink {...navHover} to="/staff/hikes/active">Active hikes</MotionNavLink>}
          {isWarden && <MotionNavLink {...navHover} to="/admin/staff/new">New staff</MotionNavLink>}
        </nav>
        <div className="nav-actions">
          {user ? (
            <>
              <span className="nav-role" title={`Signed in as ${user.role}`}>{user.role}</span>
              <motion.button {...navHover} type="button" className="nav-logout me-1" onClick={logout}>Log out</motion.button>
            </>
          ) : (
            <>
              <MotionNavLink {...navHover} className="nav-login" to="/login">Log in</MotionNavLink>
              <MotionNavLink {...navHover} className="nav-register" to="/register">Register</MotionNavLink>
            </>
          )}
        </div>
      </motion.header>
      <main className="content" id="main-content"><Outlet /></main>
      {isStaff && (
        <StaffAlertComponent
          renderAlert={({ alert, acknowledge }) => (
            <OverdueAlertPopup key={alert.id} alert={alert} acknowledge={acknowledge} />
          )}
        />
      )}
      <footer className="site-footer">
        <span>MOUNTAIN HUT <span aria-hidden="true">✳</span> A PLACE TO PAUSE</span>
        <span>MADE FOR THE MOUNTAINS</span>
      </footer>
    </div>
    </MotionConfig>
  );
}
