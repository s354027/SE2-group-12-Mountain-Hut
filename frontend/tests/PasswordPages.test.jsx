import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.jsx';
import { AuthProvider } from '../src/auth/AuthContext.jsx';

// Routes fetch calls by "METHOD path" to the given { status, body }.
function mockApi(routes) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const key = `${options.method ?? 'GET'} ${url}`;
    const { status, body } = routes[key] ?? { status: 401, body: { error: 'Unauthorized' } };
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

const lastBody = (fetchMock, key) => {
  const call = fetchMock.mock.calls.findLast(([url, o]) => `${o?.method} ${url}` === key);
  return JSON.parse(call[1].body);
};

beforeEach(() => vi.unstubAllGlobals());

describe('forced password change', () => {
  test('a user with mustChangePassword is redirected to /change-password', async () => {
    mockApi({ 'GET /api/auth/me': { status: 200, body: { id: 7, role: 'HIKER', mustChangePassword: true } } });
    renderAt('/booking');
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/temporary password/i);
  });

  test('login page sends a user that must change the password to /change-password', async () => {
    mockApi({ 'GET /api/auth/me': { status: 200, body: { id: 7, role: 'HIKER', mustChangePassword: true } } });
    renderAt('/login');
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument();
  });

  test('change password validates the confirmation', async () => {
    const fetchMock = mockApi({ 'GET /api/auth/me': { status: 200, body: { id: 7, role: 'HIKER', mustChangePassword: true } } });
    renderAt('/change-password');
    fireEvent.change(await screen.findByLabelText('Temporary password'), { target: { value: 'oldpass' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/auth/change-password')).toBe(false);
  });

  test('successful change unlocks the protected pages', async () => {
    const fetchMock = mockApi({
      'GET /api/auth/me': { status: 200, body: { id: 7, role: 'HIKER', mustChangePassword: true } },
      'POST /api/auth/change-password': { status: 204 },
    });
    renderAt('/change-password');
    fireEvent.change(await screen.findByLabelText('Temporary password'), { target: { value: 'oldpass' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('heading', { name: 'Ready for your next stop at the hut?' })).toBeInTheDocument();
    expect(lastBody(fetchMock, 'POST /api/auth/change-password')).toEqual({ currentPassword: 'oldpass', newPassword: 'newpass1' });
  });

  test('wrong current password shows an error', async () => {
    mockApi({
      'GET /api/auth/me': { status: 200, body: { id: 7, role: 'HIKER', mustChangePassword: true } },
      'POST /api/auth/change-password': { status: 401, body: { error: 'Invalid credentials' } },
    });
    renderAt('/change-password');
    fireEvent.change(await screen.findByLabelText('Temporary password'), { target: { value: 'wrong1' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The current password is not correct');
  });
});

describe('forgot password', () => {
  test('login page links to forgot password', async () => {
    mockApi({});
    renderAt('/login');
    fireEvent.click(await screen.findByRole('link', { name: 'Forgot password?' }));
    expect(await screen.findByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
  });

  test('shows a generic message after submitting', async () => {
    const fetchMock = mockApi({ 'POST /api/auth/forgot-password': { status: 200, body: { message: 'ok' } } });
    renderAt('/forgot-password');
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'anna@x.it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If an account exists for anna@x.it');
    expect(lastBody(fetchMock, 'POST /api/auth/forgot-password')).toEqual({ email: 'anna@x.it' });
  });
});

describe('reset password', () => {
  test('without token shows an invalid link message', async () => {
    mockApi({});
    renderAt('/reset-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('This reset link is not valid');
  });

  test('with a valid token sets the new password', async () => {
    const fetchMock = mockApi({ 'POST /api/auth/reset-password': { status: 204 } });
    renderAt('/reset-password?token=abc123');
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Your password has been updated');
    expect(lastBody(fetchMock, 'POST /api/auth/reset-password')).toEqual({ token: 'abc123', newPassword: 'newpass1' });
  });

  test('the eye button shows and hides the password', async () => {
    mockApi({});
    renderAt('/reset-password?token=abc123');
    const input = await screen.findByLabelText('New password');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getAllByRole('button', { name: 'Show password' })[0]);
    expect(input).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  test('an expired or used link shows the backend error', async () => {
    mockApi({ 'POST /api/auth/reset-password': { status: 400, body: { error: 'Invalid or expired reset link' } } });
    renderAt('/reset-password?token=old');
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'newpass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired reset link');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Request a new link' })).toBeInTheDocument());
  });
});

// CHANGE PASSWORD - ADDITIONAL VALIDATION

describe('additional change password cases', () => {
  test.each([
    ['12345', 'Password must contain at least 6 characters'],
    ['oldpass', 'The new password must be different from the current one'],
  ])('rejects invalid new passwords (%s)', async (password, message) => {
    const fetchMock = mockApi({
      'GET /api/auth/me': {
        status: 200,
        body: {
          id: 7,
          role: 'HIKER',
          mustChangePassword: true,
        },
      },
    });

    renderAt('/change-password');

    fireEvent.change(
      await screen.findByLabelText('Temporary password'),
      { target: { value: 'oldpass' } },
    );

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: password },
    });

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: password },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Change password',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(message);

    expect(fetchMock.mock.calls.some(
      ([url]) => url === '/api/auth/change-password',
    )).toBe(false);

    expect(screen.getByRole('button', {
      name: 'Change password',
    })).toBeEnabled();
  });

  test('allows regular users to access the change password page', async () => {
    mockApi({
      'GET /api/auth/me': {
        status: 200,
        body: {
          id: 7,
          role: 'HIKER',
          mustChangePassword: false,
        },
      },
    });

    renderAt('/change-password');

    expect(await screen.findByLabelText('Current password'))
      .toBeInTheDocument();

    expect(screen.queryByLabelText('Temporary password'))
      .not.toBeInTheDocument();

    expect(screen.queryByText('Choose your own password'))
      .not.toBeInTheDocument();

    expect(screen.getByText(
      'Enter your current password, then choose a new one.',
    )).toBeInTheDocument();

    expect(screen.getByRole('link', {
      name: 'Back to home',
    })).toHaveAttribute('href', '/');
  });

  test('preserves backend errors other than unauthorized credentials', async () => {
    const fetchMock = mockApi({
      'GET /api/auth/me': {
        status: 200,
        body: {
          id: 7,
          role: 'HIKER',
          mustChangePassword: false,
        },
      },
      'POST /api/auth/change-password': {
        status: 500,
        body: { error: 'Password service unavailable' },
      },
    });

    renderAt('/change-password');

    fireEvent.change(
      await screen.findByLabelText('Current password'),
      { target: { value: 'oldpass' } },
    );

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Change password',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Password service unavailable');

    expect(screen.getByRole('button', {
      name: 'Change password',
    })).toBeEnabled();

    expect(screen.getByLabelText('Current password'))
      .toHaveValue('oldpass');

    expect(screen.getByLabelText('New password'))
      .toHaveValue('newpass1');

    expect(lastBody(fetchMock, 'POST /api/auth/change-password'))
      .toEqual({
        currentPassword: 'oldpass',
        newPassword: 'newpass1',
      });
  });

  test('disables password submission while the request is pending', async () => {
    let resolveRequest;

    const fetchMock = mockApi({
      'GET /api/auth/me': {
        status: 200,
        body: {
          id: 7,
          role: 'HIKER',
          mustChangePassword: true,
        },
      },
    });

    const defaultImplementation = fetchMock.getMockImplementation();

    fetchMock.mockImplementation((url, options) => {
      if (url === '/api/auth/change-password') {
        return new Promise(resolve => {
          resolveRequest = resolve;
        });
      }

      return defaultImplementation(url, options);
    });

    renderAt('/change-password');

    fireEvent.change(
      await screen.findByLabelText('Temporary password'),
      { target: { value: 'oldpass' } },
    );

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Change password',
    }));

    const savingButton = screen.getByRole('button', {
      name: 'Saving...',
    });

    expect(savingButton).toBeDisabled();

    fireEvent.click(savingButton);

    expect(fetchMock.mock.calls.filter(
      ([url]) => url === '/api/auth/change-password',
    )).toHaveLength(1);

    resolveRequest({
      ok: true,
      status: 204,
      json: async () => null,
    });

    expect(await screen.findByRole('heading', {
      name: 'Ready for your next stop at the hut?',
    })).toBeInTheDocument();
  });
});


