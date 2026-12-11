# Vinted Snap & List

A photo-based Vinted listing helper. The static page is served by Vercel, and
the `/api/analyze` serverless function sends uploaded photos to Google Gemini.
The app does not save uploaded photos.

## Deploy

1. Import this private GitHub repository into a Vercel project.
2. In Vercel project settings, add `GEMINI_API_KEY` as an environment variable.
   Create the key in Google AI Studio; do not put it in `index.html` or commit it.
3. Optionally set `GEMINI_BEST_MODEL` and `GEMINI_FAST_MODEL` to model IDs
   currently available to your Gemini API key. Defaults are
   `gemini-2.5-pro` and `gemini-2.5-flash`.
4. Deploy. Vercel provides an HTTPS URL; use the Vercel URL rather than opening
   the HTML directly so the `/api/analyze` function is available.

Vercel hosting may be free, but Gemini API usage can have separate quotas or
charges. Configure usage limits in Google AI Studio. Uploaded item photos are
sent to Google Gemini for analysis.

## Local checks

Requires Node.js 20 or newer.

```sh
npm test
```
