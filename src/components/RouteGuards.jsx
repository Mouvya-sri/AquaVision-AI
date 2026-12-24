import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

function SessionCheckScreen() {
  return (
    <div className="auth-loading" role="status" aria-live="polite">
      <div className="auth-loading-mark" />
      <span>VERIFYING AQUASENTINEL SESSION...</span>
    </div>
  );
}

export function ProtectedRoute({ children }) {
  const { isAuthenticated, loading, sessionExpired } = useAuth();
  const location = useLocation();

  if (loading) {
    return <SessionCheckScreen />;
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location,
          message: sessionExpired
            ? "Your session has expired or was signed out. Please log in again."
            : undefined,
        }}
      />
    );
  }

  return children;
}

export function PublicOnlyRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <SessionCheckScreen />;
  }

  if (isAuthenticated) {
    const destination = location.state?.from?.pathname || "/dashboard";
    return <Navigate to={destination} replace />;
  }

  return children;
}
