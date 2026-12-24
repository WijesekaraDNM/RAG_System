import { proxyJson } from "../_lib/proxy";

export function GET() {
  return proxyJson("/profile", "GET");
}

export function PUT(request: Request) {
  return proxyJson("/profile", "PUT", request);
}
