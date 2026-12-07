# PlanBoard Backend (Express.js + Socket.IO + SQLite)

Standalone backend service using Node's built-in `node:sqlite` database (`backend/data/planboard.db`), `crypto.scrypt` password hashing, `HttpOnly` cookie sessions, and Socket.IO real-time rooms.

## Scripts

- `npm install` — Install backend dependencies
- `npm run dev` — Start development server with `--watch`
- `npm start` — Start production server bound to `0.0.0.0:$PORT`
