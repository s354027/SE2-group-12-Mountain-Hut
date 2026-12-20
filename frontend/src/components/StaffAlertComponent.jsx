import { useAlerts } from '../alerts/AlertsContext.jsx';

export default function StaffAlertComponent({ renderAlert }) {
  const { alerts, acknowledgeAlert } = useAlerts();
  const activeAlert = alerts[0];

  if (!activeAlert || typeof renderAlert !== 'function') {
    return null;
  }

  return renderAlert({
    alert: activeAlert,
    acknowledge: () => acknowledgeAlert(activeAlert.id)
  });
}
