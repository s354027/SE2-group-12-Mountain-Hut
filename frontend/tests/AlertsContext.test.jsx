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

const ALERT_POLL_INTERVAL_MS = 10 * 1000;

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  };
}

function alertStub(id, type) {
  return { id, type };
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

  it("skips an overlapping poll while the previous fetch is still in flight (MH-210)", async () => {
    vi.useFakeTimers();
    let resolveFirstFetch;

    fetch.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirstFetch = resolve;
    }));

    renderHook(() => useAlerts(), { wrapper: wrapperFor(WARDEN) });

    await act(async () => {
      await Promise.resolve();
    });

    // The interval fires again while the first fetch is still pending: the
    // in-flight guard must skip this second call.
    act(() => {
      vi.advanceTimersByTime(ALERT_POLL_INTERVAL_MS);
    });

    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirstFetch(response([]));
    });
  });

  it("does not re-add an alert the poll already returned once", async () => {
    vi.useFakeTimers();
    fetch
      .mockResolvedValueOnce(response([alertStub("overdue-1", "OVERDUE")]))
      .mockResolvedValueOnce(response([
        alertStub("overdue-1", "OVERDUE"),
        alertStub("returned-3", "RETURNED")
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
      alertStub("overdue-1", "OVERDUE"),
      alertStub("returned-3", "RETURNED")
    ]);
  });

  it("logs and keeps the previous alerts when fetching fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetch.mockRejectedValueOnce(new Error("network down"));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await waitFor(() => {
      expect(console.error).toHaveBeenCalledWith(
        "Failed to fetch alerts:",
        expect.any(Error)
      );
    });

    expect(result.current.alerts).toEqual([]);
  });

  it("logs and keeps the alert when acknowledging fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetch
      .mockResolvedValueOnce(response([
        { id: "overdue-1", type: "OVERDUE" }
      ]))
      .mockRejectedValueOnce(new Error("network down"));

    const { result } = renderHook(() => useAlerts(), {
      wrapper: wrapperFor(WARDEN)
    });

    await waitFor(() => {
      expect(result.current.alerts).toHaveLength(1);
    });

    await act(async () => {
      await result.current.acknowledgeAlert("overdue-1");
    });

    expect(console.error).toHaveBeenCalledWith(
      "Failed to acknowledge alert:",
      expect.any(Error)
    );
    expect(result.current.alerts).toHaveLength(1);
  });

  it("throws when used outside an AlertsProvider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => renderHook(() => useAlerts())).toThrow(
      "useAlerts must be used within an AlertsProvider"
    );
  });
});
