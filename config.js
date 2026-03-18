// NEPAS sync configuration
// This file is loaded before script.js.
// For GitHub Pages demos, use Firebase Realtime Database REST.

window.NEPAS_SYNC_CONFIG = {
  // Modes: "auto" | "local" | "firebase" | "http" | "off"
  // - auto: local /api/state off GitHub Pages, cloud config on GitHub Pages
  mode: "auto",

  // Local server mode (node server.js)
  localApiUrl: "/api/state",

  // Firebase REST mode (recommended for GitHub Pages demo)
  firebase: {
    databaseUrl: "https://nepas-system-default-rtdb.firebaseio.com",
    // Path inside the DB where NEPAS shared state is stored
    path: "nepas-demo/state",
    // Optional for protected DB rules (left empty for public/demo rules)
    authToken: ""
  },

  // Generic custom HTTP sync endpoint mode
  http: {
    readUrl: "",
    writeUrl: "",
    writeMethod: "POST",
    headers: {}
  },

  // Firebase Web App credentials (kept for reference/future SDK use).
  firebaseWeb: {
    apiKey: "AIzaSyCzn_3mBjTE53z4tlO9ARrwReRN1nOg7Gk",
    authDomain: "nepas-system.firebaseapp.com",
    projectId: "nepas-system",
    storageBucket: "nepas-system.firebasestorage.app",
    appId: "1:84550741793:web:3877cec58aa0f0a0a61860"
  }
};

// Optional 2FA email provider config.
// To enable email delivery of 4-digit login codes, set up EmailJS and fill these values.
window.NEPAS_2FA_EMAIL = {
  provider: "emailjs",
  serviceId: "service_12226m2",
  templateId: "template_6hj1d0y",
  publicKey: "6NhjiDOhd-AuKIqFW"
};

// Bunny Stream (Training Videos)
// WARNING: Do not commit secrets (API keys / token auth keys) to a public repo.
// For GitHub Pages demos, prefer adding videos by public embed IDs/URLs.
window.NEPAS_BUNNY_STREAM = {
  libraryId: "615135",
  cdnHost: "vz-874a0c95-ea9.b-cdn.net",
  apiKey: "bebb7ec3-caed-4b7b-8e57d4c02a24-6c98-4add",
  tokenAuthKey: "b0371d2e-af80-4289-90c9-170f5825cfc9"
};
