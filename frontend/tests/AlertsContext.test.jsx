import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AlertsProvider, useAlerts } from "../src/alerts/AlertsContext.jsx";

const authState = vi.hoisted(() => ({ user: null }));

vi.mock("../src/auth/AuthContext.jsx", () => ({
  useAuth: () => ({ user: authState.user, loading: false })
}));

const WARDEN = {
  id: 1,
  role: "WARDEN"
};

const ALERT_POLL_INTERVAL_MS = Number(
  import.meta.env.VITE_ALERT_POLL_INTERVAL_MS,
);

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  };
}

function wrapperFor(user) {
  authState.user = user;

  return function Wrapper({ children }) {
    return <AlertsProvider>{children}</AlertsProvider>;
  };
}

describe("AlertsContext", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fetches alerts immediately for staff", async () => {
    fetch.mockResolvedValueOnce(response([
      { id: "overdue-1", type: "OVERDUE" }
    ]));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await waitFor(() => {
      expect(result.current.alerts).toEqual([
        { id: "overdue-1", type: "OVERDUE" }
      ]);
    });

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not fetch alerts for non-staff users", async () => {
    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor({ id: 2, role: "HIKER" })
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.alerts).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("polls alerts at the configured interval", async () => {
    vi.useFakeTimers();
    fetch
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([
        { id: "returned-3", type: "RETURNED" }
      ]));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ALERT_POLL_INTERVAL_MS);
    });

    expect(result.current.alerts).toEqual([
      { id: "returned-3", type: "RETURNED" }
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("acknowledges and removes an alert", async () => {
    fetch
      .mockResolvedValueOnce(response([
        { id: "overdue-1", type: "OVERDUE" }
      ]))
      .mockResolvedValueOnce(response(null, 204));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await waitFor(() => {
      expect(result.current.alerts).toHaveLength(1);
    });

    await act(async () => {
      await result.current.acknowledgeAlert("overdue-1");
    });

    expect(result.current.alerts).toEqual([]);
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "/api/hike-alerts/overdue-1/ack",
      expect.objectContaining({ method: "PATCH" })
    );
  });

  it("does not restore an acknowledged alert from an in-flight poll", async () => {
    vi.useFakeTimers();
    let resolvePoll;

    fetch
      .mockResolvedValueOnce(response([
        { id: "overdue-1", type: "OVERDUE" }
      ]))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolvePoll = resolve;
      }))
      .mockResolvedValueOnce(response(null, 204));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.alerts).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(ALERT_POLL_INTERVAL_MS);
    });

    expect(fetch).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.acknowledgeAlert("overdue-1");
    });

    await act(async () => {
      resolvePoll(response([
        { id: "overdue-1", type: "OVERDUE" },
        { id: "returned-3", type: "RETURNED" }
      ]));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.alerts).toEqual([
      { id: "returned-3", type: "RETURNED" }
    ]);
  });
});
