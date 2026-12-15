import { createContext, useContext, useEffect, useState } from "react";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";

const AlertsContext = createContext(null);

export function AlertsProvider({ children }) {
  const [alerts, setAlerts] = useState([]);

  const { user } = useAuth();

  useEffect(() => {
    if (!user || !["EMPLOYEE", "WARDEN"].includes(user.role)) {
      setAlerts([]);
      return;
    }

    let active = true;
    let fetching = false;

    async function fetchAlerts() {
      if (fetching) {
        return;
      }

      fetching = true;

      try {
        const fetchedAlerts = await api.get("/hike-alerts");
        if (active) {
          setAlerts(fetchedAlerts);
        }
      } catch (error) {
        console.error("Failed to fetch alerts:", error);
      } finally {
        fetching = false;
      }
    }

    void fetchAlerts();
    const timer = setInterval(fetchAlerts, 60 * 1000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user]);

  async function acknowledgeAlert(alertId) {
    try {
      await api.patch(`/hike-alerts/${alertId}/ack`);
      setAlerts((prevAlerts) =>
        prevAlerts.filter((alert) => alert.id !== alertId),
      );
    } catch (error) {
      console.error("Failed to acknowledge alert:", error);
    }
  }

  return (
    <AlertsContext.Provider value={{ alerts, acknowledgeAlert }}>
      {children}
    </AlertsContext.Provider>
  );
}

export function useAlerts() {
  const context = useContext(AlertsContext);
  if (!context) {
    throw new Error("useAlerts must be used within an AlertsProvider");
  }
  return context;
}
