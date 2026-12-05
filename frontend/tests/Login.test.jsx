import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Login from "../src/pages/Login.jsx";
import { useAuth } from "../src/auth/AuthContext.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
    useAuth: vi.fn()
}));

const loginMock = vi.fn();

const USER = {
    id: 1,
    role: "HIKER",
    mustChangePassword: false
};

const CREDENTIALS = {
    email: "mario@example.com",
    password: "password123"
};

const BOOKING_STATE = {
    availability: {
        available: true,
        slotId: 1
    },
    date: "2099-07-14",
    time: "12:30",
    numberOfPeople: 3,
    afterLogin: "booking"
};

const BOOKING_LOCATION = {
    from: {
        pathname: "/booking",
        state: BOOKING_STATE
    }
};

// Expose the destination's navigation state for assertions.
function Destination({ title }) {
    const location = useLocation();

    return (
        <>
            <h1>{title}</h1>
            <pre data-testid="location-state">
                {JSON.stringify(location.state ?? null)}
            </pre>
        </>
    );
}

function renderPage({ auth = {}, state } = {}) {
    const defaultAuth = {
        user: null,
        loading: false,
        login: loginMock
    };

    useAuth.mockReturnValue({
        ...defaultAuth,
        ...auth
    });

    function page() {
        return (
            <MemoryRouter
                initialEntries={[
                    {
                        pathname: "/login",
                        state
                    }
                ]}
            >
                <Routes>
                    <Route path="/login" element={<Login />} />

                    <Route
                        path="/"
                        element={<Destination title="Home page" />}
                    />

                    <Route
                        path="/booking"
                        element={<Destination title="Booking page" />}
                    />

                    <Route
                        path="/change-password"
                        element={<Destination title="Change password page" />}
                    />

                    <Route
                        path="/register"
                        element={<Destination title="Register page" />}
                    />

                    <Route
                        path="/forgot-password"
                        element={<Destination title="Forgot password page" />}
                    />
                </Routes>
            </MemoryRouter>
        );
    }

    const view = render(page());

    return {
        ...view,
        updateAuth(overrides) {
            useAuth.mockReturnValue({
                ...defaultAuth,
                ...overrides
            });

            view.rerender(page());
        }
    };
}

function fillForm({
    email = CREDENTIALS.email,
    password = CREDENTIALS.password
} = {}) {
    fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: email }
    });

    fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: password }
    });
}

function submitForm() {
    fireEvent.click(screen.getByRole("button", {
        name: "Login",
        exact: true
    }));
}

function getLocationState() {
    return JSON.parse(
        screen.getByTestId("location-state").textContent
    );
}

