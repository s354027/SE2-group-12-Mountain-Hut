import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Register from "../src/pages/Register.jsx";
import { useAuth } from "../src/auth/AuthContext.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
    useAuth: vi.fn()
}));

const registerMock = vi.fn();

const VALID_FORM = {
    firstName: "Mario",
    lastName: "Rossi",
    email: "mario@example.com",
    password: "password123",
    confirmPassword: "password123",
    phone: "3331234567",
    notes: "Vegetarian",
    emergencyContact: "Anna Rossi 3339876543"
};

const FIELD_LABELS = {
    firstName: "Name *",
    lastName: "Last name *",
    email: "Email *",
    password: "Password *",
    confirmPassword: "Confirm Password *",
    phone: "Phone number *",
    notes: "Notes (optional)",
    emergencyContact: "Emergency contact (optional)"
};

function renderPage(authOverrides = {}) {
    useAuth.mockReturnValue({
        user: null,
        loading: false,
        register: registerMock,
        ...authOverrides
    });

    return render(
        <MemoryRouter initialEntries={["/register"]}>
            <Routes>
                <Route path="/register" element={<Register />} />
                <Route path="/" element={<h1>Home page</h1>} />
                <Route path="/login" element={<h1>Login page</h1>} />
            </Routes>
        </MemoryRouter>
    );
}

function getField(name) {
    return screen.getByLabelText(FIELD_LABELS[name], {
        exact: true
    });
}

function fillForm(overrides = {}) {
    const data = {
        ...VALID_FORM,
        ...overrides
    };

    Object.entries(data).forEach(([name, value]) => {
        fireEvent.change(getField(name), {
            target: { value }
        });
    });

    return data;
}

function submitForm() {
    fireEvent.click(screen.getByRole("button", {
        name: "Register",
        exact: true
    }));
}

