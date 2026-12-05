
# Frontend (React + Vite)

The frontend provides the user interface of the Mountain Hut Management System, supporting visitors, hikers, employees and wardens.

## Technologies

- React
- Vite
- React Router
- Bootstrap and Bootstrap Icons
- Motion
- Vitest and React Testing Library

## Setup and Run

From the repository root:

```bash
cd frontend
npm ci
npm run dev
```

The development server is available at http://localhost:5173.

The backend must be running to access application data and authentication functionalities.

By default, Vite forwards requests under `/api` to the backend at http://localhost:3000.

The backend URL can be overridden using the `BACKEND_URL` environment variable.

## Available Commands

| Command | Description |
|---|---|
| `npm ci` | Install dependencies from the lockfile |
| `npm run dev` | Start the development server |
| `npm run build` | Generate the production build in `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run frontend tests and generate a coverage report |

## Project Structure

```text
src/
  main.jsx              Application entry point
  App.jsx               Application routes
  api/
    client.js           Centralized backend API client
  auth/
    AuthContext.jsx     Authentication and session management
  components/           Reusable UI components
    menu/               Menu editing and rendering components
  pages/                Public and authenticated pages
    hiker/              Hiker-specific pages
    staff/              Staff-specific pages and components
  motionPresets.js      Shared animation presets

tests/                  Frontend tests
  setup.js              Test environment configuration

vite.config.js          Vite and Vitest configuration
```

## Application Routes

### Public Pages

| Route | Component | Description |
|---|---|---|
| `/` | Home.jsx | Application homepage |
| `/login` | Login.jsx | User authentication |
| `/register` | Register.jsx | Hiker registration |
| `/search` | Search.jsx | Meal availability search |
| `/meals` | Meals.jsx | Public meal schedules and menus |
| `/forgot-password` | ForgotPassword.jsx | Password recovery request |
| `/reset-password` | ResetPassword.jsx | Password reset |

### Authenticated Pages

| Route | Component | Access |
|---|---|---|
| `/change-password` | ChangePassword.jsx | All authenticated users |

### Hiker Pages

| Route | Component | Description |
|---|---|---|
| `/booking` | Booking.jsx | Create a reservation |
| `/bookings` | hiker/BookingsPage.jsx | View and manage personal reservations |
| `/hikes` | hiker/MyHikes.jsx | View personal hikes and confirm safe arrival |
| `/hikes/new` | hiker/RegisterHike.jsx | Register a planned hike |

### Staff Pages

The following routes are accessible to users with the `EMPLOYEE` or `WARDEN` role.

| Route | Component | Description |
|---|---|---|
| `/staff/slots` | StaffSlots.jsx | Meal slots, dining tables and weekly schedule management |
| `/staff/menus` | StaffMenus.jsx | Menu creation and management |
| `/staff/bookings/new` | StaffBooking.jsx | Create reservations on behalf of hikers |
| `/staff/hikes/active` | staff/ActiveHikes.jsx | Monitor active hikes and expected return times |

### Warden Pages

| Route | Component | Description |
|---|---|---|
| `/admin/staff/new` | StaffRegister.jsx | Register staff accounts |

Unknown routes display the `NotFound.jsx` page.

## Authentication and Route Protection

Authentication state is managed centrally by `AuthContext.jsx`.

The `useAuth()` hook provides access to:

- `user`
- `loading`
- `login()`
- `logout()`
- `register()`
- `registerStaff()`
- `changePassword()`

The application uses cookie-based sessions managed by the backend.

The supported roles are:

- `HIKER`
- `EMPLOYEE`
- `WARDEN`

Unauthenticated users are represented by `user === null`.

The `ProtectedRoute` component:

- Redirects unauthenticated users to `/login`.
- Redirects users with insufficient permissions to the homepage.
- Redirects users who must change their password to `/change-password`.

Frontend route protection complements, but does not replace, backend authorization.

## Backend Communication

All backend requests must go through `src/api/client.js`.

The API client exposes the following methods:

```javascript
api.get(path);
api.post(path, body);
api.put(path, body);
api.patch(path, body);
api.del(path);
```

The `/api` prefix is added automatically.

Example:

```javascript
import { api } from "../api/client.js";

const hikes = await api.get("/hikes/mine");
```

The API client automatically includes session cookies and handles JSON responses.

Failed requests throw an `Error` containing the error message, HTTP status and an optional application error code.

Components should not call `fetch()` directly.

## Development Guidelines

- Use the centralized API client for backend communication.
- Use `useAuth()` to access authentication state.
- Keep role identifiers uppercase.
- Place reusable UI components in `src/components/`.
- Place new pages in the appropriate directory under `src/pages/`.
- Register new routes in `App.jsx`.
- Update navigation links in `Layout.jsx` when necessary.
- Protect authenticated routes using `ProtectedRoute`.
- Add or update tests when introducing new functionality.

## Testing

Frontend tests use Vitest, React Testing Library and jsdom.

Run the complete frontend test suite:

```bash
npm test
```

Run a specific test file:

```bash
npx vitest run tests/ActiveHikes.test.jsx
```

Test environment configuration is defined in `vite.config.js` and `tests/setup.js`.

For backend integration tests and end-to-end testing instructions, see the [Testing Documentation](../tests/README.md).
