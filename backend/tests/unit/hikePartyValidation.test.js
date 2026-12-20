import { describe, expect, it } from "vitest";
import { MAX_HIKE_PARTY_SIZE, validateParty } from "../../src/controllers/hikeController.js";

// MH-23 (Register party members): validation of the optional party data
// sent with a hike. partySize counts everyone, including the registering
// hiker, so at most partySize - 1 other members can be listed. A known
// member is described by name, surname and an optional phone number.
const TOO_MANY = "Too many party members for the declared party size (the party size includes you)";

function member(firstName, lastName = "Rossi", extra = {}) {
  return { firstName, lastName, ...extra };
}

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
      const result = validateParty({ partySize: 5, members: [member("Anna")] });

      expect(result).toEqual({
        partySize: 5,
        members: [{ firstName: "Anna", lastName: "Rossi", phone: null }],
      });
    });

    it("accepts exactly partySize - 1 members (everyone except the registering hiker)", () => {
      const result = validateParty({
        partySize: 3,
        members: [member("Anna"), member("Marco", "Bianchi")],
      });

      expect(result.error).toBeUndefined();
      expect(result.members).toHaveLength(2);
    });

    it("keeps the members in the order they were entered", () => {
      const result = validateParty({
        partySize: 4,
        members: [member("Carla"), member("Anna"), member("Bruno")],
      });

      expect(result.members.map((m) => m.firstName)).toEqual(["Carla", "Anna", "Bruno"]);
    });

    it("trims first name, last name and phone", () => {
      const result = validateParty({
        partySize: 2,
        members: [member("  Anna ", " Rossi  ", { phone: " +39 333 1234567 " })],
      });

      expect(result.members).toEqual([
        { firstName: "Anna", lastName: "Rossi", phone: "+39 333 1234567" },
      ]);
    });

    it.each([undefined, null, "", "   "])("stores a phone given as %j as null", (phone) => {
      const result = validateParty({ partySize: 2, members: [member("Anna", "Rossi", { phone })] });

      expect(result.members).toEqual([{ firstName: "Anna", lastName: "Rossi", phone: null }]);
    });

    it("ignores fields that are not part of a member (e.g. notes, ids)", () => {
      const result = validateParty({
        partySize: 2,
        members: [member("Anna", "Rossi", { notes: "guide", name: "Other", hikeId: 99, id: 7 })],
      });

      expect(result.members).toEqual([{ firstName: "Anna", lastName: "Rossi", phone: null }]);
    });
  });

  describe("too many members", () => {
    it("rejects as many members as the party size (the hiker is already counted)", () => {
      expect(validateParty({
        partySize: 2,
        members: [member("Anna"), member("Marco")],
      })).toEqual({ error: TOO_MANY });
    });

    it("rejects any member on a solo hike", () => {
      expect(validateParty({ partySize: 1, members: [member("Anna")] })).toEqual({ error: TOO_MANY });
    });

    it("rejects members when the party size is missing", () => {
      expect(validateParty({ members: [member("Anna")] })).toEqual({
        error: "partySize is required when party members are provided",
      });
    });

    it("checks the party size before the member count", () => {
      expect(validateParty({ partySize: 0, members: [member("Anna")] })).toEqual({
        error: "partySize must be a positive integer",
      });
    });
  });

  describe("malformed members", () => {
    it.each([["a string", "Anna"], ["an object", member("Anna")], ["a number", 2]])(
      "rejects members given as %s",
      (_label, members) => {
        expect(validateParty({ partySize: 3, members })).toEqual({ error: "members must be an array" });
      },
    );

    it.each([["null", null], ["a string", "Anna"], ["an array", ["Anna"]], ["a number", 1]])(
      "rejects a member given as %s",
      (_label, value) => {
        expect(validateParty({ partySize: 3, members: [value] })).toEqual({
          error: "Each party member must be an object",
        });
      },
    );

    it.each([undefined, null, "", "   ", 42])("rejects a member whose first name is %j", (firstName) => {
      expect(validateParty({ partySize: 3, members: [{ firstName, lastName: "Rossi" }] })).toEqual({
        error: "Each party member must have a first name",
      });
    });

    it.each([undefined, null, "", "   ", 42])("rejects a member whose last name is %j", (lastName) => {
      expect(validateParty({ partySize: 3, members: [{ firstName: "Anna", lastName }] })).toEqual({
        error: "Each party member must have a last name",
      });
    });

    it("does not accept a single full name in place of first and last name", () => {
      expect(validateParty({ partySize: 2, members: [{ name: "Anna Rossi" }] })).toEqual({
        error: "Each party member must have a first name",
      });
    });

    it("rejects the whole list when only one member is invalid", () => {
      expect(validateParty({
        partySize: 4,
        members: [member("Anna"), member("Luca", ""), member("Marco")],
      })).toEqual({ error: "Each party member must have a last name" });
    });

    it.each([3331234567, { number: "333" }, ["333"], false])("rejects a non-string phone (%j)", (phone) => {
      expect(validateParty({ partySize: 3, members: [member("Anna", "Rossi", { phone })] })).toEqual({
        error: "Invalid party member phone",
      });
    });
  });
});
