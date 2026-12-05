import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import StaffMenus from "../src/pages/StaffMenus.jsx";
import StaffSlots from "../src/pages/StaffSlots.jsx";

// Isolate the pages from their already-tested child components.
vi.mock("../src/pages/staff/MenusManager.jsx", () => ({
    default: () => <div data-testid="menus-manager" />
}));

vi.mock("../src/pages/staff/TablesManager.jsx", () => ({
    default: () => <div data-testid="tables-manager" />
}));

vi.mock("../src/pages/staff/SlotsManager.jsx", () => ({
    default: () => <div data-testid="slots-manager" />
}));

describe("StaffMenus", () => {
    it("renders the menu management component", () => {
        render(<StaffMenus />);

        expect(screen.getByTestId("menus-manager"))
            .toBeInTheDocument();

        expect(screen.queryByTestId("tables-manager"))
            .not.toBeInTheDocument();

        expect(screen.queryByTestId("slots-manager"))
            .not.toBeInTheDocument();
    });
});

describe("StaffSlots", () => {
    it("renders the staff interface with table and slot management", () => {
        render(<StaffSlots />);

        expect(screen.getByRole("heading", {
            name: "Staff interface",
            level: 1
        })).toBeInTheDocument();

        expect(screen.getByTestId("tables-manager"))
            .toBeInTheDocument();

        expect(screen.getByTestId("slots-manager"))
            .toBeInTheDocument();

        expect(screen.queryByTestId("menus-manager"))
            .not.toBeInTheDocument();
    });
});