// FORGOT PASSWORD - ERROR HANDLING AND RETRY

describe('additional forgot password cases', () => {
  test('allows submitting a different email after a successful request', async () => {
    const fetchMock = mockApi({
      'POST /api/auth/forgot-password': {
        status: 200,
        body: { message: 'ok' },
      },
    });

    renderAt('/forgot-password');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'anna@example.com' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Send reset link',
    }));

    expect(await screen.findByRole('status'))
      .toHaveTextContent('If an account exists for anna@example.com');

    expect(screen.queryByLabelText('Email'))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {
      name: 'Use a different email',
    }));

    const emailInput = screen.getByLabelText('Email');

    expect(emailInput).toBeInTheDocument();

    expect(screen.queryByRole('heading', {
      name: 'Check your inbox',
    })).not.toBeInTheDocument();

    fireEvent.change(emailInput, {
      target: { value: 'mario@example.com' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Send reset link',
    }));

    expect(await screen.findByRole('status'))
      .toHaveTextContent('If an account exists for mario@example.com');

    expect(lastBody(fetchMock, 'POST /api/auth/forgot-password'))
      .toEqual({ email: 'mario@example.com' });

    expect(fetchMock.mock.calls.filter(
      ([url]) => url === '/api/auth/forgot-password',
    )).toHaveLength(2);
  });

  test('displays backend errors and allows retrying', async () => {
    const fetchMock = mockApi({
      'POST /api/auth/forgot-password': {
        status: 500,
        body: { error: 'Email service unavailable' },
      },
    });

    renderAt('/forgot-password');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'anna@example.com' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Send reset link',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Email service unavailable');

    expect(screen.getByLabelText('Email'))
      .toHaveValue('anna@example.com');

    expect(screen.getByRole('button', {
      name: 'Send reset link',
    })).toBeEnabled();

    expect(screen.queryByRole('heading', {
      name: 'Check your inbox',
    })).not.toBeInTheDocument();

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: 'ok' }),
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Send reset link',
    }));

    expect(await screen.findByRole('status'))
      .toHaveTextContent('If an account exists for anna@example.com');

    expect(screen.queryByRole('alert'))
      .not.toBeInTheDocument();
  });

  test('prevents duplicate submissions while sending the reset link', async () => {
    let resolveRequest;

    const fetchMock = mockApi({});

    const defaultImplementation = fetchMock.getMockImplementation();

    fetchMock.mockImplementation((url, options) => {
      if (url === '/api/auth/forgot-password') {
        return new Promise(resolve => {
          resolveRequest = resolve;
        });
      }

      return defaultImplementation(url, options);
    });

    renderAt('/forgot-password');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'anna@example.com' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Send reset link',
    }));

    const sendingButton = screen.getByRole('button', {
      name: 'Sending...',
    });

    expect(sendingButton).toBeDisabled();

    fireEvent.click(sendingButton);

    expect(fetchMock.mock.calls.filter(
      ([url]) => url === '/api/auth/forgot-password',
    )).toHaveLength(1);

    resolveRequest({
      ok: true,
      status: 200,
      json: async () => ({ message: 'ok' }),
    });

    expect(await screen.findByRole('heading', {
      name: 'Check your inbox',
    })).toBeInTheDocument();
  });
});


