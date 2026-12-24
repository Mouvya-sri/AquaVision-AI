import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export function ArrowUpRight() {
  return <span aria-hidden="true" className="arrow-up-right">↗</span>;
}

export function Brand() {
  return (
    <Link className="brand" to="/#home" aria-label="AquaSentinel home">
      <span className="brand-mark"><span /><span /><span /></span>
      <span className="brand-name">Aqua<span>Sentinel</span><small>UNDERWATER INTELLIGENCE</small></span>
    </Link>
  );
}

export function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, loading, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const closeMenu = () => setMenuOpen(false);

  async function handleLogout() {
    closeMenu();
    await logout();
    navigate("/", { replace: true });
  }

  return (
    <header className="site-header">
      <nav className="nav-shell">
        <Brand />
        <button
          className="menu-toggle"
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <span /><span />
        </button>
        <div className={`nav-links ${menuOpen ? "is-open" : ""}`}>
          <Link to="/#home" onClick={closeMenu}>Home</Link>
          <Link to="/#about" onClick={closeMenu}>About</Link>
          <Link to="/#features" onClick={closeMenu}>Features</Link>
          <Link to="/#how-it-works" onClick={closeMenu}>How it works</Link>

          {!loading && isAuthenticated ? (
            <>
              <Link className="nav-user-pill" to="/dashboard" onClick={closeMenu} title={user?.email}>
                <i className="live-dot" />
                <span>{user?.fullName}</span>
              </Link>
              <button
                type="button"
                className="button button-small nav-logout-btn"
                onClick={handleLogout}
              >
                Log out
              </button>
            </>
          ) : !loading ? (
            <>
              <Link className="nav-login" to="/login" onClick={closeMenu}>Log in</Link>
              <Link className="button button-small" to="/signup" onClick={closeMenu}>
                Sign up <ArrowUpRight />
              </Link>
            </>
          ) : null}
        </div>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer section-wrap">
      <Brand />
      <span className="footer-copy">UNDERWATER INTELLIGENCE, WITH CLARITY.</span>
      <a
        href="#home"
        className="back-top"
        onClick={(event) => {
          event.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        BACK TO TOP ↑
      </a>
      <span className="copyright">© {new Date().getFullYear()} AquaSentinel. All rights reserved.</span>
    </footer>
  );
}

export function PublicLayout({ children }) {
  return (
    <div className="aquasentinel-site">
      <Navbar />
      {children}
      <Footer />
    </div>
  );
}
