import { proxyJson } from "../../_lib/proxy";

export function POST(request: Request) {
  return proxyJson("/jobs/analyze", "POST", request);
}
