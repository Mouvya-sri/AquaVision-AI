import React, { useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import { apiRequest } from "../lib/api.js";
import { validateEmail } from "../lib/validation.js";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setStatusMessage("");

    const validationError = validateEmail(email);
    if (validationError) {
      setEmailError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiRequest("/api/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setStatusMessage(data.message);
    } catch (err) {
      setFormError(err.message || "Unable to process password reset request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      kicker="03 / ACCOUNT RECOVERY"
      title="Reset your"
      accent="password."
      subtitle="Enter the email address associated with your AquaSentinel account to receive a single-use, time-limited reset link."
    >
      {statusMessage && (
        <div className="auth-alert auth-alert-success" role="status">
          {statusMessage}
        </div>
      )}
      {formError && (
        <div className="auth-alert auth-alert-error" role="alert">
          {formError}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label className="auth-label" htmlFor="forgot-email">
            Email address
          </label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            className={`auth-input ${emailError ? "has-error" : ""}`}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError("");
            }}
            placeholder="you@domain.com"
            autoComplete="email"
            disabled={submitting}
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? "forgot-email-error" : undefined}
          />
          {emailError && (
            <span className="field-error" id="forgot-email-error" role="alert">
              {emailError}
            </span>
          )}
        </div>

        <button className="button auth-submit" type="submit" disabled={submitting}>
          {submitting ? "Sending reset link..." : "Send reset instructions"}
          <span aria-hidden="true" className="arrow-up-right">↗</span>
        </button>
      </form>

      <div className="auth-footer-note">
        Remembered your password?{" "}
        <Link className="auth-inline-link" to="/login">
          Back to log in
        </Link>
      </div>
    </AuthLayout>
  );
}
