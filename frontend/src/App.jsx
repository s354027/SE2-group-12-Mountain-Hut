import { Routes, Route } from "react-router-dom";
import Layout from "./components/Layout.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Home from "./pages/Home.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import StaffRegister from "./pages/StaffRegister.jsx";
import Search from "./pages/Search.jsx";
import Meals from "./pages/Meals.jsx";
import Booking from "./pages/Booking.jsx";
import StaffSlots from "./pages/StaffSlots.jsx";
import StaffBooking from "./pages/StaffBooking.jsx";
import StaffMenus from "./pages/StaffMenus.jsx";
import NotFound from "./pages/NotFound.jsx";
import BookingsPage from "./pages/hiker/BookingsPage.jsx";
import MyHikes from "./pages/hiker/MyHikes.jsx";
import ChangePassword from "./pages/ChangePassword.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import ActiveHikes from "./pages/staff/ActiveHikes.jsx";
import RegisterHike from "./pages/hiker/RegisterHike.jsx";
import BookingsManager from "./pages/staff/BookingsManager.jsx";
import Occupancy from "./pages/staff/Occupancy.jsx";

// One route per page. Each person fills in "their" page (see README).
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        {/* public */}
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/search" element={<Search />} />
        <Route path="/meals" element={<Meals />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        {/* any logged user */}
        <Route element={<ProtectedRoute />}>
          <Route path="/change-password" element={<ChangePassword />} />
        </Route>

        {/* hiker only */}
        <Route element={<ProtectedRoute roles={["HIKER"]} />}>
          <Route path="/booking" element={<Booking />} />
          <Route path="/bookings" element={<BookingsPage />} />
          <Route path="/hikes" element={<MyHikes registrationAvailable={true} />} />
          <Route path="/hikes/new" element={<RegisterHike />} />
        </Route>

        {/* hut staff only */}
        <Route element={<ProtectedRoute roles={["EMPLOYEE", "WARDEN"]} />}>
          <Route path="/staff/slots" element={<StaffSlots />} />
          <Route path="/staff/menus" element={<StaffMenus />} />
          <Route path="/staff/bookings/new" element={<StaffBooking />} />
          <Route path="/staff/hikes/active" element={<ActiveHikes />} />
          <Route path="/staff/bookings" element={<BookingsManager />} />
          <Route path="/staff/occupancy" element={<Occupancy />} />
        </Route>

        {/* warden only */}
        <Route element={<ProtectedRoute roles={["WARDEN"]} />}>
          <Route path="/admin/staff/new" element={<StaffRegister />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
