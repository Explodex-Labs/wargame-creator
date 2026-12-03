# WargameForge

WargameForge is a React application built with Vite. It can be run locally or deployed to GitHub Pages.

## Run locally

**Prerequisite:** Node.js

1. Install dependencies with `npm ci`.
2. Optionally add `API_KEY=your-key` to `.env.local` to enable Gemini features. `GEMINI_API_KEY` is also accepted.
3. Start the development server with `npm run dev`.

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds the app and deploys it to GitHub Pages when changes are pushed to the repository's default branch. In the repository settings, open **Pages** and set the build and deployment source to **GitHub Actions**. To enable Gemini features on the deployed site, add a `GEMINI_API_KEY` repository Actions secret.

The app also works without an API key in offline mode. A key configured at build time is included in the public JavaScript bundle, so GitHub Pages cannot keep it secret. Only use a key restricted appropriately for public browser use.
