import React, { useState } from "react";

/**
 * Interactive original vs. enhanced image viewer supporting both side-by-side comparison and split slider.
 */
export default function RealCompareViewer({ originalUrl, enhancedUrl, name }) {
  const [position, setPosition] = useState(50);
  const [viewMode, setViewMode] = useState("both");

  if (!enhancedUrl) {
    return (
      <div className="real-compare-wrap">
        <div className="real-compare-stage">
          <div className="real-compare-layer">
            <img src={originalUrl} alt={name || "Uploaded underwater image"} />
          </div>
          <span className="real-compare-badge left">ORIGINAL</span>
        </div>
      </div>
    );
  }

  const showSideBySide = viewMode === "both" || viewMode === "sideBySide";
  const showSlider = viewMode === "both" || viewMode === "slider";

  return (
    <div className="real-compare-wrap">
      <div className="real-compare-toolbar" role="group" aria-label="Comparison view mode">
        <span className="real-compare-toolbar-label">Comparison view</span>
        <div className="real-compare-mode-group">
          <button
            type="button"
            className={`real-compare-mode-btn ${viewMode === "both" ? "active" : ""}`}
            onClick={() => setViewMode("both")}
          >
            Side-by-side + Slider
          </button>
          <button
            type="button"
            className={`real-compare-mode-btn ${viewMode === "sideBySide" ? "active" : ""}`}
            onClick={() => setViewMode("sideBySide")}
          >
            Side-by-side
          </button>
          <button
            type="button"
            className={`real-compare-mode-btn ${viewMode === "slider" ? "active" : ""}`}
            onClick={() => setViewMode("slider")}
          >
            Slider only
          </button>
        </div>
      </div>

      {showSideBySide && (
        <div className="real-compare-side-by-side">
          <figure className="real-compare-card">
            <img src={originalUrl} alt={`Original ${name || "underwater image"}`} />
            <figcaption className="real-compare-badge left">ORIGINAL</figcaption>
          </figure>
          <figure className="real-compare-card">
            <img src={enhancedUrl} alt={`Enhanced ${name || "underwater image"}`} />
            <figcaption className="real-compare-badge right">ENHANCED</figcaption>
          </figure>
        </div>
      )}

      {showSlider && (
        <div className="real-compare-slider-block">
          <div className="real-compare-stage">
            <div className="real-compare-layer">
              <img src={enhancedUrl} alt={`Enhanced ${name || "underwater image"}`} />
              <span className="real-compare-badge right">ENHANCED</span>
            </div>
            <div
              className="real-compare-layer"
              style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
            >
              <img src={originalUrl} alt={`Original ${name || "underwater image"}`} />
              <span className="real-compare-badge left">ORIGINAL</span>
            </div>
            <div className="real-compare-divider" style={{ left: `${position}%` }}>
              <span>↔</span>
            </div>
          </div>
          <div className="real-compare-slider">
            <span>ORIGINAL</span>
            <input
              type="range"
              min="5"
              max="95"
              value={position}
              onChange={(e) => setPosition(Number(e.target.value))}
              aria-label="Slide to compare original and enhanced image"
            />
            <span>ENHANCED</span>
          </div>
        </div>
      )}
    </div>
  );
}
