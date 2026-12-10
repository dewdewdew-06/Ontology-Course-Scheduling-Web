# Course Scheduling Ontology Validator

A simple web dashboard for checking our university course schedule against the OWL ontology (`course-scheduling.ttl`). Built with Node.js, TypeScript, Express, and Oxigraph (SPARQL 1.1).

## What It Does

- **Live SPARQL Checks:** Automatically catches:
  - Room clashes (two classes in the same room at the same time)
  - Lecturer clashes (one lecturer scheduled for two classes at once)
  - Overcapacity (more students than the room can hold)
  - Credit overloads (lecturer SKS going over their max limit)
- **Timetable & Credit Load:** Lists all classes (filterable by day or lecturer) and shows each lecturer's total classes and SKS.
- **Test Conflicts Safely:** Use the sidebar to swap a class's room, time slot, or lecturer to see the conflict alerts fire. Edits only happen in memory, so your `.ttl` file stays untouched.
- **Quick Reload:** Hit **Reset to Original File** in the top right to snap everything back to whatever is saved in `course-scheduling.ttl`.

## How It Works

Instead of running a separate database server (like Fuseki) and a heavy frontend framework, everything runs in one lightweight Node.js setup:

1. **Ontology (`course-scheduling.ttl`):** We modeled the classes, rooms, lecturers, students, and constraints in Protégé (`.owx`), checked them with HermiT, and exported the file to Turtle (`.ttl`) so the backend can read it as standard RDF triples.
2. **In-Memory SPARQL Engine (Oxigraph):** When the server starts, `server.ts` loads `course-scheduling.ttl` straight into Oxigraph in memory. Every conflict check (clashes, capacity, SKS limits) runs as a real SPARQL 1.1 query against those triples.
3. **Backend API (Express + `tsx`):** Express serves the page on port `5000` and handles the API routes for querying the schedule, testing temporary edits in memory, and reloading the `.ttl` file. `tsx` lets us run `server.ts` directly without compiling TypeScript first.
4. **Frontend (`index.html`):** Plain HTML, CSS, and JavaScript in a single file—no bundler or build step needed. It calls the Express API with `fetch()` to render the timetable and live conflict alerts.

## Files

- `server.ts` — Express backend and Oxigraph SPARQL queries
- `index.html` — The whole frontend (HTML, CSS, and JS in one file)
- `course-scheduling.ttl` — Our ontology in Turtle format (this is what the server reads)
- `course-scheduling-fp-edited-dewey-2.owx` — Protégé OWL/XML version

## What You Need

- [Node.js](https://nodejs.org/) (v18+)
- [pnpm](https://pnpm.io/) (`npm install -g pnpm`)

## How to Run It

1. Clone the repo:
   ```bash
   git clone [https://github.com/dewdewdew-06/Ontology-Course-Scheduling-Web.git](https://github.com/dewdewdew-06/Ontology-Course-Scheduling-Web.git)
   cd Ontology-Course-Scheduling-Web
   ```

2. Install all dependencies (this automatically installs Express, Oxigraph, and `tsx` from `package.json`—no need to install anything separately):
   ```bash
   pnpm install
   ```
   *(If pnpm complains about ignored build scripts for `esbuild`, run `pnpm approve-builds`, select `esbuild` with Space, and hit Enter.)*

3. Start the server:
   ```bash
   pnpm exec tsx server.ts
   ```
   Once you see `Running at http://127.0.0.1:5000` in the terminal, you're good to go.

4. Open **`http://127.0.0.1:5000`** in your browser.

## Editing the Ontology

You can open and edit `course-scheduling.ttl` directly in Protégé and save it. If the server is already running, you don't even need to restart it—just click **Reset to Original File** on the dashboard to load the new changes.
