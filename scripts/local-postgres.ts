import EmbeddedPostgres from "embedded-postgres";
import path from "path";
import fs from "fs";

const DATA_DIR = path.resolve(process.cwd(), ".pgdata");
const PORT = Number(process.env.LOCAL_PG_PORT || 5432);
const DB_NAME = process.env.LOCAL_PG_DB || "tbme";

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: true,
  });

  if (!fs.existsSync(path.join(DATA_DIR, "PG_VERSION"))) {
    console.log(`[local-postgres] Initializing PostgreSQL cluster in ${DATA_DIR}...`);
    await pg.initialise();
  }

  console.log(`[local-postgres] Starting PostgreSQL on port ${PORT}...`);
  await pg.start();

  try {
    await pg.createDatabase(DB_NAME);
    console.log(`[local-postgres] Created database "${DB_NAME}".`);
  } catch {
    console.log(`[local-postgres] Database "${DB_NAME}" already exists.`);
  }

  console.log(`[local-postgres] Ready at postgresql://postgres:postgres@localhost:${PORT}/${DB_NAME}`);

  const shutdown = async () => {
    console.log("\n[local-postgres] Stopping PostgreSQL...");
    await pg.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[local-postgres] Failed:", err);
  process.exit(1);
});