describe("Login", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        loginMock.mockResolvedValue(USER);
    });

    // INITIAL AUTHENTICATION STATE

    it("renders nothing while checking the existing session", () => {
        const { container } = renderPage({
            auth: {
                loading: true
            }
        });

        expect(container).toBeEmptyDOMElement();

        expect(loginMock).not.toHaveBeenCalled();
    });

    it("renders the login form with correct default values", () => {
        renderPage();

        expect(screen.getByRole("heading", {
            name: "Login",
            exact: true
        })).toBeInTheDocument();

        const email = screen.getByLabelText("Email");
        const password = screen.getByLabelText("Password");

        expect(email).toHaveValue("");
        expect(password).toHaveValue("");

        expect(email).toBeRequired();
        expect(password).toBeRequired();

        expect(email).toHaveAttribute("type", "email");

        expect(password).toHaveAttribute("type", "password");

        expect(password).toHaveAttribute(
            "autocomplete",
            "current-password"
        );

        expect(screen.getByRole("button", {
            name: "Login",
            exact: true
        })).toBeEnabled();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(loginMock).not.toHaveBeenCalled();
    });

    // PASSWORD VISIBILITY

    it("toggles password visibility without changing its value", () => {
        renderPage();

        fillForm();

        const password = screen.getByLabelText("Password");

        const showButton = screen.getByRole("button", {
            name: "Show password"
        });

        expect(showButton)
            .toHaveAttribute("aria-pressed", "false");

        expect(password)
            .toHaveAttribute("type", "password");

        fireEvent.click(showButton);

        expect(password)
            .toHaveAttribute("type", "text");

        expect(password)
            .toHaveValue(CREDENTIALS.password);

        const hideButton = screen.getByRole("button", {
            name: "Hide password"
        });

        expect(hideButton)
            .toHaveAttribute("aria-pressed", "true");

        fireEvent.click(hideButton);

        expect(password)
            .toHaveAttribute("type", "password");

        expect(password)
            .toHaveValue(CREDENTIALS.password);

        expect(screen.getByRole("button", {
            name: "Show password"
        })).toHaveAttribute("aria-pressed", "false");

        expect(loginMock).not.toHaveBeenCalled();
    });

    // AUTHENTICATED USER REDIRECTS

    it.each([
        {
            description: "without navigation state",
            state: undefined
        },
        {
            description: "without a previous location",
            state: {}
        },
        {
            description: "without previous location state",
            state: {
                from: {
                    pathname: "/profile"
                }
            }
        },
        {
            description: "without an afterLogin destination",
            state: {
                from: {
                    pathname: "/profile",
                    state: {}
                }
            }
        },
        {
            description: "with a different afterLogin destination",
            state: {
                from: {
                    pathname: "/profile",
                    state: {
                        afterLogin: "profile"
                    }
                }
            }
        }
    ])(
        "redirects an authenticated user to home $description",
        async ({ state }) => {
            renderPage({
                auth: {
                    user: USER
                },
                state
            });

            expect(await screen.findByRole("heading", {
                name: "Home page"
            })).toBeInTheDocument();

            expect(getLocationState()).toBeNull();

            expect(screen.queryByLabelText("Email"))
                .not.toBeInTheDocument();

            expect(loginMock).not.toHaveBeenCalled();
        }
    );

    it("redirects an authenticated hiker back to the pending booking", async () => {
        renderPage({
            auth: {
                user: USER
            },
            state: BOOKING_LOCATION
        });

        expect(await screen.findByRole("heading", {
            name: "Booking page"
        })).toBeInTheDocument();

        // Preserve booking information and clear the redirect marker.
        expect(getLocationState()).toEqual({
            ...BOOKING_STATE,
            afterLogin: null
        });

        // The original navigation state must not be mutated.
        expect(BOOKING_STATE.afterLogin)
            .toBe("booking");

        expect(loginMock).not.toHaveBeenCalled();
    });

    // MANDATORY PASSWORD CHANGE

    it.each([
        {
            description: "without a pending booking",
            state: undefined
        },
        {
            description: "with a pending booking",
            state: BOOKING_LOCATION
        }
    ])(
        "redirects users requiring a password change $description",
        async ({ state }) => {
            renderPage({
                auth: {
                    user: {
                        ...USER,
                        mustChangePassword: true
                    }
                },
                state
            });

            expect(await screen.findByRole("heading", {
                name: "Change password page"
            })).toBeInTheDocument();

            expect(screen.queryByRole("heading", {
                name: "Booking page"
            })).not.toBeInTheDocument();

            expect(screen.queryByRole("heading", {
                name: "Home page"
            })).not.toBeInTheDocument();

            expect(loginMock).not.toHaveBeenCalled();
        }
    );

    // SUCCESSFUL LOGIN

    it("submits credentials and redirects when authentication changes", async () => {
        const { updateAuth } = renderPage();

        fillForm();
        submitForm();

        expect(loginMock)
            .toHaveBeenCalledExactlyOnceWith(
                CREDENTIALS.email,
                CREDENTIALS.password
            );

        await waitFor(() => {
            expect(screen.getByRole("button", {
                name: "Login",
                exact: true
            })).toBeEnabled();
        });

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        // Simulate the authenticated state exposed by AuthContext.
        updateAuth({
            user: USER
        });

        expect(await screen.findByRole("heading", {
            name: "Home page"
        })).toBeInTheDocument();

        expect(loginMock).toHaveBeenCalledTimes(1);
    });

    // PENDING LOGIN

    it("disables login while the authentication request is pending", async () => {
        let resolveLogin;

        loginMock.mockImplementationOnce(
            () => new Promise(resolve => {
                resolveLogin = resolve;
            })
        );

        renderPage();

        fillForm();
        submitForm();

        const button = screen.getByRole("button", {
            name: "Logging in..."
        });

        expect(button).toBeDisabled();

        expect(loginMock)
            .toHaveBeenCalledExactlyOnceWith(
                CREDENTIALS.email,
                CREDENTIALS.password
            );

        // Prevent duplicate login submissions.
        fireEvent.click(button);

        expect(loginMock).toHaveBeenCalledTimes(1);

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        resolveLogin(USER);

        await waitFor(() => {
            expect(screen.getByRole("button", {
                name: "Login",
                exact: true
            })).toBeEnabled();
        });

        expect(loginMock).toHaveBeenCalledTimes(1);
    });

    // ERROR HANDLING

    it("displays login errors and preserves entered credentials", async () => {
        loginMock.mockRejectedValueOnce(
            new Error("Invalid credentials")
        );

        renderPage();

        fillForm({
            password: "wrongPassword"
        });

        submitForm();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Invalid credentials");

        expect(screen.getByLabelText("Email"))
            .toHaveValue(CREDENTIALS.email);

        expect(screen.getByLabelText("Password"))
            .toHaveValue("wrongPassword");

        expect(screen.getByRole("button", {
            name: "Login",
            exact: true
        })).toBeEnabled();

        expect(loginMock)
            .toHaveBeenCalledExactlyOnceWith(
                CREDENTIALS.email,
                "wrongPassword"
            );

        expect(screen.queryByRole("heading", {
            name: "Home page"
        })).not.toBeInTheDocument();
    });

    it("clears previous errors when retrying authentication", async () => {
        loginMock.mockRejectedValueOnce(
            new Error("Invalid credentials")
        );

        const { updateAuth } = renderPage();

        fillForm({
            password: "wrongPassword"
        });

        submitForm();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Invalid credentials");

        let resolveLogin;

        loginMock.mockImplementationOnce(
            () => new Promise(resolve => {
                resolveLogin = resolve;
            })
        );

        fireEvent.change(screen.getByLabelText("Password"), {
            target: {
                value: CREDENTIALS.password
            }
        });

        submitForm();

        // Previous errors must disappear immediately.
        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Logging in..."
        })).toBeDisabled();

        expect(loginMock)
            .toHaveBeenNthCalledWith(
                2,
                CREDENTIALS.email,
                CREDENTIALS.password
            );

        resolveLogin(USER);

        await waitFor(() => {
            expect(screen.getByRole("button", {
                name: "Login",
                exact: true
            })).toBeEnabled();
        });

        updateAuth({
            user: USER
        });

        expect(await screen.findByRole("heading", {
            name: "Home page"
        })).toBeInTheDocument();

        expect(loginMock).toHaveBeenCalledTimes(2);
    });

    // NAVIGATION

    it.each([
        [
            "Forgot password?",
            "/forgot-password",
            "Forgot password page"
        ],
        [
            "Sign up here",
            "/register",
            "Register page"
        ]
    ])(
        "supports navigation through the %s link",
        async (linkName, path, destination) => {
            renderPage();

            const link = screen.getByRole("link", {
                name: linkName
            });

            expect(link).toHaveAttribute("href", path);

            fireEvent.click(link);

            expect(await screen.findByRole("heading", {
                name: destination
            })).toBeInTheDocument();

            expect(loginMock).not.toHaveBeenCalled();
        }
    );
});