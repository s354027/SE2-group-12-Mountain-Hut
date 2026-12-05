
# Backend

This directory contains the server-side application, including APIs, authentication, business logic, and communication with the database.

## Backend Setup

The backend uses **Node.js, Express and JavaScript (ES Modules)**, with Sequelize ORM and SQLite for data persistence.

### Requirements

- Node.js (22+ recommended)
- npm
- Docker (for the local Mailpit email server)

### Installation

From the repository root:

```bash
cd backend
npm ci
```

Initialize the database:

```bash
npm run db:migrate
npm run db:seed
```

### Local Email Server

The application uses Mailpit to handle emails during local development, including booking confirmations and password recovery.

From the repository root:

```bash
docker compose up -d mailpit
```

Mailpit provides:

- SMTP server: `localhost:1025`
- Web interface: http://localhost:8025

### Run the Server

From the `backend/` directory:

**Development mode** (automatically restarts on changes):

```bash
npm run dev
```

**Standard mode:**

```bash
npm start
```

The server runs locally at `http://localhost:3000` by default.

### Verify the Server

Open http://localhost:3000/health in your browser.

Expected response:

```json
{
  "status": "ok"
}
```

### Linting

Run ESLint to check the code:

```bash
npm run lint
```

## Configuration

The backend supports the following environment variables:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Backend HTTP port |
| `HOST` | `127.0.0.1` | Server listening address |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | Allowed frontend origin (CORS) |
| `DB_PATH` | `backend/data/mountain-hut.sqlite` | SQLite database location |
| `SESSION_SECRET` | `dev-secret-change-me` | Session signing secret |
| `SERVE_FRONTEND` | Unset (disabled) | Serve the built frontend through Express when set to `true` |
| `SMTP_HOST` | `localhost` | SMTP server hostname |
| `SMTP_PORT` | `1025` | SMTP server port |
| `SMTP_FROM` | `noreply@mountainhut.it` | Email sender address |

The default session secret is intended for local development only and must not be used in production.

## Project Structure

- `src/app.js` — Express application and middleware configuration.
- `src/server.js` — HTTP server initialization.
- `src/routes/` — REST API endpoints.
- `src/controllers/` — HTTP request handlers.
- `src/services/` — Business logic.
- `src/models/` — Sequelize data models.
- `src/db/` — Database configuration and initialization.
- `src/middleware/` — Authentication and authorization middleware.
- `src/utils/` — Shared utility functions.
- `migrations/` — Versioned database schema changes.
- `scripts/` — Database migration, seed and testing utilities.
- `tests/unit/` — Backend unit tests.
- `tests/integration/` — Backend integration tests.
- `eslint.config.js` — ESLint configuration.

## API Overview

The backend exposes REST API endpoints grouped by functionality under the `/api` prefix.

| Route prefix | Description |
|---|---|
| `/api/auth` | User registration, authentication, session information and password management |
| `/api/admin` | Staff account creation |
| `/api/availability` | Public meal availability |
| `/api/bookings` | Reservation creation, modification and cancellation |
| `/api/hikers` | Hiker search and personal reservation management |
| `/api/hikes` | Hike registration, personal hike retrieval, active hike monitoring and safe arrival confirmation |
| `/api/slots` | Meal slot management, table configuration copying and weekly schedule repetition |
| `/api/tables` | Dining table management |
| `/api/menus` | Menu creation, retrieval, modification, deletion and access to previous menus |
| `/api/public` | Public access to meal schedules, menus and prices |

The server also provides a public `GET /health` endpoint to verify its availability.

### Authentication and Authorization

Authentication is based on cookie-based sessions managed by `express-session`.

The backend implements role-based access control for three user roles:

- `HIKER`
- `EMPLOYEE`
- `WARDEN`

Access permissions are defined individually for each endpoint.

The backend uses dedicated middleware to enforce:

