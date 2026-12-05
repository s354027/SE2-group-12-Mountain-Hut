import { describe, expect, it } from "vitest";
import {
    parseInline,
    parseMenuMarkdown
} from "../src/components/menu/menuMarkdown.js";

const text = (value) => ({
    type: "text",
    text: value
});

const paragraph = (value) => ({
    type: "paragraph",
    children: [text(value)]
});

const item = (value, lists = []) => ({
    children: [text(value)],
    lists
});

const list = (...items) => ({
    type: "list",
    items
});

describe("parseInline", () => {
    it("parses plain text", () => {
        expect(parseInline("Vegetable soup"))
            .toEqual([text("Vegetable soup")]);
    });

    it("returns an empty array for empty text", () => {
        expect(parseInline("")).toEqual([]);
    });

    // Supported inline formatting.

    it.each([
        ["*Soup*", "italic"],
        ["**Soup**", "bold"],
        ["***Soup***", "boldItalic"]
    ])("parses %s as %s", (input, type) => {
        expect(parseInline(input)).toEqual([
            {
                type,
                children: [text("Soup")]
            }
        ]);
    });

    it("preserves text between formatted segments", () => {
        expect(parseInline("Try **Soup** with *bread* today"))
            .toEqual([
                text("Try "),
                {
                    type: "bold",
                    children: [text("Soup")]
                },
                text(" with "),
                {
                    type: "italic",
                    children: [text("bread")]
                },
                text(" today")
            ]);
    });

    // Nested formatting.

    it("parses italic text inside a bold segment", () => {
        expect(parseInline("**Soup *vegan* today**"))
            .toEqual([
                {
                    type: "bold",
                    children: [
                        text("Soup "),
                        {
                            type: "italic",
                            children: [text("vegan")]
                        },
                        text(" today")
                    ]
                }
            ]);
    });

    it("parses bold text inside an italic segment", () => {
        expect(parseInline("*Soup **with bread** today*"))
            .toEqual([
                {
                    type: "italic",
                    children: [
                        text("Soup "),
                        {
                            type: "bold",
                            children: [text("with bread")]
                        },
                        text(" today")
                    ]
                }
            ]);
    });

    it("preserves inner markers when nested parsing is disabled", () => {
        expect(parseInline("**Soup *vegan*** today**", false))
            .toEqual([
                {
                    type: "bold",
                    children: [text("Soup *vegan*** today")]
                }
            ]);
    });

    // Invalid and incomplete formatting.

    it.each([
        "****Soup****",
        "*****Soup*****",
        "*Soup",
        "**Soup",
        "***Soup",
        "**Soup*",
        "**Soup****",
        "* *",
        "** **",
        "*** ***",
        "*\t*"
    ])("preserves invalid formatting as literal text (%s)", (input) => {
        expect(parseInline(input)).toEqual([text(input)]);
    });

    it("does not interpret part of a longer marker as a closing marker", () => {
        expect(parseInline("*Soup** with bread*"))
            .toEqual([
                {
                    type: "italic",
                    children: [text("Soup** with bread")]
                }
            ]);
    });

    it("continues parsing after unsupported markers", () => {
        expect(parseInline("**** Soup **Bread**"))
            .toEqual([
                text("**** Soup "),
                {
                    type: "bold",
                    children: [text("Bread")]
                }
            ]);
    });
});

describe("parseMenuMarkdown", () => {
    // Empty and missing content.

    it.each([
        undefined,
        null,
        "",
        "   ",
        "\n\n",
        "\t"
    ])("returns no blocks for empty content (%j)", (input) => {
        expect(parseMenuMarkdown(input)).toEqual([]);
    });

    it("converts non-string input into text", () => {
        expect(parseMenuMarkdown(123))
            .toEqual([paragraph("123")]);
    });

    // Paragraphs and line endings.

    it("preserves consecutive lines within a paragraph", () => {
        expect(parseMenuMarkdown("Starter\nMain course\nDessert"))
            .toEqual([
                paragraph("Starter\nMain course\nDessert")
            ]);
    });

    it("separates paragraphs using whitespace-only lines", () => {
        expect(parseMenuMarkdown("Starter\n  \nMain\n\nDessert"))
            .toEqual([
                paragraph("Starter"),
                paragraph("Main"),
                paragraph("Dessert")
            ]);
    });

    it("supports different newline conventions", () => {
        expect(parseMenuMarkdown(
            "Starter\r\nSoup\r\n\r\n- Bread\r- Cheese\n\nDessert"
        )).toEqual([
            paragraph("Starter\nSoup"),
            list(
                item("Bread"),
                item("Cheese")
            ),
            paragraph("Dessert")
        ]);
    });

    // Lists and indentation.

    it("supports both hyphen and asterisk list markers", () => {
        expect(parseMenuMarkdown("- Soup\n* Bread\n-\tCheese"))
            .toEqual([
                list(
                    item("Soup"),
                    item("Bread"),
                    item("Cheese")
                )
            ]);
    });

    it("handles empty list items", () => {
        expect(parseMenuMarkdown("- \n- Bread"))
            .toEqual([
                list(
                    { children: [], lists: [] },
                    item("Bread")
                )
            ]);
    });

    it("creates nested lists and handles multiple dedentation levels", () => {
        expect(parseMenuMarkdown(
            "- Soup\n" +
            "  - Vegan\n" +
            "    - No nuts\n" +
            "  - Gluten free\n" +
            "- Bread"
        )).toEqual([
            list(
                item("Soup", [
                    list(
                        item("Vegan", [
                            list(item("No nuts"))
                        ]),
                        item("Gluten free")
                    )
                ]),
                item("Bread")
            )
        ]);
    });

    it("starts a separate list after a blank line", () => {
        expect(parseMenuMarkdown("- Soup\n\n- Bread"))
            .toEqual([
                list(item("Soup")),
                list(item("Bread"))
            ]);
    });

    it("handles paragraphs immediately following lists", () => {
        expect(parseMenuMarkdown(
            "- Soup\nDessert included\n- Cake"
        )).toEqual([
            list(item("Soup")),
            paragraph("Dessert included"),
            list(item("Cake"))
        ]);
    });

    it("handles initially indented list items", () => {
        expect(parseMenuMarkdown("  - Soup\n- Bread"))
            .toEqual([
                list(
                    item("Soup"),
                    item("Bread")
                )
            ]);
    });

    it("does not interpret unsupported list syntax as a list", () => {
        expect(parseMenuMarkdown("1. Soup\n-Bread\n*Cheese"))
            .toEqual([
                paragraph("1. Soup\n-Bread\n*Cheese")
            ]);
    });

    it("preserves inline formatting inside list items", () => {
        expect(parseMenuMarkdown("- **Soup** with *bread*"))
            .toEqual([
                {
                    type: "list",
                    items: [
                        {
                            children: [
                                {
                                    type: "bold",
                                    children: [text("Soup")]
                                },
                                text(" with "),
                                {
                                    type: "italic",
                                    children: [text("bread")]
                                }
                            ],
                            lists: []
                        }
                    ]
                }
            ]);
    });
});