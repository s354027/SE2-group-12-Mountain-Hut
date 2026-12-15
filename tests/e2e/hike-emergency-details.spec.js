import { test, expect } from "./fixtures.js";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

const requireBackend = createRequire(
    resolve("backend/package.json")
);

const { Sequelize } = requireBackend("sequelize");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const HIKER = {
    firstName: "Mario",
    lastName: "Rossi",
    phone: "+39 333 1234567",
    emergencyContact: "Lucia Rossi +39 333 7654321",
    notes: "Experienced mountain hiker"
};

const HIKE = {
    destination: "Punta Gastaldi",
    route: "Via the Chiaretto lake",
    waypoints: ["Viso Mozzo", "Colle del Viso"],
    partySize: 3
};

const MEMBERS = [
    {
        firstName: "Anna",
        lastName: "Bianchi",
        phone: "+39 340 1111111"
    },
    {
        firstName: "Luca",
        lastName: "Verdi",
        phone: null
    }
];

async function loginAsWarden(page) {
    await page.goto("/login");

    await page.getByLabel("Email").fill(
        "warden.demo@mountainhut.local"
    );

    await page.getByLabel("Password", { exact: true }).fill(
        process.env.SEED_WARDEN_PASSWORD || "DemoWarden123"
    );

    await page.getByRole("button", {
        name: "Login",
        exact: true
    }).click();

    await expect(page).toHaveURL("/");
}

async function withOverdueHike(options, run) {
    const db = new Sequelize({
        dialect: "sqlite",
        storage: resolve("backend/data/e2e.sqlite"),
        logging: false
    });

    let models;
    let fixture;

    try {
        const { initModels } = await import(
            "../../backend/src/models/index.js"
        );

        const { hashPassword } = await import(
            "../../backend/src/services/authService.js"
        );

        models = initModels(db);

        const now = Date.now();
        const email = `emergency.${randomUUID()}@example.com`;
        const passwordHash = await hashPassword(randomUUID());

        fixture = await db.transaction(async transaction => {
            const hiker = await models.User.create({
                ...HIKER,
                ...options.hiker,
                email,
                passwordHash,
                role: "HIKER"
            }, { transaction });

            const hike = await models.Hike.create({
                ...HIKE,
                ...options.hike,
                hikerId: hiker.id,
                status: "ONGOING",
                departureTime: new Date(now - 8 * HOUR),
                expectedReturnTime: new Date(now - 90 * MINUTE)
            }, { transaction });

            const members = options.members ?? MEMBERS;

            if (members.length > 0) {
                await models.HikePartyMember.bulkCreate(
                    members.map(member => ({
                        ...member,
                        hikeId: hike.id
                    })),
                    { transaction }
                );
            }

            return {
                hikerId: hiker.id,
                hikeId: hike.id,
                hikerName: `${hiker.firstName} ${hiker.lastName}`,
                email
            };
        });

        await run(fixture);

    } finally {
        try {
            if (models && fixture) {
                const { hikeId, hikerId } = fixture;

                await db.transaction(async transaction => {
                    await models.HikeEmailDelivery.destroy({
                        where: { hikeId },
                        transaction
                    });

                    await models.HikeAlert.destroy({
                        where: { hikeId },
                        transaction
                    });

                    await models.HikePartyMember.destroy({
                        where: { hikeId },
                        transaction
                    });

                    await models.Hike.destroy({
                        where: { id: hikeId },
                        transaction
                    });

                    await models.User.destroy({
                        where: { id: hikerId },
                        transaction
                    });
                });
            }
        } finally {
            await db.close();
        }
    }
}

