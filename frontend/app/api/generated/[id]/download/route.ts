const backendUrl = process.env.PYTHON_BACKEND_URL ?? "http://localhost:8000";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return Response.json({ detail: "Invalid generated document ID." }, { status: 400 });
  }

  const url = new URL(request.url);
  const template = url.searchParams.get("template") ?? "match";
  const fileFormat = url.searchParams.get("format") ?? "docx";
  if (template !== "match" && template !== "classic" && template !== "modern") {
    return Response.json({ detail: "Unknown document template." }, { status: 400 });
  }
  if (fileFormat !== "docx" && fileFormat !== "pdf") {
    return Response.json({ detail: "Unknown download format." }, { status: 400 });
  }

  try {
    const response = await fetch(
      `${backendUrl}/generated-documents/${id}/download?template=${template}&file_format=${fileFormat}`,
      { cache: "no-store" },
    );
    const payload = await response.arrayBuffer();
    return new Response(payload, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream",
        "Content-Disposition": response.headers.get("Content-Disposition") ?? "attachment",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Could not download generated document", error);
    return Response.json({ detail: "Could not reach the Python backend." }, { status: 502 });
  }
}
