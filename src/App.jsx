import React, { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ProtectedRoute, PublicOnlyRoute } from "./components/RouteGuards.jsx";
import { PublicLayout } from "./components/LandingShell.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import ResetPasswordPage from "./pages/ResetPasswordPage.jsx";
import WorkspacePage from "./pages/WorkspacePage.jsx";

function HashScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (pathname.startsWith("/dashboard")) {
      window.scrollTo(0, 0);
      return;
    }

    if (pathname !== "/") {
      window.scrollTo(0, 0);
      return;
    }

    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: "smooth" });
        return;
      }
    }

    window.scrollTo(0, 0);
  }, [pathname, hash]);

  return null;
}

export default function App() {
  return (
    <>
      <HashScrollManager />
      <Routes>
        <Route
          path="/"
          element={
            <PublicLayout>
              <LandingPage />
            </PublicLayout>
          }
        />
        <Route
          path="/login"
          element={
            <PublicLayout>
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            </PublicLayout>
          }
        />
        <Route
          path="/signup"
          element={
            <PublicLayout>
              <PublicOnlyRoute>
                <SignupPage />
              </PublicOnlyRoute>
            </PublicLayout>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <PublicLayout>
              <PublicOnlyRoute>
                <ForgotPasswordPage />
              </PublicOnlyRoute>
            </PublicLayout>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicLayout>
              <ResetPasswordPage />
            </PublicLayout>
          }
        />
        <Route
          path="/dashboard/*"
          element={
            <ProtectedRoute>
              <WorkspacePage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
