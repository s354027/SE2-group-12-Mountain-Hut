import { describe, expect, it } from "vitest";
import { MAX_HIKE_PARTY_SIZE, validateParty } from "../../src/controllers/hikeController.js";

// MH-23 (Register party members): validation of the optional party data
// sent with a hike. partySize counts everyone, including the registering
// hiker, so at most partySize - 1 other members can be listed.
const TOO_MANY = "Too many party members for the declared party size (the party size includes you)";

describe("validateParty (MH-23)", () => {
  describe("no party information", () => {
    it.each([
      ["omitted", {}],
      ["null", { partySize: null, members: null }],
      ["an empty member list", { members: [] }],
    ])("accepts party data that is %s", (_label, body) => {
      expect(validateParty(body)).toEqual({ partySize: null, members: [] });
    });
  });

  describe("party size", () => {
    it.each([1, 2, MAX_HIKE_PARTY_SIZE])("accepts a party size of %i without member details", (partySize) => {
      expect(validateParty({ partySize })).toEqual({ partySize, members: [] });
    });

    it.each([0, -1, 2.5, "3", true, [], {}, Number.NaN])("rejects partySize %j", (partySize) => {
      expect(validateParty({ partySize })).toEqual({ error: "partySize must be a positive integer" });
    });

    it("rejects a party size above the maximum", () => {
      expect(validateParty({ partySize: MAX_HIKE_PARTY_SIZE + 1 })).toEqual({
        error: `partySize cannot exceed ${MAX_HIKE_PARTY_SIZE}`,
      });
    });
  });

  describe("partial member list", () => {
    it("accepts fewer members than the party size allows", () => {
      const result = validateParty({ partySize: 5, members: [{ name: "Anna" }] });

      expect(result).toEqual({
        partySize: 5,
        members: [{ name: "Anna", phone: null, notes: null }],
      });
    });

    it("accepts exactly partySize - 1 members (everyone except the registering hiker)", () => {
      const result = validateParty({
        partySize: 3,
        members: [{ name: "Anna" }, { name: "Marco" }],
      });

      expect(result.error).toBeUndefined();
      expect(result.members).toHaveLength(2);
    });

    it("keeps the members in the order they were entered", () => {
      const result = validateParty({
        partySize: 4,
        members: [{ name: "Carla" }, { name: "Anna" }, { name: "Bruno" }],
      });

      expect(result.members.map((member) => member.name)).toEqual(["Carla", "Anna", "Bruno"]);
    });

    it("trims name, phone and notes", () => {
      const result = validateParty({
        partySize: 2,
        members: [{ name: "  Anna Rossi ", phone: " +39 333 1234567 ", notes: " mountain guide " }],
      });

      expect(result.members).toEqual([
        { name: "Anna Rossi", phone: "+39 333 1234567", notes: "mountain guide" },
      ]);
    });

    it.each([undefined, null, "", "   "])("stores a phone or notes given as %j as null", (value) => {
      const result = validateParty({
        partySize: 2,
        members: [{ name: "Anna", phone: value, notes: value }],
      });

      expect(result.members).toEqual([{ name: "Anna", phone: null, notes: null }]);
    });

    it("ignores unknown member fields", () => {
      const result = validateParty({
        partySize: 2,
        members: [{ name: "Anna", hikeId: 99, id: 7, email: "anna@test.it" }],
      });

      expect(result.members).toEqual([{ name: "Anna", phone: null, notes: null }]);
    });
  });

  describe("too many members", () => {
    it("rejects as many members as the party size (the hiker is already counted)", () => {
      expect(validateParty({
        partySize: 2,
        members: [{ name: "Anna" }, { name: "Marco" }],
      })).toEqual({ error: TOO_MANY });
    });

    it("rejects any member on a solo hike", () => {
      expect(validateParty({ partySize: 1, members: [{ name: "Anna" }] })).toEqual({ error: TOO_MANY });
    });

    it("rejects members when the party size is missing", () => {
      expect(validateParty({ members: [{ name: "Anna" }] })).toEqual({
        error: "partySize is required when party members are provided",
      });
    });

    it("checks the party size before the member count", () => {
      expect(validateParty({ partySize: 0, members: [{ name: "Anna" }] })).toEqual({
        error: "partySize must be a positive integer",
      });
    });
  });

  describe("malformed members", () => {
    it.each([["a string", "Anna"], ["an object", { name: "Anna" }], ["a number", 2]])(
      "rejects members given as %s",
      (_label, members) => {
        expect(validateParty({ partySize: 3, members })).toEqual({ error: "members must be an array" });
      },
    );

    it.each([["null", null], ["a string", "Anna"], ["an array", ["Anna"]], ["a number", 1]])(
      "rejects a member given as %s",
      (_label, member) => {
        expect(validateParty({ partySize: 3, members: [member] })).toEqual({
          error: "Each party member must be an object",
        });
      },
    );

    it.each([undefined, null, "", "   ", 42])("rejects a member whose name is %j", (name) => {
      expect(validateParty({ partySize: 3, members: [{ name }] })).toEqual({
        error: "Each party member must have a name",
      });
    });

    it("rejects the whole list when only one member is invalid", () => {
      expect(validateParty({
        partySize: 4,
        members: [{ name: "Anna" }, { name: "" }, { name: "Marco" }],
      })).toEqual({ error: "Each party member must have a name" });
    });

    it.each([
      ["phone", 3331234567],
      ["phone", { number: "333" }],
      ["notes", ["guide"]],
      ["notes", false],
    ])("rejects a non-string %s (%j)", (field, value) => {
      expect(validateParty({ partySize: 3, members: [{ name: "Anna", [field]: value }] })).toEqual({
        error: `Invalid party member ${field}`,
      });
    });
  });
});
