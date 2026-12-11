import { readdir, readFile } from "fs/promises";
import { join } from "path";
import { createClient } from "@supabase/supabase-js";

/**
 * Puts the ambiances' images (SCRUM-88) in Storage, where the agent and the
 * server read them as an event's image: photos/ambiances/<id>.jpg. Run once
 * after a new image is added (npm run upload-ambiances), with the agent's
 * .env; it replaces the files already there. The images come from the web
 * app (apps/web/public/ambiances), the light copies stay there.
 */
const FOLDER = join(__dirname, "..", "..", "web", "public", "ambiances");

async function main(): Promise<number> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    process.stdout.write("Réglages de l'agent incomplets : copier .env.example vers .env et le remplir.\n");
    return 1;
  }
  const client = createClient(url, key, { auth: { persistSession: false } });
  const files = (await readdir(FOLDER)).filter((name) => /^[a-z_]+\.jpg$/.test(name)).sort();
  let failed = 0;
  for (const name of files) {
    const { error } = await client.storage
      .from("photos")
      .upload(`ambiances/${name}`, await readFile(join(FOLDER, name)), { contentType: "image/jpeg", upsert: true });
    process.stdout.write(error ? `✗ ${name} : ${error.message}\n` : `✓ ${name}\n`);
    if (error) failed++;
  }
  process.stdout.write(failed ? `${failed} image(s) non envoyée(s).\n` : `${files.length} images envoyées.\n`);
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code));
