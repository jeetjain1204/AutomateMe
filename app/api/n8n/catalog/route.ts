import { selectRelevantCatalogNodes } from "@/lib/n8n-catalog";
import { loadN8nNodeCatalog } from "@/lib/n8n-catalog";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim();

  const catalog = await loadN8nNodeCatalog();

  if (!query) {
    return Response.json({
      totalNodes: catalog.nodes.length,
      sample: catalog.nodes.slice(0, 12).map((node) => ({
        type: node.type,
        displayName: node.displayName,
        description: node.description,
        categories: node.categories,
        credentials: node.credentials,
      })),
    });
  }

  const selection = selectRelevantCatalogNodes(catalog, {
    description: query,
  });

  return Response.json({
    totalNodes: selection.totalNodes,
    query,
    matches: selection.nodes.map((node) => ({
      type: node.type,
      displayName: node.displayName,
      description: node.description,
      resources: node.resources,
      operationsByResource: node.operationsByResource,
      credentials: node.credentials,
      defaultVersion: node.defaultVersion,
      documentationUrls: node.documentationUrls,
    })),
  });
}
