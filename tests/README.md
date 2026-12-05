
# Testing

The Mountain Hut Management System uses automated tests to verify individual components, interactions between application layers, and complete user workflows.

## Testing Strategy

The project implements three main levels of testing:

| Test type | Framework | Purpose |
|---|---|---|
| Unit testing | Vitest | Verify individual components and business logic in isolation |
| Integration testing | Vitest | Verify interactions between APIs, authentication, business logic and database persistence |
| End-to-end testing | Playwright | Verify complete user workflows through the browser |

Frontend components are tested using Vitest, React Testing Library and jsdom.

## Test Organization

```text
backend/
  tests/
    unit/           Backend unit tests
    integration/    Backend integration tests
    helpers/        Shared testing utilities

frontend/
  tests/            Frontend component tests
    setup.js        Test environment configuration

tests/
  e2e/              End-to-end tests
    fixtures.js     Shared Playwright fixtures

playwright.config.js
```

## Requirements

- Node.js 22 or later.
- npm.
- Docker Engine or Docker Desktop for local E2E testing.
- Playwright Chromium browser.

Install the required dependencies from the repository root:

```bash
npm ci
npm --prefix backend ci
npm --prefix frontend ci
npx playwright install chromium
```

## Backend Testing

All backend testing commands must be executed from the `backend/` directory.

### Run All Backend Tests

```bash
npm test
```

This command executes both unit and integration tests and generates a code coverage report.

### Unit Testing

```bash
npx vitest run tests/unit
```

Unit tests cover individual backend components, including:

- Controllers.
- Services and business logic.
- Sequelize models.
- Authentication and authorization middleware.
- Table allocation and availability algorithms.
- Input validation and error handling.

Mocks are used where necessary to isolate components from external dependencies.

### Integration Testing

```bash
npx vitest run tests/integration
```

Integration tests verify the interaction between multiple backend components.

They cover scenarios such as:

- Authentication and session management.
- Reservation creation, modification and cancellation.
- Meal slot and weekly schedule management.
- Menu management and public meal information.
- Hike registration, active hike monitoring and safe arrival confirmation.
- Database persistence.
- Concurrent requests and conflict handling.

API integration tests use real HTTP requests and dedicated test databases to verify application behavior.

The shared `tests/helpers/apiBrowser.js` utility provides HTTP request and login helpers, maintaining session cookies between requests.

### Run a Specific Test File

```bash
npx vitest run tests/integration/hike.api.test.js
```

### Run Tests Matching a Specific Name

```bash
npx vitest run tests/integration/hike.api.test.js -t "POST /api/hikes"
```

The `-t` option filters tests by their name.

## Frontend Testing

Frontend testing commands must be executed from the `frontend/` directory.

Run all frontend tests:

```bash
npm test
```

Run a specific test file:

```bash
npx vitest run tests/ActiveHikes.test.jsx
```

Frontend tests verify:

- Component rendering.
- User interactions.
- Form validation.
- Conditional rendering.
- Authentication-related behavior.
- Loading and error states.

The test environment is configured in `vite.config.js` and `tests/setup.js`.

## End-to-End Testing

End-to-end tests use Playwright to verify complete application workflows through a real browser.

The tests interact with the actual frontend and backend, using a dedicated SQLite database.

### Run All E2E Tests

From the repository root:

```bash
npm run test:e2e
```

The E2E execution process:

1. Recreates the dedicated E2E database.
2. Applies database migrations.
3. Initializes the database with demo data.
4. Starts Mailpit if it is not already available.
5. Starts the backend and frontend servers if necessary.
6. Executes the Playwright tests.
7. Stops the Mailpit container if it was created by the test runner.

### Run a Specific Test File

```bash
npm run test:e2e -- tests/e2e/active-hikes.spec.js
```

### Run a Specific Test

```bash
npm run test:e2e -- tests/e2e/active-hikes.spec.js -g "employee can still view an overdue hike"
```

### Run Tests with a Visible Browser

```bash
npm run test:e2e -- --headed
```

### Debugging

Playwright provides an interactive debugging mode:

```bash
npm run test:e2e -- --debug
```

Screenshots are automatically captured when tests fail.

The Playwright configuration also enables trace collection on the first retry, when retries are enabled.

### E2E Environment

| Service | Address |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3000 |
| Mailpit SMTP | localhost:1025 |
| Mailpit web interface | http://localhost:8025 |

Playwright is configured to run tests using a single worker, with fully parallel execution disabled.

### Test Database

The E2E tests use the dedicated SQLite database:

```text
backend/data/e2e.sqlite
```

This database is recreated before each execution of `npm run test:e2e`.

**Warning:** The database preparation script deletes the database specified by `DB_PATH`, including its SQLite WAL and SHM files. Never configure this variable to point to a development or production database when running E2E tests.

Some E2E helpers use the default E2E database path directly. Keep the default path unless all related configurations and helpers are updated consistently.

Stop existing development servers before running the E2E suite. Otherwise, Playwright may reuse an existing server connected to a different database.

### Test Fixtures and Data Isolation

The shared `tests/e2e/fixtures.js` file provides an automatic fixture that resets bookings before each test using that fixture.

Other test data must be managed explicitly by individual tests.

Tests that create or temporarily modify persistent data should restore the original state when necessary, preferably using a `finally` block.

Tests should not depend on the execution order of other tests.

### E2E Coverage

The E2E suite covers the main application workflows, including:

- User registration and authentication.
- Role-based access.
- Meal availability and reservations.
- Reservation modification and cancellation.
- Staff and table management.
- Meal slot management.
- Weekly schedule repetition.
- Menu management and public meal details.
- Hike registration.
- Active hike monitoring.
- Safe arrival confirmation.

## Code Coverage

Backend and frontend coverage reports are generated using Vitest and the V8 coverage provider.

Execute the following command separately in the `backend/` and `frontend/` directories:

```bash
npm test
```

Coverage measures:

- Statements.
- Branches.
- Functions.
- Lines.

Generated reports are stored in the corresponding `coverage/` directories.

### Coverage of a Specific Component

For example, from the `backend/` directory:

```bash
npx vitest run tests/unit/hikeController.test.js --coverage --coverage.include=src/controllers/hikeController.js
```

Code coverage is used to identify untested implementation paths.

High code coverage does not guarantee that all functional requirements or stakeholder expectations have been satisfied.

## Continuous Integration

Automated tests are executed through GitHub Actions on pushes and pull requests.

The workflow is defined in:

```text
.github/workflows/tests.yml
```

It contains three separate jobs:

| Job | Responsibility |
|---|---|
| `backend-tests` | Run backend unit and integration tests |
| `frontend-tests` | Run frontend tests |
| `e2e-tests` | Run Playwright end-to-end tests |

The CI environment uses Node.js 22 and runs on Ubuntu.

Mailpit is provided as a service container for E2E testing.

The workflow uploads the backend coverage report and the Playwright report directory when available.

## Testing Guidelines

- Base functional tests on approved user stories and clarifications.
- Verify both successful and unsuccessful scenarios.
- Use unit tests to isolate individual components.
- Use integration tests to verify interactions and database persistence.
- Use E2E tests to verify complete user workflows.
- Avoid unnecessary duplication between testing levels.
- Keep tests independent and reproducible.
- Use relative dates when testing time-dependent functionality.
- Verify that rejected operations do not modify persistent data.
- Restore temporary database changes after tests.
- Run regression tests before merging changes.

## Related Documentation

- [Project README](../README.md)
- [Backend Documentation](../backend/README.md)
- [Frontend Documentation](../frontend/README.md)
