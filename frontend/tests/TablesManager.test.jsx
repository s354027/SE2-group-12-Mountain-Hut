import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import TablesManager from "../src/pages/staff/TablesManager.jsx";

const TABLES = [
    { id: 1, tableNumber: 1, seats: 4 },
    { id: 2, tableNumber: 2, seats: 1 }
];

const tablesChanged = vi.fn();

function mockResponse(data, status = 200) {
    fetch.mockResolvedValueOnce({
        ok: status >= 200 && status < 300,
        status,
        json: async () => data
    });
}

async function renderLoaded(tables = TABLES) {
    mockResponse(tables);

    render(<TablesManager />);

    await waitFor(() => {
        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();
    });
}

function fillForm(tableNumber, seats) {
    fireEvent.change(screen.getByLabelText("Table number"), {
        target: { value: String(tableNumber) }
    });

    fireEvent.change(screen.getByLabelText("Seats"), {
        target: { value: String(seats) }
    });
}

function getTableCard(tableNumber) {
    return screen.getByText(`Table ${tableNumber}`, {
        exact: true
    }).closest("li");
}

function editTable(tableNumber) {
    fireEvent.click(
        within(getTableCard(tableNumber)).getByRole("button", {
            name: "Edit"
        })
    );
}

function deleteTable(tableNumber) {
    fireEvent.click(
        within(getTableCard(tableNumber)).getByRole("button", {
            name: "Delete"
        })
    );
}

function submitForm() {
    fireEvent.submit(
        screen.getByLabelText("Table number").closest("form")
    );
}

