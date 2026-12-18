import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import StaffRegister from "../src/pages/StaffRegister.jsx";
import { useAuth } from "../src/auth/AuthContext.jsx";

vi.mock("../src/auth/AuthContext.jsx", () => ({
    useAuth: vi.fn()
}));

const registerStaffMock = vi.fn();

const VALID_FORM = {
    firstName: "Mario",
    lastName: "Rossi",
    email: "mario@example.com",
    password: "password123",
    confirmPassword: "password123",
    phone: "3331234567",
    role: "EMPLOYEE"
};

const FIELD_LABELS = {
    firstName: "Name *",
    lastName: "Last name *",
    email: "Email *",
    password: "Password *",
    confirmPassword: "Confirm Password *",
    phone: "Phone number",
    role: "Role *"
};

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
        name: "Create Staff User"
    }));
}

function expectEmptyForm() {
    Object.keys(FIELD_LABELS)
        .filter(name => name !== "role")
        .forEach(name => {
            expect(getField(name)).toHaveValue("");
        });

    expect(getField("role")).toHaveValue("EMPLOYEE");
}

function successMessage({
    firstName = "Mario",
    lastName = "Rossi",
    role = "EMPLOYEE"
} = {}) {
    return `Staff user ${firstName} ${lastName} (${role}) created successfully!`;
}

