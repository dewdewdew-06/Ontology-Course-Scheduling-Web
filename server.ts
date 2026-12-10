import fs from "node:fs";
import path from "node:path";
import express from "express";
import * as oxigraph from "oxigraph";

const app = express();
app.use(express.json());

const BASE_DIR = process.cwd();
const ONTOLOGY_PATH = path.join(BASE_DIR, "course-scheduling.ttl");

type Binding = Map<string, oxigraph.Term>;

let store = new oxigraph.Store();
let baseIri =
  "http://www.semanticweb.org/krisna/ontologies/2026/11/untitled-ontology-18/";

function loadOntology(): void {
  store = new oxigraph.Store();
  const turtleData = fs.readFileSync(ONTOLOGY_PATH, "utf-8");

  // Auto-detect the default ":" prefix from course-scheduling.ttl
  const prefixMatch = turtleData.match(/@prefix\s+:\s+<([^>]+)>/);
  if (prefixMatch?.[1]) {
    baseIri = prefixMatch[1];
  }

  store.load(turtleData, { format: "text/turtle" });
}

function queryRows(sparql: string): Binding[] {
  const fullQuery = `PREFIX : <${baseIri}>\n${sparql}`;
  return store.query(fullQuery) as Binding[];
}

function val(row: Binding, key: string): string {
  return row.get(key)?.value ?? "";
}

function replaceObjectProperty(
  subjectIri: string,
  propName: string,
  targetIri: string
): void {
  const s = oxigraph.namedNode(subjectIri);
  const p = oxigraph.namedNode(`${baseIri}${propName}`);
  const o = oxigraph.namedNode(targetIri);

  for (const existing of store.match(s, p, null, null)) {
    store.delete(existing);
  }
  store.add(oxigraph.quad(s, p, o));
}

