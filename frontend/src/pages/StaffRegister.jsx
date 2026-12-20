import { useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import AuthLandscape from '../components/AuthLandscape.jsx';
import PasswordInput from '../components/PasswordInput.jsx';

export default function StaffRegister() {
  const { registerStaff } = useAuth();

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
    role: 'EMPLOYEE'
  });

  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setSubmitting(true);

    try {
      const createdUser = await registerStaff(formData);
      setSuccess(`Staff user ${createdUser.firstName} ${createdUser.lastName} (${createdUser.role}) created successfully!`);
      setFormData({
        firstName: '',
        lastName: '',
        email: '',
        password: '',
        confirmPassword: '',
        phone: '',
        role: 'EMPLOYEE'
      });
    } catch (err) {
      setError(err.message || 'Error creating staff');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="field-guide-search auth-page auth-page--medium">
      <section className="field-guide-hero">
        <section className="auth-card">
          <h1>Add Staff Member</h1>
          <form onSubmit={handleSubmit}>
            <div className="field-row">
              <div className="field">
                <label htmlFor="firstName">Name *</label>
                <input
                  id="firstName"
                  name="firstName"
                  type="text"
                  value={formData.firstName}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="lastName">Last name *</label>
                <input
                  id="lastName"
                  name="lastName"
                  type="text"
                  value={formData.lastName}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="email">Email *</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  value={formData.email}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="phone">Phone number</label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleChange}
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="password">Password *</label>
                <PasswordInput
                  id="password"
                  name="password"
                  minLength={6}
                  value={formData.password}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="confirmPassword">Confirm Password *</label>
                <PasswordInput
                  id="confirmPassword"
                  name="confirmPassword"
                  minLength={6}
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="role">Role *</label>
              <select
                id="role"
                name="role"
                value={formData.role}
                onChange={handleChange}
              >
                <option value="EMPLOYEE">Employee</option>
                <option value="WARDEN">Warden</option>
              </select>
            </div>

            {error && <p role="alert" className="form-error">{error}</p>}
            {success && <p className="form-success">{success}</p>}

            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Creation in progress...' : 'Create Staff User'}
            </button>
          </form>
        </section>

        <AuthLandscape caption="New staff · ALPINE refuge" />
      </section>
    </div>
  );
}