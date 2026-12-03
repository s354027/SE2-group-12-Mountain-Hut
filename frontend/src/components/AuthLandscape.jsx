// Shared mountain-landscape photo for the auth pages (Login, Register) and,
// in spirit, the same treatment as the Search hero's inline photo — a real
// image instead of a drawn illustration. `caption` lets each page vary the
// small overlay text while reusing the same photo and layout.
export default function AuthLandscape({ caption }) {
  return (
    <div className="field-guide-landscape">
      <img
        src="/images/hero-alpine-hut.jpg"
        alt="A wooden mountain hut on a pier over an alpine lake, surrounded by snow-capped peaks"
        className="auth-landscape-photo"
      />
      <div className="landscape-caption">{caption}</div>
      <div className="landscape-index">
        46° 03' N
        <br />
        07° 45' E
      </div>
    </div>
  );
}
