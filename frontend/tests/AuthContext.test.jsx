import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "../src/auth/AuthContext.jsx";

const HIKER = {
    id: 1,
    firstName: "Mario",
    lastName: "Rossi",
    role: "HIKER",
    mustChangePassword: false
};

const WARDEN = {
    id: 2,
    firstName: "Anna",
    lastName: "Verdi",
    role: "WARDEN",
    mustChangePassword: false
};

const REGISTER_DATA = {
    firstName: "Mario",
    lastName: "Rossi",
    email: "mario@example.com",
    password: "password123",
    confirmPassword: "password123",
    phone: "3331234567",
    notes: "",
    emergencyContact: ""
};

const STAFF_DATA = {
    firstName: "Luca",
    lastName: "Bianchi",
    email: "luca@example.com",
    password: "password123",
    confirmPassword: "password123",
    phone: "",
    role: "EMPLOYEE"
};

function response(data, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    };
}

function mockResponse(data, status = 200) {
    fetch.mockResolvedValueOnce(response(data, status));
}

function expectRequest(callNumber, method, path, body) {
    expect(fetch).toHaveBeenNthCalledWith(
        callNumber,
        `/api${path}`,
        {
            method,
            headers: body
                ? { "Content-Type": "application/json" }
                : undefined,
            credentials: "include",
            body: body ? JSON.stringify(body) : undefined
        }
    );
}

async function renderAuth(user = null) {
    if (user) {
        mockResponse(user);
    } else {
        mockResponse({
            error: "Unauthorized"
        }, 401);
    }

    const view = renderHook(() => useAuth(), {
        wrapper: AuthProvider
    });

    await waitFor(() => {
        expect(view.result.current.loading).toBe(false);
    });

    return view;
}

