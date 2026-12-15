import { beforeEach, describe, expect, it, vi } from "vitest";
import { requirePasswordChanged } from "../../src/middleware/requirePasswordChanged.js";

const { router } = vi.hoisted(() => ({
    router: {
        use: vi.fn(),
        get: vi.fn(),
        post: vi.fn(),
        patch: vi.fn(),
        put: vi.fn()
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
describe("Register a hike - access control", () => {
    // MH-20: POST /api/hikes registers a hike, GET /api/hikes/mine lists them.
    const hikerRoutes = [
        ["post", "/"],
        ["get", "/mine"],
        // MH-23: provide or update the party until the hike starts
        ["put", "/:id/party"]
    ];

    function findRoute(method, path) {
        return router[method].mock.calls.find(([routePath]) => routePath === path);
    }

    function runMiddleware(middleware, user) {
        const req = user ? { session: { user } } : {};
        const res = mockRes();
        const next = vi.fn();

        middleware(req, res, next);

        return { res, next };
    }

    beforeEach(() => {
        vi.clearAllMocks();

        createHikeRouter({
            Hike: {},
            User: {},
            sequelize: {}
        });
    });

    // Ensures authentication is registered before the hiker hike routes.
    it.each(hikerRoutes)(
        "requires authentication before %s %s",
        (method, path) => {
            const routeIndex = router[method].mock.calls.findIndex(
                ([routePath]) => routePath === path
            );
            const authIndex = router.use.mock.calls.findIndex(
                ([middleware]) => middleware === requireAuth
            );

            expect(routeIndex).toBeGreaterThanOrEqual(0);
            expect(authIndex).toBeGreaterThanOrEqual(0);
            expect(router.use.mock.invocationCallOrder[authIndex])
                .toBeLessThan(router[method].mock.invocationCallOrder[routeIndex]);
        }
    );

    // Rejects unauthenticated users before any hike route is reached.
    it("denies hike registration to unauthenticated users", () => {
        const { res, next } = runMiddleware(requireAuth);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
            error: "Unauthorized: Authentication required"
        });
        expect(next).not.toHaveBeenCalled();
    });

    // Only hikers can register a hike or list their own hikes.
    it.each(hikerRoutes)("allows hikers on %s %s", (method, path) => {
        const roleMiddleware = findRoute(method, path)[1];

        const { res, next } = runMiddleware(roleMiddleware, { id: 1, role: "HIKER" });

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
    });

    it.each(
        hikerRoutes.flatMap(([method, path]) =>
            ["EMPLOYEE", "WARDEN"].map((role) => [method, path, role])
        )
    )("denies %s %s to %s", (method, path, role) => {
        const roleMiddleware = findRoute(method, path)[1];

        const { res, next } = runMiddleware(roleMiddleware, { id: 1, role });

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
            error: "Forbidden: Insufficient permissions"
        });
        expect(next).not.toHaveBeenCalled();
    });

    // Hikers with a temporary password must change it first (MH-07).
    it.each(hikerRoutes)(
        "blocks %s %s until the password has been changed",
        (method, path) => {
            const route = findRoute(method, path);
            expect(route[2]).toBe(requirePasswordChanged);

            const { res, next } = runMiddleware(route[2], {
                id: 1,
                role: "HIKER",
                mustChangePassword: true
            });

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({
                error: "You must change your password before continuing",
                code: "PASSWORD_CHANGE_REQUIRED"
            });
            expect(next).not.toHaveBeenCalled();
        }
    );

    it.each(hikerRoutes)(
        "lets %s %s through once the password has been changed",
        (method, path) => {
            const route = findRoute(method, path);

            const { res, next } = runMiddleware(route[2], {
                id: 1,
                role: "HIKER",
                mustChangePassword: false
            });

            expect(next).toHaveBeenCalledTimes(1);
            expect(res.status).not.toHaveBeenCalled();
        }
    );

    // The controller is the last handler of each route.
    it.each(hikerRoutes)("ends %s %s with the controller handler", (method, path) => {
        const route = findRoute(method, path);

        expect(route).toHaveLength(4);
        expect(route[3]).toEqual(expect.any(Function));
    });
});

// MH-156: hikers can cancel a hike that has not started yet
describe("Cancel a hike - access control", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        createHikeRouter({ Hike: {}, User: {} });
    });

    function cancelRoute() {
        return router.patch.mock.calls.find(([path]) => path === "/:id/cancel");
    }

    it("registers PATCH /:id/cancel after authentication", () => {
        const routeIndex = router.patch.mock.calls.findIndex(([path]) => path === "/:id/cancel");
        expect(routeIndex).toBeGreaterThanOrEqual(0);

        const authIndex = router.use.mock.calls.findIndex(([middleware]) => middleware === requireAuth);
        expect(router.use.mock.invocationCallOrder[authIndex])
            .toBeLessThan(router.patch.mock.invocationCallOrder[routeIndex]);
    });

    it("requires a password change check and a handler", () => {
        const route = cancelRoute();
        expect(route).toHaveLength(4);
        expect(route[2]).toBe(requirePasswordChanged);
        expect(route[3]).toEqual(expect.any(Function));
    });

    it("allows hikers", () => {
        const res = mockRes();
        const next = vi.fn();
        cancelRoute()[1]({ session: { user: { id: 1, role: "HIKER" } } }, res, next);
        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
    });

    it.each(["EMPLOYEE", "WARDEN"])("denies %s", (role) => {
        const res = mockRes();
        const next = vi.fn();
        cancelRoute()[1]({ session: { user: { id: 1, role } } }, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(403);
    });
});

// only the warden can access the emergency details of a hike
describe("Access emergency details - access control", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        createHikeRouter({ Hike: {}, User: {}, HikePartyMember: {}, HikeAlert: {} });
    });

    function emergencyRoute() {
        return router.get.mock.calls.find(([path]) => path === "/:id/emergency");
    }

    function runRoleMiddleware(role) {
        const res = mockRes();
        const next = vi.fn();
        emergencyRoute()[1]({ session: { user: { id: 1, role } } }, res, next);
        return { res, next };
    }

    it("registers GET /:id/emergency after authentication", () => {
        const routeIndex = router.get.mock.calls.findIndex(([path]) => path === "/:id/emergency");
        expect(routeIndex).toBeGreaterThanOrEqual(0);

        const authIndex = router.use.mock.calls.findIndex(([middleware]) => middleware === requireAuth);
        expect(authIndex).toBeGreaterThanOrEqual(0);
        expect(router.use.mock.invocationCallOrder[authIndex])
            .toBeLessThan(router.get.mock.invocationCallOrder[routeIndex]);
    });

    it("is made of a role check followed by the controller handler", () => {
        const route = emergencyRoute();
        expect(route).toHaveLength(3);
        expect(route[1]).toEqual(expect.any(Function));
        expect(route[2]).toEqual(expect.any(Function));
        expect(route).not.toContain(requirePasswordChanged);
    });

    it("allows the warden", () => {
        const { res, next } = runRoleMiddleware("WARDEN");

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

    it.each(["EMPLOYEE", "HIKER"])("denies %s", (role) => {
        const { res, next } = runRoleMiddleware(role);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
            error: "Forbidden: Insufficient permissions"
        });
        expect(next).not.toHaveBeenCalled();
    });

    it("denies unauthenticated users", () => {
        const res = mockRes();
        const next = vi.fn();

        requireAuth({}, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
            error: "Unauthorized: Authentication required"
        });
        expect(next).not.toHaveBeenCalled();
    });
});