// RESET PASSWORD - ADDITIONAL VALIDATION

describe('additional reset password cases', () => {
  test.each([
    [
      '12345',
      '12345',
      'Password must contain at least 6 characters',
    ],
    [
      'newpass1',
      'different',
      'Passwords do not match',
    ],
  ])(
    'rejects invalid passwords (%s, %s)',
    async (password, confirmation, message) => {
      const fetchMock = mockApi({});

      renderAt('/reset-password?token=abc123');

      fireEvent.change(
        await screen.findByLabelText('New password'),
        { target: { value: password } },
      );

      fireEvent.change(screen.getByLabelText('Confirm new password'), {
        target: { value: confirmation },
      });

      fireEvent.click(screen.getByRole('button', {
        name: 'Set new password',
      }));

      expect(await screen.findByRole('alert'))
        .toHaveTextContent(message);

      expect(fetchMock.mock.calls.some(
        ([url]) => url === '/api/auth/reset-password',
      )).toBe(false);

      expect(screen.queryByRole('link', {
        name: 'Request a new link',
      })).not.toBeInTheDocument();
    },
  );

  test.each([
    '/reset-password?token=',
    '/reset-password?token=%20%20%20',
  ])('rejects empty or whitespace-only tokens (%s)', async (path) => {
    const fetchMock = mockApi({});

    renderAt(path);

    expect(await screen.findByRole('heading', {
      name: 'Link not valid',
    })).toBeInTheDocument();

    expect(screen.getByRole('alert'))
      .toHaveTextContent('This reset link is not valid');

    expect(screen.queryByLabelText('New password'))
      .not.toBeInTheDocument();

    expect(screen.getByRole('link', {
      name: 'Request a new link',
    })).toHaveAttribute('href', '/forgot-password');

    expect(fetchMock.mock.calls.some(
      ([url]) => url === '/api/auth/reset-password',
    )).toBe(false);
  });

  test('trims the token and accepts a password with exactly six characters', async () => {
    const fetchMock = mockApi({
      'POST /api/auth/reset-password': {
        status: 204,
      },
    });

    renderAt('/reset-password?token=%20abc123%20');

    fireEvent.change(
      await screen.findByLabelText('New password'),
      { target: { value: 'abc123' } },
    );

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'abc123' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Set new password',
    }));

    expect(await screen.findByRole('heading', {
      name: 'Password updated',
    })).toBeInTheDocument();

    expect(lastBody(fetchMock, 'POST /api/auth/reset-password'))
      .toEqual({
        token: 'abc123',
        newPassword: 'abc123',
      });

    expect(screen.queryByLabelText('New password'))
      .not.toBeInTheDocument();

    expect(screen.queryByRole('link', {
      name: 'Back to login',
    })).not.toBeInTheDocument();

    expect(screen.getByRole('link', {
      name: 'Go to login',
    })).toHaveAttribute('href', '/login');
  });

  test('displays generic backend errors without suggesting a new link', async () => {
    const fetchMock = mockApi({
      'POST /api/auth/reset-password': {
        status: 500,
        body: { error: 'Password service unavailable' },
      },
    });

    renderAt('/reset-password?token=abc123');

    fireEvent.change(
      await screen.findByLabelText('New password'),
      { target: { value: 'newpass1' } },
    );

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Set new password',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Password service unavailable');

    expect(screen.queryByRole('link', {
      name: 'Request a new link',
    })).not.toBeInTheDocument();

    expect(screen.getByLabelText('New password'))
      .toHaveValue('newpass1');

    expect(screen.getByRole('button', {
      name: 'Set new password',
    })).toBeEnabled();

    // Retry after the backend becomes available.
    fetchMock.mockResolvedValue({
      ok: true,
      status: 204,
      json: async () => null,
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Set new password',
    }));

    expect(await screen.findByRole('heading', {
      name: 'Password updated',
    })).toBeInTheDocument();

    expect(screen.queryByRole('alert'))
      .not.toBeInTheDocument();
  });

  test('prevents duplicate reset requests while saving', async () => {
    let resolveRequest;

    const fetchMock = mockApi({});

    const defaultImplementation = fetchMock.getMockImplementation();

    fetchMock.mockImplementation((url, options) => {
      if (url === '/api/auth/reset-password') {
        return new Promise(resolve => {
          resolveRequest = resolve;
        });
      }

      return defaultImplementation(url, options);
    });

    renderAt('/reset-password?token=abc123');

    fireEvent.change(
      await screen.findByLabelText('New password'),
      { target: { value: 'newpass1' } },
    );

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'newpass1' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Set new password',
    }));

    const savingButton = screen.getByRole('button', {
      name: 'Saving...',
    });

    expect(savingButton).toBeDisabled();

    fireEvent.click(savingButton);

    expect(fetchMock.mock.calls.filter(
      ([url]) => url === '/api/auth/reset-password',
    )).toHaveLength(1);

    resolveRequest({
      ok: true,
      status: 204,
      json: async () => null,
    });

    expect(await screen.findByRole('heading', {
      name: 'Password updated',
    })).toBeInTheDocument();
  });
});

// UNKNOWN APPLICATION ROUTES

describe('not found page', () => {
  test('renders the not found page for an unknown route', async () => {
    mockApi({});

    renderAt('/non-existing-page');

    expect(await screen.findByRole('heading', {
      name: 'Page not found',
    })).toBeInTheDocument();

    expect(screen.getByRole('link', {
      name: 'Back to home',
    })).toHaveAttribute('href', '/');

    fireEvent.click(screen.getByRole('link', {
      name: 'Back to home',
    }));

    expect(await screen.findByRole('heading', {
      name: 'Welcome to the Mountain Hut',
      level: 1,
    })).toBeInTheDocument();

    expect(screen.queryByRole('heading', {
      name: 'Page not found',
    })).not.toBeInTheDocument();
  });
});