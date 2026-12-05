// The backdrop photo behind a .photo-hero section (see styles.css). Always
// decorative (the heading/copy carries the meaning), so it has no alt text.
export default function PhotoHeroBackdrop({ src }) {
  return (
    <img
      className="photo-hero-backdrop"
      src={src}
      alt=""
      aria-hidden="true"
      loading="eager"
    />
  );
}
