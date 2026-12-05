const assets = import.meta.glob("../assets/textures/skins/*.webp", {
  eager: true,
  import: "default",
  query: "?url"
});

export const skinArtwork = Object.fromEntries(Object.entries(assets).map(([path, url]) => [
  path.split("/").pop().slice(0, -".webp".length),
  url
]));
