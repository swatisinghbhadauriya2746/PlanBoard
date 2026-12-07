# PlanBoard — Collaborative Project Management Web Application

A responsive, real-time project management platform similar to Trello and Asana, built with **HTML5, CSS3, Vanilla JavaScript (ES6+)**, **Node.js, Express.js, Socket.IO**, and built-in **SQLite (`node:sqlite`)** persistence.

Everything runs directly in your browser against the local/hosted Express + Socket.IO server—no external authentication service or third-party dashboard setup is required.

---

## Quick Start (Browser-Ready Immediately)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser and click **Create Account** to register and start creating projects immediately.

---

## Key Features

- **In-Browser Authentication & Security**: Registration (unique username + email), login by email or username, logout, in-browser password verification & reset, profile editing, local avatar uploads, `scrypt` password hashing, and `HttpOnly` session cookies with CSRF protection.
- **Dashboard**: Real-time statistics from SQLite (My Projects, Assigned to Me, Tasks Due Soon, Completed, Pending), pending invitations, recent activity, and notifications.
- **Group Projects & RBAC**: Create/edit/archive/delete projects with `owner`, `admin`, and `member` roles.
- **Kanban Board**: Three columns (`To Do`, `In Progress`, `Done`) with Vanilla JS drag-and-drop, mobile quick-move controls, priority tags, filters, and sorting.
- **Task Details & Comments**: Edit task fields, reassign members, and collaborate in real time with XSS-safe comments.
- **Team Invitations & Notifications**: Search registered users by username/email, send/accept/reject project invitations, and receive real-time Socket.IO notifications.
- **Calendar & Deadlines**: Monthly task calendar with project, status, priority, and deadline filters.

---

## Deployment (Render with persistent SQLite)

This repository includes `render.yaml` for a one-service deployment. The Express server serves the HTML/CSS/Vanilla JavaScript frontend, REST API, and Socket.IO from the same public URL.

**Important cost and storage note:** this configuration intentionally uses a Render Starter web service and a 1 GB persistent disk. Render Free web services cannot attach persistent disks, so a free Render deployment cannot safely retain this app's SQLite database or avatar uploads across restarts/redeploys. The persistent disk is billed separately (Render currently lists persistent disks at $0.25/GB/month); the web-service compute plan is also paid. Review the current Render pricing before creating the service.

### Deploy using the Blueprint
1. Upload this project to a GitHub repository.
2. In Render, choose **New → Blueprint** and connect that repository.
3. Render reads `render.yaml`. Review the paid Starter plan and persistent disk before confirming creation.
4. The Blueprint generates a stable `SESSION_SECRET` automatically.
5. Wait for deployment, then open the generated `onrender.com` URL.
6. Test `/health`, registration, login, project creation, tasks, comments, avatars, and live notifications.

### Deployment paths
- SQLite database: `/var/data/planboard.db`
- Avatar uploads: `/var/data/uploads/avatars`
- Health check: `/health`

Both data paths are inside the attached persistent disk. Do not change them to paths outside `/var/data` if you want the data to persist. This configuration does not set up a separate off-site backup routine; export/backup the SQLite database regularly before making important changes.

### Free alternative
If you must spend **$0**, do not deploy this ZIP as-is expecting permanent data. Render Free web services use ephemeral filesystems, and Render's free Postgres expires after 30 days. A free hosted PostgreSQL provider such as Supabase can provide a longer-lived free database, but this app would first need a proper backend database migration from its current synchronous SQLite API to PostgreSQL. The included Supabase SQL files are not a drop-in replacement for the current SQLite database. Supabase Free projects can also pause after a week of low activity and do not include automatic database backups. See the official platform limits before relying on it.

### Local development
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

For local configuration, copy `.env.example` to `.env`. The app creates the SQLite schema automatically on startup.
