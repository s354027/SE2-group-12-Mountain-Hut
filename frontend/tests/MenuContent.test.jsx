import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import MenuContent from "../src/components/menu/MenuContent.jsx";

describe("MenuContent", () => {
    // Empty content.

    it.each([undefined, null, "", "   ", "\n\n"])(
        "renders an empty container for missing content (%j)",
        (text) => {
            const { container } = render(
                <MenuContent text={text} />
            );

            const content = container.querySelector(".menu-content");

            expect(content).toBeInTheDocument();
            expect(content).toBeEmptyDOMElement();
        }
    );

    // Plain text and paragraphs.

    it("renders plain text inside a paragraph", () => {
        const { container } = render(
            <MenuContent text="Vegetable soup" />
        );

        expect(container.querySelector("p"))
            .toHaveTextContent("Vegetable soup");

        expect(screen.getByText("Vegetable soup"))
            .toBeInTheDocument();

        expect(container.querySelector("strong")).toBeNull();
        expect(container.querySelector("em")).toBeNull();
    });

    it("renders separate paragraphs for blocks separated by blank lines", () => {
        const { container } = render(
            <MenuContent text={"Starter\n\nMain\n\nDessert"} />
        );

        const paragraphs = container.querySelectorAll("p");

        expect(paragraphs).toHaveLength(3);

        expect(Array.from(paragraphs, p => p.textContent))
            .toEqual(["Starter", "Main", "Dessert"]);
    });

    it("preserves newlines inside a single paragraph", () => {
        const { container } = render(
            <MenuContent text={"Starter\nMain\nDessert"} />
        );

        const paragraphs = container.querySelectorAll("p");

        expect(paragraphs).toHaveLength(1);

        expect(paragraphs[0].textContent)
            .toBe("Starter\nMain\nDessert");
    });

    // Inline formatting.

    it("renders bold, italic and combined formatting", () => {
        const { container } = render(
            <MenuContent
                text={"**Soup**, *Bread* and ***Chef special***"}
            />
        );

        expect(container.querySelector("strong"))
            .toHaveTextContent("Soup");

        expect(container.querySelector("em"))
            .toHaveTextContent("Bread");

        expect(container.querySelector("strong > em"))
            .toHaveTextContent("Chef special");

        expect(container.querySelector(".menu-content"))
            .toHaveTextContent("Soup, Bread and Chef special");

        expect(container.querySelector(".menu-content"))
            .not.toHaveTextContent("*");
    });

    it("renders nested inline formatting", () => {
        const { container } = render(
            <MenuContent
                text={"**Soup *vegan* today**"}
            />
        );

        const bold = container.querySelector("strong");
        const italic = bold.querySelector("em");

        expect(bold).toHaveTextContent("Soup vegan today");
        expect(italic).toHaveTextContent("vegan");
    });

    // List rendering.

    it("renders an unordered list with multiple items", () => {
        render(
            <MenuContent text={"- Soup\n- Bread\n- Cheese"} />
        );

        const list = screen.getByRole("list");

        const items = within(list).getAllByRole("listitem");

        expect(items).toHaveLength(3);

        expect(items[0]).toHaveTextContent("Soup");
        expect(items[1]).toHaveTextContent("Bread");
        expect(items[2]).toHaveTextContent("Cheese");
    });

    it("renders nested lists with formatted list items", () => {
        const { container } = render(
            <MenuContent
                text={
                    "- **Soup**\n" +
                    "  - *Vegan*\n" +
                    "    - No nuts\n" +
                    "- Bread"
                }
            />
        );

        const root = container.querySelector(".menu-content > ul");

        expect(root.children).toHaveLength(2);

        expect(root.children[0].querySelector("strong"))
            .toHaveTextContent("Soup");

        const nestedList = root.children[0].querySelector("ul");

        expect(nestedList).toBeInTheDocument();

        expect(nestedList.querySelector("em"))
            .toHaveTextContent("Vegan");

        expect(nestedList.querySelector("ul > li"))
            .toHaveTextContent("No nuts");

        expect(root.children[1]).toHaveTextContent("Bread");

        expect(screen.getAllByRole("list")).toHaveLength(3);
        expect(screen.getAllByRole("listitem")).toHaveLength(4);
    });

    it("renders paragraphs and lists in their original order", () => {
        const { container } = render(
            <MenuContent
                text={"Starter\n- Soup\n- Bread\n\nDessert"}
            />
        );

        const content = container.querySelector(".menu-content");

        expect(Array.from(content.children, node => node.tagName))
            .toEqual(["P", "UL", "P"]);

        expect(content.children[0]).toHaveTextContent("Starter");
        expect(content.children[1]).toHaveTextContent("Soup");
        expect(content.children[2]).toHaveTextContent("Dessert");
    });

    // Unsupported formatting.

    it("renders invalid Markdown markers as literal text", () => {
        const { container } = render(
            <MenuContent text="****Soup**** and *Bread" />
        );

        expect(container.querySelector("p"))
            .toHaveTextContent("****Soup**** and *Bread");

        expect(container.querySelector("strong")).toBeNull();
        expect(container.querySelector("em")).toBeNull();
    });

    // Safe text rendering.

    it("renders HTML markup as text instead of creating HTML elements", () => {
        const unsafeText =
            '<img src="x" onerror="alert(1)">';

        const { container } = render(
            <MenuContent text={unsafeText} />
        );

        expect(screen.getByText(unsafeText))
            .toBeInTheDocument();

        expect(container.querySelector("img")).toBeNull();

        expect(container.querySelector("[onerror]")).toBeNull();
    });

    it("does not inject HTML contained inside formatted segments", () => {
        const { container } = render(
            <MenuContent text={"**<script>alert(1)</script>**"} />
        );

        expect(container.querySelector("strong"))
            .toHaveTextContent("<script>alert(1)</script>");

        expect(container.querySelector("script")).toBeNull();
    });

    // Component updates.

    it("replaces previously rendered content when the text changes", () => {
        const { container, rerender } = render(
            <MenuContent text="**Soup**" />
        );

        expect(container.querySelector("strong"))
            .toHaveTextContent("Soup");

        rerender(
            <MenuContent text={"- *Bread*\n- Cheese"} />
        );

        expect(screen.queryByText("Soup"))
            .not.toBeInTheDocument();

        expect(container.querySelector("strong")).toBeNull();

        expect(container.querySelector("li > em"))
            .toHaveTextContent("Bread");

        expect(screen.getAllByRole("listitem"))
            .toHaveLength(2);

        rerender(<MenuContent text="" />);

        expect(container.querySelector(".menu-content"))
            .toBeEmptyDOMElement();
    });
});