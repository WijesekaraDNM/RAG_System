const backendUrl = process.env.PYTHON_BACKEND_URL ?? "http://localhost:8000";

export async function POST(request: Request) {
  try {
    const body = await request.text();
    const response = await fetch(`${backendUrl}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
    });

    if (!response.ok) {
      const detail = await response.text();
      return new Response(detail || "The Python backend returned an error.", {
        status: response.status,
      });
    }

    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not reach the Python backend", error);
    return new Response("Could not reach the Python backend.", { status: 502 });
  }
}