function expectEmptyForm() {
    expect(screen.getByLabelText("Table number"))
        .toHaveValue(null);

    expect(screen.getByLabelText("Seats"))
        .toHaveValue(null);

    expect(screen.getByRole("heading", {
        name: "Add a new table"
    })).toBeInTheDocument();

    expect(screen.getByRole("button", {
        name: "Add table"
    })).toBeEnabled();

    expect(screen.queryByRole("button", {
        name: "Cancel"
    })).not.toBeInTheDocument();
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

describe("TablesManager", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());

        tablesChanged.mockClear();

        window.addEventListener(
            "mountainhut:tables-changed",
            tablesChanged
        );
    });

    afterEach(() => {
        window.removeEventListener(
            "mountainhut:tables-changed",
            tablesChanged
        );

        vi.unstubAllGlobals();
    });

    // INITIAL LOADING

    it("displays the loading state and renders the existing tables", async () => {
        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        render(<TablesManager />);

        expect(screen.getByRole("heading", {
            name: "Tables",
            exact: true
        })).toBeInTheDocument();

        expect(screen.getByRole("status"))
            .toHaveTextContent("Loading tables...");

        expect(screen.getByText("0 tables"))
            .toBeInTheDocument();

        expect(screen.queryByRole("list"))
            .not.toBeInTheDocument();

        expectEmptyForm();

        expectRequest(1, "GET", "/tables");

        resolveRequest({
            ok: true,
            status: 200,
            json: async () => TABLES
        });

        expect(await screen.findByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expect(screen.getByText("4 seats available"))
            .toBeInTheDocument();

        expect(screen.getByText("1 seat available"))
            .toBeInTheDocument();

        expect(within(getTableCard(1)).getByText("01"))
            .toBeInTheDocument();

        expect(within(getTableCard(2)).getByText("02"))
            .toBeInTheDocument();

        expect(screen.queryByRole("status"))
            .not.toBeInTheDocument();

        expect(tablesChanged).not.toHaveBeenCalled();
    });

    it("displays the empty state when no tables exist", async () => {
        await renderLoaded([]);

        expect(screen.getByText("0 tables"))
            .toBeInTheDocument();

        expect(screen.getByText(
            "No tables yet. Add your first table below."
        )).toBeInTheDocument();

        expectEmptyForm();
    });

    it("displays an error when loading tables fails", async () => {
        mockResponse({
            error: "Unable to load tables"
        }, 500);

        render(<TablesManager />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to load tables");

        await waitFor(() => {
            expect(screen.queryByRole("status"))
                .not.toBeInTheDocument();
        });

        expect(screen.getByText(
            "No tables yet. Add your first table below."
        )).toBeInTheDocument();

        expect(tablesChanged).not.toHaveBeenCalled();
    });

    // INPUT VALIDATION

    it.each(["", "0", "-1", "1.5"])(
        "rejects an invalid table number (%s)",
        async (tableNumber) => {
            await renderLoaded();

            fillForm(tableNumber, 4);

            // Bypass native HTML validation to test the component validation.
            submitForm();

            expect(screen.getByRole("alert"))
                .toHaveTextContent(
                    "Table number must be a positive integer"
                );

            expect(fetch).toHaveBeenCalledTimes(1);

            expect(tablesChanged).not.toHaveBeenCalled();
        }
    );

    it.each(["", "0", "-1", "2.5"])(
        "rejects an invalid seating capacity (%s)",
        async (seats) => {
            await renderLoaded();

            fillForm(3, seats);
            submitForm();

            expect(screen.getByRole("alert"))
                .toHaveTextContent(
                    "Seats must be a positive integer"
                );

            expect(fetch).toHaveBeenCalledTimes(1);

            expect(tablesChanged).not.toHaveBeenCalled();
        }
    );

    it("prevents creating a table with an existing number", async () => {
        await renderLoaded();

        fillForm(2, 6);
        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent(
                "Table 2 already exists. Please choose a different table number."
            );

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expect(tablesChanged).not.toHaveBeenCalled();
    });

    // TABLE CREATION

    it("creates a table and updates the list", async () => {
        await renderLoaded();

        fillForm(3, 6);

        mockResponse({
            id: 3,
            tableNumber: 3,
            seats: 6
        }, 201);

        fireEvent.click(screen.getByRole("button", {
            name: "Add table"
        }));

        expect(await screen.findByText("Table 3"))
            .toBeInTheDocument();

        expectRequest(2, "POST", "/tables", {
            tableNumber: 3,
            seats: 6
        });

        expect(screen.getByText("3 tables"))
            .toBeInTheDocument();

        expect(within(getTableCard(3)).getByText(
            "6 seats available"
        )).toBeInTheDocument();

        expect(screen.getByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expectEmptyForm();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("disables submission while creating a table", async () => {
        await renderLoaded([]);

        fillForm(1, 4);

        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        fireEvent.click(screen.getByRole("button", {
            name: "Add table"
        }));

        expect(screen.getByRole("button", {
            name: "Saving..."
        })).toBeDisabled();

        expect(tablesChanged).not.toHaveBeenCalled();

        resolveRequest({
            ok: true,
            status: 201,
            json: async () => ({
                id: 1,
                tableNumber: 1,
                seats: 4
            })
        });

        expect(await screen.findByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("1 table"))
            .toBeInTheDocument();

        expect(screen.queryByText(
            "No tables yet. Add your first table below."
        )).not.toBeInTheDocument();

        expectEmptyForm();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("handles creation errors and allows retrying", async () => {
        await renderLoaded();

        fillForm(3, 6);

        mockResponse({
            error: "Unable to create table"
        }, 500);

        submitForm();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to create table");

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expect(screen.queryByText("Table 3"))
            .not.toBeInTheDocument();

        expect(screen.getByLabelText("Table number"))
            .toHaveValue(3);

        expect(screen.getByLabelText("Seats"))
            .toHaveValue(6);

        expect(screen.getByRole("button", {
            name: "Add table"
        })).toBeEnabled();

        expect(tablesChanged).not.toHaveBeenCalled();

        // Retry with a successful response.
        mockResponse({
            id: 3,
            tableNumber: 3,
            seats: 6
        }, 201);

        submitForm();

        expect(await screen.findByText("Table 3"))
            .toBeInTheDocument();

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(3);

        expect(tablesChanged).toHaveBeenCalledTimes(1);

        expectEmptyForm();
    });

    // TABLE EDITING

    it("prefills the form when editing and allows cancelling", async () => {
        await renderLoaded();

        // Generate a validation error before entering edit mode.
        fillForm(0, 4);
        submitForm();

        expect(screen.getByRole("alert"))
            .toBeInTheDocument();

        editTable(1);

        expect(screen.getByRole("heading", {
            name: "Edit table"
        })).toBeInTheDocument();

        expect(screen.getByText(
            "Update the selected table details."
        )).toBeInTheDocument();

        expect(screen.getByLabelText("Table number"))
            .toHaveValue(1);

        expect(screen.getByLabelText("Seats"))
            .toHaveValue(4);

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Save changes"
        })).toBeEnabled();

        fillForm(8, 10);

        fireEvent.click(screen.getByRole("button", {
            name: "Cancel"
        }));

        expectEmptyForm();

        expect(screen.getByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("4 seats available"))
            .toBeInTheDocument();

        expect(screen.queryByText("Table 8"))
            .not.toBeInTheDocument();

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(tablesChanged).not.toHaveBeenCalled();
    });

    it("allows updating seats without changing the table number", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(1, 8);

        mockResponse({
            id: 1,
            tableNumber: 1,
            seats: 8
        });

        fireEvent.click(screen.getByRole("button", {
            name: "Save changes"
        }));

        expect(await screen.findByText("8 seats available"))
            .toBeInTheDocument();

        expectRequest(2, "PUT", "/tables/1", {
            tableNumber: 1,
            seats: 8
        });

        expect(screen.queryByText("4 seats available"))
            .not.toBeInTheDocument();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("1 seat available"))
            .toBeInTheDocument();

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expectEmptyForm();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("allows changing the table number and seating capacity", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(5, 10);

        mockResponse({
            id: 1,
            tableNumber: 5,
            seats: 10
        });

        submitForm();

        expect(await screen.findByText("Table 5"))
            .toBeInTheDocument();

        expectRequest(2, "PUT", "/tables/1", {
            tableNumber: 5,
            seats: 10
        });

        expect(screen.queryByText("Table 1"))
            .not.toBeInTheDocument();

        expect(screen.getByText("10 seats available"))
            .toBeInTheDocument();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expectEmptyForm();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("prevents changing a table number to another existing number", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(2, 8);

        submitForm();

        expect(screen.getByRole("alert"))
            .toHaveTextContent(
                "Table 2 already exists. Please choose a different table number."
            );

        expect(fetch).toHaveBeenCalledTimes(1);

        expect(screen.getByRole("heading", {
            name: "Edit table"
        })).toBeInTheDocument();

        expect(tablesChanged).not.toHaveBeenCalled();

        // Cancelling must also clear the validation error.
        fireEvent.click(screen.getByRole("button", {
            name: "Cancel"
        }));

        expect(screen.queryByRole("alert"))
            .not.toBeInTheDocument();

        expectEmptyForm();
    });

    it("disables saving and cancelling while updating a table", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(1, 8);

        let resolveRequest;

        fetch.mockImplementationOnce(() => new Promise(resolve => {
            resolveRequest = resolve;
        }));

        submitForm();

        expect(screen.getByRole("button", {
            name: "Saving..."
        })).toBeDisabled();

        expect(screen.getByRole("button", {
            name: "Cancel"
        })).toBeDisabled();

        expect(tablesChanged).not.toHaveBeenCalled();

        resolveRequest({
            ok: true,
            status: 200,
            json: async () => ({
                id: 1,
                tableNumber: 1,
                seats: 8
            })
        });

        expect(await screen.findByText("8 seats available"))
            .toBeInTheDocument();

        expectEmptyForm();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("preserves the editing state when an update fails", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(5, 8);

        mockResponse({
            error: "Unable to update table"
        }, 500);

        submitForm();

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("Unable to update table");

        expect(screen.getByRole("heading", {
            name: "Edit table"
        })).toBeInTheDocument();

        expect(screen.getByLabelText("Table number"))
            .toHaveValue(5);

        expect(screen.getByLabelText("Seats"))
            .toHaveValue(8);

        expect(screen.getByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("4 seats available"))
            .toBeInTheDocument();

        expect(screen.queryByText("Table 5"))
            .not.toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Save changes"
        })).toBeEnabled();

        expect(screen.getByRole("button", {
            name: "Cancel"
        })).toBeEnabled();

        expect(tablesChanged).not.toHaveBeenCalled();
    });

    // TABLE DELETION

    it("deletes a table and updates the table count", async () => {
        await renderLoaded();

        mockResponse(null, 204);

        deleteTable(1);

        await waitFor(() => {
            expect(screen.queryByText("Table 1"))
                .not.toBeInTheDocument();
        });

        expectRequest(2, "DELETE", "/tables/1");

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("1 table"))
            .toBeInTheDocument();

        expect(tablesChanged).toHaveBeenCalledTimes(1);

        // Delete the remaining table.
        mockResponse(null, 204);

        deleteTable(2);

        expect(await screen.findByText(
            "No tables yet. Add your first table below."
        )).toBeInTheDocument();

        expectRequest(3, "DELETE", "/tables/2");

        expect(screen.getByText("0 tables"))
            .toBeInTheDocument();

        expect(tablesChanged).toHaveBeenCalledTimes(2);
    });

    it("resets the form when deleting the table currently being edited", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(1, 8);

        mockResponse(null, 204);

        deleteTable(1);

        await waitFor(() => {
            expect(screen.queryByText("Table 1"))
                .not.toBeInTheDocument();
        });

        expectEmptyForm();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("1 table"))
            .toBeInTheDocument();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("preserves the editing state when deleting another table", async () => {
        await renderLoaded();

        editTable(1);
        fillForm(1, 8);

        mockResponse(null, 204);

        deleteTable(2);

        await waitFor(() => {
            expect(screen.queryByText("Table 2"))
                .not.toBeInTheDocument();
        });

        expect(screen.getByRole("heading", {
            name: "Edit table"
        })).toBeInTheDocument();

        expect(screen.getByLabelText("Table number"))
            .toHaveValue(1);

        expect(screen.getByLabelText("Seats"))
            .toHaveValue(8);

        expect(screen.getByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByRole("button", {
            name: "Save changes"
        })).toBeEnabled();

        expect(tablesChanged).toHaveBeenCalledTimes(1);
    });

    it("preserves the table and editing state when deletion fails", async () => {
        await renderLoaded();

        editTable(1);

        mockResponse({
            error: "Table is assigned to an existing slot"
        }, 409);

        deleteTable(1);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent(
                "Table is assigned to an existing slot"
            );

        expectRequest(2, "DELETE", "/tables/1");

        expect(screen.getByText("Table 1"))
            .toBeInTheDocument();

        expect(screen.getByText("Table 2"))
            .toBeInTheDocument();

        expect(screen.getByText("2 tables"))
            .toBeInTheDocument();

        expect(screen.getByRole("heading", {
            name: "Edit table"
        })).toBeInTheDocument();

        expect(screen.getByLabelText("Table number"))
            .toHaveValue(1);

        expect(tablesChanged).not.toHaveBeenCalled();
    });
});