async function openEmergencyDetails(page, fixture) {
    await page.getByRole("navigation", {
        name: "Main navigation"
    }).getByRole("link", {
        name: "Active hikes"
    }).click();

    await expect(page).toHaveURL("/staff/hikes/active");

    const filter = page.getByRole("group", {
        name: "Filter hikes by status"
    }).getByRole("button", {
        name: /^Overdue \(\d+\)$/
    });

    await filter.click();

    await expect(filter).toHaveAttribute(
        "aria-pressed",
        "true"
    );

    const card = page.locator(".active-hike-card").filter({
        has: page.getByRole("heading", {
            name: fixture.hikerName,
            exact: true
        })
    });

    // Search across pages if necessary.
    const pagination = page.getByRole("navigation", {
        name: "Active hikes pages"
    });

    const next = pagination.getByRole("button", {
        name: "Next page"
    });

    let pageNumber = 1;

    while (
        await card.count() === 0 &&
        await next.count() > 0 &&
        await next.isEnabled()
    ) {
        await next.click();

        pageNumber++;

        await expect(pagination.getByRole("button", {
            name: String(pageNumber),
            exact: true
        })).toHaveAttribute("aria-current", "page");
    }

    await expect(card).toBeVisible();

    await expect(
        card.locator(".active-hike-status")
    ).toHaveText("Overdue");

    const [response] = await Promise.all([
        page.waitForResponse(response =>
            new URL(response.url()).pathname ===
                `/api/hikes/${fixture.hikeId}/emergency` &&
            response.request().method() === "GET"
        ),

        card.getByRole("button", {
            name: "Emergency details"
        }).click()
    ]);

    expect(response.status()).toBe(200);

    const dialog = page.getByRole("dialog", {
        name: `Emergency details: ${fixture.hikerName}`
    });

    await expect(dialog).toBeVisible();

    return dialog;
}

async function loginAsEmployee(page) {
    await page.goto("/login");

    await page.getByLabel("Email").fill(
        "employee.demo@mountainhut.local"
    );

    await page.getByLabel("Password", { exact: true }).fill(
        process.env.SEED_EMPLOYEE_PASSWORD || "DemoEmployee123"
    );

    await page.getByRole("button", {
        name: "Login",
        exact: true
    }).click();

    await expect(page).toHaveURL("/");
}