function buildDashboardPayload() {
  // 1. Full schedule
  const schedule = queryRows(`
    SELECT ?c ?className ?classID ?classCap ?classCredit
           ?r ?roomID ?roomCap
           ?s ?schdID ?day ?start ?end
           ?l ?lectID ?lectName
    WHERE {
      ?c :className ?className ;
         :classID ?classID ;
         :classCapacity ?classCap ;
         :classCredit ?classCredit ;
         :takes_place_in ?r ;
         :is_scheduled_to ?s ;
         :is_taught_by ?l .
      ?r :roomID ?roomID ;
         :roomCapacity ?roomCap .
      ?s :scheduleID ?schdID ;
         :scheduleDay ?day ;
         :scheduleStartTime ?start ;
         :scheduleEndTime ?end .
      ?l :lecturerNIDN ?lectID ;
         :lecturerName ?lectName .
    }
    ORDER BY ?className
  `).map((r) => ({
    id: val(r, "c"),
    className: val(r, "className"),
    classID: val(r, "classID"),
    classCapacity: Number(val(r, "classCap")),
    classCredit: Number(val(r, "classCredit")),
    roomEntity: val(r, "r"),
    roomID: val(r, "roomID"),
    roomCapacity: Number(val(r, "roomCap")),
    scheduleEntity: val(r, "s"),
    scheduleID: val(r, "schdID"),
    day: val(r, "day"),
    start: val(r, "start"),
    end: val(r, "end"),
    lecturerEntity: val(r, "l"),
    lecturerID: val(r, "lectID"),
    lecturerName: val(r, "lectName"),
  }));

  // 2. Lecturer credit loads
  const lecturerLoad = queryRows(`
    SELECT ?lectID ?lectName (COUNT(?c) AS ?classesTaught) (SUM(?credit) AS ?totalCredits) ?maxCredit
    WHERE {
      ?c :is_taught_by ?l ;
         :classCredit ?credit .
      ?l :lecturerNIDN ?lectID ;
         :lecturerName ?lectName ;
         :lecturerMaxCredit ?maxCredit .
    }
    GROUP BY ?lectID ?lectName ?maxCredit
    ORDER BY ?lectID
  `).map((r) => {
    const totalCredits = Number(val(r, "totalCredits"));
    const maxCredit = Number(val(r, "maxCredit"));
    return {
      lectID: val(r, "lectID"),
      lectName: val(r, "lectName"),
      classesTaught: Number(val(r, "classesTaught")),
      totalCredits,
      maxCredit,
      overloaded: totalCredits > maxCredit,
    };
  });

  const lecturerOverloads = lecturerLoad.filter((l) => l.overloaded);

  // 3. Room clashes
  const roomClashes = queryRows(`
    SELECT ?class1 ?class2 ?roomID ?schdID ?day ?start
    WHERE {
      ?c1 :className ?class1 ;
          :takes_place_in ?r ;
          :is_scheduled_to ?s .
      ?c2 :className ?class2 ;
          :takes_place_in ?r ;
          :is_scheduled_to ?s .
      ?r :roomID ?roomID .
      ?s :scheduleID ?schdID ;
         :scheduleDay ?day ;
         :scheduleStartTime ?start .
      FILTER(?class1 < ?class2)
    }
  `).map((r) => ({
    class1: val(r, "class1"),
    class2: val(r, "class2"),
    roomID: val(r, "roomID"),
    schdID: val(r, "schdID"),
    day: val(r, "day"),
    start: val(r, "start"),
  }));

  // 4. Lecturer clashes
  const lecturerClashes = queryRows(`
    SELECT ?class1 ?class2 ?lectName ?schdID ?day ?start
    WHERE {
      ?c1 :className ?class1 ;
          :is_taught_by ?l ;
          :is_scheduled_to ?s .
      ?c2 :className ?class2 ;
          :is_taught_by ?l ;
          :is_scheduled_to ?s .
      ?l :lecturerName ?lectName .
      ?s :scheduleID ?schdID ;
         :scheduleDay ?day ;
         :scheduleStartTime ?start .
      FILTER(?class1 < ?class2)
    }
  `).map((r) => ({
    class1: val(r, "class1"),
    class2: val(r, "class2"),
    lectName: val(r, "lectName"),
    schdID: val(r, "schdID"),
    day: val(r, "day"),
    start: val(r, "start"),
  }));

  // 5. Room overcapacity
  const overcapacity = queryRows(`
    SELECT ?className ?classCap ?roomID ?roomCap
    WHERE {
      ?c :className ?className ;
         :classCapacity ?classCap ;
         :takes_place_in ?r .
      ?r :roomID ?roomID ;
         :roomCapacity ?roomCap .
      FILTER(?classCap > ?roomCap)
    }
  `).map((r) => ({
    className: val(r, "className"),
    classCapacity: Number(val(r, "classCap")),
    roomID: val(r, "roomID"),
    roomCapacity: Number(val(r, "roomCap")),
  }));

  // Dropdown options from the ontology
  const rooms = queryRows(`
    SELECT ?r ?id ?cap
    WHERE { ?r :roomID ?id ; :roomCapacity ?cap . }
    ORDER BY ?id
  `).map((r) => ({
    id: val(r, "r"),
    roomID: val(r, "id"),
    capacity: Number(val(r, "cap")),
  }));

  const schedules = queryRows(`
    SELECT ?s ?id ?d ?st ?en
    WHERE { ?s :scheduleID ?id ; :scheduleDay ?d ; :scheduleStartTime ?st ; :scheduleEndTime ?en . }
    ORDER BY ?id
  `).map((r) => ({
    id: val(r, "s"),
    schdID: val(r, "id"),
    day: val(r, "d"),
    start: val(r, "st"),
    end: val(r, "en"),
  }));

  const lecturers = queryRows(`
    SELECT ?l ?id ?name ?max
    WHERE { ?l :lecturerNIDN ?id ; :lecturerName ?name ; :lecturerMaxCredit ?max . }
    ORDER BY ?id
  `).map((r) => ({
    id: val(r, "l"),
    lectID: val(r, "id"),
    lectName: val(r, "name"),
    maxCredit: Number(val(r, "max")),
  }));

  return {
    reasonerStatus: "Oxigraph SPARQL 1.1 Active",
    schedule,
    lecturerLoad,
    conflicts: {
      roomClashes,
      lecturerClashes,
      overcapacity,
      lecturerOverloads,
    },
    options: { rooms, schedules, lecturers },
  };
}

app.get("/", (_req, res) => {
  res.sendFile(path.join(BASE_DIR, "index.html"));
});

app.get("/api/dashboard", (_req, res) => {
  res.json(buildDashboardPayload());
});

app.post("/api/update-class", (req, res) => {
  const { classId, roomId, scheduleId, lecturerId } = req.body ?? {};
  if (!classId || !roomId || !scheduleId || !lecturerId) {
    res.status(400).json({ error: "Missing required fields." });
    return;
  }

  replaceObjectProperty(classId, "takes_place_in", roomId);
  replaceObjectProperty(classId, "is_scheduled_to", scheduleId);
  replaceObjectProperty(classId, "is_taught_by", lecturerId);

  res.json(buildDashboardPayload());
});

app.post("/api/reset", (_req, res) => {
  loadOntology();
  res.json(buildDashboardPayload());
});

loadOntology();
console.log(`Loaded ${store.size} triples (prefix: ${baseIri})`);

app.listen(5000, "127.0.0.1", () => {
  console.log("Running at http://127.0.0.1:5000");
});