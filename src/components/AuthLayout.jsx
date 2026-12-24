import React from "react";

export default function AuthLayout({ kicker, title, accent, subtitle, children }) {
  return (
    <main className="auth-page">
      <div className="auth-glow auth-glow-left" aria-hidden="true" />
      <div className="auth-glow auth-glow-right" aria-hidden="true" />
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="section-kicker">{kicker}</div>
        <h1 className="auth-title" id="auth-heading">
          {title} {accent && <em>{accent}</em>}
        </h1>
        {subtitle && <p className="auth-subtitle">{subtitle}</p>}
        {children}
      </section>
    </main>
  );
}
