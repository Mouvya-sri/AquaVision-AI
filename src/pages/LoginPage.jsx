import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import PasswordInput from "../components/PasswordInput.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { validateEmail } from "../lib/validation.js";

export default function LoginPage() {
  const { login, clearSessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const infoMessage = location.state?.message || "";
  const redirectPath = location.state?.from?.pathname || "/dashboard";

  function validateForm() {
    const errors = {};
    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;
    if (!password) errors.password = "Password is required.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    clearSessionExpired();

    if (!validateForm()) {
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setFormError(err.message || "Unable to log in. Please check your credentials.");
      if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      kicker="01 / ACCESS WORKSPACE"
      title="Welcome"
      accent="back."
      subtitle="Sign in with your AquaSentinel credentials to access your underwater intelligence workspace."
    >
      {infoMessage && (
        <div className="auth-alert auth-alert-success" role="status">
          {infoMessage}
        </div>
      )}
      {formError && (
        <div className="auth-alert auth-alert-error" role="alert">
          {formError}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label className="auth-label" htmlFor="login-email">
            Email address
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            className={`auth-input ${fieldErrors.email ? "has-error" : ""}`}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
            }}
            placeholder="you@domain.com"
            autoComplete="email"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
          />
          {fieldErrors.email && (
            <span className="field-error" id="login-email-error" role="alert">
              {fieldErrors.email}
            </span>
          )}
        </div>

        <PasswordInput
          id="login-password"
          name="password"
          label="Password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: "" }));
          }}
          placeholder="Enter your password"
          autoComplete="current-password"
          error={fieldErrors.password}
          disabled={submitting}
        />

        <div className="auth-row">
          <Link className="auth-inline-link" to="/forgot-password">
            Forgot password?
          </Link>
        </div>

        <button className="button auth-submit" type="submit" disabled={submitting}>
          {submitting ? "Signing in..." : "Log in to AquaSentinel"}
          <span aria-hidden="true" className="arrow-up-right">↗</span>
        </button>
      </form>

      <div className="auth-footer-note">
        New to AquaSentinel?{" "}
        <Link className="auth-inline-link" to="/signup">
          Create an account
        </Link>
      </div>
    </AuthLayout>
  );
}
