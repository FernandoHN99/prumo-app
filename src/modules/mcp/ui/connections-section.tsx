import { headers } from "next/headers";

import { requireSessionUser } from "@/modules/auth/session";
import { listConnections } from "@/modules/mcp/application/oauth";
import { requestOrigin, resourceUrl } from "@/modules/mcp/application/origin";
import { scopeAllows, WRITE_SCOPE } from "@/modules/mcp/domain/tokens";
import { ConnectionsPanel } from "@/modules/mcp/ui/connections-panel";

/** Carrega o que o painel "Conexões com assistentes" mostra (spec 109): o endereço do MCP e as conexões da conta. */
export async function ConnectionsSection() {
  const user = await requireSessionUser();
  const origin = requestOrigin({ headers: await headers() });
  const connections = await listConnections(user.id).catch(() => null);

  if (!origin || !connections) {
    return null;
  }

  return (
    <ConnectionsPanel
      mcpUrl={resourceUrl(origin)}
      connections={connections.map((connection) => ({
        id: connection.id,
        clientName: connection.clientName,
        canWrite: scopeAllows(connection.scope, WRITE_SCOPE),
        createdAt: connection.createdAt.toISOString(),
        lastUsedAt: connection.lastUsedAt?.toISOString() ?? null,
      }))}
    />
  );
}