test.describe("MH-25 - Access emergency details (MH-179)", () => {

    test("warden opens an overdue hike and sees route, party and emergency contact", async ({ page }) => {

        const db = new Sequelize({
            dialect: "sqlite",
            storage: resolve("backend/data/e2e.sqlite"),
            logging: false
        });

        let models;
        let hikerId;
        let hikeId;

        try {
            const { initModels } = await import(
                "../../backend/src/models/index.js"
            );

            const { hashPassword } = await import(
                "../../backend/src/services/authService.js"
            );

            models = initModels(db);

            const now = Date.now();

            const email =
                `emergency.${randomUUID()}@example.com`;

            const passwordHash = await hashPassword(
                randomUUID()
            );

            // Prepare an independent overdue hike in the E2E database.
            const fixture = await db.transaction(async transaction => {
                const hiker = await models.User.create({
                    ...HIKER,
                    email,
                    passwordHash,
                    role: "HIKER"
                }, { transaction });

                const hike = await models.Hike.create({
                    ...HIKE,
                    hikerId: hiker.id,
                    status: "ONGOING",
                    departureTime: new Date(now - 8 * HOUR),
                    expectedReturnTime: new Date(now - 90 * MINUTE)
                }, { transaction });

                await models.HikePartyMember.bulkCreate(
                    MEMBERS.map(member => ({
                        ...member,
                        hikeId: hike.id
                    })),
                    { transaction }
                );

                return {
                    hikerId: hiker.id,
                    hikeId: hike.id
                };
            });

            hikerId = fixture.hikerId;
            hikeId = fixture.hikeId;

            // Authenticate as a warden through the real login page.
            await loginAsWarden(page);

            // Navigate to the active hikes page.
            await page.getByRole("navigation", {
                name: "Main navigation"
            }).getByRole("link", {
                name: "Active hikes"
            }).click();

            await expect(page).toHaveURL(
                "/staff/hikes/active"
            );

            await expect(page.getByRole("heading", {
                name: "Active hikes",
                exact: true
            })).toBeVisible();

            // Select overdue hikes.
            const filters = page.getByRole("group", {
                name: "Filter hikes by status"
            });

            await filters.getByRole("button", {
                name: /^Overdue \(\d+\)$/
            }).click();

            // Locate the hike created for this test.
            const card = page.locator(".active-hike-card").filter({
                has: page.getByRole("heading", {
                    name: "Mario Rossi",
                    exact: true
                })
            });

            await expect(card).toBeVisible();

            await expect(
                card.locator(".active-hike-status")
            ).toHaveText("Overdue");

            await expect(card).toContainText(
                HIKE.destination
            );

            // Open the emergency details and verify the real API response.
            const [response] = await Promise.all([
                page.waitForResponse(response =>
                    new URL(response.url()).pathname ===
                        `/api/hikes/${hikeId}/emergency` &&
                    response.request().method() === "GET"
                ),

                card.getByRole("button", {
                    name: "Emergency details"
                }).click()
            ]);

            expect(response.status()).toBe(200);

            const dialog = page.getByRole("dialog", {
                name: "Emergency details: Mario Rossi"
            });

            await expect(dialog).toBeVisible();

            // Verify that the emergency status is displayed.
            await expect(
                dialog.locator(".emergency-details-status")
            ).toContainText("Overdue by");

            // Verify hiker information and emergency contact.
            const hikerSection = dialog.getByRole("region", {
                name: "Hiker",
                exact: true
            });

            await expect(hikerSection).toContainText(
                "Mario Rossi"
            );

            await expect(hikerSection).toContainText(
                HIKER.phone
            );

            await expect(hikerSection).toContainText(email);

            await expect(hikerSection).toContainText(
                HIKER.emergencyContact
            );

            await expect(hikerSection).toContainText(
                HIKER.notes
            );

            // Verify destination, route and intermediate points.
            const hikeSection = dialog.getByRole("region", {
                name: "Planned hike"
            });

            await expect(hikeSection).toContainText(
                HIKE.destination
            );

            await expect(hikeSection).toContainText(
                HIKE.route
            );

            for (const waypoint of HIKE.waypoints) {
                await expect(hikeSection).toContainText(
                    waypoint
                );
            }

            // Verify party size and known members.
            const partySection = dialog.getByRole("region", {
                name: "Party",
                exact: true
            });

            await expect(partySection).toContainText(
                "3 (including the hiker)"
            );

            await expect(
                partySection.getByRole("listitem")
            ).toHaveCount(2);

            await expect(partySection).toContainText(
                "Anna Bianchi (+39 340 1111111)"
            );

            await expect(partySection).toContainText(
                "Luca Verdi"
            );

            // Close the emergency details modal.
            await dialog.locator(".modal-footer")
                .getByRole("button", {
                    name: "Close",
                    exact: true
                }).click();

            await expect(dialog).toBeHidden();

            await expect(page).toHaveURL(
                "/staff/hikes/active"
            );

            await expect(card).toBeVisible();

        } finally {
            try {
                // Remove only the data created by this test.
                if (models && hikeId && hikerId) {
                    await db.transaction(async transaction => {

                        await models.HikeEmailDelivery.destroy({
                            where: { hikeId },
                            transaction
                        });

                        await models.HikeAlert.destroy({
                            where: { hikeId },
                            transaction
                        });

                        await models.HikePartyMember.destroy({
                            where: { hikeId },
                            transaction
                        });

                        await models.Hike.destroy({
                            where: { id: hikeId },
                            transaction
                        });

                        await models.User.destroy({
                            where: { id: hikerId },
                            transaction
                        });
                    });
                }
            } finally {
                await db.close();
            }
        }
    });

    test("warden sees correct emergency details for a solo hiker", async ({ page }) => {
        await withOverdueHike({
            hiker: {
                firstName: "Giovanni",
                lastName: "Ferrari"
            },
            hike: {
                partySize: 1
            },
            members: []
        }, async fixture => {

            await loginAsWarden(page);

            const dialog = await openEmergencyDetails(
                page,
                fixture
            );

            // Verify that the hiker is travelling alone.
            const partySection = dialog.getByRole("region", {
                name: "Party",
                exact: true
            });

            await expect(partySection).toContainText(
                "1 (including the hiker)"
            );

            await expect(partySection.getByText(
                "No other party members provided.",
                { exact: true }
            )).toBeVisible();

            await expect(
                partySection.getByRole("listitem")
            ).toHaveCount(0);

            // Emergency contact must remain available.
            const hikerSection = dialog.getByRole("region", {
                name: "Hiker",
                exact: true
            });

            await expect(hikerSection).toContainText(
                fixture.hikerName
            );

            await expect(hikerSection).toContainText(
                HIKER.emergencyContact
            );

            // Route information must remain available.
            const hikeSection = dialog.getByRole("region", {
                name: "Planned hike"
            });

            await expect(hikeSection).toContainText(
                HIKE.destination
            );

            await expect(hikeSection).toContainText(
                HIKE.route
            );

            await dialog.locator(".modal-footer")
                .getByRole("button", {
                    name: "Close",
                    exact: true
                }).click();

            await expect(dialog).toBeHidden();
        });
    });
    test("warden can access emergency details when optional information is missing", async ({ page }) => {
        await withOverdueHike({
            hiker: {
                firstName: "Marco",
                lastName: "Conti",
                phone: null,
                emergencyContact: null,
                notes: null
            },
            hike: {
                route: null,
                waypoints: [],
                partySize: null
            },
            members: []
        }, async fixture => {

            await loginAsWarden(page);

            const dialog = await openEmergencyDetails(
                page,
                fixture
            );

            // Locate the value associated with a specific field.
            const field = (section, label) =>
                section.locator(".emergency-details-row")
                    .filter({
                        has: page.getByText(label, { exact: true })
                    })
                    .locator("dd");

            // Verify that available hiker information is preserved.
            const hikerSection = dialog.getByRole("region", {
                name: "Hiker",
                exact: true
            });

            await expect(field(hikerSection, "Name"))
                .toHaveText(fixture.hikerName);

            await expect(field(hikerSection, "Email"))
                .toHaveText(fixture.email);

            // Missing optional contact information.
            await expect(field(hikerSection, "Phone"))
                .toHaveText("Not provided");

            await expect(field(hikerSection, "Emergency contact"))
                .toHaveText("Not provided");

            await expect(field(hikerSection, "Notes"))
                .toHaveText("None");

            // Verify available and missing hike information.
            const hikeSection = dialog.getByRole("region", {
                name: "Planned hike"
            });

            await expect(field(hikeSection, "Destination"))
                .toHaveText(HIKE.destination);

            await expect(field(hikeSection, "Route"))
                .toHaveText("Not provided");

            await expect(field(hikeSection, "Intermediate points"))
                .toHaveText("None specified");

            await expect(field(hikeSection, "Expected return"))
                .not.toHaveText("Not provided");

            // An unknown party size must not be interpreted
            // as a solo hike.
            const partySection = dialog.getByRole("region", {
                name: "Party",
                exact: true
            });

            await expect(field(partySection, "Party size"))
                .toHaveText("Not provided");

            await expect(partySection.getByText(
                "No other party members provided.",
                { exact: true }
            )).toBeVisible();

            await expect(
                partySection.getByRole("listitem")
            ).toHaveCount(0);

            // The emergency summary remains available.
            await expect(dialog.getByRole("button", {
                name: "Copy summary"
            })).toBeEnabled();

            // No error should prevent access to the details.
            await expect(
                dialog.getByRole("alert")
            ).toHaveCount(0);

            await dialog.locator(".modal-footer")
                .getByRole("button", {
                    name: "Close",
                    exact: true
                }).click();

            await expect(dialog).toBeHidden();
        });
    });

    test("warden sees the correct emergency details when switching between overdue hikes", async ({ page }) => {
        const first = {
            hiker: {
                firstName: "Paolo",
                lastName: "Romano",
                emergencyContact: "Giulia Romano +39 333 1111111"
            },
            hike: {
                destination: "Monte Viso",
                route: "Via the southern ridge",
                waypoints: ["Lago Grande"],
                partySize: 2
            },
            members: [{
                firstName: "Andrea",
                lastName: "Romano",
                phone: "+39 333 2222222"
            }]
        };

        const second = {
            hiker: {
                firstName: "Elena",
                lastName: "Ricci",
                emergencyContact: "Sara Ricci +39 333 4444444"
            },
            hike: {
                destination: "Monte Rosa",
                route: "Via the northern glacier",
                waypoints: ["Colle del Lys"],
                partySize: 3
            },
            members: [
                {
                    firstName: "Matteo",
                    lastName: "Ricci",
                    phone: "+39 333 5555555"
                },
                {
                    firstName: "Laura",
                    lastName: "Costa",
                    phone: null
                }
            ]
        };

        await withOverdueHike(first, async firstFixture => {
            await withOverdueHike(second, async secondFixture => {

                await loginAsWarden(page);

                // Open the first hike.
                const firstDialog = await openEmergencyDetails(
                    page,
                    firstFixture
                );

                await expect(firstDialog).toContainText(
                    firstFixture.hikerName
                );

                await expect(firstDialog).toContainText(
                    first.hike.destination
                );

                await expect(firstDialog).toContainText(
                    first.hike.route
                );

                await expect(firstDialog).toContainText(
                    first.hike.waypoints[0]
                );

                await expect(firstDialog).toContainText(
                    first.hiker.emergencyContact
                );

                await expect(firstDialog).toContainText(
                    "2 (including the hiker)"
                );

                await expect(firstDialog).toContainText(
                    "Andrea Romano"
                );

                await expect(firstDialog).not.toContainText(
                    second.hike.destination
                );

                // Close the first emergency summary.
                await firstDialog.locator(".modal-footer")
                    .getByRole("button", {
                        name: "Close",
                        exact: true
                    }).click();

                await expect(firstDialog).toBeHidden();

                // Open the second hike without logging out or reloading.
                const secondDialog = await openEmergencyDetails(
                    page,
                    secondFixture
                );

                await expect(secondDialog).toContainText(
                    secondFixture.hikerName
                );

                await expect(secondDialog).toContainText(
                    second.hike.destination
                );

                await expect(secondDialog).toContainText(
                    second.hike.route
                );

                await expect(secondDialog).toContainText(
                    second.hike.waypoints[0]
                );

                await expect(secondDialog).toContainText(
                    second.hiker.emergencyContact
                );

                await expect(secondDialog).toContainText(
                    "3 (including the hiker)"
                );

                const partySection = secondDialog.getByRole("region", {
                    name: "Party",
                    exact: true
                });

                await expect(
                    partySection.getByRole("listitem")
                ).toHaveCount(2);

                await expect(partySection).toContainText(
                    "Matteo Ricci"
                );

                await expect(partySection).toContainText(
                    "Laura Costa"
                );

                // No information from the first hike should remain.
                const staleInformation = [
                    firstFixture.hikerName,
                    firstFixture.email,
                    first.hike.destination,
                    first.hike.route,
                    first.hike.waypoints[0],
                    first.hiker.emergencyContact,
                    "Andrea Romano",
                    "2 (including the hiker)"
                ];

                for (const value of staleInformation) {
                    await expect(secondDialog).not.toContainText(value);
                }

                // Only one emergency dialog should be open.
                await expect(
                    page.getByRole("dialog")
                ).toHaveCount(1);

                await secondDialog.locator(".modal-footer")
                    .getByRole("button", {
                        name: "Close",
                        exact: true
                    }).click();

                await expect(secondDialog).toBeHidden();
            });
        });
    });

    test("employee can monitor overdue hikes but cannot access emergency details", async ({ page }) => {
        await withOverdueHike({
            hiker: {
                firstName: "Davide",
                lastName: "Moretti"
            }
        }, async fixture => {

            await loginAsEmployee(page);

            // Employees must retain access to active hikes.
            await page.getByRole("navigation", {
                name: "Main navigation"
            }).getByRole("link", {
                name: "Active hikes"
            }).click();

            await expect(page).toHaveURL(
                "/staff/hikes/active"
            );

            await expect(page.getByRole("heading", {
                name: "Active hikes",
                exact: true
            })).toBeVisible();

            // Select overdue hikes.
            const filter = page.getByRole("group", {
                name: "Filter hikes by status"
            }).getByRole("button", {
                name: /^Overdue \(\d+\)$/
            });

            await filter.click();

            await expect(filter).toHaveAttribute(
                "aria-pressed",
                "true"
            );

            const card = page.locator(".active-hike-card").filter({
                has: page.getByRole("heading", {
                    name: fixture.hikerName,
                    exact: true
                })
            });

            // Locate the fixture across paginated results.
            const pagination = page.getByRole("navigation", {
                name: "Active hikes pages"
            });

            const next = pagination.getByRole("button", {
                name: "Next page"
            });

            let pageNumber = 1;

            while (
                await card.count() === 0 &&
                await next.count() > 0 &&
                await next.isEnabled()
            ) {
                await next.click();
                pageNumber++;

                await expect(pagination.getByRole("button", {
                    name: String(pageNumber),
                    exact: true
                })).toHaveAttribute("aria-current", "page");
            }

            // The employee can still monitor the overdue hike.
            await expect(card).toBeVisible();

            await expect(
                card.locator(".active-hike-status")
            ).toHaveText("Overdue");

            await expect(card).toContainText(
                HIKE.destination
            );

            // Emergency details must not be accessible from the UI.
            await expect(page.getByRole("button", {
                name: "Emergency details",
                exact: true
            })).toHaveCount(0);

            await expect(page.getByRole("dialog"))
                .toHaveCount(0);

            // Attempt to bypass the frontend restriction.
            const response = await page.request.get(
                `/api/hikes/${fixture.hikeId}/emergency`
            );

            expect(response.status()).toBe(403);

            expect(await response.json()).toEqual({
                error: "Forbidden: Insufficient permissions"
            });

            // Normal staff monitoring remains available.
            await expect(card).toBeVisible();

            await expect(page).toHaveURL(
                "/staff/hikes/active"
            );
        });
    });

    test("warden can copy the emergency summary for rescue services", async ({ page, context }) => {
        await withOverdueHike({
            hiker: {
                firstName: "Roberto",
                lastName: "Marini"
            }
        }, async fixture => {

            // Grant access to the actual browser clipboard.
            await context.grantPermissions([
                "clipboard-read",
                "clipboard-write"
            ]);

            await loginAsWarden(page);

            const dialog = await openEmergencyDetails(
                page,
                fixture
            );

            const copyButton = dialog.getByRole("button", {
                name: "Copy summary",
                exact: true
            });

            await expect(copyButton).toBeEnabled();

            // Clear previous clipboard contents.
            await page.evaluate(async () => {
                await navigator.clipboard.writeText("");
            });

            await copyButton.click();

            // Verify successful clipboard feedback.
            await expect(dialog.getByRole("status"))
                .toHaveText("Summary copied to the clipboard.");

            // Read the actual copied content.
            const summary = await page.evaluate(async () => {
                return navigator.clipboard.readText();
            });

            // Verify general emergency information.
            expect(summary).toContain(
                "EMERGENCY DETAILS - MOUNTAIN HUT"
            );

            expect(summary).toContain("Status: Overdue by");

            // Verify hiker information.
            expect(summary).toContain(
                `Name: ${fixture.hikerName}`
            );

            expect(summary).toContain(
                `Phone: ${HIKER.phone}`
            );

            expect(summary).toContain(
                `Email: ${fixture.email}`
            );

            expect(summary).toContain(
                `Emergency contact: ${HIKER.emergencyContact}`
            );

            expect(summary).toContain(
                `Notes: ${HIKER.notes}`
            );

            // Verify route and destination.
            expect(summary).toContain(
                `Destination: ${HIKE.destination}`
            );

            expect(summary).toContain(
                `Route: ${HIKE.route}`
            );

            expect(summary).toContain(
                `Intermediate points: ${HIKE.waypoints.join(", ")}`
            );

            // Verify timing information.
            expect(summary).toMatch(
                /Planned departure: \d/
            );

            expect(summary).toMatch(
                /Expected return: \d/
            );

            expect(summary).toMatch(
                /Time overdue: \d/
            );

            // Verify party information.
            expect(summary).toContain(
                `Party size (including the hiker): ${HIKE.partySize}`
            );

            expect(summary).toContain("Known members:");

            for (const member of MEMBERS) {
                const name =
                    `${member.firstName} ${member.lastName}`;

                const expected = member.phone
                    ? `- ${name} (${member.phone})`
                    : `- ${name}`;

                expect(summary).toContain(expected);
            }

            // No alerts should exist before the two-hour threshold.
            expect(summary).toContain("ALERT HISTORY");
            expect(summary).toContain("No alerts generated yet");

            expect(summary).toMatch(/Generated at: \d/);

            // Copying must not close the emergency details.
            await expect(dialog).toBeVisible();

            await dialog.locator(".modal-footer")
                .getByRole("button", {
                    name: "Close",
                    exact: true
                }).click();

            await expect(dialog).toBeHidden();
        });
    });
});