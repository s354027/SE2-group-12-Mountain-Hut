import { createContext, useContext, useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";

const AlertsContext = createContext(null);
const configuredPollInterval = Number(
  import.meta.env.VITE_ALERT_POLL_INTERVAL_MS,
);
const ALERT_POLL_INTERVAL_MS =
  Number.isFinite(configuredPollInterval) && configuredPollInterval > 0
    ? configuredPollInterval
    : 60 * 1000;

export function AlertsProvider({ children }) {
  const [alerts, setAlerts] = useState([]);
  const acknowledgedIds = useRef(new Set());

  const { user } = useAuth();

  useEffect(() => {
    acknowledgedIds.current.clear();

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
          setAlerts((currentAlerts) => {
            const currentIds = new Set(
              currentAlerts.map((alert) => alert.id),
            );
            const newAlerts = fetchedAlerts.filter(
              (alert) =>
                !currentIds.has(alert.id) &&
                !acknowledgedIds.current.has(alert.id),
            );

            return [...currentAlerts, ...newAlerts];
          });
        }
      } catch (error) {
        console.error("Failed to fetch alerts:", error);
      } finally {
        fetching = false;
      }
    }

    void fetchAlerts();
    const timer = setInterval(fetchAlerts, ALERT_POLL_INTERVAL_MS);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user]);

  async function acknowledgeAlert(alertId) {
    try {
      await api.patch(`/hike-alerts/${alertId}/ack`);
      acknowledgedIds.current.add(alertId);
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
