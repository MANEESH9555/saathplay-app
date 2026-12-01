import { ImageResponse } from "next/og";

export const size = {
  width: 512,
  height: 512,
};
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #042f2e 0%, #0f172a 55%, #1e293b 100%)",
          borderRadius: "115px",
        }}
      >
        <svg width="460" height="330" viewBox="0 0 512 330">
          <defs>
            <linearGradient id="lRing" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fda4af" />
              <stop offset="100%" stopColor="#f43f5e" />
            </linearGradient>
            <linearGradient id="rRing" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#fb923c" />
            </linearGradient>
            <linearGradient id="rHeart" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ff1e42" />
              <stop offset="100%" stopColor="#b91c1c" />
            </linearGradient>
          </defs>

          <circle cx="206" cy="175" r="86" fill="none" stroke="url(#lRing)" strokeWidth="18" />
          <circle cx="306" cy="175" r="86" fill="none" stroke="url(#rRing)" strokeWidth="18" />

          <g transform="translate(274, 213) rotate(-16)">
            <path
              d="M0 22 C0 22 -20 8 -20 -5 C-20 -13 -14 -18 -7 -18 C-3 -18 0 -15 0 -12 C0 -15 3 -18 7 -18 C14 -18 20 -13 20 -5 C20 8 0 22 0 22 Z"
              fill="url(#rHeart)"
            />
            <g transform="translate(21, 12) rotate(26) scale(0.84)">
              <path
                d="M0 22 C0 22 -20 8 -20 -5 C-20 -13 -14 -18 -7 -18 C-3 -18 0 -15 0 -12 C0 -15 3 -18 7 -18 C14 -18 20 -13 20 -5 C20 8 0 22 0 22 Z"
                fill="url(#rHeart)"
                stroke="#0f172a"
                strokeWidth="2.5"
              />
            </g>
          </g>
        </svg>

        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            marginTop: "-10px",
          }}
        >
          <span
            style={{
              color: "#ffffff",
              fontFamily: "Georgia, serif",
              fontStyle: "italic",
              fontSize: "58px",
              fontWeight: 700,
              letterSpacing: "1px",
            }}
          >
            Saath
          </span>
          <span
            style={{
              color: "#2dd4bf",
              fontFamily: "sans-serif",
              fontSize: "54px",
              fontWeight: 900,
              letterSpacing: "2px",
              marginLeft: "4px",
            }}
          >
            Play
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}