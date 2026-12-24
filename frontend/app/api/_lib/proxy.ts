const backendUrl = process.env.PYTHON_BACKEND_URL ?? "http://localhost:8000";

export async function proxyJson(path: string, method: "GET" | "POST" | "PUT", request?: Request) {
  try {
    const body = request ? await request.text() : undefined;
    const response = await fetch(`${backendUrl}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body,
      cache: "no-store",
    });
    const payload = await response.text();
    return new Response(payload, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("Content-Type") ?? "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(`Could not reach Python backend for ${path}`, error);
    return Response.json({ detail: "Could not reach the Python backend." }, { status: 502 });
  }
}
