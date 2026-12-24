import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { ArrowUpRight } from "../components/LandingShell.jsx";

const features = [
  {
    number: "01",
    icon: "✧",
    title: "Restore image clarity",
    description:
      "Bring out details hidden by underwater haze and low visibility with an enhancement-focused workflow.",
  },
  {
    number: "02",
    icon: "◉",
    title: "Recover natural colors",
    description:
      "Make underwater scenes easier to interpret with improved color balance and visual consistency.",
  },
  {
    number: "03",
    icon: "⌖",
    title: "Explore with detection",
    description:
      "Move from image enhancement to object detection in one focused underwater intelligence workspace.",
  },
];

const steps = [
  ["01", "Upload", "Choose an underwater image or video from your device."],
  ["02", "Enhance", "Run it through the AquaSentinel analysis workflow."],
  ["03", "Review", "Inspect the result and keep track of your analysis history."],
];

function OceanVisual() {
  const [position, setPosition] = useState(52);

  return (
    <div className="visual-frame" aria-label="Illustrative underwater before and after comparison">
      <div className="visual-topline">
        <span><i className="live-dot" /> IMAGE ENHANCEMENT PREVIEW</span>
        <span className="visual-tag">AQUASENTINEL / 01</span>
      </div>
      <div className="comparison">
        <div className="reef-scene reef-after">
          <div className="sun-rays" />
          <div className="fish fish-one" />
          <div className="fish fish-two" />
          <div className="coral coral-one" />
          <div className="coral coral-two" />
          <div className="sea-floor" />
          <span className="compare-label">ENHANCED</span>
        </div>
        <div className="reef-scene reef-before" style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}>
          <div className="haze" />
          <div className="sun-rays" />
          <div className="fish fish-one" />
          <div className="fish fish-two" />
          <div className="coral coral-one" />
          <div className="coral coral-two" />
          <div className="sea-floor" />
          <span className="compare-label">ORIGINAL</span>
        </div>
        <div className="compare-line" style={{ left: `${position}%` }}>
          <span>↔</span>
        </div>
      </div>
      <div className="compare-control">
        <span>ORIGINAL</span>
        <input
          aria-label="Move image comparison slider"
          type="range"
          min="15"
          max="85"
          value={position}
          onChange={(event) => setPosition(Number(event.target.value))}
        />
        <span>ENHANCED</span>
      </div>
      <div className="visual-caption">
        <span>Clarity starts beneath the surface.</span>
        <span className="caption-coordinates">08° 32′ N&nbsp; / &nbsp;72° 41′ E</span>
      </div>
    </div>
  );
}

function Hero() {
  const { isAuthenticated } = useAuth();

  return (
    <section className="hero section-wrap" id="home">
      <div className="hero-copy">
        <div className="eyebrow"><span /> SEE THE OCEAN DIFFERENTLY</div>
        <h1>Bring the<br /><em>underwater</em><br />world into focus.</h1>
        <p className="hero-description">
          Meet AquaSentinel — an underwater image intelligence platform
          designed to make unclear underwater visuals easier to see, study
          and understand.
        </p>
        <div className="hero-actions">
          <Link className="button" to={isAuthenticated ? "/dashboard" : "/login"}>
            Start exploring <ArrowUpRight />
          </Link>
          <a className="text-link" href="#how-it-works">Discover how it works <span>↓</span></a>
        </div>
        <div className="hero-note">
          <span className="note-line" />
          <span>FROM THE DEEP, WITH CLARITY.</span>
        </div>
      </div>
      <div className="hero-art">
        <div className="art-orbit orbit-one" />
        <div className="art-orbit orbit-two" />
        <div className="art-glow" />
        <div className="art-label label-top">UNDERWATER / VISUAL SYSTEM</div>
        <OceanVisual />
        <div className="art-index">01 <span>—</span> 03</div>
      </div>
      <a className="scroll-cue" href="#about"><span /> SCROLL TO EXPLORE</a>
    </section>
  );
}

function About() {
  return (
    <section className="about-section section-wrap" id="about">
      <div className="section-kicker">01 / THE MISSION</div>
      <div className="about-content">
        <h2>There’s more to<br />the ocean than<br /><em>what we can see.</em></h2>
        <div className="about-text">
          <p>
            Underwater images can lose detail, contrast and color as light
            travels through water. AquaSentinel is built to help bring those
            visuals into clearer view.
          </p>
          <p>
            Whether you are reviewing marine footage, exploring underwater
            scenes or studying visual data, our workspace brings key tools
            together in one place.
          </p>
          <a className="underlined-link" href="#features">Explore the platform <ArrowUpRight /></a>
        </div>
      </div>
      <div className="mission-strip">
        <span>01 — CLARITY</span><span>02 — INSIGHT</span><span>03 — DISCOVERY</span>
        <span className="strip-symbol">✳</span>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className="features-section" id="features">
      <div className="section-wrap">
        <div className="features-heading">
          <div>
            <div className="section-kicker">02 / WHAT YOU CAN DO</div>
            <h2>Tools for a clearer<br /><em>point of view.</em></h2>
          </div>
          <p>A focused workspace for exploring underwater visuals — from the first upload to the final review.</p>
        </div>
        <div className="feature-grid">
          {features.map((feature) => (
            <article className="feature-card" key={feature.number}>
              <div className="feature-card-top"><span>{feature.number}</span><span className="feature-icon">{feature.icon}</span></div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
              <span className="feature-rule" />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="steps-section section-wrap" id="how-it-works">
      <div className="section-kicker">03 / THE PROCESS</div>
      <div className="steps-heading">
        <h2>From upload<br />to <em>understanding.</em></h2>
        <p>Three simple steps to get started with your underwater visual analysis.</p>
      </div>
      <div className="steps-grid">
        {steps.map(([number, title, description]) => (
          <article className="step" key={number}>
            <span className="step-number">{number}</span>
            <span className="step-connector" />
            <h3>{title}</h3>
            <p>{description}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function FinalCta() {
  const { isAuthenticated } = useAuth();

  return (
    <section className="cta-section section-wrap">
      <div className="cta-orb" />
      <div className="section-kicker">YOUR NEXT DISCOVERY STARTS HERE</div>
      <h2>Look closer.<br /><em>See further.</em></h2>
      <p>Step into a clearer view of the underwater world.</p>
      <Link className="button button-light" to={isAuthenticated ? "/dashboard" : "/login"}>
        Enter AquaSentinel <ArrowUpRight />
      </Link>
      <span className="cta-watermark">AS / 2026</span>
    </section>
  );
}

export default function LandingPage() {
  return (
    <main>
      <Hero />
      <About />
      <Features />
      <HowItWorks />
      <FinalCta />
    </main>
  );
}
