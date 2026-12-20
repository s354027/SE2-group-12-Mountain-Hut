// MH-23 (Register party members): shared helpers and components to enter,
// validate and show the party of a registered hike.
// - The party size counts everyone taking part, including the registering
//   hiker, and is optional.
// - Known members are described by first name, last name and an optional
//   phone number; the list can be partial (not every member needs to be
//   known), so at most partySize - 1 other people can be listed.
import "./HikeParty.css";

// Same upper bound as the backend (MAX_HIKE_PARTY_SIZE).
export const MAX_PARTY_SIZE = 50;

export function emptyMember() {
  return { firstName: "", lastName: "", phone: "" };
}

export function emptyParty() {
  return { partySize: "", members: [] };
}

// Form state for an already registered hike.
export function partyFormFromHike(hike) {
  const members = Array.isArray(hike?.partyMembers) ? hike.partyMembers : [];
  return {
    partySize: hike?.partySize ? String(hike.partySize) : "",
    members: members.map((member) => ({
      firstName: member.firstName ?? "",
      lastName: member.lastName ?? "",
      phone: member.phone ?? "",
    })),
  };
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Members the hiker can still add: everyone except the hiker themselves.
export function maxListedMembers(partySize) {
  const size = Number(partySize);
  return Number.isInteger(size) && size >= 1 ? Math.min(size, MAX_PARTY_SIZE) - 1 : 0;
}

/**
 * Validates the party form, with the same rules as the backend.
 * Returns { error } or { party: { partySize: number | null, members } }.
 * Rows left completely empty are ignored.
 */
export function buildPartyPayload({ partySize, members }) {
  const rawSize = trimmed(String(partySize ?? ""));
  let size = null;

  if (rawSize) {
    size = Number(rawSize);
    if (!Number.isInteger(size) || size < 1 || size > MAX_PARTY_SIZE) {
      return { error: `Party size must be a whole number between 1 and ${MAX_PARTY_SIZE}.` };
    }
  }

  const filledMembers = (members ?? [])
    .map((member) => ({
      firstName: trimmed(member.firstName),
      lastName: trimmed(member.lastName),
      phone: trimmed(member.phone),
    }))
    .filter((member) => member.firstName || member.lastName || member.phone);

  if (filledMembers.length > 0 && size === null) {
    return { error: "Enter the party size before adding party members." };
  }

  if (filledMembers.some((member) => !member.firstName || !member.lastName)) {
    return { error: "Enter first and last name for every party member." };
  }

  if (size !== null && filledMembers.length > size - 1) {
    return {
      error: `A party of ${size} can list at most ${size - 1} other ${
        size - 1 === 1 ? "person" : "people"
      } (the party size includes you).`,
    };
  }

  return {
    party: {
      partySize: size,
      members: filledMembers.map((member) => ({
        firstName: member.firstName,
        lastName: member.lastName,
        phone: member.phone || null,
      })),
    },
  };
}

/**
 * Controlled form fields for the party: size plus a list of known members.
 * `value` is { partySize: string, members: [{ firstName, lastName, phone }] }.
 */
export function HikePartyFields({ value, onChange, disabled = false, idPrefix = "hike-party" }) {
  const { partySize, members } = value;
  const maxMembers = maxListedMembers(partySize);
  const canAddMember = !disabled && members.length < maxMembers;

  function updateMember(index, field, fieldValue) {
    onChange({
      partySize,
      members: members.map((member, i) => (i === index ? { ...member, [field]: fieldValue } : member)),
    });
  }

  function addMember() {
    onChange({ partySize, members: [...members, emptyMember()] });
  }

  function removeMember(index) {
    onChange({ partySize, members: members.filter((_, i) => i !== index) });
  }

  let addHint;
  if (!partySize) {
    addHint = "Enter the party size to add the people you know.";
  } else if (maxMembers === 0) {
    addHint = "A party of 1 is just you: no other people to add.";
  } else {
    addHint = `You can add up to ${maxMembers} other ${maxMembers === 1 ? "person" : "people"}.`;
  }

  return (
    <fieldset className="hike-party-fields" disabled={disabled}>
      <legend>Your party (optional)</legend>
      <p className="hike-party-hint">
        The party size includes you. You can add details only for the people you know.
      </p>

      <div className="hike-party-size">
        <label className="form-label" htmlFor={`${idPrefix}-size`}>
          Party size (including you)
        </label>
        <input
          className="form-control"
          id={`${idPrefix}-size`}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_PARTY_SIZE}
          step={1}
          value={partySize}
          onChange={(event) => onChange({ partySize: event.target.value, members })}
        />
      </div>

      {members.length > 0 && (
        <ol className="hike-party-members">
          {members.map((member, index) => {
            const number = index + 1;
            const rowId = `${idPrefix}-member-${index}`;
            return (
              <li key={index} className="hike-party-member">
                <span className="hike-party-member-number" aria-hidden="true">{number}</span>
                <div className="hike-party-member-field">
                  <label className="form-label" htmlFor={`${rowId}-first-name`}>
                    First name *
                  </label>
                  <input
                    className="form-control"
                    id={`${rowId}-first-name`}
                    aria-label={`Party member ${number} first name`}
                    value={member.firstName}
                    maxLength={255}
                    onChange={(event) => updateMember(index, "firstName", event.target.value)}
                  />
                </div>
                <div className="hike-party-member-field">
                  <label className="form-label" htmlFor={`${rowId}-last-name`}>
                    Last name *
                  </label>
                  <input
                    className="form-control"
                    id={`${rowId}-last-name`}
                    aria-label={`Party member ${number} last name`}
                    value={member.lastName}
                    maxLength={255}
                    onChange={(event) => updateMember(index, "lastName", event.target.value)}
                  />
                </div>
                <div className="hike-party-member-field">
                  <label className="form-label" htmlFor={`${rowId}-phone`}>
                    Phone (optional)
                  </label>
                  <input
                    className="form-control"
                    id={`${rowId}-phone`}
                    aria-label={`Party member ${number} phone`}
                    type="tel"
                    value={member.phone}
                    maxLength={255}
                    onChange={(event) => updateMember(index, "phone", event.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn-delete hike-party-member-remove"
                  aria-label={`Remove party member ${number}`}
                  onClick={() => removeMember(index)}
                >
                  <span className="bi bi-trash3-fill" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="hike-party-add">
        <button
          type="button"
          className="btn-secondary hike-party-add-button"
          onClick={addMember}
          disabled={!canAddMember}
        >
          <span className="bi bi-person-plus me-2" aria-hidden="true" />
          Add party member
        </button>
        <span className="hike-party-hint">{addHint}</span>
      </div>
    </fieldset>
  );
}

function memberName(member) {
  return [member.firstName, member.lastName].filter(Boolean).join(" ");
}

/**
 * Read-only view of the party of a hike, for the hiker and for staff.
 */
export function HikePartySummary({ hike, headingLevel = "h3", className = "" }) {
  const Heading = headingLevel;
  const members = Array.isArray(hike.partyMembers) ? hike.partyMembers : [];
  const partySize = Number.isInteger(hike.partySize) ? hike.partySize : null;
  const unnamed = partySize === null ? 0 : Math.max(0, partySize - 1 - members.length);

  return (
    <section className={`hike-party-summary ${className}`.trim()}>
      <Heading>Party</Heading>
      {partySize === null && members.length === 0 ? (
        <p className="hike-party-summary-empty">Not specified</p>
      ) : (
        <>
          {partySize !== null && (
            <p className="hike-party-summary-size">
              {partySize === 1
                ? "1 person (only the registering hiker)"
                : `${partySize} people (including the registering hiker)`}
            </p>
          )}
          {members.length > 0 && (
            <ul className="hike-party-summary-members">
              {members.map((member, index) => (
                <li key={member.id ?? index}>
                  <i className="bi bi-person" aria-hidden="true" />{" "}
                  <span className="hike-party-summary-name">{memberName(member)}</span>
                  {member.phone && (
                    <>
                      {" · "}
                      <a href={`tel:${member.phone}`}>{member.phone}</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {unnamed > 0 && (
            <p className="hike-party-summary-unnamed">
              {unnamed} {unnamed === 1 ? "person" : "people"} not named
            </p>
          )}
        </>
      )}
    </section>
  );
}
