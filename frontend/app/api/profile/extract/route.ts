import { proxyJson } from "../../_lib/proxy";

export function POST() {
  return proxyJson("/profile/extract", "POST");
}
