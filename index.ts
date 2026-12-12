import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";

type Student = {
  id: number;
  name: string;
  email: string;
  course: string;
  createdAt: string;
  updatedAt: string;
};
type StudentInput = { name: string; email: string; course: string };

const production = Bun.env.NODE_ENV === "production";
const apiKey = Bun.env.API_KEY;
if (production && (!apiKey || apiKey.length < 32)) {
  throw new Error(
    "Set API_KEY to a secret of at least 32 characters in production.",
  );
}

const databasePath = resolve(Bun.env.DATABASE_PATH ?? "./data/students.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });
const db = new Database(databasePath, { create: true });
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    email TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(email) <= 254),
    course TEXT NOT NULL CHECK(length(course) BETWEEN 1 AND 120),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`);

const app = new Hono();
app.use("*", logger());
app.use("*", secureHeaders());
app.use("/api/*", bodyLimit({ maxSize: 16 * 1024 }));
app.use("/api/*", async (c, next) => {
  if (apiKey) {
    const supplied = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
    if (supplied !== apiKey) return c.json({ error: "Unauthorized" }, 401);
  }
  await next();
});

app.onError((error, c) => {
  console.error("Unhandled request error:", error);
  return c.json({ error: "Internal server error" }, 500);
});

function validId(raw: string): number | null {
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function readStudentInput(c: Context): Promise<StudentInput | null> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (
    typeof body.name !== "string" ||
    typeof body.email !== "string" ||
    typeof body.course !== "string"
  )
    return null;
  const input = {
    name: body.name.trim(),
    email: body.email.trim().toLowerCase(),
    course: body.course.trim(),
  };
  if (
    input.name.length < 1 ||
    input.name.length > 120 ||
    input.course.length < 1 ||
    input.course.length > 120
  )
    return null;
  if (
    input.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)
  )
    return null;
  return input;
}

const studentColumns =
  "id, name, email, course, created_at AS createdAt, updated_at AS updatedAt";
const findStudent = db.query<Student, [number]>(
  `SELECT ${studentColumns} FROM students WHERE id = ?`,
);

app.get("/", (c) =>
  c.json({ name: "Student API", version: "1.0.0", docs: "/api/students" }),
);
app.get("/health", (c) => {
  try {
    db.query("SELECT 1").get();
    return c.json({
      status: "ok",
      number: 901,
      msg: "health of testing is working great",
    });
  } catch {
    return c.json({ status: "unavailable" }, 503);
  }
});

app.get("/api/students", (c) => {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50), 1), 100);
  const offset = Math.max(Number(c.req.query("offset") ?? 0), 0);
  if (!Number.isInteger(limit) || !Number.isInteger(offset))
    return c.json({ error: "limit and offset must be integers" }, 400);
  const students = db
    .query<
      Student,
      [number, number]
    >(`SELECT ${studentColumns} FROM students ORDER BY id LIMIT ? OFFSET ?`)
    .all(limit, offset);
  const total =
    db
      .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM students")
      .get()?.count ?? 0;
  return c.json({ students, pagination: { limit, offset, total } });
});

app.get("/api/students/:id", (c) => {
  const id = validId(c.req.param("id"));
  if (id === null)
    return c.json({ error: "Student ID must be a positive integer" }, 400);
  const student = findStudent.get(id);
  return student
    ? c.json({ student })
    : c.json({ error: "Student not found" }, 404);
});

app.post("/api/students", async (c) => {
  const input = await readStudentInput(c);
  if (!input)
    return c.json(
      { error: "Provide valid name, email, and course fields" },
      400,
    );
  try {
    const result = db
      .query(
        "INSERT INTO students (name, email, course) VALUES (?, ?, ?) RETURNING id",
      )
      .get(input.name, input.email, input.course) as { id: number };
    return c.json({ student: findStudent.get(result.id) }, 201);
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE"))
      return c.json({ error: "A student with this email already exists" }, 409);
    throw error;
  }
});

app.put("/api/students/:id", async (c) => {
  const id = validId(c.req.param("id"));
  if (id === null)
    return c.json({ error: "Student ID must be a positive integer" }, 400);
  const input = await readStudentInput(c);
  if (!input)
    return c.json(
      { error: "Provide valid name, email, and course fields" },
      400,
    );
  try {
    const result = db
      .query(
        "UPDATE students SET name = ?, email = ?, course = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING id",
      )
      .get(input.name, input.email, input.course, id) as { id: number } | null;
    if (!result) return c.json({ error: "Student not found" }, 404);
    return c.json({ student: findStudent.get(id) });
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE"))
      return c.json({ error: "A student with this email already exists" }, 409);
    throw error;
  }
});

app.delete("/api/students/:id", (c) => {
  const id = validId(c.req.param("id"));
  if (id === null)
    return c.json({ error: "Student ID must be a positive integer" }, 400);
  const student = db
    .query<
      Student,
      [number]
    >(`DELETE FROM students WHERE id = ? RETURNING ${studentColumns}`)
    .get(id);
  return student
    ? c.json({ message: "Student deleted", student })
    : c.json({ error: "Student not found" }, 404);
});

const port = Number(Bun.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("PORT must be between 1 and 65535.");
const shutdown = () => {
  db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

export default { port, fetch: app.fetch };
console.log(`Student API listening on port ${port}`);
