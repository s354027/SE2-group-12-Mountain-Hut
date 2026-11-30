import { beforeEach, describe, expect, it, vi } from "vitest";
import { requirePasswordChanged } from "../../src/middleware/requirePasswordChanged.js";

const { router } = vi.hoisted(() => ({
    router: {
        use: vi.fn(),
        get: vi.fn(),
        post: vi.fn(),
        patch: vi.fn()
    }
}));

vi.mock("express", () => ({
    Router: vi.fn(() => router)
}));

import { createHikeRouter } from "../../src/routes/hike.routes.js";
import { requireAuth } from "../../src/middleware/requireAuth.js";

function mockRes() {
    const res = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res;
}

describe("View active hikes - access control", () => {

    beforeEach(() => {
        vi.clearAllMocks();

        createHikeRouter({
            Hike: {},
            User: {}
        });
    });

    // Ensures authentication is registered before the active hikes route.
    it("requires authentication before accessing active hikes", () => {
        expect(router.use).toHaveBeenCalledWith(requireAuth);

        const activeRouteIndex = router.get.mock.calls.findIndex(
            ([path]) => path === "/active"
        );

        expect(activeRouteIndex).toBeGreaterThanOrEqual(0);

        const authIndex = router.use.mock.calls.findIndex(
            ([middleware]) => middleware === requireAuth
        );

        expect(router.use.mock.invocationCallOrder[authIndex])
            .toBeLessThan(
                router.get.mock.invocationCallOrder[activeRouteIndex]
            );
    });

    // Prevents hikers from accessing the active hikes endpoint.
    it("denies active hikes access to hikers", () => {
        const activeRoute = router.get.mock.calls.find(
            ([path]) => path === "/active"
        );

        expect(activeRoute).toBeDefined();

        const roleMiddleware = activeRoute[1];

        const req = {
            session: {
                user: {
                    id: 1,
                    role: "HIKER"
                }
            }
        };

        const res = mockRes();
        const next = vi.fn();

        roleMiddleware(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);

        expect(res.json).toHaveBeenCalledWith({
            error: "Forbidden: Insufficient permissions"
        });

        expect(next).not.toHaveBeenCalled();
    });

    // Allows staff members to access the active hikes endpoint.
    it.each(["EMPLOYEE", "WARDEN"])(
        "allows active hikes access to %s",
        (role) => {
            const activeRoute = router.get.mock.calls.find(
                ([path]) => path === "/active"
            );

            expect(activeRoute).toBeDefined();

            const roleMiddleware = activeRoute[1];

            const req = {
                session: {
                    user: {
                        id: 1,
                        role
                    }
                }
            };

            const res = mockRes();
            const next = vi.fn();

            roleMiddleware(req, res, next);

            expect(next).toHaveBeenCalledTimes(1);
            expect(res.status).not.toHaveBeenCalled();
            expect(res.json).not.toHaveBeenCalled();
        }
    );

    // Rejects unauthenticated access to the active hikes endpoint.
    it("denies active hikes access to unauthenticated users", () => {
        const authMiddleware = router.use.mock.calls.find(
            ([middleware]) => middleware === requireAuth
        )[0];

        const req = {};
        const res = mockRes();
        const next = vi.fn();

        authMiddleware(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);

        expect(res.json).toHaveBeenCalledWith({
            error: "Unauthorized: Authentication required"
        });

        expect(next).not.toHaveBeenCalled();
    });
});

describe("Confirm safe arrival - access control", () => {

    beforeEach(() => {
        vi.clearAllMocks();

        createHikeRouter({
            Hike: {},
            User: {}
        });
    });

    // Ensures authentication is registered before the close hike route.
    it("requires authentication before closing a hike", () => {
        expect(router.use).toHaveBeenCalledWith(requireAuth);

        const closeRouteIndex = router.patch.mock.calls.findIndex(
            ([path]) => path === "/:id/close"
        );

        expect(closeRouteIndex).toBeGreaterThanOrEqual(0);

        const authIndex = router.use.mock.calls.findIndex(
            ([middleware]) => middleware === requireAuth
        );

        expect(router.use.mock.invocationCallOrder[authIndex])
            .toBeLessThan(
                router.patch.mock.invocationCallOrder[closeRouteIndex]
            );
    });

    // Prevents staff members from closing hikes through the hiker endpoint.
    it.each(["EMPLOYEE", "WARDEN"])(
        "denies hike closure to %s",
        (role) => {
            const closeRoute = router.patch.mock.calls.find(
                ([path]) => path === "/:id/close"
            );

            expect(closeRoute).toBeDefined();

            const roleMiddleware = closeRoute[1];

            const req = {
                session: {
                    user: {
                        id: 1,
                        role
                    }
                }
            };

            const res = mockRes();
            const next = vi.fn();

            roleMiddleware(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);

            expect(res.json).toHaveBeenCalledWith({
                error: "Forbidden: Insufficient permissions"
            });

            expect(next).not.toHaveBeenCalled();
        }
    );

    // Allows hikers to access the hike closure endpoint.
    it("allows hike closure to hikers", () => {
        const closeRoute = router.patch.mock.calls.find(
            ([path]) => path === "/:id/close"
        );

        expect(closeRoute).toBeDefined();

        const roleMiddleware = closeRoute[1];

        const req = {
            session: {
                user: {
                    id: 1,
                    role: "HIKER"
                }
            }
        };

        const res = mockRes();
        const next = vi.fn();

        roleMiddleware(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

    // Prevents unauthenticated users from closing a hike.
    it("denies hike closure to unauthenticated users", () => {
        const authMiddleware = router.use.mock.calls.find(
            ([middleware]) => middleware === requireAuth
        )[0];

        const req = {};
        const res = mockRes();
        const next = vi.fn();

        authMiddleware(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);

        expect(res.json).toHaveBeenCalledWith({
            error: "Unauthorized: Authentication required"
        });

        expect(next).not.toHaveBeenCalled();
    });

    // Prevents hikers from closing a hike before changing their password.
    it("denies hike closure when a password change is required", () => {
        const closeRoute = router.patch.mock.calls.find(
            ([path]) => path === "/:id/close"
        );

        expect(closeRoute).toBeDefined();
        expect(closeRoute[2]).toBe(requirePasswordChanged);

        const passwordMiddleware = closeRoute[2];

        const req = {
            session: {
                user: {
                    id: 1,
                    role: "HIKER",
                    mustChangePassword: true
                }
            }
        };

        const res = mockRes();
        const next = vi.fn();

        passwordMiddleware(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);

        expect(res.json).toHaveBeenCalledWith({
            error: "You must change your password before continuing",
            code: "PASSWORD_CHANGE_REQUIRED"
        });

        expect(next).not.toHaveBeenCalled();
    });

    // Allows hikers who have already changed their password.
    it("allows hike closure after changing the password", () => {
        const closeRoute = router.patch.mock.calls.find(
            ([path]) => path === "/:id/close"
        );

        expect(closeRoute).toBeDefined();
        expect(closeRoute[2]).toBe(requirePasswordChanged);

        const passwordMiddleware = closeRoute[2];

        const req = {
            session: {
                user: {
                    id: 1,
                    role: "HIKER",
                    mustChangePassword: false
                }
            }
        };

        const res = mockRes();
        const next = vi.fn();

        passwordMiddleware(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

});