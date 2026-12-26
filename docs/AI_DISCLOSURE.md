# AI Tool & Library Disclosure

In accordance with Vibeathon E2E 2026 event rules:

## Open-Source Libraries Used
- **Backend**: `express`, `cors`, `dotenv`, `better-sqlite3`, `bcryptjs`, `jsonwebtoken`
- **Frontend**: `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `recharts`, `lucide-react`

## In-App AI Feature Disclosure
- The **AI HR & Payroll Assistant** (`/api/ai/assistant`) supports live Gemini API integration when `GEMINI_API_KEY` is configured on the server.
- When no API key is configured, it runs a transparent **rule-based demo assistant** clearly labelled in the UI and API response (`Rule-Based Demo Assistant`) using live SQLite database metrics.
- No API keys or database credentials are ever exposed to frontend code.

## Development Assistance Disclosure
- AI coding assistance was used to accelerate scaffolding, UI layout, backend route boilerplate, documentation, and test generation for this 2.5-hour buildathon prototype.
- All code was verified via automated acceptance tests (`npm test`) and production frontend build (`npm run build`).
