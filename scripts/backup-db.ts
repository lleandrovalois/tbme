import fs from "fs/promises";
import path from "path";
import { generateLogicalBackup } from "../src/features/reports/service";
import { db } from "../src/lib/db";

async function main() {
  const outDir = path.resolve(process.cwd(), "backups");
  await fs.mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outFile = path.join(outDir, `tbme-backup-${stamp}.json`);

  const backup = await generateLogicalBackup();
  await fs.writeFile(outFile, JSON.stringify(backup, null, 2), "utf-8");

  console.log(`[backup] Backup lógico salvo em: ${outFile}`);
  console.log("[backup] Contagens:", backup.counts);
}

main()
  .catch((err) => {
    console.error("[backup] Falha:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
