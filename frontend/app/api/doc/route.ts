const backendUrl = process.env.PYTHON_BACKEND_URL ?? "http://localhost:8000";

async function backendError(response: Response) {
  const detail = await response.text();
  let message = detail || "The Python backend returned an error.";

  try {
    const parsed = JSON.parse(detail);
    message = typeof parsed.detail === "string" ? parsed.detail : message;
  } catch {
    // Keep the plain-text response as-is.
  }

  return new Response(message, {
    status: response.status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET() {
  try {
    const response = await fetch(`${backendUrl}/documents`, { cache: "no-store" });
    if (!response.ok) return backendError(response);

    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not reach the Python backend", error);
    return new Response("Could not reach the Python backend.", { status: 502 });
  }
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const response = await fetch(`${backendUrl}/documents`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) return backendError(response);
    return Response.json(await response.json(), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not reach the Python backend", error);
    return new Response("Could not reach the Python backend.", { status: 502 });
  }
}

export async function DELETE(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (!id) return new Response("Document id is required.", { status: 400 });

    const response = await fetch(`${backendUrl}/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });

    if (!response.ok) return backendError(response);
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not reach the Python backend", error);
    return new Response("Could not reach the Python backend.", { status: 502 });
  }
}
