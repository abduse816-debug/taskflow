# TaskFlow

A task tracker with a public read-only preview and private email/password accounts. Each account can manage only its own tasks.

## First-time setup

1. In MySQL Workbench, connect to your local MySQL Server.
2. Open `database/schema.sql` and run it to create the database, tables, and starter projects.
3. Copy `.env.example` to `.env`. Fill in your MySQL password. Generate a session secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` and put the result in `SESSION_SECRET`. Keep `.env` private.
4. In the VS Code terminal, run `npm install`, then `npm.cmd run dev` if your terminal uses PowerShell.
5. Open `http://localhost:3000` in your browser.

## Existing TaskFlow database

If you already ran the earlier version of `schema.sql`, stop the server and run `npm.cmd run db:migrate-auth` once from the VS Code terminal. This applies `database/migrate-auth.sql`. The first account created claims tasks that existed before accounts were added. New accounts only see their own tasks.

The sign-in uses server-side sessions stored in MySQL. Passwords need at least 12 characters and are stored as scrypt hashes. The public preview uses sample tasks; it never displays account tasks. Email addresses are used as account IDs but are not verified by email.

## Main files

- `index.html`, `styles.css`, `app.js`: the frontend
- `server.js`: Express API, account access, sessions, and task ownership
- `database/schema.sql`: setup for a fresh database
- `database/migrate-auth.sql`: one-time change for an existing database
- `.env.example`: local configuration template
