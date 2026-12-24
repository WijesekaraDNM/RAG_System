import { proxyJson } from "../_lib/proxy";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      document_type?: "resume" | "cover_letter";
      job_posting?: string;
      job_requirements?: Record<string, unknown>;
    };
    const endpoint = body.document_type === "cover_letter"
      ? "/documents/cover-letter/generate"
      : "/documents/resume/generate";

    return proxyJson(endpoint, "POST", new Request(request.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        job_posting: body.job_posting,
        job_requirements: body.job_requirements,
      }),
    }));
  } catch {
    return Response.json({ detail: "Request must contain valid JSON." }, { status: 400 });
  }
}