- Authentication requirements (`requireAuth`).
- Role-based authorization (`requireRole`).
- Mandatory password changes on selected endpoints (`requirePasswordChanged`).
- Ownership checks when accessing personal hiker resources (`requireAuthorizedHiker`).

Additional ownership and business rule checks are performed within controllers and services.

Passwords are hashed using bcrypt before being stored in the database.

### Hiking Management

The hiking management API supports the complete hiking activity workflow.

| Method | Endpoint | Authorized roles |
|---|---|---|
| POST | `/api/hikes` | HIKER |
| GET | `/api/hikes/mine` | HIKER |
| GET | `/api/hikes/active` | EMPLOYEE, WARDEN |
| PATCH | `/api/hikes/:id/close` | HIKER |

Hikers can register planned excursions, retrieve their personal hikes and confirm their safe arrival.

Staff members can monitor ongoing hikes, including their destinations, routes, intermediate passage points and expected return times.

Hike registrations are validated to prevent invalid dates and overlapping ongoing hikes belonging to the same hiker.

## Database & Migrations

The backend uses **SQLite** with **Sequelize ORM** and **Umzug** for versioned database migrations.

The database is stored in `backend/data/mountain-hut.sqlite` by default. Its location can be overridden using the `DB_PATH` environment variable.

### Migration Commands

| Command | Description |
|---|---|
| `npm run db:migrate` | Apply all pending migrations |
| `npm run db:status` | Show applied and pending migrations |
| `npm run db:undo` | Revert the most recently applied migration |
| `npm run db:seed` | Initialize demo users, tables, slots, menus and hikes |

Migrations are tracked automatically in the `SequelizeMeta` table, preventing previously applied migrations from running again.

**Warning:** Rolling back a migration may permanently delete tables or data. Back up important data before using `db:undo`.

### Creating or Updating Migrations

Whenever the database schema changes:

1. Update the corresponding Sequelize model in `src/models/`.
2. Create a new numbered migration file inside `migrations/`.
3. Implement `up()` to apply the schema changes and `down()` to revert them.
4. Run `npm run db:migrate` to apply the migration.
5. Verify the database structure and run the tests.
6. Commit both the updated models and the new migration file.

Example migration:

```javascript
import { DataTypes } from 'sequelize';

export async function up({ context: queryInterface }) {
    await queryInterface.addColumn('bookings', 'notes', {
        type: DataTypes.TEXT,
        allowNull: true
    });
}

export async function down({ context: queryInterface }) {
    await queryInterface.removeColumn('bookings', 'notes');
}
```

**Important:** Never modify an already applied and shared migration. Create a new migration instead.

### Updating the Local Environment

After pulling changes from the repository:

```bash
npm ci
npm run db:migrate
npm run dev
```

Run the seed command when demo data is required:

```bash
npm run db:seed
```

The seed can be executed repeatedly, but it may reset demo account passwords and roles and update the dates and statuses of existing demo hikes.

### Demo Accounts

| Role | Email | Password |
|---|---|---|
| Hiker | hiker.demo@mountainhut.local | DemoHiker123 |
| Employee | employee.demo@mountainhut.local | DemoEmployee123 |
| Warden | warden.demo@mountainhut.local | DemoWarden123 |

These credentials are intended for local development and demonstration purposes only.

The SQLite database file is excluded from Git. Migration files must be committed so that every developer can reproduce the same database structure.

## Testing

The backend uses **Vitest** for unit and integration testing.

### Run All Backend Tests

```bash
npm test
```

This command also generates a code coverage report.

### Run Unit Tests

```bash
npx vitest run tests/unit
```

Unit tests verify individual components, including controllers, services, models and middleware.

### Run Integration Tests

```bash
npx vitest run tests/integration
```

Integration tests verify interactions between application components, including HTTP endpoints, authentication, business logic and database persistence.

### Run a Specific Test File

```bash
npx vitest run tests/integration/hike.api.test.js
```

For additional testing instructions, including end-to-end testing, see the [Testing Documentation](../tests/README.md).
