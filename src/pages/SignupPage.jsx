import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import PasswordInput from "../components/PasswordInput.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import {
  getPasswordChecks,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
} from "../lib/validation.js";

export default function SignupPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const passwordChecks = getPasswordChecks(password);

  function validateForm() {
    const errors = {};
    const nameErr = validateFullName(fullName);
    if (nameErr) errors.fullName = nameErr;

    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;

    const passwordErr = validatePassword(password);
    if (passwordErr) errors.password = passwordErr;

    const confirmErr = validateConfirmPassword(password, confirmPassword);
    if (confirmErr) errors.confirmPassword = confirmErr;

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    if (!validateForm()) {
      return;
    }

    setSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        confirmPassword,
      });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setFormError(err.message || "Could not create your account. Please try again.");
      if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...err.fieldErrors }));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      kicker="02 / CREATE ACCOUNT"
      title="Join"
      accent="AquaSentinel."
      subtitle="Set up your personal account to save analysis sessions and explore underwater visual enhancement."
    >
      {formError && (
        <div className="auth-alert auth-alert-error" role="alert">
          {formError}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-name">
            Full name
          </label>
          <input
            id="signup-name"
            name="fullName"
            type="text"
            className={`auth-input ${fieldErrors.fullName ? "has-error" : ""}`}
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (fieldErrors.fullName) setFieldErrors((prev) => ({ ...prev, fullName: "" }));
            }}
            placeholder="Dr. Elena Vance"
            autoComplete="name"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={fieldErrors.fullName ? "signup-name-error" : undefined}
          />
          {fieldErrors.fullName && (
            <span className="field-error" id="signup-name-error" role="alert">
              {fieldErrors.fullName}
            </span>
          )}
        </div>

        <div className="auth-field">
          <label className="auth-label" htmlFor="signup-email">
            Email address
          </label>
          <input
            id="signup-email"
            name="email"
            type="email"
            className={`auth-input ${fieldErrors.email ? "has-error" : ""}`}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
            }}
            placeholder="elena@aquasentinel.org"
            autoComplete="email"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "signup-email-error" : undefined}
          />
          {fieldErrors.email && (
            <span className="field-error" id="signup-email-error" role="alert">
              {fieldErrors.email}
            </span>
          )}
        </div>

        <PasswordInput
          id="signup-password"
          name="password"
          label="Password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: "" }));
          }}
          placeholder="Create a strong password"
          autoComplete="new-password"
          error={fieldErrors.password}
          disabled={submitting}
        />

        <ul className="password-rules" aria-label="Password requirements">
          {passwordChecks.map((rule) => (
            <li key={rule.id} className={rule.met ? "is-met" : ""}>
              <span>{rule.met ? "✓" : "•"}</span> {rule.label}
            </li>
          ))}
        </ul>

        <PasswordInput
          id="signup-confirm-password"
          name="confirmPassword"
          label="Confirm password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            if (fieldErrors.confirmPassword) {
              setFieldErrors((prev) => ({ ...prev, confirmPassword: "" }));
            }
          }}
          placeholder="Re-enter your password"
          autoComplete="new-password"
          error={fieldErrors.confirmPassword}
          disabled={submitting}
        />

        <button className="button auth-submit" type="submit" disabled={submitting}>
          {submitting ? "Creating account..." : "Create AquaSentinel account"}
          <span aria-hidden="true" className="arrow-up-right">↗</span>
        </button>
      </form>

      <div className="auth-footer-note">
        Already have an account?{" "}
        <Link className="auth-inline-link" to="/login">
          Log in
        </Link>
      </div>
    </AuthLayout>
  );
}
