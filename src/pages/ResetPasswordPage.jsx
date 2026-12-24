import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import PasswordInput from "../components/PasswordInput.jsx";
import { apiRequest } from "../lib/api.js";
import {
  getPasswordChecks,
  validateConfirmPassword,
  validatePassword,
} from "../lib/validation.js";

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token") || "";

  const [checkingToken, setCheckingToken] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState("");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const passwordChecks = getPasswordChecks(password);

  useEffect(() => {
    let active = true;

    async function verifyToken() {
      if (!token) {
        if (active) {
          setTokenValid(false);
          setTokenError("Reset token is missing from this link.");
          setCheckingToken(false);
        }
        return;
      }

      try {
        await apiRequest(`/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`);
        if (active) {
          setTokenValid(true);
          setTokenError("");
        }
      } catch (err) {
        if (active) {
          setTokenValid(false);
          setTokenError(err.message || "This password reset link is invalid or has expired.");
        }
      } finally {
        if (active) setCheckingToken(false);
      }
    }

    verifyToken();
    return () => {
      active = false;
    };
  }, [token]);

  function validateForm() {
    const errors = {};
    const passErr = validatePassword(password);
    if (passErr) errors.password = passErr;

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
      const data = await apiRequest("/api/auth/reset-password", {
        method: "POST",
        body: { token, password, confirmPassword },
      });
      navigate("/login", {
        replace: true,
        state: { message: data.message },
      });
    } catch (err) {
      setFormError(err.message || "Failed to reset password.");
      if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      kicker="04 / CREDENTIAL UPDATE"
      title="Set new"
      accent="password."
      subtitle="Choose a new password for your AquaSentinel account."
    >
      {checkingToken ? (
        <div className="auth-status-box">Validating reset token...</div>
      ) : !tokenValid ? (
        <div className="auth-invalid-token">
          <div className="auth-alert auth-alert-error" role="alert">
            {tokenError}
          </div>
          <Link className="button auth-submit" to="/forgot-password">
            Request a new reset link
            <span aria-hidden="true" className="arrow-up-right">↗</span>
          </Link>
        </div>
      ) : (
        <>
          {formError && (
            <div className="auth-alert auth-alert-error" role="alert">
              {formError}
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <PasswordInput
              id="reset-password"
              name="password"
              label="New password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: "" }));
              }}
              placeholder="Create a new strong password"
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
              id="reset-confirm-password"
              name="confirmPassword"
              label="Confirm new password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((prev) => ({ ...prev, confirmPassword: "" }));
                }
              }}
              placeholder="Re-enter your new password"
              autoComplete="new-password"
              error={fieldErrors.confirmPassword}
              disabled={submitting}
            />

            <button className="button auth-submit" type="submit" disabled={submitting}>
              {submitting ? "Updating password..." : "Update password"}
              <span aria-hidden="true" className="arrow-up-right">↗</span>
            </button>
          </form>
        </>
      )}

      <div className="auth-footer-note">
        <Link className="auth-inline-link" to="/login">
          Return to log in
        </Link>
      </div>
    </AuthLayout>
  );
}
