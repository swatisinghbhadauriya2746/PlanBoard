# PlanBoard deployment checklist

## Selected configuration
- One Render Node.js web service
- Node.js 22.16.0 (`.node-version`)
- Express serves the frontend, API, and Socket.IO on one origin
- SQLite remains the application's database
- Render persistent disk mounted at `/var/data`
- SQLite file: `/var/data/planboard.db`
- Avatar uploads: `/var/data/uploads/avatars`
- Stable generated `SESSION_SECRET`

## Important billing decision
This Blueprint uses Render's paid Starter web service and a 1 GB persistent disk. It is not a $0 deployment. Render Free web services cannot use persistent disks. Do not confirm Blueprint creation until you have reviewed current pricing and explicitly accepted the cost.

## Before deployment
- [ ] Push the complete project folder to GitHub.
- [ ] Check that no `.env` file or real secrets are committed.
- [ ] Create a Render Blueprint from `render.yaml`.
- [ ] Review the service plan and disk cost before confirming.
- [ ] Wait for deployment to finish.

## After deployment
- [ ] Open `/health` and confirm `status: ok`.
- [ ] Register a test account.
- [ ] Log out and log back in.
- [ ] Create a project and invite a second test account.
- [ ] Create, assign, move, and complete tasks.
- [ ] Add comments and verify live updates.
- [ ] Upload an avatar.
- [ ] Set up and test a regular off-site backup of `/var/data/planboard.db`.
- [ ] Restart/redeploy the service and confirm the account, project, task, comment, and avatar remain.

## Important limitations
- Free Render services cannot attach persistent disks.
- Free Render Postgres databases expire after 30 days.
- A permanent free Postgres option would require migrating the current backend away from its synchronous `node:sqlite` database layer. The Supabase SQL files included in this repository are not currently wired into the running app.
