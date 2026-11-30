import { beforeEach, describe, expect, it, vi } from "vitest";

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