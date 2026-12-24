declare module "cloudflare:workers" {
  // oxlint-disable-next-line typescript/consistent-type-imports -- a relative import is not allowed in this declaration
  export const env: import("./env.ts").Env
}
