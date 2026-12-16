import type { Metadata } from "next";
import { prisma } from "@/shared/db/prisma";
import { verifyClientImportToken } from "@/features/scripts/server/clientImportToken";
import ClientImportForm from "./ClientImportForm";

export const metadata: Metadata = { title: "Send in your idea", robots: { index: false } };

// Public page (no login): the client opens their link, fills it in, and it lands in Record.
export default async function ClientImportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const target = verifyClientImportToken(token);
  const client = target && await prisma.client.findUnique({ where: { id: target.clientId }, select: { name: true, color: true } });

  if (!client) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="text-5xl">🔗</div>
          <h1 className="text-lg font-bold text-slate-800">Invalid link</h1>
          <p className="text-sm text-slate-500">This link doesn&apos;t work. Ask for a new one.</p>
        </div>
      </div>
    );
  }
  return <ClientImportForm token={token} clientName={client.name} clientColor={client.color} />;
}