describe("Register", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        registerMock.mockResolvedValue({
            id: 1,
            role: "HIKER"
        });
    });

    // AUTHENTICATION STATE

    it("renders nothing while authentication is loading", () => {
        const { container } = renderPage({
            loading: true
        });

        expect(container).toBeEmptyDOMElement();

        expect(registerMock).not.toHaveBeenCalled();
    });

    it("redirects an authenticated user to the home page", async () => {
        renderPage({
            user: {
                id: 1,
                role: "HIKER"
            }
        });

        expect(await screen.findByRole("heading", {
            name: "Home page"
        })).toBeInTheDocument();

        expect(screen.queryByRole("heading", {
            name: "Hiker Registration"
        })).not.toBeInTheDocument();

        expect(registerMock).not.toHaveBeenCalled();
    });

    // INITIAL FORM

    it("renders an empty registration form with correct field constraints", () => {
        renderPage();

        expect(screen.getByRole("heading", {
            name: "Hiker Registration"
        })).toBeInTheDocument();

        Object.keys(FIELD_LABELS).forEach(name => {
            expect(getField(name)).toHaveValue("");
        });

        const requiredFields = [
            "firstName",
            "lastName",
            "email",
            "phone",
            "password",
            "confirmPassword"
        ];

        requiredFields.forEach(name => {
            expect(getField(name)).toBeRequired();
        });

        expect(getField("notes")).not.toBeRequired();

        expect(getField("emergencyContact"))
            .not.toBeRequired();

        expect(getField("email"))
            .toHaveAttribute("type", "email");

        expect(getField("phone"))
            .toHaveAttribute("type", "tel");

        expect(getField("password"))
            .toHaveAttribute("type", "password");

        expect(getField("confirmPassword"))
            .toHaveAttribute("type", "password");

        expect(getField("password"))
            .toHaveAttribute("minlength", "6");

        expect(getField("confirmPassword"))
            .toHaveAttribute("minlength", "6");

        expect(screen.getByRole("button", {
            name: "Register"
        })).toBeEnabled();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(registerMock).not.toHaveBeenCalled();
    });

    // PASSWORD VISIBILITY

    it("toggles password and confirmation visibility independently", () => {
        renderPage();

        const password = getField("password");
        const confirmation = getField("confirmPassword");

        fireEvent.change(password, {
            target: { value: "password123" }
        });

        fireEvent.change(confirmation, {
            target: { value: "password123" }
        });

        const passwordContainer = within(password.parentElement);
        const confirmationContainer = within(confirmation.parentElement);

        const showPassword = passwordContainer.getByRole("button", {
            name: "Show password"
        });

        expect(showPassword)
            .toHaveAttribute("aria-pressed", "false");

        fireEvent.click(showPassword);

        expect(password).toHaveAttribute("type", "text");

        expect(confirmation)
            .toHaveAttribute("type", "password");

        expect(passwordContainer.getByRole("button", {
            name: "Hide password"
        })).toHaveAttribute("aria-pressed", "true");

        // Show the confirmation password independently.
        fireEvent.click(confirmationContainer.getByRole("button", {
            name: "Show password"
        }));

        expect(confirmation).toHaveAttribute("type", "text");

        expect(confirmationContainer.getByRole("button", {
            name: "Hide password"
        })).toHaveAttribute("aria-pressed", "true");

        // Hide the main password without affecting the confirmation.
        fireEvent.click(passwordContainer.getByRole("button", {
            name: "Hide password"
        }));

        expect(password)
            .toHaveAttribute("type", "password");

        expect(confirmation)
            .toHaveAttribute("type", "text");

        // Restore the original confirmation visibility.
        fireEvent.click(confirmationContainer.getByRole("button", {
            name: "Hide password"
        }));

        expect(confirmation)
            .toHaveAttribute("type", "password");

        // Toggling visibility must not change the entered values.
        expect(password).toHaveValue("password123");

        expect(confirmation).toHaveValue("password123");

        expect(registerMock).not.toHaveBeenCalled();
    });

    // PASSWORD VALIDATION

    it("rejects mismatched passwords and allows correcting them", async () => {
        renderPage();

        fillForm({
            confirmPassword: "differentPassword"
        });

        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent("Passwords do not match");

        expect(registerMock).not.toHaveBeenCalled();

        expect(screen.getByRole("button", {
            name: "Register"
        })).toBeEnabled();

        // Correct the confirmation and retry.
        fireEvent.change(getField("confirmPassword"), {
            target: { value: VALID_FORM.password }
        });

        submitForm();

        expect(await screen.findByRole("heading", {
            name: "Home page"
        })).toBeInTheDocument();

        expect(registerMock)
            .toHaveBeenCalledExactlyOnceWith(VALID_FORM);
    });

    // SUCCESSFUL REGISTRATION

    it.each([
        {
            description: "with optional information",
            overrides: {}
        },
        {
            description: "without optional information",
            overrides: {
                notes: "",
                emergencyContact: ""
            }
        }
    ])(
        "registers a hiker $description",
        async ({ overrides }) => {
            renderPage();

            const expectedData = fillForm(overrides);

            submitForm();

            expect(await screen.findByRole("heading", {
                name: "Home page"
            })).toBeInTheDocument();

            expect(registerMock)
                .toHaveBeenCalledExactlyOnceWith(expectedData);

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            expect(screen.queryByRole("heading", {
                name: "Hiker Registration"
            })).not.toBeInTheDocument();
        }
    );

    // PENDING REGISTRATION

    it("disables registration while the request is pending", async () => {
        let resolveRegistration;

        registerMock.mockImplementationOnce(() => new Promise(resolve => {
            resolveRegistration = resolve;
        }));

        renderPage();

        fillForm();
        submitForm();

        const button = screen.getByRole("button", {
            name: "Registration in progress..."
        });

        expect(button).toBeDisabled();

        expect(registerMock).toHaveBeenCalledTimes(1);

        // A disabled button must prevent duplicate submissions.
        fireEvent.click(button);

        expect(registerMock).toHaveBeenCalledTimes(1);

        expect(screen.queryByRole("heading", {
            name: "Home page"
        })).not.toBeInTheDocument();

        resolveRegistration({
            id: 1,
            role: "HIKER"
        });

        expect(await screen.findByRole("heading", {
            name: "Home page"
        })).toBeInTheDocument();

        expect(registerMock).toHaveBeenCalledTimes(1);
    });

    // REGISTRATION ERRORS

    it.each([
        {
            error: new Error("Email already registered"),
            expectedMessage: "Email already registered"
        },
        {
            error: {},
            expectedMessage: "Error while registering"
        }
    ])(
        "handles registration errors ($expectedMessage) and allows retrying",
        async ({ error, expectedMessage }) => {
            registerMock.mockRejectedValueOnce(error);

            renderPage();

            fillForm();
            submitForm();

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(expectedMessage);

            expect(screen.getByRole("button", {
                name: "Register"
            })).toBeEnabled();

            expect(screen.queryByRole("heading", {
                name: "Home page"
            })).not.toBeInTheDocument();

            expect(registerMock).toHaveBeenCalledTimes(1);

            // Failed registration must preserve the entered information.
            Object.entries(VALID_FORM).forEach(([name, value]) => {
                expect(getField(name)).toHaveValue(value);
            });

            // Retry after correcting the email.
            fireEvent.change(getField("email"), {
                target: { value: "new@example.com" }
            });

            submitForm();

            expect(await screen.findByRole("heading", {
                name: "Home page"
            })).toBeInTheDocument();

            expect(registerMock).toHaveBeenCalledTimes(2);

            expect(registerMock).toHaveBeenNthCalledWith(2, {
                ...VALID_FORM,
                email: "new@example.com"
            });

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();
        }
    );

    // NAVIGATION

    it("allows navigating to the login page", async () => {
        renderPage();

        const loginLink = screen.getByRole("link", {
            name: "Login here"
        });

        expect(loginLink).toHaveAttribute("href", "/login");

        fireEvent.click(loginLink);

        expect(await screen.findByRole("heading", {
            name: "Login page"
        })).toBeInTheDocument();

        expect(registerMock).not.toHaveBeenCalled();
    });
});