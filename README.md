# SmartWaste — Intelligent Smart City Waste Management System

Full-stack municipal sanitation ecosystem connecting **Citizens**, **Sanitation Workers**, **Smart IoT Bins**, **Collection Vehicles**, and **Municipal Authorities**.

## Architecture
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts, Leaflet + OpenStreetMap
- **Backend**: Node.js, Express, TypeScript, WebSocket (`/ws`), Helmet, Rate Limiting, Multer uploads
- **Database**: Embedded SQLite (`node:sqlite` -> `smartwaste.db`) for instant zero-config execution, paired with full 30-table PostgreSQL / Supabase migrations + RLS policies in `database/migrations/001_initial_schema.sql` & `database/seed.sql`
- **AI**: Server-side `@google/genai` (`gemini-4-hydrogen`) for waste photo classification and multilingual (English, Kannada, Hindi) grounded assistant with explicit manual fallbacks when `GEMINI_API_KEY` is unconfigured

## Demo Accounts (Password: `SmartWaste@2026`)
- **Citizen**: `ananya.rao@smartwaste.city` (Ward 80 Indiranagar, 100 Feet Road)
- **Sanitation Worker**: `ramesh.k@smartwaste.city` (Assigned Vehicle `SW-EV-01`)
- **Municipal Supervisor**: `suresh.m@smartwaste.city`
- **Municipal Administrator**: `admin@smartwaste.city`

## Local Development & Testing
```bash
npm install
npm run test          # Pure domain logic unit tests
NODE_ENV=test npx tsx --test server/api.test.ts  # Backend API integration tests
npm run lint          # TypeScript type-check
npm run build         # Production Vite bundle
npm run dev           # Starts Express + WebSocket + Vite on port 3000
```
