import { render, screen } from '@testing-library/react';
import { vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth/AuthContext.jsx';
import { AlertsProvider } from '../src/alerts/AlertsContext.jsx';

beforeEach(() => {
  // No session: /api/auth/me answers 401
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }),
  }));
});

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AlertsProvider>
          <App />
        </AlertsProvider>
      </AuthProvider>
    </MemoryRouter>,
  );

test('home page is shown', async () => {
  renderAt('/');
  expect(await screen.findByRole('heading', { name: 'A place to pause along the trail.' })).toBeInTheDocument();
});

test('a protected page redirects to login when not logged in', async () => {
  renderAt('/booking');
  expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument();
});

test.each([
  ['HIKER', '/staff/slots', 'Ready for your next stop at the hut?'],
  ['EMPLOYEE', '/admin/staff/new', 'Manage hut operations'],
  ['WARDEN', '/booking', 'Monitor hut operations'],
])(
  'redirects an unauthorized %s accessing %s',
  async (role, path, heading) => {
    const fetchMock = vi.fn((url) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            id: 1,
            role,
            mustChangePassword: false,
          }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => [],
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    renderAt(path);

    expect(await screen.findByRole('heading', {
      name: heading,
    })).toBeInTheDocument();

    const requestedPaths = fetchMock.mock.calls.map(([url]) => url);
    expect(requestedPaths).toContain('/api/auth/me');

    if (role === 'EMPLOYEE' || role === 'WARDEN') {
      expect(requestedPaths).toContain('/api/hike-alerts');
    } else {
      expect(requestedPaths).not.toContain('/api/hike-alerts');
    }
  },
);