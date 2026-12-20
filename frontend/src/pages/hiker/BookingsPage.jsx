import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { api } from "../../api/client.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { fadeInUpOnMount } from "../../motionPresets.js";

import BookingsList from "../../components/BookingsList";
import PhotoHeroBackdrop from "../../components/PhotoHeroBackdrop.jsx";

export default function BookingsPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function getBookings() {
      setLoading(true);
      setError("");

      try {
        const result = await api.get(
          `/hikers/${user.id}/bookings?upcoming=true`,
        );
        if (active) setBookings(result);
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    if (user?.id) void getBookings();
    return () => {
      active = false;
    };
  }, [user?.id]);

  function updateBooking(updatedBooking) {
    setBookings((current) => {
      return current.map((booking) =>
        booking.id === updatedBooking.id
          ? { ...booking, ...updatedBooking }
          : booking,
      );
    });
  }

  return (
    <section className="hiker-bookings">
      <motion.header {...fadeInUpOnMount} className="hiker-bookings-hero photo-hero">
        <PhotoHeroBackdrop src="/images/hero-dining-room.jpg" />
        <div className="photo-hero-copy">
          <h1>Your Bookings</h1>
          <p className="hiker-bookings-intro">
            Manage your upcoming stays at the mountain hut
          </p>
        </div>
      </motion.header>
      {loading ? (
        <div
          className="hiker-bookings-loading d-flex justify-content-center"
          role="status"
          aria-label="Loading your bookings"
        >
          <span className="spinner-border" aria-hidden="true" />
          <span className="visually-hidden">Loading your bookings...</span>
        </div>
      ) : error ? (
        <p className="form-error" role="alert">{error}</p>
      ) : (
        <BookingsList
          bookings={bookings}
          hikerId={user.id}
          onBookingUpdated={updateBooking}
        />
      )}
    </section>
  );
}