describe("StaffRegister", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        useAuth.mockReturnValue({
            registerStaff: registerStaffMock
        });

        registerStaffMock.mockImplementation(async data => ({
            id: 1,
            firstName: data.firstName,
            lastName: data.lastName,
            role: data.role
        }));
    });

    // INITIAL FORM

    it("renders the initial form with correct default values", () => {
        render(<StaffRegister />);

        expect(screen.getByRole("heading", {
            name: "Add Staff Member"
        })).toBeInTheDocument();

        expectEmptyForm();

        expect(screen.getByRole("button", {
            name: "Create Staff User"
        })).toBeEnabled();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.queryByText(/created successfully!/))
            .not.toBeInTheDocument();

        expect(registerStaffMock).not.toHaveBeenCalled();
    });

    it("renders the correct field constraints", () => {
        render(<StaffRegister />);

        const requiredFields = [
            "firstName",
            "lastName",
            "email",
            "password",
            "confirmPassword"
        ];

        requiredFields.forEach(name => {
            expect(getField(name)).toBeRequired();
        });

        expect(getField("phone")).not.toBeRequired();

        expect(getField("firstName"))
            .toHaveAttribute("type", "text");

        expect(getField("lastName"))
            .toHaveAttribute("type", "text");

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
    });

    // PASSWORD VISIBILITY

    it("toggles each password field visibility independently", () => {
        render(<StaffRegister />);

        const password = getField("password");
        const confirmation = getField("confirmPassword");
        const passwordContainer = within(password.parentElement);
        const confirmationContainer = within(confirmation.parentElement);

        const showPassword = passwordContainer.getByRole("button", {
            name: "Show password"
        });
        expect(showPassword).toHaveAttribute("aria-pressed", "false");

        fireEvent.click(showPassword);
        expect(password).toHaveAttribute("type", "text");
        expect(confirmation).toHaveAttribute("type", "password");
        expect(passwordContainer.getByRole("button", {
            name: "Hide password"
        })).toHaveAttribute("aria-pressed", "true");

        fireEvent.click(confirmationContainer.getByRole("button", {
            name: "Show password"
        }));
        expect(confirmation).toHaveAttribute("type", "text");

        fireEvent.click(passwordContainer.getByRole("button", {
            name: "Hide password"
        }));
        expect(password).toHaveAttribute("type", "password");
        expect(confirmation).toHaveAttribute("type", "text");
    });

    // ROLE SELECTION

    it("allows selecting employee and warden roles", () => {
        render(<StaffRegister />);

        const role = getField("role");

        expect(role).toHaveValue("EMPLOYEE");

        const options = within(role).getAllByRole("option");

        expect(options).toHaveLength(2);

        expect(options[0]).toHaveTextContent("Employee");
        expect(options[0]).toHaveValue("EMPLOYEE");

        expect(options[1]).toHaveTextContent("Warden");
        expect(options[1]).toHaveValue("WARDEN");

        fireEvent.change(role, {
            target: { value: "WARDEN" }
        });

        expect(role).toHaveValue("WARDEN");

        fireEvent.change(role, {
            target: { value: "EMPLOYEE" }
        });

        expect(role).toHaveValue("EMPLOYEE");

        expect(registerStaffMock).not.toHaveBeenCalled();
    });

    // PASSWORD VALIDATION

    it("rejects mismatched passwords and preserves the form", () => {
        render(<StaffRegister />);

        const data = fillForm({
            confirmPassword: "differentPassword",
            role: "WARDEN"
        });

        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent("Passwords do not match");

        expect(registerStaffMock).not.toHaveBeenCalled();

        expect(screen.getByRole("button", {
            name: "Create Staff User"
        })).toBeEnabled();

        Object.entries(data).forEach(([name, value]) => {
            expect(getField(name)).toHaveValue(value);
        });

        expect(screen.queryByText(/created successfully!/))
            .not.toBeInTheDocument();
    });

    it("allows registration after correcting mismatched passwords", async () => {
        render(<StaffRegister />);

        fillForm({
            confirmPassword: "differentPassword"
        });

        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent("Passwords do not match");

        fireEvent.change(getField("confirmPassword"), {
            target: { value: VALID_FORM.password }
        });

        submitForm();

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        expect(registerStaffMock)
            .toHaveBeenCalledExactlyOnceWith(VALID_FORM);

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectEmptyForm();
    });

    // SUCCESSFUL REGISTRATION

    it.each(["EMPLOYEE", "WARDEN"])(
        "successfully registers a staff member with role %s",
        async (role) => {
            render(<StaffRegister />);

            const data = fillForm({ role });

            submitForm();

            expect(await screen.findByText(
                successMessage({ role })
            )).toBeInTheDocument();

            expect(registerStaffMock)
                .toHaveBeenCalledExactlyOnceWith(data);

            expect(screen.queryByRole("alert"))
                .not.toBeInTheDocument();

            // Successful registration must clear all fields
            // and restore the default employee role.
            expectEmptyForm();

            expect(screen.getByRole("button", {
                name: "Create Staff User"
            })).toBeEnabled();
        }
    );

    it("allows registration without a phone number", async () => {
        render(<StaffRegister />);

        const data = fillForm({
            phone: ""
        });

        submitForm();

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        expect(registerStaffMock)
            .toHaveBeenCalledExactlyOnceWith(data);

        expectEmptyForm();
    });

    it("displays the user information returned by the backend", async () => {
        registerStaffMock.mockResolvedValueOnce({
            id: 2,
            firstName: "MARIO",
            lastName: "ROSSI",
            role: "WARDEN"
        });

        render(<StaffRegister />);

        fillForm({
            role: "WARDEN"
        });

        submitForm();

        expect(await screen.findByText(successMessage({
            firstName: "MARIO",
            lastName: "ROSSI",
            role: "WARDEN"
        }))).toBeInTheDocument();

        expectEmptyForm();
    });

    // PENDING REGISTRATION

    it("disables submission while creating a staff member", async () => {
        let resolveRegistration;

        registerStaffMock.mockImplementationOnce(
            () => new Promise(resolve => {
                resolveRegistration = resolve;
            })
        );

        render(<StaffRegister />);

        fillForm();
        submitForm();

        const button = screen.getByRole("button", {
            name: "Creation in progress..."
        });

        expect(button).toBeDisabled();

        expect(registerStaffMock)
            .toHaveBeenCalledTimes(1);

        expect(screen.queryByText(/created successfully!/))
            .not.toBeInTheDocument();

        // Prevent duplicate submissions.
        fireEvent.click(button);

        expect(registerStaffMock)
            .toHaveBeenCalledTimes(1);

        resolveRegistration({
            id: 1,
            firstName: "Mario",
            lastName: "Rossi",
            role: "EMPLOYEE"
        });

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Create Staff User"
        })).toBeEnabled();

        expectEmptyForm();
    });

    // ERROR HANDLING

    it.each([
        {
            error: new Error("Email already registered"),
            expectedMessage: "Email already registered"
        },
        {
            error: {},
            expectedMessage: "Error creating staff"
        }
    ])(
        "handles registration errors ($expectedMessage)",
        async ({ error, expectedMessage }) => {
            registerStaffMock.mockRejectedValueOnce(error);

            render(<StaffRegister />);

            const data = fillForm({
                role: "WARDEN"
            });

            submitForm();

            expect(await screen.findByRole("alert"))
                .toHaveTextContent(expectedMessage);

            expect(registerStaffMock)
                .toHaveBeenCalledExactlyOnceWith(data);

            expect(screen.queryByText(/created successfully!/))
                .not.toBeInTheDocument();

            // Failed registration must preserve all fields.
            Object.entries(data).forEach(([name, value]) => {
                expect(getField(name)).toHaveValue(value);
            });

            expect(screen.getByRole("button", {
                name: "Create Staff User"
            })).toBeEnabled();
        }
    );

    it("allows retrying after a failed registration", async () => {
        registerStaffMock.mockRejectedValueOnce(
            new Error("Email already registered")
        );

        render(<StaffRegister />);

        fillForm();
        submitForm();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Email already registered");

        fireEvent.change(getField("email"), {
            target: { value: "new@example.com" }
        });

        submitForm();

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        expect(registerStaffMock)
            .toHaveBeenCalledTimes(2);

        expect(registerStaffMock)
            .toHaveBeenNthCalledWith(2, {
                ...VALID_FORM,
                email: "new@example.com"
            });

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectEmptyForm();
    });

    // MULTIPLE REGISTRATIONS

    it("clears the previous success message when a new registration fails validation", async () => {
        render(<StaffRegister />);

        fillForm();
        submitForm();

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        fillForm({
            firstName: "Anna",
            confirmPassword: "differentPassword"
        });

        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent("Passwords do not match");

        expect(screen.queryByText(successMessage()))
            .not.toBeInTheDocument();

        expect(registerStaffMock)
            .toHaveBeenCalledTimes(1);
    });

    it("clears previous success messages while creating another staff member", async () => {
        render(<StaffRegister />);

        fillForm();
        submitForm();

        expect(await screen.findByText(successMessage()))
            .toBeInTheDocument();

        let resolveRegistration;

        registerStaffMock.mockImplementationOnce(
            () => new Promise(resolve => {
                resolveRegistration = resolve;
            })
        );

        const secondUser = fillForm({
            firstName: "Anna",
            lastName: "Verdi",
            email: "anna@example.com",
            role: "WARDEN"
        });

        submitForm();

        expect(screen.queryByText(successMessage()))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Creation in progress..."
        })).toBeDisabled();

        resolveRegistration({
            id: 2,
            firstName: "Anna",
            lastName: "Verdi",
            role: "WARDEN"
        });

        expect(await screen.findByText(successMessage({
            firstName: "Anna",
            lastName: "Verdi",
            role: "WARDEN"
        }))).toBeInTheDocument();

        expect(registerStaffMock)
            .toHaveBeenCalledTimes(2);

        expect(registerStaffMock)
            .toHaveBeenNthCalledWith(2, secondUser);

        expect(screen.queryByText(successMessage()))
            .not.toBeInTheDocument();

        expectEmptyForm();
    });
});