import type { MetadataRoute } from "next";

// Lets students "Add to Home Screen" and open BoardPrep full screen, like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BoardPrep",
    short_name: "BoardPrep",
    description: "Board exam practice for Class 10 and 12",
    start_url: "/",
    display: "standalone",
    background_color: "#0d0c0b",
    theme_color: "#0d0c0b",
    icons: [
      { src: "/app-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