describe("AuthContext", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    // CONTEXT INITIALIZATION

    it("returns null when used outside the authentication provider", () => {
        const { result } = renderHook(() => useAuth());

        expect(result.current).toBeNull();

        expect(fetch).not.toHaveBeenCalled();
    });

    it("restores an existing session and exposes the authentication methods", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        const { result } = renderHook(() => useAuth(), {
            wrapper: AuthProvider
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(true);

        const methods = [
            "login",
            "register",
            "registerStaff",
            "changePassword",
            "logout"
        ];

        methods.forEach(method => {
            expect(result.current[method]).toBeTypeOf("function");
        });

        expectRequest(1, "GET", "/auth/me");

        await act(async () => {
            resolveRequest(response(HIKER));
        });

        expect(result.current.user).toEqual(HIKER);
        expect(result.current.loading).toBe(false);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("initializes an unauthenticated session when the backend returns 401", async () => {
        const { result } = await renderAuth();

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(1, "GET", "/auth/me");

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("completes initialization even when the session request fails", async () => {
        fetch.mockRejectedValueOnce(
            new Error("Network unavailable")
        );

        const { result } = renderHook(() => useAuth(), {
            wrapper: AuthProvider
        });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.user).toBeNull();

        expectRequest(1, "GET", "/auth/me");
    });

    // LOGIN

    it("logs in a user and updates the authentication state", async () => {
        const { result } = await renderAuth();

        const loggedUser = {
            ...HIKER,
            mustChangePassword: true
        };

        mockResponse(loggedUser);

        let returnedUser;

        await act(async () => {
            returnedUser = await result.current.login(
                "mario@example.com",
                "password123"
            );
        });

        expect(returnedUser).toEqual(loggedUser);
        expect(result.current.user).toEqual(loggedUser);
        expect(result.current.loading).toBe(false);

        expectRequest(2, "POST", "/auth/login", {
            email: "mario@example.com",
            password: "password123"
        });

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("propagates login errors without authenticating the user", async () => {
        const { result } = await renderAuth();

        mockResponse({
            error: "Invalid credentials"
        }, 401);

        await act(async () => {
            await expect(
                result.current.login(
                    "mario@example.com",
                    "wrongPassword"
                )
            ).rejects.toMatchObject({
                message: "Invalid credentials",
                status: 401
            });
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(2, "POST", "/auth/login", {
            email: "mario@example.com",
            password: "wrongPassword"
        });
    });

    // HIKER REGISTRATION

    it("registers a hiker and authenticates the newly created user", async () => {
        const { result } = await renderAuth();

        mockResponse(HIKER, 201);

        let registeredUser;

        await act(async () => {
            registeredUser = await result.current.register(
                REGISTER_DATA
            );
        });

        expect(registeredUser).toEqual(HIKER);
        expect(result.current.user).toEqual(HIKER);
        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/auth/register",
            REGISTER_DATA
        );

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("propagates registration errors without changing the authentication state", async () => {
        const { result } = await renderAuth();

        mockResponse({
            error: "Email already registered"
        }, 409);

        await act(async () => {
            await expect(
                result.current.register(REGISTER_DATA)
            ).rejects.toMatchObject({
                message: "Email already registered",
                status: 409
            });
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/auth/register",
            REGISTER_DATA
        );
    });

    // STAFF REGISTRATION

    it("registers a staff member without replacing the authenticated warden", async () => {
        const { result } = await renderAuth(WARDEN);

        const newEmployee = {
            id: 3,
            firstName: "Luca",
            lastName: "Bianchi",
            role: "EMPLOYEE"
        };

        mockResponse(newEmployee, 201);

        let registeredStaff;

        await act(async () => {
            registeredStaff = await result.current.registerStaff(
                STAFF_DATA
            );
        });

        expect(registeredStaff).toEqual(newEmployee);

        // Creating another user must not replace the current session.
        expect(result.current.user).toEqual(WARDEN);
        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/admin/staff",
            STAFF_DATA
        );

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("propagates staff registration errors and preserves the warden session", async () => {
        const { result } = await renderAuth(WARDEN);

        mockResponse({
            error: "Email already registered"
        }, 409);

        await act(async () => {
            await expect(
                result.current.registerStaff(STAFF_DATA)
            ).rejects.toMatchObject({
                message: "Email already registered",
                status: 409
            });
        });

        expect(result.current.user).toEqual(WARDEN);
        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/admin/staff",
            STAFF_DATA
        );
    });

    // PASSWORD CHANGE

    it("clears the mandatory password change flag after a successful request", async () => {
        const temporaryUser = {
            ...HIKER,
            mustChangePassword: true
        };

        const { result } = await renderAuth(temporaryUser);

        mockResponse(null, 204);

        await act(async () => {
            await result.current.changePassword(
                "temporaryPassword",
                "newPassword123"
            );
        });

        expect(result.current.user).toEqual({
            ...temporaryUser,
            mustChangePassword: false
        });

        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/auth/change-password",
            {
                currentPassword: "temporaryPassword",
                newPassword: "newPassword123"
            }
        );

        // The previous user object must not be mutated.
        expect(temporaryUser.mustChangePassword).toBe(true);
    });

    it("preserves a null user when changing the password without a local session", async () => {
        const { result } = await renderAuth();

        // Simulate a successful response without a local user
        // to exercise the defensive state update.
        mockResponse(null, 204);

        await act(async () => {
            await result.current.changePassword(
                "oldPassword123",
                "newPassword123"
            );
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/auth/change-password",
            {
                currentPassword: "oldPassword123",
                newPassword: "newPassword123"
            }
        );
    });

    it("preserves the mandatory password change flag when the request fails", async () => {
        const temporaryUser = {
            ...HIKER,
            mustChangePassword: true
        };

        const { result } = await renderAuth(temporaryUser);

        mockResponse({
            error: "Incorrect current password"
        }, 400);

        await act(async () => {
            await expect(
                result.current.changePassword(
                    "wrongPassword",
                    "newPassword123"
                )
            ).rejects.toMatchObject({
                message: "Incorrect current password",
                status: 400
            });
        });

        expect(result.current.user).toEqual(temporaryUser);

        expect(result.current.user.mustChangePassword)
            .toBe(true);

        expect(result.current.loading).toBe(false);

        expectRequest(
            2,
            "POST",
            "/auth/change-password",
            {
                currentPassword: "wrongPassword",
                newPassword: "newPassword123"
            }
        );
    });

    // LOGOUT

    it("clears the authenticated user after a successful logout", async () => {
        const { result } = await renderAuth(HIKER);

        mockResponse(null, 204);

        await act(async () => {
            await result.current.logout();
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(2, "POST", "/auth/logout");

        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("clears the local authentication state even when logout fails", async () => {
        const { result } = await renderAuth(HIKER);

        mockResponse({
            error: "Logout service unavailable"
        }, 500);

        await act(async () => {
            await expect(
                result.current.logout()
            ).resolves.toBeUndefined();
        });

        expect(result.current.user).toBeNull();
        expect(result.current.loading).toBe(false);

        expectRequest(2, "POST", "/auth/logout");

        expect(fetch).toHaveBeenCalledTimes(2);
    });
});
