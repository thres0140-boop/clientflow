import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db/prisma";
import { logActivity } from "@/shared/activity";
import { isR2Url } from "@/shared/media/r2";
import { sendWhatsApp } from "@/shared/notify/notify";
import { ensureDefaultStages } from "@/features/scripts/server/ensureStages";
import { verifyClientImportToken } from "@/features/scripts/server/clientImportToken";

const CONCEPT_NAME = "Client ideas";
const MAX_LINKS = 5;
const MAX_FILES = 20;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Links end up as clickable hrefs on the board, so only real http(s) URLs get through.
function cleanLink(v: unknown): string | null {
  const raw = text(v, 1000);
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.toString() : null;
  } catch {
    return null;
  }
}

// Same week number the owner's own import uses.
function currentWeekLabel(): string {
  const d = new Date();
  const oneJan = new Date(d.getFullYear(), 0, 1);
  return `Week ${Math.ceil(((d.getTime() - oneJan.getTime()) / 86400000 + oneJan.getDay() + 1) / 7)}`;
}

// POST /api/client-import/[token] — public, token-gated: a client's idea goes straight into
// the Record stage. Body: { title, hook, script, caption, links: string[], rawUrls: string[] }.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const target = verifyClientImportToken(token);
  const client = target && await prisma.client.findUnique({ where: { id: target.clientId }, select: { id: true, name: true } });
  if (!target || !client) return NextResponse.json({ error: "Invalid link" }, { status: 404 });
  const { platform } = target;

  const body = (await req.json().catch(() => null)) ?? {};
  const title = text(body.title, 150);
  const hook = text(body.hook, 500);
  const caption = text(body.caption, 5000);
  let script = text(body.script, 20000);

  const givenLinks = (Array.isArray(body.links) ? body.links : []).filter((l: unknown) => text(l, 1000)).slice(0, MAX_LINKS);
  const links = givenLinks.map(cleanLink);
  if (links.includes(null)) return NextResponse.json({ error: "One of the example links isn't a valid link" }, { status: 400 });

  const rawUrls: unknown[] = Array.isArray(body.rawUrls) ? body.rawUrls : [];
  if (rawUrls.length > MAX_FILES || !rawUrls.every((u) => typeof u === "string" && isR2Url(u))) {
    return NextResponse.json({ error: "Something went wrong with the uploaded files" }, { status: 400 });
  }
  if (!script && !hook && !links.length && !rawUrls.length) {
    return NextResponse.json({ error: "Add a script, a video or an example link" }, { status: 400 });
  }

  const firstLine = (hook || script).split("\n")[0].split(/\s+/).slice(0, 8).join(" ");
  const name = title || firstLine || client.name;

  // A card holds one example link; any extra ones go under the script so nothing gets lost.
  if (links.length > 1) script = `${script}\n\nMore examples:\n${links.slice(1).join("\n")}`.trim();

  const findRecord = () => prisma.workflowStage.findFirst({
    where: { clientId: client.id, platform, name: { equals: "Record", mode: "insensitive" } },
    orderBy: { order: "asc" },
  });
  let record = await findRecord();
  if (!record) { await ensureDefaultStages(client.id, platform); record = await findRecord(); }
  if (!record) return NextResponse.json({ error: "Couldn't submit right now" }, { status: 500 });

  // Every draft needs a concept and clients don't pick one, so theirs share one per client.
  // clientOwned keeps the AI from generating scripts for it.
  const concept =
    (await prisma.concept.findFirst({ where: { clientId: client.id, platform, name: CONCEPT_NAME, clientOwned: true }, orderBy: { id: "asc" } }))
    ?? (await prisma.concept.create({ data: { clientId: client.id, platform, name: CONCEPT_NAME, clientOwned: true } }));

  const draft = await prisma.scriptDraft.create({
    data: {
      clientId: client.id,
      platform,
      conceptId: concept.id,
      stageId: record.id,
      status: "accepted", // stage columns only show accepted drafts
      title: `Client idea · ${name}`,
      hook: hook || null,
      script,
      caption: caption || null,
      weekLabel: currentWeekLabel(),
      rawContentUrls: JSON.stringify(rawUrls),
      exampleLink: links[0] ?? null,
      clientAuthored: true,
    },
    select: { id: true, title: true },
  });

  after(() => Promise.all([
    sendWhatsApp(`📝 ${client.name} sent in a client idea: "${name}" — it's in Record`),
    logActivity({ clientId: client.id, actor: client.name, type: "script_submitted", title: draft.title, detail: CONCEPT_NAME, draftId: draft.id }),
  ]));

  return NextResponse.json({ ok: true }, { status: 201 });
}
